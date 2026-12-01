/**
 * Structured contact security log — no secrets, tokens, raw IPs, or full messages.
 * @param {object} event
 */
export function logContactEvent(event) {
  const entry = {
    ts: event.ts ?? new Date().toISOString(),
    requestId: event.requestId,
    reason: event.reason ?? null,
    turnstile: event.turnstile ?? null,
    sourceId: event.sourceId ?? null,
    outcome: event.outcome ?? null,
  }

  if (event.outcome === "accepted" || event.reason === null) {
    console.info("[contact]", JSON.stringify(entry))
  } else {
    console.warn("[contact]", JSON.stringify(entry))
  }
}
