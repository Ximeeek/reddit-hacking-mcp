import { describe, expect, it } from "vitest"

import { matchQuery, queryGroups, queryIssue } from "../matching"

describe("research query matching", () => {
  it("normalizes the requested technical topic and drops filler words", () => {
    expect(queryGroups("kernel level driver for bypass AC").map((group) => group.name)).toEqual([
      "kernel",
      "driver",
      "bypass",
      "ac",
    ])
  })
  it("does not mistake architecture for evidence of bypass", () => {
    const match = matchQuery("kernel driver bypass ac", "A KMDF driver running in kernel mode alongside EAC")
    expect(match.matchedGroups).toEqual(["kernel", "driver", "ac"])
    expect(match.missingGroups).toEqual(["bypass"])
    expect(match.exact).toBe(false)
  })
  it("matches explicitly reported groups with spelling variants", () => {
    expect(matchQuery("kernel driver bypass AC", "Ring 0 drivers bypassing anti-cheat").exact).toBe(true)
  })
  it("does not match the short abbreviation inside unrelated words", () => {
    expect(matchQuery("ac", "a package cache for racing").score).toBe(0)
  })
  it("escapes regex metacharacters and rejects empty meaningful queries", () => {
    expect(matchQuery("c++", "C++ driver guide").exact).toBe(true)
    expect(matchQuery("c++", "CCCC driver guide").exact).toBe(false)
    expect(matchQuery("for the", "for the").exact).toBe(false)
  })

  it.each(["EasyAntiCheat", "Easy Anti-Cheat", "Easy-Anti-Cheat", "EAC"])(
    "normalizes %s without conflating distinct products",
    (name) => {
      expect(matchQuery(`${name} HWID`, "EAC HWID report").exact).toBe(true)
      expect(matchQuery("EAC HWID", `${name} HWID report`).exact).toBe(true)
      expect(matchQuery(`${name} HWID`, "Faceit HWID report").exact).toBe(false)
      expect(matchQuery(`${name} HWID`, "VAC HWID report").exact).toBe(false)
    },
  )

  it("matches components of technical identifiers without matching arbitrary word substrings", () => {
    expect(matchQuery("FortiShield", "FortiShield_74.sys").exact).toBe(true)
    expect(matchQuery("HWID", "get_hwid_value").exact).toBe(true)
    expect(matchQuery("rob", "Roblox").exact).toBe(false)
    expect(matchQuery("EAC", "EACsomething").exact).toBe(false)
  })

  it("explains unsupported syntax while accepting ordinary technical terms", () => {
    expect(queryIssue('"EAC HWID"').orUndefined()).toContain("quoted")
    expect(queryIssue("author:alice").orUndefined()).toContain("operators")
    expect(queryIssue("EAC OR Vanguard").orUndefined()).toContain("operators")
    expect(queryIssue("C++ driver.sys").isEmpty).toBe(true)
    expect(queryIssue("...").isEmpty).toBe(false)
  })

  it("never silently drops the final groups of a longer query", () => {
    const terms = Array.from({ length: 13 }, (_, index) => `term${index}`)
    expect(matchQuery(terms.join(" "), terms.slice(0, 12).join(" ")).exact).toBe(false)
  })

  it.each([
    ["EasyAntiCheat HWID", "EAC HWID report", true],
    ["EAC HWID", "Easy Anti-Cheat HWID report", true],
    ["Easy-Anti-Cheat HWID", "EasyAntiCheat HWID report", true],
    ["ac HWID", "EasyAntiCheat HWID report", true],
    ["EAC HWID", "Faceit HWID report", false],
    ["EAC HWID", "VAC HWID report", false],
    ["EAC HWID", "EAC report without that identifier", false],
    ["EAC HWID", "EACsomething HWID report", false],
  ])("preserves the diagnostic normalization control: %s / %s", (query, text, expected) => {
    expect(matchQuery(query, text).exact).toBe(expected)
  })
})
