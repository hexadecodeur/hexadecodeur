import { describe, expect, it } from "vitest"
import { loadContactConfig, stripEnvQuotes } from "../env.js"

describe("env helpers", () => {
  it("strips surrounding quotes from values", () => {
    expect(stripEnvQuotes('"https://example.upstash.io"')).toBe(
      "https://example.upstash.io"
    )
    expect(stripEnvQuotes("'token'")).toBe("token")
    expect(stripEnvQuotes("plain")).toBe("plain")
  })

  it("accepts quoted Upstash URL from Vercel-style env", () => {
    const config = loadContactConfig({
      CONTACT_HASH_SECRET: "test-hash-secret-32chars-minimum!",
      TURNSTILE_SECRET_KEY: "secret",
      RESEND_API_KEY: "re_test",
      UPSTASH_REDIS_REST_URL: '"https://useful-toucan-91967.upstash.io"',
      UPSTASH_REDIS_REST_TOKEN: '"token-value"',
    })
    expect(config.ok).toBe(true)
    expect(config.upstashUrl).toBe("https://useful-toucan-91967.upstash.io")
    expect(config.upstashToken).toBe("token-value")
  })

  it("rejects non-https Upstash URL", () => {
    const config = loadContactConfig({
      CONTACT_HASH_SECRET: "test-hash-secret-32chars-minimum!",
      TURNSTILE_SECRET_KEY: "secret",
      RESEND_API_KEY: "re_test",
      UPSTASH_REDIS_REST_URL: "not-a-url",
      UPSTASH_REDIS_REST_TOKEN: "token",
    })
    expect(config.ok).toBe(false)
    expect(config.missing).toContain("UPSTASH_REDIS_REST_URL")
  })
})
