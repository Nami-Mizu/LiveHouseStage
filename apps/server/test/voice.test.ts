import assert from 'node:assert/strict'
import { test } from 'node:test'
import { VOICE_TOKEN_TTL_SECONDS, type VoiceCredentials, WS_PROTOCOL_VERSION } from '@lhs/protocol'
import { TokenVerifier } from 'livekit-server-sdk'
import { type LiveKitConfig, loadConfig } from '../src/config.ts'
import { withTestServer } from './helpers.ts'

type ErrorBody = { error: { code: string; message: string } }

const livekit: LiveKitConfig = {
  url: 'ws://127.0.0.1:7880',
  apiKey: 'devkey',
  apiSecret: 'test-secret-for-livekit-token-issuance',
}

interface VoiceClaims {
  sub?: string
  name?: string
  iss?: string
  exp?: number
  nbf?: number
  video?: {
    room?: string
    roomJoin?: boolean
    canPublish?: boolean
    canSubscribe?: boolean
  }
}

test('config accepts complete LiveKit settings and rejects partial or invalid settings', () => {
  assert.deepEqual(
    loadConfig({
      LIVEKIT_URL: livekit.url,
      LIVEKIT_API_KEY: livekit.apiKey,
      LIVEKIT_API_SECRET: livekit.apiSecret,
    }).livekit,
    livekit,
  )
  assert.equal(loadConfig({}).livekit, null)
  assert.throws(() => loadConfig({ LIVEKIT_URL: livekit.url }), /需要同时设置/)
  assert.throws(
    () => loadConfig({ LIVEKIT_URL: livekit.url, LIVEKIT_API_KEY: 'only-key' }),
    /需要同时设置/,
  )
  assert.throws(
    () =>
      loadConfig({
        LIVEKIT_URL: 'https://livekit.example.com',
        LIVEKIT_API_KEY: livekit.apiKey,
        LIVEKIT_API_SECRET: livekit.apiSecret,
      }),
    /ws:\/\/ 或 wss:\/\//,
  )
})

test('voice endpoints report disabled when LiveKit is not configured', async () => {
  await withTestServer({ livingRooms: 1, bedroomRooms: 1 }, async (server) => {
    const anonymous = await server.request<ErrorBody>('/api/voice/status')
    assert.equal(anonymous.status, 401)

    const alice = await server.register('Alice')
    const status = await server.request<{ enabled: boolean }>('/api/voice/status', {
      cookie: alice.cookie,
    })
    assert.equal(status.status, 200)
    assert.equal(status.data.enabled, false)

    const token = await server.request<ErrorBody>('/api/voice/token', {
      method: 'POST',
      cookie: alice.cookie,
    })
    assert.equal(token.status, 503)
    assert.equal(token.data.error.code, 'VOICE_UNAVAILABLE')
  })
})

test('voice token is only issued for the room the player has joined', async () => {
  await withTestServer({ livingRooms: 1, bedroomRooms: 1, livekit }, async (server) => {
    const alice = await server.register('Alice')

    const beforeJoin = await server.request<ErrorBody>('/api/voice/token', {
      method: 'POST',
      cookie: alice.cookie,
    })
    assert.equal(beforeJoin.status, 409)
    assert.equal(beforeJoin.data.error.code, 'NOT_IN_ROOM')

    const client = await server.connect(alice.cookie)
    await client.next('lobby.snapshot')
    client.send({ v: WS_PROTOCOL_VERSION, t: 'lobby.join', option: 'living-auto' })
    await client.next('room.joined')

    const response = await server.request<VoiceCredentials>('/api/voice/token', {
      method: 'POST',
      cookie: alice.cookie,
    })
    assert.equal(response.status, 200)
    assert.equal(response.data.url, livekit.url)
    assert.equal(response.data.roomId, 'living-01')
    assert.ok(response.data.token.length > 0)

    const verifier = new TokenVerifier(livekit.apiKey, livekit.apiSecret)
    const claims = (await verifier.verify(response.data.token)) as unknown as VoiceClaims
    assert.equal(claims.sub, alice.user.id)
    assert.equal(claims.name, 'Alice')
    assert.equal(claims.iss, livekit.apiKey)
    assert.equal(claims.video?.room, 'living-01')
    assert.equal(claims.video?.roomJoin, true)
    assert.equal(claims.video?.canPublish, true)
    assert.equal(claims.video?.canSubscribe, true)
    assert.ok(typeof claims.exp === 'number')
    assert.ok(typeof claims.nbf === 'number')
    const ttl = (claims.exp ?? 0) - (claims.nbf ?? 0)
    assert.ok(ttl >= VOICE_TOKEN_TTL_SECONDS - 5 && ttl <= VOICE_TOKEN_TTL_SECONDS + 5)

    client.send({ v: WS_PROTOCOL_VERSION, t: 'room.leave' })
    await client.next('room.left')

    const afterLeave = await server.request<ErrorBody>('/api/voice/token', {
      method: 'POST',
      cookie: alice.cookie,
    })
    assert.equal(afterLeave.status, 409)
    assert.equal(afterLeave.data.error.code, 'NOT_IN_ROOM')
  })
})
