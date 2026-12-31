import { randomUUID } from 'node:crypto'
import {
  type ChatMessage,
  type ClientMessage,
  clientMessageSchema,
  type FriendPresence,
  type IncomingFriendRequest,
  type LobbyView,
  type OutgoingFriendRequest,
  type RoomView,
  type ServerMessage,
  WS_PROTOCOL_VERSION,
} from '@lhs/protocol'
import { decode, encode } from '@msgpack/msgpack'
import { type RawData, WebSocket } from 'ws'
import { AppError } from './errors.ts'
import type { RoomPool } from './rooms.ts'
import type { MemoryStore } from './store.ts'

const CHAT_RATE_WINDOW_MS = 2_000
const CHAT_RATE_MAX_MESSAGES = 10

export interface RealtimeLogger {
  error(error: unknown, message: string): void
}

interface Connection {
  socket: WebSocket
  userId: string
  chatWindowStartedAt: number
  chatCount: number
}

function rawDataToBytes(data: RawData): Uint8Array {
  if (Buffer.isBuffer(data)) {
    return data
  }
  if (Array.isArray(data)) {
    return new Uint8Array(Buffer.concat(data))
  }
  return new Uint8Array(data)
}

export class Realtime {
  private readonly connections = new Map<string, Connection>()

  constructor(
    private readonly store: MemoryStore,
    private readonly rooms: RoomPool,
    private readonly logger: RealtimeLogger,
  ) {}

  accept(socket: WebSocket, userId: string): void {
    const previous = this.connections.get(userId)
    if (previous) {
      this.connections.delete(userId)
      this.removeFromRoom(userId, previous)
    }

    const connection: Connection = {
      socket,
      userId,
      chatWindowStartedAt: 0,
      chatCount: 0,
    }
    this.connections.set(userId, connection)

    socket.on('message', (data: RawData, isBinary: boolean) => {
      this.handleMessage(connection, data, isBinary)
    })
    socket.on('close', () => {
      this.handleClose(connection)
    })
    socket.on('error', (error) => {
      this.logger.error(error, 'WebSocket connection error')
    })

    if (previous) {
      previous.socket.close(4001, 'replaced')
    }

    this.broadcastLobbySnapshots()
  }

  refreshLobby(): void {
    this.broadcastLobbySnapshots()
  }

  notifyNicknameChanged(userId: string): void {
    const user = this.store.getUserById(userId)
    if (!user) {
      return
    }
    if (this.rooms.updateMemberNickname(userId, user.nickname)) {
      const roomId = this.rooms.getCurrentRoomId(userId)
      if (roomId) {
        this.notifyRoomMembers(roomId)
      }
    }
    this.broadcastLobbySnapshots()
  }

  getCurrentRoomId(userId: string): string | null {
    return this.rooms.getCurrentRoomId(userId)
  }

  disconnectUser(userId: string): void {
    const connection = this.connections.get(userId)
    if (!connection) {
      return
    }
    this.connections.delete(userId)
    this.removeFromRoom(userId, connection)
    try {
      connection.socket.close(4002, 'logged out')
    } catch (error) {
      this.logger.error(error, 'Failed to close WebSocket after logout')
    }
    this.broadcastLobbySnapshots()
  }

  closeAll(): void {
    const connections = [...this.connections.values()]
    for (const connection of connections) {
      this.removeFromRoom(connection.userId, null)
      try {
        connection.socket.close(1001, 'server shutting down')
      } catch (error) {
        this.logger.error(error, 'Failed to close WebSocket')
      }
    }
    this.connections.clear()
  }

  private handleMessage(connection: Connection, data: RawData, isBinary: boolean): void {
    if (this.connections.get(connection.userId) !== connection) {
      return
    }

    try {
      if (!isBinary) {
        throw new AppError('INVALID_MESSAGE', '请发送二进制消息', 400)
      }

      let decoded: unknown
      try {
        decoded = decode(rawDataToBytes(data))
      } catch {
        throw new AppError('INVALID_MESSAGE', '消息解析失败', 400)
      }

      const parsed = clientMessageSchema.safeParse(decoded)
      if (!parsed.success) {
        throw new AppError('INVALID_MESSAGE', '消息格式不正确', 400)
      }

      this.dispatch(connection, parsed.data)
    } catch (error) {
      if (error instanceof AppError) {
        this.sendError(connection, error.code, error.message)
      } else {
        this.logger.error(error, 'Unexpected realtime error')
        this.sendError(connection, 'INTERNAL_ERROR', '服务器内部错误')
      }
    }
  }

  private dispatch(connection: Connection, message: ClientMessage): void {
    switch (message.t) {
      case 'lobby.join':
        this.joinRoom(connection, message)
        return
      case 'room.leave':
        this.leaveRoom(connection)
        return
      case 'chat.send':
        this.sendChat(connection, message.text)
        return
    }
  }

  private joinRoom(
    connection: Connection,
    message: Extract<ClientMessage, { t: 'lobby.join' }>,
  ): void {
    if (this.rooms.getCurrentRoomId(connection.userId)) {
      throw new AppError('ALREADY_IN_ROOM', '你已经在房间里了，请先离开', 409)
    }

    let room: RoomView
    switch (message.option) {
      case 'living-auto':
        room = this.rooms.pickLivingAuto()
        break
      case 'living-specific':
        room = this.rooms.pickLivingSpecific(message.roomId)
        break
      case 'bedroom-empty':
        room = this.rooms.pickEmptyBedroom()
        break
      case 'bedroom-friend':
        room = this.resolveFriendBedroom(connection.userId, message.friendId)
        break
    }

    const user = this.store.getUserById(connection.userId)
    if (!user) {
      throw new AppError('UNAUTHENTICATED', '登录已失效，请重新登录', 401)
    }

    const updatedRoom = this.rooms.addMember(room.id, {
      id: user.id,
      nickname: user.nickname,
    })
    const members = this.rooms.getMembers(updatedRoom.id)
    this.sendMessage(connection, {
      v: WS_PROTOCOL_VERSION,
      t: 'room.joined',
      room: updatedRoom,
      members,
    })
    this.notifyRoomMembers(updatedRoom.id, user.id)
    this.broadcastLobbySnapshots()
  }

  private resolveFriendBedroom(userId: string, friendId: string): RoomView {
    if (!this.store.areFriends(userId, friendId)) {
      throw new AppError('NOT_FRIENDS', '只能进入好友的卧室', 403)
    }

    const friend = this.store.getUserById(friendId)
    if (!friend) {
      throw new AppError('NOT_FRIENDS', '只能进入好友的卧室', 403)
    }
    if (friend.settings.invisible) {
      throw new AppError('FRIEND_UNAVAILABLE', '好友当前不在可加入的卧室', 409)
    }

    const friendRoomId = this.rooms.getCurrentRoomId(friendId)
    if (!friendRoomId) {
      throw new AppError('FRIEND_NOT_IN_BEDROOM', '好友当前不在卧室', 409)
    }
    const friendRoom = this.rooms.getRoomView(friendRoomId)
    if (friendRoom.type !== 'bedroom') {
      throw new AppError('FRIEND_NOT_IN_BEDROOM', '好友当前不在卧室', 409)
    }
    if (!friend.settings.allowFriendJoin) {
      throw new AppError('FRIEND_JOIN_DISABLED', '好友未开启允许进入卧室', 403)
    }

    return this.rooms.getJoinableRoom(friendRoomId)
  }

  private leaveRoom(connection: Connection): void {
    const roomId = this.rooms.getCurrentRoomId(connection.userId)
    if (!roomId) {
      this.sendLobbySnapshot(connection)
      return
    }
    this.removeFromRoom(connection.userId, connection)
    this.broadcastLobbySnapshots()
  }

  private sendChat(connection: Connection, text: string): void {
    const roomId = this.rooms.getCurrentRoomId(connection.userId)
    if (!roomId) {
      throw new AppError('NOT_IN_ROOM', '你还没有进入房间', 409)
    }

    const now = Date.now()
    if (now - connection.chatWindowStartedAt >= CHAT_RATE_WINDOW_MS) {
      connection.chatWindowStartedAt = now
      connection.chatCount = 0
    }
    connection.chatCount += 1
    if (connection.chatCount > CHAT_RATE_MAX_MESSAGES) {
      throw new AppError('RATE_LIMITED', '发送太快了，请稍后再试', 429)
    }

    const user = this.store.getUserById(connection.userId)
    if (!user) {
      throw new AppError('UNAUTHENTICATED', '登录已失效，请重新登录', 401)
    }

    const message: ChatMessage = {
      id: randomUUID(),
      roomId,
      userId: user.id,
      nickname: user.nickname,
      text,
      sentAt: new Date().toISOString(),
    }
    const encoded = encode({
      v: WS_PROTOCOL_VERSION,
      t: 'chat.message',
      message,
    })

    for (const member of this.rooms.getMembers(roomId)) {
      const memberConnection = this.connections.get(member.id)
      if (memberConnection) {
        this.sendEncoded(memberConnection, encoded)
      }
    }
  }

  private handleClose(connection: Connection): void {
    if (this.connections.get(connection.userId) !== connection) {
      return
    }
    this.connections.delete(connection.userId)
    this.removeFromRoom(connection.userId, null)
    this.broadcastLobbySnapshots()
  }

  private removeFromRoom(userId: string, notify: Connection | null): string | null {
    const departure = this.rooms.removeUser(userId)
    if (!departure) {
      return null
    }
    if (notify) {
      this.sendMessage(notify, {
        v: WS_PROTOCOL_VERSION,
        t: 'room.left',
        roomId: departure.roomId,
      })
    }
    this.notifyRoomMembers(departure.roomId)
    return departure.roomId
  }

  private notifyRoomMembers(roomId: string, exceptUserId?: string): void {
    const members = this.rooms.getMembers(roomId)
    for (const member of members) {
      if (member.id === exceptUserId) {
        continue
      }
      const connection = this.connections.get(member.id)
      if (connection) {
        this.sendMessage(connection, {
          v: WS_PROTOCOL_VERSION,
          t: 'room.members',
          roomId,
          members,
        })
      }
    }
  }

  private broadcastLobbySnapshots(): void {
    for (const connection of [...this.connections.values()]) {
      this.sendLobbySnapshot(connection)
    }
  }

  private sendLobbySnapshot(connection: Connection): void {
    const view = this.getLobbyView(connection.userId)
    if (!view) {
      return
    }
    this.sendMessage(connection, {
      v: WS_PROTOCOL_VERSION,
      t: 'lobby.snapshot',
      ...view,
    })
  }

  getLobbyView(userId: string): LobbyView | null {
    const user = this.store.getUserById(userId)
    if (!user) {
      return null
    }

    const friendIds = this.store.getFriendIds(userId)
    const friends: FriendPresence[] = []
    for (const friendId of friendIds) {
      const friend = this.store.getUserById(friendId)
      if (!friend) {
        continue
      }
      const visible = !friend.settings.invisible
      friends.push({
        id: friend.id,
        nickname: friend.nickname,
        online: visible && this.connections.has(friendId),
        room: visible ? this.rooms.getCurrentRoomRef(friendId) : null,
      })
    }

    const pending = this.store.getPendingRequests(userId)
    const incoming: IncomingFriendRequest[] = []
    for (const request of pending.incoming) {
      const from = this.store.getPublicUser(request.fromId)
      if (from) {
        incoming.push({ id: request.id, from, createdAt: request.createdAt })
      }
    }
    const outgoing: OutgoingFriendRequest[] = []
    for (const request of pending.outgoing) {
      const to = this.store.getPublicUser(request.toId)
      if (to) {
        outgoing.push({ id: request.id, to, createdAt: request.createdAt })
      }
    }

    return {
      user: this.store.toSelfUser(user),
      livingRooms: this.rooms.listLivingRooms(),
      bedroomSummary: this.rooms.getBedroomSummary(),
      friends,
      friendRequests: { incoming, outgoing },
      currentRoomId: this.rooms.getCurrentRoomId(userId),
    }
  }

  private sendError(connection: Connection, code: string, message: string): void {
    this.sendMessage(connection, {
      v: WS_PROTOCOL_VERSION,
      t: 'error',
      code,
      message,
    })
  }

  private sendMessage(connection: Connection, message: ServerMessage): void {
    this.sendEncoded(connection, encode(message))
  }

  private sendEncoded(connection: Connection, encoded: Uint8Array): void {
    if (connection.socket.readyState !== WebSocket.OPEN) {
      return
    }
    try {
      connection.socket.send(encoded)
    } catch (error) {
      this.logger.error(error, 'Failed to send WebSocket message')
    }
  }
}
