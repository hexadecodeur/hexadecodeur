import { describe, expect, it } from "vitest"
import { getTrustedClientIp, sanitizeIp } from "../ip.js"

describe("ip helpers", () => {
  it("sanitizes ipv4 and rejects lists", () => {
    expect(sanitizeIp("203.0.113.10")).toBe("203.0.113.10")
    expect(sanitizeIp("203.0.113.10, 10.0.0.1")).toBeNull()
    expect(sanitizeIp("not-an-ip")).toBeNull()
  })

  it("reads x-real-ip from a request-like object", () => {
    const request = new Request("https://example.com", {
      headers: { "x-real-ip": "198.51.100.9" },
    })
    expect(getTrustedClientIp(request)).toBe("198.51.100.9")
  })

  it("falls back to x-forwarded-for first valid token", () => {
    const request = new Request("https://example.com", {
      headers: { "x-forwarded-for": "203.0.113.50, 10.0.0.1" },
    })
    expect(getTrustedClientIp(request)).toBe("203.0.113.50")
  })

  it("returns null when no trusted IP header exists", () => {
    const request = new Request("https://example.com")
    expect(getTrustedClientIp(request)).toBeNull()
  })
})
