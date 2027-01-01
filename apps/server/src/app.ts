import fastifyCookie from '@fastify/cookie'
import fastifyWebsocket from '@fastify/websocket'
import Fastify, { type FastifyInstance } from 'fastify'
import { AccountService } from './account.ts'
import { AvatarModelService } from './avatar-models.ts'
import { BackgroundAssetService } from './backgrounds.ts'
import type { ServerConfig } from './config.ts'
import { PgDatabase } from './database.ts'
import { ConsoleEmailSender, type EmailSender, SmtpEmailSender } from './email.ts'
import { registerHttpRoutes } from './http.ts'
import { runMigrations } from './migrations.ts'
import { PostgresStore } from './postgres-store.ts'
import { MemoryRateLimiter, type RateLimiter, RedisRateLimiter } from './rate-limit.ts'
import { Realtime } from './realtime.ts'
import { RoomPool } from './rooms.ts'
import { MemoryStore, type Store } from './store.ts'
import { VoiceService } from './voice.ts'

export interface BuildAppOptions {
  config: ServerConfig
  logger?: boolean
  store?: Store
  rateLimiter?: RateLimiter
  emailSender?: EmailSender
  /** Clock used to evaluate room scene periods; defaults to system time. */
  now?: () => Date
}

export interface BuiltApp {
  app: FastifyInstance
  store: Store
  rooms: RoomPool
  realtime: Realtime
  voice: VoiceService
  backgrounds: BackgroundAssetService | null
  avatarModels: AvatarModelService
  account: AccountService
  rateLimiter: RateLimiter
}

export async function buildApp(options: BuildAppOptions): Promise<BuiltApp> {
  const { config, logger = true } = options
  const app = Fastify({ logger, trustProxy: config.trustProxy })

  let store: Store
  if (options.store) {
    store = options.store
  } else if (config.databaseUrl) {
    const database = new PgDatabase(config.databaseUrl)
    try {
      const applied = await runMigrations(database)
      if (applied.length > 0) {
        app.log.info({ migrations: applied }, '已应用数据库迁移')
      }
    } catch (error) {
      await database.close().catch(() => undefined)
      throw error
    }
    store = new PostgresStore(database)
  } else {
    store = new MemoryStore()
  }

  const rooms = new RoomPool({
    livingRooms: config.livingRooms,
    bedroomRooms: config.bedroomRooms,
    sceneTimezone: config.sceneTimezone,
    now: options.now,
  })

  await app.register(fastifyCookie)
  await app.register(fastifyWebsocket, {
    options: {
      maxPayload: 64 * 1024,
    },
  })

  const realtime = new Realtime(store, rooms, {
    error: (error, message) => app.log.error({ err: error }, message),
  })
  const voice = new VoiceService(config.livekit)
  const backgrounds = config.backgrounds ? new BackgroundAssetService(config.backgrounds) : null
  const avatarModels = new AvatarModelService(config.avatarDirectory)

  let rateLimiter: RateLimiter
  if (options.rateLimiter) {
    rateLimiter = options.rateLimiter
  } else if (config.redisUrl) {
    try {
      rateLimiter = await RedisRateLimiter.connect(config.redisUrl, (error) => {
        app.log.error({ err: error }, 'Redis 限流请求失败，已回退到进程内限流')
      })
    } catch (error) {
      await store.close().catch(() => undefined)
      throw error
    }
  } else {
    rateLimiter = new MemoryRateLimiter()
  }

  const emailSender =
    options.emailSender ??
    (config.smtpUrl
      ? new SmtpEmailSender(config.smtpUrl, config.emailFrom)
      : new ConsoleEmailSender((message) => app.log.info(message)))
  const account = new AccountService(store, emailSender, config.publicWebUrl)

  registerHttpRoutes(app, {
    store,
    realtime,
    voice,
    backgrounds,
    avatarModels,
    secureCookie: config.secureCookie,
    rateLimiter,
    account,
  })

  app.addHook('onClose', async () => {
    realtime.closeAll()
    await rateLimiter.close()
    await store.close()
  })

  return { app, store, rooms, realtime, voice, backgrounds, avatarModels, account, rateLimiter }
}
