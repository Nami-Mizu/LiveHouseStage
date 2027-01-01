import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import type { AvatarModelSummary } from '@lhs/protocol'
import { AvatarModelService } from '../src/avatar-models.ts'
import { loadConfig } from '../src/config.ts'
import { AppError } from '../src/errors.ts'
import { withTestServer } from './helpers.ts'

type ErrorBody = { error: { code: string; message: string } }

interface ModelFixtureOptions {
  folder: string
  name?: string
  valid?: boolean
  texture?: Buffer
}

function createModel(root: string, options: ModelFixtureOptions): void {
  const directory = path.join(root, options.folder)
  mkdirSync(directory, { recursive: true })
  if (options.valid === false) {
    writeFileSync(path.join(directory, 'model3.json'), '{not-json')
    return
  }

  writeFileSync(
    path.join(directory, 'model3.json'),
    JSON.stringify({
      Version: 3,
      Name: options.name ?? options.folder,
      FileReferences: {
        Moc: 'model.moc3',
        Textures: ['textures/texture_00.png'],
      },
    }),
  )
  mkdirSync(path.join(directory, 'textures'), { recursive: true })
  writeFileSync(
    path.join(directory, 'textures', 'texture_00.png'),
    options.texture ?? Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]),
  )
}

async function expectModelReadError(
  service: AvatarModelService,
  modelId: string,
  filePath: string,
  code = 'AVATAR_MODEL_FILE_NOT_FOUND',
): Promise<void> {
  await assert.rejects(
    () => service.read(modelId, filePath),
    (error: unknown) => {
      assert.ok(error instanceof AppError)
      assert.equal(error.code, code)
      return true
    },
  )
}

test('avatar model config reads the default directory and honors LHS_AVATAR_DIR', () => {
  assert.match(loadConfig({}).avatarDirectory, /content[\\/]avatars[\\/]custom$/)
  assert.equal(loadConfig({ LHS_AVATAR_DIR: './models' }).avatarDirectory, path.resolve('./models'))
})

test('avatar model service lists folders containing model3 metadata and rejects traversal', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'lhs-avatar-models-'))
  try {
    createModel(root, { folder: 'alpha', name: 'Alpha' })
    createModel(root, { folder: 'beta', name: 'Beta' })
    createModel(root, { folder: 'broken', valid: false })
    mkdirSync(path.join(root, 'empty'))
    createModel(root, { folder: '.hidden', name: 'Hidden' })
    writeFileSync(path.join(root, 'README.md'), 'not a model')

    const service = new AvatarModelService(root)
    const listed = await service.list()
    assert.deepEqual(
      listed.map((model) => [model.id, model.name]),
      [
        ['alpha', 'Alpha'],
        ['beta', 'Beta'],
      ],
    )
    assert.equal(listed[0]?.modelUrl, '/api/avatar-models/alpha/files/model3.json')

    createModel(root, { folder: 'gamma', name: 'Gamma' })
    assert.deepEqual(
      (await service.list()).map((model) => model.id),
      ['alpha', 'beta', 'gamma'],
    )

    const modelFile = await service.read('alpha', 'model3.json')
    assert.match(modelFile.mime, /^application\/json/)
    assert.match(modelFile.bytes.toString('utf8'), /"Name":"Alpha"/)
    const texture = await service.read('alpha', 'textures/texture_00.png')
    assert.equal(texture.mime, 'image/png')
    assert.equal(texture.bytes.length, 8)

    await expectModelReadError(service, 'alpha', '../secret.txt')
    await expectModelReadError(service, 'alpha', 'textures/../../secret.txt')
    await expectModelReadError(service, 'alpha', 'textures')
    await expectModelReadError(service, 'missing', 'model3.json', 'AVATAR_MODEL_NOT_FOUND')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('avatar model endpoint requires login and serves listed model files', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'lhs-avatar-models-api-'))
  try {
    createModel(root, { folder: 'alpha', name: 'Alpha', texture: Buffer.from('model-texture') })
    await withTestServer(
      { livingRooms: 1, bedroomRooms: 1, avatarDirectory: root },
      async (server) => {
        const anonymousList = await fetch(`${server.baseUrl}/api/avatar-models`)
        assert.equal(anonymousList.status, 401)

        const alice = await server.register('Alice')
        const listResponse = await fetch(`${server.baseUrl}/api/avatar-models`, {
          headers: { cookie: alice.cookie },
        })
        assert.equal(listResponse.status, 200)
        assert.equal(listResponse.headers.get('cache-control'), 'no-store')
        const list = (await listResponse.json()) as { models: AvatarModelSummary[] }
        assert.equal(list.models.length, 1)
        const model = list.models[0]
        assert.ok(model)
        assert.equal(model.id, 'alpha')
        assert.equal(model.name, 'Alpha')
        assert.equal(model.modelUrl, '/api/avatar-models/alpha/files/model3.json')

        const anonymousFile = await fetch(`${server.baseUrl}${model.modelUrl}`)
        assert.equal(anonymousFile.status, 401)

        const modelFile = await fetch(`${server.baseUrl}${model.modelUrl}`, {
          headers: { cookie: alice.cookie },
        })
        assert.equal(modelFile.status, 200)
        assert.match(modelFile.headers.get('content-type') ?? '', /^application\/json/)
        assert.equal(modelFile.headers.get('cache-control'), 'private, max-age=300')
        assert.equal(modelFile.headers.get('x-content-type-options'), 'nosniff')
        assert.match(await modelFile.text(), /"Name":"Alpha"/)

        const texture = await fetch(
          `${server.baseUrl}/api/avatar-models/alpha/files/textures/texture_00.png`,
          { headers: { cookie: alice.cookie } },
        )
        assert.equal(texture.status, 200)
        assert.match(texture.headers.get('content-type') ?? '', /^image\/png/)
        assert.equal(await texture.text(), 'model-texture')

        const missing = await server.request<ErrorBody>(
          '/api/avatar-models/alpha/files/textures/missing.png',
          { cookie: alice.cookie },
        )
        assert.equal(missing.status, 404)
        assert.equal(missing.data.error.code, 'AVATAR_MODEL_FILE_NOT_FOUND')
      },
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
