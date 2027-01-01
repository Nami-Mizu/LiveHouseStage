import type { AvatarModelSummary } from '@lhs/protocol'
import avatarConfig from '../avatar.config.json'

export interface AvatarExpression {
  id: string
  label: string
  file: string
}

export interface AvatarMotion {
  id: string
  label: string
  file: string
}

export interface AvatarModelOption {
  kind: 'builtin' | 'custom'
  id: string
  name: string
  modelUrl: string
}

export type AvatarSelection = { kind: 'builtin' } | { kind: 'custom'; id: string }

const AVATAR_SELECTION_STORAGE_KEY = 'lhs.avatar-selection.v1'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export const AVATAR_NAME = avatarConfig.name
export const AVATAR_SLUG = avatarConfig.slug
export const AVATAR_MODEL_URL = `/models/${avatarConfig.slug}/model3.json`
export const AVATAR_EXPRESSIONS: AvatarExpression[] = avatarConfig.expressions
export const AVATAR_MOTIONS: AvatarMotion[] = avatarConfig.motions ?? []
export const AVATAR_HAS_IDLE_MOTION = Boolean(avatarConfig.idleMotion)
export const DEFAULT_EXPRESSION_ID = AVATAR_EXPRESSIONS[0]?.id ?? 'default'

export const BUILTIN_AVATAR_MODEL: AvatarModelOption = {
  kind: 'builtin',
  id: 'builtin',
  name: AVATAR_NAME,
  modelUrl: AVATAR_MODEL_URL,
}

export function customAvatarModelOption(summary: AvatarModelSummary): AvatarModelOption {
  return {
    kind: 'custom',
    id: summary.id,
    name: summary.name,
    modelUrl: summary.modelUrl,
  }
}

export function readAvatarSelection(): AvatarSelection {
  try {
    const raw = window.localStorage.getItem(AVATAR_SELECTION_STORAGE_KEY)
    if (!raw) {
      return { kind: 'builtin' }
    }
    const parsed: unknown = JSON.parse(raw)
    if (
      isRecord(parsed) &&
      parsed.kind === 'custom' &&
      typeof parsed.id === 'string' &&
      parsed.id.length > 0
    ) {
      return { kind: 'custom', id: parsed.id }
    }
  } catch {
    // Ignore invalid or unavailable browser storage.
  }
  return { kind: 'builtin' }
}

export function writeAvatarSelection(selection: AvatarSelection): void {
  try {
    window.localStorage.setItem(AVATAR_SELECTION_STORAGE_KEY, JSON.stringify(selection))
  } catch {
    // Storage is optional; the current selection still works for this session.
  }
}
