/* eslint-disable no-control-regex -- intentional invisible-char detection */
const INVISIBLE_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g
/* eslint-enable no-control-regex */

const URL_RE =
  /(?:https?:\/\/|www\.)[^\s<>"']+|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+(?:\/[^\s<>"']*)?/gi

/**
 * @param {string} value
 */
export function stripInvisible(value) {
  return String(value ?? "").replace(INVISIBLE_RE, "")
}

/**
 * @param {string} email
 */
export function normalizeEmail(email) {
  const cleaned = stripInvisible(email).trim().toLowerCase()
  const at = cleaned.lastIndexOf("@")
  if (at <= 0) return cleaned
  const local = cleaned.slice(0, at)
  const domain = cleaned.slice(at + 1).replace(/\.+$/, "")
  return `${local}@${domain}`
}

/**
 * @param {string} hostname
 */
export function normalizeHostname(hostname) {
  return stripInvisible(hostname)
    .trim()
    .toLowerCase()
    .replace(/\.+$/, "")
    .replace(/^\[|\]$/g, "")
}

/**
 * Exact domain or subdomain match — never naive substring.
 * @param {string} hostname
 * @param {string} blocked
 */
export function hostnameMatchesBlocked(hostname, blocked) {
  const host = normalizeHostname(hostname)
  const block = normalizeHostname(blocked)
  if (!host || !block) return false
  return host === block || host.endsWith(`.${block}`)
}

/**
 * Extract hostnames from free text without fetching URLs.
 * @param {string} text
 * @returns {string[]}
 */
export function extractHostnames(text) {
  const source = stripInvisible(text)
  const hosts = new Set()

  for (const match of source.matchAll(URL_RE)) {
    let candidate = match[0]
    if (candidate.toLowerCase().startsWith("www.")) {
      candidate = `https://${candidate}`
    }
    try {
      const url = new URL(candidate.includes("://") ? candidate : `https://${candidate}`)
      let host = normalizeHostname(url.hostname)
      if (host.startsWith("www.")) host = host.slice(4)
      if (host && host.includes(".")) hosts.add(host)
    } catch {
      // ignore malformed fragments
    }
  }

  // Also catch bare emails' domains
  const emailMatches = source.matchAll(
    /[a-z0-9._%+-]+@([a-z0-9.-]+\.[a-z]{2,})/gi
  )
  for (const match of emailMatches) {
    hosts.add(normalizeHostname(match[1]))
  }

  return [...hosts]
}

/**
 * @param {object} payload
 * @param {string[]} blockedDomains
 */
export function findBlockedDomain(payload, blockedDomains) {
  const email = normalizeEmail(payload.email || "")
  const emailDomain = email.includes("@") ? email.split("@")[1] : ""

  const textBlobs = [
    payload.name,
    payload.company,
    payload.email,
    payload.phone,
    payload.otherProjectType,
    payload.need,
    JSON.stringify(payload.typeAnswers ?? {}),
  ]
    .map((v) => stripInvisible(String(v ?? "")))
    .join("\n")

  const hosts = new Set(extractHostnames(textBlobs))
  if (emailDomain) hosts.add(normalizeHostname(emailDomain))

  for (const host of hosts) {
    for (const blocked of blockedDomains) {
      if (hostnameMatchesBlocked(host, blocked)) {
        return { blocked: true, domain: blocked, host }
      }
    }
  }

  return { blocked: false }
}

/**
 * Detect obvious obfuscation / invisible-char stuffing.
 * @param {object} payload
 */
export function hasObfuscationSignals(payload) {
  const fields = [
    payload.name,
    payload.company,
    payload.email,
    payload.phone,
    payload.need,
    payload.otherProjectType,
  ]

  for (const field of fields) {
    const raw = String(field ?? "")
    if (INVISIBLE_RE.test(raw)) return true
    INVISIBLE_RE.lastIndex = 0
    // spaced-out domains like p r o b o x . m y . i d
    if (/(?:[a-z0-9]\s+){4,}[a-z0-9]/i.test(raw)) return true
  }
  return false
}

/**
 * Stable content fingerprint for dedup (normalized).
 * @param {object} payload
 */
export function buildSubmissionFingerprint(payload) {
  const normalized = {
    email: normalizeEmail(payload.email),
    name: stripInvisible(payload.name).trim().toLowerCase().replace(/\s+/g, " "),
    company: stripInvisible(payload.company || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " "),
    need: stripInvisible(payload.need).trim().toLowerCase().replace(/\s+/g, " "),
    projectType: payload.projectType || "",
    situation: payload.situation || "",
    budget: payload.budget || "",
    timeline: payload.timeline || "",
    typeAnswers: payload.typeAnswers || {},
  }
  return JSON.stringify(normalized)
}
