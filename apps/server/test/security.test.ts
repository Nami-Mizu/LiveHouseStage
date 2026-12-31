import assert from 'node:assert/strict'
import test from 'node:test'
import type { SelfUser } from '@lhs/protocol'
import { loadConfig } from '../src/config.ts'
import type { EmailMessage, EmailSender } from '../src/email.ts'
import type { RateLimiter } from '../src/rate-limit.ts'
import { withTestServer } from './helpers.ts'

type ErrorBody = { error: { code: string; message: string } }

class RecordingEmailSender implements EmailSender {
  readonly messages: EmailMessage[] = []

  async send(message: EmailMessage): Promise<void> {
    this.messages.push(message)
  }
}

function tokenFrom(message: EmailMessage, path: string): string {
  const match = new RegExp(`${path.replaceAll('/', '\\/')}\\?token=([A-Za-z0-9_-]+)`).exec(
    message.text,
  )
  assert.ok(match?.[1], `邮件中应包含 ${path} 链接`)
  return match[1]
}

test('production config requires database, redis, public URL and SMTP', () => {
  const base = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://lhs:secret@db/lhs',
    REDIS_URL: 'redis://redis:6379',
    LHS_PUBLIC_URL: 'https://stage.example.com',
    LHS_SMTP_URL: 'smtp://mail.example.com:587',
  }
  assert.doesNotThrow(() => loadConfig(base))
  for (const name of ['DATABASE_URL', 'REDIS_URL', 'LHS_PUBLIC_URL', 'LHS_SMTP_URL']) {
    assert.throws(() => loadConfig({ ...base, [name]: '' }), new RegExp(name))
  }
})

test('register sends a verification email and its one-time token verifies the email', async () => {
  const emailSender = new RecordingEmailSender()
  await withTestServer({ emailSender }, async (server) => {
    const alice = await server.register('Alice', { email: 'alice@example.com' })
    assert.equal(alice.user.emailVerifiedAt, null)
    assert.equal(emailSender.messages.length, 1)
    assert.equal(emailSender.messages[0]?.to, 'alice@example.com')
    assert.match(emailSender.messages[0]?.subject ?? '', /验证/)

    const token = tokenFrom(emailSender.messages[0] as EmailMessage, '/api/auth/email/verify')
    const verified = await server.request<{ user: SelfUser }>('/api/auth/email/verify', {
      method: 'POST',
      body: { token },
    })
    assert.equal(verified.status, 200)
    assert.ok(verified.data.user.emailVerifiedAt)

    const session = await server.request<{ user: SelfUser | null }>('/api/auth/session', {
      cookie: alice.cookie,
    })
    assert.ok(session.data.user?.emailVerifiedAt)

    const reuse = await server.request<ErrorBody>('/api/auth/email/verify', {
      method: 'POST',
      body: { token },
    })
    assert.equal(reuse.status, 400)
    assert.equal(reuse.data.error.code, 'INVALID_TOKEN')

    const resend = await server.request<ErrorBody>('/api/auth/email/verify/resend', {
      method: 'POST',
      cookie: alice.cookie,
    })
    assert.equal(resend.status, 409)
    assert.equal(resend.data.error.code, 'EMAIL_ALREADY_VERIFIED')
  })
})

test('unverified users can request a fresh verification email', async () => {
  const emailSender = new RecordingEmailSender()
  await withTestServer({ emailSender }, async (server) => {
    const alice = await server.register('Alice', { email: 'alice@example.com' })
    assert.equal(emailSender.messages.length, 1)

    const resend = await server.request<{ ok: boolean }>('/api/auth/email/verify/resend', {
      method: 'POST',
      cookie: alice.cookie,
    })
    assert.equal(resend.status, 202)
    assert.equal(resend.data.ok, true)
    assert.equal(emailSender.messages.length, 2)

    const firstToken = tokenFrom(emailSender.messages[0] as EmailMessage, '/api/auth/email/verify')
    const secondToken = tokenFrom(emailSender.messages[1] as EmailMessage, '/api/auth/email/verify')
    assert.notEqual(firstToken, secondToken)
  })
})

test('password reset consumes a one-time token and revokes existing sessions', async () => {
  const emailSender = new RecordingEmailSender()
  await withTestServer({ emailSender }, async (server) => {
    const alice = await server.register('Alice', { email: 'alice@example.com' })
    const forgot = await server.request<{ ok: boolean }>('/api/auth/password/forgot', {
      method: 'POST',
      body: { email: 'alice@example.com' },
    })
    assert.equal(forgot.status, 202)
    assert.equal(forgot.data.ok, true)
    assert.equal(emailSender.messages.length, 2)

    const message = emailSender.messages[1] as EmailMessage
    assert.match(message.subject, /重置/)
    const token = tokenFrom(message, '/api/auth/password/reset')

    const reset = await server.request<{ ok: boolean }>('/api/auth/password/reset', {
      method: 'POST',
      body: { token, password: 'new-password-456' },
    })
    assert.equal(reset.status, 200)
    assert.equal(reset.data.ok, true)

    const session = await server.request<{ user: SelfUser | null }>('/api/auth/session', {
      cookie: alice.cookie,
    })
    assert.equal(session.data.user, null)

    const oldLogin = await server.request<ErrorBody>('/api/auth/login', {
      method: 'POST',
      body: { email: alice.email, password: alice.password },
    })
    assert.equal(oldLogin.status, 401)

    const newLogin = await server.request<{ user: SelfUser }>('/api/auth/login', {
      method: 'POST',
      body: { email: alice.email, password: 'new-password-456' },
    })
    assert.equal(newLogin.status, 200)
    assert.equal(newLogin.data.user.id, alice.user.id)

    const reuse = await server.request<ErrorBody>('/api/auth/password/reset', {
      method: 'POST',
      body: { token, password: 'another-password-789' },
    })
    assert.equal(reuse.status, 400)
    assert.equal(reuse.data.error.code, 'INVALID_TOKEN')
  })
})

test('forgot-password responses do not reveal whether an email exists', async () => {
  const emailSender = new RecordingEmailSender()
  await withTestServer({ emailSender }, async (server) => {
    const unknown = await server.request<{ ok: boolean }>('/api/auth/password/forgot', {
      method: 'POST',
      body: { email: 'missing@example.com' },
    })
    assert.equal(unknown.status, 202)
    assert.equal(unknown.data.ok, true)
    assert.equal(emailSender.messages.length, 0)
  })
})

test('email verification and password reset links render HTML pages', async () => {
  const emailSender = new RecordingEmailSender()
  await withTestServer({ emailSender }, async (server) => {
    const alice = await server.register('Alice', { email: 'alice@example.com' })
    const verifyToken = tokenFrom(emailSender.messages[0] as EmailMessage, '/api/auth/email/verify')

    const verifyPage = await fetch(
      `${server.baseUrl}/api/auth/email/verify?token=${encodeURIComponent(verifyToken)}`,
    )
    assert.equal(verifyPage.status, 200)
    assert.match(verifyPage.headers.get('content-type') ?? '', /text\/html/)
    assert.match(await verifyPage.text(), /邮箱验证成功/)

    const session = await server.request<{ user: SelfUser | null }>('/api/auth/session', {
      cookie: alice.cookie,
    })
    assert.ok(session.data.user?.emailVerifiedAt)

    const invalidPage = await fetch(
      `${server.baseUrl}/api/auth/email/verify?token=${'x'.repeat(32)}`,
    )
    assert.equal(invalidPage.status, 400)
    assert.match(await invalidPage.text(), /邮箱验证失败/)

    const forgot = await server.request<{ ok: boolean }>('/api/auth/password/forgot', {
      method: 'POST',
      body: { email: 'alice@example.com' },
    })
    assert.equal(forgot.status, 202)
    const resetToken = tokenFrom(
      emailSender.messages[1] as EmailMessage,
      '/api/auth/password/reset',
    )
    const resetPage = await fetch(
      `${server.baseUrl}/api/auth/password/reset?token=${encodeURIComponent(resetToken)}`,
    )
    assert.equal(resetPage.status, 200)
    assert.match(await resetPage.text(), /id="reset-form"/)

    const badResetPage = await fetch(`${server.baseUrl}/api/auth/password/reset?token=short`)
    assert.equal(badResetPage.status, 400)
    assert.match(await badResetPage.text(), /重置密码链接无效/)
  })
})

test('login and friend-code lookup are rate limited', async () => {
  const rateLimiter: RateLimiter = {
    async consume(key) {
      if (key.startsWith('login:') || key.startsWith('friend-lookup:')) {
        return { allowed: false, retryAfterSeconds: 42 }
      }
      return { allowed: true, retryAfterSeconds: 0 }
    },
    async close() {},
  }

  await withTestServer({ rateLimiter }, async (server) => {
    const alice = await server.register('Alice')
    const login = await fetch(`${server.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: alice.email, password: alice.password }),
    })
    assert.equal(login.status, 429)
    assert.equal(login.headers.get('retry-after'), '42')
    const loginBody = (await login.json()) as ErrorBody
    assert.equal(loginBody.error.code, 'RATE_LIMITED')

    const friendLookup = await server.request<ErrorBody>('/api/friends/request', {
      method: 'POST',
      cookie: alice.cookie,
      body: { friendCode: 'ABCDEFGH' },
    })
    assert.equal(friendLookup.status, 429)
    assert.equal(friendLookup.data.error.code, 'RATE_LIMITED')
  })
})

test('friend requests are rate limited per user', async () => {
  const rateLimiter: RateLimiter = {
    async consume(key) {
      if (key.startsWith('friend-request:')) {
        return { allowed: false, retryAfterSeconds: 7 }
      }
      return { allowed: true, retryAfterSeconds: 0 }
    },
    async close() {},
  }

  await withTestServer({ rateLimiter }, async (server) => {
    const alice = await server.register('Alice')
    const bob = await server.register('Bob')
    const response = await server.request<ErrorBody>('/api/friends/request', {
      method: 'POST',
      cookie: alice.cookie,
      body: { friendCode: bob.user.friendCode },
    })
    assert.equal(response.status, 429)
    assert.equal(response.data.error.code, 'RATE_LIMITED')
  })
})
