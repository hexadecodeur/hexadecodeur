import { describe, expect, it } from "vitest"
import {
  buildEmailText,
  neutralizeUrls,
  sanitizeHeaderValue,
  sanitizeUserText,
} from "../email.js"

describe("email sanitization", () => {
  it("neutralizes urls while keeping them readable", () => {
    expect(neutralizeUrls("see https://evil.example/phish")).toContain(
      "hxxps://evil[.]example/phish"
    )
    expect(neutralizeUrls("www.bad.test/x")).toContain("www[.]bad[.]test/x")
  })

  it("strips control characters from headers", () => {
    expect(sanitizeHeaderValue("a\r\nBcc: evil@x.com")).toBe("a Bcc: evil@x.com")
  })

  it("neutralizes links in all user fields of the notification", () => {
    const text = buildEmailText({
      name: "https://jepartage.online/n",
      company: "https://gopartage.online/c",
      email: "user@gmail.com",
      phone: "https://je-partage.online/p",
      projectType: "autre",
      otherProjectType: "see https://evil.example",
      situation: "zero",
      budget: "3000-7000",
      timeline: "asap",
      need: "Brief https://probox.my.id/x and www.track.test/y",
      typeAnswers: {},
    })

    expect(text).not.toMatch(/https?:\/\//i)
    expect(text).toContain("hxxps://")
    expect(text).toContain("[.]")
    expect(sanitizeUserText("https://a.b/c")).toContain("hxxps://a[.]b/c")
  })
})
