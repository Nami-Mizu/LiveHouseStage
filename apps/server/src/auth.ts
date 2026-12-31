import '@fastify/cookie'
import { SESSION_COOKIE_NAME, SESSION_TTL_DAYS_DEFAULT } from '@lhs/protocol'
import { hash, verify } from '@node-rs/argon2'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { AppError } from './errors.ts'
import type { MemoryStore, UserRecord } from './store.ts'

const SESSION_TTL_MS = SESSION_TTL_DAYS_DEFAULT * 24 * 60 * 60 * 1000

/** @node-rs/argon2 defaults to Argon2id. */
export async function createPasswordHash(password: string): Promise<string> {
  return hash(password)
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  return verify(passwordHash, password)
}

export function setSessionCookie(reply: FastifyReply, token: string, secureCookie: boolean): void {
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: secureCookie,
    maxAge: SESSION_TTL_DAYS_DEFAULT * 24 * 60 * 60,
  })
}

export function clearSessionCookie(reply: FastifyReply, secureCookie: boolean): void {
  reply.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: secureCookie,
  })
}

function getSessionToken(request: FastifyRequest): string | null {
  const value = request.cookies?.[SESSION_COOKIE_NAME]
  return typeof value === 'string' && value.length > 0 ? value : null
}

export function resolveRequestUser(request: FastifyRequest, store: MemoryStore): UserRecord | null {
  const token = getSessionToken(request)
  if (!token) {
    return null
  }
  return store.getUserBySessionToken(token) ?? null
}

export function requireRequestUser(request: FastifyRequest, store: MemoryStore): UserRecord {
  const user = resolveRequestUser(request, store)
  if (!user) {
    throw new AppError('UNAUTHENTICATED', '请先登录', 401)
  }
  return user
}

export function issueSession(
  store: MemoryStore,
  reply: FastifyReply,
  userId: string,
  secureCookie: boolean,
): void {
  const session = store.createSession(userId, SESSION_TTL_MS)
  setSessionCookie(reply, session.token, secureCookie)
}

export function revokeSession(
  request: FastifyRequest,
  store: MemoryStore,
  reply: FastifyReply,
  secureCookie: boolean,
): void {
  const token = getSessionToken(request)
  if (token) {
    store.deleteSession(token)
  }
  clearSessionCookie(reply, secureCookie)
}
