/* eslint-disable functype/prefer-either -- Wire validators throw only inside the clients' Try boundary. */
import { Try } from "functype"

// Parsers from Reddit's JSON wire shapes to the client's domain types. Shared by RedditClient
// and ArcticShiftClient: Arctic Shift serves the same t3/t1/t5 objects Reddit's API does.
import type {
  RedditApiCommentTreeData,
  RedditApiPostData,
  RedditApiRulesResponse,
  RedditApiSubredditResponse,
  RedditApiUserResponse,
  RedditComment,
  RedditPost,
  RedditRule,
  RedditSubreddit,
} from "../types"
import { normalizeSubreddit, normalizeThingId } from "../utils/reddit-identifiers"
import { ApiError } from "./errors"

type CommentChild = { readonly kind: string; readonly data: RedditApiCommentTreeData }

function isPostWire(post: unknown): post is RedditApiPostData {
  if (post === null || typeof post !== "object") return false
  const value = post as Record<string, unknown>
  return (
    typeof value.id === "string" &&
    /^[a-z0-9]{1,13}$/i.test(value.id) &&
    typeof value.title === "string" &&
    typeof value.author === "string" &&
    typeof value.subreddit === "string" &&
    value.subreddit !== "" &&
    typeof value.created_utc === "number" &&
    Number.isFinite(value.created_utc) &&
    value.created_utc >= 0 &&
    typeof value.permalink === "string"
  )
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
    author: post.author,
    subreddit: post.subreddit,
    selftext: post.selftext,
    url: post.url,
    score: post.score,
    upvoteRatio: post.upvote_ratio,
    numComments: post.num_comments,
    createdUtc: post.created_utc,
    over18: post.over_18,
    spoiler: post.spoiler,
    edited: Boolean(post.edited),
    isSelf: post.is_self,
    linkFlairText: post.link_flair_text ?? undefined,
    permalink: post.permalink,
  }
}

function isCommentWire(comment: unknown): comment is RedditApiCommentTreeData {
  if (comment === null || typeof comment !== "object") return false
  const value = comment as Record<string, unknown>
  return (
    typeof value.id === "string" &&
    /^[a-z0-9]{1,13}$/i.test(value.id) &&
    typeof value.author === "string" &&
    typeof value.subreddit === "string" &&
    value.subreddit !== "" &&
    typeof value.created_utc === "number" &&
    Number.isFinite(value.created_utc) &&
    value.created_utc >= 0 &&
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
  return {
    id: comment.id,
    author: comment.author,
    body: comment.body ?? "[missing body]",
    score: comment.score,
    controversiality: comment.controversiality,
    subreddit: comment.subreddit,
    submissionTitle: submissionTitle ?? comment.link_title ?? "",
    createdUtc: comment.created_utc,
    edited: Boolean(comment.edited),
    isSubmitter: comment.is_submitter,
    permalink: comment.permalink,
    ...(depth !== undefined ? { depth } : {}),
    parentId: comment.parent_id,
    ...(typeof comment.link_id === "string" ? { linkId: comment.link_id } : {}),
    ...(comment.body === undefined ? { missingBody: true } : {}),
  }
}

// Flatten a nested comment tree depth-first, recording each comment's depth. "more" stubs and
// Missing-body parents remain explicit so their surviving descendants retain context.
export function parseCommentTree(
  children: ReadonlyArray<CommentChild>,
  submissionTitle: string,
  depth: number = 0,
): readonly RedditComment[] {
  return children.flatMap((item) => {
    if (item.kind !== "t1") return []
    const { replies } = item.data
    const childComments =
      replies !== undefined && typeof replies !== "string"
        ? parseCommentTree(replies.data.children, submissionTitle, depth + 1)
        : []
    const parent = parseCommentData(item.data, submissionTitle, depth)
    return [{ ...parent, ...(item.data.body === undefined ? { body: "[missing body]" } : {}) }, ...childComments]
  })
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
  return children.flatMap((item) => {
    if (item.kind === "more") {
      const ids = item.data.children
      return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string" && id !== "_") : []
    }
    const { replies } = item.data
    return replies !== undefined && typeof replies !== "string" ? collectMoreIds(replies.data.children) : []
  })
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
