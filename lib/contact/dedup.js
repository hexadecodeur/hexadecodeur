/**
 * Atomic pending/sent reservation helpers for Redis.
 *
 * Value shape: JSON { status: "pending"|"sent", reservationId: string, ts: string }
 */

/**
 * @param {import("@upstash/redis").Redis} redis
 * @param {object} options
 * @param {string} options.key
 * @param {string} options.reservationId
 * @param {number} options.pendingTtlSeconds
 * @param {(ms: number, fn: () => Promise<any>) => Promise<any>} [options.withTimeout]
 * @param {number} [options.timeoutMs]
 */
export async function reserveSubmission(redis, options) {
  const {
    key,
    reservationId,
    pendingTtlSeconds,
    withTimeout = defaultTimeout,
    timeoutMs = 3000,
  } = options

  const value = JSON.stringify({
    status: "pending",
    reservationId,
    ts: new Date().toISOString(),
  })

  try {
    const stored = await withTimeout(timeoutMs, () =>
      redis.set(key, value, { nx: true, ex: pendingTtlSeconds })
    )

    if (stored === "OK" || stored === true) {
      return { ok: true, reserved: true }
    }

    // Conflict — inspect existing value
    const existingRaw = await withTimeout(timeoutMs, () => redis.get(key))
    const existing = parseReservation(existingRaw)
    return {
      ok: false,
      reserved: false,
      conflict: true,
      existing,
    }
  } catch (error) {
    return {
      ok: false,
      unavailable: true,
      error,
    }
  }
}

/**
 * Confirm pending → sent for the owning reservation only.
 */
export async function confirmSubmission(redis, options) {
  const {
    key,
    reservationId,
    sentTtlSeconds,
    withTimeout = defaultTimeout,
    timeoutMs = 3000,
  } = options

  try {
    const existingRaw = await withTimeout(timeoutMs, () => redis.get(key))
    const existing = parseReservation(existingRaw)
    if (!existing || existing.reservationId !== reservationId) {
      return { ok: false, owned: false }
    }

    const value = JSON.stringify({
      status: "sent",
      reservationId,
      ts: new Date().toISOString(),
    })

    await withTimeout(timeoutMs, () =>
      redis.set(key, value, { ex: sentTtlSeconds })
    )
    return { ok: true, owned: true }
  } catch (error) {
    return { ok: false, unavailable: true, error }
  }
}

/**
 * Release only if still pending and owned by reservationId.
 * Used on certain Resend failures — never on uncertain timeouts.
 */
export async function releaseReservation(redis, options) {
  const {
    key,
    reservationId,
    withTimeout = defaultTimeout,
    timeoutMs = 3000,
  } = options

  try {
    const existingRaw = await withTimeout(timeoutMs, () => redis.get(key))
    const existing = parseReservation(existingRaw)
    if (!existing) return { ok: true, released: false, reason: "missing" }
    if (existing.reservationId !== reservationId) {
      return { ok: true, released: false, reason: "not_owner" }
    }
    if (existing.status === "sent") {
      return { ok: true, released: false, reason: "already_sent" }
    }

    await withTimeout(timeoutMs, () => redis.del(key))
    return { ok: true, released: true }
  } catch (error) {
    return { ok: false, unavailable: true, error }
  }
}

export function parseReservation(raw) {
  if (!raw) return null
  try {
    const value = typeof raw === "string" ? JSON.parse(raw) : raw
    if (!value || typeof value !== "object") return null
    if (value.status !== "pending" && value.status !== "sent") return null
    if (typeof value.reservationId !== "string") return null
    return value
  } catch {
    return null
  }
}

async function defaultTimeout(ms, fn) {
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
}
