import { afterEach, describe, expect, it, vi } from "vitest"

import type { RedditApiCommentTreeData } from "../../types"
import { ArcticShiftClient } from "../arctic-shift-client"
import { RedditClient } from "../reddit-client"
import { parseCommentTree } from "../reddit-parsers"
import { anon, comment, config, listing, post } from "./audit-fixtures"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("audit exact source and comment context", () => {
  it("retains valid canonical user-profile post and comment permalinks", async () => {
    const profilePost = { ...post("post1", "u_fixture"), permalink: "/user/fixture/comments/post1/title/" }
    const profileComment = {
      ...comment(),
      subreddit: "u_fixture",
      permalink: "/user/fixture/comments/post1/title/comment1/",
    }
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ data: [profilePost] }))
      .mockResolvedValueOnce(Response.json({ data: [profileComment] }))
    vi.stubGlobal("fetch", fetch)
    const client = new RedditClient(anon)
    expect((await client.getPost("post1")).orThrow().subreddit).toBe("u_fixture")
    expect((await client.getMoreComments("post1", ["comment1"])).orThrow()[0]?.id).toBe("comment1")
  })

  it.each([
    "/r/testing/comments/different/title/",
    "/r/othercommunity/comments/post1/title/",
    "https://foreign.invalid/r/testing/comments/post1/title/",
    "javascript:post1",
  ])("rejects an exact-post permalink conflicting with its source: %s", async (permalink) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: [{ ...post(), permalink }] })),
    )
    expect((await new RedditClient(anon).getPost("post1")).swap().orThrow().message).toContain(
      "SOURCE_IDENTITY_MISMATCH",
    )
  })

  it.each(["t1_post1", "t3_different"])("rejects a contradictory raw post fullname %s", async (name) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: [{ ...post(), name }] })),
    )
    expect((await new RedditClient(anon).getPost("post1")).swap().orThrow().message).toContain("entity kind/name")
  })

  it.each(["oauth", "archive"])("binds exact user source identity for %s", async (backend) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        backend === "archive"
          ? Response.json({ data: [{ author: "different" }] })
          : Response.json({ data: { name: "different" } }),
      ),
    )
    expect(
      (await new RedditClient(backend === "archive" ? anon : { ...config, accessToken: "static" }).getUser("fixture"))
        .swap()
        .orThrow().message,
    ).toContain("SOURCE_IDENTITY_MISMATCH")
  })
  it.each(["oauth", "archive"])("rejects a different or malformed post from %s", async (backend) => {
    const fetch = vi.fn(async () =>
      backend === "archive" ? Response.json({ data: [post("different")] }) : listing("different"),
    )
    vi.stubGlobal("fetch", fetch)
    const client = new RedditClient(backend === "archive" ? anon : { ...config, accessToken: "static" })
    expect((await client.getPost("post1")).swap().orThrow().message).toContain("SOURCE_IDENTITY_MISMATCH")
    fetch.mockImplementation(async () =>
      backend === "archive"
        ? Response.json({ data: [{}] })
        : Response.json({ data: { children: [{ kind: "t3", data: {} }] } }),
    )
    expect((await client.getPost("post1")).swap().orThrow().message).toContain("Invalid post response")
  })

  it("rejects OAuth entity kind and supplied community mismatches", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(listing("post1", "t1"))
      .mockResolvedValueOnce(Response.json([{ data: { children: [{ kind: "t3", data: post() }] } }]))
    vi.stubGlobal("fetch", fetch)
    const client = new RedditClient({ ...config, accessToken: "static" })
    expect((await client.getPost("post1")).swap().orThrow().message).toContain("entity kind")
    expect((await client.getPost("post1", "wrongcommunity")).swap().orThrow().message).toContain(
      "SOURCE_IDENTITY_MISMATCH",
    )
  })

  it.each(["oauth", "archive"])(
    "checks every expanded comment parent and reports mixed missing IDs: %s",
    async (backend) => {
      const items = [comment(), comment("comment2", "different")]
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          backend === "archive"
            ? Response.json({ data: items })
            : Response.json({ json: { data: { things: items.map((data) => ({ kind: "t1", data })) } } }),
        ),
      )
      const client = new RedditClient(backend === "archive" ? anon : { ...config, accessToken: "static" })
      const error = (await client.getMoreComments("t3_post1", ["comment1", "comment2", "missing"])).swap().orThrow()
      expect(error.message).toContain("SOURCE_IDENTITY_MISMATCH")
      expect(error.message).toContain("missing comments [missing]")
      expect(error.message).toContain("comment2")
    },
  )

  it("checks archive community before retrieving comments", async () => {
    const fetch = vi.fn(async () => Response.json({ data: [post()] }))
    vi.stubGlobal("fetch", fetch)
    expect(
      (await new RedditClient(anon).getPostComments("post1", "wrongcommunity")).swap().orThrow().message,
    ).toContain("SOURCE_IDENTITY_MISMATCH")
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("retains missing-body parents and surviving descendants", () => {
    const child = comment("child")
    const parent = {
      ...comment("parent"),
      body: undefined,
      replies: { data: { children: [{ kind: "t1", data: child }] } },
    } as unknown as RedditApiCommentTreeData
    const parsed = parseCommentTree([{ kind: "t1", data: parent }], "Fixture")
    expect(parsed.map((value) => value.id)).toEqual(["parent", "child"])
    expect(parsed[0]).toMatchObject({ body: "[missing body]", missingBody: true, depth: 0 })
    expect(parsed[1]).toMatchObject({ depth: 1, linkId: "t3_post1" })
  })
})

describe("audit archive UTC filters and frozen continuation", () => {
  it("retains non-ranking time-filter semantics while disclosing requested and effective values", async () => {
    const fetch = vi.fn(async () => Response.json({ data: [post("old", "testing", 1500000000)] }))
    vi.stubGlobal("fetch", fetch)
    const page = (await new RedditClient(anon).getUserPosts("fixture", { sort: "new", timeFilter: "hour" })).orThrow()
    expect(page.items).toHaveLength(1)
    expect(page.filterCoverage).toMatchObject({
      requestedSort: "new",
      effectiveSort: "new",
      requestedTimeFilter: "hour",
      effectiveTimeFilter: "all",
    })
    expect(page.notice).toContain("does not apply")
  })
  it.each(["posts", "comments", "top"])(
    "enforces an hour in archive %s with separate sort metadata",
    async (method) => {
      const now = Math.floor(Date.now() / 1000)
      const body =
        method === "comments"
          ? [
              { ...comment(), created_utc: now - 10 },
              { ...comment("old"), created_utc: 1500000000 },
            ]
          : [post("post1", "testing", now - 10), post("old", "testing", 1500000000)]
      const fetch = vi.fn(async (url: string) =>
        url.includes(".rss") ? new Response("retired", { status: 410 }) : Response.json({ data: body }),
      )
      vi.stubGlobal("fetch", fetch)
      const client = new RedditClient(anon)
      const result =
        method === "posts"
          ? await client.getUserPosts("fixture", { sort: "top", timeFilter: "hour" })
          : method === "comments"
            ? await client.getUserComments("fixture", { sort: "top", timeFilter: "hour" })
            : await client.getTopPosts("testing", "hour")
      const page = result.orThrow()
      expect(page.items).toHaveLength(1)
      expect(page.filterCoverage).toMatchObject({
        requestedSort: "top",
        effectiveSort: "new",
        requestedTimeFilter: "hour",
        effectiveTimeFilter: "hour",
      })
      const url = new URL(fetch.mock.calls.at(-1)![0])
      expect(Number(url.searchParams.get("after"))).toBeGreaterThanOrEqual(now - 3600)
      expect(Number(url.searchParams.get("before"))).toBeLessThanOrEqual(now + 1)
    },
  )

  it("preserves the original time range on continuation and rejects changed time_filter", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-06T12:00:00Z"))
    const now = Math.floor(Date.now() / 1000)
    const fetch = vi.fn(async () => Response.json({ data: [post("post1", "testing", now - 10)] }))
    vi.stubGlobal("fetch", fetch)
    const arctic = new ArcticShiftClient("fixture")
    const first = (await arctic.getUserPosts("fixture", 1, undefined, "hour", "top")).orThrow()
    expect(first.after).toMatch(/^aw1:hour:/)
    vi.setSystemTime(new Date("2026-12-06T12:30:00Z"))
    const second = (await arctic.getUserPosts("fixture", 1, first.after, "hour", "top")).orThrow()
    expect(second.filterCoverage?.sinceUtc).toBe(first.filterCoverage?.sinceUtc)
    expect(second.filterCoverage?.untilUtc).toBe(first.filterCoverage?.untilUtc)
    expect((await arctic.getUserPosts("fixture", 1, first.after, "day", "top")).swap().orThrow()._tag).toBe(
      "ValidationError",
    )
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
