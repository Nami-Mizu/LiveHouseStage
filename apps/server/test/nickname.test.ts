import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NICKNAME_CHANGE_COOLDOWN_MS, type SelfUser, WS_PROTOCOL_VERSION } from '@lhs/protocol'
import { AppError } from '../src/errors.ts'
import { MemoryStore } from '../src/store.ts'
import { withTestServer } from './helpers.ts'

type ErrorBody = { error: { code: string; message: string } }

async function assertAppError(
  promise: Promise<unknown>,
  code: string,
  statusCode: number,
): Promise<void> {
  await assert.rejects(
    promise,
    (error: unknown) =>
      error instanceof AppError && error.code === code && error.statusCode === statusCode,
  )
}

test('MemoryStore enforces a 24-hour nickname cooldown and keeps nicknames unique', async () => {
  const store = new MemoryStore()
  const alice = await store.createUser({
    email: 'alice@example.com',
    nickname: 'Alice',
    passwordHash: 'hash',
  })
  const bob = await store.createUser({
    email: 'bob@example.com',
    nickname: 'Bob',
    passwordHash: 'hash',
  })
  const startedAt = Date.parse('2026-01-01T00:00:00.000Z')

  assert.equal(store.toSelfUser(alice).nicknameChangedAt, null)
  await assertAppError(
    store.updateNickname(alice.id, 'Alice', startedAt),
    'NICKNAME_UNCHANGED',
    400,
  )
  await assertAppError(
    store.updateNickname('missing-user', 'Ghost', startedAt),
    'USER_NOT_FOUND',
    404,
  )

  const firstChange = await store.updateNickname(alice.id, ' Alice2 ', startedAt)
  assert.equal(firstChange.nickname, 'Alice2')
  assert.equal(firstChange.nicknameChangedAt, new Date(startedAt).toISOString())
  assert.equal((await store.getUserById(alice.id))?.nickname, 'Alice2')

  // The old nickname lookup is released after a successful change.
  await store.createUser({
    email: 'carol@example.com',
    nickname: 'Alice',
    passwordHash: 'hash',
  })

  await assertAppError(
    store.updateNickname(alice.id, 'Alice3', startedAt + NICKNAME_CHANGE_COOLDOWN_MS - 1),
    'NICKNAME_CHANGE_TOO_SOON',
    429,
  )
  await assertAppError(
    store.updateNickname(alice.id, 'bob', startedAt + NICKNAME_CHANGE_COOLDOWN_MS),
    'NICKNAME_TAKEN',
    409,
  )
  await assertAppError(
    store.updateNickname(bob.id, 'alice2', startedAt + NICKNAME_CHANGE_COOLDOWN_MS),
    'NICKNAME_TAKEN',
    409,
  )

  const secondChange = await store.updateNickname(
    alice.id,
    'Alice3',
    startedAt + NICKNAME_CHANGE_COOLDOWN_MS,
  )
  assert.equal(secondChange.nickname, 'Alice3')
  assert.equal(
    secondChange.nicknameChangedAt,
    new Date(startedAt + NICKNAME_CHANGE_COOLDOWN_MS).toISOString(),
  )
})

test('nickname updates are reflected in live room state, chat, and session data', async () => {
  await withTestServer({ livingRooms: 1, bedroomRooms: 1 }, async (server) => {
    const alice = await server.register('Alice')
    const bob = await server.register('Bob')

    const aliceClient = await server.connect(alice.cookie)
    await aliceClient.next('lobby.snapshot')
    const bobClient = await server.connect(bob.cookie)
    await bobClient.next('lobby.snapshot')
    await aliceClient.next('lobby.snapshot')

    aliceClient.send({ v: WS_PROTOCOL_VERSION, t: 'lobby.join', option: 'living-auto' })
    await aliceClient.next('room.joined')
    await aliceClient.next('lobby.snapshot', (view) => view.currentRoomId === 'living-01')

    bobClient.send({ v: WS_PROTOCOL_VERSION, t: 'lobby.join', option: 'living-auto' })
    await bobClient.next('room.joined')
    await bobClient.next('lobby.snapshot', (view) => view.currentRoomId === 'living-01')
    await aliceClient.next('room.members', (message) => message.members.length === 2)

    const anonymous = await server.request<ErrorBody>('/api/me/nickname', {
      method: 'PATCH',
      body: { nickname: 'Anonymous' },
    })
    assert.equal(anonymous.status, 401)
    assert.equal(anonymous.data.error.code, 'UNAUTHENTICATED')

    const unchanged = await server.request<ErrorBody>('/api/me/nickname', {
      method: 'PATCH',
      cookie: alice.cookie,
      body: { nickname: 'Alice' },
    })
    assert.equal(unchanged.status, 400)
    assert.equal(unchanged.data.error.code, 'NICKNAME_UNCHANGED')

    const updated = await server.request<{ user: SelfUser }>('/api/me/nickname', {
      method: 'PATCH',
      cookie: alice.cookie,
      body: { nickname: 'AliceNew' },
    })
    assert.equal(updated.status, 200)
    assert.equal(updated.data.user.nickname, 'AliceNew')
    assert.ok(updated.data.user.nicknameChangedAt)

    const bobMembers = await bobClient.next(
      'room.members',
      (message) =>
        message.roomId === 'living-01' &&
        message.members.some(
          (member) => member.id === alice.user.id && member.nickname === 'AliceNew',
        ),
    )
    assert.equal(
      bobMembers.members.find((member) => member.id === alice.user.id)?.nickname,
      'AliceNew',
    )
    await aliceClient.next(
      'room.members',
      (message) =>
        message.roomId === 'living-01' &&
        message.members.some(
          (member) => member.id === alice.user.id && member.nickname === 'AliceNew',
        ),
    )
    await aliceClient.next('lobby.snapshot', (view) => view.user.nickname === 'AliceNew')

    aliceClient.send({ v: WS_PROTOCOL_VERSION, t: 'chat.send', text: '我改名了' })
    const bobChat = await bobClient.next(
      'chat.message',
      (message) => message.message.userId === alice.user.id,
    )
    assert.equal(bobChat.message.nickname, 'AliceNew')
    await aliceClient.next('chat.message', (message) => message.message.userId === alice.user.id)

    const limited = await server.request<ErrorBody>('/api/me/nickname', {
      method: 'PATCH',
      cookie: alice.cookie,
      body: { nickname: 'AliceAgain' },
    })
    assert.equal(limited.status, 429)
    assert.equal(limited.data.error.code, 'NICKNAME_CHANGE_TOO_SOON')

    const taken = await server.request<ErrorBody>('/api/me/nickname', {
      method: 'PATCH',
      cookie: bob.cookie,
      body: { nickname: 'AliceNew' },
    })
    assert.equal(taken.status, 409)
    assert.equal(taken.data.error.code, 'NICKNAME_TAKEN')

    const session = await server.request<{ user: SelfUser | null }>('/api/auth/session', {
      cookie: alice.cookie,
    })
    assert.equal(session.status, 200)
    assert.equal(session.data.user?.nickname, 'AliceNew')
  })
})
