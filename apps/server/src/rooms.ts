import {
  BEDROOM_SCENE_KEYS,
  DEFAULT_BEDROOM_ROOM_COUNT,
  DEFAULT_LIVING_ROOM_COUNT,
  LIVING_SCENE_KEYS,
  MAX_BEDROOM_ROOM_COUNT,
  MAX_LIVING_ROOM_COUNT,
  ROOM_CAPACITIES,
  type RoomMember,
  type RoomRef,
  type RoomType,
  type RoomView,
  STAGE_DEFAULT_EXPRESSION_ID,
  STAGE_INITIAL_POSITION,
  type StageActor,
  type StagePose,
} from '@lhs/protocol'
import { AppError } from './errors.ts'

export interface RoomPoolOptions {
  livingRooms?: number
  bedroomRooms?: number
}

export interface RoomDeparture {
  roomId: string
  members: RoomMember[]
}

interface InternalRoom {
  id: string
  type: RoomType
  index: number
  displayName: string
  capacity: number
  sceneKey: RoomView['sceneKey']
  members: Map<string, RoomMember>
  stage: Map<string, StageActor>
}

function sceneKeyFor<T extends string>(keys: readonly T[], index: number): T {
  const key = keys[(index - 1) % keys.length]
  if (key === undefined) {
    throw new Error('场景列表不能为空')
  }
  return key
}

/**
 * The fixed pool of numbered living rooms and bedrooms. Membership is runtime
 * state; the pool is recreated whenever the server starts.
 */
export class RoomPool {
  private readonly rooms: InternalRoom[] = []
  private readonly roomById = new Map<string, InternalRoom>()
  private readonly roomIdByUser = new Map<string, string>()

  constructor(options: RoomPoolOptions = {}) {
    const livingRooms = options.livingRooms ?? DEFAULT_LIVING_ROOM_COUNT
    const bedroomRooms = options.bedroomRooms ?? DEFAULT_BEDROOM_ROOM_COUNT

    if (!Number.isInteger(livingRooms) || livingRooms < 1 || livingRooms > MAX_LIVING_ROOM_COUNT) {
      throw new Error(`客厅数量必须是 1 到 ${MAX_LIVING_ROOM_COUNT} 之间的整数`)
    }
    if (
      !Number.isInteger(bedroomRooms) ||
      bedroomRooms < 0 ||
      bedroomRooms > MAX_BEDROOM_ROOM_COUNT
    ) {
      throw new Error(`卧室数量必须是 0 到 ${MAX_BEDROOM_ROOM_COUNT} 之间的整数`)
    }

    for (let index = 1; index <= livingRooms; index += 1) {
      this.addRoom('living', index, sceneKeyFor(LIVING_SCENE_KEYS, index))
    }
    for (let index = 1; index <= bedroomRooms; index += 1) {
      this.addRoom('bedroom', index, sceneKeyFor(BEDROOM_SCENE_KEYS, index))
    }
  }

  listLivingRooms(): RoomView[] {
    return this.rooms.filter((room) => room.type === 'living').map((room) => this.toRoomView(room))
  }

  getBedroomSummary(): { total: number; empty: number; capacity: number } {
    const bedrooms = this.rooms.filter((room) => room.type === 'bedroom')
    return {
      total: bedrooms.length,
      empty: bedrooms.filter((room) => room.members.size === 0).length,
      capacity: ROOM_CAPACITIES.bedroom,
    }
  }

  getRoomView(roomId: string): RoomView {
    return this.toRoomView(this.getInternalRoom(roomId))
  }

  getMembers(roomId: string): RoomMember[] {
    const room = this.getInternalRoom(roomId)
    return [...room.members.values()].map((member) => ({
      id: member.id,
      nickname: member.nickname,
    }))
  }

  getStageActors(roomId: string): StageActor[] {
    const room = this.getInternalRoom(roomId)
    return [...room.stage.values()].map((actor) => ({ ...actor }))
  }

  getCurrentRoomId(userId: string): string | null {
    return this.roomIdByUser.get(userId) ?? null
  }

  getCurrentRoomRef(userId: string): RoomRef | null {
    const roomId = this.roomIdByUser.get(userId)
    if (!roomId) {
      return null
    }
    const room = this.getInternalRoom(roomId)
    return {
      id: room.id,
      type: room.type,
      index: room.index,
      displayName: room.displayName,
    }
  }

  pickLivingAuto(): RoomView {
    let best: InternalRoom | undefined
    for (const room of this.rooms) {
      if (room.type !== 'living' || room.members.size >= room.capacity) {
        continue
      }
      if (!best || room.members.size > best.members.size) {
        best = room
      }
    }
    if (!best) {
      throw new AppError('NO_LIVING_ROOM', '现在没有空闲的客厅，请稍后再试', 409)
    }
    return this.toRoomView(best)
  }

  pickLivingSpecific(roomId: string): RoomView {
    const room = this.roomById.get(roomId)
    if (room?.type !== 'living') {
      throw new AppError('ROOM_NOT_FOUND', '指定的客厅不存在', 404)
    }
    this.assertSpace(room)
    return this.toRoomView(room)
  }

  pickEmptyBedroom(): RoomView {
    const room = this.rooms.find(
      (candidate) => candidate.type === 'bedroom' && candidate.members.size === 0,
    )
    if (!room) {
      throw new AppError('NO_EMPTY_BEDROOM', '现在没有空卧室，请稍后再试', 409)
    }
    return this.toRoomView(room)
  }

  getJoinableRoom(roomId: string): RoomView {
    const room = this.getInternalRoom(roomId)
    this.assertSpace(room)
    return this.toRoomView(room)
  }

  addMember(roomId: string, member: RoomMember): RoomView {
    if (this.roomIdByUser.has(member.id)) {
      throw new AppError('ALREADY_IN_ROOM', '你已经在房间里了，请先离开', 409)
    }
    const room = this.getInternalRoom(roomId)
    this.assertSpace(room)
    room.members.set(member.id, { id: member.id, nickname: member.nickname })
    room.stage.set(member.id, {
      id: member.id,
      ...STAGE_INITIAL_POSITION,
      facing: 1,
      moving: false,
      expressionId: STAGE_DEFAULT_EXPRESSION_ID,
    })
    this.roomIdByUser.set(member.id, room.id)
    return this.toRoomView(room)
  }

  updateStagePose(userId: string, pose: StagePose): StageActor | null {
    const roomId = this.roomIdByUser.get(userId)
    if (!roomId) {
      return null
    }
    const actor = this.roomById.get(roomId)?.stage.get(userId)
    if (!actor) {
      return null
    }
    actor.x = pose.x
    actor.y = pose.y
    actor.facing = pose.facing
    actor.moving = pose.moving
    actor.expressionId = pose.expressionId
    return { ...actor }
  }

  updateMemberNickname(userId: string, nickname: string): boolean {
    const roomId = this.roomIdByUser.get(userId)
    if (!roomId) {
      return false
    }
    const member = this.roomById.get(roomId)?.members.get(userId)
    if (!member) {
      return false
    }
    member.nickname = nickname
    return true
  }

  removeUser(userId: string): RoomDeparture | null {
    const roomId = this.roomIdByUser.get(userId)
    if (!roomId) {
      return null
    }
    const room = this.getInternalRoom(roomId)
    room.members.delete(userId)
    room.stage.delete(userId)
    this.roomIdByUser.delete(userId)
    return { roomId, members: this.getMembers(roomId) }
  }

  private addRoom(type: RoomType, index: number, sceneKey: RoomView['sceneKey']): void {
    const id =
      type === 'living'
        ? `living-${String(index).padStart(2, '0')}`
        : `bedroom-${String(index).padStart(3, '0')}`
    const room: InternalRoom = {
      id,
      type,
      index,
      displayName: `${type === 'living' ? '客厅' : '卧室'} ${index}`,
      capacity: ROOM_CAPACITIES[type],
      sceneKey,
      members: new Map(),
      stage: new Map(),
    }
    this.rooms.push(room)
    this.roomById.set(room.id, room)
  }

  private getInternalRoom(roomId: string): InternalRoom {
    const room = this.roomById.get(roomId)
    if (!room) {
      throw new AppError('ROOM_NOT_FOUND', '房间不存在', 404)
    }
    return room
  }

  private assertSpace(room: InternalRoom): void {
    if (room.members.size >= room.capacity) {
      throw new AppError('ROOM_FULL', `${room.displayName}已经满员了`, 409)
    }
  }

  private toRoomView(room: InternalRoom): RoomView {
    return {
      id: room.id,
      type: room.type,
      index: room.index,
      displayName: room.displayName,
      capacity: room.capacity,
      sceneKey: room.sceneKey,
      occupancy: room.members.size,
    }
  }
}
