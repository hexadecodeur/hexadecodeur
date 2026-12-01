import { describe, expect, it } from "vitest"
import {
  extractHostnames,
  findBlockedDomain,
  hostnameMatchesBlocked,
  normalizeEmail,
} from "../spamFilter.js"

describe("spamFilter", () => {
  it("normalizes emails", () => {
    expect(normalizeEmail("  Alice@Example.COM. ")).toBe("alice@example.com")
  })

  it("blocks exact and subdomain matches only", () => {
    expect(hostnameMatchesBlocked("probox.my.id", "probox.my.id")).toBe(true)
    expect(hostnameMatchesBlocked("mail.probox.my.id", "probox.my.id")).toBe(
      true
    )
    expect(hostnameMatchesBlocked("notprobox.my.id", "probox.my.id")).toBe(
      false
    )
    expect(
      hostnameMatchesBlocked("legit-probox.my.id.example.com", "probox.my.id")
    ).toBe(false)
  })

  it("allows lookalike legitimate domains", () => {
    const result = findBlockedDomain(
      {
        email: "user@proboxmyid.com",
        need: "See https://jepartage-online.com/docs",
        name: "Ok",
        company: "",
        phone: "",
        otherProjectType: "",
        typeAnswers: {},
      },
      ["probox.my.id", "jepartage.online"]
    )
    expect(result.blocked).toBe(false)
  })

  it("blocks email domain and linked domains", () => {
    expect(
      findBlockedDomain(
        {
          email: "x@mail.probox.my.id",
          need: "Bonjour",
          name: "X",
          company: "",
          phone: "",
          otherProjectType: "",
          typeAnswers: {},
        },
        ["probox.my.id"]
      ).blocked
    ).toBe(true)

    expect(
      findBlockedDomain(
        {
          email: "ok@gmail.com",
          need: "Voir https://gopartage.online/file",
          name: "X",
          company: "",
          phone: "",
          otherProjectType: "",
          typeAnswers: {},
        },
        ["gopartage.online"]
      ).blocked
    ).toBe(true)
  })

  it("extracts hostnames without fetching", () => {
    const hosts = extractHostnames(
      "site www.Example.COM/path and https://sub.je-partage.online/a"
    )
    expect(hosts).toContain("example.com")
    expect(hosts).toContain("sub.je-partage.online")
  })
})
