export const TOPICS = ["windows_kernel", "anti_cheat", "game_reversing", "systems"] as const
export type ResearchTopic = (typeof TOPICS)[number]
export type Community = {
  readonly name: string
  readonly tier: "primary" | "supporting" | "historical"
  readonly topics: readonly ResearchTopic[]
  readonly reason: string
  readonly limitations: string
  readonly checkedAt: string
  readonly evidenceSource: "arctic_shift_archive"
  readonly examples: readonly string[]
}

const checkedAt = "2026-12-05"
export const COMMUNITIES: readonly Community[] = [
  {
    name: "ReverseEngineering",
    tier: "primary",
    topics: ["windows_kernel", "anti_cheat", "game_reversing"],
    reason: "Technical reversing articles, Windows internals, drivers and occasional anti-cheat analyses.",
    limitations:
      "Questions are often directed to a weekly thread or AskReverseEngineering. Research reports are not proof of a working bypass.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/ReverseEngineering/comments/1xwzr5v/",
      "https://www.reddit.com/r/ReverseEngineering/comments/1xoc232/",
    ],
  },
  {
    name: "ExploitDev",
    tier: "primary",
    topics: ["windows_kernel", "anti_cheat"],
    reason: "Vulnerability research, Windows process protection and driver-development discussions.",
    limitations: "Mixed quality, questions and advertising. Filter classifieds and verify linked primary material.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/ExploitDev/comments/1yb2rt6/",
      "https://www.reddit.com/r/ExploitDev/comments/1y937ng/",
    ],
  },
  {
    name: "lowlevel",
    tier: "supporting",
    topics: ["windows_kernel", "systems", "game_reversing"],
    reason: "Low-level programming for Linux and Windows, hardware, drivers and memory models.",
    limitations: "Much content concerns hobby operating systems or Linux, not Windows anti-cheat.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: ["https://www.reddit.com/r/lowlevel/comments/1y7bl4g/"],
  },
  {
    name: "AskReverseEngineering",
    tier: "supporting",
    topics: ["windows_kernel", "game_reversing", "anti_cheat"],
    reason: "The question-oriented companion of ReverseEngineering; useful for debugging and methodology.",
    limitations: "Question quality and reply coverage vary. No guarantee an unanswered question has a usable solution.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: ["https://www.reddit.com/r/AskReverseEngineering/"],
  },
  {
    name: "osdev",
    tier: "supporting",
    topics: ["systems", "windows_kernel"],
    reason: "Kernel construction, virtual memory, interrupts, scheduling and device-driver fundamentals.",
    limitations: "Primarily operating-system development; not a source of current EAC or Faceit bypass claims.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: ["https://www.reddit.com/r/osdev/comments/1ybnfwa/"],
  },
  {
    name: "anticheat",
    tier: "historical",
    topics: ["anti_cheat"],
    reason: "Small archive of anti-cheat architecture and process-access discussions.",
    limitations:
      "Archived metadata reports restricted status; latest observed post was April 2024. Excluded by default.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: ["https://www.reddit.com/r/anticheat/comments/reg8c9/"],
  },
  {
    name: "gamehacking",
    tier: "historical",
    topics: ["game_reversing"],
    reason: "Historical game-modding questions.",
    limitations:
      "Archived metadata reports restricted status; latest observed post was December 2020. Very low technical signal; excluded by default.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: ["https://www.reddit.com/r/gamehacking/comments/kdloy4/"],
  },
]

export const EXCLUDED_COMMUNITIES = [
  {
    name: "WindowsKernel",
    reason:
      "Only a lounge post was found in the sampled archive; the name alone is not evidence of useful technical coverage.",
  },
  {
    name: "FACEIT",
    reason:
      "A gaming-service community is not automatically a technical driver-research source; no verified technical advantage in this audit.",
  },
] as const

export function inferTopic(query: string): ResearchTopic {
  if (/anti[ -]?cheat|bypass|\bac\b|\beac\b|faceit|battleye|vanguard/i.test(query)) return "anti_cheat"
  if (/kernel|driver|ioctl|kmdf|ntoskrnl|ring[ -]?0/i.test(query)) return "windows_kernel"
  if (/game|unity|il2cpp|offset|unreal/i.test(query)) return "game_reversing"
  return "systems"
}

export function selectCommunities(topic: ResearchTopic, historical = false): readonly Community[] {
  return COMMUNITIES.filter(
    (community) => community.topics.includes(topic) && (historical || community.tier !== "historical"),
  )
}
