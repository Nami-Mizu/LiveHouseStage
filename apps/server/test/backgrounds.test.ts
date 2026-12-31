import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { BackgroundAssetService, encryptBackground } from '../src/backgrounds.ts'
import { type BackgroundConfig, loadConfig } from '../src/config.ts'
import { withTestServer } from './helpers.ts'

type ErrorBody = { error: { code: string; message: string } }

function createFixture(key: Buffer): {
  background: BackgroundConfig
  directory: string
  plain: Buffer
  sceneId: string
} {
  const directory = mkdtempSync(path.join(tmpdir(), 'lhs-backgrounds-'))
  const sceneId = 'livingroom-day'
  const file = `${sceneId}.png.enc`
  const plain = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])
  writeFileSync(path.join(directory, file), encryptBackground(sceneId, plain, key))
  writeFileSync(
    path.join(directory, 'manifest.json'),
    `${JSON.stringify(
      {
        version: 1,
        algorithm: 'aes-256-gcm',
        keyFingerprint: createHash('sha256').update(key).digest('hex'),
        assets: {
          [sceneId]: {
            file,
            mime: 'image/png',
            sourceSha256: createHash('sha256').update(plain).digest('hex'),
            plainBytes: plain.length,
          },
        },
      },
      null,
      2,
    )}\n`,
  )
  return { background: { key, directory }, directory, plain, sceneId }
}

test('background config accepts a 32-byte base64 key and rejects invalid keys', () => {
  const key = Buffer.alloc(32, 3)
  const config = loadConfig({ LHS_ASSET_KEY: key.toString('base64') })
  assert.deepEqual(config.backgrounds?.key, key)
  assert.match(config.backgrounds?.directory ?? '', /content[\\/]backgrounds$/)
  assert.equal(loadConfig({}).backgrounds, null)
  assert.throws(
    () => loadConfig({ LHS_ASSET_KEY: Buffer.alloc(31, 1).toString('base64') }),
    /32 字节/,
  )
  assert.throws(() => loadConfig({ LHS_ASSET_KEY: `${key.toString('base64')}!` }), /32 字节/)
})

test('background service rejects a mismatched key and decrypts with the configured key', async () => {
  const fixture = createFixture(Buffer.alloc(32, 11))
  try {
    assert.throws(
      () => new BackgroundAssetService({ key: Buffer.alloc(32, 12), directory: fixture.directory }),
      /密钥指纹不匹配/,
    )
    const service = new BackgroundAssetService(fixture.background)
    const result = await service.read(fixture.sceneId)
    assert.deepEqual(result.bytes, fixture.plain)
    assert.equal(result.mime, 'image/png')
  } finally {
    rmSync(fixture.directory, { recursive: true, force: true })
  }
})

test('background endpoint requires login and serves decrypted bytes after authentication', async () => {
  const fixture = createFixture(Buffer.alloc(32, 13))
  try {
    await withTestServer(
      { livingRooms: 1, bedroomRooms: 1, backgrounds: fixture.background },
      async (server) => {
        const anonymous = await fetch(`${server.baseUrl}/api/backgrounds/${fixture.sceneId}.png`)
        assert.equal(anonymous.status, 401)

        const alice = await server.register('Alice')
        const response = await fetch(`${server.baseUrl}/api/backgrounds/${fixture.sceneId}.png`, {
          headers: { cookie: alice.cookie },
        })
        assert.equal(response.status, 200)
        assert.match(response.headers.get('content-type') ?? '', /^image\/png/)
        assert.equal(response.headers.get('cache-control'), 'private, max-age=3600')
        assert.deepEqual(Buffer.from(await response.arrayBuffer()), fixture.plain)

        const missing = await server.request<ErrorBody>('/api/backgrounds/does-not-exist.png', {
          cookie: alice.cookie,
        })
        assert.equal(missing.status, 404)
        assert.equal(missing.data.error.code, 'BACKGROUND_NOT_FOUND')
      },
    )
  } finally {
    rmSync(fixture.directory, { recursive: true, force: true })
  }
})

test('background endpoint reports unavailable when no background key is configured', async () => {
  await withTestServer({ livingRooms: 1, bedroomRooms: 1 }, async (server) => {
    const alice = await server.register('Alice')
    const response = await server.request<ErrorBody>('/api/backgrounds/modern-day.jpg', {
      cookie: alice.cookie,
    })
    assert.equal(response.status, 503)
    assert.equal(response.data.error.code, 'BACKGROUNDS_UNAVAILABLE')
  })
})
