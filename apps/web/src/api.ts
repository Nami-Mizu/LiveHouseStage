import type {
  AvatarModelSummary,
  LobbyView,
  SelfUser,
  UserSettings,
  VoiceCredentials,
  VoiceStatus,
} from '@lhs/protocol'

interface ErrorPayload {
  error?: {
    code?: string
    message?: string
  }
}

export class ApiError extends Error {
  readonly code: string
  readonly status: number

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message
  }
  if (error instanceof TypeError) {
    return '无法连接官服，请确认服务端已启动后重试'
  }
  if (error instanceof Error) {
    return error.message
  }
  return '操作失败，请稍后再试'
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(path, {
    ...init,
    credentials: 'include',
    headers,
  })

  if (response.status === 204) {
    return undefined as T
  }

  const text = await response.text()
  let payload: unknown = null
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = null
    }
  }

  if (!response.ok) {
    const error = (payload as ErrorPayload | null)?.error
    throw new ApiError(
      response.status,
      error?.code ?? 'REQUEST_FAILED',
      error?.message ?? `请求失败（${response.status}）`,
    )
  }

  return payload as T
}

function jsonBody(value: unknown): string {
  return JSON.stringify(value)
}

export const api = {
  async getSession(): Promise<SelfUser | null> {
    const payload = await request<{ user: SelfUser | null }>('/api/auth/session')
    return payload.user
  },

  async register(input: { email: string; password: string; nickname: string }): Promise<SelfUser> {
    const payload = await request<{ user: SelfUser }>('/api/auth/register', {
      method: 'POST',
      body: jsonBody(input),
    })
    return payload.user
  },

  async login(input: { email: string; password: string }): Promise<SelfUser> {
    const payload = await request<{ user: SelfUser }>('/api/auth/login', {
      method: 'POST',
      body: jsonBody(input),
    })
    return payload.user
  },

  async requestPasswordReset(email: string): Promise<void> {
    await request<{ ok: boolean }>('/api/auth/password/forgot', {
      method: 'POST',
      body: jsonBody({ email }),
    })
  },

  async resendVerificationEmail(): Promise<void> {
    await request<{ ok: boolean }>('/api/auth/email/verify/resend', { method: 'POST' })
  },

  async logout(): Promise<void> {
    await request<void>('/api/auth/logout', { method: 'POST' })
  },

  async getLobby(): Promise<LobbyView> {
    return request<LobbyView>('/api/lobby')
  },

  async updateNickname(nickname: string): Promise<SelfUser> {
    const payload = await request<{ user: SelfUser }>('/api/me/nickname', {
      method: 'PATCH',
      body: jsonBody({ nickname }),
    })
    return payload.user
  },

  async updateSettings(settings: Partial<UserSettings>): Promise<SelfUser> {
    const payload = await request<{ user: SelfUser }>('/api/me/settings', {
      method: 'PATCH',
      body: jsonBody(settings),
    })
    return payload.user
  },

  async getAvatarModels(): Promise<AvatarModelSummary[]> {
    const payload = await request<{ models: AvatarModelSummary[] }>('/api/avatar-models')
    return payload.models
  },

  async getVoiceStatus(): Promise<VoiceStatus> {
    return request<VoiceStatus>('/api/voice/status')
  },

  async getVoiceToken(): Promise<VoiceCredentials> {
    return request<VoiceCredentials>('/api/voice/token', { method: 'POST' })
  },

  async sendFriendRequest(friendCode: string): Promise<{ requestId: string }> {
    return request<{ requestId: string }>('/api/friends/request', {
      method: 'POST',
      body: jsonBody({ friendCode }),
    })
  },

  async respondFriendRequest(requestId: string, accept: boolean): Promise<void> {
    await request<{ ok: boolean }>('/api/friends/respond', {
      method: 'POST',
      body: jsonBody({ requestId, accept }),
    })
  },

  async removeFriend(friendId: string): Promise<void> {
    await request<void>(`/api/friends/${encodeURIComponent(friendId)}`, {
      method: 'DELETE',
    })
  },
}
