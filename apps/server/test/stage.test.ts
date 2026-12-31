import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  STAGE_DEFAULT_EXPRESSION_ID,
  STAGE_INITIAL_POSITION,
  STAGE_WALK_BOUNDS,
  WS_PROTOCOL_VERSION,
} from '@lhs/protocol'
import { withTestServer } from './helpers.ts'

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

test('stage poses and actions are synced to every room member', async () => {
  await withTestServer({ livingRooms: 1, bedroomRooms: 0 }, async (server) => {
    const alice = await server.register('Alice')
    const bob = await server.register('Bob')

    const aliceClient = await server.connect(alice.cookie)
    await aliceClient.next('lobby.snapshot')
    const bobClient = await server.connect(bob.cookie)
    await bobClient.next('lobby.snapshot')
    await aliceClient.next('lobby.snapshot')

    aliceClient.send({ v: WS_PROTOCOL_VERSION, t: 'lobby.join', option: 'living-auto' })
    const aliceJoined = await aliceClient.next('room.joined')
    assert.equal(aliceJoined.room.id, 'living-01')
    const aliceState = await aliceClient.next('room.state')
    assert.deepEqual(aliceState.actors, [
      {
        id: alice.user.id,
        ...STAGE_INITIAL_POSITION,
        facing: 1,
        moving: false,
        expressionId: STAGE_DEFAULT_EXPRESSION_ID,
      },
    ])

    bobClient.send({ v: WS_PROTOCOL_VERSION, t: 'lobby.join', option: 'living-auto' })
    await bobClient.next('room.joined')
    const bobState = await bobClient.next('room.state')
    assert.deepEqual(
      bobState.actors.map((actor) => actor.id),
      [alice.user.id, bob.user.id],
    )
    await aliceClient.next('room.state', (message) => message.actors.length === 2)

    aliceClient.send({
      v: WS_PROTOCOL_VERSION,
      t: 'stage.update',
      x: 0.4,
      y: 0.8,
      facing: -1,
      moving: true,
      expressionId: 'blush',
    })
    const updated = await bobClient.next('room.state', (message) =>
      message.actors.some(
        (actor) =>
          actor.id === alice.user.id &&
          actor.x === 0.4 &&
          actor.facing === -1 &&
          actor.expressionId === 'blush',
      ),
    )
    assert.equal(updated.roomId, 'living-01')
    assert.deepEqual(
      updated.actors.find((actor) => actor.id === alice.user.id),
      {
        id: alice.user.id,
        x: 0.4,
        y: 0.8,
        facing: -1,
        moving: true,
        expressionId: 'blush',
      },
    )

    bobClient.send({ v: WS_PROTOCOL_VERSION, t: 'stage.action', motionId: 'wave' })
    const aliceAction = await aliceClient.next(
      'stage.action',
      (message) => message.userId === bob.user.id,
    )
    assert.equal(aliceAction.motionId, 'wave')
    assert.equal(aliceAction.roomId, 'living-01')
    await bobClient.next('stage.action', (message) => message.userId === bob.user.id)

    bobClient.send({
      v: WS_PROTOCOL_VERSION,
      t: 'stage.update',
      x: STAGE_WALK_BOUNDS.xMax,
      y: STAGE_WALK_BOUNDS.yMax,
      facing: 1,
      moving: false,
      expressionId: 'default',
    })
    await aliceClient.next('room.state', (message) =>
      message.actors.some(
        (actor) => actor.id === bob.user.id && actor.x === STAGE_WALK_BOUNDS.xMax,
      ),
    )

    aliceClient.send({
      v: WS_PROTOCOL_VERSION,
      t: 'stage.update',
      x: 0.5,
      y: 0.1,
      facing: 1,
      moving: false,
      expressionId: 'default',
    })
    const invalid = await aliceClient.next('error')
    assert.equal(invalid.code, 'INVALID_MESSAGE')

    aliceClient.send({ v: WS_PROTOCOL_VERSION, t: 'room.leave' })
    await aliceClient.next('room.left')
    await bobClient.next('room.members', (message) => message.members.length === 1)
    await bobClient.next('room.state', (message) => message.actors.length === 1)

    aliceClient.send({ v: WS_PROTOCOL_VERSION, t: 'stage.action', motionId: 'wave' })
    const notInRoom = await aliceClient.next('error')
    assert.equal(notInRoom.code, 'NOT_IN_ROOM')
  })
})

test('room state is broadcast at roughly 20 Hz', async () => {
  await withTestServer({ livingRooms: 1, bedroomRooms: 0 }, async (server) => {
    const alice = await server.register('Alice')
    const client = await server.connect(alice.cookie)
    await client.next('lobby.snapshot')

    client.send({ v: WS_PROTOCOL_VERSION, t: 'lobby.join', option: 'living-auto' })
    await client.next('room.joined')
    await client.next('room.state')
    client.drainQueued('room.state')

    await sleep(600)
    const queuedStates = client.countQueued('room.state')
    assert.ok(
      queuedStates >= 7 && queuedStates <= 18,
      `expected about 12 room.state messages in 600ms, got ${queuedStates}`,
    )
  })
})
