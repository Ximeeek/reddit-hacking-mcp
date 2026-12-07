/* eslint-disable functype/prefer-either, functype/prefer-try, functype/prefer-list, functype/no-let, functype/no-imperative-loops, functype/no-array-mutation --
 * Bounded I/O orchestration, captured by ArcticShiftClient's Try/Either boundary:
 * preserve partial evidence, cursor progress and per-instance cooldown state.
 */
import { Option } from "functype"

import { matchQuery, queryIssue } from "../research/matching"
import type { ArchiveSearchMode, Page, RedditPost, SearchCoverage, SearchSourceError } from "../types"
import { currentRequestContext } from "../utils/request-context"
import { ApiError, HttpError, ValidationError } from "./errors"

export const MAX_ARCHIVE_SCAN_PAGES = 3
export const ARCHIVE_SEARCH_BUDGET_MS = 40_000
// Confirmed live: ascending, small keyword pages succeed where descending/large pages time out.
export const ARCHIVE_KEYWORD_PAGE_SIZE = 5
const PAGE_SIZE = 100
const MAX_COOLDOWNS = 128
const CURSOR = /^\d{9,10}$/u
const ASCENDING_CURSOR = /^as1:(\d{9,10}):(0|\d{9,10})$/u

function searchCursor(value?: string): { readonly after?: string; readonly before?: string } {
  if (value === undefined) return {}
  if (CURSOR.test(value)) return { before: value }
  const match = ASCENDING_CURSOR.exec(value)
  if (!match || (match[2] !== "0" && Number(match[1]) >= Number(match[2])))
    throw new ValidationError("Invalid archive search cursor. Pass the exact after value from a previous search call.")
  return { after: match[1]!, ...(match[2] !== "0" ? { before: match[2]! } : {}) }
}

function ascendingCursor(after: string, before?: string): string {
  return `as1:${after}:${before ?? "0"}`
}

export type ArchiveSearchPolicy = {
  readonly now?: () => number
}

type Reader = (
  params: Record<string, string>,
  retryTimeout: boolean,
  budgetMs?: number,
) => Promise<readonly RedditPost[]>
type Options = {
  readonly subreddit: string
  readonly limit: number
  readonly after?: string
  readonly since?: string
  readonly archiveMode?: ArchiveSearchMode
  readonly scanPages?: number
}

function timeoutCanFallBack(error: unknown): error is Error {
  return (
    error instanceof Error &&
    /timeout|timed out|aborted/iu.test(error.message) &&
    (!(error instanceof HttpError) || [408, 422, 500, 502, 503, 504].includes(error.status))
  )
}

function sourceError(error: unknown, now: number): SearchSourceError {
  return {
    message: error instanceof Error ? error.message : "Unexpected archive reader failure",
    occurredAt: new Date(now).toISOString(),
    ...(error instanceof HttpError ? { httpStatus: error.status } : {}),
  }
}

function assertRequestActive(): void {
  const context = currentRequestContext()
  context?.signal.throwIfAborted()
  if (context && Date.now() >= context.deadline)
    throw new ApiError("REQUEST_TIMEOUT: Archive search request time budget exhausted.")
}

/** Owns only search recovery policy; the archive client retains HTTP, caching and parsing. */
export class ArchiveSearch {
  private readonly now: () => number
  private readonly cooldowns = new Map<string, { readonly until: number; readonly error: SearchSourceError }>()

  constructor(
    private readonly read: Reader,
    policy: ArchiveSearchPolicy = {},
  ) {
    this.now = policy.now ?? Date.now
  }

  async search(query: string, options: Options): Promise<Page<RedditPost>> {
    assertRequestActive()
    const issue = queryIssue(query).orUndefined()
    if (issue) throw new ValidationError(issue)
    const mode = options.archiveMode ?? "auto"
    const maxPages = options.scanPages ?? 1
    if (!["auto", "scan"].includes(mode)) throw new ValidationError("archiveMode must be auto or scan.")
    if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > MAX_ARCHIVE_SCAN_PAGES)
      throw new ValidationError(`scanPages must be an integer from 1 to ${MAX_ARCHIVE_SCAN_PAGES}.`)
    const bounds = searchCursor(options.after)

    const started = this.now()
    // One expensive phrase must not disable unrelated, healthy searches in the same community.
    const key = `${options.subreddit.toLowerCase()}\0${query.trim().toLowerCase().normalize("NFKC").replace(/\s+/gu, " ")}`
    const params = {
      subreddit: options.subreddit,
      ...(options.since !== undefined ? { after: options.since } : {}),
    }
    const cooldown = this.cooldowns.get(key)
    let upstreamError = Option.none<SearchSourceError>()
    let fallbackReason: SearchCoverage["fallbackReason"]
    let cooldownUntil = Option.none<string>()

    if (mode === "auto") {
      if (cooldown && cooldown.until > started) {
        upstreamError = Option(cooldown.error)
        fallbackReason = "keyword_cooldown"
        cooldownUntil = Option(new Date(cooldown.until).toISOString())
      } else {
        this.cooldowns.delete(key)
        try {
          const keywordPageSize = Math.min(options.limit, ARCHIVE_KEYWORD_PAGE_SIZE)
          const raw = await this.read(
            {
              ...params,
              ...bounds,
              sort: "asc",
              query,
              limit: String(keywordPageSize),
            },
            // Retry one identical small query for documented database warm-up failures.
            true,
            Math.max(1, ARCHIVE_SEARCH_BUDGET_MS - (this.now() - started)),
          )
          assertRequestActive()
          if (raw.length > keywordPageSize || raw.some((post) => !CURSOR.test(String(post.createdUtc))))
            throw new ApiError("Archive returned an invalid keyword page.")
          const posts = [...raw].sort((a, b) => a.createdUtc - b.createdUtc || a.id.localeCompare(b.id))
          const last = posts.at(-1)
          if (last && bounds.after !== undefined && last.createdUtc <= Number(bounds.after))
            throw new ApiError("Archive returned a non-progressing keyword cursor.")
          const nextCursor =
            posts.length >= keywordPageSize && last
              ? ascendingCursor(String(last.createdUtc), bounds.before)
              : undefined
          return {
            items: posts,
            source: "arctic",
            ...(nextCursor ? { after: nextCursor } : {}),
            searchCoverage: {
              status: "ok",
              method: "archive_fulltext",
              order: "asc",
              keywordPageSize,
              requestedMode: mode,
              observedAt: new Date(started).toISOString(),
              pageBudget: maxPages,
              timeBudgetMs: ARCHIVE_SEARCH_BUDGET_MS,
              returnedPosts: posts.length,
              pages: 1,
              complete: false,
              exhausted: nextCursor === undefined,
              stopReason: "upstream_page",
              ...(nextCursor ? { nextCursor } : {}),
            },
          }
        } catch (error) {
          assertRequestActive()
          if (!timeoutCanFallBack(error)) throw error
          const failure = sourceError(error, this.now())
          upstreamError = Option(failure)
          fallbackReason = "keyword_timeout"
          const until = this.now() + 60_000
          if (this.cooldowns.size >= MAX_COOLDOWNS) {
            const oldest = this.cooldowns.keys().next().value
            if (oldest !== undefined) this.cooldowns.delete(oldest)
          }
          this.cooldowns.set(key, { until, error: failure })
          cooldownUntil = Option(new Date(until).toISOString())
        }
      }
    }

    const seen = new Set<string>()
    const hits: RedditPost[] = []
    // Preserve an ascending continuation even if its keyword request times out.
    // An initial fallback or a legacy timestamp cursor still scans newest first.
    const scanAscending = bounds.after !== undefined
    const scanOrder = scanAscending ? "asc" : "desc"
    let cursor = scanAscending ? bounds.after : bounds.before
    let pages = 0
    let oldestPostAt = Option.none<string>()
    let newestPostAt = Option.none<string>()
    let exhausted = false
    let scanError = Option.none<SearchSourceError>()
    let stopReason: SearchCoverage["stopReason"] = "page_limit"

    for (let page = 0; page < maxPages; page++) {
      assertRequestActive()
      if (this.now() - started >= ARCHIVE_SEARCH_BUDGET_MS) {
        stopReason = "time_budget"
        break
      }
      try {
        const raw = await this.read(
          {
            ...params,
            sort: scanOrder,
            limit: String(PAGE_SIZE),
            ...(cursor !== undefined ? { [scanAscending ? "after" : "before"]: cursor } : {}),
            ...(scanAscending && bounds.before !== undefined ? { before: bounds.before } : {}),
          },
          true,
          Math.max(1, ARCHIVE_SEARCH_BUDGET_MS - (this.now() - started)),
        )
        assertRequestActive()
        if (
          raw.length > PAGE_SIZE ||
          raw.some((post) => !Number.isSafeInteger(post.createdUtc) || post.createdUtc <= 0)
        )
          throw new ApiError("Archive returned an invalid listing page.")
        const posts = [...raw].sort((a, b) =>
          scanAscending
            ? a.createdUtc - b.createdUtc || a.id.localeCompare(b.id)
            : b.createdUtc - a.createdUtc || b.id.localeCompare(a.id),
        )
        const last = posts.at(-1)
        const next = last && posts.length >= PAGE_SIZE ? String(last.createdUtc) : undefined
        if (
          last &&
          cursor !== undefined &&
          (scanAscending ? last.createdUtc <= Number(cursor) : last.createdUtc >= Number(cursor))
        ) {
          cursor = undefined
          throw new ApiError("Archive returned a non-progressing pagination cursor.")
        }
        if (next !== undefined && !CURSOR.test(next)) {
          cursor = undefined
          throw new ApiError("Archive returned an invalid pagination cursor.")
        }
        pages++
        for (const post of posts) {
          if (seen.has(post.id)) continue
          seen.add(post.id)
          const date = new Date(post.createdUtc * 1000).toISOString()
          oldestPostAt = Option(
            oldestPostAt.fold(
              () => date,
              (oldest) => (date < oldest ? date : oldest),
            ),
          )
          newestPostAt = Option(
            newestPostAt.fold(
              () => date,
              (newest) => (date > newest ? date : newest),
            ),
          )
          if (matchQuery(query, `${post.title}\n${post.selftext ?? ""}`).exact) hits.push(post)
        }
        cursor = next
        exhausted = next === undefined
        if (hits.length >= options.limit) {
          stopReason = "result_limit"
          break
        }
        if (exhausted) {
          stopReason = "source_exhausted"
          break
        }
      } catch (error) {
        assertRequestActive()
        if (pages === 0) {
          const failure = upstreamError.orUndefined()
          if (!failure) throw error
          const message = `Keyword search failed: ${failure.message}. Bounded scan also failed: ${error instanceof Error ? error.message : "unknown failure"}`
          if (error instanceof HttpError) throw new HttpError(error.status, message)
          throw new ApiError(message)
        }
        scanError = Option(sourceError(error, this.now()))
        stopReason = "scan_error"
        break
      }
    }

    if (pages === 0)
      throw new ApiError(
        `No archive records were inspected before the search time budget expired.${upstreamError.fold(
          () => "",
          (error) => ` Keyword search failed: ${error.message}`,
        )}`,
      )
    assertRequestActive()
    const items = hits.slice(0, options.limit)
    if (hits.length > items.length) {
      cursor = String(items.at(-1)!.createdUtc)
      exhausted = false
    }
    const nextCursor = cursor !== undefined && scanAscending ? ascendingCursor(cursor, bounds.before) : cursor
    const coverage: SearchCoverage = {
      status: !upstreamError.isEmpty || !scanError.isEmpty ? "degraded" : "sampled",
      method: "bounded_archive_scan",
      order: scanOrder,
      requestedMode: mode,
      observedAt: new Date(started).toISOString(),
      pageBudget: maxPages,
      timeBudgetMs: ARCHIVE_SEARCH_BUDGET_MS,
      scannedPosts: seen.size,
      matchedPosts: hits.length,
      returnedPosts: items.length,
      pages,
      complete: false,
      exhausted,
      stopReason,
      ...(nextCursor ? { nextCursor } : {}),
      oldestPostAt: oldestPostAt.orUndefined(),
      newestPostAt: newestPostAt.orUndefined(),
      upstreamError: upstreamError.orUndefined(),
      scanError: scanError.orUndefined(),
      ...(fallbackReason ? { fallbackReason } : {}),
      cooldownUntil: cooldownUntil.orUndefined(),
    }
    return {
      items,
      source: "arctic",
      ...(nextCursor ? { after: nextCursor } : {}),
      searchCoverage: coverage,
      notice: `${!upstreamError.isEmpty ? "Keyword search unavailable; bounded scan " : "Explicit bounded scan "}inspected ${seen.size} archived posts across ${pages} page(s), found ${hits.length} matching posts, returned ${items.length}. This is not an exhaustive search. Titles and post bodies only; linked articles and comments are not searched. Timestamp cursors can miss posts sharing a boundary timestamp.${scanError.fold(
        () => "",
        (error) => ` Scan interrupted: ${error.message}`,
      )}`,
    }
  }
}
