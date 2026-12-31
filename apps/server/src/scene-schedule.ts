import type { BedroomSceneKey, LivingSceneKey, RoomSceneKey, RoomType } from '@lhs/protocol'

export type ScenePeriod = 'day' | 'night' | 'midnight'

const LIVING_SCENES_BY_PERIOD: Record<ScenePeriod, readonly LivingSceneKey[]> = {
  day: ['livingroom-day'],
  night: ['livingroom-night'],
  midnight: ['livingroom-midnight', 'livingroom-midnight-light'],
}

const BEDROOM_SCENES_BY_PERIOD: Record<ScenePeriod, readonly BedroomSceneKey[]> = {
  day: ['modern-day'],
  night: ['modern-dusk'],
  midnight: ['modern-midnight', 'modern-midnight-lamp', 'modern-midnight-ceiling'],
}

function localHour(now: Date, timeZone?: string | null): number {
  if (!timeZone) {
    return now.getHours()
  }
  const part = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    hourCycle: 'h23',
  })
    .formatToParts(now)
    .find((candidate) => candidate.type === 'hour')
  const hour = Number(part?.value)
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new Error(`无法解析时区 ${timeZone} 的当前小时`)
  }
  return hour
}

/**
 * Maps the server clock to the three supported lighting periods. The default
 * uses the server's local timezone; a deployment can pin an IANA timezone.
 */
export function scenePeriodFor(now: Date, timeZone?: string | null): ScenePeriod {
  const hour = localHour(now, timeZone)
  if (hour >= 6 && hour < 17) {
    return 'day'
  }
  if (hour >= 17 && hour < 23) {
    return 'night'
  }
  return 'midnight'
}

export function sceneKeyForRoomPeriod(
  roomType: RoomType,
  period: ScenePeriod,
  index: number,
): RoomSceneKey {
  const keys: readonly RoomSceneKey[] =
    roomType === 'living' ? LIVING_SCENES_BY_PERIOD[period] : BEDROOM_SCENES_BY_PERIOD[period]
  const key = keys[(index - 1) % keys.length]
  if (!key) {
    throw new Error('房间场景列表不能为空')
  }
  return key
}

export function validateSceneTimezone(value: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date())
  } catch {
    throw new Error(`LHS_SCENE_TIMEZONE 必须是合法的 IANA 时区，当前值为 ${JSON.stringify(value)}`)
  }
  return value
}
