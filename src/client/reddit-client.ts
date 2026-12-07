/* eslint-disable functype/prefer-either --
 * This module is the imperative-to-functional boundary for the Reddit HTTP client.
 * Each public method runs its failure-producing region inside a `Try` and converts the
 * result to `Either<RedditError, T>` via the total `classifyRedditError`. Because the body
 * of `Try.async(() => Promise<T>)` can only signal failure by throwing, the `throw`s here
 * (HTTP/validation/domain errors, and the validateWriteAccess/checkDuplicateContent helpers
 * they call) are local control-flow captured by that `Try` — they never escape the method
 * boundary. prefer-either's "return Either.left" suggestion does not apply inside a Try body.
 */
import crypto from "crypto"
import type { Either } from "functype"
import { Left, Option, Right, Try } from "functype"

import { LocalArchive } from "../local-archive"
import type {
  ArchiveSearchMode,
  BotDisclosureConfig,
  ContentRecord,
  Page,
  PostComments,
  RedditApiCommentResponse,
  RedditApiCommentTreeData,
  RedditApiEditResponse,
  RedditApiInfoResponse,
  RedditApiLinkFlairResponse,
  RedditApiListingResponse,
  RedditApiMeResponse,
  RedditApiMoreChildrenResponse,
  RedditApiPopularSubredditsResponse,
  RedditApiPostCommentsResponse,
  RedditApiPostData,
  RedditApiRulesResponse,
  RedditApiSubmitResponse,
  RedditApiSubredditResponse,
  RedditApiUserResponse,
  RedditAuthMode,
  RedditClientConfig,
  RedditComment,
  RedditFlair,
  RedditPost,
  RedditRule,
  RedditSubreddit,
  RedditUser,
  RetryConfig,
  SafeModeConfig,
  UserContent,
} from "../types"
import { normalizeFullname, normalizeSubreddit, normalizeThingId, normalizeUsername } from "../utils/reddit-identifiers"
import { currentRequestContext, runWithRequestContext } from "../utils/request-context"
import { ArcticShiftClient, isArchiveCursor } from "./arctic-shift-client"
import type { RedditError } from "./errors"
import {
  ApiError,
  classifyRedditError,
  HttpError,
  isRedditError,
  NotAuthenticatedError,
  NotFoundError,
  ValidationError,
} from "./errors"
import { abortableWait, OAuthRequestBudget } from "./oauth-request"
import {
  assertCommentContext,
  assertPostIdentity,
  parseCommentData,
  parseCommentTreeWithCoverage,
  parsePostData,
  parseRuleData,
  parseSubredditData,
  parseSubredditSearchData,
  parseUserSearchData,
} from "./reddit-parsers"
import { ResponseCache } from "./response-cache"
import { RssClient } from "./rss-client"
import { assertRequestedScope, assertSubredditScope, attributionNotice } from "./source-scope"

// Extract Reddit's pagination cursors from a listing's `data`. Reddit returns `after`/`before`
// as a fullname string or null; we surface only present string cursors (no undefined keys, so
// this is safe under exactOptionalPropertyTypes).
function listingCursor(data: { readonly [key: string]: unknown }): Pick<Page<unknown>, "after" | "before"> {
  const after = typeof data.after === "string" ? { after: data.after } : {}
  const before = typeof data.before === "string" ? { before: data.before } : {}
  return { ...after, ...before }
}

// Listings are newest-first; safe keyword queries are oldest-first. Report the actual order.
function withIgnoredSortNotice<T>(page: Page<T>, sort?: string): Page<T> {
  const oldestFirst = page.searchCoverage?.order === "asc"
  if (sort === undefined || (sort === "new" && !oldestFirst)) return page
  return {
    ...page,
    notice: [
      page.notice,
      `Archive results are ${oldestFirst ? "oldest-first" : "newest-first"}; sort="${sort}" was ignored.`,
    ]
      .filter(Boolean)
      .join(" "),
  }
}

export class RedditClient {
  private readonly clientId: string
  private readonly clientSecret: string
  private readonly userAgent: string
  private readonly username?: string
  private readonly password?: string
  private readonly baseUrl: string
  private readonly authMode: RedditAuthMode
  private readonly hasCredentials: boolean
  private readonly providedAccessToken?: string
  private readonly safeMode: SafeModeConfig
  private readonly botDisclosure: BotDisclosureConfig
  private readonly cache?: ResponseCache
  private readonly retry: RetryConfig
  private readonly rssClient: RssClient
  private readonly arctic: ArcticShiftClient
  private readonly localArchive?: LocalArchive
  readonly localSearch: boolean
  // No OAuth credentials: reads go to RSS (ranked listings) and the Arctic Shift archive.
  readonly keyless: boolean

  // Mutable state — inherent to a stateful HTTP client with token refresh

  private readonly requestBudget: OAuthRequestBudget

  private readonly authenticationBudget: OAuthRequestBudget

  private authenticationInFlight?: {
    readonly promise: Promise<Either<Error, void>>
    readonly controller: AbortController
    subscribers: number
  }

  private accessToken?: string

  private tokenExpiry: number = 0

  private authenticated: boolean = false

  private lastWriteTime: number = 0

  private recentContentRecords: ReadonlyArray<ContentRecord> = []

  constructor(config: RedditClientConfig) {
    this.clientId = config.clientId
    this.clientSecret = config.clientSecret
    this.userAgent = config.userAgent
    this.username = config.username
    this.password = config.password
    this.authMode = config.authMode ?? "auto"
    const suppliedToken = config.accessToken?.trim()
    this.providedAccessToken = suppliedToken === "" ? undefined : suppliedToken
    this.hasCredentials = Boolean(this.clientId && this.clientSecret) || this.providedAccessToken !== undefined
    this.baseUrl = this.determineBaseUrl()
    if (this.providedAccessToken && this.authMode !== "anonymous") {
      this.accessToken = this.providedAccessToken
      this.tokenExpiry = Number.POSITIVE_INFINITY
      this.authenticated = true
    }

    this.safeMode = config.safeMode ?? {
      enabled: false,
      mode: "off",
      writeDelayMs: 0,
      duplicateCheck: false,
      maxRecentHashes: 10,
    }

    this.botDisclosure = config.botDisclosure ?? { enabled: false, footer: "" }

    this.cache = config.cache?.enabled === true ? new ResponseCache({ maxBytes: config.cache.maxBytes }) : undefined

    this.retry = config.retry ?? { maxRetries: 3, baseDelayMs: 1000, maxDelayMs: 60000 }
    if (
      !Number.isSafeInteger(this.retry.maxRetries) ||
      this.retry.maxRetries < 0 ||
      this.retry.maxRetries > 10 ||
      !Number.isFinite(this.retry.baseDelayMs) ||
      this.retry.baseDelayMs < 0 ||
      !Number.isFinite(this.retry.maxDelayMs) ||
      this.retry.maxDelayMs < 0
    )
      throw new ValidationError("Invalid OAuth retry budget.")
    this.requestBudget = new OAuthRequestBudget(config.requestPolicy)
    this.authenticationBudget = new OAuthRequestBudget({ ...config.requestPolicy, maxPending: 1 })
    this.keyless = this.authMode === "anonymous" || (this.authMode === "auto" && !this.hasCredentials)
    if (config.localArchiveDb !== undefined && !this.keyless)
      throw new ValidationError("Local post search requires keyless/anonymous mode, not authenticated OAuth.")
    this.localSearch = config.localArchiveDb !== undefined
    this.localArchive =
      config.localArchiveDb !== undefined ? new LocalArchive(config.localArchiveDb, { readOnly: true }) : undefined
    this.rssClient = new RssClient(this.userAgent)
    this.arctic = new ArcticShiftClient(this.userAgent, this.cache)
  }

  closeLocalArchive(): void {
    this.localArchive?.close()
  }

  getReadBackendStatus() {
    return {
      postSearchBackend: this.localArchive
        ? ("local_sqlite" as const)
        : this.keyless
          ? ("arctic_shift" as const)
          : ("reddit_oauth" as const),
      remoteReadBackend: this.keyless ? ("rss_and_arctic_shift" as const) : ("reddit_oauth" as const),
      localIndex: this.localArchive?.stats() ?? null,
    }
  }

  private determineBaseUrl(): string {
    switch (this.authMode) {
      case "authenticated":
        return "https://oauth.reddit.com"
      case "anonymous":
        return "https://www.reddit.com"
      case "auto":
        return this.hasCredentials ? "https://oauth.reddit.com" : "https://www.reddit.com"
    }
  }

  // Low-level HTTP boundary. Returns Either<Error, Response>: a Right even for non-ok HTTP
  // statuses (callers inspect response.ok); only thrown failures (network, auth) become Left.
  private async makeRequest(path: string, options: RequestInit = {}): Promise<Either<Error, Response>> {
    const attempt = await Try.async(() =>
      this.requestBudget.run(async (signal, deadline): Promise<Response> => {
        const url = `${this.baseUrl}${path}`
        const method = (options.method ?? "GET").toUpperCase()
        const cacheable = this.cache !== undefined && method === "GET"

        if (cacheable) {
          const cached = this.cache!.get(url)
          if (cached !== undefined) {
            return new Response(cached.body, { status: cached.status })
          }
        }

        const requiresAuth = this.authMode === "authenticated" || (this.authMode === "auto" && this.hasCredentials)

        if (requiresAuth && (Date.now() >= this.tokenExpiry || !this.authenticated)) {
          const authResult = await this.authenticate(signal)
          authResult.orThrow((e) => e)
        }

        const headers: Record<string, string> = {
          "User-Agent": this.userAgent,

          ...(options.headers as Record<string, string> | undefined),
        }

        if (requiresAuth && this.accessToken !== undefined) {
          headers["Authorization"] = `Bearer ${this.accessToken}`
        }

        const rejectedToken = this.accessToken
        const first = await this.fetchWithRetry(url, options, headers, path, 0, signal, deadline)
        if (first.status === 401 && this.providedAccessToken !== undefined) {
          this.authenticated = false
          this.tokenExpiry = 0
        }

        // 401 once-off re-auth, then retry the request (which itself honors 429 backoff).
        const response =
          first.status === 401 && requiresAuth && this.providedAccessToken === undefined
            ? await this.fetchWithRetry(
                url,
                options,
                { ...headers, Authorization: await this.reauthorize(rejectedToken, signal) },
                path,
                0,
                signal,
                deadline,
              )
            : first

        // Cache successful read responses and return a fresh, readable Response.
        // (A fetch Response body can only be consumed once, so we re-wrap the text.)
        if (cacheable && response.ok) {
          const text = await response.text()
          signal.throwIfAborted()
          this.cache!.set(url, text, response.status)
          return new Response(text, { status: response.status })
        }

        return response
      }, options.signal ?? undefined),
    )

    return attempt.toEither((error) => error)
  }

  async authenticate(
    callerSignal: AbortSignal | undefined = currentRequestContext()?.signal,
  ): Promise<Either<Error, void>> {
    if (callerSignal?.aborted) return Left(callerSignal.reason as Error)
    if (!this.authenticationInFlight) {
      const controller = new AbortController()
      const root = {
        controller,
        subscribers: 0,
        promise: runWithRequestContext(
          { signal: controller.signal, deadline: Date.now() + this.authenticationBudget.timeoutMs },
          () => this.authenticateOnce(),
        ),
      }
      this.authenticationInFlight = root
      void root.promise.finally(() => {
        if (this.authenticationInFlight === root) this.authenticationInFlight = undefined
      })
    }
    const shared = this.authenticationInFlight
    shared.subscribers++
    const cancellation: { callback?: () => void } = {}
    try {
      if (!callerSignal) return await shared.promise
      return await Promise.race([
        shared.promise,
        new Promise<Either<Error, void>>((resolve) => {
          cancellation.callback = () => resolve(Left(callerSignal.reason as Error))
          callerSignal.addEventListener("abort", cancellation.callback, { once: true })
          if (callerSignal.aborted) cancellation.callback()
        }),
      ])
    } finally {
      if (cancellation.callback) callerSignal?.removeEventListener("abort", cancellation.callback)
      shared.subscribers--
      if (!shared.subscribers && this.authenticationInFlight === shared && callerSignal?.aborted) {
        this.authenticationInFlight = undefined
        shared.controller.abort(callerSignal.reason)
      }
    }
  }

  private async authenticateOnce(): Promise<Either<Error, void>> {
    if (this.authMode === "anonymous") {
      this.authenticated = false
      return Right(undefined as void)
    }

    if (this.authMode === "authenticated" && !this.hasCredentials) {
      return Left(new Error("Authenticated mode requires REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET"))
    }

    if (this.authMode === "auto" && !this.hasCredentials) {
      this.authenticated = false
      return Right(undefined as void)
    }

    const attempt = await Try.async(() =>
      this.authenticationBudget.run(async (signal): Promise<void> => {
        const now = Date.now()
        if (this.accessToken !== undefined && now < this.tokenExpiry) {
          return
        }
        if (this.providedAccessToken !== undefined)
          throw new NotAuthenticatedError("The supplied static OAuth token was rejected; replace REDDIT_ACCESS_TOKEN.")

        this.accessToken = undefined
        this.tokenExpiry = 0
        this.authenticated = false
        const authUrl = "https://www.reddit.com/api/v1/access_token"
        const authData = new URLSearchParams()

        const { username } = this
        const { password } = this
        const isUserAuth = Boolean(username && password)
        if (isUserAuth && username !== undefined && password !== undefined) {
          authData.append("grant_type", "password")
          authData.append("username", username)
          authData.append("password", password)
        } else {
          authData.append("grant_type", "client_credentials")
        }

        const credentials = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString("base64")
        const response = await this.requestBudget.fetch(
          authUrl,
          {
            method: "POST",
            headers: {
              "User-Agent": this.userAgent,
              "Content-Type": "application/x-www-form-urlencoded",
              Authorization: `Basic ${credentials}`,
            },
            body: authData.toString(),
          },
          signal,
        )

        if (!response.ok) {
          const statusText = response.statusText !== "" ? response.statusText : "Unknown Error"
          throw new Error(`Authentication failed: ${response.status} ${statusText}`)
        }

        const data: unknown = await response.json()
        if (data === null || typeof data !== "object" || Array.isArray(data))
          throw new ApiError("Invalid OAuth token response: expected an object.")
        const token = (data as Record<string, unknown>).access_token
        const expiry = (data as Record<string, unknown>).expires_in
        if (
          typeof token !== "string" ||
          token.trim() === "" ||
          /\s/.test(token) ||
          typeof expiry !== "number" ||
          !Number.isFinite(expiry) ||
          expiry <= 0 ||
          !Number.isFinite(Date.now() + expiry * 1000)
        )
          throw new ApiError(
            "Invalid OAuth token response: a nonempty token and finite positive expires_in are required.",
          )
        signal.throwIfAborted()
        this.accessToken = token
        this.tokenExpiry = Date.now() + expiry * 1000
        this.authenticated = true
      }),
    )

    return attempt.toEither((error) => error)
  }

  async checkAuthentication(): Promise<boolean> {
    if (!this.authenticated || Date.now() >= this.tokenExpiry) {
      const result = await this.authenticate()
      return result.isRight()
    }
    return true
  }

  private validateWriteAccess(): void {
    if (this.keyless) {
      throw new NotAuthenticatedError(
        "Write operations require OAuth credentials (REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET) " +
          "in addition to REDDIT_USERNAME and REDDIT_PASSWORD.",
      )
    }
    if (this.username === undefined || this.password === undefined) {
      throw new NotAuthenticatedError("Write operations require REDDIT_USERNAME and REDDIT_PASSWORD")
    }
  }

  private async enforceWriteRateLimit(): Promise<void> {
    if (!this.safeMode.enabled || this.safeMode.writeDelayMs <= 0) {
      return
    }

    const now = Date.now()
    const elapsed = now - this.lastWriteTime
    if (elapsed < this.safeMode.writeDelayMs) {
      const waitTime = this.safeMode.writeDelayMs - elapsed
      console.error(`[SafeMode] Rate limit: waiting ${waitTime}ms before write operation`)
      const context = currentRequestContext()
      if (context) await abortableWait(waitTime, context.signal)
      else await new Promise((resolve) => setTimeout(resolve, waitTime))
    }
    this.lastWriteTime = Date.now()
  }

  private hashContent(content: string): string {
    return crypto.createHash("sha256").update(content.trim().toLowerCase()).digest("hex")
  }

  private checkDuplicateContent(content: string, subreddit?: string): void {
    if (!this.safeMode.enabled || !this.safeMode.duplicateCheck) {
      return
    }

    const hash = this.hashContent(content)

    const duplicate = this.recentContentRecords.find((record) => record.hash === hash)
    if (duplicate !== undefined) {
      if (subreddit !== undefined && duplicate.subreddit !== "" && subreddit !== duplicate.subreddit) {
        throw new ValidationError(
          "Cross-subreddit duplicate detected. Reddit's Responsible Builder Policy prohibits " +
            "posting identical or substantially similar content across multiple subreddits. " +
            "Please create unique content for each subreddit.",
        )
      }
      throw new ValidationError(
        "Duplicate content detected. Reddit's spam filter may ban your account for posting identical content. " +
          "Please modify your content and try again.",
      )
    }

    this.recentContentRecords = [
      ...this.recentContentRecords,
      { hash, subreddit: subreddit ?? "", timestamp: Date.now() },
    ].slice(-this.safeMode.maxRecentHashes)
  }

  // Re-authenticate and return a fresh Bearer header value (throws via orThrow on failure).
  private async reauthorize(rejectedToken?: string, signal?: AbortSignal): Promise<string> {
    if (this.providedAccessToken !== undefined)
      throw new NotAuthenticatedError("The supplied static OAuth token was rejected; replace REDDIT_ACCESS_TOKEN.")
    if (this.accessToken === rejectedToken) {
      this.accessToken = undefined
      this.tokenExpiry = 0
      this.authenticated = false
    }
    const result = await this.authenticate(signal)
    result.orThrow((e) => e)
    return `Bearer ${this.accessToken}`
  }

  // Fetch with transparent retry on HTTP 429. Honors Retry-After / x-ratelimit-reset, else
  // exponential backoff; surfaces the 429 once retries are exhausted or the required wait
  // exceeds the cap. Recursive (not a loop) to satisfy the functional style.
  private async fetchWithRetry(
    url: string,
    options: RequestInit,
    headers: Record<string, string>,
    path: string,
    attempt: number,
    signal: AbortSignal,
    deadline: number,
  ): Promise<Response> {
    const response = await this.requestBudget.fetch(url, { ...options, headers }, signal)
    if (response.status !== 429 || attempt >= this.retry.maxRetries) {
      return response
    }

    const wait = this.retryAfterMs(response).fold(
      () => Math.min(this.retry.baseDelayMs * 2 ** attempt, this.retry.maxDelayMs),
      (ms) => ms,
    )
    if (wait > this.retry.maxDelayMs || Date.now() + wait >= deadline) {
      return response
    }

    console.error(`[RateLimit] 429 from ${path} — retry ${attempt + 1}/${this.retry.maxRetries} in ${wait}ms`)
    await abortableWait(wait, signal)
    return this.fetchWithRetry(url, options, headers, path, attempt + 1, signal, deadline)
  }

  // Parse a retry delay (ms) from a 429 response: prefer Retry-After (delta-seconds or
  // HTTP-date), then x-ratelimit-reset (seconds). None when no usable header is present,
  // signalling the caller to fall back to exponential backoff.
  private retryAfterMs(response: Response): Option<number> {
    const { headers } = response

    const retryAfter = headers.get("retry-after")
    if (retryAfter !== null && retryAfter !== "") {
      const seconds = Number(retryAfter)
      if (Number.isFinite(seconds) && seconds >= 0) {
        return Option(seconds * 1000)
      }
      if (!Number.isNaN(seconds)) return Option.none()
      const when = Date.parse(retryAfter)
      if (!Number.isNaN(when)) {
        return Option(Math.max(0, when - Date.now()))
      }
    }

    const reset = headers.get("x-ratelimit-reset")
    if (reset !== null && reset !== "") {
      const seconds = Number(reset)
      if (Number.isFinite(seconds) && seconds >= 0) {
        return Option(seconds * 1000)
      }
    }

    return Option.none()
  }

  private appendBotDisclosure(content: string): string {
    if (!this.botDisclosure.enabled || this.botDisclosure.footer === "") {
      return content
    }
    return `${content}${this.botDisclosure.footer}`
  }

  private requiresOAuthError(tool: string): Either<RedditError, never> {
    return Left(
      new NotAuthenticatedError(
        `${tool} requires OAuth credentials (REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET). ` +
          "Keyless mode (RSS feeds and the Arctic Shift archive) cannot provide it.",
      ),
    )
  }

  // Keyless listings. "new" on a single subreddit comes straight from the Arctic Shift archive.
  // Ranked sorts (and the home feed) use RSS, which Reddit retires on 2026-11-13; when RSS fails
  // for a single subreddit, fall back to the archive's newest posts and say ranking is lost.
  private async keylessListing(
    subreddit: string,
    sort: string,
    timeFilter: string,
    limit: number,
    after?: string,
  ): Promise<Either<RedditError, Page<RedditPost>>> {
    const archivable = subreddit.trim() !== "" && !subreddit.includes("+")
    if (sort === "new" && archivable) {
      return this.arctic.listSubredditPosts(subreddit, limit, after, undefined, timeFilter, sort)
    }
    const rss = await this.rssClient.fetchSubredditPosts(subreddit, sort, timeFilter, limit, after)
    // Retired feeds may answer 200 with an HTML page or an empty feed, so treat "no items" as failure too.
    const rssProblem = rss.fold(
      (error) => Option(`failed (${error.message})`),
      (page) => (page.items.length === 0 ? Option("returned no posts") : Option.none<string>()),
    )
    // An RSS cursor (a t3_ fullname) means nothing to the archive; surface the RSS failure instead.
    const cursorFitsArchive = after === undefined || isArchiveCursor(after)
    if (rssProblem.isEmpty || !archivable || !cursorFitsArchive) return rss
    const archived = await this.arctic.listSubredditPosts(subreddit, limit, after, undefined, timeFilter, sort)
    return archived.map((page) => ({
      ...page,
      notice: `The RSS feed ${rssProblem.getOrElse(() => "failed")}, so these are the newest posts from the Arctic Shift archive, not "${sort}" ranking. ${page.notice ?? ""}`,
    }))
  }

  private async keylessSearch(
    query: string,
    type: string,
    options: {
      readonly subreddit?: string
      readonly limit?: number
      readonly after?: string
      readonly timeFilter?: string
      readonly archiveMode?: ArchiveSearchMode
      readonly scanPages?: number
    },
  ): Promise<Either<RedditError, Page<RedditPost>>> {
    if (type === "sr") return this.arctic.searchSubreddits(query, options.limit)
    if (type === "user") {
      return Left(
        new NotAuthenticatedError(
          "search_reddit type=user requires OAuth credentials. Use get_user_info with an exact username instead.",
        ),
      )
    }
    return this.arctic.searchPosts(query, options)
  }

  async getUser(username: string): Promise<Either<RedditError, RedditUser>> {
    if (this.keyless) return this.arctic.getUser(username)
    const context = `Failed to get user info for ${username}`
    const attempt = await Try.async(async (): Promise<RedditUser> => {
      const response = (await this.makeRequest(`/user/${normalizeUsername(username)}/about.json`)).orThrow((e) => e)
      if (!response.ok) {
        throw new HttpError(response.status, `${context}: HTTP ${response.status}`)
      }

      const json = (await response.json()) as { readonly data?: RedditApiUserResponse["data"] } | null
      const data = json?.data
      if (
        !data ||
        typeof data.name !== "string" ||
        data.name.toLowerCase() !== normalizeUsername(username).toLowerCase()
      )
        throw new ApiError(`SOURCE_IDENTITY_MISMATCH: requested user ${username}; resolved user ${String(data?.name)}.`)

      return {
        name: data.name,
        id: data.id,
        commentKarma: data.comment_karma,
        linkKarma: data.link_karma,
        totalKarma: data.total_karma ?? data.comment_karma + data.link_karma,
        isMod: data.is_mod,
        isGold: data.is_gold,
        isEmployee: data.is_employee,
        createdUtc: data.created_utc,
        profileUrl: `https://reddit.com/user/${data.name}`,
      }
    })

    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  // Fetch + split a mixed user listing (saved/overview) into posts (t3) and comments (t1).
  private async getUserContent(path: string, context: string): Promise<Either<RedditError, UserContent>> {
    const attempt = await Try.async(async (): Promise<UserContent> => {
      const response = (await this.makeRequest(path)).orThrow((e) => e)
      if (!response.ok) {
        throw new HttpError(response.status, `${context}: HTTP ${response.status}`)
      }

      const json = (await response.json()) as RedditApiListingResponse<RedditApiPostData | RedditApiCommentTreeData>
      const posts = json.data.children
        .filter((child) => child.kind === "t3")
        .map((child) => parsePostData(child.data as RedditApiPostData))
      const comments = json.data.children
        .filter((child) => child.kind === "t1")
        .map((child) => parseCommentData(child.data as RedditApiCommentTreeData))
      return { posts, comments, ...listingCursor(json.data) }
    })

    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async getMyOverview(
    options: { readonly limit?: number; readonly after?: string } = {},
  ): Promise<Either<RedditError, UserContent>> {
    if (this.keyless) return this.requiresOAuthError("get_my_overview")
    if (this.username === undefined) {
      return Left(new NotAuthenticatedError("Fetching your overview requires REDDIT_USERNAME"))
    }
    const { limit = 25, after } = options
    const params = new URLSearchParams({ limit: limit.toString() })
    if (after !== undefined) {
      params.set("after", after)
    }
    return this.getUserContent(
      `/user/${encodeURIComponent(this.username)}/overview.json?${params}`,
      "Failed to get your overview",
    )
  }

  async getMySaved(
    options: { readonly limit?: number; readonly after?: string } = {},
  ): Promise<Either<RedditError, UserContent>> {
    if (this.keyless) return this.requiresOAuthError("get_my_saved")
    if (this.username === undefined) {
      return Left(new NotAuthenticatedError("Fetching saved content requires REDDIT_USERNAME"))
    }
    const { limit = 25, after } = options
    const params = new URLSearchParams({ limit: limit.toString() })
    if (after !== undefined) {
      params.set("after", after)
    }
    return this.getUserContent(
      `/user/${encodeURIComponent(this.username)}/saved.json?${params}`,
      "Failed to get saved content",
    )
  }

  // The authenticated user's own account (requires user credentials — /api/v1/me needs identity).
  async getMe(): Promise<Either<RedditError, RedditUser>> {
    if (this.keyless) return this.requiresOAuthError("get_me")
    if (this.username === undefined) {
      return Left(new NotAuthenticatedError("Fetching your account requires REDDIT_USERNAME"))
    }
    const context = "Failed to get authenticated user info"
    const attempt = await Try.async(async (): Promise<RedditUser> => {
      const response = (await this.makeRequest("/api/v1/me")).orThrow((e) => e)
      if (!response.ok) {
        throw new HttpError(response.status, `${context}: HTTP ${response.status}`)
      }

      const data = (await response.json()) as RedditApiMeResponse
      return {
        name: data.name,
        id: data.id,
        commentKarma: data.comment_karma,
        linkKarma: data.link_karma,
        totalKarma: data.total_karma ?? data.comment_karma + data.link_karma,
        isMod: data.is_mod,
        isGold: data.is_gold,
        isEmployee: data.is_employee,
        createdUtc: data.created_utc,
        profileUrl: `https://reddit.com/user/${data.name}`,
      }
    })

    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async getSubredditInfo(subredditName: string): Promise<Either<RedditError, RedditSubreddit>> {
    if (this.keyless) return this.arctic.getSubredditInfo(subredditName)
    const context = `Failed to get subreddit info for ${subredditName}`
    const attempt = await Try.async(async (): Promise<RedditSubreddit> => {
      const response = (await this.makeRequest(`/r/${normalizeSubreddit(subredditName)}/about.json`)).orThrow((e) => e)
      if (!response.ok) {
        throw new HttpError(response.status, `${context}: HTTP ${response.status}`)
      }

      const json = (await response.json()) as RedditApiSubredditResponse | null
      const data = json?.data
      assertSubredditScope(data?.display_name, subredditName)
      return parseSubredditData(data as RedditApiSubredditResponse["data"])
    })

    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async getSubredditRules(subreddit: string): Promise<Either<RedditError, readonly RedditRule[]>> {
    if (this.keyless) return this.arctic.getSubredditRules(subreddit)
    const context = `Failed to get rules for r/${subreddit}`
    const attempt = await Try.async(async (): Promise<readonly RedditRule[]> => {
      const response = (await this.makeRequest(`/r/${normalizeSubreddit(subreddit)}/about/rules.json`)).orThrow(
        (e) => e,
      )
      if (!response.ok) {
        throw new HttpError(response.status, `${context}: HTTP ${response.status}`)
      }

      const json = (await response.json()) as RedditApiRulesResponse
      if (json.subreddit !== undefined) assertSubredditScope(json.subreddit, subreddit)
      return json.rules.map(parseRuleData)
    })

    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async getPostFlairs(subreddit: string): Promise<Either<RedditError, readonly RedditFlair[]>> {
    if (this.keyless) return this.requiresOAuthError("get_post_flairs")
    const context = `Failed to get post flairs for r/${subreddit}`
    const attempt = await Try.async(async (): Promise<readonly RedditFlair[]> => {
      const response = (await this.makeRequest(`/r/${normalizeSubreddit(subreddit)}/api/link_flair_v2.json`)).orThrow(
        (e) => e,
      )
      if (!response.ok) {
        throw new HttpError(response.status, `${context}: HTTP ${response.status}`)
      }

      const json = (await response.json()) as RedditApiLinkFlairResponse
      return json.map((flair) => ({
        id: flair.id,
        text: flair.text,
        type: flair.type,
        textEditable: flair.text_editable,
      }))
    })

    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async getTopPosts(
    subreddit: string,
    timeFilter: string = "week",
    limit: number = 10,
    after?: string,
  ): Promise<Either<RedditError, Page<RedditPost>>> {
    if (this.keyless) {
      return this.keylessListing(subreddit, "top", timeFilter, limit, after)
    }

    const params = new URLSearchParams({
      t: timeFilter,
      limit: limit.toString(),
    })
    if (after !== undefined) {
      params.set("after", after)
    }
    const context = `Failed to get top posts for ${subreddit !== "" ? subreddit : "home"}`

    const attempt = await Try.async(async (): Promise<Page<RedditPost>> => {
      const name = normalizeSubreddit(subreddit)
      const endpoint = name !== "" ? `/r/${name}/top.json` : "/top.json"
      const response = (await this.makeRequest(`${endpoint}?${params}`)).orThrow((e) => e)
      if (!response.ok) {
        throw new HttpError(response.status, `Failed to get top posts: HTTP ${response.status}`)
      }

      const json = (await response.json()) as RedditApiListingResponse<RedditApiPostData>
      const items = json.data.children.map((child) => parsePostData(child.data))
      assertRequestedScope(items, { subreddit })
      return { items, ...listingCursor(json.data), ...attributionNotice(items) }
    })

    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async browseSubreddit(
    subreddit: string,
    sort: string = "hot",
    timeFilter: string = "week",
    limit: number = 10,
    after?: string,
  ): Promise<Either<RedditError, Page<RedditPost>>> {
    const validSorts = ["hot", "new", "top", "rising", "controversial"]
    if (!validSorts.includes(sort)) {
      return Left(new ValidationError(`Invalid sort "${sort}". Valid options are: ${validSorts.join(", ")}`))
    }

    if (this.keyless) {
      return this.keylessListing(subreddit, sort, timeFilter, limit, after)
    }

    const params = new URLSearchParams({ limit: limit.toString() })
    // The time filter only applies to top/controversial listings.
    if (sort === "top" || sort === "controversial") {
      params.set("t", timeFilter)
    }
    if (after !== undefined) {
      params.set("after", after)
    }
    const home = subreddit !== "" ? subreddit : "home"
    const context = `Failed to browse r/${home} (${sort})`

    const attempt = await Try.async(async (): Promise<Page<RedditPost>> => {
      const name = normalizeSubreddit(subreddit)
      const endpoint = name !== "" ? `/r/${name}/${sort}.json` : `/${sort}.json`
      const response = (await this.makeRequest(`${endpoint}?${params}`)).orThrow((e) => e)
      if (!response.ok) {
        throw new HttpError(response.status, `Failed to browse r/${home}: HTTP ${response.status}`)
      }

      const json = (await response.json()) as RedditApiListingResponse<RedditApiPostData>
      const items = json.data.children.map((child) => parsePostData(child.data))
      assertRequestedScope(items, { subreddit })
      return { items, ...listingCursor(json.data), ...attributionNotice(items) }
    })

    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async getPost(postId: string, subreddit?: string, signal?: AbortSignal): Promise<Either<RedditError, RedditPost>> {
    if (/^t(?!3_)[0-9]+_/i.test(postId))
      return Left(new ValidationError("Post reads require a post ID (t3_), not another entity kind."))
    if (this.localArchive)
      return Try(() => this.localArchive!.getPost(postId, subreddit)).toEither((error) =>
        classifyRedditError(error, "Local post read failed"),
      )
    if (this.keyless) return this.arctic.getPost(postId, subreddit)
    const context = `Failed to get post with ID ${postId}`

    const attempt = await Try.async(async (): Promise<RedditPost> => {
      const id = normalizeThingId(postId)
      const endpoint = Option(subreddit).fold(
        () => `/api/info.json?id=t3_${id}`,
        (sr) => `/r/${normalizeSubreddit(sr)}/comments/${id}.json`,
      )
      const response = (await this.makeRequest(endpoint, { signal })).orThrow((e) => e)
      if (!response.ok) {
        throw new HttpError(response.status, `${context}: HTTP ${response.status}`)
      }

      if (subreddit !== undefined) {
        const json = (await response.json()) as readonly [
          {
            readonly data?: {
              readonly children?: ReadonlyArray<{ readonly kind: string; readonly data: RedditApiPostData }>
            }
          }?,
          unknown?,
        ]
        const child = json[0]?.data?.children?.[0]
        if (!child) throw new NotFoundError(`Post with ID ${postId} not found`)
        if (child.kind !== "t3") throw new ApiError(`Invalid entity kind ${child.kind}: expected t3.`)
        const post = parsePostData(child.data)
        assertPostIdentity(post, id, subreddit)
        return post
      }

      const json = (await response.json()) as {
        readonly data?: { readonly children?: RedditApiInfoResponse["data"]["children"] }
      }
      if (!json.data?.children || !Array.isArray(json.data.children))
        throw new ApiError("Invalid post response envelope.")
      if (json.data.children.length === 0) {
        throw new NotFoundError(`Post with ID ${postId} not found`)
      }
      const child = json.data.children[0]!
      if (child.kind !== "t3") throw new ApiError(`Invalid entity kind ${child.kind}: expected t3.`)
      const post = parsePostData(child.data)
      assertPostIdentity(post, id)
      return post
    })

    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async getTrendingSubreddits(limit: number = 5): Promise<Either<RedditError, readonly string[]>> {
    if (this.keyless) return this.requiresOAuthError("get_trending_subreddits")
    const params = new URLSearchParams({ limit: limit.toString() })
    const context = `Failed to get trending subreddits`

    const attempt = await Try.async(async (): Promise<readonly string[]> => {
      const response = (await this.makeRequest(`/subreddits/popular.json?${params}`)).orThrow((e) => e)
      if (!response.ok) {
        throw new HttpError(response.status, `${context}: HTTP ${response.status}`)
      }

      const json = (await response.json()) as RedditApiPopularSubredditsResponse
      return json.data.children.map((child) => child.data.display_name)
    })

    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async createPost(
    subreddit: string,
    title: string,
    content: string,
    isSelf: boolean = true,
    flairId?: string,
    flairText?: string,
  ): Promise<Either<RedditError, RedditPost>> {
    const attempt = await Try.async(async (): Promise<RedditPost> => {
      this.validateWriteAccess()
      await this.enforceWriteRateLimit()
      this.checkDuplicateContent(title + content, subreddit)

      const targetSubreddit = normalizeSubreddit(subreddit)
      if (targetSubreddit === "") {
        throw new ValidationError("A subreddit is required to create a post.")
      }
      const finalContent = isSelf ? this.appendBotDisclosure(content) : content
      const kind = isSelf ? "self" : "link"
      const params = new URLSearchParams()
      params.append("sr", targetSubreddit)
      params.append("kind", kind)
      params.append("title", title)
      params.append(isSelf ? "text" : "url", finalContent)
      params.append("api_type", "json")
      if (flairId !== undefined) {
        params.append("flair_id", flairId)
      }
      if (flairText !== undefined) {
        params.append("flair_text", flairText)
      }

      const response = (
        await this.makeRequest("/api/submit", {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: params.toString(),
        })
      ).orThrow((e) => e)

      if (!response.ok) {
        throw new HttpError(response.status, `Failed to create post: HTTP ${response.status}`)
      }

      const json = (await response.json()) as RedditApiSubmitResponse

      if (json.json.errors !== undefined && json.json.errors.length > 0) {
        const errors = json.json.errors.map((e) => e[1]).join(", ")
        throw new ApiError(`Reddit API errors: ${errors}`)
      }

      const postId = json.json.data?.id ?? json.json.data?.name?.replace("t3_", "")

      if (postId === undefined) {
        throw new ApiError("No post ID returned from Reddit")
      }

      return (await this.getPost(postId, targetSubreddit)).orThrow((e) => e)
    })

    return attempt.toEither((error) => classifyRedditError(error))
  }

  async checkPostExists(postId: string): Promise<boolean> {
    const attempt = await Try.async(async (): Promise<boolean> => {
      const response = (await this.makeRequest(`/api/info.json?id=t3_${normalizeThingId(postId)}`)).orThrow((e) => e)
      if (!response.ok) {
        return false
      }

      const json = (await response.json()) as RedditApiInfoResponse
      return json.data.children.length > 0
    })

    return attempt.getOrElse(() => false)
  }

  async replyToPost(postId: string, content: string): Promise<Either<RedditError, RedditComment>> {
    const attempt = await Try.async(async (): Promise<RedditComment> => {
      this.validateWriteAccess()
      await this.enforceWriteRateLimit()
      this.checkDuplicateContent(content)

      const finalContent = this.appendBotDisclosure(content)
      const fullThingId = normalizeFullname(postId, "t3")

      if (!fullThingId.startsWith("t1_")) {
        const exists = await this.checkPostExists(normalizeThingId(postId))
        if (!exists) {
          throw new NotFoundError(`Post with ID ${postId} does not exist or is not accessible`)
        }
      }

      const params = new URLSearchParams()
      params.append("thing_id", fullThingId)
      params.append("text", finalContent)
      params.append("api_type", "json")

      const response = (
        await this.makeRequest("/api/comment", {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: params.toString(),
        })
      ).orThrow((e) => e)

      if (!response.ok) {
        throw new HttpError(response.status, `Failed to reply: HTTP ${response.status}`)
      }

      const json = (await response.json()) as RedditApiCommentResponse

      if (json.json.data?.things !== undefined && json.json.data.things.length > 0) {
        const commentData = json.json.data.things[0].data
        const author = this.username ?? "[unknown]"
        return {
          id: commentData.id,
          author,
          body: content,
          score: 1,
          controversiality: 0,
          subreddit: commentData.subreddit,
          submissionTitle: commentData.link_title ?? "",
          createdUtc: Date.now() / 1000,
          edited: false,
          isSubmitter: false,
          permalink: commentData.permalink,
        }
      } else if (json.json.errors !== undefined && json.json.errors.length > 0) {
        const errors = json.json.errors.map((e) => e[1]).join(", ")
        throw new ApiError(`Reddit API errors: ${errors}`)
      } else {
        throw new ApiError("Failed to parse reply response")
      }
    })

    return attempt.toEither((error) => classifyRedditError(error))
  }

  private async deleteThing(thingId: string, defaultKind: "t1" | "t3"): Promise<Either<RedditError, boolean>> {
    const attempt = await Try.async(async (): Promise<boolean> => {
      this.validateWriteAccess()

      const fullThingId = normalizeFullname(thingId, defaultKind)

      const params = new URLSearchParams()
      params.append("id", fullThingId)

      const response = (
        await this.makeRequest("/api/del", {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: params.toString(),
        })
      ).orThrow((e) => e)

      if (!response.ok) {
        const errorText = await response.text()
        console.error(`[Reddit API] Delete failed: ${response.status} ${response.statusText}`)
        console.error(`[Reddit API] Error response: ${errorText}`)
        throw new HttpError(response.status, `HTTP ${response.status}: ${errorText}`)
      }

      console.error(`[Reddit API] Successfully deleted ${fullThingId}`)
      return true
    })

    return attempt.toEither((error) => {
      if (!isRedditError(error)) {
        console.error(`[Reddit API] Delete exception:`, error)
      }
      return classifyRedditError(error)
    })
  }

  async deletePost(thingId: string): Promise<Either<RedditError, boolean>> {
    return this.deleteThing(thingId, "t3")
  }

  async deleteComment(thingId: string): Promise<Either<RedditError, boolean>> {
    return this.deleteThing(thingId, "t1")
  }

  private async editThing(
    thingId: string,
    newText: string,
    defaultKind: "t1" | "t3",
  ): Promise<Either<RedditError, boolean>> {
    const attempt = await Try.async(async (): Promise<boolean> => {
      this.validateWriteAccess()
      await this.enforceWriteRateLimit()
      this.checkDuplicateContent(newText)

      const finalText = this.appendBotDisclosure(newText)
      const fullThingId = normalizeFullname(thingId, defaultKind)

      const params = new URLSearchParams()
      params.append("thing_id", fullThingId)
      params.append("text", finalText)
      params.append("api_type", "json")

      const response = (
        await this.makeRequest("/api/editusertext", {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: params.toString(),
        })
      ).orThrow((e) => e)

      if (!response.ok) {
        throw new HttpError(response.status, `Failed to edit: HTTP ${response.status}`)
      }

      const json = (await response.json()) as RedditApiEditResponse

      if (json.json.errors !== undefined && json.json.errors.length > 0) {
        const errors = json.json.errors.map((e) => e[1]).join(", ")
        throw new ApiError(`Reddit API errors: ${errors}`)
      }

      return true
    })

    return attempt.toEither((error) => classifyRedditError(error))
  }

  async editPost(thingId: string, newText: string): Promise<Either<RedditError, boolean>> {
    return this.editThing(thingId, newText, "t3")
  }

  async editComment(thingId: string, newText: string): Promise<Either<RedditError, boolean>> {
    return this.editThing(thingId, newText, "t1")
  }

  // Toggle a post's or comment's saved state via /api/save or /api/unsave. Both endpoints take
  // the same fullname id regardless of thing kind, so save/unsave share one helper (unlike
  // delete/edit, which need separate t1/t3 defaults per tool).
  private async setSaved(thingId: string, saved: boolean, category?: string): Promise<Either<RedditError, boolean>> {
    const attempt = await Try.async(async (): Promise<boolean> => {
      this.validateWriteAccess()

      const fullThingId = normalizeFullname(thingId, "t3")

      const params = new URLSearchParams()
      params.append("id", fullThingId)
      if (saved && category !== undefined) {
        params.append("category", category)
      }

      const response = (
        await this.makeRequest(saved ? "/api/save" : "/api/unsave", {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: params.toString(),
        })
      ).orThrow((e) => e)

      if (!response.ok) {
        throw new HttpError(response.status, `Failed to ${saved ? "save" : "unsave"}: HTTP ${response.status}`)
      }

      return true
    })

    return attempt.toEither((error) => classifyRedditError(error))
  }

  async saveContent(thingId: string, category?: string): Promise<Either<RedditError, boolean>> {
    return this.setSaved(thingId, true, category)
  }

  async unsaveContent(thingId: string): Promise<Either<RedditError, boolean>> {
    return this.setSaved(thingId, false)
  }

  async searchReddit(
    query: string,
    options: {
      readonly subreddit?: string
      readonly sort?: string
      readonly timeFilter?: string
      readonly limit?: number
      readonly type?: string
      readonly after?: string
      readonly before?: string
      readonly archiveMode?: ArchiveSearchMode
      readonly scanPages?: number
    } = {},
  ): Promise<Either<RedditError, Page<RedditPost>>> {
    const { subreddit, sort = "relevance", timeFilter = "all", limit = 25, type = "link", after, before } = options
    if (this.localArchive && type === "link")
      return Try(() =>
        this.localArchive!.search(query, { subreddit, timeFilter, limit, after, archiveMode: options.archiveMode }),
      ).toEither((error) => classifyRedditError(error, "Local search failed"))
    if ((!this.keyless || type !== "link") && (options.archiveMode === "scan" || (options.scanPages ?? 1) !== 1))
      return Left(new ValidationError("Archive scan options apply only to keyless post searches (type=link)."))
    if (this.keyless) {
      const page = await this.keylessSearch(query, type, {
        subreddit,
        limit,
        after,
        timeFilter,
        archiveMode: options.archiveMode,
        scanPages: options.scanPages,
      })
      // "relevance" is the tool's default, so it isn't flagged; the tool header names the archive order instead.
      return type === "sr" || sort === "relevance" ? page : page.map((p) => withIgnoredSortNotice(p, sort))
    }
    const params = new URLSearchParams({
      q: query,
      sort,
      t: timeFilter,
      limit: limit.toString(),
      type,
      ...(subreddit !== undefined ? { restrict_sr: "true" } : {}),
      ...(after !== undefined ? { after } : {}),
      ...(before !== undefined ? { before } : {}),
    })
    const context = `Failed to search Reddit for: ${query}`

    const attempt = await Try.async(async (): Promise<Page<RedditPost>> => {
      const endpoint = Option(subreddit).fold(
        () => "/search.json",
        (sr) => `/r/${normalizeSubreddit(sr)}/search.json`,
      )
      const response = (await this.makeRequest(`${endpoint}?${params}`)).orThrow((e) => e)
      if (!response.ok) {
        throw new HttpError(
          response.status,
          `Failed to search Reddit: HTTP ${response.status}${
            response.status === 401 && this.providedAccessToken
              ? ". REDDIT_ACCESS_TOKEN expired or was rejected; replace it with a valid Reddit OAuth token."
              : response.status === 403
                ? ". Reddit denied access; check the OAuth application's approval and read scope."
                : ""
          }`,
        )
      }

      const json = (await response.json()) as RedditApiListingResponse<Record<string, unknown>>

      const items = json.data.children.flatMap((child): readonly RedditPost[] => {
        if (child.kind === "t3") return [parsePostData(child.data as RedditApiPostData)]
        if (child.kind === "t5") return [parseSubredditSearchData(child.data as RedditApiSubredditResponse["data"])]
        if (child.kind === "t2") return [parseUserSearchData(child.data as RedditApiUserResponse["data"])]
        return []
      })
      if (type === "link") assertRequestedScope(items, { subreddit })
      return { items, ...listingCursor(json.data), source: "api", ...attributionNotice(items) }
    })

    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async getPostComments(
    postId: string,
    subreddit: string,
    options: {
      readonly sort?: string
      readonly limit?: number
    } = {},
  ): Promise<Either<RedditError, PostComments>> {
    if (/^t(?!3_)[0-9]+_/i.test(postId))
      return Left(new ValidationError("Comment reads require a post ID (t3_), not another entity kind."))
    if (this.keyless) return this.arctic.getPostComments(postId, options.limit, subreddit)
    const { sort = "best", limit = 100 } = options
    const params = new URLSearchParams({
      sort,
      limit: limit.toString(),
    })
    const context = `Failed to get comments for post ${postId}`

    const attempt = await Try.async(async (): Promise<PostComments> => {
      const response = (
        await this.makeRequest(
          `/r/${normalizeSubreddit(subreddit)}/comments/${normalizeThingId(postId)}.json?${params}`,
        )
      ).orThrow((e) => e)
      if (!response.ok) {
        throw new HttpError(response.status, `Failed to get comments: HTTP ${response.status}`)
      }

      const json = (await response.json()) as readonly [
        {
          readonly data?: {
            readonly children?: ReadonlyArray<{ readonly kind: string; readonly data: RedditApiPostData }>
          }
        }?,
        RedditApiPostCommentsResponse[1]?,
      ]

      const child = json[0]?.data?.children?.[0]
      if (!child) throw new NotFoundError(`Post with ID ${postId} not found`)
      if (child.kind !== "t3") throw new ApiError(`Invalid entity kind ${child.kind}: expected t3.`)
      const post = parsePostData(child.data)
      assertPostIdentity(post, postId, subreddit)

      if (!json[1]?.data.children || !Array.isArray(json[1].data.children))
        throw new ApiError("Invalid comment listing response.")
      const parsed = parseCommentTreeWithCoverage(json[1].data.children, post.title, { maxComments: limit })
      assertCommentContext(parsed.comments, postId, undefined, subreddit)

      return { post, comments: parsed.comments, moreIds: parsed.moreIds, commentCoverage: parsed.coverage }
    })

    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  // Expand "load more" comment stubs via /api/morechildren. `commentIds` are the ids from a
  // `more` node returned by getPostComments. Returns a flat list of the expanded comments.
  async getMoreComments(
    linkId: string,
    commentIds: readonly string[],
  ): Promise<Either<RedditError, readonly RedditComment[]>> {
    if (this.keyless) return this.arctic.getComments(commentIds, linkId)
    const context = `Failed to expand comments for ${linkId}`

    const attempt = await Try.async(async (): Promise<readonly RedditComment[]> => {
      if (/^t(?!3_)[0-9]+_/i.test(linkId))
        throw new ValidationError("Comment expansion requires a post ID (t3_), not another entity kind.")
      const params = new URLSearchParams({
        api_type: "json",
        link_id: normalizeFullname(linkId, "t3"),
        children: commentIds.map((id) => normalizeThingId(id)).join(","),
      })
      const response = (await this.makeRequest(`/api/morechildren?${params}`)).orThrow((e) => e)
      if (!response.ok) {
        throw new HttpError(response.status, `${context}: HTTP ${response.status}`)
      }

      const json = (await response.json()) as RedditApiMoreChildrenResponse
      const things = json.json.data?.things ?? []
      const comments = things.filter((thing) => thing.kind === "t1").map((thing) => parseCommentData(thing.data))
      assertCommentContext(comments, linkId, commentIds)
      return comments
    })

    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async getUserPosts(
    username: string,
    options: {
      readonly sort?: string
      readonly timeFilter?: string
      readonly limit?: number
      readonly after?: string
    } = {},
  ): Promise<Either<RedditError, Page<RedditPost>>> {
    if (this.keyless) {
      const page = await this.arctic.getUserPosts(
        username,
        options.limit,
        options.after,
        options.timeFilter ?? "all",
        options.sort ?? "new",
      )
      return page
    }
    const { sort = "new", timeFilter = "all", limit = 25, after } = options
    const params = new URLSearchParams({
      sort,
      t: timeFilter,
      limit: limit.toString(),
    })
    if (after !== undefined) {
      params.set("after", after)
    }
    const context = `Failed to get posts for user ${username}`

    const attempt = await Try.async(async (): Promise<Page<RedditPost>> => {
      const response = (
        await this.makeRequest(`/user/${normalizeUsername(username)}/submitted.json?${params}`)
      ).orThrow((e) => e)
      if (!response.ok) {
        throw new HttpError(response.status, `${context}: HTTP ${response.status}`)
      }

      const json = (await response.json()) as RedditApiListingResponse<RedditApiPostData>

      const items = json.data.children.filter((child) => child.kind === "t3").map((child) => parsePostData(child.data))
      assertRequestedScope(items, { username })
      return { items, ...listingCursor(json.data), ...attributionNotice(items) }
    })

    return attempt.toEither((error) => classifyRedditError(error, context))
  }

  async getUserComments(
    username: string,
    options: {
      readonly sort?: string
      readonly timeFilter?: string
      readonly limit?: number
      readonly after?: string
    } = {},
  ): Promise<Either<RedditError, Page<RedditComment>>> {
    if (this.keyless) {
      const page = await this.arctic.getUserComments(
        username,
        options.limit,
        options.after,
        options.timeFilter ?? "all",
        options.sort ?? "new",
      )
      return page
    }
    const { sort = "new", timeFilter = "all", limit = 25, after } = options
    const params = new URLSearchParams({
      sort,
      t: timeFilter,
      limit: limit.toString(),
    })
    if (after !== undefined) {
      params.set("after", after)
    }
    const context = `Failed to get comments for user ${username}`

    const attempt = await Try.async(async (): Promise<Page<RedditComment>> => {
      const response = (await this.makeRequest(`/user/${normalizeUsername(username)}/comments.json?${params}`)).orThrow(
        (e) => e,
      )
      if (!response.ok) {
        throw new HttpError(response.status, `${context}: HTTP ${response.status}`)
      }

      const json = (await response.json()) as RedditApiListingResponse<RedditApiCommentTreeData>

      const items = json.data.children
        .filter((child) => child.kind === "t1")
        .map((child) => parseCommentData(child.data))
      assertRequestedScope(items, { username })
      return { items, ...listingCursor(json.data), ...attributionNotice(items) }
    })

    return attempt.toEither((error) => classifyRedditError(error, context))
  }
}

// Create and export singleton instance
const clientHolder: { instance: Option<RedditClient> } = { instance: Option.none() }

export function initializeRedditClient(config: RedditClientConfig): RedditClient {
  const client = new RedditClient(config)

  clientHolder.instance = Option(client)
  return client
}

export function getRedditClient(): Option<RedditClient> {
  return clientHolder.instance
}
