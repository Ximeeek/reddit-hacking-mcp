export type QueryMatch = {
  readonly score: number
  readonly exact: boolean
  readonly matchedGroups: readonly string[]
  readonly missingGroups: readonly string[]
}

const STOP: readonly string[] = [
  "a",
  "an",
  "the",
  "for",
  "to",
  "of",
  "in",
  "on",
  "and",
  "with",
  "how",
  "does",
  "do",
  "is",
  "it",
  "about",
  "level",
  "cos",
  "jak",
  "dla",
  "do",
  "kernel-level",
]
const ALIASES: Readonly<Record<string, readonly string[]>> = {
  ac: ["anti-cheat", "anticheat", "anti cheat", "eac", "faceit", "battleye", "vanguard"],
  anticheat: ["anti-cheat", "anticheat", "anti cheat", "eac", "faceit", "battleye", "vanguard"],
  kernel: ["kernel", "ring0", "ring 0", "ring-0", "ntoskrnl"],
  driver: ["driver", "drivers", "kmdf", "wdm", "ioctl"],
  bypass: ["bypass", "bypassing", "bypasses"],
}

export function queryGroups(query: string): readonly { readonly name: string; readonly terms: readonly string[] }[] {
  const words: readonly string[] =
    query
      .toLowerCase()
      .normalize("NFKC")
      .replace(/anti[ -]cheat/g, "anticheat")
      .replace(/kernel[ -]level/g, "kernel")
      .match(/[\p{L}\p{N}_+.-]+/gu) ?? []
  return words
    .filter((word, index) => !STOP.includes(word) && words.indexOf(word) === index)
    .slice(0, 12)
    .map((name) => ({ name, terms: ALIASES[name] ?? [name] }))
}

export function matchQuery(query: string, text: string): QueryMatch {
  const haystack = text.toLowerCase().normalize("NFKC")
  const groups = queryGroups(query)
  const contains = (terms: readonly string[]) =>
    terms.some((term) => {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      return new RegExp(`(^|[^a-z0-9_])${escaped}($|[^a-z0-9_])`, "i").test(haystack)
    })
  const matchedGroups = groups.filter((group) => contains(group.terms)).map((group) => group.name)
  const missingGroups = groups.filter((group) => !matchedGroups.includes(group.name)).map((group) => group.name)
  return {
    score: matchedGroups.length,
    exact: groups.length > 0 && missingGroups.length === 0,
    matchedGroups,
    missingGroups,
  }
}
