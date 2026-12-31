import {
  DEFAULT_BEDROOM_ROOM_COUNT,
  DEFAULT_LIVING_ROOM_COUNT,
  MAX_BEDROOM_ROOM_COUNT,
  MAX_LIVING_ROOM_COUNT,
} from '@lhs/protocol'

export interface ServerConfig {
  host: string
  port: number
  livingRooms: number
  bedroomRooms: number
  secureCookie: boolean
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

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  return {
    host: (env.LHS_HOST ?? '').trim() || '0.0.0.0',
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
  }
}
