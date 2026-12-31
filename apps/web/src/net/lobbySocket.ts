import type { ClientMessage, ServerMessage } from '@lhs/protocol'
import { decode, encode } from '@msgpack/msgpack'

export type LobbySocketStatus = 'connecting' | 'connected' | 'disconnected'
export type LobbySocketFatalKind = 'replaced' | 'unauthorized' | 'unreachable'

export interface LobbySocketHandlers {
  onFatal(message: string, kind: LobbySocketFatalKind): void
  onMessage(message: ServerMessage): void
  onStatus(status: LobbySocketStatus): void
}

const MAX_RECONNECT_ATTEMPTS = 12
const MAX_RECONNECT_DELAY_MS = 8_000

export class LobbySocket {
  private readonly handlers: LobbySocketHandlers
  private closedByClient = false
  private reconnectAttempt = 0
  private reconnectTimer: number | null = null
  private ws: WebSocket | null = null

  constructor(handlers: LobbySocketHandlers) {
    this.handlers = handlers
  }

  connect(): void {
    this.closedByClient = false
    this.open()
  }

  send(message: ClientMessage): boolean {
    const ws = this.ws
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return false
    }
    ws.send(encode(message))
    return true
  }

  close(): void {
    this.closedByClient = true
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }

    const ws = this.ws
    this.ws = null
    if (ws) {
      ws.onopen = null
      ws.onmessage = null
      ws.onclose = null
      ws.onerror = null
      ws.close()
    }
    this.handlers.onStatus('disconnected')
  }

  private open(): void {
    this.handlers.onStatus('connecting')
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`)
    ws.binaryType = 'arraybuffer'
    this.ws = ws

    ws.onopen = () => {
      if (this.ws !== ws) {
        return
      }
      this.reconnectAttempt = 0
      this.handlers.onStatus('connected')
    }

    ws.onmessage = (event) => {
      if (this.ws !== ws || !(event.data instanceof ArrayBuffer)) {
        return
      }
      try {
        const message = decode(new Uint8Array(event.data)) as ServerMessage
        this.handlers.onMessage(message)
      } catch (error) {
        console.warn('无法解析官服消息', error)
      }
    }

    ws.onclose = (event) => {
      if (this.ws !== ws) {
        return
      }
      this.ws = null

      if (this.closedByClient) {
        return
      }
      this.handlers.onStatus('disconnected')
      if (event.code === 4001) {
        this.handlers.onFatal('账号已在另一个页面连接，本页已断开。', 'replaced')
        return
      }
      if (event.code === 4002) {
        this.handlers.onFatal('登录状态已失效，请重新登录。', 'unauthorized')
        return
      }
      this.reconnectAttempt += 1
      if (this.reconnectAttempt > MAX_RECONNECT_ATTEMPTS) {
        this.handlers.onFatal('无法连接官服，请确认服务已启动后刷新页面。', 'unreachable')
        return
      }

      const delay = Math.min(
        1_000 * 2 ** Math.max(0, this.reconnectAttempt - 1),
        MAX_RECONNECT_DELAY_MS,
      )
      this.reconnectTimer = window.setTimeout(() => {
        this.reconnectTimer = null
        this.open()
      }, delay)
    }
  }
}
