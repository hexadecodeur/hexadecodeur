import { ipAddress } from "@vercel/functions"

const IPV4_RE =
  /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/
const IPV6_RE = /^[0-9a-fA-F:]+$/

/**
 * Validate that a string looks like a single IP address (no commas/spaces).
 * @param {string | null | undefined} value
 * @returns {string | null}
 */
export function sanitizeIp(value) {
  if (!value || typeof value !== "string") return null
  const ip = value.trim()
  if (!ip || ip.includes(",") || /\s/.test(ip)) return null
  if (IPV4_RE.test(ip)) return ip
  if (ip.includes(":") && IPV6_RE.test(ip) && ip.length <= 45) return ip
  return null
}

/**
 * Extract a platform-trusted client IP on Vercel.
 * Prefer @vercel/functions ipAddress (x-real-ip). Fall back to other
 * Vercel-controlled headers. Never trust payload-supplied IPs.
 *
 * @param {Request} request
 * @returns {string | null}
 */
export function getTrustedClientIp(request) {
  const fromHelper = sanitizeIp(ipAddress(request))
  if (fromHelper) return fromHelper

  const headers = request.headers
  const realIp = sanitizeIp(headers.get("x-real-ip"))
  if (realIp) return realIp

  for (const name of ["x-vercel-forwarded-for", "x-forwarded-for"]) {
    const raw = headers.get(name)
    if (!raw) continue
    // Vercel documents x-forwarded-for as the public client IP (platform-set).
    // Take the first syntactically valid token only.
    const first = raw.split(",")[0]?.trim()
    const ip = sanitizeIp(first)
    if (ip) return ip
  }

  return null
}
