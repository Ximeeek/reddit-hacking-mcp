import { describe, expect, it } from "vitest"

import { matchQuery, queryGroups } from "../matching"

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
})
