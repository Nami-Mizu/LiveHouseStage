import assert from 'node:assert/strict'
import type { ClientMessage, LobbyView, SelfUser, ServerMessage } from '@lhs/protocol'
import { decode, encode } from '@msgpack/msgpack'
import { type RawData, WebSocket } from 'ws'
import { buildApp } from '../src/app.ts'
import {
  type BackgroundConfig,
  DEFAULT_AVATAR_DIRECTORY,
  type LiveKitConfig,
  type ServerConfig,
} from '../src/config.ts'
import type { EmailSender } from '../src/email.ts'
import type { RateLimiter } from '../src/rate-limit.ts'
import type { Realtime } from '../src/realtime.ts'
import type { RoomPool } from '../src/rooms.ts'
import type { Store } from '../src/store.ts'

export interface TestServerOptions {
  livingRooms?: number
  bedroomRooms?: number
  sceneTimezone?: string | null
  now?: () => Date
  livekit?: LiveKitConfig | null
  backgrounds?: BackgroundConfig | null
  avatarDirectory?: string
  store?: Store
  rateLimiter?: RateLimiter
  emailSender?: EmailSender
}

export interface TestUser {
  user: SelfUser
  cookie: string
  email: string
  nickname: string
  password: string
}

export interface TestServer {
  baseUrl: string
  wsUrl: string
  rooms: RoomPool
  realtime: Realtime
  register(nickname: string, options?: { email?: string; password?: string }): Promise<TestUser>
  login(email: string, password: string): Promise<TestUser>
  request<T = unknown>(
    path: string,
    options?: { method?: string; cookie?: string; body?: unknown },
  ): Promise<{ status: number; data: T }>
  getLobby(cookie: string): Promise<LobbyView>
  connect(cookie: string): Promise<TestClient>
  close(): Promise<void>
}

function rawDataToBytes(data: RawData): Uint8Array {
  if (Buffer.isBuffer(data)) {
    return data
  }
  if (Array.isArray(data)) {
    return new Uint8Array(Buffer.concat(data))
  }
  return new Uint8Array(data)
}

interface Waiter {
  predicate: (message: ServerMessage) => boolean
  resolve: (message: ServerMessage) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

export class TestClient {
  private readonly socket: WebSocket
  private readonly queue: ServerMessage[] = []
  private readonly waiters: Waiter[] = []
  private closed = false

  constructor(url: string, cookie: string) {
    this.socket = new WebSocket(url, { headers: { cookie } })
    this.socket.on('message', (data: RawData) => {
      try {
        const message = decode(rawDataToBytes(data)) as ServerMessage
        this.handleMessage(message)
      } catch (error) {
        this.rejectWaiters(error instanceof Error ? error : new Error(String(error)))
      }
    })
    this.socket.on('close', () => {
      this.closed = true
      this.rejectWaiters(new Error('WebSocket 已关闭'))
    })
    this.socket.on('error', (error) => {
      this.rejectWaiters(error)
    })
  }

  open(): Promise<void> {
    if (this.socket.readyState === WebSocket.OPEN) {
      return Promise.resolve()
    }
    return new Promise((resolve, reject) => {
      const onOpen = (): void => {
        cleanup()
        resolve()
      }
      const onError = (error: Error): void => {
        cleanup()
        reject(error)
      }
      const onClose = (): void => {
        cleanup()
        reject(new Error('WebSocket 在连接建立前关闭'))
      }
      const cleanup = (): void => {
        this.socket.off('open', onOpen)
        this.socket.off('error', onError)
        this.socket.off('close', onClose)
      }
      this.socket.once('open', onOpen)
      this.socket.once('error', onError)
      this.socket.once('close', onClose)
    })
  }

  next<T extends ServerMessage['t']>(
    type: T,
    predicate?: (message: Extract<ServerMessage, { t: T }>) => boolean,
    timeoutMs = 3000,
  ): Promise<Extract<ServerMessage, { t: T }>> {
    const matches = (message: ServerMessage): message is Extract<ServerMessage, { t: T }> =>
      message.t === type &&
      (predicate === undefined || predicate(message as Extract<ServerMessage, { t: T }>))
    return this.nextMatching(matches, timeoutMs)
  }

  send(message: ClientMessage): void {
    this.socket.send(encode(message))
  }

  sendRaw(value: unknown): void {
    this.socket.send(encode(value))
  }

  countQueued(type: ServerMessage['t']): number {
    return this.queue.filter((message) => message.t === type).length
  }

  drainQueued(type: ServerMessage['t']): number {
    let removed = 0
    for (let index = this.queue.length - 1; index >= 0; index -= 1) {
      if (this.queue[index]?.t === type) {
        this.queue.splice(index, 1)
        removed += 1
      }
    }
    return removed
  }

  close(): Promise<void> {
    if (this.closed || this.socket.readyState === WebSocket.CLOSED) {
      this.closed = true
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.socket.terminate()
        resolve()
      }, 1000)
      this.socket.once('close', () => {
        clearTimeout(timer)
        this.closed = true
        resolve()
      })
      this.socket.close()
    })
  }

  private nextMatching<T extends ServerMessage>(
    predicate: (message: ServerMessage) => message is T,
    timeoutMs: number,
  ): Promise<T> {
    const queuedIndex = this.queue.findIndex(predicate)
    if (queuedIndex !== -1) {
      const queued = this.queue[queuedIndex]
      if (queued) {
        this.queue.splice(queuedIndex, 1)
        return Promise.resolve(queued as T)
      }
    }
    if (this.closed) {
      return Promise.reject(new Error('WebSocket 已关闭'))
    }

    return new Promise<T>((resolve, reject) => {
      const waiter: Waiter = {
        predicate,
        resolve: (message) => resolve(message as T),
        reject,
        timer: setTimeout(() => {
          const index = this.waiters.indexOf(waiter)
          if (index !== -1) {
            this.waiters.splice(index, 1)
          }
          reject(new Error(`等待 WebSocket 消息超时（${timeoutMs}ms）`))
        }, timeoutMs),
      }
      this.waiters.push(waiter)
    })
  }

  private handleMessage(message: ServerMessage): void {
    for (const [index, waiter] of this.waiters.entries()) {
      if (waiter.predicate(message)) {
        this.waiters.splice(index, 1)
        clearTimeout(waiter.timer)
        waiter.resolve(message)
        return
      }
    }
    this.queue.push(message)
  }

  private rejectWaiters(error: Error): void {
    const waiters = this.waiters.splice(0)
    for (const waiter of waiters) {
      clearTimeout(waiter.timer)
      waiter.reject(error)
    }
  }
}

export function getWebSocketRejectionStatus(url: string, cookie?: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, cookie ? { headers: { cookie } } : undefined)
    let settled = false
    const timer = setTimeout(() => {
      if (settled) {
        return
      }
      settled = true
      socket.terminate()
      reject(new Error('WebSocket 鉴权测试超时'))
    }, 3000)

    const settle = (status: number): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      resolve(status)
    }

    socket.once('unexpected-response', (_request, response) => {
      response.resume()
      socket.on('error', () => undefined)
      settle(response.statusCode ?? 0)
      socket.terminate()
    })
    socket.once('open', () => {
      socket.close()
      settle(101)
    })
    socket.once('error', (error) => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      reject(error)
    })
    socket.once('close', () => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        reject(new Error('WebSocket 在鉴权结果返回前关闭'))
      }
    })
  })
}

function extractCookie(response: Response): string {
  const setCookie = response.headers.get('set-cookie')
  const cookie = setCookie?.split(';')[0]
  if (!cookie) {
    throw new Error('响应缺少 session cookie')
  }
  return cookie
}

export async function startTestServer(options: TestServerOptions = {}): Promise<TestServer> {
  const config: ServerConfig = {
    host: '127.0.0.1',
    port: 0,
    livingRooms: options.livingRooms ?? 2,
    bedroomRooms: options.bedroomRooms ?? 3,
    secureCookie: false,
    databaseUrl: null,
    redisUrl: null,
    trustProxy: false,
    sceneTimezone: options.sceneTimezone ?? null,
    publicWebUrl: 'http://localhost:5173',
    smtpUrl: null,
    emailFrom: 'LiveHouseStage <no-reply@localhost>',
    livekit: options.livekit ?? null,
    backgrounds: options.backgrounds ?? null,
    avatarDirectory: options.avatarDirectory ?? DEFAULT_AVATAR_DIRECTORY,
  }
  const { app, rooms, realtime } = await buildApp({
    config,
    logger: false,
    store: options.store,
    rateLimiter: options.rateLimiter,
    emailSender: options.emailSender,
    now: options.now,
  })
  await app.listen({ host: '127.0.0.1', port: 0 })
  const address = app.server.address()
  if (!address || typeof address === 'string') {
    await app.close()
    throw new Error('测试服务器没有监听 TCP 端口')
  }
  const baseUrl = `http://127.0.0.1:${address.port}`
  const wsUrl = `ws://127.0.0.1:${address.port}/ws`
  const clients = new Set<TestClient>()

  const request: TestServer['request'] = async <T = unknown>(
    path: string,
    options: { method?: string; cookie?: string; body?: unknown } = {},
  ): Promise<{ status: number; data: T }> => {
    const headers: Record<string, string> = {}
    if (options.cookie) {
      headers.cookie = options.cookie
    }
    let payload: string | undefined
    if (options.body !== undefined) {
      headers['content-type'] = 'application/json'
      payload = JSON.stringify(options.body)
    }
    const response = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: payload,
    })
    const text = await response.text()
    return {
      status: response.status,
      data: (text ? JSON.parse(text) : null) as T,
    }
  }

  const register: TestServer['register'] = async (
    nickname: string,
    options: { email?: string; password?: string } = {},
  ): Promise<TestUser> => {
    const password = options.password ?? 'password123'
    const email = options.email ?? `${nickname.toLowerCase()}@example.com`
    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, nickname }),
    })
    assert.equal(response.status, 201)
    const data = (await response.json()) as { user: SelfUser }
    return {
      user: data.user,
      cookie: extractCookie(response),
      email: data.user.email,
      nickname: data.user.nickname,
      password,
    }
  }

  const login: TestServer['login'] = async (email: string, password: string) => {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
    assert.equal(response.status, 200)
    const data = (await response.json()) as { user: SelfUser }
    return {
      user: data.user,
      cookie: extractCookie(response),
      email: data.user.email,
      nickname: data.user.nickname,
      password,
    }
  }

  const server: TestServer = {
    baseUrl,
    wsUrl,
    rooms,
    realtime,
    register,
    login,
    request,
    async getLobby(cookie: string): Promise<LobbyView> {
      const result = await request<LobbyView>('/api/lobby', { cookie })
      assert.equal(result.status, 200)
      return result.data
    },
    async connect(cookie: string): Promise<TestClient> {
      const client = new TestClient(wsUrl, cookie)
      await client.open()
      clients.add(client)
      return client
    },
    async close(): Promise<void> {
      try {
        await Promise.all([...clients].map((client) => client.close()))
      } finally {
        clients.clear()
        await app.close()
      }
    },
  }

  return server
}

export async function withTestServer<T>(
  options: TestServerOptions,
  fn: (server: TestServer) => Promise<T>,
): Promise<T> {
  const server = await startTestServer(options)
  try {
    return await fn(server)
  } finally {
    await server.close()
  }
}
