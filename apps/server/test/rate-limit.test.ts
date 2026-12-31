import assert from 'node:assert/strict'
import test from 'node:test'
import { MemoryRateLimiter } from '../src/rate-limit.ts'

test('MemoryRateLimiter blocks requests over the limit and resets after the window', async () => {
  const limiter = new MemoryRateLimiter()
  try {
    const first = await limiter.consume('login:test', 2, 40)
    assert.deepEqual(first, { allowed: true, retryAfterSeconds: 0 })
    assert.deepEqual(await limiter.consume('login:test', 2, 40), {
      allowed: true,
      retryAfterSeconds: 0,
    })

    const blocked = await limiter.consume('login:test', 2, 40)
    assert.equal(blocked.allowed, false)
    assert.ok(blocked.retryAfterSeconds >= 1)

    await new Promise((resolve) => setTimeout(resolve, 60))
    assert.deepEqual(await limiter.consume('login:test', 2, 40), {
      allowed: true,
      retryAfterSeconds: 0,
    })
  } finally {
    await limiter.close()
  }
})

test('MemoryRateLimiter keeps separate keys independent', async () => {
  const limiter = new MemoryRateLimiter()
  try {
    await limiter.consume('login:alice', 1, 60_000)
    assert.equal((await limiter.consume('login:alice', 1, 60_000)).allowed, false)
    assert.equal((await limiter.consume('login:bob', 1, 60_000)).allowed, true)
  } finally {
    await limiter.close()
  }
})
