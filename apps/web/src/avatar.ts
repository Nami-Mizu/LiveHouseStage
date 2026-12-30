import avatarConfig from '../avatar.config.json'

export interface AvatarExpression {
  id: string
  label: string
  file: string
}

export const AVATAR_NAME = avatarConfig.name
export const AVATAR_SLUG = avatarConfig.slug
export const AVATAR_MODEL_URL = `/models/${avatarConfig.slug}/model3.json`
export const AVATAR_EXPRESSIONS: AvatarExpression[] = avatarConfig.expressions
export const DEFAULT_EXPRESSION_ID = AVATAR_EXPRESSIONS[0]?.id ?? 'default'
