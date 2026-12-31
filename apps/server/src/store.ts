import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import {
  FRIEND_CODE_ALPHABET,
  FRIEND_CODE_LENGTH,
  NICKNAME_CHANGE_COOLDOWN_HOURS,
  NICKNAME_CHANGE_COOLDOWN_MS,
  type SelfUser,
  type UserPublic,
  type UserSettings,
} from '@lhs/protocol'
import { AppError } from './errors.ts'

export interface UserRecord extends SelfUser {
  passwordHash: string
}

export interface FriendRequestRecord {
  id: string
  fromId: string
  toId: string
  createdAt: string
}

interface SessionRecord {
  userId: string
  expiresAt: number
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function emailKey(email: string): string {
  return email.trim().toLowerCase()
}

function nicknameKey(nickname: string): string {
  return nickname.trim().toLocaleLowerCase()
}

function generateFriendCode(): string {
  let code = ''
  for (let index = 0; index < FRIEND_CODE_LENGTH; index += 1) {
    code += FRIEND_CODE_ALPHABET[randomInt(FRIEND_CODE_ALPHABET.length)] ?? ''
  }
  return code
}

function formatCooldown(remainingMs: number): string {
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60_000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) {
    return `${totalMinutes} 分钟`
  }
  return minutes === 0 ? `${hours} 小时` : `${hours} 小时 ${minutes} 分钟`
}

/**
 * In-memory identity, session, and social graph for the first server slice.
 * The public interface is deliberately narrow so a PostgreSQL/Redis adapter can
 * replace it without changing the HTTP or WebSocket layers.
 */
export class MemoryStore {
  private readonly usersById = new Map<string, UserRecord>()
  private readonly userIdByEmail = new Map<string, string>()
  private readonly userIdByNickname = new Map<string, string>()
  private readonly userIdByFriendCode = new Map<string, string>()
  private readonly sessions = new Map<string, SessionRecord>()
  private readonly friendIds = new Map<string, Set<string>>()
  private readonly blockedIds = new Map<string, Set<string>>()
  private readonly friendRequests = new Map<string, FriendRequestRecord>()

  createUser(input: { email: string; nickname: string; passwordHash: string }): UserRecord {
    const email = emailKey(input.email)
    const nickname = input.nickname.trim()
    const nicknameLookup = nicknameKey(nickname)

    if (this.userIdByEmail.has(email)) {
      throw new AppError('EMAIL_TAKEN', '该邮箱已被注册', 409)
    }
    if (this.userIdByNickname.has(nicknameLookup)) {
      throw new AppError('NICKNAME_TAKEN', '该昵称已被使用', 409)
    }

    let friendCode: string | undefined
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const candidate = generateFriendCode()
      if (!this.userIdByFriendCode.has(candidate)) {
        friendCode = candidate
        break
      }
    }
    if (!friendCode) {
      throw new AppError('INTERNAL_ERROR', '无法生成好友码', 500)
    }

    const record: UserRecord = {
      id: randomUUID(),
      email,
      nickname,
      friendCode,
      settings: { invisible: false, allowFriendJoin: true },
      createdAt: new Date().toISOString(),
      nicknameChangedAt: null,
      passwordHash: input.passwordHash,
    }

    this.usersById.set(record.id, record)
    this.userIdByEmail.set(email, record.id)
    this.userIdByNickname.set(nicknameLookup, record.id)
    this.userIdByFriendCode.set(friendCode, record.id)
    this.friendIds.set(record.id, new Set())
    this.blockedIds.set(record.id, new Set())
    return record
  }

  getUserById(userId: string): UserRecord | undefined {
    return this.usersById.get(userId)
  }

  getUserByEmail(email: string): UserRecord | undefined {
    const userId = this.userIdByEmail.get(emailKey(email))
    return userId ? this.usersById.get(userId) : undefined
  }

  getUserByFriendCode(code: string): UserRecord | undefined {
    const userId = this.userIdByFriendCode.get(code.trim().toUpperCase())
    return userId ? this.usersById.get(userId) : undefined
  }

  getPublicUser(userId: string): UserPublic | undefined {
    const user = this.usersById.get(userId)
    return user ? { id: user.id, nickname: user.nickname } : undefined
  }

  toSelfUser(record: UserRecord): SelfUser {
    return {
      id: record.id,
      email: record.email,
      nickname: record.nickname,
      friendCode: record.friendCode,
      settings: { ...record.settings },
      createdAt: record.createdAt,
      nicknameChangedAt: record.nicknameChangedAt,
    }
  }

  updateNickname(userId: string, nickname: string, nowMs = Date.now()): SelfUser {
    const user = this.usersById.get(userId)
    if (!user) {
      throw new AppError('USER_NOT_FOUND', '用户不存在', 404)
    }

    const nextNickname = nickname.trim()
    if (nextNickname === user.nickname) {
      throw new AppError('NICKNAME_UNCHANGED', '昵称没有变化', 400)
    }

    const nextLookup = nicknameKey(nextNickname)
    const existingUserId = this.userIdByNickname.get(nextLookup)
    if (existingUserId && existingUserId !== userId) {
      throw new AppError('NICKNAME_TAKEN', '该昵称已被使用', 409)
    }

    if (user.nicknameChangedAt) {
      const changedAt = Date.parse(user.nicknameChangedAt)
      if (!Number.isNaN(changedAt)) {
        const remaining = changedAt + NICKNAME_CHANGE_COOLDOWN_MS - nowMs
        if (remaining > 0) {
          throw new AppError(
            'NICKNAME_CHANGE_TOO_SOON',
            `昵称每 ${NICKNAME_CHANGE_COOLDOWN_HOURS} 小时只能修改一次，还需等待${formatCooldown(remaining)}`,
            429,
          )
        }
      }
    }

    this.userIdByNickname.delete(nicknameKey(user.nickname))
    user.nickname = nextNickname
    user.nicknameChangedAt = new Date(nowMs).toISOString()
    this.userIdByNickname.set(nextLookup, userId)
    return this.toSelfUser(user)
  }

  updateSettings(userId: string, patch: Partial<UserSettings>): SelfUser {
    const user = this.usersById.get(userId)
    if (!user) {
      throw new AppError('USER_NOT_FOUND', '用户不存在', 404)
    }
    user.settings = {
      invisible: patch.invisible ?? user.settings.invisible,
      allowFriendJoin: patch.allowFriendJoin ?? user.settings.allowFriendJoin,
    }
    return this.toSelfUser(user)
  }

  createSession(userId: string, ttlMs: number): { token: string; expiresAt: number } {
    const token = randomBytes(32).toString('base64url')
    const expiresAt = Date.now() + ttlMs
    this.sessions.set(hashToken(token), { userId, expiresAt })
    return { token, expiresAt }
  }

  getUserBySessionToken(token: string): UserRecord | undefined {
    const tokenHash = hashToken(token)
    const session = this.sessions.get(tokenHash)
    if (!session) {
      return undefined
    }
    if (session.expiresAt <= Date.now()) {
      this.sessions.delete(tokenHash)
      return undefined
    }
    return this.usersById.get(session.userId)
  }

  deleteSession(token: string): void {
    this.sessions.delete(hashToken(token))
  }

  areFriends(firstUserId: string, secondUserId: string): boolean {
    return (
      (this.friendIds.get(firstUserId)?.has(secondUserId) ?? false) &&
      (this.friendIds.get(secondUserId)?.has(firstUserId) ?? false)
    )
  }

  getFriendIds(userId: string): string[] {
    return [...(this.friendIds.get(userId) ?? [])]
  }

  getPendingRequests(userId: string): {
    incoming: FriendRequestRecord[]
    outgoing: FriendRequestRecord[]
  } {
    const incoming: FriendRequestRecord[] = []
    const outgoing: FriendRequestRecord[] = []

    for (const request of this.friendRequests.values()) {
      if (request.toId === userId) {
        incoming.push(request)
      } else if (request.fromId === userId) {
        outgoing.push(request)
      }
    }

    const byCreatedAt = (left: FriendRequestRecord, right: FriendRequestRecord): number =>
      left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id)

    incoming.sort(byCreatedAt)
    outgoing.sort(byCreatedAt)
    return { incoming, outgoing }
  }

  sendFriendRequest(fromUserId: string, toUserId: string): FriendRequestRecord {
    if (fromUserId === toUserId) {
      throw new AppError('CANNOT_FRIEND_SELF', '不能添加自己为好友', 400)
    }
    if (!this.usersById.has(toUserId)) {
      throw new AppError('USER_NOT_FOUND', '用户不存在', 404)
    }
    if (this.areFriends(fromUserId, toUserId)) {
      throw new AppError('ALREADY_FRIENDS', '你们已经是好友了', 409)
    }
    if (this.isBlockedBetween(fromUserId, toUserId)) {
      throw new AppError('BLOCKED', '无法向该用户发送好友申请', 403)
    }

    for (const request of this.friendRequests.values()) {
      const sameDirection = request.fromId === fromUserId && request.toId === toUserId
      const reverseDirection = request.fromId === toUserId && request.toId === fromUserId
      if (sameDirection || reverseDirection) {
        throw new AppError('REQUEST_EXISTS', '已有待处理的好友申请', 409)
      }
    }

    const request: FriendRequestRecord = {
      id: randomUUID(),
      fromId: fromUserId,
      toId: toUserId,
      createdAt: new Date().toISOString(),
    }
    this.friendRequests.set(request.id, request)
    return request
  }

  respondFriendRequest(
    requestId: string,
    userId: string,
    accept: boolean,
  ): { request: FriendRequestRecord; accepted: boolean } {
    const request = this.friendRequests.get(requestId)
    if (!request || request.toId !== userId) {
      throw new AppError('REQUEST_NOT_FOUND', '好友申请不存在或已处理', 404)
    }
    if (accept && this.isBlockedBetween(request.fromId, request.toId)) {
      throw new AppError('FRIEND_UNAVAILABLE', '当前无法通过该好友申请', 409)
    }

    this.friendRequests.delete(requestId)
    if (accept) {
      this.addFriendPair(request.fromId, request.toId)
    }
    return { request, accepted: accept }
  }

  removeFriend(firstUserId: string, secondUserId: string): void {
    this.friendIds.get(firstUserId)?.delete(secondUserId)
    this.friendIds.get(secondUserId)?.delete(firstUserId)
  }

  blockUser(blockerId: string, blockedId: string): void {
    if (blockerId === blockedId) {
      throw new AppError('CANNOT_BLOCK_SELF', '不能拉黑自己', 400)
    }
    if (!this.usersById.has(blockedId)) {
      throw new AppError('USER_NOT_FOUND', '用户不存在', 404)
    }

    const blocked = this.blockedIds.get(blockerId)
    if (!blocked) {
      throw new AppError('USER_NOT_FOUND', '用户不存在', 404)
    }
    blocked.add(blockedId)
    this.removeFriend(blockerId, blockedId)
    this.removePendingBetween(blockerId, blockedId)
  }

  unblockUser(blockerId: string, blockedId: string): void {
    this.blockedIds.get(blockerId)?.delete(blockedId)
  }

  getBlockedIds(userId: string): string[] {
    return [...(this.blockedIds.get(userId) ?? [])]
  }

  isBlockedBetween(firstUserId: string, secondUserId: string): boolean {
    return (
      (this.blockedIds.get(firstUserId)?.has(secondUserId) ?? false) ||
      (this.blockedIds.get(secondUserId)?.has(firstUserId) ?? false)
    )
  }

  private addFriendPair(firstUserId: string, secondUserId: string): void {
    const firstFriends = this.friendIds.get(firstUserId)
    const secondFriends = this.friendIds.get(secondUserId)
    if (!firstFriends || !secondFriends) {
      throw new AppError('USER_NOT_FOUND', '用户不存在', 404)
    }
    firstFriends.add(secondUserId)
    secondFriends.add(firstUserId)
  }

  private removePendingBetween(firstUserId: string, secondUserId: string): void {
    for (const [requestId, request] of this.friendRequests) {
      const between =
        (request.fromId === firstUserId && request.toId === secondUserId) ||
        (request.fromId === secondUserId && request.toId === firstUserId)
      if (between) {
        this.friendRequests.delete(requestId)
      }
    }
  }
}
