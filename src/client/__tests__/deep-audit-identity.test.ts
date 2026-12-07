import { afterEach, describe, expect, it, vi } from "vitest"

import type { RedditApiCommentTreeData } from "../../types"
import { ArcticShiftClient } from "../arctic-shift-client"
import { RedditClient } from "../reddit-client"
import { parseCommentData, parseCommentTreeWithCoverage, parsePostData } from "../reddit-parsers"
import { assertRequestedScope } from "../source-scope"
import { anon, comment, config, post } from "./audit-fixtures"

const oauth = () => new RedditClient({ ...config, accessToken: "static" })
const listing = (rows: readonly unknown[], kind = "t3") =>
  Response.json({ data: { children: rows.map((data) => ({ kind, data })) } })
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("deep audit D02 source binding", () => {
  it.each(["top", "browse", "search", "user-post", "user-comment"])("rejects mixed OAuth %s rows", async (method) => {
    const comments = method === "user-comment"
    const good = comments ? comment() : post()
    const bad = comments ? { ...comment("bad"), author: "outside" } : { ...post("bad", "outside"), author: "outside" }
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => listing([good, bad], comments ? "t1" : "t3")),
    )
    const client = oauth()
    const result =
      method === "top"
        ? await client.getTopPosts("testing")
        : method === "browse"
          ? await client.browseSubreddit("testing")
          : method === "search"
            ? await client.searchReddit("needle", { subreddit: "testing" })
            : method === "user-post"
              ? await client.getUserPosts("fixture")
              : await client.getUserComments("fixture")
    expect(result.swap().orThrow().message).toContain("SOURCE_IDENTITY_MISMATCH")
    expect(result.swap().orThrow().message).toContain("bad")
  })
  it.each(["community", "user-post", "user-comment", "search"])("rejects mixed Arctic %s rows", async (method) => {
    const rows =
      method === "user-comment"
        ? [comment(), { ...comment("bad"), author: "outside" }]
        : [post(), { ...post("bad", "outside"), author: "outside" }]
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: rows })),
    )
    const client = new ArcticShiftClient("fixture", undefined, { fallbackMs: 0, maxWaitMs: 0 })
    const result =
      method === "community"
        ? await client.listSubredditPosts("testing")
        : method === "user-post"
          ? await client.getUserPosts("fixture")
          : method === "user-comment"
            ? await client.getUserComments("fixture")
            : await client.searchPosts("needle", { subreddit: "testing" })
    expect(result.swap().orThrow().message).toContain("SOURCE_IDENTITY_MISMATCH")
  })
  it.each(["oauth", "arctic"])("rejects contradictory metadata from %s", async (backend) => {
    const data = { display_name: "outside" }
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: backend === "arctic" ? [data, { display_name: "testing" }] : data })),
    )
    const client = new RedditClient(backend === "arctic" ? anon : { ...config, accessToken: "static" })
    expect((await client.getSubredditInfo("testing")).swap().orThrow().message).toContain("SOURCE_IDENTITY_MISMATCH")
  })
  it("checks explicit Arctic rules identity before selecting a first entry", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          data: [
            { subreddit: "outside", rules: [] },
            { subreddit: "testing", rules: [] },
          ],
        }),
      ),
    )
    expect((await new ArcticShiftClient("fixture").getSubredditRules("testing")).swap().orThrow().message).toContain(
      "SOURCE_IDENTITY_MISMATCH",
    )
  })
  it("does not invent an OAuth rules body identifier", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ rules: [] })),
    )
    expect((await oauth().getSubredditRules("testing")).orThrow()).toEqual([])
  })
  it("accepts normalized case and requested multireddit/global feeds", () => {
    const rows = [parsePostData(post("first", "Testing")), parsePostData(post("second", "Other"))]
    expect(() => assertRequestedScope(rows, { subreddit: "r/TESTING+other" })).not.toThrow()
    expect(() => assertRequestedScope(rows, { subreddit: "" })).not.toThrow()
    expect(() => assertRequestedScope(rows, { subreddit: "all" })).not.toThrow()
    expect(() => assertRequestedScope(rows, { subreddit: "popular" })).not.toThrow()
    expect(() => assertRequestedScope(rows, { username: "u/Fixture" })).not.toThrow()
  })
  it.each(["[deleted]", "[removed]", "", null, undefined])(
    "retains and discloses unavailable authorship %s",
    async (author) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => listing([{ ...post(), author }])),
      )
      const page = (await oauth().getUserPosts("fixture")).orThrow()
      expect(page.items[0]).toMatchObject({ author: author ?? "[unknown]", missingAuthor: true })
      expect(page.notice).toContain("attribution")
    },
  )
})

describe("deep audit D12 wire field validation", () => {
  it.each([
    ["selftext", {}],
    ["url", {}],
    ["score", "12"],
    ["score", Infinity],
    ["upvote_ratio", "0.5"],
    ["upvote_ratio", 1.1],
    ["num_comments", -1],
    ["over_18", "false"],
    ["spoiler", {}],
    ["is_self", "yes"],
    ["edited", {}],
    ["link_flair_text", {}],
    ["created_utc", 8_640_000_000_001],
  ])("rejects malformed post %s", (field, value) => {
    expect(() => parsePostData({ ...post(), [field as string]: value })).toThrow(/Invalid/)
  })
  it.each([
    ["score", {}],
    ["controversiality", "0"],
    ["edited", {}],
    ["is_submitter", "no"],
    ["link_title", {}],
    ["parent_id", {}],
    ["link_id", {}],
    ["created_utc", 8_640_000_000_001],
  ])("rejects malformed comment %s", (field, value) => {
    expect(() => parseCommentData({ ...comment(), [field as string]: value })).toThrow(/Invalid/)
  })
  it("distinguishes zero metrics from unavailable metrics after JSON round-trip", () => {
    const zero = parsePostData(post())
    const unknown = parsePostData({ ...post(), score: null, upvote_ratio: undefined, num_comments: null })
    expect(zero.score).toBe(0)
    expect(JSON.parse(JSON.stringify(unknown))).toMatchObject({ score: null, upvoteRatio: null, numComments: null })
    expect(parseCommentData({ ...comment(), score: null, controversiality: undefined })).toMatchObject({
      score: null,
      controversiality: null,
    })
  })
})

describe("deep audit D12 bounded comment traversal", () => {
  it("handles 6000 levels iteratively and discloses depth omissions", () => {
    let node = comment("last") as RedditApiCommentTreeData
    for (let depth = 5999; depth >= 0; depth--)
      node = { ...comment(`n${depth}`), replies: { data: { children: [{ kind: "t1", data: node }] } } }
    const result = parseCommentTreeWithCoverage([{ kind: "t1", data: node }], "fixture")
    expect(result.comments).toHaveLength(257)
    expect(result.coverage).toMatchObject({
      complete: false,
      maxDepth: 256,
      omittedBranchRoots: 1,
      unvisitedDescendantsUnknown: true,
    })
    expect(result.coverage.limitsReached).toContain("depth")
    expect(result.moreIds).toContain("n257")
  })
  it("bounds wide arrays and retains the next exact branch identity", () => {
    const rows = Array.from({ length: 20_000 }, (_, i) => ({ kind: "t1", data: comment(`n${i}`) }))
    const result = parseCommentTreeWithCoverage(rows, "fixture", { maxNodes: 10, maxComments: 10_000 })
    expect(result.comments).toHaveLength(10)
    expect(result.coverage).toMatchObject({ visitedNodes: 10, omittedBranchRoots: 19990, complete: false })
    expect(result.moreIds).toContain("n10")
  })
  it("enforces visible result limits during client parsing, before traversal", async () => {
    const child = { ...comment("child"), parent_id: "t1_parent" }
    const parent = { ...comment("parent"), replies: { data: { children: [{ kind: "t1", data: child }] } } }
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json([
          { data: { children: [{ kind: "t3", data: post() }] } },
          { data: { children: [{ kind: "t1", data: parent }] } },
        ]),
      ),
    )
    const result = (await oauth().getPostComments("post1", "testing", { limit: 1 })).orThrow()
    expect(result.comments.map((row) => row.id)).toEqual(["parent"])
    expect(result.moreIds).toContain("child")
    expect(result.commentCoverage).toMatchObject({ complete: false, returnedComments: 1, limitsReached: ["comments"] })
  })
  it("keeps genuine more placeholders distinct from parsed comments", () => {
    const tree = [{ kind: "more", data: { children: ["first", "second", "_"] } }] as unknown as {
      kind: string
      data: RedditApiCommentTreeData
    }[]
    const result = parseCommentTreeWithCoverage(tree, "fixture")
    expect(result.moreIds).toEqual(["first", "second"])
    expect(result.coverage).toMatchObject({ complete: false, collapsedComments: 2, limitsReached: [] })
  })
  it.each([{ ids: ["_"] }, { ids: [] }])(
    "discloses unresolved continue-thread stubs without invented recovery IDs",
    ({ ids }) => {
      const tree = [{ kind: "more", data: { children: ids } }] as unknown as {
        kind: string
        data: RedditApiCommentTreeData
      }[]
      const result = parseCommentTreeWithCoverage(tree, "fixture")
      expect(result.moreIds).toEqual([])
      expect(result.coverage).toMatchObject({
        complete: false,
        collapsedNodes: 1,
        unresolvedCollapsedNodes: 1,
        recoveryComplete: false,
      })
    },
  )
  it("shares the node inspection budget across all collapsed ID arrays", () => {
    const tree = Array.from({ length: 100 }, () => ({
      kind: "more",
      data: { children: Array.from({ length: 100 }, (_, i) => `id${i}`) },
    })) as unknown as { kind: string; data: RedditApiCommentTreeData }[]
    const result = parseCommentTreeWithCoverage(tree, "fixture", { maxNodes: 10 })
    expect(result.coverage).toMatchObject({
      complete: false,
      visitedNodes: 10,
      collapsedNodes: 1,
      omittedCollapsedIds: 91,
      recoveryComplete: false,
    })
    expect(result.moreIds).toHaveLength(9)
  })
  it("rejects cyclic input with a stable upstream error", () => {
    const data = comment() as RedditApiCommentTreeData
    Object.assign(data, { replies: { data: { children: [{ kind: "t1", data }] } } })
    expect(() => parseCommentTreeWithCoverage([{ kind: "t1", data }], "fixture")).toThrow(/cyclic/)
  })
})
import { runWithRequestContext } from "../../utils/request-context"

describe("deep audit authentication cancellation isolation", () => {
  it("keeps a shared token read alive for another subscriber", async () => {
    let finish!: (response: Response) => void
    let sourceSignal!: AbortSignal
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, options: RequestInit) => {
        sourceSignal = options.signal as AbortSignal
        return new Promise<Response>((resolve) => {
          finish = resolve
        })
      }),
    )
    const client = new RedditClient(config)
    const first = new AbortController()
    const second = new AbortController()
    const one = client.authenticate(first.signal)
    const two = client.authenticate(second.signal)
    await vi.waitFor(() => expect(sourceSignal).toBeDefined())
    first.abort(new Error("first cancelled"))
    expect((await one).isLeft()).toBe(true)
    expect(sourceSignal.aborted).toBe(false)
    finish(Response.json({ access_token: "valid", expires_in: 3600 }))
    expect((await two).isRight()).toBe(true)
    expect(await client.checkAuthentication()).toBe(true)
  })
  it("aborts the backend when the final subscriber cancels and rejects late token success", async () => {
    let finish!: (response: Response) => void
    let sourceSignal!: AbortSignal
    const fetch = vi.fn(async (_url: string, options: RequestInit) => {
      sourceSignal = options.signal as AbortSignal
      return new Promise<Response>((resolve) => {
        finish = resolve
      })
    })
    vi.stubGlobal("fetch", fetch)
    const client = new RedditClient(config)
    const caller = new AbortController()
    const result = runWithRequestContext({ signal: caller.signal, deadline: Date.now() + 5000 }, () =>
      client.authenticate(),
    )
    await vi.waitFor(() => expect(sourceSignal).toBeDefined())
    caller.abort(new Error("last cancelled"))
    expect((await result).isLeft()).toBe(true)
    expect(sourceSignal.aborted).toBe(true)
    finish(Response.json({ access_token: "late", expires_in: 3600 }))
    await Promise.resolve()
    fetch.mockImplementation(async () => Response.json({ access_token: "fresh", expires_in: 3600 }))
    expect((await client.authenticate()).isRight()).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
