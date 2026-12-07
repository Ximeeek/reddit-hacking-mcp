/* eslint-disable functype/prefer-either, functype/no-let, functype/no-imperative-loops, functype/no-array-mutation -- Wire validators throw inside Try; bounded iterative traversal avoids recursive stack exhaustion. */
import { Try } from "functype"

// Parsers from Reddit's JSON wire shapes to the client's domain types. Shared by RedditClient
// and ArcticShiftClient: Arctic Shift serves the same t3/t1/t5 objects Reddit's API does.
import type {
  CommentTreeCoverage,
  RedditApiCommentTreeData,
  RedditApiPostData,
  RedditApiRulesResponse,
  RedditApiSubredditResponse,
  RedditApiUserResponse,
  RedditComment,
  RedditMetric,
  RedditPost,
  RedditRule,
  RedditSubreddit,
} from "../types"
import { normalizeSubreddit, normalizeThingId } from "../utils/reddit-identifiers"
import { ApiError } from "./errors"
import { unavailableAuthor } from "./source-scope"

type CommentChild = { readonly kind: string; readonly data: RedditApiCommentTreeData }

function isPostWire(post: unknown): post is RedditApiPostData {
  if (post === null || typeof post !== "object") return false
  const value = post as Record<string, unknown>
  return (
    typeof value.id === "string" &&
    /^[a-z0-9]{1,13}$/i.test(value.id) &&
    typeof value.title === "string" &&
    (value.author === undefined || value.author === null || typeof value.author === "string") &&
    typeof value.subreddit === "string" &&
    value.subreddit !== "" &&
    typeof value.created_utc === "number" &&
    Number.isFinite(value.created_utc) &&
    value.created_utc >= 0 &&
    value.created_utc <= 8_640_000_000_000 &&
    typeof value.permalink === "string"
  )
}

// eslint-disable-next-line functype/prefer-option -- Optional text is a JSON wire field, not an internal Option.
function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== "string") throw new ApiError(`Invalid upstream ${field}: expected text.`)
  return value
}

function metric(value: unknown, field: string, min = -Infinity, max = Infinity): RedditMetric {
  if (value === undefined || value === null) return null
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
    throw new ApiError(`Invalid upstream ${field}: expected a finite numeric metric in range.`)
  return value
}

function optionalBoolean(value: unknown, field: string): boolean {
  if (value === undefined || value === null) return false
  if (typeof value !== "boolean") throw new ApiError(`Invalid upstream ${field}: expected a boolean.`)
  return value
}

function editedValue(value: unknown): boolean {
  if (value === undefined || value === null || value === false) return false
  if (value === true) return true
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 8_640_000_000_000)
    throw new ApiError("Invalid upstream edited: expected a boolean or valid epoch timestamp.")
  return value !== 0
}

export function parsePostData(post: unknown): RedditPost {
  if (!isPostWire(post))
    throw new ApiError(
      "Invalid post response: identity, title, author, community, permalink and finite creation date are required.",
    )
  if (
    post.name !== undefined &&
    (typeof post.name !== "string" || post.name.toLowerCase() !== `t3_${post.id.toLowerCase()}`)
  )
    throw new ApiError(`Invalid entity kind/name ${String(post.name)}: expected t3_${post.id}.`)
  return {
    id: post.id,
    title: post.title,
    author: typeof post.author === "string" ? post.author : "[unknown]",
    subreddit: post.subreddit,
    selftext: optionalString(post.selftext, "post.selftext"),
    url: optionalString(post.url, "post.url"),
    score: metric(post.score, "post.score"),
    upvoteRatio: metric(post.upvote_ratio, "post.upvote_ratio", 0, 1),
    numComments: metric(post.num_comments, "post.num_comments", 0),
    createdUtc: post.created_utc,
    over18: optionalBoolean(post.over_18, "post.over_18"),
    spoiler: optionalBoolean(post.spoiler, "post.spoiler"),
    edited: editedValue(post.edited),
    isSelf: optionalBoolean(post.is_self, "post.is_self"),
    linkFlairText: optionalString(post.link_flair_text, "post.link_flair_text"),
    ...(typeof post.author !== "string" || unavailableAuthor(post.author) ? { missingAuthor: true } : {}),
    permalink: post.permalink,
  }
}

function isCommentWire(comment: unknown): comment is RedditApiCommentTreeData {
  if (comment === null || typeof comment !== "object") return false
  const value = comment as Record<string, unknown>
  return (
    typeof value.id === "string" &&
    /^[a-z0-9]{1,13}$/i.test(value.id) &&
    (value.author === undefined || value.author === null || typeof value.author === "string") &&
    typeof value.subreddit === "string" &&
    value.subreddit !== "" &&
    typeof value.created_utc === "number" &&
    Number.isFinite(value.created_utc) &&
    value.created_utc >= 0 &&
    value.created_utc <= 8_640_000_000_000 &&
    typeof value.permalink === "string" &&
    (value.body === undefined || typeof value.body === "string")
  )
}

// A single t1 comment. `submissionTitle` falls back to the comment's own link_title, which
// listing endpoints include and comment-tree endpoints omit.
export function parseCommentData(comment: unknown, submissionTitle?: string, depth?: number): RedditComment {
  if (!isCommentWire(comment))
    throw new ApiError(
      "Invalid comment response: source identity, author, community, permalink and finite creation date are required.",
    )
  if (
    comment.name !== undefined &&
    (typeof comment.name !== "string" || comment.name.toLowerCase() !== `t1_${comment.id.toLowerCase()}`)
  )
    throw new ApiError(`Invalid entity kind/name ${String(comment.name)}: expected t1_${comment.id}.`)
  optionalString(comment.link_id, "comment.link_id")
  return {
    id: comment.id,
    author: typeof comment.author === "string" ? comment.author : "[unknown]",
    body: comment.body ?? "[missing body]",
    score: metric(comment.score, "comment.score"),
    controversiality: metric(comment.controversiality, "comment.controversiality", 0),
    subreddit: comment.subreddit,
    submissionTitle: submissionTitle ?? optionalString(comment.link_title, "comment.link_title") ?? "",
    createdUtc: comment.created_utc,
    edited: editedValue(comment.edited),
    isSubmitter: optionalBoolean(comment.is_submitter, "comment.is_submitter"),
    permalink: comment.permalink,
    ...(depth !== undefined ? { depth } : {}),
    parentId: optionalString(comment.parent_id, "comment.parent_id"),
    ...(typeof comment.link_id === "string" ? { linkId: comment.link_id } : {}),
    ...(comment.body === undefined ? { missingBody: true } : {}),
    ...(typeof comment.author !== "string" || unavailableAuthor(comment.author) ? { missingAuthor: true } : {}),
  }
}

export type CommentTreeOptions = {
  readonly maxComments?: number
  readonly maxNodes?: number
  readonly maxDepth?: number
}

function replyChildren(data: RedditApiCommentTreeData): readonly CommentChild[] {
  const { replies } = data as Record<string, unknown>
  if (replies === undefined || replies === "" || replies === null) return []
  const wire = replies as { readonly data?: { readonly children?: unknown } }
  if (typeof replies !== "object" || !Array.isArray(wire.data?.children))
    throw new ApiError("Invalid upstream comment replies: expected a listing or an empty reply marker.")
  return wire.data.children as readonly CommentChild[]
}

/** Iterative, bounded depth-first traversal. Unvisited branches stay explicit and recoverable. */
export function parseCommentTreeWithCoverage(
  children: ReadonlyArray<CommentChild>,
  submissionTitle: string,
  options: CommentTreeOptions = {},
  depth = 0,
): {
  readonly comments: readonly RedditComment[]
  readonly moreIds: readonly string[]
  readonly coverage: CommentTreeCoverage
} {
  if (!Array.isArray(children)) throw new ApiError("Invalid upstream comment tree: expected a listing.")
  const bound = (value: number | undefined, fallback: number, maximum: number): number =>
    value === undefined || !Number.isFinite(value) ? fallback : Math.max(1, Math.min(maximum, Math.floor(value)))
  const maxNodes = bound(options.maxNodes, 10_000, 10_000)
  const maxDepth = bound(options.maxDepth, 256, 256)
  const maxComments = bound(options.maxComments, 500, 10_000)
  const frames: { children: readonly CommentChild[]; index: number; depth: number }[] = [{ children, index: 0, depth }]
  const comments: RedditComment[] = []
  const more = new Set<string>()
  const seen = new WeakSet<object>()
  const limits = new Set<"nodes" | "depth" | "comments">()
  let visitedNodes = 0
  let omittedBranchRoots = 0
  let collapsedComments = 0
  let collapsedNodes = 0
  let unresolvedCollapsedNodes = 0
  let omittedCollapsedIds = 0
  let recoveryComplete = true
  let recoveryInspected = 0
  const maxRecoveryIds = 1_000
  const recover = (child: unknown): void => {
    // eslint-disable-next-line functype/prefer-option -- Untrusted optional JSON node before runtime validation.
    const wire = child as { readonly kind?: unknown; readonly data?: { readonly id?: unknown } } | undefined
    if (wire?.kind === "t1" && typeof wire.data?.id === "string" && /^[a-z0-9]{1,13}$/i.test(wire.data.id))
      if (more.size < maxRecoveryIds) more.add(wire.data.id)
      else recoveryComplete = false
  }
  while (frames.length) {
    const frame = frames[frames.length - 1]!
    if (frame.index >= frame.children.length) {
      frames.pop()
      continue
    }
    if (visitedNodes >= maxNodes) {
      limits.add("nodes")
      for (const pending of frames) {
        omittedBranchRoots += pending.children.length - pending.index
        for (let i = pending.index; i < pending.children.length && recoveryInspected < maxRecoveryIds; i++) {
          recoveryInspected++
          recover(pending.children[i])
        }
        if (pending.children.length - pending.index > maxRecoveryIds - recoveryInspected) recoveryComplete = false
      }
      break
    }
    const candidate: unknown = frame.children[frame.index++]
    visitedNodes++
    // eslint-disable-next-line functype/prefer-option -- Untrusted optional JSON node before runtime validation.
    const wire = candidate as { readonly data?: unknown } | undefined
    if (!wire || typeof wire !== "object" || !wire.data || typeof wire.data !== "object")
      throw new ApiError("Invalid upstream comment tree node.")
    const item = candidate as CommentChild
    if (seen.has(item.data)) throw new ApiError("Invalid upstream comment tree: cyclic or reused node.")
    seen.add(item.data)
    if (item.kind === "more") {
      collapsedNodes++
      const collapsedBefore = collapsedComments
      const ids = item.data.children
      if (!Array.isArray(ids)) throw new ApiError("Invalid upstream collapsed comment IDs.")
      let inspected = 0
      for (let i = 0; i < ids.length && visitedNodes < maxNodes; i++) {
        inspected++
        visitedNodes++
        const id: unknown = ids[i]
        if (typeof id === "string" && id !== "_" && /^[a-z0-9]{1,13}$/i.test(id)) {
          collapsedComments++
          if (more.size < maxRecoveryIds) more.add(id)
          else recoveryComplete = false
        }
      }
      if (collapsedBefore === collapsedComments) unresolvedCollapsedNodes++
      if (inspected < ids.length) {
        limits.add("nodes")
        omittedCollapsedIds += ids.length - inspected
        recoveryComplete = false
      }
      continue
    }
    if (item.kind !== "t1") continue
    if (comments.length >= maxComments) {
      limits.add("comments")
      omittedBranchRoots++
      recover(item)
      recoveryComplete = false
      continue
    }
    comments.push(parseCommentData(item.data, submissionTitle, frame.depth))
    const replies = replyChildren(item.data)
    if (!replies.length) continue
    if (frame.depth >= maxDepth) {
      limits.add("depth")
      omittedBranchRoots += replies.length
      const inspectedBefore = recoveryInspected
      for (let i = 0; i < replies.length && recoveryInspected < maxRecoveryIds; i++) {
        recoveryInspected++
        recover(replies[i])
      }
      if (replies.length > recoveryInspected - inspectedBefore) recoveryComplete = false
    } else frames.push({ children: replies, index: 0, depth: frame.depth + 1 })
  }
  return {
    comments,
    moreIds: [...more],
    coverage: {
      complete: limits.size === 0 && collapsedNodes === 0,
      visitedNodes,
      returnedComments: comments.length,
      maxNodes,
      maxDepth,
      maxComments,
      limitsReached: [...limits],
      omittedBranchRoots,
      unvisitedDescendantsUnknown: limits.size > 0,
      collapsedComments,
      collapsedNodes,
      unresolvedCollapsedNodes,
      omittedCollapsedIds,
      returnedRecoveryIds: more.size,
      recoveryComplete: recoveryComplete && limits.size === 0 && unresolvedCollapsedNodes === 0,
      recoveryGuidance:
        "Recovery IDs are a bounded set of collapsed or omitted branch roots. Reread the original post with a larger limit or inspect its direct Reddit URL for unvisited descendants.",
    },
  }
}

// Compatibility helper for consumers which only need the bounded flat prefix.
export function parseCommentTree(
  children: ReadonlyArray<CommentChild>,
  submissionTitle: string,
  depth: number = 0,
): readonly RedditComment[] {
  return parseCommentTreeWithCoverage(children, submissionTitle, {}, depth).comments
}

/** Validate exact source coordinates before returning or indexing an upstream object. */
export function assertPostIdentity(post: RedditPost, requestedId: string, requestedSubreddit?: string): void {
  const id = normalizeThingId(requestedId)
  const parsed = Try(() => new URL(post.permalink, "https://www.reddit.com")).toOption()
  if (parsed.isEmpty)
    throw new ApiError(`SOURCE_IDENTITY_MISMATCH: requested post ${id}; invalid resolved permalink ${post.permalink}.`)
  const url = parsed.orThrow(new ApiError("Invalid post permalink."))
  const coordinates = /^\/(r|user)\/([^/]+)\/comments\/([a-z0-9]+)(?:\/|$)/i.exec(url.pathname)
  const permalinkCommunity = coordinates?.[1]?.toLowerCase() === "user" ? `u_${coordinates[2]}` : coordinates?.[2]
  if (
    url.protocol !== "https:" ||
    !/^(?:www\.|old\.|new\.)?reddit\.com$/i.test(url.hostname) ||
    coordinates?.[3]?.toLowerCase() !== id ||
    permalinkCommunity?.toLowerCase() !== post.subreddit.toLowerCase()
  )
    throw new ApiError(
      `SOURCE_IDENTITY_MISMATCH: requested post ${id}; resolved permalink ${post.permalink} and community ${post.subreddit}.`,
    )
  if (post.id.toLowerCase() !== id)
    throw new ApiError(`SOURCE_IDENTITY_MISMATCH: requested post ${id}; resolved post ${post.id}.`)
  if (
    requestedSubreddit !== undefined &&
    normalizeSubreddit(requestedSubreddit).toLowerCase() !== post.subreddit.toLowerCase()
  )
    throw new ApiError(
      `SOURCE_IDENTITY_MISMATCH: requested community ${requestedSubreddit}; resolved community ${post.subreddit} for post ${post.id}.`,
    )
}

export function assertCommentContext(
  comments: readonly RedditComment[],
  linkId: string,
  requestedIds?: readonly string[],
  subreddit?: string,
): void {
  if (/^t(?!3_)[0-9]+_/i.test(linkId))
    throw new ApiError(`SOURCE_IDENTITY_MISMATCH: expected a post fullname; received ${linkId}.`)
  const post = normalizeThingId(linkId)
  const missing =
    requestedIds?.map(normalizeThingId).filter((id) => !comments.some((comment) => comment.id.toLowerCase() === id)) ??
    []
  const mismatches = comments.flatMap((comment): readonly string[] => {
    if (comment.linkId !== undefined && !/^t3_[a-z0-9]+$/i.test(comment.linkId))
      return [`${comment.id}:invalid link_id`]
    const fromLink = comment.linkId?.slice(3).toLowerCase()
    const parsedUrl = Try(() => new URL(comment.permalink, "https://www.reddit.com")).toOption()
    if (parsedUrl.isEmpty) return [`${comment.id}:invalid permalink`]
    const url = parsedUrl.orThrow(new ApiError("Invalid comment permalink."))
    if (url.protocol !== "https:" || !/^(?:www\.|old\.|new\.)?reddit\.com$/i.test(url.hostname))
      return [`${comment.id}:invalid permalink`]
    const permalinkCoordinates = /^\/(r|user)\/([^/]+)\/comments\/([a-z0-9]+)(?:\/|$)/i.exec(url.pathname)
    const permalinkCommunity =
      permalinkCoordinates?.[1]?.toLowerCase() === "user" ? `u_${permalinkCoordinates[2]}` : permalinkCoordinates?.[2]
    if (permalinkCommunity?.toLowerCase() !== comment.subreddit.toLowerCase())
      return [`${comment.id}:permalink community mismatch`]
    const fromPermalink = permalinkCoordinates?.[3]?.toLowerCase()
    if (fromPermalink === undefined) return [`${comment.id}:missing permalink post ID`]
    const topParent = comment.parentId?.startsWith("t3_") ? comment.parentId.slice(3).toLowerCase() : undefined
    return [fromLink, fromPermalink, topParent].some((value) => value !== undefined && value !== post) ||
      (subreddit !== undefined && comment.subreddit.toLowerCase() !== normalizeSubreddit(subreddit).toLowerCase())
      ? [`${comment.id}:resolved parent ${fromLink ?? fromPermalink}`]
      : []
  })
  if (missing.length || mismatches.length)
    throw new ApiError(
      `SOURCE_IDENTITY_MISMATCH: requested parent t3_${post}; missing comments [${missing.join(",")}]; mismatched comments [${mismatches.join(",")}].`,
    )
}

// Ids of comments collapsed into "more" stubs anywhere in the tree, for get_more_comments.
// Reddit's "continue this thread" stubs carry the placeholder id "_", which is skipped.
export function collectMoreIds(children: ReadonlyArray<CommentChild>): readonly string[] {
  return parseCommentTreeWithCoverage(children, "", { maxComments: 10_000 }).moreIds
}

export function parseSubredditData(data: RedditApiSubredditResponse["data"]): RedditSubreddit {
  return {
    displayName: data.display_name,
    title: data.title,
    description: data.description,
    publicDescription: data.public_description,
    subscribers: data.subscribers,
    activeUserCount: data.active_user_count ?? undefined,
    createdUtc: data.created_utc,
    over18: data.over18,
    subredditType: data.subreddit_type,
    url: data.url,
  }
}

export function parseRuleData(rule: RedditApiRulesResponse["rules"][number]): RedditRule {
  return {
    shortName: rule.short_name,
    description: rule.description,
    kind: rule.kind,
    violationReason: rule.violation_reason,
    priority: rule.priority,
    createdUtc: rule.created_utc,
  }
}

// /search.json?type=sr and type=user return t5 (subreddit) and t2 (account) children rather than
// t3 posts. Surface them through the RedditPost shape searchReddit already returns, so the search
// formatter renders them without a breaking change; score carries subscribers/karma respectively.
export function parseSubredditSearchData(sub: RedditApiSubredditResponse["data"]): RedditPost {
  return {
    id: String(sub.id ?? sub.display_name),
    title: `r/${sub.display_name} (${sub.subscribers.toLocaleString("en-US")} subscribers)${sub.title ? ` — ${sub.title}` : ""}`,
    author: "",
    subreddit: sub.display_name,
    selftext: sub.public_description,
    url: `https://reddit.com${sub.url}`,
    score: sub.subscribers,
    upvoteRatio: 1,
    numComments: 0,
    createdUtc: sub.created_utc,
    over18: sub.over18,
    edited: false,
    isSelf: false,
    permalink: sub.url,
  }
}

export function parseUserSearchData(user: RedditApiUserResponse["data"]): RedditPost {
  const karma = user.total_karma ?? user.link_karma + user.comment_karma
  return {
    id: user.id,
    title: `u/${user.name} (${karma.toLocaleString("en-US")} karma)`,
    author: user.name,
    subreddit: "",
    url: `https://reddit.com/user/${user.name}`,
    score: karma,
    upvoteRatio: 1,
    numComments: 0,
    createdUtc: user.created_utc,
    over18: false,
    edited: false,
    isSelf: false,
    permalink: `/user/${user.name}`,
  }
}
