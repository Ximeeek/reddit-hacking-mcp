import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ArcticShiftClient } from "../arctic-shift-client"

const NOW = Date.parse("2026-12-05T15:00:00Z")
const SECOND = NOW / 1000
const originalFetch = global.fetch
const NO_WAIT = { fallbackMs: 0, maxWaitMs: 0 }
const post = (index: number, title = "Unrelated record", offset = 0) => ({
  id: `fixture${offset + index}`,
  title,
  selftext: "Synthetic archive test data",
  subreddit: "fixture",
  author: "fixture_author",
  created_utc: SECOND - offset - index,
  score: 0,
  num_comments: 0,
  upvote_ratio: 0.5,
  is_self: true,
  over_18: false,
  edited: false,
  permalink: `/r/fixture/comments/fixture${offset + index}/`,
})
const fullPage = (title = "Unrelated record", offset = 0) =>
  Array.from({ length: 100 }, (_, index) => post(index, title, offset))
const response = (data: unknown, status = 200, error?: string) =>
  new Response(JSON.stringify({ data, ...(error ? { error } : {}) }), {
    status,
    headers: { "content-type": "application/json", "x-ratelimit-reset": "0" },
  })
const timeout = () => response(null, 422, "Timeout. Maybe slow down a bit")

describe("archive search recovery contract", () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    fetchMock.mockReset()
    global.fetch = fetchMock
  })
  afterEach(() => {
    global.fetch = originalFetch
    vi.useRealTimers()
  })

  it("returns explicit degraded scope and a cursor even when no matches occur", async () => {
    fetchMock
      .mockResolvedValueOnce(timeout())
      .mockResolvedValueOnce(timeout())
      .mockResolvedValueOnce(response(fullPage()))
    const page = (
      await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", { subreddit: "fixture" })
    ).orThrow()
    expect(page.items).toEqual([])
    expect(page.after).toBe(String(SECOND - 99))
    expect(page.searchCoverage).toMatchObject({
      status: "degraded",
      method: "bounded_archive_scan",
      scannedPosts: 100,
      matchedPosts: 0,
      returnedPosts: 0,
      complete: false,
      exhausted: false,
      nextCursor: page.after,
      upstreamError: { httpStatus: 422 },
      oldestPostAt: new Date((SECOND - 99) * 1000).toISOString(),
    })
  })

  it("does not claim to know how many records a successful keyword backend inspected", async () => {
    fetchMock.mockResolvedValueOnce(response([post(0, "needle")]))
    const page = (
      await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", { subreddit: "fixture" })
    ).orThrow()
    expect(page.searchCoverage).toMatchObject({ status: "ok", method: "archive_fulltext", returnedPosts: 1 })
    expect(page.searchCoverage?.scannedPosts).toBeUndefined()
  })

  it("recovers a transient timeout by retrying the identical keyword query before any listing", async () => {
    fetchMock.mockResolvedValueOnce(timeout()).mockResolvedValueOnce(response([post(0, "needle")]))
    const page = (
      await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
        subreddit: "fixture",
      })
    ).orThrow()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1]![0]).toBe(fetchMock.mock.calls[0]![0])
    expect(page.searchCoverage).toMatchObject({ status: "ok", method: "archive_fulltext", returnedPosts: 1 })
    expect(page.searchCoverage?.upstreamError).toBeUndefined()
  })

  it("stops at a permanent error during warm-up retry without switching searches", async () => {
    fetchMock.mockResolvedValueOnce(timeout()).mockResolvedValueOnce(response(null, 403, "Forbidden"))
    const result = await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
      subreddit: "fixture",
    })
    expect(result.swap().orThrow()).toMatchObject({ status: 403 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("uses small ascending keyword pages instead of the observed failing query shape", async () => {
    fetchMock.mockResolvedValueOnce(response(Array.from({ length: 5 }, (_, index) => post(index, "needle"))))
    const page = (
      await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
        subreddit: "fixture",
        limit: 100,
      })
    ).orThrow()
    const url = new URL(fetchMock.mock.calls[0]![0])
    expect(url.searchParams.get("sort")).toBe("asc")
    expect(url.searchParams.get("limit")).toBe("5")
    expect(page.items.map((item) => item.createdUtc)).toEqual([SECOND - 4, SECOND - 3, SECOND - 2, SECOND - 1, SECOND])
    expect(page.after).toBe(`as1:${SECOND}:0`)
    expect(page.searchCoverage).toMatchObject({
      status: "ok",
      method: "archive_fulltext",
      order: "asc",
      keywordPageSize: 5,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("preserves ascending direction and the original upper bound across keyword pages", async () => {
    const upper = String(SECOND + 1000)
    fetchMock
      .mockResolvedValueOnce(response(Array.from({ length: 5 }, (_, index) => post(index, "needle"))))
      .mockResolvedValueOnce(response([{ ...post(0, "needle"), id: "later", created_utc: SECOND + 1 }]))
    const client = new ArcticShiftClient("fixture", undefined, NO_WAIT)
    const first = (await client.searchPosts("needle", { subreddit: "fixture", after: upper })).orThrow()
    expect(first.after).toBe(`as1:${SECOND}:${upper}`)
    const next = (await client.searchPosts("needle", { subreddit: "fixture", after: first.after })).orThrow()
    const url = new URL(fetchMock.mock.calls[1]![0])
    expect(url.searchParams.get("after")).toBe(String(SECOND))
    expect(url.searchParams.get("before")).toBe(upper)
    expect(url.searchParams.get("sort")).toBe("asc")
    expect(next.items.map((item) => item.id)).toEqual(["later"])
    expect(next.after).toBeUndefined()
  })

  it("keeps scanning forwards if an ascending keyword continuation times out", async () => {
    const upper = String(SECOND + 1000)
    fetchMock
      .mockResolvedValueOnce(timeout())
      .mockResolvedValueOnce(timeout())
      .mockResolvedValueOnce(
        response(
          Array.from({ length: 100 }, (_, index) => ({
            ...post(index, index === 0 ? "needle" : "Unrelated"),
            created_utc: SECOND + index + 1,
          })),
        ),
      )
    const page = (
      await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
        subreddit: "fixture",
        after: `as1:${SECOND}:${upper}`,
      })
    ).orThrow()
    const url = new URL(fetchMock.mock.calls[2]![0])
    expect(url.searchParams.has("query")).toBe(false)
    expect(url.searchParams.get("sort")).toBe("asc")
    expect(url.searchParams.get("after")).toBe(String(SECOND))
    expect(url.searchParams.get("before")).toBe(upper)
    expect(page.after).toBe(`as1:${SECOND + 100}:${upper}`)
    expect(page.searchCoverage).toMatchObject({ status: "degraded", order: "asc", scannedPosts: 100, matchedPosts: 1 })
  })

  it("accepts an ascending continuation in explicit scan mode", async () => {
    fetchMock.mockResolvedValueOnce(response([{ ...post(0, "needle"), created_utc: SECOND + 1 }]))
    const page = (
      await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
        subreddit: "fixture",
        archiveMode: "scan",
        after: `as1:${SECOND}:0`,
      })
    ).orThrow()
    expect(new URL(fetchMock.mock.calls[0]![0]).searchParams.get("after")).toBe(String(SECOND))
    expect(page.searchCoverage).toMatchObject({ order: "asc", scannedPosts: 1 })
    expect(page.after).toBeUndefined()
  })

  it.each(["as1:broken:0", `as1:${SECOND}:${SECOND}`, `as1:${SECOND}:${SECOND - 1}`, "t3_abc", "123&query=injected"])(
    "rejects malformed or reversed search cursor %s before I/O",
    async (after) => {
      const result = await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
        subreddit: "fixture",
        after,
      })
      expect(result.swap().orThrow()._tag).toBe("ValidationError")
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it("rejects a non-progressing ascending keyword page instead of issuing a looping cursor", async () => {
    fetchMock.mockResolvedValueOnce(response([post(0, "needle")]))
    const result = await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
      subreddit: "fixture",
      after: `as1:${SECOND}:0`,
    })
    expect(result.isLeft()).toBe(true)
    expect(result.swap().orThrow().message).toContain("non-progressing")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("can explicitly scan without ever sending a keyword query", async () => {
    fetchMock.mockResolvedValueOnce(response([post(0, "needle"), post(1)]))
    const page = (
      await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
        subreddit: "fixture",
        archiveMode: "scan",
      })
    ).orThrow()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(new URL(fetchMock.mock.calls[0]![0]).searchParams.has("query")).toBe(false)
    expect(page.items).toHaveLength(1)
    expect(page.searchCoverage).toMatchObject({ status: "sampled", exhausted: true, scannedPosts: 2 })
    expect(page.searchCoverage?.upstreamError).toBeUndefined()
  })

  it("continues through an empty page to find a result on the next page", async () => {
    fetchMock.mockResolvedValueOnce(response(fullPage())).mockResolvedValueOnce(response([post(0, "needle", 100)]))
    const page = (
      await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
        subreddit: "fixture",
        archiveMode: "scan",
        scanPages: 2,
        timeFilter: "week",
      })
    ).orThrow()
    expect(page.items.map((item) => item.id)).toEqual(["fixture100"])
    expect(page.searchCoverage).toMatchObject({ pages: 2, scannedPosts: 101, matchedPosts: 1, exhausted: true })
    const second = new URL(fetchMock.mock.calls[1]![0])
    expect(second.searchParams.get("before")).toBe(String(SECOND - 99))
    expect(second.searchParams.get("after")).toBe("7d")
  })

  it("forwards scan controls through the production Reddit client", async () => {
    const { RedditClient } = await import("../reddit-client")
    fetchMock
      .mockResolvedValueOnce(response(fullPage()))
      .mockResolvedValueOnce(response([post(0, "EAC HWID report", 100)]))
    const result = await new RedditClient({
      clientId: "",
      clientSecret: "",
      userAgent: "fixture",
      authMode: "anonymous",
    }).searchReddit("EasyAntiCheat HWID", { subreddit: "fixture", archiveMode: "scan", scanPages: 2 })
    expect(result.orThrow().items).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("reports that safe keyword order overrides an explicitly requested newest sort", async () => {
    const { RedditClient } = await import("../reddit-client")
    fetchMock.mockResolvedValueOnce(response([post(0, "needle")]))
    const result = await new RedditClient({
      clientId: "",
      clientSecret: "",
      userAgent: "fixture",
      authMode: "anonymous",
    }).searchReddit("needle", { subreddit: "fixture", sort: "new" })
    expect(result.orThrow().notice).toContain('oldest-first; sort="new" was ignored')
  })

  it("preserves the diagnostic query-timeout cause when the bounded scan also fails", async () => {
    fetchMock.mockImplementation(async () => timeout())
    const result = await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
      subreddit: "fixture",
    })
    expect(result.isLeft()).toBe(true)
    expect(result.swap().orThrow().message).toContain("Bounded scan also failed")
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it("does not return a successful empty sample if the query consumes the entire budget", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    let clock = NOW
    fetchMock.mockImplementationOnce(async () => {
      clock += 40_000
      vi.setSystemTime(clock)
      return timeout()
    })
    const result = await new ArcticShiftClient("fixture", undefined, NO_WAIT, { now: () => clock }).searchPosts(
      "needle",
      { subreddit: "fixture" },
    )
    expect(result.isLeft()).toBe(true)
    expect(result.swap().orThrow().message).toContain("No archive records were inspected")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("does not advance beyond matches omitted by the result limit", async () => {
    fetchMock.mockResolvedValueOnce(response(Array.from({ length: 6 }, (_, index) => post(index, "needle"))))
    const page = (
      await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
        subreddit: "fixture",
        archiveMode: "scan",
        limit: 2,
      })
    ).orThrow()
    expect(page.items.map((item) => item.id)).toEqual(["fixture0", "fixture1"])
    expect(page.after).toBe(String(SECOND - 1))
    expect(page.searchCoverage).toMatchObject({
      matchedPosts: 6,
      returnedPosts: 2,
      exhausted: false,
      stopReason: "result_limit",
    })
  })

  it("preserves results and the retry cursor when a later scan page fails", async () => {
    fetchMock
      .mockResolvedValueOnce(response([post(0, "needle"), ...fullPage().slice(1)]))
      .mockResolvedValue(response(null, 403, "Forbidden"))
    const page = (
      await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
        subreddit: "fixture",
        archiveMode: "scan",
        scanPages: 3,
      })
    ).orThrow()
    expect(page.items).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(page.after).toBe(String(SECOND - 99))
    expect(page.searchCoverage).toMatchObject({
      status: "degraded",
      pages: 1,
      stopReason: "scan_error",
      scanError: { httpStatus: 403 },
    })
  })

  it("reports a first-page scan failure as an error, never as an empty sample", async () => {
    fetchMock.mockResolvedValue(response(null, 403, "Forbidden"))
    const result = await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
      subreddit: "fixture",
      archiveMode: "scan",
    })
    expect(result.isLeft()).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each(["auto", "scan"] as const)(
    "never retries an access denial mentioning timeout in %s mode",
    async (archiveMode) => {
      fetchMock.mockImplementation(async () => response(null, 403, "Timeout during access check"))
      const result = await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
        subreddit: "fixture",
        archiveMode,
      })
      expect(result.isLeft()).toBe(true)
      expect(result.swap().orThrow()).toMatchObject({ status: 403 })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    },
  )

  it("temporarily avoids repeated keyword failures and retries after cooldown expires", async () => {
    let clock = NOW
    fetchMock.mockImplementation(async (raw: string) =>
      new URL(raw).searchParams.has("query") ? timeout() : response(fullPage()),
    )
    const client = new ArcticShiftClient("fixture", undefined, NO_WAIT, { now: () => clock })
    await client.searchPosts("needle", { subreddit: "fixture" })
    const second = (await client.searchPosts("needle", { subreddit: "fixture" })).orThrow()
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(second.searchCoverage).toMatchObject({ status: "degraded", fallbackReason: "keyword_cooldown" })
    clock += 60_001
    await client.searchPosts("needle", { subreddit: "fixture" })
    expect(fetchMock).toHaveBeenCalledTimes(7)
  })

  it("does not disable a healthy query after a different phrase times out in the same subreddit", async () => {
    fetchMock.mockImplementation(async (raw: string) => {
      const query = new URL(raw).searchParams.get("query")
      if (query === "expensive") return timeout()
      return response(query ? [post(0, "healthy")] : fullPage())
    })
    const client = new ArcticShiftClient("fixture", undefined, NO_WAIT)
    await client.searchPosts("expensive", { subreddit: "fixture" })
    const healthy = (await client.searchPosts("healthy", { subreddit: "fixture" })).orThrow()
    expect(healthy.searchCoverage).toMatchObject({ status: "ok", method: "archive_fulltext", returnedPosts: 1 })
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it("stops scheduling pages when its time budget is spent", async () => {
    let clock = NOW
    fetchMock.mockImplementation(async () => {
      clock += 40_001
      return response(fullPage())
    })
    const page = (
      await new ArcticShiftClient("fixture", undefined, NO_WAIT, { now: () => clock }).searchPosts("needle", {
        subreddit: "fixture",
        archiveMode: "scan",
        scanPages: 3,
      })
    ).orThrow()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(page.searchCoverage).toMatchObject({ stopReason: "time_budget", pages: 1, scannedPosts: 100 })
    expect(page.after).toBe(String(SECOND - 99))
  })

  it("does not spin or issue a looping cursor when upstream repeats a page", async () => {
    fetchMock.mockImplementation(async () => response(fullPage()))
    const page = (
      await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
        subreddit: "fixture",
        archiveMode: "scan",
        scanPages: 3,
      })
    ).orThrow()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(page.after).toBeUndefined()
    expect(page.searchCoverage?.scanError?.message).toContain("non-progressing")
  })

  it.each([0, 4, 1.5, Number.NaN])("rejects invalid page budget %s before I/O", async (scanPages) => {
    const result = await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts("needle", {
      subreddit: "fixture",
      scanPages,
    })
    expect(result.swap().orThrow()._tag).toBe("ValidationError")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(['"exact phrase"', "author:alice needle", "needle OR other"])(
    "rejects unsupported archive operator syntax %s instead of silently changing meaning",
    async (query) => {
      const result = await new ArcticShiftClient("fixture", undefined, NO_WAIT).searchPosts(query, {
        subreddit: "fixture",
      })
      expect(result.swap().orThrow()._tag).toBe("ValidationError")
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )
})
