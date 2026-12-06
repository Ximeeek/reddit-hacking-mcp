import { afterEach, describe, expect, it, vi } from "vitest"

import { ApiError } from "../errors"
import { atomEntryToRedditPost, parseAtomFeed, RssClient } from "../rss-client"

const entry = (id = "abc", content = "") => ({
  id: `t3_${id}`,
  title: "A valid post",
  category: { "@_term": "netsec" },
  link: { "@_href": `https://www.reddit.com/r/netsec/comments/${id}/title/` },
  published: "2026-12-06T12:00:00Z",
  author: { name: "/u/author" },
  content,
})

const xml = (count = 1) =>
  `<feed xmlns="http://www.w3.org/2005/Atom">${Array.from({ length: count }, (_, i) => `<entry><id>t3_p${i.toString(36)}</id><title>post ${i}</title><category term="netsec"/><link href="https://www.reddit.com/r/netsec/comments/p${i.toString(36)}/title/"/><published>2026-12-06T12:00:00Z</published></entry>`).join("")}</feed>`
const feedResponse = () => new Response(xml(), { headers: { "content-type": "application/atom+xml" } })

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("RSS identity and parsing regressions", () => {
  it.each([
    { link: { "@_href": "javascript:alert(1)" } },
    { link: { "@_href": "https://not-reddit.test/r/netsec/comments/abc/title/" } },
    { link: { "@_href": "https://reddit.com.evil.test/r/netsec/comments/abc/title/" } },
    { link: { "@_href": "https://www.reddit.com/r/netsec/comments/other/title/" } },
    { link: { "@_href": "https://www.reddit.com/r/other/comments/abc/title/" } },
    { link: { "@_href": "https://name:secret@www.reddit.com/r/netsec/comments/abc/title/" } },
    { id: "not-a-reddit-id" },
    { id: "t1_abc" },
    { published: "not-a-date" },
    { published: "2026-12-06T12:00:00" },
  ])("rejects invalid Atom source coordinates %o", (override) => {
    expect(() => atomEntryToRedditPost({ ...entry(), ...override })).toThrow(ApiError)
  })

  it("decodes named, decimal and hexadecimal HTML entities without executing markup", () => {
    const post = atomEntryToRedditPost(
      entry(
        "abc",
        "<!-- SC_OFF --><p>&copy; &#169; &#x1f642; &eacute; &NotEqualTilde; &lt;script&gt;</p><!-- SC_ON -->",
      ),
    )
    expect(post.selftext).toBe("© © 🙂 é ≂̸ <script>")
    expect(post.selftext?.isWellFormed()).toBe(true)
  })

  it.each([
    ["", "&copy; &#169; &#x1F600; &eacute;", "\u00a9 \u00a9 \ud83d\ude00 \u00e9"],
    [' type="text"', "&amp;copy; &amp;lt; &#38;copy;", "&copy; &lt; &copy;"],
    [' type="text"', "&lt;b&gt;literal&lt;/b&gt;", "<b>literal</b>"],
    [' type="html"', "&lt;b&gt;HTML &amp;copy;&lt;/b&gt;", "HTML \u00a9"],
  ])("decodes Atom title XML once and honors text/html types: %s", (attributes, raw, expected) => {
    const source = xml().replace("<title>post 0</title>", `<title${attributes}>${raw}</title>`)
    const post = atomEntryToRedditPost(parseAtomFeed(source)[0])
    expect(post.title).toBe(expected)
    expect(post.title.isWellFormed()).toBe(true)
  })

  it("keeps external /comments/ links as link posts", () => {
    const post = atomEntryToRedditPost(entry("abc", '<a href="https://example.test/comments/abc/">[link]</a>'))
    expect(post.isSelf).toBe(false)
    expect(post.url).toBe("https://example.test/comments/abc/")
  })

  it("only classifies this Reddit post's own link as self", () => {
    expect(
      atomEntryToRedditPost(entry("abc", '<a href="https://old.reddit.com/r/netsec/comments/abc/title/">[link]</a>'))
        .isSelf,
    ).toBe(true)
    expect(
      atomEntryToRedditPost(entry("abc", '<a href="https://www.reddit.com/r/netsec/comments/other/title/">[link]</a>'))
        .isSelf,
    ).toBe(false)
  })

  it.each(["<feed><entry>", "<html><title>Challenge</title></html>", '<!DOCTYPE feed [<!ENTITY x "xx">]><feed/>'])(
    "rejects unsupported feed shells: %s",
    (body) => expect(() => parseAtomFeed(body)).toThrow(ApiError),
  )

  it("keeps a genuine empty Atom feed valid", () => expect(parseAtomFeed("<feed/>")).toEqual([]))

  it("rejects wrong-community feed responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => feedResponse()),
    )
    const result = await new RssClient("test").fetchSubredditPosts("different", "new")
    expect(result.isLeft()).toBe(true)
    expect(
      result.fold(
        (error) => error.message,
        () => "unexpected success",
      ),
    ).toContain("requested scope different")
  })

  it("retains exact-limit continuation with explicit uncertainty", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(xml(2))),
    )
    const result = await new RssClient("test").fetchSubredditPosts("netsec", "new", undefined, 2)
    if (!result.isRight()) throw result.value
    expect(result.value.items).toHaveLength(2)
    expect(result.value.after).toBe("t3_p1")
    expect(result.value.notice).toContain("may be empty")
    expect(result.value.notice).toContain("exhaustion is unknown")
  })
})

describe("RSS request and storage bounds", () => {
  it("supplies cancellation and rejects automatic redirects", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => feedResponse())
    vi.stubGlobal("fetch", fetchMock)
    await new RssClient("test").fetchSubredditPosts("netsec", "new")
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ redirect: "error", signal: expect.any(AbortSignal) })
  })

  it("rejects excess pending work without fetching and releases slots after completion", async () => {
    const resolvers: Array<(response: Response) => void> = []
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => resolvers.push(resolve)))
    vi.stubGlobal("fetch", fetchMock)
    const client = new RssClient("test", { maxPending: 2, cacheTtlMs: 0 })
    const first = client.fetchSubredditPosts("netsec", "new")
    const second = client.fetchSubredditPosts("netsec", "hot")
    const rejected = await client.fetchSubredditPosts("netsec", "top")
    expect(rejected.isLeft()).toBe(true)
    expect(
      rejected.fold(
        (error) => error.message,
        () => "unexpected success",
      ),
    ).toContain("CLIENT_BUSY")
    expect(fetchMock).toHaveBeenCalledTimes(2)
    resolvers.splice(0).forEach((resolve) => resolve(feedResponse()))
    await Promise.all([first, second])
    fetchMock.mockImplementation(async () => feedResponse())
    expect((await client.fetchSubredditPosts("netsec", "new")).isRight()).toBe(true)
  })

  it("applies one absolute deadline while response headers are stalled", async () => {
    vi.useFakeTimers()
    let requestSignal: AbortSignal | undefined
    vi.stubGlobal(
      "fetch",
      vi.fn((_url, init) => {
        requestSignal = init.signal
        return new Promise(() => {})
      }),
    )
    const client = new RssClient("test", { timeoutMs: 50, maxPending: 1 })
    const request = client.fetchSubredditPosts("netsec", "new")
    await vi.advanceTimersByTimeAsync(50)
    const result = await request
    expect(result.isLeft()).toBe(true)
    expect(
      result.fold(
        (error) => error.message,
        () => "unexpected success",
      ),
    ).toContain("deadline")
    expect(requestSignal?.aborted).toBe(true)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => feedResponse()),
    )
    expect((await client.fetchSubredditPosts("netsec", "new")).isRight()).toBe(true)
  })

  it("extends the same deadline over a stalled body and cancels its reader", async () => {
    vi.useFakeTimers()
    let cancelled = false
    const stream = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true
      },
    })
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(stream)),
    )
    const request = new RssClient("test", { timeoutMs: 40 }).fetchSubredditPosts("netsec", "new")
    await vi.advanceTimersByTimeAsync(40)
    expect((await request).isLeft()).toBe(true)
    expect(cancelled).toBe(true)
  })

  it("propagates explicit caller cancellation and recovers", async () => {
    let requestSignal: AbortSignal | undefined
    vi.stubGlobal(
      "fetch",
      vi.fn((_url, init) => {
        requestSignal = init.signal
        return new Promise(() => {})
      }),
    )
    const client = new RssClient("test", { maxPending: 1 })
    const controller = new AbortController()
    const request = client.fetchSubredditPosts("netsec", "new", undefined, 1, undefined, controller.signal)
    controller.abort()
    const result = await request
    expect(result.isLeft()).toBe(true)
    expect(
      result.fold(
        (error) => error.message,
        () => "unexpected success",
      ),
    ).toContain("cancelled")
    expect(requestSignal?.aborted).toBe(true)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => feedResponse()),
    )
    expect((await client.fetchSubredditPosts("netsec", "new")).isRight()).toBe(true)
  })

  it.each(["declared", "streamed"])("rejects %s bodies over the byte budget", async (mode) => {
    const fetchMock = vi.fn(
      async () => new Response(xml(), { headers: mode === "declared" ? { "content-length": "10000" } : {} }),
    )
    vi.stubGlobal("fetch", fetchMock)
    const result = await new RssClient("test", { maxResponseBytes: 32 }).fetchSubredditPosts("netsec", "new")
    expect(result.isLeft()).toBe(true)
    expect(
      result.fold(
        (error) => error.message,
        () => "unexpected success",
      ),
    ).toContain("body byte limit")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("releases slots after HTTP failures without retrying", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("rate", { status: 429 }))
      .mockImplementation(async () => feedResponse())
    vi.stubGlobal("fetch", fetchMock)
    const client = new RssClient("test", { maxPending: 1 })
    expect((await client.fetchSubredditPosts("netsec", "new")).isLeft()).toBe(true)
    expect((await client.fetchSubredditPosts("netsec", "new")).isRight()).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("evicts least-recently-used cache entries rather than retaining every cursor", async () => {
    const fetchMock = vi.fn(async () => feedResponse())
    vi.stubGlobal("fetch", fetchMock)
    const client = new RssClient("test", { maxCacheEntries: 2 })
    for (const cursor of ["t3_a", "t3_b", "t3_a", "t3_c", "t3_a", "t3_b"])
      await client.fetchSubredditPosts("netsec", "new", undefined, 1, cursor)
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it("does not cache pages larger than the cache byte budget", async () => {
    const fetchMock = vi.fn(async () => feedResponse())
    vi.stubGlobal("fetch", fetchMock)
    const client = new RssClient("test", { maxCacheBytes: 10 })
    await client.fetchSubredditPosts("netsec", "new")
    await client.fetchSubredditPosts("netsec", "new")
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("purges expired unrelated cursor keys on subsequent reads", async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => feedResponse()),
    )
    const client = new RssClient("test", { cacheTtlMs: 50 })
    await client.fetchSubredditPosts("netsec", "new", undefined, 1, "t3_a")
    await client.fetchSubredditPosts("netsec", "new", undefined, 1, "t3_b")
    await vi.advanceTimersByTimeAsync(51)
    await client.fetchSubredditPosts("netsec", "new", undefined, 1, "t3_c")
    expect((client as unknown as { cache: Map<string, unknown> }).cache.size).toBe(1)
  })

  it("rejects malformed cursor and pre-cancelled work before making a request", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    const client = new RssClient("test")
    expect((await client.fetchSubredditPosts("netsec", "new", undefined, 1, "garbage")).isLeft()).toBe(true)
    const controller = new AbortController()
    controller.abort()
    expect(
      (await client.fetchSubredditPosts("netsec", "new", undefined, 1, undefined, controller.signal)).isLeft(),
    ).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
