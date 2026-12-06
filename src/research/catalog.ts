import { inferWebTopic, WEB_AUDITED_AT, WEB_COMMUNITIES, WEB_ROUTES, WEB_SPECIALIZED_TOPICS } from "./web"

export const TOPICS = [
  "windows_kernel",
  "linux_kernel",
  "anti_cheat",
  "game_reversing",
  "reverse_engineering",
  "exploit_development",
  "malware_analysis",
  "web_security",
  "red_team",
  "hardware_security",
  "security_learning",
  "systems",
  "security_research",
  ...WEB_SPECIALIZED_TOPICS,
] as const
export type ResearchTopic = (typeof TOPICS)[number]
export type Community = {
  readonly name: string
  readonly tier: "primary" | "supporting" | "historical"
  readonly topics: readonly ResearchTopic[]
  readonly reason: string
  readonly limitations: string
  readonly checkedAt: string
  readonly evidenceSource: "arctic_shift_archive" | "reddit_public_pages"
  readonly examples: readonly string[]
  readonly webRole?: "core" | "supporting" | "context" | "reference"
  readonly priorEvidence?: {
    readonly checkedAt: string
    readonly evidenceSource: "arctic_shift_archive" | "reddit_public_pages"
    readonly examples: readonly string[]
  }
}

export const CATALOGUE_AUDITED_AT = WEB_AUDITED_AT
export const MAX_SEARCH_COMMUNITIES = 6
const checkedAt = "2026-12-05"
const ARCHIVE_COMMUNITIES: readonly Community[] = [
  {
    name: "ReverseEngineering",
    tier: "primary",
    topics: [
      "windows_kernel",
      "anti_cheat",
      "game_reversing",
      "reverse_engineering",
      "exploit_development",
      "malware_analysis",
      "hardware_security",
      "security_research",
    ],
    reason:
      "Technical reversing reports, binary analysis, Windows internals, drivers and occasional anti-cheat analyses.",
    limitations:
      "Questions often belong in weekly threads or AskReverseEngineering. Reports do not validate a current bypass.",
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
    topics: ["windows_kernel", "anti_cheat", "exploit_development", "security_research"],
    reason: "Vulnerability research, memory corruption, Windows process protection and driver-development discussions.",
    limitations:
      "Mixed technical depth, questions and classifieds; follow original research rather than advertisements.",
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
    topics: ["windows_kernel", "linux_kernel", "systems", "game_reversing", "hardware_security"],
    reason: "Low-level Windows/Linux programming, drivers, memory and hardware fundamentals.",
    limitations: "Much content concerns hobby operating systems or Linux, not Windows anti-cheat.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: ["https://www.reddit.com/r/lowlevel/comments/1y7bl4g/"],
  },
  {
    name: "AskReverseEngineering",
    tier: "supporting",
    topics: ["windows_kernel", "anti_cheat", "game_reversing", "reverse_engineering"],
    reason: "Question-oriented companion to ReverseEngineering; useful for tool use and methodology.",
    limitations: "Question and reply quality vary; unanswered questions are not demonstrated techniques.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: ["https://www.reddit.com/r/AskReverseEngineering/"],
  },
  {
    name: "osdev",
    tier: "supporting",
    topics: ["windows_kernel", "linux_kernel", "systems"],
    reason: "Kernel construction, virtual memory, interrupts, scheduling and driver fundamentals.",
    limitations: "Primarily hobby OS development; not a source of current product-specific anti-cheat claims.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: ["https://www.reddit.com/r/osdev/comments/1ybnfwa/"],
  },
  {
    name: "netsec",
    tier: "primary",
    topics: ["exploit_development", "web_security", "security_research"],
    reason: "Technical security research links, vulnerability analysis and authentication/protocol reports.",
    limitations: "News, removed posts and broad topics occur; inspect linked primary write-ups.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/netsec/comments/1yclbxm/",
      "https://www.reddit.com/r/netsec/comments/1ybz9yk/",
    ],
  },
  {
    name: "uic",
    tier: "supporting",
    topics: ["windows_kernel", "exploit_development", "malware_analysis", "red_team"],
    reason:
      "Lower-volume research links covering ring-0 malware, eBPF rootkit detection and Windows security mechanisms.",
    limitations: "Broad security links with uneven cadence; article links and dates need individual verification.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: ["https://www.reddit.com/r/uic/comments/1w702wq/", "https://www.reddit.com/r/uic/comments/1vtp5wl/"],
  },
  {
    name: "redteamsec",
    tier: "primary",
    topics: ["red_team", "security_research"],
    reason:
      "Adversary-emulation research, Windows security mechanisms, EDR evaluation and identity attack-path discussions.",
    limitations: "Mixed write-ups, tool promotion and summaries; source claims are not tested effectiveness.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/redteamsec/comments/1yb2n1a/",
      "https://www.reddit.com/r/redteamsec/comments/1yc7298/",
    ],
  },
  {
    name: "blueteamsec",
    tier: "supporting",
    topics: ["red_team", "malware_analysis", "security_research"],
    reason: "Detection-oriented technical links, incident analysis and discussion of endpoint evasion research.",
    limitations: "Defensive perspective and news volume; an evasion headline is not a verified bypass.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/blueteamsec/comments/1ydfs9a/",
      "https://www.reddit.com/r/blueteamsec/comments/1ycfxkk/",
    ],
  },
  {
    name: "cheatengine",
    tier: "supporting",
    topics: ["game_reversing", "anti_cheat"],
    reason: "Game-memory tooling, modification questions and occasional driver or anti-cheat questions.",
    limitations:
      "Many table requests, download requests and beginner questions. Driver questions often contain no solution.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/cheatengine/comments/1y936rb/",
      "https://www.reddit.com/r/cheatengine/comments/1yaoxwf/",
    ],
  },
  {
    name: "ghidra",
    tier: "supporting",
    topics: ["reverse_engineering", "game_reversing", "hardware_security", "malware_analysis"],
    reason: "Ghidra analysis, decompilation, extensions and firmware-analysis workflows.",
    limitations: "Installation help, repeated tool promotion and removed posts; not a dedicated anti-cheat community.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/ghidra/comments/1y3gbdv/",
      "https://www.reddit.com/r/ghidra/comments/1y0s608/",
    ],
  },
  {
    name: "IDAPro",
    tier: "supporting",
    topics: ["reverse_engineering", "game_reversing"],
    reason: "IDA disassembly/decompiler questions, signature tools and architecture-specific analysis.",
    limitations: "Small, slow archive sample: ten posts in the audited window; not a current bypass source.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/IDAPro/comments/1febdfu/",
      "https://www.reddit.com/r/IDAPro/comments/1egk7ie/",
    ],
  },
  {
    name: "MalwareAnalysis",
    tier: "primary",
    topics: ["malware_analysis", "reverse_engineering"],
    reason: "Static/dynamic sample analysis, unpacking and technical malware reverse-engineering reports.",
    limitations: "Repeated promotions, removed posts and unverified sample claims. Never execute linked samples.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/MalwareAnalysis/comments/1yd3u1x/",
      "https://www.reddit.com/r/MalwareAnalysis/comments/1y8fk4o/",
    ],
  },
  {
    name: "malware",
    tier: "supporting",
    topics: ["malware_analysis"],
    reason: "Malware reports, loader campaigns, incident discussion and analysis links.",
    limitations:
      "Substantial help/news content and removed posts; prioritize original analysis over alarm or attribution claims.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/malware/comments/1ycwdsl/",
      "https://www.reddit.com/r/malware/comments/1ybgwm2/",
    ],
  },
  {
    name: "securityCTF",
    tier: "supporting",
    topics: ["security_learning", "exploit_development"],
    reason: "CTF challenges, write-ups and lab practice including binary-analysis and pwn topics.",
    limitations:
      "Events, platform promotion and beginner questions; a lab technique does not establish real-target compatibility.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/securityCTF/comments/1y9x95q/",
      "https://www.reddit.com/r/securityCTF/comments/1yc5cgn/",
    ],
  },
  {
    name: "kernel",
    tier: "supporting",
    topics: ["linux_kernel", "systems"],
    reason: "Linux driver work, live patching, networking bugs and kernel-development discussion.",
    limitations: "Mostly Linux and troubleshooting; do not route Windows-specific questions here by name alone.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/kernel/comments/1yd0ccf/",
      "https://www.reddit.com/r/kernel/comments/1yawawi/",
    ],
  },
  {
    name: "linuxdev",
    tier: "supporting",
    topics: ["linux_kernel", "systems"],
    reason: "Linux development and occasional in-kernel storage/module projects.",
    limitations: "Mixed userspace projects and self-promotion; narrower kernel discussions are less frequent.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/linuxdev/comments/1vkgyza/",
      "https://www.reddit.com/r/linuxdev/comments/1x1w8ub/",
    ],
  },
  {
    name: "Assembly_language",
    tier: "supporting",
    topics: ["systems", "reverse_engineering", "security_learning"],
    reason: "Assembly, instruction sets, bootloaders and machine-code fundamentals.",
    limitations: "Many beginner exercises and hobby OS projects; not inherently exploit or anti-cheat research.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/Assembly_language/comments/1yca9mt/",
      "https://www.reddit.com/r/Assembly_language/comments/1y8gf94/",
    ],
  },
  {
    name: "embedded",
    tier: "supporting",
    topics: ["hardware_security", "linux_kernel", "systems"],
    reason: "Firmware development, device interfaces, boot ROMs and embedded Linux driver work.",
    limitations: "General engineering rather than exclusively security; distinguish hardware-specific cases.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/embedded/comments/1yde3w0/",
      "https://www.reddit.com/r/embedded/comments/1yd0a1l/",
    ],
  },
  {
    name: "hardwarehacking",
    tier: "supporting",
    topics: ["hardware_security"],
    reason: "Device teardown, UART/JTAG/I2C investigation and firmware or hardware modification questions.",
    limitations:
      "Mixed consumer repair, unsupported claims and occasional spam; no assumption of PC anti-cheat relevance.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/hardwarehacking/comments/1ycww6a/",
      "https://www.reddit.com/r/hardwarehacking/comments/1ycy92x/",
    ],
  },
  {
    name: "bugbounty",
    tier: "supporting",
    topics: ["web_security", "security_learning"],
    reason: "Web/API vulnerability research, access-control reports, testing methodology and disclosure discussions.",
    limitations: "Many beginner, payment and triage discussions; claims often lack enough details to reproduce.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/bugbounty/comments/1yd6r3k/",
      "https://www.reddit.com/r/bugbounty/comments/1yaur0y/",
    ],
  },
  {
    name: "Pentesting",
    tier: "supporting",
    topics: ["red_team", "web_security", "security_learning"],
    reason: "Security-assessment methodology, access-control testing and endpoint-control validation questions.",
    limitations:
      "Significant services advertising and repeated posts; useful methodology must be separated from classifieds.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/Pentesting/comments/1ycjnv4/",
      "https://www.reddit.com/r/Pentesting/comments/1ybmqxy/",
    ],
  },
  {
    name: "ActiveDirectory",
    tier: "supporting",
    topics: ["red_team"],
    reason: "Windows identity infrastructure, directory permissions and hardening/remediation discussions.",
    limitations: "Primarily administration and troubleshooting, not an exploit forum; use for identity context.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: ["https://www.reddit.com/r/ActiveDirectory/comments/1y601w7/"],
  },
  {
    name: "hacking",
    tier: "supporting",
    topics: ["security_research", "security_learning"],
    reason: "Broad hacking research and tool discussion, including identity tooling and hardware projects.",
    limitations: "Noisy general community with many removed posts; not a kernel-specific recommendation.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/hacking/comments/1yc5e7u/",
      "https://www.reddit.com/r/hacking/comments/1yc8izk/",
    ],
  },
  {
    name: "AskNetsec",
    tier: "supporting",
    topics: ["web_security", "security_learning", "security_research"],
    reason: "Question-oriented security methodology, authenticated application testing and incident questions.",
    limitations: "Wide scope, personal-support requests and uneven technical depth.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/AskNetsec/comments/1ycpkus/",
      "https://www.reddit.com/r/AskNetsec/comments/1yapaer/",
    ],
  },
  {
    name: "netsecstudents",
    tier: "supporting",
    topics: ["security_learning"],
    reason: "Security learning, lab exercises, CTFs and analysis-tool discussion.",
    limitations: "Beginner/career questions and tool promotion; not a research paper archive.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/netsecstudents/comments/1yd05xr/",
      "https://www.reddit.com/r/netsecstudents/comments/1y6fjtj/",
    ],
  },
  {
    name: "HackTheBox",
    tier: "supporting",
    topics: ["security_learning"],
    reason: "Practice-lab and CTF problem discussion for the Hack The Box ecosystem.",
    limitations:
      "Platform plans, subscriptions and exam logistics dominate part of the sample. Read rules before sharing lab details.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/HackTheBox/comments/1ycaw0m/",
      "https://www.reddit.com/r/HackTheBox/comments/1yd04iu/",
    ],
  },
  {
    name: "tryhackme",
    tier: "supporting",
    topics: ["security_learning"],
    reason: "Guided security-learning labs, challenge discussion and beginner practice.",
    limitations: "Substantial billing, progress and platform-support content; not kernel/anti-cheat research.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/tryhackme/comments/1yd3fo2/",
      "https://www.reddit.com/r/tryhackme/comments/1yd202n/",
    ],
  },
  {
    name: "anticheat",
    tier: "historical",
    topics: ["anti_cheat"],
    reason: "Small reference archive of anti-cheat architecture and process-access discussion.",
    limitations:
      "Restricted in archived metadata; newest observed post April 2024. Reference-only, excluded by default.",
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
      "Restricted in archived metadata; newest observed post December 2020. Low technical signal, excluded by default.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: ["https://www.reddit.com/r/gamehacking/comments/kdloy4/"],
  },
  {
    name: "REGames",
    tier: "historical",
    topics: ["game_reversing", "reverse_engineering"],
    reason:
      "Game-specific reverse engineering, Unity assets, Unreal function identification and instrumentation questions.",
    limitations:
      "Newest post in the audited window was May 2024; metadata lookup returned no exact record. Live status is unknown.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/REGames/comments/1d3e7ax/",
      "https://www.reddit.com/r/REGames/comments/1czl8bi/",
    ],
  },
  {
    name: "LinuxKernel",
    tier: "historical",
    topics: ["linux_kernel", "systems"],
    reason: "Reference discussions of Linux kernel testing, virtualized I/O and kernel builds.",
    limitations:
      "Restricted in archived metadata; newest sampled post May 2024. Use kernel/linuxdev for initial research.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/LinuxKernel/comments/1cu6dy9/",
      "https://www.reddit.com/r/LinuxKernel/comments/1bo2ag3/",
    ],
  },
  {
    name: "vrd",
    tier: "historical",
    topics: ["windows_kernel", "exploit_development", "hardware_security"],
    reason: "Low-volume vulnerability research/disclosure archive with Windows driver and firmware write-up links.",
    limitations:
      "Newest sampled post December 2025; included as reference-only, not proof of current compatibility or live access.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: ["https://www.reddit.com/r/vrd/comments/1n8ejkr/", "https://www.reddit.com/r/vrd/comments/1f9qetc/"],
  },
  {
    name: "rootkit",
    tier: "historical",
    topics: ["windows_kernel", "linux_kernel", "malware_analysis"],
    reason: "Reference discussions of Linux kernel rootkit projects and Windows process-hiding research questions.",
    limitations:
      "Technical examples in the sample date from 2024-2025; newer posts include a November 2026 adoption notice and noisy support/promotion. Reference-only, not validated current techniques.",
    checkedAt,
    evidenceSource: "arctic_shift_archive",
    examples: [
      "https://www.reddit.com/r/rootkit/comments/1o3vkbg/",
      "https://www.reddit.com/r/rootkit/comments/1ns2pxv/",
    ],
  },
]

// Preserve the earlier catalogue's topics and evidence while adding the web audit.
export const COMMUNITIES: readonly Community[] = [
  ...ARCHIVE_COMMUNITIES.map((item) => {
    const update = WEB_COMMUNITIES.find((web) => web.name.toLowerCase() === item.name.toLowerCase())
    return update
      ? {
          ...item,
          ...update,
          topics: [...new Set([...item.topics, ...update.topics])],
          priorEvidence: { checkedAt: item.checkedAt, evidenceSource: item.evidenceSource, examples: item.examples },
        }
      : item
  }),
  ...WEB_COMMUNITIES.filter(
    (web) => !ARCHIVE_COMMUNITIES.some((item) => item.name.toLowerCase() === web.name.toLowerCase()),
  ),
]

export const EXCLUDED_COMMUNITIES = [
  {
    name: "Web_Security",
    reason:
      "A distinct name from websecurity. The rendered page did not establish a useful post sample; an apparently empty feed does not prove inactivity. Not selected for web defaults.",
  },
  {
    name: "ApplicationSecurity",
    reason:
      "Public-page sample mixed consulting promotion, coupons, career and basic questions. No demonstrated discovery advantage over the core web sources. Distinct from appsec.",
  },
  {
    name: "WindowsKernel",
    reason: "Earlier archive sample yielded only a lounge post; name alone does not establish technical coverage.",
  },
  {
    name: "FACEIT",
    reason: "Earlier audit did not establish a technical driver-research advantage in the gaming/support community.",
  },
  {
    name: "HowToHack",
    reason:
      "Recent bounded sample mixed low-detail account/device-access requests with beginner questions; omitted from technical defaults.",
  },
  {
    name: "cybersecurity",
    reason: "Recent sample was mainly broad news, careers and removed posts; more focused sources were selected.",
  },
  {
    name: "vulnerabilityresearch",
    reason:
      "Restricted archived metadata and a small mixed sample with unsupported driver claims; stronger technical alternatives were selected.",
  },
  {
    name: "windowsinternals",
    reason:
      "No exact metadata record or posts returned in the audited 2024-2026 window; this does not prove the community does not exist.",
  },
  {
    name: "firmware",
    reason:
      "Metadata exists but no posts returned in the audited 2024-2026 window; do not infer current access or content.",
  },
  {
    name: "pwn",
    reason:
      "No exact metadata record or posts returned in the audited window; use verified ExploitDev/securityCTF sources.",
  },
  {
    name: "windbg",
    reason: "No exact metadata record or posts in the November-December sample; not proof of nonexistence.",
  },
  {
    name: "x64dbg",
    reason: "No exact metadata record or posts in the November-December sample; not proof of nonexistence.",
  },
  {
    name: "binaryexploitation",
    reason:
      "No exact metadata record or posts in the November-December sample; use verified ExploitDev/securityCTF sources.",
  },
  {
    name: "hypervisors",
    reason:
      "No verified relevant post sample from the bounded audit; do not infer a technical community from its name.",
  },
  {
    name: "UEFI",
    reason:
      "Restricted archived metadata and no posts in the November-December sample; embedded/hardwarehacking provide verified alternatives.",
  },
] as const

// The catalogue is intentionally broader than a single bounded search.
export const DEFAULT_ROUTES: Readonly<Record<ResearchTopic, readonly string[]>> = {
  windows_kernel: ["ReverseEngineering", "ExploitDev", "lowlevel", "AskReverseEngineering", "uic", "osdev"],
  linux_kernel: ["kernel", "linuxdev", "lowlevel", "osdev"],
  anti_cheat: ["ReverseEngineering", "ExploitDev", "AskReverseEngineering", "cheatengine"],
  game_reversing: ["ReverseEngineering", "AskReverseEngineering", "cheatengine", "ghidra", "lowlevel"],
  reverse_engineering: ["ReverseEngineering", "AskReverseEngineering", "ghidra", "IDAPro"],
  exploit_development: ["ExploitDev", "ReverseEngineering", "netsec", "uic", "securityCTF"],
  malware_analysis: ["MalwareAnalysis", "malware", "ReverseEngineering", "blueteamsec", "uic"],
  ...WEB_ROUTES,
  red_team: ["redteamsec", "blueteamsec", "uic", "Pentesting", "ActiveDirectory"],
  hardware_security: ["hardwarehacking", "embedded", "ReverseEngineering", "ghidra", "lowlevel"],
  security_learning: ["securityCTF", "netsecstudents", "HackTheBox", "tryhackme", "AskNetsec"],
  systems: ["lowlevel", "osdev", "Assembly_language", "kernel", "linuxdev"],
  security_research: ["netsec", "ReverseEngineering", "ExploitDev", "redteamsec", "hacking"],
}

export function inferTopic(query: string): ResearchTopic {
  const text = query.normalize("NFKC").toLowerCase()
  const namedTopic = TOPICS.find((topic) => topic === text.trim().replaceAll(" ", "_"))
  if (namedTopic) return namedTopic
  if (/\b(anti[ -]?cheat|ac|eac|faceit|battl(?:e)?[ -]?eye|vanguard|vac)\b/.test(text)) return "anti_cheat"
  if (/\b(firmware|uart|jtag|uefi|bootrom|boot[ -]rom|hardware hacking|hardware security)\b/.test(text))
    return "hardware_security"
  if (/\b(malware|ransomware|rootkit|unpacking|malicious|infostealer)\b/.test(text)) return "malware_analysis"
  if (/\b(edr|uac|active[ -]?directory|kerberos|kerberoast|entra|red[ -]?team|adversary emulation)\b/.test(text))
    return "red_team"
  const webTopic = inferWebTopic(text.normalize("NFKD").replace(/\p{M}/gu, "")).orUndefined()
  if (webTopic) return webTopic
  if (/\b(burp(?:suite)?|zap|owasp|wstg|asvs)\b/.test(text)) return "web_security"
  if (/\bebpf\b/.test(text) || (/\blinux\b/.test(text) && /\b(kernel|drivers?|modules?)\b/.test(text)))
    return "linux_kernel"
  if (/\b(kernel|drivers?|ioctl|kmdf|ntoskrnl|ring[ -]?0|sterownik)\b/.test(text)) return "windows_kernel"
  if (/\b(exploit|exploitation|pwn|rop|buffer overflow|use[ -]after[ -]free|memory corruption)\b/.test(text))
    return "exploit_development"
  if (/\b(game|games|unity|il2cpp|offsets?|unreal|cheat[ -]?engine)\b/.test(text)) return "game_reversing"
  if (/\b(reverse engineering|reversing|ghidra|ida|disassembly|decompiler|binary analysis)\b/.test(text))
    return "reverse_engineering"
  if (/\b(ctf|hack[ -]?the[ -]?box|tryhackme|beginner|learning|roadmap)\b/.test(text)) return "security_learning"
  if (/\b(osdev|assembly|assembler|systems programming|scheduler|paging)\b/.test(text)) return "systems"
  return "security_research"
}

export function selectCommunities(topic: ResearchTopic, historical = false): readonly Community[] {
  return COMMUNITIES.filter(
    (community) => community.topics.includes(topic) && (historical || community.tier !== "historical"),
  )
}

export function selectSearchCommunities(topic: ResearchTopic, historical = false): readonly Community[] {
  const defaults = DEFAULT_ROUTES[topic].flatMap((name) =>
    COMMUNITIES.filter((item) => item.name === name && item.topics.includes(topic) && item.tier !== "historical"),
  )
  const references = historical
    ? selectCommunities(topic, true)
        .filter((item) => item.tier === "historical")
        .slice(0, 2)
    : []
  // Explicit historical opt-in reserves up to two slots without exceeding the search bound.
  return [...defaults.slice(0, MAX_SEARCH_COMMUNITIES - references.length), ...references]
}
