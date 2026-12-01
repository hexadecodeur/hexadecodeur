import { z } from "zod"
import {
  BUDGETS,
  PROJECT_TYPES,
  PROJECT_TYPE_QUESTIONS,
  SITUATIONS,
  TIMELINES,
} from "../../src/data/contactForm.js"

const LIMITS = {
  name: 100,
  company: 150,
  email: 200,
  phone: 40,
  otherProjectType: 50,
  need: 400,
  projectType: 60,
  situation: 40,
  budget: 40,
  timeline: 40,
  turnstileToken: 2048,
  website: 200,
}

const projectTypeIds = PROJECT_TYPES.map((item) => item.id)
const situationIds = SITUATIONS.map((item) => item.id)
const budgetIds = BUDGETS.map((item) => item.id)
const timelineIds = TIMELINES.map((item) => item.id)

const optionalEnum = (ids, max) =>
  z
    .string()
    .max(max)
    .refine((value) => value === "" || ids.includes(value), {
      message: "Valeur non autorisée",
    })

function validateTypeAnswers(projectType, typeAnswers) {
  if (typeAnswers == null) return true
  if (typeof typeAnswers !== "object" || Array.isArray(typeAnswers)) {
    return false
  }

  const questions = PROJECT_TYPE_QUESTIONS[projectType] ?? []
  const allowedIds = new Set(questions.map((q) => q.id))
  const keys = Object.keys(typeAnswers)

  for (const key of keys) {
    if (!allowedIds.has(key)) return false
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      return false
    }
  }

  for (const question of questions) {
    if (!(question.id in typeAnswers)) continue
    const raw = typeAnswers[question.id]
    const optionIds = new Set(question.options.map((o) => o.id))

    if (question.mode === "multi") {
      if (!Array.isArray(raw)) return false
      if (raw.length > question.options.length) return false
      for (const id of raw) {
        if (typeof id !== "string" || !optionIds.has(id)) return false
      }
    } else {
      if (typeof raw !== "string") return false
      if (raw !== "" && !optionIds.has(raw)) return false
    }
  }

  return true
}

export const contactPayloadSchema = z
  .object({
    name: z.string().trim().min(1).max(LIMITS.name),
    company: z.string().trim().max(LIMITS.company).optional().default(""),
    email: z
      .string()
      .trim()
      .min(1)
      .max(LIMITS.email)
      .email({ message: "Email invalide" }),
    phone: z.string().trim().max(LIMITS.phone).optional().default(""),
    projectType: optionalEnum(projectTypeIds, LIMITS.projectType)
      .optional()
      .default(""),
    otherProjectType: z
      .string()
      .trim()
      .max(LIMITS.otherProjectType)
      .optional()
      .default(""),
    situation: optionalEnum(situationIds, LIMITS.situation)
      .optional()
      .default(""),
    need: z.string().trim().min(1).max(LIMITS.need),
    budget: optionalEnum(budgetIds, LIMITS.budget).optional().default(""),
    timeline: optionalEnum(timelineIds, LIMITS.timeline)
      .optional()
      .default(""),
    typeAnswers: z.record(z.string(), z.unknown()).optional().default({}),
    website: z.string().max(LIMITS.website).optional().default(""),
    turnstileToken: z.string().trim().min(1).max(LIMITS.turnstileToken),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.projectType !== "autre" && data.otherProjectType) {
      ctx.addIssue({
        code: "custom",
        message: "otherProjectType non autorisé",
        path: ["otherProjectType"],
      })
    }

    if (!validateTypeAnswers(data.projectType, data.typeAnswers)) {
      ctx.addIssue({
        code: "custom",
        message: "typeAnswers invalide",
        path: ["typeAnswers"],
      })
    }
  })

export { LIMITS as CONTACT_FIELD_LIMITS }
