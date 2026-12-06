import { Option } from "functype"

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
  xss: ["xss", "cross-site scripting", "cross site scripting"],
  sqli: ["sqli", "sql injection"],
  ssrf: ["ssrf", "server-side request forgery", "server side request forgery"],
  csrf: ["csrf", "cross-site request forgery", "cross site request forgery"],
  idor: ["idor", "insecure direct object reference", "insecure direct object references"],
  bola: ["bola", "broken object level authorization", "broken object-level authorization"],
  bfla: ["bfla", "broken function level authorization", "broken function-level authorization"],
  jwt: ["jwt", "json web token", "json web tokens"],
  ssti: ["ssti", "server-side template injection", "server side template injection"],
  "request-smuggling": ["request smuggling", "request-smuggling", "http desynchronization", "http desync"],
  "cache-poisoning": ["cache poisoning", "cache-poisoning"],
  "cache-deception": ["cache deception", "cache-deception"],
  "race-condition": ["race condition", "race conditions", "race-condition"],
  ac: ["anti-cheat", "anticheat", "anti cheat", "eac", "faceit", "battleye", "vanguard"],
  anticheat: ["anti-cheat", "anticheat", "anti cheat", "eac", "faceit", "battleye", "vanguard"],
  kernel: ["kernel", "ring0", "ring 0", "ring-0", "ntoskrnl"],
  driver: ["driver", "drivers", "kmdf", "wdm", "ioctl"],
  bypass: ["bypass", "bypassing", "bypasses"],
}

export function canonicalText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/\beasy[\s-]*anti[\s-]*cheat\b/gu, "eac")
    .replace(/\bcross[\s-]+site[\s-]+scripting\b/gu, "xss")
    .replace(/\bsql[\s-]+injection\b/gu, "sqli")
    .replace(/\bserver[\s-]+side[\s-]+request[\s-]+forgery\b/gu, "ssrf")
    .replace(/\bcross[\s-]+site[\s-]+request[\s-]+forgery\b/gu, "csrf")
    .replace(/\binsecure[\s-]+direct[\s-]+object[\s-]+references?\b/gu, "idor")
    .replace(/\bbroken[\s-]+object[\s-]+level[\s-]+authori[sz]ation\b/gu, "bola")
    .replace(/\bbroken[\s-]+function[\s-]+level[\s-]+authori[sz]ation\b/gu, "bfla")
    .replace(/\bjson[\s-]+web[\s-]+tokens?\b/gu, "jwt")
    .replace(/\bserver[\s-]+side[\s-]+template[\s-]+injection\b/gu, "ssti")
    .replace(/\b(?:http[\s-]+desync(?:hronization)?|request[\s-]+smuggling)\b/gu, "request-smuggling")
    .replace(/\bcache[\s-]+poisoning\b/gu, "cache-poisoning")
    .replace(/\bcache[\s-]+deception\b/gu, "cache-deception")
    .replace(/\brace[\s-]+conditions?\b/gu, "race-condition")
}

/** Archive matching is explicit term-group matching, not Reddit's query language. */
export function queryIssue(query: string): Option<string> {
  if (!query.trim() || query.length > 300 || queryGroups(query).length === 0)
    return Option("Supply searchable plain terms (at most 300 characters).")
  if (/["\u201c\u201d]/u.test(query))
    return Option("Archive search does not support quoted phrases. Use plain terms, or use an approved OAuth search.")
  if (
    /\b(?:author|subreddit|self|site|url|title|selftext|flair|nsfw|over18|is_self|score|num_comments):/iu.test(query) ||
    /\b(?:AND|OR|NOT)\b/u.test(query)
  )
    return Option(
      "Reddit field/boolean operators are not supported in archive search. Use plain terms and explicit subreddit parameters.",
    )
  return Option.none()
}

export function queryGroups(query: string): readonly { readonly name: string; readonly terms: readonly string[] }[] {
  const words: readonly string[] =
    canonicalText(query)
      .replace(/anti[ -]cheat/g, "anticheat")
      .replace(/kernel[ -]level/g, "kernel")
      .match(/[\p{L}\p{N}_+.-]+/gu) ?? []
  return words
    .filter((word, index) => /[\p{L}\p{N}]/u.test(word) && !STOP.includes(word) && words.indexOf(word) === index)
    .map((name) => ({ name, terms: ALIASES[name] ?? [name] }))
}

export function matchQuery(query: string, text: string): QueryMatch {
  const haystack = canonicalText(text)
  const groups = queryGroups(query)
  const contains = (terms: readonly string[]) =>
    terms.some((term) => {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "iu").test(haystack)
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
