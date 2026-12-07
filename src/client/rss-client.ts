/* eslint-disable functype/prefer-either, functype/prefer-option, functype/prefer-list, functype/no-let, functype/no-imperative-loops, functype/no-array-mutation --
 * RSS parsing and bounded fetch/stream/cache management are imperative host boundaries.
 * Throws are captured by fetchSubredditPosts' Try and converted to typed Either errors.
 * Mutable counters, reader handles and chunk buffers avoid copying unbounded intermediate data.
 */
import { decodeHTML } from "entities"
import { XMLParser, XMLValidator } from "fast-xml-parser"
import type { Either } from "functype"
import { Option, Try } from "functype"

import type { Page, RedditPost } from "../types"
import { normalizeSubreddit } from "../utils/reddit-identifiers"
import { currentRequestContext } from "../utils/request-context"
import type { RedditError } from "./errors"
import { ApiError, classifyRedditError, HttpError, ValidationError } from "./errors"

type AtomContent = string | { readonly "#text"?: string; readonly "@_type"?: string }

type AtomEntry = {
  readonly author?: { readonly name?: string; readonly uri?: string }
  readonly category?: { readonly "@_term"?: string; readonly "@_label"?: string }
  readonly content?: AtomContent
  readonly id?: string
  readonly link?: { readonly "@_href"?: string }
  readonly updated?: string
  readonly published?: string
  readonly title?: AtomContent
}

function contentText(content: AtomContent | undefined): string {
  if (content === undefined) return ""
  if (typeof content === "string") return content
  return content["#text"] ?? ""
}

type AtomFeed = {
  readonly feed?: { readonly entry?: AtomEntry | readonly AtomEntry[] } | string
}

// Decode each XML text/attribute exactly once. The parser's default decoder only
// covers XML's five named entities, leaving numeric/HTML5 entities in feed titles.
const parser = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true,
  parseTagValue: false,
  processEntities: false,
  tagValueProcessor: (_name, value) => decodeHTML(value),
  attributeValueProcessor: (_name, value) => decodeHTML(value),
})

function atomTitle(title: AtomContent | undefined): string {
  if (typeof title === "string") return title
  if (!title || typeof title["#text"] !== "string") throw new ApiError("RSS entry has no textual title.")
  const kind = title["@_type"] ?? "text"
  if (kind === "text") return title["#text"]
  if (kind === "html") return decodeHTML(title["#text"].replace(/<[^>]*>/gu, ""))
  throw new ApiError(`RSS entry title type "${kind}" is unsupported.`)
}

export function parseAtomFeed(xml: string): readonly AtomEntry[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new ApiError("RSS feed is not valid, supported Atom XML.")
  }
  const parsed: unknown = parser.parse(xml)
  if (parsed === null || typeof parsed !== "object" || !Object.hasOwn(parsed, "feed"))
    throw new ApiError("RSS response is not an Atom feed.")
  const result = parsed as AtomFeed
  if (typeof result.feed === "string") {
    if (result.feed.trim() !== "") throw new ApiError("RSS feed has an invalid text-only body.")
    return []
  }
  const entries = result.feed?.entry
  if (!entries) return []
  return (Array.isArray(entries) ? entries : [entries]) as readonly AtomEntry[]
}

function httpUrl(value: unknown, field: string): URL {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value))
    throw new ApiError(`RSS ${field} is not an HTTP(S) URL.`)
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new ApiError(`RSS ${field} is not a valid URL.`)
  }
  if (url.username || url.password || !["http:", "https:"].includes(url.protocol)) {
    throw new ApiError(`RSS ${field} has unsupported URL credentials or scheme.`)
  }
  return url
}

function redditIdentity(url: URL): { readonly postId: string; readonly subreddit?: string } | undefined {
  if (url.hostname !== "reddit.com" && !url.hostname.endsWith(".reddit.com")) return undefined
  const scoped = url.pathname.match(/^\/r\/([A-Za-z0-9_]+)\/comments\/([a-z0-9]{1,13})(?:\/|$)/i)
  if (scoped) return { postId: scoped[2]!.toLowerCase(), subreddit: scoped[1]!.toLowerCase() }
  const unscoped = url.pathname.match(/^\/(?:user\/[^/]+\/)?comments\/([a-z0-9]{1,13})(?:\/|$)/i)
  return unscoped ? { postId: unscoped[1]!.toLowerCase() } : undefined
}

function extractLinkUrl(contentHtml: string): Option<string> {
  const match = contentHtml.match(/<a\b[^>]*\bhref\s*=\s*(["'])([^"'<>]*)\1[^>]*>\s*\[link\]\s*<\/a>/is)
  return Option(match?.[2])
    .filter((href) => href !== "")
    .map(decodeHTML)
}

function extractSelfText(contentHtml: string): string {
  const match = contentHtml.match(/<!-- SC_OFF -->(.*?)<!-- SC_ON -->/s)
  return match ? decodeHTML(match[1]!.replace(/<[^>]+>/g, "")).trim() : ""
}

export function atomEntryToRedditPost(value: unknown): RedditPost {
  const entry = value as AtomEntry | null
  if (
    entry === null ||
    typeof entry !== "object" ||
    typeof entry.id !== "string" ||
    !/^t3_[a-z0-9]{1,13}$/i.test(entry.id)
  ) {
    throw new ApiError("RSS entry has an invalid Reddit post fullname.")
  }
  const postId = entry.id.slice(3).toLowerCase()
  const permalink = httpUrl(entry.link?.["@_href"], "permalink")
  const identity = redditIdentity(permalink)
  if (identity?.postId !== postId) throw new ApiError(`RSS permalink does not identify requested post ${postId}.`)
  const subreddit = entry.category?.["@_term"]
  if (typeof subreddit !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_]{1,22}$/.test(subreddit)) {
    throw new ApiError("RSS entry has an invalid subreddit.")
  }
  if (identity.subreddit && identity.subreddit !== subreddit.toLowerCase()) {
    throw new ApiError(`RSS permalink community does not match entry community ${subreddit}.`)
  }
  const date = entry.published ?? entry.updated
  const createdUtc = typeof date === "string" ? Date.parse(date) / 1000 : NaN
  if (!Number.isFinite(createdUtc) || createdUtc < 0 || !/^\d{4}-\d\d-\d\dT.+(?:Z|[+-]\d\d:\d\d)$/i.test(date ?? "")) {
    throw new ApiError("RSS entry has an invalid publication date.")
  }
  const title = atomTitle(entry.title)
  const contentHtml = contentText(entry.content)
  const externalUrl = extractLinkUrl(contentHtml).filter((href) => {
    const target = redditIdentity(httpUrl(href, "content link"))
    return target?.postId !== postId
  })
  return {
    id: postId,
    title,
    author: (entry.author?.name ?? "").replace(/^\/u\//, ""),
    subreddit,
    selftext: extractSelfText(contentHtml),
    url: externalUrl.getOrElse(() => permalink.href),
    score: null,
    upvoteRatio: null,
    numComments: null,
    createdUtc: Math.floor(createdUtc),
    over18: false,
    edited: false,
    isSelf: externalUrl.isNone(),
    permalink: `${permalink.pathname}${permalink.search}${permalink.hash}`,
  }
}

type CacheEntry = { readonly page: Page<RedditPost>; readonly expiresAt: number; readonly bytes: number }

export type RssClientOptions = {
  readonly timeoutMs?: number
  readonly maxPending?: number
  readonly maxResponseBytes?: number
  readonly maxCacheEntries?: number
  readonly maxCacheBytes?: number
  readonly cacheTtlMs?: number
}

const DEFAULT_OPTIONS = {
  timeoutMs: 15_000,
  maxPending: 32,
  maxResponseBytes: 4_000_000,
  maxCacheEntries: 128,
  maxCacheBytes: 8_000_000,
  cacheTtlMs: 60_000,
} as const

/** Bounded RSS reads. Deadlines include fetch and streamed body; RSS retries are deliberately zero. */
export class RssClient {
  private readonly cache = new Map<string, CacheEntry>()
  private readonly options: Required<RssClientOptions>
  private cacheBytes = 0
  private pending = 0

  constructor(
    private readonly userAgent: string,
    options: RssClientOptions = {},
  ) {
    this.options = { ...DEFAULT_OPTIONS, ...options }
    for (const [name, value] of Object.entries(this.options)) {
      if (!Number.isSafeInteger(value) || value < (name === "cacheTtlMs" ? 0 : 1)) {
        throw new ValidationError(
          `Invalid RSS ${name}; expected a ${name === "cacheTtlMs" ? "nonnegative" : "positive"} integer.`,
        )
      }
    }
  }

  private removeCache(key: string): void {
    const entry = this.cache.get(key)
    if (entry) this.cacheBytes -= entry.bytes
    this.cache.delete(key)
  }

  private purgeCache(): void {
    const now = Date.now()
    for (const [key, entry] of this.cache) if (entry.expiresAt <= now) this.removeCache(key)
  }

  private cachePage(key: string, page: Page<RedditPost>): void {
    const bytes = Buffer.byteLength(key) + Buffer.byteLength(JSON.stringify(page))
    if (this.options.cacheTtlMs === 0 || bytes > this.options.maxCacheBytes) return
    this.removeCache(key)
    while (this.cache.size >= this.options.maxCacheEntries || this.cacheBytes + bytes > this.options.maxCacheBytes) {
      const oldest = this.cache.keys().next().value as string | undefined
      if (oldest === undefined) break
      this.removeCache(oldest)
    }
    this.cache.set(key, { page, bytes, expiresAt: Date.now() + this.options.cacheTtlMs })
    this.cacheBytes += bytes
  }

  private async fetchXml(url: string, signal?: AbortSignal): Promise<string> {
    const context = currentRequestContext()
    const deadline = Math.min(Date.now() + this.options.timeoutMs, context?.deadline ?? Infinity)
    if (deadline <= Date.now()) throw new ApiError("RSS request deadline exceeded.")
    if (signal?.aborted) throw new ApiError("RSS request cancelled.")
    if (this.pending >= this.options.maxPending)
      throw new HttpError(503, "CLIENT_BUSY: RSS pending request limit reached; retry after current reads finish.")
    this.pending++
    const controller = new AbortController()
    let rejectAbort: ((reason: Error) => void) | undefined
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    const abort = (reason: string) => {
      const error = new ApiError(reason)
      controller.abort(error)
      rejectAbort?.(error)
      void reader?.cancel(error).catch(() => {})
    }
    const cancelled = () => abort("RSS request cancelled.")
    const abortPromise = new Promise<never>((_resolve, reject) => {
      rejectAbort = reject
    })
    signal?.addEventListener("abort", cancelled, { once: true })
    const timer = setTimeout(
      () => abort(`RSS request deadline exceeded (${this.options.timeoutMs} ms).`),
      Math.max(0, deadline - Date.now()),
    )
    try {
      return await Promise.race([
        abortPromise,
        (async () => {
          const response = await fetch(url, {
            headers: { "User-Agent": this.userAgent },
            signal: controller.signal,
            redirect: "error",
          })
          if (controller.signal.aborted) {
            void response.body?.cancel(controller.signal.reason).catch(() => {})
            throw controller.signal.reason
          }
          if (!response.ok) {
            void response.body?.cancel().catch(() => {})
            if (response.status === 429)
              throw new HttpError(
                429,
                "RSS rate limit exceeded (~1 req/min for unauthenticated feeds). Try again shortly.",
              )
            throw new HttpError(response.status, `RSS feed request failed: ${response.status} ${response.statusText}`)
          }
          const responseHeaders = Reflect.get(response, "headers") as Headers | undefined
          const declared = Number(responseHeaders?.get("content-length"))
          if (Number.isFinite(declared) && declared > this.options.maxResponseBytes) {
            void response.body?.cancel().catch(() => {})
            throw new ApiError("RSS response exceeds the body byte limit.")
          }
          if (!response.body) {
            const text = await response.text()
            if (Buffer.byteLength(text) > this.options.maxResponseBytes)
              throw new ApiError("RSS response exceeds the body byte limit.")
            return text
          }
          reader = response.body.getReader()
          const chunks: Uint8Array[] = []
          let length = 0
          try {
            // The reader may be cancelled externally while its read promise is pending.
            // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
            while (!controller.signal.aborted) {
              const { done, value } = await reader.read()
              if (done) break
              length += value.byteLength
              if (length > this.options.maxResponseBytes) {
                void reader.cancel().catch(() => {})
                throw new ApiError("RSS response exceeds the body byte limit.")
              }
              chunks.push(value)
            }
          } finally {
            reader.releaseLock()
          }
          controller.signal.throwIfAborted()
          return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, length))
        })(),
      ])
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener("abort", cancelled)
      this.pending--
    }
  }

  async fetchSubredditPosts(
    subreddit: string,
    sort: string,
    timeFilter?: string,
    limit?: number,
    after?: string,
    signal?: AbortSignal,
  ): Promise<Either<RedditError, Page<RedditPost>>> {
    const context = currentRequestContext()
    const signals = [signal, context?.signal].filter((value): value is AbortSignal => value !== undefined)
    signal = signals.length ? AbortSignal.any(signals) : undefined
    const attempt = await Try.async(async (): Promise<Page<RedditPost>> => {
      const sub = normalizeSubreddit(subreddit)
      if (!["hot", "new", "rising", "top", "controversial"].includes(sort))
        throw new ValidationError("Invalid RSS sort.")
      const cap = limit ?? 25
      if (!Number.isSafeInteger(cap) || cap < 1 || cap > 100)
        throw new ValidationError("RSS limit must be an integer from 1 to 100.")
      if (after !== undefined && !/^t3_[a-z0-9]{1,13}$/i.test(after))
        throw new ValidationError("Invalid RSS cursor; expected a t3_ post fullname.")
      const basePath = sub === "" ? "" : `/r/${sub}`
      const sortPath = sort === "hot" ? "" : `/${sort}`
      const params = new URLSearchParams()
      if (timeFilter && (sort === "top" || sort === "controversial")) params.set("t", timeFilter)
      if (limit !== undefined) params.set("limit", String(cap))
      if (after !== undefined) params.set("after", after)
      const url = `https://www.reddit.com${basePath}${sortPath}/.rss${params.size > 0 ? `?${params}` : ""}`
      this.purgeCache()
      if (signal?.aborted) throw new ApiError("RSS request cancelled.")
      const cached = this.cache.get(url)
      if (cached) {
        this.cache.delete(url)
        this.cache.set(url, cached)
        return cached.page
      }
      const xml = await this.fetchXml(url, signal)
      const allItems = parseAtomFeed(xml).map(atomEntryToRedditPost)
      const communities = sub.toLowerCase().split("+")
      if (sub !== "" && allItems.some((item) => !communities.includes(item.subreddit.toLowerCase()))) {
        throw new ApiError(`RSS response community does not match requested scope ${sub}.`)
      }
      if (new Set(allItems.map((item) => item.id)).size !== allItems.length)
        throw new ApiError("RSS feed contains duplicate post identities.")
      const items = allItems.slice(0, cap)
      const fullPage = items.length === cap
      const afterCursor = fullPage ? `t3_${items[items.length - 1]!.id}` : undefined
      const page: Page<RedditPost> = {
        items,
        source: "rss",
        ...(afterCursor ? { after: afterCursor } : {}),
        notice: fullPage
          ? "The bounded RSS feed reached the requested item count. Continuation is available but may be empty; source exhaustion is unknown."
          : "This is a bounded RSS feed snapshot; an empty or short feed does not establish absence or exhaustion across Reddit.",
      }
      signal?.throwIfAborted()
      this.cachePage(url, page)
      return page
    })
    return attempt.toEither((error) => classifyRedditError(error, "RSS fetch"))
  }
}
