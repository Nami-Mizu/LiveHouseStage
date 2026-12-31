import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SelfUser } from '@lhs/protocol'
import { getWebSocketRejectionStatus, withTestServer } from './helpers.ts'

type ErrorBody = { error: { code: string; message: string } }

test('register creates a user and an HttpOnly session cookie', async () => {
  await withTestServer({ livingRooms: 1, bedroomRooms: 1 }, async (server) => {
    const response = await fetch(`${server.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.com',
        password: 'password123',
        nickname: 'Alice',
      }),
    })
    assert.equal(response.status, 201)
    const setCookie = response.headers.get('set-cookie') ?? ''
    assert.match(setCookie, /lhs_session=/)
    assert.match(setCookie, /HttpOnly/i)
    assert.match(setCookie, /SameSite=Lax/i)
    assert.match(setCookie, /Path=\//i)
    const cookie = setCookie.split(';')[0]
    assert.ok(cookie)

    const body = (await response.json()) as { user: SelfUser }
    assert.equal(body.user.nickname, 'Alice')
    assert.equal(body.user.email, 'alice@example.com')
    assert.equal(body.user.friendCode.length, 8)
    assert.deepEqual(body.user.settings, { invisible: false, allowFriendJoin: true })
    assert.equal('passwordHash' in body.user, false)

    const session = await server.request<{ user: SelfUser | null }>('/api/auth/session', {
      cookie,
    })
    assert.equal(session.status, 200)
    assert.equal(session.data.user?.id, body.user.id)

    const anonymous = await server.request<{ user: SelfUser | null }>('/api/auth/session')
    assert.equal(anonymous.status, 200)
    assert.equal(anonymous.data.user, null)
  })
})

test('register rejects duplicate email, duplicate nickname, and weak passwords', async () => {
  await withTestServer({ livingRooms: 1, bedroomRooms: 1 }, async (server) => {
    await server.register('Alice', { email: 'alice@example.com' })

    const duplicateEmail = await server.request<ErrorBody>('/api/auth/register', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'password123', nickname: 'Alicia' },
    })
    assert.equal(duplicateEmail.status, 409)
    assert.equal(duplicateEmail.data.error.code, 'EMAIL_TAKEN')

    const duplicateNickname = await server.request<ErrorBody>('/api/auth/register', {
      method: 'POST',
      body: { email: 'other@example.com', password: 'password123', nickname: 'alice' },
    })
    assert.equal(duplicateNickname.status, 409)
    assert.equal(duplicateNickname.data.error.code, 'NICKNAME_TAKEN')

    const shortPassword = await server.request<ErrorBody>('/api/auth/register', {
      method: 'POST',
      body: { email: 'short@example.com', password: 'short', nickname: 'Shorty' },
    })
    assert.equal(shortPassword.status, 400)
    assert.equal(shortPassword.data.error.code, 'INVALID_INPUT')
  })
})

test('logout revokes the session; login checks the password and issues a new cookie', async () => {
  await withTestServer({ livingRooms: 1, bedroomRooms: 1 }, async (server) => {
    const alice = await server.register('Alice')

    const logout = await server.request<null>('/api/auth/logout', {
      method: 'POST',
      cookie: alice.cookie,
    })
    assert.equal(logout.status, 204)

    const afterLogout = await server.request<{ user: SelfUser | null }>('/api/auth/session', {
      cookie: alice.cookie,
    })
    assert.equal(afterLogout.status, 200)
    assert.equal(afterLogout.data.user, null)

    const wrongPassword = await server.request<ErrorBody>('/api/auth/login', {
      method: 'POST',
      body: { email: alice.email, password: 'wrong-password' },
    })
    assert.equal(wrongPassword.status, 401)
    assert.equal(wrongPassword.data.error.code, 'INVALID_CREDENTIALS')

    const unknownEmail = await server.request<ErrorBody>('/api/auth/login', {
      method: 'POST',
      body: { email: 'nobody@example.com', password: alice.password },
    })
    assert.equal(unknownEmail.status, 401)
    assert.equal(unknownEmail.data.error.code, 'INVALID_CREDENTIALS')

    const loggedIn = await server.login(alice.email, alice.password)
    assert.equal(loggedIn.user.id, alice.user.id)
    assert.notEqual(loggedIn.cookie, alice.cookie)

    const session = await server.request<{ user: SelfUser | null }>('/api/auth/session', {
      cookie: loggedIn.cookie,
    })
    assert.equal(session.status, 200)
    assert.equal(session.data.user?.id, alice.user.id)
  })
})

test('authenticated lobby and settings routes require a session', async () => {
  await withTestServer({ livingRooms: 1, bedroomRooms: 1 }, async (server) => {
    const anonymousLobby = await server.request<ErrorBody>('/api/lobby')
    assert.equal(anonymousLobby.status, 401)
    assert.equal(anonymousLobby.data.error.code, 'UNAUTHENTICATED')

    const anonymousSettings = await server.request<ErrorBody>('/api/me/settings', {
      method: 'PATCH',
      body: { invisible: true },
    })
    assert.equal(anonymousSettings.status, 401)

    const alice = await server.register('Alice')
    const invalidSettings = await server.request<ErrorBody>('/api/me/settings', {
      method: 'PATCH',
      cookie: alice.cookie,
      body: {},
    })
    assert.equal(invalidSettings.status, 400)
    assert.equal(invalidSettings.data.error.code, 'INVALID_INPUT')

    const updated = await server.request<{ user: SelfUser }>('/api/me/settings', {
      method: 'PATCH',
      cookie: alice.cookie,
      body: { invisible: true, allowFriendJoin: false },
    })
    assert.equal(updated.status, 200)
    assert.deepEqual(updated.data.user.settings, {
      invisible: true,
      allowFriendJoin: false,
    })

    const lobby = await server.getLobby(alice.cookie)
    assert.deepEqual(lobby.user.settings, { invisible: true, allowFriendJoin: false })
  })
})

test('WebSocket rejects missing or invalid sessions before upgrading', async () => {
  await withTestServer({ livingRooms: 1, bedroomRooms: 1 }, async (server) => {
    const alice = await server.register('Alice')

    assert.equal(await getWebSocketRejectionStatus(server.wsUrl), 401)
    assert.equal(await getWebSocketRejectionStatus(server.wsUrl, 'lhs_session=not-a-token'), 401)

    const client = await server.connect(alice.cookie)
    const view = await client.next('lobby.snapshot')
    assert.equal(view.user.id, alice.user.id)
    assert.equal(view.livingRooms.length, 1)
    await client.close()
  })
})
