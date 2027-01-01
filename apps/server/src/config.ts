import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_BEDROOM_ROOM_COUNT,
  DEFAULT_LIVING_ROOM_COUNT,
  MAX_BEDROOM_ROOM_COUNT,
  MAX_LIVING_ROOM_COUNT,
} from '@lhs/protocol'
import { validateSceneTimezone } from './scene-schedule.ts'

export const DEFAULT_AVATAR_DIRECTORY = fileURLToPath(
  new URL('../../../content/avatars/custom', import.meta.url),
)

export interface LiveKitConfig {
  url: string
  apiKey: string
  apiSecret: string
}

export interface BackgroundConfig {
  key: Buffer
  directory: string
}

export interface ServerConfig {
  host: string
  port: number
  livingRooms: number
  bedroomRooms: number
  secureCookie: boolean
  databaseUrl: string | null
  redisUrl: string | null
  trustProxy: boolean
  sceneTimezone: string | null
  publicWebUrl: string
  smtpUrl: string | null
  emailFrom: string
  livekit: LiveKitConfig | null
  backgrounds: BackgroundConfig | null
  avatarDirectory: string
}

function readInteger(
  env: NodeJS.ProcessEnv,
  names: string[],
  fallback: number,
  min: number,
  max: number,
  label: string,
): number {
  const name = names.find((candidate) => (env[candidate] ?? '').trim() !== '')
  if (!name) {
    return fallback
  }
  const raw = (env[name] ?? '').trim()
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${label} 必须是 ${min} 到 ${max} 之间的整数，当前值为 ${JSON.stringify(raw)}`)
  }
  return value
}

function readBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') {
    return fallback
  }
  const normalized = value.trim().toLowerCase()
  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true
  }
  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false
  }
  throw new Error(`无法解析布尔配置值 ${JSON.stringify(value)}`)
}

function readOptionalUrl(env: NodeJS.ProcessEnv, name: string, protocols: string[]): string | null {
  const raw = (env[name] ?? '').trim()
  if (raw === '') {
    return null
  }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error(`${name} 不是合法的 URL`)
  }
  if (!protocols.includes(url.protocol)) {
    throw new Error(
      `${name} 必须以 ${protocols.map((protocol) => `${protocol}//`).join(' 或 ')} 开头`,
    )
  }
  return raw
}

function readSceneTimezone(env: NodeJS.ProcessEnv): string | null {
  const raw = (env.LHS_SCENE_TIMEZONE ?? '').trim()
  return raw === '' ? null : validateSceneTimezone(raw)
}

function readLiveKitConfig(env: NodeJS.ProcessEnv): LiveKitConfig | null {
  const url = (env.LIVEKIT_URL ?? '').trim()
  const apiKey = (env.LIVEKIT_API_KEY ?? '').trim()
  const apiSecret = (env.LIVEKIT_API_SECRET ?? '').trim()
  const configured = [url, apiKey, apiSecret].filter((value) => value !== '').length
  if (configured === 0) {
    return null
  }
  if (configured !== 3) {
    throw new Error('LIVEKIT_URL、LIVEKIT_API_KEY、LIVEKIT_API_SECRET 需要同时设置')
  }
  if (!/^wss?:\/\//i.test(url)) {
    throw new Error('LIVEKIT_URL 必须以 ws:// 或 wss:// 开头')
  }
  return { url, apiKey, apiSecret }
}

function readBackgroundConfig(env: NodeJS.ProcessEnv): BackgroundConfig | null {
  const encodedKey = (env.LHS_ASSET_KEY ?? '').trim()
  if (encodedKey === '') {
    return null
  }

  const key = Buffer.from(encodedKey, 'base64')
  if (key.length !== 32 || key.toString('base64') !== encodedKey) {
    throw new Error('LHS_ASSET_KEY 必须是 32 字节密钥的标准 base64 编码')
  }

  const overrideDirectory = (env.LHS_BACKGROUND_DIR ?? '').trim()
  const directory =
    overrideDirectory === ''
      ? fileURLToPath(new URL('../../../content/backgrounds', import.meta.url))
      : path.resolve(overrideDirectory)

  return { key, directory }
}

function readAvatarDirectory(env: NodeJS.ProcessEnv): string {
  const overrideDirectory = (env.LHS_AVATAR_DIR ?? '').trim()
  return overrideDirectory === '' ? DEFAULT_AVATAR_DIRECTORY : path.resolve(overrideDirectory)
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const databaseUrl = readOptionalUrl(env, 'DATABASE_URL', ['postgres:', 'postgresql:'])
  const redisUrl = readOptionalUrl(env, 'REDIS_URL', ['redis:', 'rediss:'])
  const productionPublicUrl = readOptionalUrl(env, 'LHS_PUBLIC_URL', ['http:', 'https:'])
  const smtpUrl = readOptionalUrl(env, 'LHS_SMTP_URL', ['smtp:', 'smtps:'])
  if (env.NODE_ENV === 'production') {
    if (databaseUrl === null) {
      throw new Error('生产环境必须设置 DATABASE_URL，不能使用内存存储')
    }
    if (redisUrl === null) {
      throw new Error('生产环境必须设置 REDIS_URL，不能使用内存限流')
    }
    if (productionPublicUrl === null) {
      throw new Error('生产环境必须设置 LHS_PUBLIC_URL，用于生成账号邮件链接')
    }
    if (smtpUrl === null) {
      throw new Error('生产环境必须设置 LHS_SMTP_URL，用于发送账号邮件')
    }
  }

  return {
    host: env.LHS_HOST?.trim() || '0.0.0.0',
    port: readInteger(env, ['LHS_PORT', 'PORT'], 8787, 1, 65535, 'PORT'),
    livingRooms: readInteger(
      env,
      ['LHS_LIVING_ROOMS'],
      DEFAULT_LIVING_ROOM_COUNT,
      1,
      MAX_LIVING_ROOM_COUNT,
      'LHS_LIVING_ROOMS',
    ),
    bedroomRooms: readInteger(
      env,
      ['LHS_BEDROOM_ROOMS'],
      DEFAULT_BEDROOM_ROOM_COUNT,
      0,
      MAX_BEDROOM_ROOM_COUNT,
      'LHS_BEDROOM_ROOMS',
    ),
    secureCookie: readBoolean(env.LHS_SECURE_COOKIE, env.NODE_ENV === 'production'),
    databaseUrl,
    redisUrl,
    trustProxy: readBoolean(env.LHS_TRUST_PROXY, false),
    sceneTimezone: readSceneTimezone(env),
    publicWebUrl: productionPublicUrl ?? 'http://localhost:5173',
    smtpUrl,
    emailFrom: env.LHS_EMAIL_FROM?.trim() || 'LiveHouseStage <no-reply@localhost>',
    livekit: readLiveKitConfig(env),
    backgrounds: readBackgroundConfig(env),
    avatarDirectory: readAvatarDirectory(env),
  }
}
