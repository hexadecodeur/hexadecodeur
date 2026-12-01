import { DEFAULT_BLOCKED_DOMAINS } from "./constants.js"

/**
 * Strip accidental surrounding quotes from Vercel / dotenv values.
 * Dashboard values like `"https://…"` otherwise break Upstash URL validation.
 * @param {string | undefined | null} raw
 */
export function stripEnvQuotes(raw) {
  if (raw == null) return ""
  let value = String(raw).trim()
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim()
  }
  return value
}

/**
 * @param {string | undefined} raw
 * @param {number} fallback
 * @param {{ min?: number, max?: number }} [bounds]
 */
export function parsePositiveInt(raw, fallback, bounds = {}) {
  const min = bounds.min ?? 1
  const max = bounds.max ?? Number.MAX_SAFE_INTEGER
  if (raw == null || raw === "") return fallback
  const n = Number.parseInt(String(raw), 10)
  if (!Number.isFinite(n) || n < min || n > max) return fallback
  return n
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 */
export function loadContactConfig(env = process.env) {
  const hashSecret = stripEnvQuotes(env.CONTACT_HASH_SECRET)
  const turnstileSecret = stripEnvQuotes(env.TURNSTILE_SECRET_KEY)
  const resendApiKey = stripEnvQuotes(env.RESEND_API_KEY)
  const upstashUrl = stripEnvQuotes(env.UPSTASH_REDIS_REST_URL)
  const upstashToken = stripEnvQuotes(env.UPSTASH_REDIS_REST_TOKEN)

  const missing = []
  if (!hashSecret || hashSecret.length < 16) missing.push("CONTACT_HASH_SECRET")
  if (!turnstileSecret) missing.push("TURNSTILE_SECRET_KEY")
  if (!resendApiKey) missing.push("RESEND_API_KEY")
  if (!upstashUrl || !/^https:\/\//i.test(upstashUrl)) {
    missing.push("UPSTASH_REDIS_REST_URL")
  }
  if (!upstashToken) missing.push("UPSTASH_REDIS_REST_TOKEN")

  const allowedHostnames = stripEnvQuotes(env.CONTACT_ALLOWED_HOSTNAMES)
    .split(",")
    .map((h) => stripEnvQuotes(h).toLowerCase())
    .filter(Boolean)

  const blockedExtra = stripEnvQuotes(env.CONTACT_BLOCKED_DOMAINS)
    .split(",")
    .map((h) => stripEnvQuotes(h).toLowerCase())
    .filter(Boolean)

  const blockedDomains = [
    ...new Set([...DEFAULT_BLOCKED_DOMAINS, ...blockedExtra]),
  ]

  return {
    ok: missing.length === 0,
    missing,
    hashSecret,
    turnstileSecret,
    resendApiKey,
    upstashUrl,
    upstashToken,
    contactFrom:
      stripEnvQuotes(env.CONTACT_FROM) ||
      "Hexa Décodeur <contact@hexadecodeur.fr>",
    contactTo: stripEnvQuotes(env.CONTACT_TO) || "hexadecodeur@gmail.com",
    allowedHostnames,
    blockedDomains,
    limits: {
      attemptsPerMinute: parsePositiveInt(
        env.CONTACT_RL_ATTEMPTS_PER_MIN,
        5,
        { min: 1, max: 60 }
      ),
      successPerHour: parsePositiveInt(env.CONTACT_RL_SUCCESS_PER_HOUR, 3, {
        min: 1,
        max: 100,
      }),
      emailPerDay: parsePositiveInt(env.CONTACT_RL_EMAIL_PER_DAY, 5, {
        min: 1,
        max: 100,
      }),
      maxPayloadBytes: parsePositiveInt(
        env.CONTACT_MAX_PAYLOAD_BYTES,
        12 * 1024,
        { min: 1024, max: 64 * 1024 }
      ),
      pendingTtlSeconds: parsePositiveInt(
        env.CONTACT_DEDUP_PENDING_TTL_SECONDS,
        120,
        { min: 30, max: 600 }
      ),
      sentTtlSeconds: parsePositiveInt(
        env.CONTACT_DEDUP_SENT_TTL_SECONDS,
        24 * 60 * 60,
        { min: 60, max: 7 * 24 * 60 * 60 }
      ),
      turnstileTimeoutMs: parsePositiveInt(
        env.CONTACT_TURNSTILE_TIMEOUT_MS,
        5000,
        { min: 1000, max: 15000 }
      ),
      redisTimeoutMs: parsePositiveInt(env.CONTACT_REDIS_TIMEOUT_MS, 3000, {
        min: 500,
        max: 10000,
      }),
      resendTimeoutMs: parsePositiveInt(env.CONTACT_RESEND_TIMEOUT_MS, 10000, {
        min: 2000,
        max: 30000,
      }),
    },
  }
}
