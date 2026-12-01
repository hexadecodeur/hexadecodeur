import { Resend } from "resend"
import { CLIENT_ERRORS, REJECT } from "./constants.js"
import { readBodyWithLimit } from "./body.js"
import {
  confirmSubmission,
  releaseReservation,
  reserveSubmission,
} from "./dedup.js"
import { buildEmailSubject, buildEmailText, sanitizeHeaderValue } from "./email.js"
import { loadContactConfig } from "./env.js"
import { hmacId, newRequestId, newReservationId } from "./hash.js"
import { getTrustedClientIp } from "./ip.js"
import { logContactEvent } from "./log.js"
import { createRateLimiters, retryAfterSeconds } from "./rateLimit.js"
import { contactPayloadSchema } from "./schema.js"
import {
  buildSubmissionFingerprint,
  findBlockedDomain,
  hasObfuscationSignals,
  normalizeEmail,
} from "./spamFilter.js"
import { verifyTurnstile } from "./turnstile.js"

/**
 * @param {Request} request
 * @param {object} [deps]
 */
export async function handleContactPost(request, deps = {}) {
  const requestId = deps.requestId ?? newRequestId()
  const config = deps.config ?? loadContactConfig(deps.env ?? process.env)
  const nowIso = () => new Date().toISOString()

  const respond = (data, status = 200, headers = {}) => {
    return Response.json(data, { status, headers })
  }

  const reject = (status, clientError, reason, extra = {}) => {
    logContactEvent({
      ts: nowIso(),
      requestId,
      reason,
      turnstile: extra.turnstile ?? null,
      sourceId: extra.sourceId ?? null,
      outcome: "rejected",
    })
    const headers = {}
    if (extra.retryAfter != null) {
      headers["Retry-After"] = String(extra.retryAfter)
    }
    return respond({ error: clientError }, status, headers)
  }

  try {
    return await runContactPipeline({
      request,
      deps,
      requestId,
      config,
      nowIso,
      respond,
      reject,
    })
  } catch (error) {
    console.error("[contact] unhandled", {
      requestId,
      name: error?.name ?? null,
      code: error?.code ?? null,
    })
    return reject(500, CLIENT_ERRORS.generic, REJECT.CONFIG_ERROR)
  }
}

async function runContactPipeline({
  request,
  deps,
  requestId,
  config,
  nowIso,
  respond,
  reject,
}) {
  if (!config.ok) {
    return reject(500, CLIENT_ERRORS.unavailable, REJECT.CONFIG_ERROR)
  }

  const ip = Object.hasOwn(deps, "ip") ? deps.ip : getTrustedClientIp(request)
  if (!ip) {
    return reject(503, CLIENT_ERRORS.unavailable, REJECT.NO_TRUSTED_IP)
  }

  const sourceId = hmacId(config.hashSecret, `ip:${ip}`)

  let rateLimiters = deps.rateLimiters
  if (!rateLimiters) {
    try {
      rateLimiters = createRateLimiters({
        url: config.upstashUrl,
        token: config.upstashToken,
        limits: config.limits,
        withTimeout: deps.withTimeout,
      })
    } catch {
      return reject(503, CLIENT_ERRORS.unavailable, REJECT.REDIS_UNAVAILABLE, {
        sourceId,
      })
    }
  }

  // 1) Attempt rate limit BEFORE body parse / Zod / Turnstile
  const attempt = await rateLimiters.checkAttempt(sourceId)
  if (attempt.unavailable) {
    return reject(503, CLIENT_ERRORS.unavailable, REJECT.REDIS_UNAVAILABLE, {
      sourceId,
    })
  }
  if (!attempt.ok) {
    return reject(429, CLIENT_ERRORS.rateLimit, REJECT.RATE_LIMIT_EXCEEDED, {
      sourceId,
      retryAfter: retryAfterSeconds(attempt.reset),
    })
  }

  // 2) Read actual body bytes (ignore spoofed Content-Length)
  const bodyResult =
    deps.bodyResult ??
    (await readBodyWithLimit(request, config.limits.maxPayloadBytes))
  if (!bodyResult.ok) {
    const reason =
      bodyResult.reason === "too_large"
        ? REJECT.INVALID_PAYLOAD
        : REJECT.INVALID_PAYLOAD
    return reject(400, CLIENT_ERRORS.validation, reason, { sourceId })
  }

  let rawJson
  try {
    rawJson = JSON.parse(bodyResult.text)
  } catch {
    return reject(400, CLIENT_ERRORS.validation, REJECT.INVALID_PAYLOAD, {
      sourceId,
    })
  }

  if (!rawJson || typeof rawJson !== "object" || Array.isArray(rawJson)) {
    return reject(400, CLIENT_ERRORS.validation, REJECT.INVALID_PAYLOAD, {
      sourceId,
    })
  }

  // Ignore any client-supplied IP field
  if ("ip" in rawJson) delete rawJson.ip
  if ("clientIp" in rawJson) delete rawJson.clientIp

  // 3) Honeypot — silent success (still counted as attempt)
  if (rawJson.website) {
    logContactEvent({
      ts: nowIso(),
      requestId,
      reason: REJECT.HONEYPOT_TRIGGERED,
      turnstile: null,
      sourceId,
      outcome: "rejected",
    })
    return respond({ success: true })
  }

  // 4) Zod validation
  const parsed = contactPayloadSchema.safeParse(rawJson)
  if (!parsed.success) {
    const missingToken =
      !rawJson.turnstileToken ||
      (typeof rawJson.turnstileToken === "string" &&
        rawJson.turnstileToken.trim() === "")
    return reject(
      400,
      missingToken ? CLIENT_ERRORS.captcha : CLIENT_ERRORS.validation,
      missingToken ? REJECT.TURNSTILE_MISSING : REJECT.INVALID_PAYLOAD,
      { sourceId, turnstile: missingToken ? "missing" : null }
    )
  }

  const payload = parsed.data

  // 5) Turnstile
  const turnstile =
    deps.verifyTurnstile ??
    ((args) => verifyTurnstile(args))

  const turnstileResult = await turnstile({
    token: payload.turnstileToken,
    secret: config.turnstileSecret,
    remoteIp: ip,
    allowedHostnames: config.allowedHostnames,
    timeoutMs: config.limits.turnstileTimeoutMs,
    fetchImpl: deps.fetchImpl,
  })

  if (!turnstileResult.ok) {
    if (
      turnstileResult.reason === "timeout" ||
      turnstileResult.reason === "unavailable"
    ) {
      return reject(503, CLIENT_ERRORS.unavailable, REJECT.TURNSTILE_UNAVAILABLE, {
        sourceId,
        turnstile: "unavailable",
      })
    }
    if (turnstileResult.reason === "missing") {
      return reject(400, CLIENT_ERRORS.captcha, REJECT.TURNSTILE_MISSING, {
        sourceId,
        turnstile: "missing",
      })
    }
    return reject(403, CLIENT_ERRORS.captcha, REJECT.TURNSTILE_INVALID, {
      sourceId,
      turnstile: "invalid",
    })
  }

  // 6) Spam / domain / obfuscation
  if (hasObfuscationSignals(payload)) {
    return reject(403, CLIENT_ERRORS.generic, REJECT.BLOCKED_DOMAIN, {
      sourceId,
      turnstile: "ok",
    })
  }

  const blocked = findBlockedDomain(payload, config.blockedDomains)
  if (blocked.blocked) {
    return reject(403, CLIENT_ERRORS.generic, REJECT.BLOCKED_DOMAIN, {
      sourceId,
      turnstile: "ok",
    })
  }

  const emailNorm = normalizeEmail(payload.email)
  const emailId = hmacId(config.hashSecret, `email:${emailNorm}`)
  const fingerprint = buildSubmissionFingerprint(payload)
  const fingerprintId = hmacId(config.hashSecret, `fp:${fingerprint}`)
  const dedupKey = `contact:dedup:${fingerprintId}`
  const reservationId = deps.reservationId ?? newReservationId()
  const redis = deps.redis ?? rateLimiters.redis

  // 7) Atomic pending reservation BEFORE quotas / Resend
  const reserved = await reserveSubmission(redis, {
    key: dedupKey,
    reservationId,
    pendingTtlSeconds: config.limits.pendingTtlSeconds,
    withTimeout: deps.withTimeout,
    timeoutMs: config.limits.redisTimeoutMs,
  })

  if (reserved.unavailable) {
    return reject(503, CLIENT_ERRORS.unavailable, REJECT.REDIS_UNAVAILABLE, {
      sourceId,
      turnstile: "ok",
    })
  }

  if (!reserved.ok) {
    return reject(409, CLIENT_ERRORS.generic, REJECT.DUPLICATE_SUBMISSION, {
      sourceId,
      turnstile: "ok",
    })
  }

  // 8) Authorization quotas (send permissions — not SMTP delivery proof)
  const successIp = await rateLimiters.checkSuccessIp(sourceId)
  if (successIp.unavailable) {
    await releaseReservation(redis, {
      key: dedupKey,
      reservationId,
      withTimeout: deps.withTimeout,
      timeoutMs: config.limits.redisTimeoutMs,
    })
    return reject(503, CLIENT_ERRORS.unavailable, REJECT.REDIS_UNAVAILABLE, {
      sourceId,
      turnstile: "ok",
    })
  }
  if (!successIp.ok) {
    await releaseReservation(redis, {
      key: dedupKey,
      reservationId,
      withTimeout: deps.withTimeout,
      timeoutMs: config.limits.redisTimeoutMs,
    })
    return reject(429, CLIENT_ERRORS.rateLimit, REJECT.RATE_LIMIT_EXCEEDED, {
      sourceId,
      turnstile: "ok",
      retryAfter: retryAfterSeconds(successIp.reset),
    })
  }

  const successEmail = await rateLimiters.checkSuccessEmail(emailId)
  if (successEmail.unavailable) {
    await releaseReservation(redis, {
      key: dedupKey,
      reservationId,
      withTimeout: deps.withTimeout,
      timeoutMs: config.limits.redisTimeoutMs,
    })
    return reject(503, CLIENT_ERRORS.unavailable, REJECT.REDIS_UNAVAILABLE, {
      sourceId,
      turnstile: "ok",
    })
  }
  if (!successEmail.ok) {
    await releaseReservation(redis, {
      key: dedupKey,
      reservationId,
      withTimeout: deps.withTimeout,
      timeoutMs: config.limits.redisTimeoutMs,
    })
    return reject(429, CLIENT_ERRORS.rateLimit, REJECT.RATE_LIMIT_EXCEEDED, {
      sourceId,
      turnstile: "ok",
      retryAfter: retryAfterSeconds(successEmail.reset),
    })
  }

  // 9) Send via Resend with idempotency key
  const idempotencyKey = `contact/${fingerprintId}/${reservationId}`.slice(
    0,
    256
  )

  const sendEmail =
    deps.sendEmail ??
    (async () => {
      const resend = new Resend(config.resendApiKey)
      const controller = new AbortController()
      const timer = setTimeout(
        () => controller.abort(),
        config.limits.resendTimeoutMs
      )

      try {
        // Resend SDK doesn't take AbortSignal; wrap with race for uncertainty.
        const sendPromise = resend.emails.send(
          {
            from: config.contactFrom,
            to: [config.contactTo],
            replyTo: sanitizeHeaderValue(payload.email),
            subject: buildEmailSubject(payload.projectType),
            text: buildEmailText(payload),
          },
          { idempotencyKey }
        )

        const result = await Promise.race([
          sendPromise,
          new Promise((_, rejectTimeout) => {
            controller.signal.addEventListener("abort", () => {
              const err = new Error("Resend timeout")
              err.code = "RESEND_TIMEOUT"
              rejectTimeout(err)
            })
          }),
        ])

        return result
      } finally {
        clearTimeout(timer)
      }
    })

  let sendResult
  try {
    sendResult = await sendEmail({
      payload,
      idempotencyKey,
      reservationId,
    })
  } catch (error) {
    // Uncertain outcome (timeout / network) — keep pending reservation
    if (error?.code === "RESEND_TIMEOUT" || error?.name === "AbortError") {
      logContactEvent({
        ts: nowIso(),
        requestId,
        reason: REJECT.RESEND_UNCERTAIN,
        turnstile: "ok",
        sourceId,
        outcome: "rejected",
      })
      return respond({ error: CLIENT_ERRORS.unavailable }, 503)
    }

    await releaseReservation(redis, {
      key: dedupKey,
      reservationId,
      withTimeout: deps.withTimeout,
      timeoutMs: config.limits.redisTimeoutMs,
    })

    logContactEvent({
      ts: nowIso(),
      requestId,
      reason: REJECT.RESEND_FAILED,
      turnstile: "ok",
      sourceId,
      outcome: "rejected",
    })
    return respond({ error: CLIENT_ERRORS.generic }, 500)
  }

  if (sendResult?.error) {
    // Certain API failure — release owned pending reservation
    await releaseReservation(redis, {
      key: dedupKey,
      reservationId,
      withTimeout: deps.withTimeout,
      timeoutMs: config.limits.redisTimeoutMs,
    })

    logContactEvent({
      ts: nowIso(),
      requestId,
      reason: REJECT.RESEND_FAILED,
      turnstile: "ok",
      sourceId,
      outcome: "rejected",
    })
    return respond({ error: CLIENT_ERRORS.generic }, 500)
  }

  // 10) Confirm sent (owner-only)
  await confirmSubmission(redis, {
    key: dedupKey,
    reservationId,
    sentTtlSeconds: config.limits.sentTtlSeconds,
    withTimeout: deps.withTimeout,
    timeoutMs: config.limits.redisTimeoutMs,
  })

  logContactEvent({
    ts: nowIso(),
    requestId,
    reason: null,
    turnstile: "ok",
    sourceId,
    outcome: "accepted",
  })

  return respond({ success: true })
}
