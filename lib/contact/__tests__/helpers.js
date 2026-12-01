import { hmacId } from "../hash.js"

export function baseConfig(overrides = {}) {
  return {
    ok: true,
    missing: [],
    hashSecret: "test-hash-secret-32chars-minimum!",
    turnstileSecret: "test-turnstile-secret",
    resendApiKey: "re_test",
    upstashUrl: "https://example.upstash.io",
    upstashToken: "token",
    contactFrom: "Hexa Décodeur <onboarding@resend.dev>",
    contactTo: "hexadecodeur@gmail.com",
    allowedHostnames: [],
    blockedDomains: [
      "probox.my.id",
      "jepartage.online",
      "gopartage.online",
      "je-partage.online",
    ],
    limits: {
      attemptsPerMinute: 5,
      successPerHour: 3,
      emailPerDay: 5,
      maxPayloadBytes: 12 * 1024,
      pendingTtlSeconds: 120,
      sentTtlSeconds: 24 * 60 * 60,
      turnstileTimeoutMs: 5000,
      redisTimeoutMs: 3000,
      resendTimeoutMs: 10000,
    },
    ...overrides,
  }
}

export function validPayload(overrides = {}) {
  return {
    name: "Alice Martin",
    company: "Studio Nord",
    email: "alice@example.com",
    phone: "",
    projectType: "landing",
    otherProjectType: "",
    situation: "zero",
    need: "Je souhaite une landing page claire pour présenter mon offre.",
    budget: "1000-3000",
    timeline: "flexible",
    typeAnswers: {
      "landing-goal": "contact",
    },
    website: "",
    turnstileToken: "valid-token",
    ...overrides,
  }
}

export function createMemoryRedis() {
  const store = new Map()

  return {
    store,
    async set(key, value, opts = {}) {
      const existing = store.get(key)
      if (existing?.expiresAt && Date.now() > existing.expiresAt) {
        store.delete(key)
      }
      if (opts.nx && store.has(key)) {
        return null
      }
      store.set(key, {
        value,
        expiresAt: opts.ex ? Date.now() + opts.ex * 1000 : null,
      })
      return "OK"
    },
    async get(key) {
      const entry = store.get(key)
      if (!entry) return null
      if (entry.expiresAt && Date.now() > entry.expiresAt) {
        store.delete(key)
        return null
      }
      return entry.value
    },
    async del(key) {
      store.delete(key)
      return 1
    },
    expireNow(key) {
      const entry = store.get(key)
      if (entry) entry.expiresAt = Date.now() - 1
    },
  }
}

export function createRateLimitersMock(options = {}) {
  const state = {
    attempts: 0,
    successIp: 0,
    successEmail: 0,
    attemptLimit: options.attemptLimit ?? 100,
    successIpLimit: options.successIpLimit ?? 100,
    successEmailLimit: options.successEmailLimit ?? 100,
    unavailableOn: options.unavailableOn ?? null,
  }

  const redis = options.redis ?? createMemoryRedis()

  return {
    redis,
    state,
    async checkAttempt() {
      if (state.unavailableOn === "attempt") {
        return { ok: false, unavailable: true }
      }
      state.attempts += 1
      if (state.attempts > state.attemptLimit) {
        return { ok: false, unavailable: false, reset: Date.now() + 60000 }
      }
      return { ok: true, unavailable: false, remaining: state.attemptLimit - state.attempts }
    },
    async checkSuccessIp() {
      if (state.unavailableOn === "successIp") {
        return { ok: false, unavailable: true }
      }
      state.successIp += 1
      if (state.successIp > state.successIpLimit) {
        return { ok: false, unavailable: false, reset: Date.now() + 3600000 }
      }
      return { ok: true, unavailable: false }
    },
    async checkSuccessEmail() {
      if (state.unavailableOn === "successEmail") {
        return { ok: false, unavailable: true }
      }
      state.successEmail += 1
      if (state.successEmail > state.successEmailLimit) {
        return { ok: false, unavailable: false, reset: Date.now() + 86400000 }
      }
      return { ok: true, unavailable: false }
    },
  }
}

export function makeRequest(body, { ip = "203.0.113.10", headers = {} } = {}) {
  const payload = typeof body === "string" ? body : JSON.stringify(body)
  const h = new Headers({
    "content-type": "application/json",
    "x-real-ip": ip,
    ...headers,
  })
  return new Request("https://hexadecodeur.fr/api/contact", {
    method: "POST",
    headers: h,
    body: payload,
  })
}

export function sourceIdFor(ip, secret = "test-hash-secret-32chars-minimum!") {
  return hmacId(secret, `ip:${ip}`)
}
