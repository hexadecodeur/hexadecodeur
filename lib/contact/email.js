import {
  BUDGETS,
  PROJECT_TYPES,
  PROJECT_TYPE_QUESTIONS,
  SITUATIONS,
  TIMELINES,
} from "../../src/data/contactForm.js"

/* eslint-disable no-control-regex -- intentional control-char stripping */
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g
const HEADER_CONTROL_RE = /[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F]/g
/* eslint-enable no-control-regex */
const URL_IN_TEXT_RE =
  /(?:https?:\/\/|www\.)[^\s<>"']+/gi

/**
 * Strip control characters from values used in email headers.
 * @param {string} value
 */
export function sanitizeHeaderValue(value) {
  return String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(HEADER_CONTROL_RE, "")
    .trim()
}

/**
 * Defang URLs so they remain readable but are not auto-linked / tempting to visit.
 * Example: https://evil.example → hxxps://evil[.]example
 * @param {string} text
 */
export function neutralizeUrls(text) {
  return String(text ?? "").replace(URL_IN_TEXT_RE, (match) => {
    const value = match
      .replace(/^https:/i, "hxxps:")
      .replace(/^http:/i, "hxxp:")

    // Locate host after optional scheme:// (avoid matching slashes in hxxps://)
    const schemeIdx = value.indexOf("://")
    const hostStart = schemeIdx === -1 ? 0 : schemeIdx + 3
    const afterScheme = value.slice(hostStart)
    const pathRel = afterScheme.search(/[/?#]/)
    const host =
      pathRel === -1 ? afterScheme : afterScheme.slice(0, pathRel)
    const rest = pathRel === -1 ? "" : afterScheme.slice(pathRel)
    return `${value.slice(0, hostStart)}${host.replace(/\./g, "[.]")}${rest}`
  })
}

/**
 * Neutralize user-controlled string fields for notification bodies.
 * @param {string} value
 */
export function sanitizeUserText(value) {
  return neutralizeUrls(String(value ?? "").replace(CONTROL_CHARS_RE, ""))
}

function labelFrom(list, id, fallback = "Non précisé") {
  if (!id) return fallback
  return list.find((item) => item.id === id)?.label ?? id
}

function formatTypeAnswers(projectType, typeAnswers = {}) {
  const questions = PROJECT_TYPE_QUESTIONS[projectType]
  if (!questions?.length) return ""

  const lines = questions.flatMap((question) => {
    const raw = typeAnswers[question.id]
    if (raw == null || raw === "" || (Array.isArray(raw) && raw.length === 0)) {
      return []
    }

    const answer = Array.isArray(raw)
      ? raw
          .map(
            (id) =>
              question.options.find((option) => option.id === id)?.label ?? id
          )
          .join(", ")
      : (question.options.find((option) => option.id === raw)?.label ?? raw)

    return [
      `- ${sanitizeUserText(question.label)}`,
      `  → ${sanitizeUserText(answer)}`,
    ]
  })

  if (lines.length === 0) return ""
  return `\nRéponses liées au type de projet :\n${lines.join("\n")}\n`
}

/**
 * Build plain-text notification with neutralized user content.
 * @param {object} payload
 */
export function buildEmailText(payload) {
  const projectLabel =
    payload.projectType === "autre" && payload.otherProjectType
      ? `Autre — ${sanitizeUserText(payload.otherProjectType)}`
      : labelFrom(PROJECT_TYPES, payload.projectType)

  return `
Nouveau message depuis le formulaire Hexa Décodeur

Identité
- Nom : ${sanitizeUserText(payload.name)}
- Entreprise : ${sanitizeUserText(payload.company) || "Non précisé"}
- Email : ${sanitizeUserText(payload.email)}
- Téléphone : ${sanitizeUserText(payload.phone) || "Non précisé"}

Projet
- Type : ${sanitizeUserText(projectLabel)}
- Situation : ${sanitizeUserText(labelFrom(SITUATIONS, payload.situation))}
- Budget : ${sanitizeUserText(labelFrom(BUDGETS, payload.budget))}
- Délai : ${sanitizeUserText(labelFrom(TIMELINES, payload.timeline))}
${formatTypeAnswers(payload.projectType, payload.typeAnswers)}
Besoin
${sanitizeUserText(payload.need)}
`.trim()
}

export function buildEmailSubject(projectType) {
  const projectLabel = labelFrom(PROJECT_TYPES, projectType, "Non précisé")
  return sanitizeHeaderValue(`Nouveau projet — ${projectLabel}`)
}
