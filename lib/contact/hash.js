import { createHmac, randomUUID } from "node:crypto"

/**
 * Pseudonymize a value for Redis keys / logs (HMAC-SHA-256 hex, truncated).
 * @param {string} secret
 * @param {string} value
 * @param {number} [length=32]
 */
export function hmacId(secret, value, length = 32) {
  if (!secret || typeof secret !== "string") {
    throw new Error("CONTACT_HASH_SECRET is required")
  }
  return createHmac("sha256", secret)
    .update(String(value), "utf8")
    .digest("hex")
    .slice(0, length)
}

export function newRequestId() {
  return randomUUID()
}

export function newReservationId() {
  return randomUUID()
}
