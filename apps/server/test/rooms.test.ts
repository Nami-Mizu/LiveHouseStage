import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WS_PROTOCOL_VERSION } from '@lhs/protocol'
import { AppError } from '../src/errors.ts'
import { RoomPool } from '../src/rooms.ts'
import { withTestServer } from './helpers.ts'

function assertAppError(fn: () => unknown, code: string): void {
  assert.throws(fn, (error: unknown) => error instanceof AppError && error.code === code)
}

test('RoomPool seeds fixed numbered rooms and cycles their scenes', () => {
  const pool = new RoomPool({ livingRooms: 4, bedroomRooms: 6 })

  const livingRooms = pool.listLivingRooms()
  assert.equal(livingRooms.length, 4)
  assert.deepEqual(
    livingRooms.map((room) => room.id),
    ['living-01', 'living-02', 'living-03', 'living-04'],
  )
  assert.ok(livingRooms.every((room) => room.capacity === 12))
  assert.deepEqual(
    livingRooms.map((room) => room.sceneKey),
    ['livingroom-day', 'livingroom-night', 'livingroom-midnight-light', 'livingroom-midnight'],
  )

  const firstBedroom = pool.getRoomView('bedroom-001')
  assert.equal(firstBedroom.capacity, 6)
  assert.equal(firstBedroom.displayName, '卧室 1')
  assert.equal(firstBedroom.sceneKey, 'modern-day')
  assert.equal(pool.getRoomView('bedroom-006').sceneKey, 'modern-day')
  assert.deepEqual(pool.getBedroomSummary(), { total: 6, empty: 6, capacity: 6 })

  assert.throws(() => new RoomPool({ livingRooms: 0 }), /客厅数量必须是/)
  assert.throws(() => new RoomPool({ livingRooms: 51 }), /客厅数量必须是/)
  assert.throws(() => new RoomPool({ bedroomRooms: -1 }), /卧室数量必须是/)
  assert.throws(() => new RoomPool({ bedroomRooms: 201 }), /卧室数量必须是/)
  assert.doesNotThrow(() => new RoomPool({ livingRooms: 50, bedroomRooms: 200 }))
})

test('RoomPool auto-matches the fullest living room and enforces capacity', () => {
  const pool = new RoomPool({ livingRooms: 2, bedroomRooms: 2 })
  assert.equal(pool.pickLivingAuto().id, 'living-01')
  pool.addMember('living-01', { id: 'existing', nickname: 'Existing' })
  assert.equal(pool.pickLivingAuto().id, 'living-01')
  assert.equal(pool.pickLivingSpecific('living-02').id, 'living-02')

  for (let index = 1; index <= 11; index += 1) {
    pool.addMember('living-01', { id: `living-1-${index}`, nickname: `L1-${index}` })
  }
  assert.equal(pool.getRoomView('living-01').occupancy, 12)
  assert.equal(pool.pickLivingAuto().id, 'living-02')

  for (let index = 1; index <= 12; index += 1) {
    pool.addMember('living-02', { id: `living-2-${index}`, nickname: `L2-${index}` })
  }
  assert.equal(pool.getRoomView('living-02').occupancy, 12)
  assertAppError(() => pool.pickLivingAuto(), 'NO_LIVING_ROOM')
  assertAppError(() => pool.pickLivingSpecific('living-01'), 'ROOM_FULL')
  assertAppError(() => pool.pickLivingSpecific('living-02'), 'ROOM_FULL')
  assertAppError(() => pool.pickLivingSpecific('bedroom-001'), 'ROOM_NOT_FOUND')
  assertAppError(
    () => pool.addMember('living-01', { id: 'existing', nickname: 'Existing' }),
    'ALREADY_IN_ROOM',
  )
})

test('RoomPool fills empty bedrooms in order and reuses a freed room', () => {
  const pool = new RoomPool({ livingRooms: 1, bedroomRooms: 3 })
  assert.deepEqual(pool.getBedroomSummary(), { total: 3, empty: 3, capacity: 6 })

  const first = pool.pickEmptyBedroom()
  assert.equal(first.id, 'bedroom-001')
  pool.addMember('bedroom-001', { id: 'bed-a', nickname: 'Bed A' })
  assert.equal(pool.pickEmptyBedroom().id, 'bedroom-002')
  pool.addMember('bedroom-002', { id: 'bed-b', nickname: 'Bed B' })
  pool.addMember('bedroom-003', { id: 'bed-c', nickname: 'Bed C' })
  assert.deepEqual(pool.getBedroomSummary(), { total: 3, empty: 0, capacity: 6 })
  assertAppError(() => pool.pickEmptyBedroom(), 'NO_EMPTY_BEDROOM')

  const departure = pool.removeUser('bed-b')
  assert.equal(departure?.roomId, 'bedroom-002')
  assert.deepEqual(departure?.members, [])
  assert.equal(pool.getCurrentRoomId('bed-b'), null)
  assert.equal(pool.getCurrentRoomRef('bed-b'), null)
  assert.equal(pool.removeUser('missing-user'), null)
  assert.deepEqual(pool.getBedroomSummary(), { total: 3, empty: 1, capacity: 6 })
  assert.equal(pool.pickEmptyBedroom().id, 'bedroom-002')

  assert.equal(pool.getCurrentRoomId('bed-a'), 'bedroom-001')
  assert.deepEqual(pool.getCurrentRoomRef('bed-a'), {
    id: 'bedroom-001',
    type: 'bedroom',
    index: 1,
    displayName: '卧室 1',
  })
  assert.equal(pool.getMembers('bedroom-001').length, 1)
  assertAppError(
    () => pool.addMember('bedroom-002', { id: 'bed-a', nickname: 'Bed A' }),
    'ALREADY_IN_ROOM',
  )
})

test('WebSocket joins a specified living room, then auto-prefers the busier room', async () => {
  await withTestServer({ livingRooms: 2, bedroomRooms: 2 }, async (server) => {
    const alice = await server.register('Alice')
    const bob = await server.register('Bob')

    const aliceClient = await server.connect(alice.cookie)
    const aliceInitial = await aliceClient.next('lobby.snapshot')
    assert.equal(aliceInitial.currentRoomId, null)
    assert.equal(aliceInitial.livingRooms.length, 2)
    assert.equal(aliceInitial.bedroomSummary.total, 2)

    const bobClient = await server.connect(bob.cookie)
    const bobInitial = await bobClient.next('lobby.snapshot')
    assert.equal(bobInitial.user.id, bob.user.id)
    // Bob connecting broadcasts a fresh snapshot to Alice.
    await aliceClient.next('lobby.snapshot')

    aliceClient.sendRaw({ v: WS_PROTOCOL_VERSION, t: 'not-a-message' })
    const invalid = await aliceClient.next('error')
    assert.equal(invalid.code, 'INVALID_MESSAGE')

    aliceClient.send({
      v: WS_PROTOCOL_VERSION,
      t: 'lobby.join',
      option: 'living-specific',
      roomId: 'living-99',
    })
    const missingRoom = await aliceClient.next('error')
    assert.equal(missingRoom.code, 'ROOM_NOT_FOUND')

    aliceClient.send({
      v: WS_PROTOCOL_VERSION,
      t: 'lobby.join',
      option: 'living-specific',
      roomId: 'living-02',
    })
    const aliceJoined = await aliceClient.next('room.joined')
    assert.equal(aliceJoined.room.id, 'living-02')
    assert.equal(aliceJoined.room.occupancy, 1)
    assert.deepEqual(aliceJoined.members, [{ id: alice.user.id, nickname: 'Alice' }])
    const aliceAfterJoin = await aliceClient.next(
      'lobby.snapshot',
      (view) => view.currentRoomId === 'living-02',
    )
    assert.equal(aliceAfterJoin.livingRooms.find((room) => room.id === 'living-02')?.occupancy, 1)

    bobClient.send({ v: WS_PROTOCOL_VERSION, t: 'lobby.join', option: 'living-auto' })
    const bobJoined = await bobClient.next('room.joined')
    assert.equal(bobJoined.room.id, 'living-02')
    assert.equal(bobJoined.room.occupancy, 2)
    assert.deepEqual(
      bobJoined.members.map((member) => member.id),
      [alice.user.id, bob.user.id],
    )
    const aliceMembers = await aliceClient.next('room.members')
    assert.equal(aliceMembers.roomId, 'living-02')
    assert.deepEqual(
      aliceMembers.members.map((member) => member.id),
      [alice.user.id, bob.user.id],
    )
    await bobClient.next('lobby.snapshot', (view) => view.currentRoomId === 'living-02')

    bobClient.send({ v: WS_PROTOCOL_VERSION, t: 'lobby.join', option: 'living-auto' })
    const alreadyInRoom = await bobClient.next('error')
    assert.equal(alreadyInRoom.code, 'ALREADY_IN_ROOM')

    bobClient.send({ v: WS_PROTOCOL_VERSION, t: 'chat.send', text: '  晚上好  ' })
    const bobChat = await bobClient.next('chat.message')
    const aliceChat = await aliceClient.next('chat.message')
    assert.equal(bobChat.message.id, aliceChat.message.id)
    assert.equal(aliceChat.message.text, '晚上好')
    assert.equal(aliceChat.message.userId, bob.user.id)
    assert.equal(aliceChat.message.nickname, 'Bob')
    assert.equal(aliceChat.message.roomId, 'living-02')

    aliceClient.send({ v: WS_PROTOCOL_VERSION, t: 'room.leave' })
    const aliceLeft = await aliceClient.next('room.left')
    assert.equal(aliceLeft.roomId, 'living-02')
    const bobMembers = await bobClient.next('room.members')
    assert.equal(bobMembers.roomId, 'living-02')
    assert.deepEqual(bobMembers.members, [{ id: bob.user.id, nickname: 'Bob' }])
    await aliceClient.next('lobby.snapshot', (view) => view.currentRoomId === null)

    aliceClient.send({ v: WS_PROTOCOL_VERSION, t: 'chat.send', text: '还能说话吗' })
    const notInRoom = await aliceClient.next('error')
    assert.equal(notInRoom.code, 'NOT_IN_ROOM')
  })
})

test('bedroom-empty only picks empty rooms, then the client can choose a living room', async () => {
  await withTestServer({ livingRooms: 1, bedroomRooms: 1 }, async (server) => {
    const alice = await server.register('Alice')
    const bob = await server.register('Bob')

    const aliceClient = await server.connect(alice.cookie)
    await aliceClient.next('lobby.snapshot')
    const bobClient = await server.connect(bob.cookie)
    await bobClient.next('lobby.snapshot')
    await aliceClient.next('lobby.snapshot')

    aliceClient.send({ v: WS_PROTOCOL_VERSION, t: 'lobby.join', option: 'bedroom-empty' })
    const aliceJoined = await aliceClient.next('room.joined')
    assert.equal(aliceJoined.room.id, 'bedroom-001')
    assert.equal(aliceJoined.room.type, 'bedroom')
    assert.equal(aliceJoined.room.capacity, 6)
    assert.equal(aliceJoined.room.occupancy, 1)
    const aliceAfterJoin = await aliceClient.next(
      'lobby.snapshot',
      (view) => view.currentRoomId === 'bedroom-001',
    )
    assert.deepEqual(aliceAfterJoin.bedroomSummary, { total: 1, empty: 0, capacity: 6 })

    const bobAfterAlice = await bobClient.next(
      'lobby.snapshot',
      (view) => view.bedroomSummary.empty === 0,
    )
    assert.equal(bobAfterAlice.currentRoomId, null)

    bobClient.send({ v: WS_PROTOCOL_VERSION, t: 'lobby.join', option: 'bedroom-empty' })
    const noEmpty = await bobClient.next('error')
    assert.equal(noEmpty.code, 'NO_EMPTY_BEDROOM')

    bobClient.send({ v: WS_PROTOCOL_VERSION, t: 'lobby.join', option: 'living-auto' })
    const bobJoined = await bobClient.next('room.joined')
    assert.equal(bobJoined.room.id, 'living-01')
    assert.equal(bobJoined.room.occupancy, 1)
  })
})
