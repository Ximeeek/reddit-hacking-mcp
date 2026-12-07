/* eslint-disable functype/prefer-either --
 * Same imperative-to-functional boundary as reddit-client.ts: each public method runs its
 * failure-producing region inside a `Try` and converts it to `Either<RedditError, T>`. The
 * `throw`s are local control flow captured by that `Try` and never escape the method.
 */
import type { Either } from "functype"
import { Option, Try } from "functype"

import type {
  ArchiveSearchMode,
  Page,
  PostComments,
  RedditApiCommentTreeData,
  RedditApiPostData,
  RedditApiRulesResponse,
  RedditApiSubredditResponse,
  RedditComment,
  RedditPost,
  RedditRule,
  RedditSubreddit,
  RedditUser,
} from "../types"
import { normalizeSubreddit, normalizeThingId, normalizeUsername } from "../utils/reddit-identifiers"
import { currentRequestContext } from "../utils/request-context"
import { ArchiveSearch, type ArchiveSearchPolicy } from "./archive-search"
import { archiveTimestampParam, archiveWindow, archiveWindowParams, windowedArchivePage } from "./archive-window"
import { ArcticRequestBudget, type ArcticRequestPolicy } from "./arctic-request"
import type { RedditError } from "./errors"
import { ApiError, classifyRedditError, HttpError, NotFoundError, ValidationError } from "./errors"
import { abortableWait } from "./oauth-request"
import {
  assertCommentContext,
  assertPostIdentity,
  parseCommentData,
  parseCommentTreeWithCoverage,
  parsePostData,
  parseRuleData,
  parseSubredditData,
  parseSubredditSearchData,
} from "./reddit-parsers"
import type { ResponseCache } from "./response-cache"
import { assertRequestedScope, assertSubredditScope, attributionNotice } from "./source-scope"

/**
 * Keyless read backend over the Arctic Shift archive (https://github.com/ArthurHeitmann/arctic_shift),
 * a free third-party Reddit archive. It is not Reddit's API:
 * - It sorts only by creation date, so there is no hot/top/rising ranking and no home feed.
 * - Scores and comment counts are captured at ingest and lag (often 0 or 1 on recent posts).
 * - Coverage can be incomplete, especially for comments on recent posts.
 * - Keyword search needs a subreddit or author; multireddits (`a+b`) are not supported.
 * Listings paginate backward with timestamp cursors. Keyword search uses opaque cursors
 * to preserve the ascending direction of its small, safer query pages.
 */
const BASE_URL = "https://arctic-shift.photon-reddit.com/api"
const MAX_LIMIT = 100
const MAX_COMMENT_TREE_LIMIT = 500
const ERROR_TEXT_MAX_LENGTH = 200
const CURSOR_PATTERN = /^\d{9,10}$/
// A 429 is rate limiting. A query timeout is a separate upstream failure whose internal
// cause is unknown. Both have bounded retries; keyword timeouts may recover by scanning.
export type ThrottleDelays = { readonly fallbackMs: number; readonly maxWaitMs: number }
const THROTTLE_DELAYS: ThrottleDelays = { fallbackMs: 3_000, maxWaitMs: 10_000 }

// How long to wait before the one retry: the header's reset time, capped; else the fallback.
export function throttleWaitMs(resetSeconds: Option<number>, delays: ThrottleDelays): number {
  return resetSeconds.fold(
    () => delays.fallbackMs,
    (seconds) => Math.min(seconds * 1000, delays.maxWaitMs),
  )
}

// The reset header rides on every response and only marks the next minute boundary, so it is
// advice for a real 429. A query timeout usually clears in seconds.
function throttleMessage(status: number, resetSeconds: Option<number>): string {
  if (status !== 429) {
    return "Arctic Shift returned a query timeout; its internal cause is unknown. Wait a few seconds and retry."
  }
  return resetSeconds.fold(
    () => "Arctic Shift's rate limit was reached. It is a free service; wait a minute and retry.",
    (seconds) => `Arctic Shift's rate limit was reached. It resets in ${seconds} seconds; retry after that.`,
  )
}

// X-RateLimit-Reset is whole seconds until the limit resets; absent or malformed means unknown.
function resetSecondsOf(headers: Headers): Option<number> {
  return Option(headers.get("x-ratelimit-reset"))
    .filter((raw) => raw.trim() !== "")
    .map(Number)
    .filter((value) => Number.isFinite(value) && value >= 0)
}

type ArcticResponse<T> = {
  // eslint-disable-next-line functype/prefer-option -- wire format: Arctic Shift returns literal null on error
  readonly data: T | null
  readonly error?: string
}

type ArcticSubreddit = RedditApiSubredditResponse["data"]

type ArcticUser = {
  readonly author: string
  readonly id?: string
  readonly _meta?: {
    readonly earliest_post_at?: number
    readonly earliest_comment_at?: number
    readonly post_karma?: number
    readonly comment_karma?: number
    readonly total_karma?: number
  }
}

type ArcticCommentNode = { readonly kind: string; readonly data: RedditApiCommentTreeData }

type ArcticRules = { readonly subreddit: string; readonly rules: RedditApiRulesResponse["rules"] }

function clampLimit(limit: number, max: number = MAX_LIMIT): number {
  return Math.min(Math.max(Math.trunc(limit), 1), max)
}

// Arctic Shift has no home feed and no multireddits; require exactly one named subreddit.
function singleSubreddit(subreddit: string): string {
  const name = normalizeSubreddit(subreddit)
  if (name === "") {
    throw new ValidationError(
      "The Arctic Shift archive has no home feed. Name a subreddit, or set REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET.",
    )
  }
  if (name.includes("+")) {
    throw new ValidationError(
      `The Arctic Shift archive does not support multireddits ("${name}"). Query one at a time.`,
    )
  }
  return name
}

// True for a cursor this client issued (a created_utc in seconds), false for e.g. an RSS fullname.
export function isArchiveCursor(after: string): boolean {
  return CURSOR_PATTERN.test(after) || /^aw1:/.test(after)
}

// Arctic's `after` accepts offsets from now, so Reddit's time filters map directly.
const TIME_FILTER_OFFSETS: Readonly<Record<string, string>> = {
  hour: "1hour",
  day: "1d",
  week: "7d",
  month: "30d",
  year: "365d",
}

function cursorParam(after?: string): Record<string, string> {
  if (after === undefined) return {}
  if (!isArchiveCursor(after)) {
    throw new ValidationError(
      `Invalid pagination cursor "${after}". In keyless mode, pass the \`after\` value from a previous keyless call.`,
    )
  }
  return { before: after }
}

// A full page means there may be more; the cursor is the oldest item's timestamp. Arctic's
// `before` is exclusive, so the next page starts just past it.
function pageOf<T extends { readonly createdUtc: number }>(items: readonly T[], limit: number): Page<T> {
  const last = items.at(-1)
  const after = items.length >= limit && last !== undefined ? { after: String(last.createdUtc) } : {}
  return { items, source: "arctic", ...after }
}

function withAttributionNotice<T extends { readonly author: string }>(page: Page<T>): Page<T> {
  const attribution = attributionNotice(page.items)
  return attribution.notice ? { ...page, notice: [page.notice, attribution.notice].filter(Boolean).join(" ") } : page
}

export class ArcticShiftClient {
  private readonly userAgent: string
  private readonly cache?: ResponseCache
  private readonly throttleDelays: ThrottleDelays
  private readonly archiveSearch: ArchiveSearch
  private readonly requestBudget: ArcticRequestBudget

  constructor(
    userAgent: string,
    cache?: ResponseCache,
    throttleDelays: ThrottleDelays = THROTTLE_DELAYS,
    searchPolicy: ArchiveSearchPolicy = {},
    requestPolicy: ArcticRequestPolicy = {},
  ) {
    this.userAgent = userAgent
    this.cache = cache
    this.throttleDelays = throttleDelays
    this.requestBudget = new ArcticRequestBudget(requestPolicy)
    this.archiveSearch = new ArchiveSearch(async (params, retryTimeout, budgetMs) => {
      const posts = await this.request<readonly RedditApiPostData[]>(
        "/posts/search",
        params,
        false,
        retryTimeout,
        budgetMs === undefined ? undefined : Date.now() + budgetMs,
      )
      if (!Array.isArray(posts)) throw new ApiError("Archive returned an invalid listing response.")
      const parsed = posts.map(parsePostData)
      assertRequestedScope(parsed, { subreddit: params.subreddit })
      return parsed
    }, searchPolicy)
  }

  // GET an Arctic Shift endpoint and return its `data`. Throws a typed RedditError on failure.
  private async request<T>(
    path: string,
    params: Record<string, string>,
    retried: boolean = false,
    retryTimeout: boolean = true,
    deadline?: number,
  ): Promise<T> {
    const context = currentRequestContext()
    return this.requestBudget.run(
      (signal, admittedDeadline) =>
        this.requestWithin<T>(path, params, retried, retryTimeout, signal, admittedDeadline),
      context?.signal,
      Math.min(deadline ?? Infinity, context?.deadline ?? Infinity),
    )
  }

  private async requestWithin<T>(
    path: string,
    params: Record<string, string>,
    retried: boolean,
    retryTimeout: boolean,
    signal: AbortSignal,
    deadline: number,
  ): Promise<T> {
    signal.throwIfAborted()
    if (Date.now() >= deadline) throw new ApiError("REQUEST_TIMEOUT: Archive time budget exhausted.")
    const url = `${BASE_URL}${path}?${new URLSearchParams(params)}`
    const cached = this.cache?.get(url)
    // Only successes are cached, so a cached entry never needs its rate-limit headers.
    const { status, body, resetSeconds } =
      cached !== undefined ? { ...cached, resetSeconds: Option.none<number>() } : await this.fetchBody(url, signal)

    signal.throwIfAborted()
    const decoded: unknown = Try(() => JSON.parse(body) as unknown).getOrElse(() => undefined)
    const envelope = decoded !== null && typeof decoded === "object" && !Array.isArray(decoded) ? decoded : undefined
    const error = envelope && "error" in envelope ? envelope.error : undefined
    if (status >= 200 && status < 300 && error !== undefined && typeof error !== "string")
      throw new ApiError("Archive returned an invalid error envelope.")
    // HTTP policy comes first: an unrecognized error body must not erase 429 retries
    // or the query-timeout signal used by bounded archive scan recovery.
    if (
      status < 200 ||
      status >= 300 ||
      error !== undefined ||
      (envelope && "data" in envelope && envelope.data === null)
    ) {
      const detail = Array.from(
        (typeof error === "string" ? error : body.trim() || `HTTP ${status}`)
          .slice(0, ERROR_TEXT_MAX_LENGTH * 2)
          .replace(/\s+/gu, " "),
      )
        .slice(0, ERROR_TEXT_MAX_LENGTH)
        .join("")
      const queryTimeout = [408, 422, 500, 502, 503, 504].includes(status) && /timeout|timed out/i.test(detail)
      if (queryTimeout && !retryTimeout) {
        throw new HttpError(status, `HTTP ${status}: ${detail}. ${throttleMessage(status, resetSeconds)}`)
      }
      if (status === 429 || queryTimeout) {
        if (!retried) {
          // Only a 429 uses the rate-limit reset. A query-timeout retry uses the
          // short fixed delay, not the unrelated next-minute boundary.
          const delay =
            status === 429
              ? throttleWaitMs(resetSeconds, this.throttleDelays)
              : Math.min(this.throttleDelays.fallbackMs, this.throttleDelays.maxWaitMs)
          if (Date.now() + delay >= deadline)
            throw new HttpError(status, `HTTP ${status}: ${detail}. Retry exceeds the search time budget.`)
          await abortableWait(delay, signal)
          return this.requestWithin<T>(path, params, true, retryTimeout, signal, deadline)
        }
        throw new HttpError(status, `HTTP ${status}: ${detail}. ${throttleMessage(status, resetSeconds)}`)
      }
      throw status >= 400
        ? new HttpError(status, `HTTP ${status}: Arctic Shift error: ${detail}`)
        : new ApiError(`Arctic Shift error: ${detail}`)
    }

    if (!envelope || !("data" in envelope)) throw new ApiError("Archive returned an invalid response envelope.")
    const json = envelope as ArcticResponse<T>
    if (!Array.isArray(json.data)) throw new ApiError("Archive returned a non-array source payload.")

    signal.throwIfAborted()
    if (Date.now() >= deadline) throw new ApiError("REQUEST_TIMEOUT: Archive time budget exhausted.")
    if (cached === undefined) this.cache?.set(url, body, status)
    return json.data
  }

  private async fetchBody(
    url: string,
    signal: AbortSignal,
  ): Promise<{ readonly status: number; readonly body: string; readonly resetSeconds: Option<number> }> {
    const { response, body } = await this.requestBudget.body(
      url,
      {
        headers: { "User-Agent": this.userAgent, Accept: "application/json" },
      },
      signal,
    )
    return { status: response.status, body, resetSeconds: resetSecondsOf(response.headers) }
  }

  async listSubredditPosts(
    subreddit: string,
    limit: number = 25,
    after?: string,
    range?: { readonly since: number; readonly until: number },
    timeFilter?: string,
    requestedSort: string = "new",
  ): Promise<Either<RedditError, Page<RedditPost>>> {
    const context = `Failed to list r/${subreddit} from the Arctic Shift archive`
    const attempt = await Try.async(async (): Promise<Page<RedditPost>> => {
      const size = clampLimit(limit)
      const window =
        timeFilter !== undefined
          ? archiveWindow(["top", "controversial"].includes(requestedSort) ? timeFilter : "all", after)
          : undefined
      const posts = await this.request<readonly RedditApiPostData[]>("/posts/search", {
        subreddit: singleSubreddit(subreddit),
        sort: "desc",
        limit: String(size),
        ...(window ? archiveWindowParams(window) : cursorParam(after)),
        ...(range !== undefined
          ? { after: archiveTimestampParam(range.since), before: after ?? archiveTimestampParam(range.until) }
          : {}),
      })
      const parsed = posts.map(parsePostData)
      assertRequestedScope(parsed, { subreddit })
      const page = window ? windowedArchivePage(parsed, size, window, requestedSort, timeFilter) : pageOf(parsed, size)
      return withAttributionNotice(page)
    })
    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async searchPosts(
    query: string,
    options: {
      readonly subreddit?: string
      readonly limit?: number
      readonly after?: string
      readonly timeFilter?: string
      readonly archiveMode?: ArchiveSearchMode
      readonly scanPages?: number
    } = {},
  ): Promise<Either<RedditError, Page<RedditPost>>> {
    const { subreddit, limit = 25, after, timeFilter } = options
    const since = timeFilter !== undefined ? TIME_FILTER_OFFSETS[timeFilter] : undefined
    const context = `Failed to search the Arctic Shift archive for: ${query}`
    const attempt = await Try.async(async (): Promise<Page<RedditPost>> => {
      if (subreddit === undefined) {
        throw new ValidationError(
          "Keyless search needs a subreddit: the Arctic Shift archive cannot search all of Reddit. Pass `subreddit`.",
        )
      }
      const size = clampLimit(limit)
      const name = singleSubreddit(subreddit)
      return this.archiveSearch.search(query, {
        subreddit: name,
        limit: size,
        after,
        since,
        archiveMode: options.archiveMode,
        scanPages: options.scanPages,
      })
    })
    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  // Subreddit search by name prefix (Arctic has no description search). Ordered by subscribers.
  async searchSubreddits(query: string, limit: number = 25): Promise<Either<RedditError, Page<RedditPost>>> {
    const context = `Failed to search subreddits in the Arctic Shift archive for: ${query}`
    const attempt = await Try.async(async (): Promise<Page<RedditPost>> => {
      const prefix = query.trim().replace(/^\/?r\//i, "")
      if (!/^[A-Za-z0-9_]+$/.test(prefix)) {
        throw new ValidationError(
          "Keyless subreddit search matches name prefixes only. Use one word of letters, digits, or underscores.",
        )
      }
      const subs = await this.request<readonly ArcticSubreddit[]>("/subreddits/search", {
        subreddit_prefix: prefix,
        limit: String(clampLimit(limit)),
      })
      return { items: subs.map(parseSubredditSearchData), source: "arctic" }
    })
    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async getPost(postId: string, subreddit?: string): Promise<Either<RedditError, RedditPost>> {
    const context = `Failed to get post ${postId} from the Arctic Shift archive`
    const attempt = await Try.async(async (): Promise<RedditPost> => {
      const post = await this.fetchPost(postId)
      assertPostIdentity(post, postId, subreddit)
      return post
    })
    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  private async fetchPost(postId: string): Promise<RedditPost> {
    if (/^t(?!3_)[0-9]+_/i.test(postId))
      throw new ValidationError("Post reads require a post ID (t3_), not another entity kind.")
    const posts = await this.request<readonly RedditApiPostData[]>("/posts/ids", { ids: normalizeThingId(postId) })
    const post = posts.at(0)
    if (post === undefined) {
      throw new NotFoundError(`Post ${postId} is not in the Arctic Shift archive`)
    }
    const parsed = parsePostData(post)
    assertPostIdentity(parsed, postId)
    return parsed
  }

  async getPostComments(
    postId: string,
    limit: number = 100,
    subreddit?: string,
  ): Promise<Either<RedditError, PostComments>> {
    const context = `Failed to get comments for post ${postId} from the Arctic Shift archive`
    const attempt = await Try.async(async () => {
      const post = await this.fetchPost(postId)
      assertPostIdentity(post, postId, subreddit)
      const tree = await this.request<readonly ArcticCommentNode[]>("/comments/tree", {
        link_id: `t3_${post.id}`,
        limit: String(clampLimit(limit, MAX_COMMENT_TREE_LIMIT)),
      })
      const parsed = parseCommentTreeWithCoverage(tree, post.title, {
        maxComments: clampLimit(limit, MAX_COMMENT_TREE_LIMIT),
      })
      assertCommentContext(parsed.comments, post.id, undefined, subreddit ?? post.subreddit)
      return { post, comments: parsed.comments, moreIds: parsed.moreIds, commentCoverage: parsed.coverage }
    })
    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  // Expand "load more" stubs by fetching the collapsed comments directly by id.
  async getComments(
    commentIds: readonly string[],
    linkId?: string,
  ): Promise<Either<RedditError, readonly RedditComment[]>> {
    const context = "Failed to expand comments from the Arctic Shift archive"
    const attempt = await Try.async(async (): Promise<readonly RedditComment[]> => {
      if (linkId !== undefined && /^t(?!3_)[0-9]+_/i.test(linkId))
        throw new ValidationError("Comment expansion requires a post ID (t3_), not another entity kind.")
      const requested = commentIds.map(normalizeThingId)
      if (linkId !== undefined) normalizeThingId(linkId)
      const comments = await this.request<readonly RedditApiCommentTreeData[]>("/comments/ids", {
        ids: commentIds.map((id) => normalizeThingId(id)).join(","),
      })
      const parsed = comments.map((comment) => parseCommentData(comment))
      if (linkId !== undefined) assertCommentContext(parsed, linkId, requested)
      return parsed
    })
    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  // Arctic keeps aggregate stats only: karma and first-seen activity. Account creation date and
  // mod/gold/employee flags are unknown, so createdUtc is the earliest archived post or comment.
  async getUser(username: string): Promise<Either<RedditError, RedditUser>> {
    const context = `Failed to get user ${username} from the Arctic Shift archive`
    const attempt = await Try.async(async (): Promise<RedditUser> => {
      const users = await this.request<readonly ArcticUser[]>("/users/search", { author: normalizeUsername(username) })
      const user = users.at(0)
      if (user === undefined) {
        throw new NotFoundError(`User ${username} is not in the Arctic Shift archive`)
      }
      if (typeof user.author !== "string" || user.author.toLowerCase() !== normalizeUsername(username).toLowerCase())
        throw new ApiError(
          `SOURCE_IDENTITY_MISMATCH: requested user ${username}; resolved user ${String(user.author)}.`,
        )
      const meta = user._meta ?? {}
      const linkKarma = meta.post_karma ?? 0
      const commentKarma = meta.comment_karma ?? 0
      const firstSeen: ReadonlyArray<number> = [meta.earliest_post_at, meta.earliest_comment_at].filter(
        (value): value is number => typeof value === "number",
      )
      return {
        name: user.author,
        id: user.id ?? "",
        commentKarma,
        linkKarma,
        totalKarma: meta.total_karma ?? linkKarma + commentKarma,
        isMod: false,
        isGold: false,
        isEmployee: false,
        createdUtc: firstSeen.length > 0 ? Math.min(...firstSeen) : 0,
        profileUrl: `https://reddit.com/user/${user.author}`,
      }
    })
    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async getUserPosts(
    username: string,
    limit: number = 25,
    after?: string,
    timeFilter?: string,
    requestedSort: string = "new",
  ): Promise<Either<RedditError, Page<RedditPost>>> {
    const context = `Failed to get posts for user ${username} from the Arctic Shift archive`
    const attempt = await Try.async(async (): Promise<Page<RedditPost>> => {
      const size = clampLimit(limit)
      const window =
        timeFilter !== undefined
          ? archiveWindow(["top", "controversial"].includes(requestedSort) ? timeFilter : "all", after)
          : undefined
      const posts = await this.request<readonly RedditApiPostData[]>("/posts/search", {
        author: normalizeUsername(username),
        sort: "desc",
        limit: String(size),
        ...(window ? archiveWindowParams(window) : cursorParam(after)),
      })
      const parsed = posts.map(parsePostData)
      assertRequestedScope(parsed, { username })
      const page = window ? windowedArchivePage(parsed, size, window, requestedSort, timeFilter) : pageOf(parsed, size)
      return withAttributionNotice(page)
    })
    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async getUserComments(
    username: string,
    limit: number = 25,
    after?: string,
    timeFilter?: string,
    requestedSort: string = "new",
  ): Promise<Either<RedditError, Page<RedditComment>>> {
    const context = `Failed to get comments for user ${username} from the Arctic Shift archive`
    const attempt = await Try.async(async (): Promise<Page<RedditComment>> => {
      const size = clampLimit(limit)
      const window =
        timeFilter !== undefined
          ? archiveWindow(["top", "controversial"].includes(requestedSort) ? timeFilter : "all", after)
          : undefined
      const comments = await this.request<readonly RedditApiCommentTreeData[]>("/comments/search", {
        author: normalizeUsername(username),
        sort: "desc",
        limit: String(size),
        ...(window ? archiveWindowParams(window) : cursorParam(after)),
      })
      const parsed = comments.map((comment) => parseCommentData(comment))
      assertRequestedScope(parsed, { username })
      const page = window ? windowedArchivePage(parsed, size, window, requestedSort, timeFilter) : pageOf(parsed, size)
      return withAttributionNotice(page)
    })
    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async getSubredditInfo(subreddit: string): Promise<Either<RedditError, RedditSubreddit>> {
    const context = `Failed to get r/${subreddit} from the Arctic Shift archive`
    const attempt = await Try.async(async (): Promise<RedditSubreddit> => {
      const subs = await this.request<readonly ArcticSubreddit[]>("/subreddits/search", {
        subreddit: singleSubreddit(subreddit),
      })
      const sub = subs.at(0)
      if (sub === undefined) {
        throw new NotFoundError(`r/${subreddit} is not in the Arctic Shift archive`)
      }
      assertSubredditScope(sub.display_name, subreddit)
      return parseSubredditData(sub)
    })
    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async getSubredditRules(subreddit: string): Promise<Either<RedditError, readonly RedditRule[]>> {
    const context = `Failed to get rules for r/${subreddit} from the Arctic Shift archive`
    const attempt = await Try.async(async (): Promise<readonly RedditRule[]> => {
      const entries = await this.request<readonly ArcticRules[]>("/subreddits/rules", {
        subreddits: singleSubreddit(subreddit),
      })
      const entry = entries.at(0)
      if (entry === undefined) {
        throw new NotFoundError(`No rules for r/${subreddit} in the Arctic Shift archive`)
      }
      assertSubredditScope(entry.subreddit, subreddit)
      return entry.rules.map(parseRuleData)
    })
    return attempt.toEither((error) => classifyRedditError(error, context))
  }
}
