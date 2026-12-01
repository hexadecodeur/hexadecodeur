import { Ratelimit } from "@upstash/ratelimit"
import { Redis } from "@upstash/redis"

/**
 * @param {object} config
 * @param {string} config.url
 * @param {string} config.token
 * @param {{ attemptsPerMinute: number, successPerHour: number, emailPerDay: number, redisTimeoutMs: number }} config.limits
 * @param {(ms: number, fn: () => Promise<any>) => Promise<any>} [config.withTimeout]
 */
export function createRateLimiters(config) {
  const redis = new Redis({
    url: config.url,
    token: config.token,
  })

  const withTimeout =
    config.withTimeout ??
    (async (ms, fn) => {
      let timer
      try {
        return await Promise.race([
          fn(),
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              const err = new Error("Redis timeout")
              err.code = "REDIS_TIMEOUT"
              reject(err)
            }, ms)
          }),
        ])
      } finally {
        clearTimeout(timer)
      }
    })

  const timeoutMs = config.limits.redisTimeoutMs

  // timeout: false disables Upstash's default fail-open on Redis lag.
  const attemptLimiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(config.limits.attemptsPerMinute, "1 m"),
    prefix: "contact:rl:attempt",
    analytics: false,
    timeout: false,
  })

  const successIpLimiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(config.limits.successPerHour, "1 h"),
    prefix: "contact:rl:okip",
    analytics: false,
    timeout: false,
  })

  const successEmailLimiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(config.limits.emailPerDay, "1 d"),
    prefix: "contact:rl:okmail",
    analytics: false,
    timeout: false,
  })

  async function runLimit(limiter, key) {
    try {
      const result = await withTimeout(timeoutMs, () => limiter.limit(key))
      return {
        ok: Boolean(result?.success),
        reset: result?.reset,
        remaining: result?.remaining,
        unavailable: false,
      }
    } catch {
      return { ok: false, unavailable: true, reset: null, remaining: 0 }
    }
  }

  return {
    redis,
    checkAttempt(ipHash) {
      return runLimit(attemptLimiter, ipHash)
    },
    checkSuccessIp(ipHash) {
      return runLimit(successIpLimiter, ipHash)
    },
    checkSuccessEmail(emailHash) {
      return runLimit(successEmailLimiter, emailHash)
    },
  }
}

/**
 * @param {number | null | undefined} resetMs
 * @returns {number}
 */
export function retryAfterSeconds(resetMs) {
  if (!resetMs) return 60
  const seconds = Math.ceil((resetMs - Date.now()) / 1000)
  return Math.max(1, seconds)
}
