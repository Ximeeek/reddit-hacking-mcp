import { afterEach, describe, expect, it, vi } from "vitest"

import { runWithRequestContext } from "../../utils/request-context"
import { archiveTimestampParam } from "../archive-window"
import { ArcticRequestBudget } from "../arctic-request"
import { ArcticShiftClient } from "../arctic-shift-client"
import { HttpError } from "../errors"
import { RedditClient } from "../reddit-client"
import { ResponseCache } from "../response-cache"
import { anon, comment, post } from "./audit-fixtures"

const NO_WAIT = { fallbackMs: 0, maxWaitMs: 0 }
const flush = () => new Promise((resolve) => setImmediate(resolve))
const data = () => Response.json({ data: [post()] })
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("D01 Arctic supported all-history date boundaries", () => {
  it.each(["community-new", "ranked-all", "user-posts", "user-comments"])(
    "%s first page and continuation retain supported epoch and frozen upper bound",
    async (mode) => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date("2026-12-06T12:00:00Z"))
      const fetch = vi.fn(async (_url: string) =>
        Response.json({ data: mode === "user-comments" ? [comment()] : [post()] }),
      )
      vi.stubGlobal("fetch", fetch)
      const client = new ArcticShiftClient("fixture", undefined, NO_WAIT)
      const read = (after?: string) =>
        mode === "user-comments"
          ? client.getUserComments("fixture", 1, after, "all", "new")
          : mode === "user-posts"
            ? client.getUserPosts("fixture", 1, after, "all", "new")
            : client.listSubredditPosts(
                "testing",
                1,
                after,
                undefined,
                mode === "community-new" ? "week" : "all",
                mode === "community-new" ? "new" : "top",
              )
      const first = (await read()).orThrow()
      const firstUrl = new URL(fetch.mock.calls[0]![0] as string)
      expect(firstUrl.searchParams.get("after")).toBe("1970-01-01T00:00:00.000Z")
      expect(first.after).toMatch(/^aw1:all:/)
      vi.setSystemTime(new Date("2026-12-06T12:30:00Z"))
      const second = (await read(first.after)).orThrow()
      const secondUrl = new URL(fetch.mock.calls[1]![0] as string)
      expect(secondUrl.searchParams.get("after")).toBe(firstUrl.searchParams.get("after"))
      expect(second.filterCoverage?.untilUtc).toBe(first.filterCoverage?.untilUtc)
      expect(Number(secondUrl.searchParams.get("before"))).toBeLessThan(Number(firstUrl.searchParams.get("before")))
    },
  )

  it("keeps ordinary numeric timestamps and emits ISO for tiny epochs", () => {
    expect(archiveTimestampParam(0)).toBe("1970-01-01T00:00:00.000Z")
    expect(archiveTimestampParam(1)).toBe("1970-01-01T00:00:01.000Z")
    expect(archiveTimestampParam(1700000000)).toBe("1700000000")
  })

  it.each(["browse", "ranked-all-fallback", "user-posts", "user-comments"])(
    "default client %s emits supported dates on first and continued pages",
    async (mode) => {
      const fetch = vi.fn(async (url: string) =>
        url.includes(".rss")
          ? new Response("retired", { status: 410 })
          : Response.json({ data: mode === "user-comments" ? [comment()] : [post()] }),
      )
      vi.stubGlobal("fetch", fetch)
      const client = new RedditClient(anon)
      const read = (after?: string) =>
        mode === "user-posts"
          ? client.getUserPosts("fixture", { limit: 1, after })
          : mode === "user-comments"
            ? client.getUserComments("fixture", { limit: 1, after })
            : mode === "browse"
              ? client.browseSubreddit("testing", "new", "week", 1, after)
              : client.getTopPosts("testing", "all", 1, after)
      const first = (await read()).orThrow()
      expect(first.after).toMatch(/^aw1:all:/)
      const firstUrl = new URL(fetch.mock.calls.at(-1)![0])
      expect(firstUrl.searchParams.get("after")).toBe("1970-01-01T00:00:00.000Z")
      const second = (await read(first.after)).orThrow()
      const secondUrl = new URL(fetch.mock.calls.at(-1)![0])
      expect(secondUrl.searchParams.get("after")).toBe(firstUrl.searchParams.get("after"))
      expect(second.filterCoverage?.untilUtc).toBe(first.filterCoverage?.untilUtc)
    },
  )

  it("uses supported zero epoch for explicit range reads", async () => {
    const fetch = vi.fn(async (_url: string) => Response.json({ data: [] }))
    vi.stubGlobal("fetch", fetch)
    expect(
      (
        await new ArcticShiftClient("fixture").listSubredditPosts("testing", 1, undefined, {
          since: 0,
          until: 1700000000,
        })
      ).isRight(),
    ).toBe(true)
    expect(new URL(fetch.mock.calls[0]![0]).searchParams.get("after")).toBe("1970-01-01T00:00:00.000Z")
  })
})

describe("D10 HTTP status survives noncanonical Arctic error bodies", () => {
  it.each([
    '{"data":null,"error":"rate limit"}',
    '{"error":"rate limit"}',
    "",
    "rate limit",
    '{"data":null,"error":42}',
  ])("429 retries once with body %s", async (body) => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(body, { status: 429 }))
      .mockResolvedValueOnce(data())
    vi.stubGlobal("fetch", fetch)
    expect((await new ArcticShiftClient("fixture", undefined, NO_WAIT).listSubredditPosts("testing")).isRight()).toBe(
      true,
    )
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it.each(['{"data":null,"error":"database timed out"}', '{"error":"database timed out"}', "database timed out"])(
    "503 timeout still retries and retains status: %s",
    async (body) => {
      const fetch = vi.fn(async () => new Response(body, { status: 503 }))
      vi.stubGlobal("fetch", fetch)
      const error = (await new ArcticShiftClient("fixture", undefined, NO_WAIT).listSubredditPosts("testing"))
        .swap()
        .orThrow()
      expect(error).toBeInstanceOf(HttpError)
      expect(error).toMatchObject({ status: 503 })
      expect(error.message).toContain("database timed out")
      expect(fetch).toHaveBeenCalledTimes(2)
    },
  )

  it.each([400, 422])("keeps HTTP %i invalid query separate from timeout policy", async (status) => {
    const fetch = vi.fn(async () => new Response('{"error":"after must be a valid date"}', { status }))
    vi.stubGlobal("fetch", fetch)
    const error = (await new ArcticShiftClient("fixture", undefined, NO_WAIT).listSubredditPosts("testing"))
      .swap()
      .orThrow()
    expect(error).toMatchObject({ status })
    expect(error.message).toContain("valid date")
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("allows malformed timeout envelopes to trigger explicit bounded scan recovery", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"error":"database timed out"}', { status: 503 }))
      .mockResolvedValueOnce(new Response("database timed out", { status: 503 }))
      .mockResolvedValueOnce(data())
    vi.stubGlobal("fetch", fetch)
    const page = (
      await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("Fixture", { subreddit: "testing" })
    ).orThrow()
    expect(page.searchCoverage).toMatchObject({
      status: "degraded",
      upstreamError: { httpStatus: 503 },
      method: "bounded_archive_scan",
    })
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it("does not accept a malformed success envelope", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ rows: [] })),
    )
    const error = (await new ArcticShiftClient("fixture", undefined, NO_WAIT).listSubredditPosts("testing"))
      .swap()
      .orThrow()
    expect(error.message).toContain("invalid response envelope")
  })

  it("bounds text diagnostics and preserves its non-success status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("x".repeat(5000), { status: 400 })),
    )
    const error = (await new ArcticShiftClient("fixture", undefined, NO_WAIT).listSubredditPosts("testing"))
      .swap()
      .orThrow()
    expect(error).toMatchObject({ status: 400 })
    expect(error.message.length).toBeLessThan(300)
  })
})

describe("D05 Arctic bounded bodies and admission", () => {
  it.each(["declared", "chunked", "text-only"])(
    "rejects oversized %s bodies and recovers next request",
    async (mode) => {
      const body = JSON.stringify({ data: [], padding: "x".repeat(1000) })
      const overflow =
        mode === "text-only"
          ? { status: 200, headers: new Headers(), text: async () => body }
          : new Response(body, { headers: mode === "declared" ? { "content-length": String(body.length) } : {} })
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(overflow)
        .mockResolvedValueOnce(Response.json({ data: [] }))
      vi.stubGlobal("fetch", fetch)
      const client = new ArcticShiftClient("fixture", undefined, NO_WAIT, {}, { maxBodyBytes: 1000 })
      expect((await client.listSubredditPosts("testing")).swap().orThrow().message).toContain("RESPONSE_TOO_LARGE")
      expect((await client.listSubredditPosts("testing")).isRight()).toBe(true)
    },
  )

  it("accepts exactly the default byte budget and rejects one additional byte", async () => {
    const base = JSON.stringify({ data: [], padding: "" })
    const exact = JSON.stringify({ data: [], padding: "x".repeat(4_000_000 - base.length) })
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(exact))
      .mockResolvedValueOnce(new Response(`${exact} `))
    vi.stubGlobal("fetch", fetch)
    const client = new ArcticShiftClient("fixture", undefined, NO_WAIT)
    expect((await client.listSubredditPosts("testing")).isRight()).toBe(true)
    expect((await client.listSubredditPosts("testing")).swap().orThrow().message).toContain("RESPONSE_TOO_LARGE")
  })

  it("admits at most 32 pending reads and releases counters after every outcome", async () => {
    const release: Array<() => void> = []
    const fetch = vi.fn(
      () => new Promise<Response>((resolve) => release.push(() => resolve(Response.json({ data: [] })))),
    )
    vi.stubGlobal("fetch", fetch)
    const client = new ArcticShiftClient("fixture", undefined, NO_WAIT)
    const pending = Array.from({ length: 32 }, () => client.listSubredditPosts("testing"))
    expect((await client.listSubredditPosts("testing")).swap().orThrow().message).toContain("CLIENT_BUSY")
    expect(fetch).toHaveBeenCalledTimes(32)
    release.forEach((resolve) => resolve())
    expect((await Promise.all(pending)).every((result) => result.isRight())).toBe(true)
    fetch.mockImplementation(async () => Response.json({ data: [] }))
    expect((await client.listSubredditPosts("testing")).isRight()).toBe(true)
  })

  it("bounds an ignored abort and cancels any late response stream without caching it", async () => {
    vi.useFakeTimers()
    let finish: (response: Response) => void = () => undefined
    const cancel = vi.fn()
    const fetch = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            finish = resolve
          }),
      )
      .mockImplementation(async () => Response.json({ data: [] }))
    vi.stubGlobal("fetch", fetch)
    const client = new ArcticShiftClient(
      "fixture",
      new ResponseCache({ maxBytes: 1_000_000 }),
      NO_WAIT,
      {},
      { timeoutMs: 20, maxPending: 1 },
    )
    const pending = client.listSubredditPosts("testing")
    await vi.advanceTimersByTimeAsync(21)
    expect((await pending).swap().orThrow().message).toContain("REQUEST_TIMEOUT")
    finish(new Response(new ReadableStream({ cancel })))
    await vi.advanceTimersByTimeAsync(0)
    expect(cancel).toHaveBeenCalledTimes(1)
    expect((await client.listSubredditPosts("testing")).isRight()).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("bounds a slow streamed body and cancels its reader", async () => {
    vi.useFakeTimers()
    const cancel = vi.fn()
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new ReadableStream({ cancel }))),
    )
    const client = new ArcticShiftClient("fixture", undefined, NO_WAIT, {}, { timeoutMs: 20 })
    const pending = client.listSubredditPosts("testing")
    await vi.advanceTimersByTimeAsync(21)
    expect((await pending).swap().orThrow().message).toContain("REQUEST_TIMEOUT")
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it("uses request cancellation for waits, fetches and cache publication", async () => {
    const controller = new AbortController()
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"error":"rate limit"}', { status: 429 }))
      .mockResolvedValueOnce(Response.json({ data: [] }))
    vi.stubGlobal("fetch", fetch)
    const client = new ArcticShiftClient("fixture", new ResponseCache({ maxBytes: 10000 }), {
      fallbackMs: 1000,
      maxWaitMs: 1000,
    })
    const pending = runWithRequestContext({ signal: controller.signal, deadline: Date.now() + 5000 }, () =>
      client.listSubredditPosts("testing"),
    )
    await flush()
    controller.abort(new Error("cancelled transport test"))
    expect((await pending).swap().orThrow().message).toContain("cancelled transport test")
    expect(fetch).toHaveBeenCalledTimes(1)
    expect((fetch.mock.calls[0]![1] as RequestInit).signal?.aborted).toBe(true)
    expect((await client.listSubredditPosts("testing")).isRight()).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("rejects pre-cancelled and expired contexts without any backend admission", async () => {
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    const controller = new AbortController()
    controller.abort(new Error("cancelled before admission"))
    const client = new ArcticShiftClient("fixture", undefined, NO_WAIT)
    const aborted = await runWithRequestContext({ signal: controller.signal, deadline: Date.now() + 5000 }, () =>
      client.listSubredditPosts("testing"),
    )
    expect(aborted.swap().orThrow().message).toContain("cancelled before admission")
    const expired = await runWithRequestContext(
      { signal: new AbortController().signal, deadline: Date.now() - 1 },
      () => client.listSubredditPosts("testing"),
    )
    expect(expired.swap().orThrow().message).toContain("REQUEST_TIMEOUT")
    expect(fetch).not.toHaveBeenCalled()
  })

  it("retains the earlier external absolute deadline across retries", async () => {
    vi.useFakeTimers()
    const fetch = vi.fn(async () => new Response('{"error":"rate limit"}', { status: 429 }))
    vi.stubGlobal("fetch", fetch)
    const client = new ArcticShiftClient("fixture", undefined, { fallbackMs: 100, maxWaitMs: 100 })
    const result = await runWithRequestContext(
      { signal: new AbortController().signal, deadline: Date.now() + 50 },
      () => client.listSubredditPosts("testing"),
    )
    expect(result.swap().orThrow().message).toContain("Retry exceeds")
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("validates all request budgets", () => {
    expect(() => new ArcticRequestBudget({ maxPending: 0 })).toThrow("Invalid Arctic")
    expect(() => new ArcticRequestBudget({ timeoutMs: Infinity })).toThrow("Invalid Arctic")
    expect(() => new ArcticRequestBudget({ maxBodyBytes: 1.5 })).toThrow("Invalid Arctic")
  })

  it("does not turn a cancelled keyword request into a cooldown or launch fallback pages", async () => {
    const controller = new AbortController()
    const fetch = vi
      .fn()
      .mockImplementationOnce(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true })
          }),
      )
      .mockResolvedValueOnce(data())
    vi.stubGlobal("fetch", fetch)
    const client = new ArcticShiftClient("fixture", undefined, NO_WAIT)
    const pending = runWithRequestContext({ signal: controller.signal, deadline: Date.now() + 5000 }, () =>
      client.searchPosts("Fixture", { subreddit: "testing" }),
    )
    await flush()
    controller.abort(new Error("This operation was aborted"))
    expect((await pending).swap().orThrow().message).toContain("aborted")
    expect(fetch).toHaveBeenCalledTimes(1)
    const recovered = (await client.searchPosts("Fixture", { subreddit: "testing" })).orThrow()
    expect(recovered.searchCoverage?.method).toBe("archive_fulltext")
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
