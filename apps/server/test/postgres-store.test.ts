import assert from 'node:assert/strict'
import test from 'node:test'
import { NICKNAME_CHANGE_COOLDOWN_MS } from '@lhs/protocol'
import { AppError } from '../src/errors.ts'
import { runMigrations } from '../src/migrations.ts'
import { createPGliteStore, PGliteDatabase } from './pglite.ts'

function assertAppError(code: string, statusCode: number) {
  return (error: unknown): boolean =>
    error instanceof AppError && error.code === code && error.statusCode === statusCode
}

test('migrations create the persistent schema and are idempotent', async () => {
  const database = await PGliteDatabase.create()
  try {
    assert.deepEqual(await runMigrations(database), ['001_initial.sql', '002_account_security.sql'])
    assert.deepEqual(await runMigrations(database), [])

    const tables = await database.query<{ table_name: string }>(
      `
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
        ORDER BY table_name
      `,
    )
    assert.deepEqual(
      tables.rows.map((row) => row.table_name),
      [
        'auth_tokens',
        'blocks',
        'friend_requests',
        'friendships',
        'schema_migrations',
        'sessions',
        'users',
      ],
    )
  } finally {
    await database.close()
  }
})

test('PostgresStore persists identities, sessions, nickname rules, and settings', async () => {
  const { database, store } = await createPGliteStore()
  try {
    const now = Date.parse('2026-01-01T00:00:00.000Z')
    const alice = await store.createUser({
      email: 'Alice@Example.com',
      nickname: 'Alice',
      passwordHash: 'hash-alice',
    })
    const bob = await store.createUser({
      email: 'bob@example.com',
      nickname: 'Bob',
      passwordHash: 'hash-bob',
    })

    assert.equal(alice.email, 'alice@example.com')
    assert.equal(alice.nicknameChangedAt, null)
    assert.equal((await store.getUserByEmail('alice@example.com'))?.id, alice.id)
    assert.equal((await store.getUserById(alice.id))?.friendCode, alice.friendCode)

    await assert.rejects(
      store.createUser({
        email: 'alice@example.com',
        nickname: 'Alice2',
        passwordHash: 'hash',
      }),
      assertAppError('EMAIL_TAKEN', 409),
    )
    await assert.rejects(
      store.createUser({
        email: 'other@example.com',
        nickname: 'alice',
        passwordHash: 'hash',
      }),
      assertAppError('NICKNAME_TAKEN', 409),
    )

    const session = await store.createSession(alice.id, 60_000)
    assert.equal((await store.getUserBySessionToken(session.token))?.id, alice.id)
    await store.deleteSession(session.token)
    assert.equal(await store.getUserBySessionToken(session.token), undefined)

    await assert.rejects(
      store.updateNickname(alice.id, 'Alice', now),
      assertAppError('NICKNAME_UNCHANGED', 400),
    )
    const firstChange = await store.updateNickname(alice.id, 'Alice2', now)
    assert.equal(firstChange.nickname, 'Alice2')
    assert.equal(firstChange.nicknameChangedAt, new Date(now).toISOString())

    await store.createUser({
      email: 'carol@example.com',
      nickname: 'Alice',
      passwordHash: 'hash-carol',
    })
    await assert.rejects(
      store.updateNickname(alice.id, 'Alice3', now + NICKNAME_CHANGE_COOLDOWN_MS - 1),
      assertAppError('NICKNAME_CHANGE_TOO_SOON', 429),
    )
    await assert.rejects(
      store.updateNickname(alice.id, 'bob', now + NICKNAME_CHANGE_COOLDOWN_MS),
      assertAppError('NICKNAME_TAKEN', 409),
    )
    const secondChange = await store.updateNickname(
      alice.id,
      'Alice3',
      now + NICKNAME_CHANGE_COOLDOWN_MS,
    )
    assert.equal(secondChange.nickname, 'Alice3')

    const updated = await store.updateSettings(alice.id, { invisible: true })
    assert.equal(updated.settings.invisible, true)
    assert.equal(updated.settings.allowFriendJoin, true)
    assert.equal((await store.getUserById(bob.id))?.settings.invisible, false)
  } finally {
    await database.close()
  }
})

test('PostgresStore persists friend requests, friendships, and blocks', async () => {
  const { database, store } = await createPGliteStore()
  try {
    const alice = await store.createUser({
      email: 'alice@example.com',
      nickname: 'Alice',
      passwordHash: 'hash-alice',
    })
    const bob = await store.createUser({
      email: 'bob@example.com',
      nickname: 'Bob',
      passwordHash: 'hash-bob',
    })

    const request = await store.sendFriendRequest(alice.id, bob.id)
    await assert.rejects(
      store.sendFriendRequest(bob.id, alice.id),
      assertAppError('REQUEST_EXISTS', 409),
    )
    const pendingForBob = await store.getPendingRequests(bob.id)
    assert.equal(pendingForBob.incoming.length, 1)
    assert.equal(pendingForBob.incoming[0]?.id, request.id)

    const accepted = await store.respondFriendRequest(request.id, bob.id, true)
    assert.equal(accepted.accepted, true)
    assert.equal(await store.areFriends(alice.id, bob.id), true)
    assert.deepEqual(await store.getFriendIds(alice.id), [bob.id])
    assert.deepEqual(await store.getFriendIds(bob.id), [alice.id])

    await store.blockUser(alice.id, bob.id)
    assert.equal(await store.areFriends(alice.id, bob.id), false)
    assert.equal(await store.isBlockedBetween(alice.id, bob.id), true)
    assert.deepEqual(await store.getBlockedIds(alice.id), [bob.id])
    await assert.rejects(store.sendFriendRequest(alice.id, bob.id), assertAppError('BLOCKED', 403))

    await store.unblockUser(alice.id, bob.id)
    assert.equal(await store.isBlockedBetween(alice.id, bob.id), false)
    const nextRequest = await store.sendFriendRequest(alice.id, bob.id)
    assert.equal(nextRequest.fromId, alice.id)
  } finally {
    await database.close()
  }
})

test('PostgresStore issues and consumes one-time account security tokens', async () => {
  const { database, store } = await createPGliteStore()
  try {
    const alice = await store.createUser({
      email: 'alice@example.com',
      nickname: 'Alice',
      passwordHash: 'old-hash',
    })
    const session = await store.createSession(alice.id, 60_000)

    const verification = await store.createEmailVerificationToken(alice.id, 60_000)
    const verified = await store.verifyEmailWithToken(verification.token)
    assert.ok(verified.emailVerifiedAt)
    await assert.rejects(
      store.verifyEmailWithToken(verification.token),
      assertAppError('INVALID_TOKEN', 400),
    )

    const reset = await store.createPasswordResetToken(alice.id, 60_000)
    await store.resetPasswordWithToken(reset.token, 'new-hash')
    assert.equal((await store.getUserById(alice.id))?.passwordHash, 'new-hash')
    assert.equal(await store.getUserBySessionToken(session.token), undefined)
    await assert.rejects(
      store.resetPasswordWithToken(reset.token, 'another-hash'),
      assertAppError('INVALID_TOKEN', 400),
    )
  } finally {
    await database.close()
  }
})
