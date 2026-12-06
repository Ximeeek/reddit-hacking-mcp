import { describe, expect, it } from "vitest"

import { formatSubredditInfo, truncateText } from "../formatters"

// Inspect decoded strings directly: JSON.stringify would disguise unpaired surrogates.
describe("Unicode formatter budgets", () => {
  it("does not cut the emoji at the reported formatter boundary", () => {
    const result = truncateText(`${"a".repeat(96)}🙂${"x".repeat(10)}`, 100)
    expect(result).toBe(`${"a".repeat(96)}...`)
    expect(result.isWellFormed()).toBe(true)
  })

  it("keeps whole scalar values and the stated UTF-16 budget at every boundary", () => {
    const text = "a🙂b𐐷c🧑🏽‍💻z".repeat(5)
    for (let budget = 0; budget <= text.length + 2; budget++) {
      const result = truncateText(text, budget)
      expect(result.length).toBeLessThanOrEqual(budget)
      expect(result.isWellFormed()).toBe(true)
    }
  })

  it("bounds zero/tiny/fractional/negative budgets", () => {
    expect(truncateText("🙂hello", 0)).toBe("")
    expect(truncateText("🙂hello", 1)).toBe(".")
    expect(truncateText("🙂hello", 2)).toBe("..")
    expect(truncateText("🙂hello", 3.9)).toBe("...")
    expect(truncateText("🙂hello", -1)).toBe("")
  })

  it("uses the same boundary behavior for subreddit descriptions", () => {
    const formatted = formatSubredditInfo({
      displayName: "test",
      title: "test",
      subscribers: 1,
      publicDescription: "",
      description: `${"a".repeat(296)}🙂${"z".repeat(10)}`,
      createdUtc: 1,
      over18: false,
      url: "/r/test/",
    })
    expect(formatted.description.full.length).toBeLessThanOrEqual(300)
    expect(formatted.description.full.isWellFormed()).toBe(true)
  })
})
