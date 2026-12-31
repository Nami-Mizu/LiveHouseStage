import {
  blockUserSchema,
  friendRequestSchema,
  friendRespondSchema,
  loginSchema,
  nicknameUpdateSchema,
  registerSchema,
  settingsSchema,
  type UserPublic,
} from '@lhs/protocol'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  createPasswordHash,
  issueSession,
  requireRequestUser,
  resolveRequestUser,
  revokeSession,
  verifyPassword,
} from './auth.ts'
import type { BackgroundAssetService } from './backgrounds.ts'
import { AppError } from './errors.ts'
import type { Realtime } from './realtime.ts'
import type { MemoryStore } from './store.ts'
import type { VoiceService } from './voice.ts'

interface Parser<T> {
  safeParse(
    input: unknown,
  ):
    | { success: true; data: T }
    | { success: false; error: { issues: ReadonlyArray<{ message: string }> } }
}

function parseInput<T>(schema: Parser<T>, input: unknown): T {
  const result = schema.safeParse(input)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new AppError('INVALID_INPUT', issue?.message ?? '请求参数不正确', 400)
  }
  return result.data
}

const friendIdParamsSchema = z.object({
  friendId: z.string().min(1).max(64),
})

const blockedUserIdParamsSchema = z.object({
  userId: z.string().min(1).max(64),
})

const backgroundAssetParamsSchema = z.object({
  filename: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}\.(png|jpg)$/, '背景素材文件名不正确'),
})

function getErrorStatusCode(error: unknown): number | null {
  if (
    typeof error === 'object' &&
    error !== null &&
    'statusCode' in error &&
    typeof error.statusCode === 'number'
  ) {
    return error.statusCode
  }
  return null
}

export interface HttpRouteDeps {
  store: MemoryStore
  realtime: Realtime
  voice: VoiceService
  backgrounds: BackgroundAssetService | null
  secureCookie: boolean
}

export function registerHttpRoutes(app: FastifyInstance, deps: HttpRouteDeps): void {
  const { store, realtime, voice, backgrounds, secureCookie } = deps

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply
        .code(error.statusCode)
        .send({ error: { code: error.code, message: error.message } })
    }
    const statusCode = getErrorStatusCode(error)
    if (statusCode !== null && statusCode >= 400 && statusCode < 500) {
      return reply
        .code(statusCode)
        .send({ error: { code: 'INVALID_INPUT', message: '请求格式不正确' } })
    }
    request.log.error({ err: error }, 'Unhandled HTTP error')
    return reply.code(500).send({ error: { code: 'INTERNAL_ERROR', message: '服务器内部错误' } })
  })

  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '接口不存在' } })
  })

  app.get('/api/health', async () => ({ ok: true }))

  app.post('/api/auth/register', async (request, reply) => {
    const input = parseInput(registerSchema, request.body)
    if (store.getUserByEmail(input.email)) {
      throw new AppError('EMAIL_TAKEN', '该邮箱已被注册', 409)
    }

    const passwordHash = await createPasswordHash(input.password)
    const user = store.createUser({
      email: input.email,
      nickname: input.nickname,
      passwordHash,
    })
    issueSession(store, reply, user.id, secureCookie)
    return reply.code(201).send({ user: store.toSelfUser(user) })
  })

  app.post('/api/auth/login', async (request, reply) => {
    const input = parseInput(loginSchema, request.body)
    const user = store.getUserByEmail(input.email)
    if (!user || !(await verifyPassword(user.passwordHash, input.password))) {
      throw new AppError('INVALID_CREDENTIALS', '邮箱或密码不正确', 401)
    }

    issueSession(store, reply, user.id, secureCookie)
    return reply.send({ user: store.toSelfUser(user) })
  })

  app.post('/api/auth/logout', async (request, reply) => {
    const user = resolveRequestUser(request, store)
    revokeSession(request, store, reply, secureCookie)
    if (user) {
      realtime.disconnectUser(user.id)
    }
    return reply.code(204).send()
  })

  app.get('/api/auth/session', async (request, reply) => {
    const user = resolveRequestUser(request, store)
    return reply.send({ user: user ? store.toSelfUser(user) : null })
  })

  app.get('/api/backgrounds/:filename', async (request, reply) => {
    requireRequestUser(request, store)
    if (!backgrounds) {
      throw new AppError('BACKGROUNDS_UNAVAILABLE', '背景素材尚未配置', 503)
    }
    const input = parseInput(backgroundAssetParamsSchema, request.params)
    const sceneId = input.filename.replace(/\.(png|jpg)$/, '')
    const asset = await backgrounds.read(sceneId)
    return reply.header('Cache-Control', 'private, max-age=3600').type(asset.mime).send(asset.bytes)
  })

  app.get('/api/lobby', async (request, reply) => {
    const user = requireRequestUser(request, store)
    const view = realtime.getLobbyView(user.id)
    if (!view) {
      throw new AppError('UNAUTHENTICATED', '请先登录', 401)
    }
    return reply.send(view)
  })

  app.patch('/api/me/nickname', async (request, reply) => {
    const user = requireRequestUser(request, store)
    const input = parseInput(nicknameUpdateSchema, request.body)
    const updated = store.updateNickname(user.id, input.nickname)
    realtime.notifyNicknameChanged(user.id)
    return reply.send({ user: updated })
  })

  app.patch('/api/me/settings', async (request, reply) => {
    const user = requireRequestUser(request, store)
    const input = parseInput(settingsSchema, request.body)
    const updated = store.updateSettings(user.id, input)
    realtime.refreshLobby()
    return reply.send({ user: updated })
  })

  app.get('/api/voice/status', async (request, reply) => {
    requireRequestUser(request, store)
    return reply.send({ enabled: voice.enabled })
  })

  app.post('/api/voice/token', async (request, reply) => {
    const user = requireRequestUser(request, store)
    if (!voice.enabled) {
      throw new AppError('VOICE_UNAVAILABLE', '语音服务尚未配置', 503)
    }
    const roomId = realtime.getCurrentRoomId(user.id)
    if (!roomId) {
      throw new AppError('NOT_IN_ROOM', '你还没有进入房间', 409)
    }
    const credentials = await voice.createCredentials({
      roomId,
      userId: user.id,
      nickname: user.nickname,
    })
    return reply.send(credentials)
  })

  app.post('/api/friends/request', async (request, reply) => {
    const user = requireRequestUser(request, store)
    const input = parseInput(friendRequestSchema, request.body)
    const target = store.getUserByFriendCode(input.friendCode)
    if (!target) {
      throw new AppError('FRIEND_CODE_NOT_FOUND', '没有找到这个好友码', 404)
    }

    const friendRequest = store.sendFriendRequest(user.id, target.id)
    realtime.refreshLobby()
    return reply.code(201).send({ requestId: friendRequest.id })
  })

  app.post('/api/friends/respond', async (request, reply) => {
    const user = requireRequestUser(request, store)
    const input = parseInput(friendRespondSchema, request.body)
    store.respondFriendRequest(input.requestId, user.id, input.accept)
    realtime.refreshLobby()
    return reply.send({ ok: true })
  })

  app.delete('/api/friends/:friendId', async (request, reply) => {
    const user = requireRequestUser(request, store)
    const input = parseInput(friendIdParamsSchema, request.params)
    store.removeFriend(user.id, input.friendId)
    realtime.refreshLobby()
    return reply.code(204).send()
  })

  app.get('/api/blocks', async (request, reply) => {
    const user = requireRequestUser(request, store)
    const blocked: UserPublic[] = []
    for (const blockedId of store.getBlockedIds(user.id)) {
      const publicUser = store.getPublicUser(blockedId)
      if (publicUser) {
        blocked.push(publicUser)
      }
    }
    return reply.send({ blocked })
  })

  app.post('/api/blocks', async (request, reply) => {
    const user = requireRequestUser(request, store)
    const input = parseInput(blockUserSchema, request.body)
    store.blockUser(user.id, input.userId)
    realtime.refreshLobby()
    return reply.code(204).send()
  })

  app.delete('/api/blocks/:userId', async (request, reply) => {
    const user = requireRequestUser(request, store)
    const input = parseInput(blockedUserIdParamsSchema, request.params)
    store.unblockUser(user.id, input.userId)
    realtime.refreshLobby()
    return reply.code(204).send()
  })

  app.get(
    '/ws',
    {
      websocket: true,
      preValidation: async (request) => {
        requireRequestUser(request, store)
      },
    },
    (socket, request) => {
      const user = resolveRequestUser(request, store)
      if (!user) {
        socket.close(1008, 'unauthenticated')
        return
      }
      realtime.accept(socket, user.id)
    },
  )
}
