import { Redis } from 'ioredis'

export interface RateLimitResult {
  allowed: boolean
  retryAfterSeconds: number
}

export interface RateLimiter {
  consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult>
  close(): Promise<void>
}

interface Bucket {
  count: number
  resetAt: number
}

export class MemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, Bucket>()

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const now = Date.now()
    const current = this.buckets.get(key)
    if (!current || current.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs })
      this.cleanup(now)
    } else {
      current.count += 1
    }

    const bucket = this.buckets.get(key)
    if (!bucket || bucket.count <= limit) {
      return { allowed: true, retryAfterSeconds: 0 }
    }
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    }
  }

  async close(): Promise<void> {
    this.buckets.clear()
  }

  private cleanup(now: number): void {
    if (this.buckets.size < 1000) {
      return
    }
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) {
        this.buckets.delete(key)
      }
    }
  }
}

const FIXED_WINDOW_LUA = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return { count, redis.call('PTTL', KEYS[1]) }
`

export class RedisRateLimiter implements RateLimiter {
  private readonly fallback = new MemoryRateLimiter()

  private constructor(
    private readonly redis: Redis,
    private readonly onError: (error: unknown) => void,
  ) {}

  static async connect(
    url: string,
    onError: (error: unknown) => void = () => undefined,
  ): Promise<RedisRateLimiter> {
    const redis = new Redis(url, {
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 3000,
    })
    try {
      await redis.connect()
    } catch (error) {
      redis.disconnect()
      throw error
    }
    return new RedisRateLimiter(redis, onError)
  }

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    try {
      const result = (await this.redis.eval(FIXED_WINDOW_LUA, 1, `lhs:rate:${key}`, windowMs)) as [
        number,
        number,
      ]
      const [count, ttlMs] = result
      if (count <= limit) {
        return { allowed: true, retryAfterSeconds: 0 }
      }
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(ttlMs / 1000)) }
    } catch (error) {
      this.onError(error)
      return this.fallback.consume(key, limit, windowMs)
    }
  }

  async close(): Promise<void> {
    await this.redis.quit().catch(() => undefined)
    await this.fallback.close()
  }
}
