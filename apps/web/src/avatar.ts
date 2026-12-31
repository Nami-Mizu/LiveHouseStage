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

export const AVATAR_NAME = avatarConfig.name
export const AVATAR_SLUG = avatarConfig.slug
export const AVATAR_MODEL_URL = `/models/${avatarConfig.slug}/model3.json`
export const AVATAR_EXPRESSIONS: AvatarExpression[] = avatarConfig.expressions
export const AVATAR_MOTIONS: AvatarMotion[] = avatarConfig.motions ?? []
export const AVATAR_HAS_IDLE_MOTION = Boolean(avatarConfig.idleMotion)
export const DEFAULT_EXPRESSION_ID = AVATAR_EXPRESSIONS[0]?.id ?? 'default'
