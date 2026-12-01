/** Rejection codes for structured logs only — never expose details to clients. */
export const REJECT = {
  HONEYPOT_TRIGGERED: "HONEYPOT_TRIGGERED",
  RATE_LIMIT_EXCEEDED: "RATE_LIMIT_EXCEEDED",
  TURNSTILE_MISSING: "TURNSTILE_MISSING",
  TURNSTILE_INVALID: "TURNSTILE_INVALID",
  BLOCKED_DOMAIN: "BLOCKED_DOMAIN",
  DUPLICATE_SUBMISSION: "DUPLICATE_SUBMISSION",
  INVALID_PAYLOAD: "INVALID_PAYLOAD",
  NO_TRUSTED_IP: "NO_TRUSTED_IP",
  REDIS_UNAVAILABLE: "REDIS_UNAVAILABLE",
  TURNSTILE_UNAVAILABLE: "TURNSTILE_UNAVAILABLE",
  RESEND_FAILED: "RESEND_FAILED",
  RESEND_UNCERTAIN: "RESEND_UNCERTAIN",
  CONFIG_ERROR: "CONFIG_ERROR",
}

export const DEFAULT_BLOCKED_DOMAINS = [
  "probox.my.id",
  "jepartage.online",
  "gopartage.online",
  "je-partage.online",
]

export const TURNSTILE_ACTION = "contact"

export const CLIENT_ERRORS = {
  generic: "Impossible d’envoyer le message. Réessaie dans un instant.",
  validation: "Les informations envoyées sont invalides.",
  rateLimit: "Trop de tentatives. Réessaie un peu plus tard.",
  unavailable: "Service temporairement indisponible. Réessaie dans un instant.",
  captcha: "La vérification anti-robot a échoué. Réessaie.",
}
