import fastifyCookie from '@fastify/cookie'
import fastifyWebsocket from '@fastify/websocket'
import Fastify, { type FastifyInstance } from 'fastify'
import type { ServerConfig } from './config.ts'
import { registerHttpRoutes } from './http.ts'
import { Realtime } from './realtime.ts'
import { RoomPool } from './rooms.ts'
import { MemoryStore } from './store.ts'

export interface BuildAppOptions {
  config: ServerConfig
  logger?: boolean
}

export interface BuiltApp {
  app: FastifyInstance
  store: MemoryStore
  rooms: RoomPool
  realtime: Realtime
}

export async function buildApp(options: BuildAppOptions): Promise<BuiltApp> {
  const { config, logger = true } = options
  const app = Fastify({ logger })
  const store = new MemoryStore()
  const rooms = new RoomPool({
    livingRooms: config.livingRooms,
    bedroomRooms: config.bedroomRooms,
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

  registerHttpRoutes(app, {
    store,
    realtime,
    secureCookie: config.secureCookie,
  })

  app.addHook('onClose', async () => {
    realtime.closeAll()
  })

  return { app, store, rooms, realtime }
}
