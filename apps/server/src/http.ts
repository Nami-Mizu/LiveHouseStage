import {
  blockUserSchema,
  friendRequestSchema,
  friendRespondSchema,
  loginSchema,
  nicknameUpdateSchema,
  passwordForgotSchema,
  passwordResetSchema,
  registerSchema,
  settingsSchema,
  type UserPublic,
  verifyEmailSchema,
} from '@lhs/protocol'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import type { AccountService } from './account.ts'
import {
  clearSessionCookie,
  createPasswordHash,
  issueSession,
  requireRequestUser,
  resolveRequestUser,
  revokeSession,
  verifyPassword,
} from './auth.ts'
import {
  PASSWORD_RESET_TOKEN_PATTERN,
  renderAuthMessagePage,
  renderPasswordResetPage,
} from './auth-pages.ts'
import type { AvatarModelService } from './avatar-models.ts'
import type { BackgroundAssetService } from './backgrounds.ts'
import { AppError } from './errors.ts'
import type { RateLimiter } from './rate-limit.ts'
import type { Realtime } from './realtime.ts'
import { emailKey, type Store } from './store.ts'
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

const passwordResetPageQuerySchema = z.object({
  token: z.string().regex(PASSWORD_RESET_TOKEN_PATTERN),
})

const RATE_LIMITS = {
  register: { limit: 30, windowMs: 60 * 60 * 1000 },
  login: { limit: 20, windowMs: 15 * 60 * 1000 },
  verifyEmail: { limit: 20, windowMs: 15 * 60 * 1000 },
  resendVerification: { limit: 5, windowMs: 60 * 60 * 1000 },
  forgotPassword: { limit: 5, windowMs: 60 * 60 * 1000 },
  resetPassword: { limit: 10, windowMs: 15 * 60 * 1000 },
  friendLookup: { limit: 30, windowMs: 10 * 60 * 1000 },
  friendRequest: { limit: 20, windowMs: 60 * 60 * 1000 },
} as const

async function enforceRateLimit(
  rateLimiter: RateLimiter,
  reply: FastifyReply,
  key: string,
  rule: { limit: number; windowMs: number },
): Promise<void> {
  const result = await rateLimiter.consume(key, rule.limit, rule.windowMs)
  if (!result.allowed) {
    reply.header('Retry-After', String(result.retryAfterSeconds))
    throw new AppError('RATE_LIMITED', '请求过于频繁，请稍后再试', 429)
  }
}

function sendHtmlPage(reply: FastifyReply, statusCode: number, html: string): FastifyReply {
  return reply
    .code(statusCode)
    .header('Cache-Control', 'no-store')
    .type('text/html; charset=utf-8')
    .send(html)
}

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
  store: Store
  realtime: Realtime
  voice: VoiceService
  backgrounds: BackgroundAssetService | null
  avatarModels: AvatarModelService
  secureCookie: boolean
  rateLimiter: RateLimiter
  account: AccountService
}

export function registerHttpRoutes(app: FastifyInstance, deps: HttpRouteDeps): void {
  const { store, realtime, voice, backgrounds, avatarModels, secureCookie, rateLimiter, account } =
    deps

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
    await enforceRateLimit(rateLimiter, reply, `register:${request.ip}`, RATE_LIMITS.register)
    if (await store.getUserByEmail(input.email)) {
      throw new AppError('EMAIL_TAKEN', '该邮箱已被注册', 409)
    }

    const passwordHash = await createPasswordHash(input.password)
    const user = await store.createUser({
      email: input.email,
      nickname: input.nickname,
      passwordHash,
    })
    await issueSession(store, reply, user.id, secureCookie)
    try {
      await account.sendVerificationEmail(user)
    } catch (error) {
      request.log.error({ err: error }, '发送注册验证邮件失败')
    }
    return reply.code(201).send({ user: store.toSelfUser(user) })
  })

  app.post('/api/auth/login', async (request, reply) => {
    const input = parseInput(loginSchema, request.body)
    await enforceRateLimit(
      rateLimiter,
      reply,
      `login:${request.ip}:${emailKey(input.email)}`,
      RATE_LIMITS.login,
    )
    const user = await store.getUserByEmail(input.email)
    if (!user || !(await verifyPassword(user.passwordHash, input.password))) {
      throw new AppError('INVALID_CREDENTIALS', '邮箱或密码不正确', 401)
    }

    await issueSession(store, reply, user.id, secureCookie)
    return reply.send({ user: store.toSelfUser(user) })
  })

  app.get('/api/auth/email/verify', async (request, reply) => {
    const limit = await rateLimiter.consume(
      `verify-email-page:${request.ip}`,
      RATE_LIMITS.verifyEmail.limit,
      RATE_LIMITS.verifyEmail.windowMs,
    )
    if (!limit.allowed) {
      reply.header('Retry-After', String(limit.retryAfterSeconds))
      return sendHtmlPage(
        reply,
        429,
        renderAuthMessagePage({
          publicWebUrl: account.publicWebUrl,
          title: '请求过于频繁',
          message: '验证请求过于频繁，请稍后再试。',
          success: false,
        }),
      )
    }

    const parsed = verifyEmailSchema.safeParse(request.query)
    if (!parsed.success) {
      return sendHtmlPage(
        reply,
        400,
        renderAuthMessagePage({
          publicWebUrl: account.publicWebUrl,
          title: '邮箱验证失败',
          message: '验证链接无效或已过期。',
          success: false,
        }),
      )
    }

    try {
      const user = await account.verifyEmail(parsed.data.token)
      try {
        await realtime.refreshLobby()
      } catch (error) {
        request.log.error({ err: error }, '验证邮箱后刷新大厅失败')
      }
      return sendHtmlPage(
        reply,
        200,
        renderAuthMessagePage({
          publicWebUrl: account.publicWebUrl,
          title: '邮箱验证成功',
          message: `${user.nickname}，你的邮箱已经验证。`,
          success: true,
        }),
      )
    } catch (error) {
      if (error instanceof AppError) {
        return sendHtmlPage(
          reply,
          error.statusCode,
          renderAuthMessagePage({
            publicWebUrl: account.publicWebUrl,
            title: '邮箱验证失败',
            message: error.message,
            success: false,
          }),
        )
      }
      request.log.error({ err: error }, '邮箱验证页面处理失败')
      return sendHtmlPage(
        reply,
        500,
        renderAuthMessagePage({
          publicWebUrl: account.publicWebUrl,
          title: '邮箱验证失败',
          message: '服务器暂时无法完成验证，请稍后再试。',
          success: false,
        }),
      )
    }
  })

  app.post('/api/auth/email/verify', async (request, reply) => {
    const input = parseInput(verifyEmailSchema, request.body)
    await enforceRateLimit(
      rateLimiter,
      reply,
      `verify-email:${request.ip}`,
      RATE_LIMITS.verifyEmail,
    )
    const user = await account.verifyEmail(input.token)
    await realtime.refreshLobby()
    return reply.send({ user })
  })

  app.post('/api/auth/email/verify/resend', async (request, reply) => {
    const user = await requireRequestUser(request, store)
    await enforceRateLimit(
      rateLimiter,
      reply,
      `verify-email-resend:${user.id}`,
      RATE_LIMITS.resendVerification,
    )
    if (user.emailVerifiedAt) {
      throw new AppError('EMAIL_ALREADY_VERIFIED', '邮箱已经验证', 409)
    }
    try {
      await account.sendVerificationEmail(user)
    } catch (error) {
      request.log.error({ err: error }, '发送验证邮件失败')
      throw new AppError('EMAIL_SEND_FAILED', '验证邮件发送失败，请稍后再试', 503)
    }
    return reply.code(202).send({ ok: true })
  })

  app.get('/api/auth/password/reset', async (request, reply) => {
    const limit = await rateLimiter.consume(
      `password-reset-page:${request.ip}`,
      RATE_LIMITS.resetPassword.limit,
      RATE_LIMITS.resetPassword.windowMs,
    )
    if (!limit.allowed) {
      reply.header('Retry-After', String(limit.retryAfterSeconds))
      return sendHtmlPage(
        reply,
        429,
        renderAuthMessagePage({
          publicWebUrl: account.publicWebUrl,
          title: '请求过于频繁',
          message: '重置密码请求过于频繁，请稍后再试。',
          success: false,
        }),
      )
    }

    const parsed = passwordResetPageQuerySchema.safeParse(request.query)
    if (!parsed.success) {
      return sendHtmlPage(
        reply,
        400,
        renderAuthMessagePage({
          publicWebUrl: account.publicWebUrl,
          title: '重置密码链接无效',
          message: '这个重置链接无效或已过期，请重新申请重置密码。',
          success: false,
        }),
      )
    }

    return sendHtmlPage(
      reply,
      200,
      renderPasswordResetPage(account.publicWebUrl, parsed.data.token),
    )
  })

  app.post('/api/auth/password/forgot', async (request, reply) => {
    const input = parseInput(passwordForgotSchema, request.body)
    await enforceRateLimit(
      rateLimiter,
      reply,
      `password-forgot:${request.ip}:${emailKey(input.email)}`,
      RATE_LIMITS.forgotPassword,
    )
    try {
      await account.requestPasswordReset(input.email)
    } catch (error) {
      request.log.error({ err: error }, '发送密码重置邮件失败')
    }
    return reply.code(202).send({ ok: true })
  })

  app.post('/api/auth/password/reset', async (request, reply) => {
    const input = parseInput(passwordResetSchema, request.body)
    await enforceRateLimit(
      rateLimiter,
      reply,
      `password-reset:${request.ip}`,
      RATE_LIMITS.resetPassword,
    )
    const passwordHash = await createPasswordHash(input.password)
    const user = await account.resetPassword(input.token, passwordHash)
    clearSessionCookie(reply, secureCookie)
    await realtime.disconnectUser(user.id)
    return reply.send({ ok: true })
  })

  app.post('/api/auth/logout', async (request, reply) => {
    const user = await resolveRequestUser(request, store)
    await revokeSession(request, store, reply, secureCookie)
    if (user) {
      await realtime.disconnectUser(user.id)
    }
    return reply.code(204).send()
  })

  app.get('/api/auth/session', async (request, reply) => {
    const user = await resolveRequestUser(request, store)
    return reply.send({ user: user ? store.toSelfUser(user) : null })
  })

  app.get('/api/backgrounds/:filename', async (request, reply) => {
    await requireRequestUser(request, store)
    if (!backgrounds) {
      throw new AppError('BACKGROUNDS_UNAVAILABLE', '背景素材尚未配置', 503)
    }
    const input = parseInput(backgroundAssetParamsSchema, request.params)
    const sceneId = input.filename.replace(/\.(png|jpg)$/, '')
    const asset = await backgrounds.read(sceneId)
    return reply.header('Cache-Control', 'private, max-age=3600').type(asset.mime).send(asset.bytes)
  })

  app.get('/api/avatar-models', async (request, reply) => {
    await requireRequestUser(request, store)
    const models = await avatarModels.list()
    return reply.header('Cache-Control', 'no-store').send({ models })
  })

  app.get('/api/avatar-models/:modelId/files/*', async (request, reply) => {
    await requireRequestUser(request, store)
    const params = request.params as { modelId?: string; '*'?: string }
    const file = await avatarModels.read(params.modelId ?? '', params['*'] ?? '')
    return reply
      .header('Cache-Control', 'private, max-age=300')
      .header('X-Content-Type-Options', 'nosniff')
      .type(file.mime)
      .send(file.bytes)
  })

  app.get('/api/lobby', async (request, reply) => {
    const user = await requireRequestUser(request, store)
    const view = await realtime.getLobbyView(user.id)
    if (!view) {
      throw new AppError('UNAUTHENTICATED', '请先登录', 401)
    }
    return reply.send(view)
  })

  app.patch('/api/me/nickname', async (request, reply) => {
    const user = await requireRequestUser(request, store)
    const input = parseInput(nicknameUpdateSchema, request.body)
    const updated = await store.updateNickname(user.id, input.nickname)
    await realtime.notifyNicknameChanged(user.id)
    return reply.send({ user: updated })
  })

  app.patch('/api/me/settings', async (request, reply) => {
    const user = await requireRequestUser(request, store)
    const input = parseInput(settingsSchema, request.body)
    const updated = await store.updateSettings(user.id, input)
    await realtime.refreshLobby()
    return reply.send({ user: updated })
  })

  app.get('/api/voice/status', async (request, reply) => {
    await requireRequestUser(request, store)
    return reply.send({ enabled: voice.enabled })
  })

  app.post('/api/voice/token', async (request, reply) => {
    const user = await requireRequestUser(request, store)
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
    const user = await requireRequestUser(request, store)
    const input = parseInput(friendRequestSchema, request.body)
    await enforceRateLimit(rateLimiter, reply, `friend-lookup:${user.id}`, RATE_LIMITS.friendLookup)
    const target = await store.getUserByFriendCode(input.friendCode)
    if (!target) {
      throw new AppError('FRIEND_CODE_NOT_FOUND', '没有找到这个好友码', 404)
    }
    await enforceRateLimit(
      rateLimiter,
      reply,
      `friend-request:${user.id}`,
      RATE_LIMITS.friendRequest,
    )

    const friendRequest = await store.sendFriendRequest(user.id, target.id)
    await realtime.refreshLobby()
    return reply.code(201).send({ requestId: friendRequest.id })
  })

  app.post('/api/friends/respond', async (request, reply) => {
    const user = await requireRequestUser(request, store)
    const input = parseInput(friendRespondSchema, request.body)
    await store.respondFriendRequest(input.requestId, user.id, input.accept)
    await realtime.refreshLobby()
    return reply.send({ ok: true })
  })

  app.delete('/api/friends/:friendId', async (request, reply) => {
    const user = await requireRequestUser(request, store)
    const input = parseInput(friendIdParamsSchema, request.params)
    await store.removeFriend(user.id, input.friendId)
    await realtime.refreshLobby()
    return reply.code(204).send()
  })

  app.get('/api/blocks', async (request, reply) => {
    const user = await requireRequestUser(request, store)
    const blocked: UserPublic[] = []
    for (const blockedId of await store.getBlockedIds(user.id)) {
      const publicUser = await store.getPublicUser(blockedId)
      if (publicUser) {
        blocked.push(publicUser)
      }
    }
    return reply.send({ blocked })
  })

  app.post('/api/blocks', async (request, reply) => {
    const user = await requireRequestUser(request, store)
    const input = parseInput(blockUserSchema, request.body)
    await store.blockUser(user.id, input.userId)
    await realtime.refreshLobby()
    return reply.code(204).send()
  })

  app.delete('/api/blocks/:userId', async (request, reply) => {
    const user = await requireRequestUser(request, store)
    const input = parseInput(blockedUserIdParamsSchema, request.params)
    await store.unblockUser(user.id, input.userId)
    await realtime.refreshLobby()
    return reply.code(204).send()
  })

  app.get(
    '/ws',
    {
      websocket: true,
      preValidation: async (request) => {
        await requireRequestUser(request, store)
      },
    },
    async (socket, request) => {
      try {
        const user = await resolveRequestUser(request, store)
        if (!user) {
          socket.close(1008, 'unauthenticated')
          return
        }
        await realtime.accept(socket, user.id)
      } catch (error) {
        request.log.error({ err: error }, 'Failed to initialize WebSocket connection')
        socket.close(1011, 'server error')
      }
    },
  )
}
