import { describe, expect, it, vi } from "vitest"
import { REJECT } from "../constants.js"
import { handleContactPost } from "../handler.js"
import {
  baseConfig,
  createMemoryRedis,
  createRateLimitersMock,
  makeRequest,
  validPayload,
} from "./helpers.js"

function setup(overrides = {}) {
  const redis = overrides.redis ?? createMemoryRedis()
  const rateLimiters =
    overrides.rateLimiters ?? createRateLimitersMock({ redis })
  const sendEmail =
    overrides.sendEmail ??
    vi.fn(async () => ({ data: { id: "email_1" }, error: null }))
  const verifyTurnstile =
    overrides.verifyTurnstile ??
    vi.fn(async () => ({ ok: true, hostname: "localhost", action: "contact" }))

  const deps = {
    config: overrides.config ?? baseConfig(),
    ip: overrides.ip === undefined ? "203.0.113.10" : overrides.ip,
    rateLimiters,
    redis,
    sendEmail,
    verifyTurnstile,
    reservationId: overrides.reservationId,
    bodyResult: overrides.bodyResult,
    withTimeout: overrides.withTimeout,
    requestId: overrides.requestId ?? "req-test",
  }

  return { deps, redis, rateLimiters, sendEmail, verifyTurnstile }
}

async function post(body, setupOverrides = {}, requestOpts = {}) {
  const ctx = setup(setupOverrides)
  const request =
    setupOverrides.request ??
    makeRequest(body, { ip: setupOverrides.ip ?? "203.0.113.10", ...requestOpts })
  const response = await handleContactPost(request, ctx.deps)
  const data = await response.json()
  return { response, data, ...ctx }
}

describe("handleContactPost", () => {
  it("accepts a legitimate submission", async () => {
    const { response, data, sendEmail } = await post(validPayload())
    expect(response.status).toBe(200)
    expect(data.success).toBe(true)
    expect(sendEmail).toHaveBeenCalledOnce()
  })

  it("silently accepts honeypot fills without sending", async () => {
    const { response, data, sendEmail } = await post(
      validPayload({ website: "https://bot.example" })
    )
    expect(response.status).toBe(200)
    expect(data.success).toBe(true)
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it("rejects missing turnstile token", async () => {
    const { response, data, sendEmail } = await post(
      validPayload({ turnstileToken: "" })
    )
    expect(response.status).toBe(400)
    expect(data.error).toBeTruthy()
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it("rejects invalid turnstile", async () => {
    const { response, sendEmail } = await post(validPayload(), {
      verifyTurnstile: async () => ({ ok: false, reason: "invalid" }),
    })
    expect(response.status).toBe(403)
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it("returns 503 when Cloudflare is unavailable", async () => {
    const { response, sendEmail } = await post(validPayload(), {
      verifyTurnstile: async () => ({ ok: false, reason: "timeout" }),
    })
    expect(response.status).toBe(503)
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it("rate-limits attempts and returns Retry-After", async () => {
    const rateLimiters = createRateLimitersMock({ attemptLimit: 1 })
    await post(validPayload(), { rateLimiters })
    const second = await post(validPayload({ email: "other@example.com" }), {
      rateLimiters,
    })
    expect(second.response.status).toBe(429)
    expect(second.response.headers.get("Retry-After")).toBeTruthy()
    expect(second.sendEmail).not.toHaveBeenCalled()
  })

  it("counts invalid payloads against attempt quota", async () => {
    const rateLimiters = createRateLimitersMock({ attemptLimit: 1 })
    await post("{not-json", { rateLimiters })
    const second = await post(validPayload(), { rateLimiters })
    expect(second.response.status).toBe(429)
  })

  it("blocks blocked domains and subdomains", async () => {
    const blockedEmail = await post(
      validPayload({ email: "agent@probox.my.id" })
    )
    expect(blockedEmail.response.status).toBe(403)
    expect(blockedEmail.sendEmail).not.toHaveBeenCalled()

    const blockedSub = await post(
      validPayload({
        email: "ok@gmail.com",
        need: "Docs on https://cdn.jepartage.online/x",
      })
    )
    expect(blockedSub.response.status).toBe(403)
  })

  it("allows lookalike domains", async () => {
    const { response, sendEmail } = await post(
      validPayload({
        email: "user@proboxmyid.com",
        need: "Landing page for my shop, no shady links.",
      })
    )
    expect(response.status).toBe(200)
    expect(sendEmail).toHaveBeenCalledOnce()
  })

  it("rejects duplicate submissions", async () => {
    const redis = createMemoryRedis()
    const rateLimiters = createRateLimitersMock({ redis })
    const first = await post(validPayload(), { redis, rateLimiters })
    expect(first.response.status).toBe(200)

    const second = await post(validPayload(), { redis, rateLimiters })
    expect(second.response.status).toBe(409)
    expect(second.sendEmail).not.toHaveBeenCalled()
  })

  it("only one of two concurrent identical submissions sends email", async () => {
    const redis = createMemoryRedis()
    const rateLimiters = createRateLimitersMock({ redis })
    const sendEmail = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 30))
      return { data: { id: "email_1" }, error: null }
    })

    const payload = validPayload()
    const results = await Promise.all([
      post(payload, {
        redis,
        rateLimiters,
        sendEmail,
        reservationId: "r-a",
      }),
      post(payload, {
        redis,
        rateLimiters,
        sendEmail,
        reservationId: "r-b",
      }),
    ])

    const statuses = results.map((r) => r.response.status).sort()
    expect(statuses).toEqual([200, 409])
    expect(sendEmail).toHaveBeenCalledOnce()
  })

  it("rejects oversized payloads even without Content-Length", async () => {
    const oversized = `{"name":"A","email":"a@b.co","need":"ok","turnstileToken":"t","pad":"${"y".repeat(20 * 1024)}"}`
    const request = new Request("https://hexadecodeur.fr/api/contact", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-real-ip": "203.0.113.10",
        // Lie about size — handler must measure real bytes
        "content-length": "10",
      },
      body: oversized,
    })

    const { deps, sendEmail } = setup()
    const response = await handleContactPost(request, deps)
    expect(response.status).toBe(400)
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it("rejects when bodyResult reports too_large", async () => {
    const { response, sendEmail } = await post(validPayload(), {
      bodyResult: { ok: false, reason: "too_large" },
    })
    expect(response.status).toBe(400)
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it("rejects invalid JSON", async () => {
    const { response } = await post("{", {})
    expect(response.status).toBe(400)
  })

  it("rejects unauthorized enum values", async () => {
    const { response } = await post(validPayload({ budget: "million" }))
    expect(response.status).toBe(400)
  })

  it("rejects invalid conditional typeAnswers", async () => {
    const { response } = await post(
      validPayload({
        projectType: "landing",
        typeAnswers: { "landing-goal": "not-a-real-option" },
      })
    )
    expect(response.status).toBe(400)
  })

  it("fails closed when Redis is unavailable", async () => {
    const rateLimiters = createRateLimitersMock({ unavailableOn: "attempt" })
    const { response, sendEmail } = await post(validPayload(), { rateLimiters })
    expect(response.status).toBe(503)
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it("fails closed on Redis timeout during dedup reserve", async () => {
    const redis = createMemoryRedis()
    const rateLimiters = createRateLimitersMock({ redis })
    const { response, sendEmail } = await post(validPayload(), {
      redis,
      rateLimiters,
      withTimeout: async () => {
        const err = new Error("Redis timeout")
        err.code = "REDIS_TIMEOUT"
        throw err
      },
    })
    expect(response.status).toBe(503)
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it("keeps pending reservation on uncertain Resend timeout", async () => {
    const redis = createMemoryRedis()
    const rateLimiters = createRateLimitersMock({ redis })
    const err = new Error("Resend timeout")
    err.code = "RESEND_TIMEOUT"

    const { response } = await post(validPayload(), {
      redis,
      rateLimiters,
      sendEmail: async () => {
        throw err
      },
      reservationId: "res-timeout",
    })

    expect(response.status).toBe(503)
    // Pending key still present — prevents immediate double send
    expect([...redis.store.keys()].some((k) => k.startsWith("contact:dedup:"))).toBe(
      true
    )
  })

  it("releases reservation on certain Resend failure then allows retry", async () => {
    const redis = createMemoryRedis()
    const rateLimiters = createRateLimitersMock({ redis })

    const first = await post(validPayload(), {
      redis,
      rateLimiters,
      sendEmail: async () => ({ data: null, error: { message: "boom" } }),
      reservationId: "res-fail",
    })
    expect(first.response.status).toBe(500)

    const retry = await post(validPayload(), {
      redis,
      rateLimiters,
      sendEmail: async () => ({ data: { id: "ok" }, error: null }),
      reservationId: "res-retry",
    })
    expect(retry.response.status).toBe(200)
  })

  it("rejects when no trusted IP is available", async () => {
    const { response, sendEmail } = await post(validPayload(), { ip: null })
    expect(response.status).toBe(503)
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it("ignores forged IP fields in the payload", async () => {
    const { response, sendEmail, deps } = await post(
      {
        ...validPayload(),
        ip: "1.2.3.4",
        clientIp: "8.8.8.8",
      },
      { ip: "203.0.113.55" }
    )
    expect(response.status).toBe(200)
    expect(sendEmail).toHaveBeenCalledOnce()
    // Handler used injected trusted IP, not payload
    expect(deps.ip).toBe("203.0.113.55")
  })

  it("does not send email when Turnstile fails even if payload looks legit", async () => {
    const { sendEmail } = await post(validPayload(), {
      verifyTurnstile: async () => ({ ok: false, reason: "invalid" }),
    })
    expect(sendEmail).not.toHaveBeenCalled()
  })
})

describe("reject codes stay server-side", () => {
  it("does not leak internal reject codes to the client", async () => {
    const { data } = await post(validPayload({ turnstileToken: "" }))
    expect(JSON.stringify(data)).not.toContain(REJECT.TURNSTILE_MISSING)
  })
})
