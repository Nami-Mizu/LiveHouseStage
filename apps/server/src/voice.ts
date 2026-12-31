import { VOICE_TOKEN_TTL_SECONDS, type VoiceCredentials } from '@lhs/protocol'
import { AccessToken } from 'livekit-server-sdk'
import type { LiveKitConfig } from './config.ts'
import { AppError } from './errors.ts'

export interface VoiceCredentialsInput {
  roomId: string
  userId: string
  nickname: string
}

/**
 * Issues short-lived LiveKit join tokens for the room a player is currently in.
 * API secrets stay on the server; clients only receive their own token.
 */
export class VoiceService {
  constructor(private readonly config: LiveKitConfig | null) {}

  get enabled(): boolean {
    return this.config !== null
  }

  async createCredentials(input: VoiceCredentialsInput): Promise<VoiceCredentials> {
    if (!this.config) {
      throw new AppError('VOICE_UNAVAILABLE', '语音服务尚未配置', 503)
    }

    const token = new AccessToken(this.config.apiKey, this.config.apiSecret, {
      identity: input.userId,
      name: input.nickname,
      ttl: VOICE_TOKEN_TTL_SECONDS,
    })
    token.addGrant({
      roomJoin: true,
      room: input.roomId,
      canPublish: true,
      canSubscribe: true,
    })

    return {
      url: this.config.url,
      token: await token.toJwt(),
      roomId: input.roomId,
    }
  }
}
