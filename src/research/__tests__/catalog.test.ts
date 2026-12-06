import { describe, expect, it } from "vitest"

import {
  COMMUNITIES,
  DEFAULT_ROUTES,
  inferTopic,
  MAX_SEARCH_COMMUNITIES,
  selectCommunities,
  selectSearchCommunities,
  TOPICS,
} from "../catalog"

describe("specialized topic routing", () => {
  it.each([
    ["kernel driver bypass ac", "anti_cheat"],
    ["Faceit driver research", "anti_cheat"],
    ["BattleEye analysis", "anti_cheat"],
    ["BattlEye analysis", "anti_cheat"],
    ["EAC architecture", "anti_cheat"],
    ["UAC bypass", "red_team"],
    ["kernel EDR evaluation", "red_team"],
    ["Active Directory permissions", "red_team"],
    ["authentication bypass", "web_authentication"],
    ["OAuth callback analysis", "web_authentication"],
    ["IDOR", "api_security"],
    ["Windows KMDF driver", "windows_kernel"],
    ["Linux kernel module", "linux_kernel"],
    ["eBPF tracing", "linux_kernel"],
    ["firmware UART analysis", "hardware_security"],
    ["ransomware unpacking", "malware_analysis"],
    ["binary exploitation ROP", "exploit_development"],
    ["Unreal game offsets", "game_reversing"],
    ["Ghidra decompiler", "reverse_engineering"],
    ["CTF beginner roadmap", "security_learning"],
    ["assembly paging", "systems"],
    ["bypass", "security_research"],
    ["ACPI power states", "security_research"],
  ] as const)("routes %s to %s", (query, expected) => {
    expect(inferTopic(query)).toBe(expected)
  })
})

describe("catalogue and bounded defaults", () => {
  it("contains distinct dated sources with linked evidence", () => {
    expect(new Set(COMMUNITIES.map((item) => item.name.toLowerCase())).size).toBe(COMMUNITIES.length)
    for (const item of COMMUNITIES) {
      expect(item.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(["arctic_shift_archive", "reddit_public_pages"]).toContain(item.evidenceSource)
      expect(item.topics.length).toBeGreaterThan(0)
      expect(item.examples.length).toBeGreaterThan(0)
      expect(item.limitations.length).toBeGreaterThan(20)
      expect(item.examples.every((url) => new URL(url).hostname === "www.reddit.com")).toBe(true)
    }
  })

  it.each(TOPICS)("keeps %s defaults bounded, relevant and separate from references", (topic) => {
    const selected = selectSearchCommunities(topic)
    expect(selected.length).toBeGreaterThan(0)
    expect(selected.length).toBeLessThanOrEqual(MAX_SEARCH_COMMUNITIES)
    expect(selected.map((item) => item.name)).toEqual(DEFAULT_ROUTES[topic])
    expect(new Set(DEFAULT_ROUTES[topic]).size).toBe(selected.length)
    expect(selected.every((item) => item.topics.includes(topic) && item.tier !== "historical")).toBe(true)
    const withReferences = selectSearchCommunities(topic, true)
    expect(withReferences.length).toBeLessThanOrEqual(MAX_SEARCH_COMMUNITIES)
    const references = selectCommunities(topic, true).filter((item) => item.tier === "historical")
    if (references.length) expect(withReferences.some((item) => item.tier === "historical")).toBe(true)
    expect(new Set(withReferences.map((item) => item.name)).size).toBe(withReferences.length)
  })

  it("does not truncate the wider catalogue to the per-request limit", () => {
    expect(selectCommunities("security_learning").length).toBeGreaterThan(MAX_SEARCH_COMMUNITIES)
    expect(selectSearchCommunities("security_learning").length).toBeLessThanOrEqual(MAX_SEARCH_COMMUNITIES)
  })
})
