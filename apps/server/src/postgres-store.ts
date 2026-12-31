import { randomBytes, randomUUID } from 'node:crypto'
import {
  NICKNAME_CHANGE_COOLDOWN_HOURS,
  NICKNAME_CHANGE_COOLDOWN_MS,
  type SelfUser,
  type UserPublic,
  type UserSettings,
} from '@lhs/protocol'
import type { SqlConnection, SqlDatabase } from './database.ts'
import { AppError } from './errors.ts'
import {
  emailKey,
  type FriendRequestRecord,
  formatCooldown,
  generateFriendCode,
  hashToken,
  nicknameKey,
  type Store,
  type UserRecord,
} from './store.ts'

interface UserRow {
  id: string
  email: string
  nickname: string
  friend_code: string
  password_hash: string
  invisible: boolean
  allow_friend_join: boolean
  created_at: Date | string
  nickname_changed_at: Date | string | null
  email_verified_at: Date | string | null
}

interface FriendRequestRow {
  id: string
  from_id: string
  to_id: string
  created_at: Date | string
}

type Timestamp = Date | string

function toIso(value: Timestamp): string {
  return (value instanceof Date ? value : new Date(value)).toISOString()
}

function toNullableIso(value: Timestamp | null): string | null {
  return value === null ? null : toIso(value)
}

function rowToUser(row: UserRow): UserRecord {
  return {
    id: row.id,
    email: row.email,
    nickname: row.nickname,
    friendCode: row.friend_code,
    passwordHash: row.password_hash,
    settings: {
      invisible: row.invisible,
      allowFriendJoin: row.allow_friend_join,
    },
    createdAt: toIso(row.created_at),
    nicknameChangedAt: toNullableIso(row.nickname_changed_at),
    emailVerifiedAt: toNullableIso(row.email_verified_at),
  }
}

function rowToFriendRequest(row: FriendRequestRow): FriendRequestRecord {
  return {
    id: row.id,
    fromId: row.from_id,
    toId: row.to_id,
    createdAt: toIso(row.created_at),
  }
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined
  }
  return (error as { code?: string }).code
}

function constraintName(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined
  }
  return (error as { constraint?: string }).constraint
}

function isUniqueViolation(error: unknown): boolean {
  return errorCode(error) === '23505'
}

/**
 * Durable identity, session, and social graph backed by PostgreSQL.
 * Keep this in sync with MemoryStore's observable behavior.
 */
export class PostgresStore implements Store {
  constructor(private readonly database: SqlDatabase) {}

  async createUser(input: {
    email: string
    nickname: string
    passwordHash: string
  }): Promise<UserRecord> {
    const email = emailKey(input.email)
    const nickname = input.nickname.trim()
    const nicknameLookup = nicknameKey(nickname)

    if (await this.emailExists(email)) {
      throw new AppError('EMAIL_TAKEN', '该邮箱已被注册', 409)
    }
    if (await this.nicknameExists(nicknameLookup)) {
      throw new AppError('NICKNAME_TAKEN', '该昵称已被使用', 409)
    }

    for (let attempt = 0; attempt < 20; attempt += 1) {
      const friendCode = generateFriendCode()
      try {
        const result = await this.database.query<UserRow>(
          `
            INSERT INTO users (
              id, email, email_key, nickname, nickname_key, friend_code, password_hash
            ) VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING *
          `,
          [randomUUID(), email, email, nickname, nicknameLookup, friendCode, input.passwordHash],
        )
        const row = result.rows[0]
        if (!row) {
          throw new AppError('INTERNAL_ERROR', '无法创建用户', 500)
        }
        return rowToUser(row)
      } catch (error) {
        if (!isUniqueViolation(error)) {
          throw error
        }
        const constraint = constraintName(error)
        if (constraint === 'users_friend_code_key') {
          continue
        }
        if (constraint === 'users_email_key') {
          throw new AppError('EMAIL_TAKEN', '该邮箱已被注册', 409)
        }
        if (constraint === 'users_nickname_key') {
          throw new AppError('NICKNAME_TAKEN', '该昵称已被使用', 409)
        }
        throw error
      }
    }

    throw new AppError('INTERNAL_ERROR', '无法生成好友码', 500)
  }

  async getUserById(userId: string): Promise<UserRecord | undefined> {
    const result = await this.database.query<UserRow>('SELECT * FROM users WHERE id = $1', [userId])
    const row = result.rows[0]
    return row ? rowToUser(row) : undefined
  }

  async getUserByEmail(email: string): Promise<UserRecord | undefined> {
    const result = await this.database.query<UserRow>('SELECT * FROM users WHERE email_key = $1', [
      emailKey(email),
    ])
    const row = result.rows[0]
    return row ? rowToUser(row) : undefined
  }

  async getUserByFriendCode(code: string): Promise<UserRecord | undefined> {
    const result = await this.database.query<UserRow>(
      'SELECT * FROM users WHERE friend_code = $1',
      [code.trim().toUpperCase()],
    )
    const row = result.rows[0]
    return row ? rowToUser(row) : undefined
  }

  async getPublicUser(userId: string): Promise<UserPublic | undefined> {
    const result = await this.database.query<{ id: string; nickname: string }>(
      'SELECT id, nickname FROM users WHERE id = $1',
      [userId],
    )
    return result.rows[0]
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
      emailVerifiedAt: record.emailVerifiedAt,
    }
  }

  async updateNickname(userId: string, nickname: string, nowMs = Date.now()): Promise<SelfUser> {
    return this.database.transaction(async (connection) => {
      const currentResult = await connection.query<UserRow>(
        'SELECT * FROM users WHERE id = $1 FOR UPDATE',
        [userId],
      )
      const current = currentResult.rows[0]
      if (!current) {
        throw new AppError('USER_NOT_FOUND', '用户不存在', 404)
      }

      const nextNickname = nickname.trim()
      if (nextNickname === current.nickname) {
        throw new AppError('NICKNAME_UNCHANGED', '昵称没有变化', 400)
      }

      const nextLookup = nicknameKey(nextNickname)
      const takenResult = await connection.query<{ id: string }>(
        'SELECT id FROM users WHERE nickname_key = $1 AND id <> $2 LIMIT 1',
        [nextLookup, userId],
      )
      if (takenResult.rows.length > 0) {
        throw new AppError('NICKNAME_TAKEN', '该昵称已被使用', 409)
      }

      if (current.nickname_changed_at) {
        const changedAt =
          current.nickname_changed_at instanceof Date
            ? current.nickname_changed_at.getTime()
            : new Date(current.nickname_changed_at).getTime()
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

      try {
        const updatedResult = await connection.query<UserRow>(
          `
            UPDATE users
            SET nickname = $2, nickname_key = $3, nickname_changed_at = $4
            WHERE id = $1
            RETURNING *
          `,
          [userId, nextNickname, nextLookup, new Date(nowMs)],
        )
        const updated = updatedResult.rows[0]
        if (!updated) {
          throw new AppError('USER_NOT_FOUND', '用户不存在', 404)
        }
        return this.toSelfUser(rowToUser(updated))
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new AppError('NICKNAME_TAKEN', '该昵称已被使用', 409)
        }
        throw error
      }
    })
  }

  async updateSettings(userId: string, patch: Partial<UserSettings>): Promise<SelfUser> {
    const result = await this.database.query<UserRow>(
      `
        UPDATE users
        SET
          invisible = COALESCE($2::boolean, invisible),
          allow_friend_join = COALESCE($3::boolean, allow_friend_join)
        WHERE id = $1
        RETURNING *
      `,
      [userId, patch.invisible ?? null, patch.allowFriendJoin ?? null],
    )
    const row = result.rows[0]
    if (!row) {
      throw new AppError('USER_NOT_FOUND', '用户不存在', 404)
    }
    return this.toSelfUser(rowToUser(row))
  }

  async createSession(
    userId: string,
    ttlMs: number,
  ): Promise<{ token: string; expiresAt: number }> {
    const token = randomBytes(32).toString('base64url')
    const expiresAt = Date.now() + ttlMs
    await this.database.query(
      'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)',
      [hashToken(token), userId, new Date(expiresAt)],
    )
    return { token, expiresAt }
  }

  async getUserBySessionToken(token: string): Promise<UserRecord | undefined> {
    const tokenHash = hashToken(token)
    const result = await this.database.query<UserRow>(
      `
        SELECT u.*
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now()
      `,
      [tokenHash],
    )
    const row = result.rows[0]
    if (row) {
      return rowToUser(row)
    }
    await this.database.query(
      'DELETE FROM sessions WHERE token_hash = $1 AND expires_at <= now()',
      [tokenHash],
    )
    return undefined
  }

  async deleteSession(token: string): Promise<void> {
    await this.database.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)])
  }

  async createEmailVerificationToken(
    userId: string,
    ttlMs: number,
  ): Promise<{ token: string; expiresAt: number }> {
    return this.issueAuthToken(userId, 'verify_email', ttlMs)
  }

  async verifyEmailWithToken(token: string): Promise<SelfUser> {
    return this.database.transaction(async (connection) => {
      const userId = await this.consumeAuthToken(connection, token, 'verify_email')
      const result = await connection.query<UserRow>(
        'UPDATE users SET email_verified_at = now() WHERE id = $1 RETURNING *',
        [userId],
      )
      const row = result.rows[0]
      if (!row) {
        throw new AppError('USER_NOT_FOUND', '用户不存在', 404)
      }
      return this.toSelfUser(rowToUser(row))
    })
  }

  async createPasswordResetToken(
    userId: string,
    ttlMs: number,
  ): Promise<{ token: string; expiresAt: number }> {
    return this.issueAuthToken(userId, 'reset_password', ttlMs)
  }

  async resetPasswordWithToken(token: string, passwordHash: string): Promise<SelfUser> {
    return this.database.transaction(async (connection) => {
      const userId = await this.consumeAuthToken(connection, token, 'reset_password')
      const result = await connection.query<UserRow>(
        'UPDATE users SET password_hash = $2 WHERE id = $1 RETURNING *',
        [userId, passwordHash],
      )
      const row = result.rows[0]
      if (!row) {
        throw new AppError('USER_NOT_FOUND', '用户不存在', 404)
      }
      await connection.query('DELETE FROM sessions WHERE user_id = $1', [userId])
      await connection.query(
        'UPDATE auth_tokens SET consumed_at = now() WHERE user_id = $1 AND consumed_at IS NULL',
        [userId],
      )
      return this.toSelfUser(rowToUser(row))
    })
  }

  async areFriends(firstUserId: string, secondUserId: string): Promise<boolean> {
    return this.friendshipsExist(this.database, firstUserId, secondUserId)
  }

  async getFriendIds(userId: string): Promise<string[]> {
    const result = await this.database.query<{ friend_id: string }>(
      'SELECT friend_id FROM friendships WHERE user_id = $1 ORDER BY created_at, friend_id',
      [userId],
    )
    return result.rows.map((row) => row.friend_id)
  }

  async getPendingRequests(userId: string): Promise<{
    incoming: FriendRequestRecord[]
    outgoing: FriendRequestRecord[]
  }> {
    const result = await this.database.query<FriendRequestRow>(
      `
        SELECT id, from_id, to_id, created_at
        FROM friend_requests
        WHERE from_id = $1 OR to_id = $1
        ORDER BY created_at, id
      `,
      [userId],
    )
    const incoming: FriendRequestRecord[] = []
    const outgoing: FriendRequestRecord[] = []
    for (const row of result.rows) {
      const request = rowToFriendRequest(row)
      if (request.toId === userId) {
        incoming.push(request)
      } else {
        outgoing.push(request)
      }
    }
    return { incoming, outgoing }
  }

  async sendFriendRequest(fromUserId: string, toUserId: string): Promise<FriendRequestRecord> {
    if (fromUserId === toUserId) {
      throw new AppError('CANNOT_FRIEND_SELF', '不能添加自己为好友', 400)
    }

    return this.database.transaction(async (connection) => {
      const targetResult = await connection.query<{ id: string }>(
        'SELECT id FROM users WHERE id = $1',
        [toUserId],
      )
      if (targetResult.rows.length === 0) {
        throw new AppError('USER_NOT_FOUND', '用户不存在', 404)
      }
      if (await this.friendshipsExist(connection, fromUserId, toUserId)) {
        throw new AppError('ALREADY_FRIENDS', '你们已经是好友了', 409)
      }
      if (await this.blockedBetween(connection, fromUserId, toUserId)) {
        throw new AppError('BLOCKED', '无法向该用户发送好友申请', 403)
      }

      const existingResult = await connection.query<{ id: string }>(
        `
          SELECT id FROM friend_requests
          WHERE (from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)
          LIMIT 1
        `,
        [fromUserId, toUserId],
      )
      if (existingResult.rows.length > 0) {
        throw new AppError('REQUEST_EXISTS', '已有待处理的好友申请', 409)
      }

      const request: FriendRequestRecord = {
        id: randomUUID(),
        fromId: fromUserId,
        toId: toUserId,
        createdAt: new Date().toISOString(),
      }
      try {
        await connection.query(
          'INSERT INTO friend_requests (id, from_id, to_id, created_at) VALUES ($1, $2, $3, $4)',
          [request.id, request.fromId, request.toId, new Date(request.createdAt)],
        )
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new AppError('REQUEST_EXISTS', '已有待处理的好友申请', 409)
        }
        throw error
      }
      return request
    })
  }

  async respondFriendRequest(
    requestId: string,
    userId: string,
    accept: boolean,
  ): Promise<{ request: FriendRequestRecord; accepted: boolean }> {
    return this.database.transaction(async (connection) => {
      const requestResult = await connection.query<FriendRequestRow>(
        `
          SELECT id, from_id, to_id, created_at
          FROM friend_requests
          WHERE id = $1
          FOR UPDATE
        `,
        [requestId],
      )
      const row = requestResult.rows[0]
      if (!row || row.to_id !== userId) {
        throw new AppError('REQUEST_NOT_FOUND', '好友申请不存在或已处理', 404)
      }
      if (accept && (await this.blockedBetween(connection, row.from_id, row.to_id))) {
        throw new AppError('FRIEND_UNAVAILABLE', '当前无法通过该好友申请', 409)
      }

      await connection.query('DELETE FROM friend_requests WHERE id = $1', [requestId])
      if (accept) {
        await connection.query(
          `
            INSERT INTO friendships (user_id, friend_id)
            VALUES ($1, $2), ($2, $1)
            ON CONFLICT DO NOTHING
          `,
          [row.from_id, row.to_id],
        )
      }
      return { request: rowToFriendRequest(row), accepted: accept }
    })
  }

  async removeFriend(firstUserId: string, secondUserId: string): Promise<void> {
    await this.database.query(
      `
        DELETE FROM friendships
        WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)
      `,
      [firstUserId, secondUserId],
    )
  }

  async blockUser(blockerId: string, blockedId: string): Promise<void> {
    if (blockerId === blockedId) {
      throw new AppError('CANNOT_BLOCK_SELF', '不能拉黑自己', 400)
    }

    await this.database.transaction(async (connection) => {
      const targetResult = await connection.query<{ id: string }>(
        'SELECT id FROM users WHERE id = $1',
        [blockedId],
      )
      if (targetResult.rows.length === 0) {
        throw new AppError('USER_NOT_FOUND', '用户不存在', 404)
      }
      const blockerResult = await connection.query<{ id: string }>(
        'SELECT id FROM users WHERE id = $1',
        [blockerId],
      )
      if (blockerResult.rows.length === 0) {
        throw new AppError('USER_NOT_FOUND', '用户不存在', 404)
      }

      await connection.query(
        'INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [blockerId, blockedId],
      )
      await connection.query(
        `
          DELETE FROM friendships
          WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $2 AND friend_id = $1)
        `,
        [blockerId, blockedId],
      )
      await connection.query(
        `
          DELETE FROM friend_requests
          WHERE (from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)
        `,
        [blockerId, blockedId],
      )
    })
  }

  async unblockUser(blockerId: string, blockedId: string): Promise<void> {
    await this.database.query('DELETE FROM blocks WHERE blocker_id = $1 AND blocked_id = $2', [
      blockerId,
      blockedId,
    ])
  }

  async getBlockedIds(userId: string): Promise<string[]> {
    const result = await this.database.query<{ blocked_id: string }>(
      'SELECT blocked_id FROM blocks WHERE blocker_id = $1 ORDER BY created_at, blocked_id',
      [userId],
    )
    return result.rows.map((row) => row.blocked_id)
  }

  async isBlockedBetween(firstUserId: string, secondUserId: string): Promise<boolean> {
    return this.blockedBetween(this.database, firstUserId, secondUserId)
  }

  async close(): Promise<void> {
    await this.database.close()
  }

  private async issueAuthToken(
    userId: string,
    purpose: 'verify_email' | 'reset_password',
    ttlMs: number,
  ): Promise<{ token: string; expiresAt: number }> {
    return this.database.transaction(async (connection) => {
      const userResult = await connection.query<{ id: string }>(
        'SELECT id FROM users WHERE id = $1',
        [userId],
      )
      if (userResult.rows.length === 0) {
        throw new AppError('USER_NOT_FOUND', '用户不存在', 404)
      }
      await connection.query(
        'UPDATE auth_tokens SET consumed_at = now() WHERE user_id = $1 AND purpose = $2 AND consumed_at IS NULL',
        [userId, purpose],
      )
      const token = randomBytes(32).toString('base64url')
      const expiresAt = Date.now() + ttlMs
      await connection.query(
        'INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at) VALUES ($1, $2, $3, $4)',
        [hashToken(token), userId, purpose, new Date(expiresAt)],
      )
      return { token, expiresAt }
    })
  }

  private async consumeAuthToken(
    connection: SqlConnection,
    token: string,
    purpose: 'verify_email' | 'reset_password',
  ): Promise<string> {
    const result = await connection.query<{ user_id: string }>(
      `
        UPDATE auth_tokens
        SET consumed_at = now()
        WHERE token_hash = $1
          AND purpose = $2
          AND consumed_at IS NULL
          AND expires_at > now()
        RETURNING user_id
      `,
      [hashToken(token), purpose],
    )
    const row = result.rows[0]
    if (!row) {
      throw new AppError('INVALID_TOKEN', '链接无效或已过期', 400)
    }
    return row.user_id
  }

  private async emailExists(email: string): Promise<boolean> {
    const result = await this.database.query<{ exists: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM users WHERE email_key = $1) AS exists',
      [email],
    )
    return result.rows[0]?.exists ?? false
  }

  private async nicknameExists(nickname: string): Promise<boolean> {
    const result = await this.database.query<{ exists: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM users WHERE nickname_key = $1) AS exists',
      [nickname],
    )
    return result.rows[0]?.exists ?? false
  }

  private async friendshipsExist(
    connection: SqlConnection,
    firstUserId: string,
    secondUserId: string,
  ): Promise<boolean> {
    const result = await connection.query<{ exists: boolean }>(
      `
        SELECT EXISTS (
          SELECT 1 FROM friendships WHERE user_id = $1 AND friend_id = $2
        ) AS exists
      `,
      [firstUserId, secondUserId],
    )
    return result.rows[0]?.exists ?? false
  }

  private async blockedBetween(
    connection: SqlConnection,
    firstUserId: string,
    secondUserId: string,
  ): Promise<boolean> {
    const result = await connection.query<{ exists: boolean }>(
      `
        SELECT EXISTS (
          SELECT 1 FROM blocks
          WHERE (blocker_id = $1 AND blocked_id = $2)
             OR (blocker_id = $2 AND blocked_id = $1)
        ) AS exists
      `,
      [firstUserId, secondUserId],
    )
    return result.rows[0]?.exists ?? false
  }
}
