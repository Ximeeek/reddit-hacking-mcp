// eslint-disable-next-line functype/prefer-option -- Public JSON metrics use null to preserve unknown values across serialization.
export type RedditMetric = number | null

export type RedditAuthMode = "auto" | "authenticated" | "anonymous"

export type RedditSafeMode = "off" | "standard" | "strict"

export type BotDisclosureMode = "auto" | "off"

export type BotDisclosureConfig = {
  readonly enabled: boolean
  readonly footer: string
}

export type ContentRecord = {
  readonly hash: string
  readonly subreddit: string
  readonly timestamp: number
}

export type SafeModeConfig = {
  readonly enabled: boolean
  readonly mode: RedditSafeMode
  readonly writeDelayMs: number
  readonly duplicateCheck: boolean
  readonly maxRecentHashes: number
}

export type CacheConfig = {
  readonly enabled: boolean
  readonly maxBytes: number
}

export type RetryConfig = {
  /** Max retries on HTTP 429 (rate limit). 0 disables retrying. */
  readonly maxRetries: number
  /** Base delay for exponential backoff when no Retry-After header is present (ms). */
  readonly baseDelayMs: number
  /** Upper bound on any single wait; if the required wait exceeds this, give up and surface the 429 (ms). */
  readonly maxDelayMs: number
}

export type RedditClientConfig = {
  readonly clientId: string
  readonly clientSecret: string
  /** Existing Reddit OAuth bearer token; never a Reddit password or session cookie. */
  readonly accessToken?: string
  readonly userAgent: string
  readonly username?: string
  readonly password?: string
  readonly authMode?: RedditAuthMode
  readonly safeMode?: SafeModeConfig
  readonly botDisclosure?: BotDisclosureConfig
  readonly cache?: CacheConfig
  readonly retry?: RetryConfig
  /** Absolute OAuth operation/body/admission limits. Primarily useful for embedding and tests. */
  readonly requestPolicy?: { readonly maxPending?: number; readonly timeoutMs?: number; readonly maxBodyBytes?: number }
  /** Post search and post reads use this local SQLite index without network requests. */
  readonly localArchiveDb?: string
}

export type RedditUser = {
  readonly name: string
  readonly id: string
  readonly commentKarma: number
  readonly linkKarma: number
  readonly totalKarma: number
  readonly isMod: boolean
  readonly isGold: boolean
  readonly isEmployee: boolean
  readonly createdUtc: number
  readonly profileUrl: string
}

export type RedditPost = {
  readonly id: string
  readonly title: string
  readonly author: string
  readonly subreddit: string
  readonly missingAuthor?: boolean
  readonly selftext?: string
  readonly url?: string
  readonly score: RedditMetric
  readonly upvoteRatio: RedditMetric
  readonly numComments: RedditMetric
  readonly createdUtc: number
  readonly over18: boolean
  readonly spoiler?: boolean
  readonly edited: boolean
  readonly isSelf: boolean
  readonly linkFlairText?: string
  readonly permalink: string
}

export type RedditComment = {
  readonly id: string
  readonly author: string
  readonly body: string
  readonly score: RedditMetric
  readonly controversiality: RedditMetric
  readonly subreddit: string
  readonly submissionTitle: string
  readonly createdUtc: number
  readonly edited: boolean
  readonly isSubmitter: boolean
  readonly permalink: string
  readonly depth?: number
  readonly parentId?: string
  readonly linkId?: string
  readonly missingAuthor?: boolean
  readonly missingBody?: boolean
}

export type RedditSubreddit = {
  readonly displayName: string
  readonly title: string
  readonly description: string
  readonly publicDescription: string
  readonly subscribers: number
  readonly activeUserCount?: number
  readonly createdUtc: number
  readonly over18: boolean
  readonly subredditType?: string
  readonly url: string
}

/**
 * A page of listing results plus pagination cursors. `after` is the opaque cursor to pass back
 * for the next page (a fullname from Reddit, a created_utc timestamp from Arctic Shift); absent
 * when there are no further results. `before` pages backward.
 */
export type PageSource = "api" | "rss" | "arctic" | "local_archive"

export type LocalIndexInfo = {
  readonly indexedPosts: number
  readonly scopePosts: number
  readonly oldestPostAt?: string
  readonly newestPostAt?: string
  readonly lastImportAt?: string
  readonly sources: readonly string[]
  readonly inspectedCandidates: number
}

export type ArchiveSearchMode = "auto" | "scan"

export type SearchSourceError = {
  readonly message: string
  readonly occurredAt: string
  readonly httpStatus?: number
}

export type SearchCoverage = {
  readonly method: "archive_fulltext" | "bounded_archive_scan" | "local_fulltext"
  readonly localIndex?: LocalIndexInfo
  readonly order: "asc" | "desc"
  readonly keywordPageSize?: number
  readonly status: "ok" | "sampled" | "degraded"
  /** Present only when this client inspected a bounded listing, not a database search count. */
  readonly scannedPosts?: number
  readonly matchedPosts?: number
  readonly returnedPosts: number
  readonly pages: number
  readonly complete: boolean
  readonly exhausted: boolean
  readonly requestedMode: ArchiveSearchMode
  readonly observedAt: string
  readonly pageBudget: number
  readonly timeBudgetMs: number
  readonly stopReason:
    | "upstream_page"
    | "page_limit"
    | "result_limit"
    | "source_exhausted"
    | "time_budget"
    | "scan_error"
    | "candidate_limit"
  readonly oldestPostAt?: string
  readonly newestPostAt?: string
  readonly nextCursor?: string
  readonly fallbackReason?: "keyword_timeout" | "keyword_cooldown"
  readonly upstreamError?: SearchSourceError
  readonly scanError?: SearchSourceError
  readonly cooldownUntil?: string
}

export type Page<T> = {
  readonly items: readonly T[]
  readonly after?: string
  readonly before?: string
  readonly source?: PageSource
  /** A caveat to show with the results, e.g. that a ranked sort fell back to newest-first. */
  readonly notice?: string
  readonly searchCoverage?: SearchCoverage
  readonly filterCoverage?: {
    readonly requestedSort: string
    readonly effectiveSort: string
    readonly requestedTimeFilter: string
    readonly effectiveTimeFilter: string
    readonly sinceUtc?: string
    readonly untilUtc?: string
  }
}

export type CommentTreeCoverage = {
  readonly complete: boolean
  readonly visitedNodes: number
  readonly returnedComments: number
  readonly maxNodes: number
  readonly maxDepth: number
  readonly maxComments: number
  readonly limitsReached: readonly ("nodes" | "depth" | "comments")[]
  readonly omittedBranchRoots: number
  readonly unvisitedDescendantsUnknown: boolean
  readonly collapsedComments: number
  readonly collapsedNodes: number
  readonly unresolvedCollapsedNodes: number
  readonly omittedCollapsedIds: number
  readonly returnedRecoveryIds: number
  readonly recoveryComplete: boolean
  readonly recoveryGuidance: string
}

/** A post and its flattened comment thread, plus the ids of comments collapsed into "more" stubs. */
export type PostComments = {
  readonly post: RedditPost
  readonly comments: readonly RedditComment[]
  readonly moreIds: readonly string[]
  readonly commentCoverage?: CommentTreeCoverage
}

/**
 * A mixed page of a user's posts and comments (saved / overview listings), split by kind, plus
 * the pagination cursor.
 */
export type UserContent = {
  readonly posts: readonly RedditPost[]
  readonly comments: readonly RedditComment[]
  readonly after?: string
  readonly before?: string
}

/** A subreddit posting rule (from /r/{sr}/about/rules). `kind` is "link" | "comment" | "all". */
export type RedditRule = {
  readonly shortName: string
  readonly description: string
  readonly kind: string
  readonly violationReason?: string
  readonly priority?: number
  readonly createdUtc?: number
}

/** An available link flair template (from /r/{sr}/api/link_flair_v2). `id` is passed to create_post. */
export type RedditFlair = {
  readonly id: string
  readonly text: string
  readonly type?: string
  readonly textEditable?: boolean
}

export type FormattedUserInfo = {
  readonly username: string
  readonly karma: {
    readonly commentKarma: number
    readonly postKarma: number
    readonly totalKarma: number
  }
  readonly accountStatus: readonly string[]
  readonly accountCreated: string
  readonly profileUrl: string
  readonly activityAnalysis: string
  readonly recommendations: string
}

export type FormattedPostInfo = {
  readonly title: string
  readonly type: string
  readonly content: string
  readonly author: string
  readonly subreddit: string
  readonly stats: {
    readonly score: RedditMetric
    readonly upvoteRatio: RedditMetric
    readonly comments: RedditMetric
  }
  readonly metadata: {
    readonly posted: string
    readonly flags: readonly string[]
    readonly flair: string
  }
  readonly links: {
    readonly fullPost: string
    readonly shortLink: string
  }
  readonly engagementAnalysis: string
  readonly bestTimeToEngage: string
}

export type FormattedSubredditInfo = {
  readonly name: string
  readonly title: string
  readonly stats: {
    readonly subscribers: number
    readonly activeUsers: number | string
  }
  readonly description: {
    readonly short: string
    readonly full: string
  }
  readonly metadata: {
    readonly created: string
    readonly flags: readonly string[]
  }
  readonly links: {
    readonly subreddit: string
    readonly wiki: string
  }
  readonly communityAnalysis: string
  readonly engagementTips: string
}

export type FormattedCommentInfo = {
  readonly author: string
  readonly content: string
  readonly stats: {
    readonly score: RedditMetric
    readonly controversiality: RedditMetric | string
  }
  readonly context: {
    readonly subreddit: string
    readonly thread: string
  }
  readonly metadata: {
    readonly posted: string
    readonly flags: readonly string[]
  }
  readonly link: string
  readonly commentAnalysis: string
}

// Reddit API Response Types (Raw API structures)

// /api/v1/me returns the account fields at the top level (no "data" wrapper).
export type RedditApiMeResponse = {
  readonly name: string
  readonly id: string
  readonly comment_karma: number
  readonly link_karma: number
  readonly total_karma?: number
  readonly is_mod: boolean
  readonly is_gold: boolean
  readonly is_employee: boolean
  readonly created_utc: number
  readonly [key: string]: unknown
}

export type RedditApiUserResponse = {
  readonly data: {
    readonly name: string
    readonly id: string
    readonly comment_karma: number
    readonly link_karma: number
    readonly total_karma?: number
    readonly is_mod: boolean
    readonly is_gold: boolean
    readonly is_employee: boolean
    readonly created_utc: number
    readonly [key: string]: unknown
  }
}

export type RedditApiSubredditResponse = {
  readonly data: {
    readonly display_name: string
    readonly title: string
    readonly description: string
    readonly public_description: string
    readonly subscribers: number
    readonly active_user_count: RedditMetric
    readonly created_utc: number
    readonly over18: boolean
    readonly subreddit_type: string
    readonly url: string
    readonly [key: string]: unknown
  }
}

export type RedditApiPostData = {
  readonly id: string
  readonly title: string
  readonly author: string
  readonly subreddit: string
  readonly selftext: string
  readonly url: string
  readonly score: RedditMetric
  readonly upvote_ratio: number
  readonly num_comments: number
  readonly created_utc: number
  readonly over_18: boolean
  readonly spoiler: boolean
  readonly edited: boolean | number
  readonly is_self: boolean
  // eslint-disable-next-line functype/prefer-option -- wire format: Reddit's JSON API returns literal null here
  readonly link_flair_text: string | null
  readonly permalink: string
  readonly [key: string]: unknown
}

export type RedditApiListingResponse<T> = {
  readonly data: {
    readonly children: ReadonlyArray<{
      readonly kind: string
      readonly data: T
    }>
    readonly [key: string]: unknown
  }
}

export type RedditApiRulesResponse = {
  readonly rules: ReadonlyArray<{
    readonly short_name: string
    readonly description: string
    readonly kind: string
    readonly violation_reason?: string
    readonly priority?: number
    readonly created_utc?: number
    readonly [key: string]: unknown
  }>
  readonly [key: string]: unknown
}

// /r/{sr}/api/link_flair_v2 returns a bare JSON array of flair templates.
export type RedditApiLinkFlairResponse = ReadonlyArray<{
  readonly id: string
  readonly text: string
  readonly type?: string
  readonly text_editable?: boolean
  readonly [key: string]: unknown
}>

export type RedditApiCommentData = {
  readonly id: string
  readonly author: string
  readonly body: string
  readonly score: RedditMetric
  readonly controversiality: RedditMetric
  readonly subreddit: string
  readonly link_title: string
  readonly created_utc: number
  readonly edited: boolean | number
  readonly is_submitter: boolean
  readonly permalink: string
  readonly [key: string]: unknown
}

// Generic Reddit API wrapper
export type RedditApiResponse<T = unknown> = {
  readonly data: T
  readonly [key: string]: unknown
}

// Reddit API Submit Response (for createPost)
export type RedditApiSubmitResponse = {
  readonly json: {
    readonly errors?: ReadonlyArray<readonly [string, string, string?]>
    readonly data?: {
      readonly id?: string
      readonly name?: string
      readonly url?: string
    }
  }
}

// Reddit API Comment Response (for replyToPost)
export type RedditApiCommentResponse = {
  readonly json: {
    readonly errors?: ReadonlyArray<readonly [string, string, string?]>
    readonly data?: {
      readonly things?: ReadonlyArray<{
        readonly kind: string
        readonly data: {
          readonly id: string
          readonly subreddit: string
          readonly link_title?: string
          readonly permalink: string
          readonly [key: string]: unknown
        }
      }>
    }
  }
}

// /api/morechildren returns a flat list of comment "things" (and possibly further "more" stubs).
export type RedditApiMoreChildrenResponse = {
  readonly json: {
    readonly errors?: ReadonlyArray<readonly [string, string, string?]>
    readonly data?: {
      readonly things?: ReadonlyArray<{
        readonly kind: string
        readonly data: RedditApiCommentTreeData
      }>
    }
  }
}

// Reddit API Edit Response (for editPost)
export type RedditApiEditResponse = {
  readonly json: {
    readonly errors?: ReadonlyArray<readonly [string, string, string?]>
    readonly data?: {
      readonly things?: ReadonlyArray<{
        readonly kind: string
        readonly data: {
          readonly id: string
          readonly body?: string
          readonly selftext?: string
          readonly [key: string]: unknown
        }
      }>
    }
  }
}

// Reddit API Popular Subreddits Response
export type RedditApiPopularSubredditsResponse = {
  readonly data: {
    readonly children: ReadonlyArray<{
      readonly kind: string
      readonly data: {
        readonly display_name: string
        readonly [key: string]: unknown
      }
    }>
    readonly [key: string]: unknown
  }
}

// Reddit API Post with Comments Response (array of two listings)
export type RedditApiPostCommentsResponse = readonly [
  RedditApiListingResponse<RedditApiPostData>,
  RedditApiListingResponse<RedditApiCommentTreeData>,
]

// Reddit API Comment Tree Data (includes nested replies)
export type RedditApiCommentTreeData = {
  readonly id: string
  readonly author: string
  readonly body?: string
  readonly score: RedditMetric
  readonly controversiality: RedditMetric
  readonly subreddit: string
  readonly created_utc: number
  readonly edited: boolean | number
  readonly is_submitter: boolean
  readonly permalink: string
  readonly parent_id: string
  readonly link_title?: string
  readonly replies?:
    | ""
    | {
        readonly data: {
          readonly children: ReadonlyArray<{
            readonly kind: string
            readonly data: RedditApiCommentTreeData
          }>
        }
      }
  readonly [key: string]: unknown
}

// Reddit API Info/Check Response (for checkPostExists, getPost info endpoint)
export type RedditApiInfoResponse = {
  readonly data: {
    readonly children: ReadonlyArray<{
      readonly kind: string
      readonly data: RedditApiPostData
    }>
    readonly [key: string]: unknown
  }
}
