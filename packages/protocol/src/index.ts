import { z } from 'zod'

export const WS_PROTOCOL_VERSION = 0
export const SESSION_COOKIE_NAME = 'lhs_session'
export const SESSION_TTL_DAYS_DEFAULT = 30

export const LIVING_ROOM_CAPACITY = 12
export const BEDROOM_CAPACITY = 6
export const ROOM_CAPACITIES = {
  living: LIVING_ROOM_CAPACITY,
  bedroom: BEDROOM_CAPACITY,
} as const

export const DEFAULT_LIVING_ROOM_COUNT = 3
export const DEFAULT_BEDROOM_ROOM_COUNT = 12
export const MAX_LIVING_ROOM_COUNT = 50
export const MAX_BEDROOM_ROOM_COUNT = 200

export const FRIEND_CODE_LENGTH = 8
// Avoid I, O, 0, 1 so friend codes are easier to read aloud and type.
export const FRIEND_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export const CHAT_MAX_LENGTH = 300
export const NICKNAME_CHANGE_COOLDOWN_HOURS = 24
export const NICKNAME_CHANGE_COOLDOWN_MS = NICKNAME_CHANGE_COOLDOWN_HOURS * 60 * 60 * 1000
export const VOICE_TOKEN_TTL_SECONDS = 2 * 60 * 60
export const EMAIL_VERIFICATION_TTL_HOURS = 24
export const PASSWORD_RESET_TTL_HOURS = 1

export const STAGE_SYNC_HZ = 20
export const STAGE_SYNC_INTERVAL_MS = 1000 / STAGE_SYNC_HZ
export const STAGE_INITIAL_POSITION = { x: 0.5, y: 0.87 } as const
export const STAGE_WALK_BOUNDS = { xMin: 0.14, xMax: 0.8, yMin: 0.68, yMax: 0.92 } as const
export const STAGE_DEFAULT_EXPRESSION_ID = 'default'
export const STAGE_ID_MAX_LENGTH = 32

export const LIVING_SCENE_KEYS = [
  'livingroom-day',
  'livingroom-night',
  'livingroom-midnight-light',
  'livingroom-midnight',
] as const
export const BEDROOM_SCENE_KEYS = [
  'modern-day',
  'modern-dusk',
  'modern-midnight',
  'modern-midnight-lamp',
  'modern-midnight-ceiling',
] as const

export type RoomType = 'living' | 'bedroom'
export type LivingSceneKey = (typeof LIVING_SCENE_KEYS)[number]
export type BedroomSceneKey = (typeof BEDROOM_SCENE_KEYS)[number]
export type RoomSceneKey = LivingSceneKey | BedroomSceneKey

export interface UserSettings {
  invisible: boolean
  allowFriendJoin: boolean
}

export interface SelfUser {
  id: string
  email: string
  nickname: string
  friendCode: string
  settings: UserSettings
  createdAt: string
  nicknameChangedAt: string | null
  emailVerifiedAt: string | null
}

export interface UserPublic {
  id: string
  nickname: string
}

export interface RoomRef {
  id: string
  type: RoomType
  index: number
  displayName: string
}

export interface RoomView extends RoomRef {
  capacity: number
  sceneKey: RoomSceneKey
  occupancy: number
}

export interface RoomMember extends UserPublic {}

export interface AvatarModelSummary {
  id: string
  name: string
  modelUrl: string
}

export interface ChatMessage {
  id: string
  roomId: string
  userId: string
  nickname: string
  text: string
  sentAt: string
}

export interface FriendPresence extends UserPublic {
  online: boolean
  room: RoomRef | null
}

export interface IncomingFriendRequest {
  id: string
  from: UserPublic
  createdAt: string
}

export interface OutgoingFriendRequest {
  id: string
  to: UserPublic
  createdAt: string
}

export interface LobbyView {
  user: SelfUser
  livingRooms: RoomView[]
  bedroomSummary: {
    total: number
    empty: number
    capacity: number
  }
  friends: FriendPresence[]
  friendRequests: {
    incoming: IncomingFriendRequest[]
    outgoing: OutgoingFriendRequest[]
  }
  currentRoomId: string | null
}

export interface VoiceStatus {
  enabled: boolean
}

export interface VoiceCredentials {
  url: string
  token: string
  roomId: string
}

export interface LobbySnapshotEvent extends LobbyView {
  v: typeof WS_PROTOCOL_VERSION
  t: 'lobby.snapshot'
}

export interface RoomJoinedEvent {
  v: typeof WS_PROTOCOL_VERSION
  t: 'room.joined'
  room: RoomView
  members: RoomMember[]
}

export interface RoomMembersEvent {
  v: typeof WS_PROTOCOL_VERSION
  t: 'room.members'
  roomId: string
  members: RoomMember[]
}

export interface RoomLeftEvent {
  v: typeof WS_PROTOCOL_VERSION
  t: 'room.left'
  roomId: string
}

export interface RoomSceneEvent {
  v: typeof WS_PROTOCOL_VERSION
  t: 'room.scene'
  roomId: string
  sceneKey: RoomSceneKey
}

export type StageFacing = 1 | -1

export interface StagePose {
  x: number
  y: number
  facing: StageFacing
  moving: boolean
  expressionId: string
}

export interface StageActor extends StagePose {
  id: string
}

export interface RoomStateEvent {
  v: typeof WS_PROTOCOL_VERSION
  t: 'room.state'
  roomId: string
  actors: StageActor[]
}

export interface StageActionEvent {
  v: typeof WS_PROTOCOL_VERSION
  t: 'stage.action'
  roomId: string
  userId: string
  motionId: string
}

export interface ChatMessageEvent {
  v: typeof WS_PROTOCOL_VERSION
  t: 'chat.message'
  message: ChatMessage
}

export interface ErrorEvent {
  v: typeof WS_PROTOCOL_VERSION
  t: 'error'
  code: string
  message: string
}

export type ServerMessage =
  | LobbySnapshotEvent
  | RoomJoinedEvent
  | RoomMembersEvent
  | RoomLeftEvent
  | RoomSceneEvent
  | RoomStateEvent
  | StageActionEvent
  | ChatMessageEvent
  | ErrorEvent

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const emailSchema = z
  .string()
  .trim()
  .min(3, '邮箱格式不正确')
  .max(254, '邮箱过长')
  .regex(emailPattern, '邮箱格式不正确')

export const nicknameSchema = z
  .string()
  .trim()
  .min(2, '昵称至少 2 个字符')
  .max(24, '昵称最多 24 个字符')
  .refine((nickname) => !/\p{Cc}/u.test(nickname), '昵称包含非法字符')

export const passwordSchema = z.string().min(8, '密码至少 8 位').max(128, '密码最多 128 位')

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  nickname: nicknameSchema,
})

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, '请输入密码').max(128, '密码最多 128 位'),
})

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(16, '验证链接无效').max(512, '验证链接无效'),
})

export const passwordForgotSchema = z.object({
  email: emailSchema,
})

export const passwordResetSchema = z.object({
  token: z.string().trim().min(16, '重置链接无效').max(512, '重置链接无效'),
  password: passwordSchema,
})

export const friendCodeSchema = z
  .string()
  .trim()
  .length(FRIEND_CODE_LENGTH, '好友码应为 8 位')
  .regex(/^[A-Za-z0-9]+$/, '好友码格式不正确')

export const friendRequestSchema = z.object({
  friendCode: friendCodeSchema,
})

export const friendRespondSchema = z.object({
  requestId: z.string().min(1).max(64),
  accept: z.boolean(),
})

export const nicknameUpdateSchema = z.object({
  nickname: nicknameSchema,
})

export const settingsSchema = z
  .object({
    invisible: z.boolean().optional(),
    allowFriendJoin: z.boolean().optional(),
  })
  .refine((value) => value.invisible !== undefined || value.allowFriendJoin !== undefined, {
    message: '至少需要修改一项设置',
  })

export const blockUserSchema = z.object({
  userId: z.string().min(1).max(64),
})

export const lobbyJoinSchema = z.union([
  z.object({ option: z.literal('living-auto') }),
  z.object({ option: z.literal('living-specific'), roomId: z.string().min(1).max(32) }),
  z.object({ option: z.literal('bedroom-empty') }),
  z.object({ option: z.literal('bedroom-friend'), friendId: z.string().min(1).max(64) }),
])

const joinBase = {
  v: z.literal(WS_PROTOCOL_VERSION),
  t: z.literal('lobby.join'),
}

const stageNameSchema = z.string().trim().min(1, '状态无效').max(STAGE_ID_MAX_LENGTH, '状态无效')

export const clientMessageSchema = z.union([
  z.object({ ...joinBase, option: z.literal('living-auto') }),
  z.object({
    ...joinBase,
    option: z.literal('living-specific'),
    roomId: z.string().min(1).max(32),
  }),
  z.object({ ...joinBase, option: z.literal('bedroom-empty') }),
  z.object({
    ...joinBase,
    option: z.literal('bedroom-friend'),
    friendId: z.string().min(1).max(64),
  }),
  z.object({ v: z.literal(WS_PROTOCOL_VERSION), t: z.literal('room.leave') }),
  z.object({
    v: z.literal(WS_PROTOCOL_VERSION),
    t: z.literal('chat.send'),
    text: z.string().trim().min(1, '消息不能为空').max(CHAT_MAX_LENGTH, '消息过长'),
  }),
  z.object({
    v: z.literal(WS_PROTOCOL_VERSION),
    t: z.literal('stage.update'),
    x: z.number().min(STAGE_WALK_BOUNDS.xMin).max(STAGE_WALK_BOUNDS.xMax),
    y: z.number().min(STAGE_WALK_BOUNDS.yMin).max(STAGE_WALK_BOUNDS.yMax),
    facing: z.union([z.literal(1), z.literal(-1)]),
    moving: z.boolean(),
    expressionId: stageNameSchema,
  }),
  z.object({
    v: z.literal(WS_PROTOCOL_VERSION),
    t: z.literal('stage.action'),
    motionId: stageNameSchema,
  }),
])

export type ClientMessage = z.infer<typeof clientMessageSchema>
export type LobbyJoin = z.infer<typeof lobbyJoinSchema>
