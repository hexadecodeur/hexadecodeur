import { TURNSTILE_ACTION } from "./constants.js"

/**
 * @param {object} options
 * @param {string} options.token
 * @param {string} options.secret
 * @param {string | null} [options.remoteIp]
 * @param {string[]} [options.allowedHostnames]
 * @param {number} [options.timeoutMs]
 * @param {typeof fetch} [options.fetchImpl]
 */
export async function verifyTurnstile({
  token,
  secret,
  remoteIp = null,
  allowedHostnames = [],
  timeoutMs = 5000,
  fetchImpl = fetch,
}) {
  if (!token || typeof token !== "string") {
    return { ok: false, reason: "missing" }
  }
  if (!secret) {
    return { ok: false, reason: "config" }
  }

  const body = new URLSearchParams()
  body.set("secret", secret)
  body.set("response", token)
  if (remoteIp) body.set("remoteip", remoteIp)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetchImpl(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
        signal: controller.signal,
      }
    )

    if (!response.ok) {
      return { ok: false, reason: "unavailable" }
    }

    const data = await response.json()
    if (!data?.success) {
      return { ok: false, reason: "invalid", errorCodes: data?.["error-codes"] }
    }

    if (data.action && data.action !== TURNSTILE_ACTION) {
      return { ok: false, reason: "invalid_action" }
    }

    if (allowedHostnames.length > 0) {
      const hostname = String(data.hostname || "").toLowerCase()
      if (!allowedHostnames.includes(hostname)) {
        return { ok: false, reason: "invalid_hostname" }
      }
    }

    return { ok: true, hostname: data.hostname ?? null, action: data.action ?? null }
  } catch (error) {
    if (error?.name === "AbortError") {
      return { ok: false, reason: "timeout" }
    }
    return { ok: false, reason: "unavailable" }
  } finally {
    clearTimeout(timer)
  }
}
