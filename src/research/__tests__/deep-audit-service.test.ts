import { Right } from "functype"
import { describe, expect, it, vi } from "vitest"

import type { RedditError } from "../../client/errors"
import type { Page, RedditPost } from "../../types"
import { currentRequestContext, runWithRequestContext } from "../../utils/request-context"
import { unicodeSafeSlice } from "../../utils/unicode-slice"
import { ResearchService } from "../service"

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const empty = () => Right<RedditError, Page<RedditPost>>({ items: [], source: "arctic" as const })
const options = { subreddits: ["lowlevel"] }

describe("research admission and total budgets", () => {
  it("caps admitted calls and recovers after cancellation", async () => {
    const controllers = [new AbortController(), new AbortController()]
    const reader = {
      listSubredditPosts: vi.fn(async () => {
        await pause(80)
        return empty()
      }),
    }
    const service = new ResearchService(reader, Date.now, { maxPending: 2, timeoutMs: 1000 })
    const first = service.search("kernel", { ...options, signal: controllers[0]!.signal }).catch((e: unknown) => e)
    const second = service.search("kernel", { ...options, signal: controllers[1]!.signal }).catch((e: unknown) => e)
    await expect(service.search("kernel", options)).rejects.toThrow("CLIENT_BUSY")
    controllers[1]!.abort()
    await second
    controllers[0]!.abort()
    await first
    const recovered = await service.search("kernel", options)
    expect(recovered.coverage.errors).toBe(0)
    expect(reader.listSubredditPosts).toHaveBeenCalledTimes(2)
  })

  it("expires queued work from admission, removes it and never invokes its reader", async () => {
    const reader = {
      listSubredditPosts: vi.fn(async () => {
        await pause(100)
        return empty()
      }),
    }
    const service = new ResearchService(reader, Date.now, { timeoutMs: 1000 })
    const firstAbort = new AbortController()
    const first = service.search("kernel", { ...options, signal: firstAbort.signal }).catch((e: unknown) => e)
    const parent = new AbortController()
    const second = runWithRequestContext({ signal: parent.signal, deadline: Date.now() + 25 }, () =>
      service.search("driver", options),
    ).catch((e: unknown) => e)
    expect(await second).toBeInstanceOf(Error)
    expect(reader.listSubredditPosts).toHaveBeenCalledTimes(1)
    firstAbort.abort()
    expect(await first).toBeInstanceOf(Error)
    await pause(110)
    expect(reader.listSubredditPosts).toHaveBeenCalledTimes(1)
  })

  it("propagates a shared admission deadline and stops after an ignored abort", async () => {
    let signal: AbortSignal | undefined
    let deadline = Infinity
    const reader = {
      listSubredditPosts: vi.fn(async () => {
        signal = currentRequestContext()?.signal
        deadline = currentRequestContext()?.deadline ?? Infinity
        await pause(80)
        return Right<RedditError, Page<RedditPost>>({ items: [], source: "arctic" as const, after: "1700000000" })
      }),
    }
    const service = new ResearchService(reader, Date.now, { timeoutMs: 25 })
    const admitted = Date.now()
    await expect(service.search("kernel", { ...options, pagesPerCommunity: 3 })).rejects.toThrow("deadline")
    expect(deadline - admitted).toBeLessThanOrEqual(30)
    expect(signal?.aborted).toBe(true)
    await pause(95)
    expect(reader.listSubredditPosts).toHaveBeenCalledTimes(1)
  })
})

describe("Unicode-safe research excerpts", () => {
  it("retains whole scalars at both window boundaries and preserves combining text", () => {
    expect(unicodeSafeSlice("a😀b", 2, 4)).toBe("b")
    expect(unicodeSafeSlice("a😀b", 0, 2)).toBe("a")
    expect(unicodeSafeSlice("e\u0301😀z", 0, 5)).toBe("e\u0301😀z")
  })

  it("does not emit an isolated high surrogate at the 700-unit excerpt edge", async () => {
    const post = {
      id: "abc",
      title: "kernel driver",
      selftext: `${"a".repeat(685)}😀tail`,
      subreddit: "lowlevel",
      author: "fixture",
      createdUtc: Date.now() / 1000 - 5,
      score: 0,
      numComments: 0,
      upvoteRatio: 1,
      over18: false,
      edited: false,
      isSelf: true,
      permalink: "/r/lowlevel/comments/abc/",
    } satisfies RedditPost
    const reader = {
      listSubredditPosts: vi.fn(async () =>
        Right<RedditError, Page<RedditPost>>({ items: [post], source: "arctic" as const }),
      ),
    }
    const result = await new ResearchService(reader).search("kernel driver", options)
    const excerpt = JSON.parse(JSON.stringify(result.results[0]!.excerpt)) as string
    expect(excerpt.length).toBeLessThanOrEqual(700)
    expect(excerpt.isWellFormed()).toBe(true)
    expect(result.results[0]!.matchedGroups).toEqual(["kernel", "driver"])
  })

  it("rejects mixed-source pages explicitly before indexing any rows", async () => {
    const post = {
      id: "abc",
      title: "kernel driver",
      subreddit: "different",
      author: "fixture",
      createdUtc: Date.now() / 1000 - 5,
      score: 0,
      numComments: 0,
      upvoteRatio: 1,
      over18: false,
      edited: false,
      isSelf: true,
      permalink: "/r/different/comments/abc/",
    } satisfies RedditPost
    const reader = {
      listSubredditPosts: vi.fn(async () => Right<RedditError, Page<RedditPost>>({ items: [post], source: "arctic" })),
    }
    const result = await new ResearchService(reader).search("kernel driver", options)
    expect(result.results).toEqual([])
    expect(result.coverage.communities[0]!.error).toContain("SOURCE_MISMATCH")
    expect(result.coverage.communities[0]!.scannedPosts).toBe(0)
  })
})
