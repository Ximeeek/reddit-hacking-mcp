import { Left, Right } from "functype"
import { describe, expect, it, vi } from "vitest"

import { HttpError, type RedditError } from "../../client/errors"
import type { Page, RedditPost } from "../../types"
import { COMMUNITIES, inferTopic, selectCommunities, selectSearchCommunities } from "../catalog"
import { ResearchService } from "../service"

const NOW = Date.parse("2026-12-05T12:00:00Z")
const post = (id: string, title: string, subreddit = "ReverseEngineering", time = NOW / 1000 - 100): RedditPost => ({
  id,
  title,
  subreddit,
  author: "fixture_author",
  selftext: "Synthetic test content",
  createdUtc: time,
  score: 0,
  numComments: 0,
  upvoteRatio: 0,
  over18: false,
  edited: false,
  isSelf: true,
  permalink: `/r/${subreddit}/comments/${id}/fixture/`,
})
const page = (items: readonly RedditPost[], after?: string): Page<RedditPost> => ({
  items,
  source: "arctic",
  ...(after ? { after } : {}),
})

describe("curated source selection", () => {
  it("routes anti-cheat wording and excludes historical communities by default", () => {
    expect(inferTopic("kernel driver bypass ac")).toBe("anti_cheat")
    expect(selectCommunities("anti_cheat").some((item) => item.name === "ReverseEngineering")).toBe(true)
    expect(selectCommunities("anti_cheat").some((item) => item.tier === "historical")).toBe(false)
    expect(selectCommunities("anti_cheat", true).some((item) => item.name === "anticheat")).toBe(true)
  })
  it("does not recommend an unverified community merely for its name", () => {
    expect(COMMUNITIES.some((item) => item.name === "WindowsKernel")).toBe(false)
    expect(COMMUNITIES.every((item) => item.examples.length > 0 && item.checkedAt.length > 0)).toBe(true)
  })
})

describe("bounded research search", () => {
  it("searches bounded defaults when the eligible catalogue has more than six communities", async () => {
    const reader = { listSubredditPosts: vi.fn().mockResolvedValue(Right(page([]))) }
    const result = await new ResearchService(reader, () => NOW).search("CTF learning", {
      topic: "security_learning",
    })
    expect(reader.listSubredditPosts).toHaveBeenCalledTimes(selectSearchCommunities("security_learning").length)
    expect(result.selection.mode).toBe("prioritized_catalogue")
    expect(result.selection.additionalCuratedCommunities.length).toBeGreaterThan(0)
    expect(result.coverage.communities.length).toBeLessThanOrEqual(6)
  })

  it("includes reference sources only on opt-in without exceeding the request bound", async () => {
    const reader = { listSubredditPosts: vi.fn().mockResolvedValue(Right(page([]))) }
    const result = await new ResearchService(reader, () => NOW).search("kernel driver", {
      topic: "windows_kernel",
      includeHistorical: true,
    })
    expect(result.selection.selectedCommunities).toContain("vrd")
    expect(result.selection.selectedCommunities.length).toBeLessThanOrEqual(6)
  })

  it("keeps explicit selections and rejects an oversized manual request before reading", async () => {
    const reader = { listSubredditPosts: vi.fn().mockResolvedValue(Right(page([]))) }
    const service = new ResearchService(reader, () => NOW)
    await expect(
      service.search("kernel", { subreddits: ["one", "two", "three", "four", "five", "six", "seven"] }),
    ).rejects.toThrow("six")
    expect(reader.listSubredditPosts).not.toHaveBeenCalled()
    const result = await service.search("kernel", { subreddits: ["lowlevel"] })
    expect(result.selection.mode).toBe("explicit_communities")
    expect(result.selection.selectedCommunities).toEqual(["lowlevel"])
  })

  it("reports partial group matches and excludes classifieds", async () => {
    const listSubredditPosts = vi
      .fn()
      .mockResolvedValue(
        Right(
          page([
            post("abc1", "A Windows kernel driver"),
            post("abc2", "Kernel driver bypassing EAC"),
            post("abc3", "Selling kernel driver bypass EAC"),
            post("abc4", "Bread recipes"),
          ]),
        ),
      )
    const service = new ResearchService({ listSubredditPosts }, () => NOW)
    const result = await service.search("kernel driver bypass ac", { subreddits: ["ReverseEngineering"] })
    expect(result.results.map((item) => item.id)).toEqual(["abc2", "abc1"])
    expect(result.results[0]!.match).toBe("all_query_groups")
    expect(result.results[1]!.missingGroups).toEqual(["bypass", "ac"])
    expect(result.coverage.exhaustiveRedditSearch).toBe(false)
    expect(result.coverage.scannedPosts).toBe(4)
    expect(result.coverage.communities[0]!.exhausted).toBe(true)
    expect(listSubredditPosts).toHaveBeenCalledTimes(1)
  })
  it("requires every group when strict mode is selected", async () => {
    const reader = { listSubredditPosts: vi.fn().mockResolvedValue(Right(page([post("abc1", "kernel driver")]))) }
    const result = await new ResearchService(reader, () => NOW).search("kernel driver bypass", {
      subreddits: ["ReverseEngineering"],
      strict: true,
    })
    expect(result.results).toEqual([])
  })
  it("caps pages, deduplicates posts and returns a continuation cursor", async () => {
    const reader = {
      listSubredditPosts: vi
        .fn()
        .mockResolvedValueOnce(Right(page([post("abc1", "kernel driver")], "1796462000")))
        .mockResolvedValueOnce(Right(page([post("abc1", "kernel driver")], "1796461000"))),
    }
    const result = await new ResearchService(reader, () => NOW).search("kernel driver", {
      subreddits: ["ReverseEngineering"],
      pagesPerCommunity: 2,
    })
    expect(reader.listSubredditPosts).toHaveBeenCalledTimes(2)
    expect(result.results).toHaveLength(1)
    expect(result.coverage.scannedPosts).toBe(1)
    expect(result.nextBeforeByCommunity).toEqual({ reverseengineering: "1796461000" })
    expect(reader.listSubredditPosts.mock.calls[1]![2]).toBe("1796462000")
  })
  it("stops all subsequent requests after a real rate limit", async () => {
    const reader = { listSubredditPosts: vi.fn().mockResolvedValue(Left(new HttpError(429, "Rate limited"))) }
    const result = await new ResearchService(reader, () => NOW).search("kernel driver", {
      subreddits: ["ReverseEngineering", "lowlevel"],
    })
    expect(reader.listSubredditPosts).toHaveBeenCalledTimes(1)
    expect(result.coverage.errors).toBe(2)
    expect(result.coverage.communities[1]!.error).toContain("Skipped")
  })
  it("keeps useful partial evidence when another community fails", async () => {
    const reader = {
      listSubredditPosts: vi
        .fn()
        .mockResolvedValueOnce(Left(new HttpError(503, "Unavailable")))
        .mockResolvedValueOnce(Right(page([post("abc1", "kernel driver", "lowlevel")]))),
    }
    const result = await new ResearchService(reader, () => NOW).search("kernel driver", {
      subreddits: ["ReverseEngineering", "lowlevel"],
    })
    expect(result.results).toHaveLength(1)
    expect(result.coverage.errors).toBe(1)
  })
  it("rejects name injection and unissued cursor formats before network access", async () => {
    const reader = { listSubredditPosts: vi.fn() }
    const service = new ResearchService(reader, () => NOW)
    await expect(service.search("kernel", { subreddits: ["../../api/v1/me"] })).rejects.toThrow()
    await expect(
      service.search("kernel", { subreddits: ["lowlevel"], beforeByCommunity: { lowlevel: "123&x=y" } }),
    ).rejects.toThrow()
    expect(reader.listSubredditPosts).not.toHaveBeenCalled()
  })
  it("does not spin on non-progressing pagination", async () => {
    const reader = {
      listSubredditPosts: vi
        .fn()
        .mockResolvedValue(Right(page([post("abc1", "kernel driver", "lowlevel")], "1796462000"))),
    }
    const result = await new ResearchService(reader, () => NOW).search("kernel driver", {
      subreddits: ["lowlevel"],
      pagesPerCommunity: 3,
    })
    expect(reader.listSubredditPosts).toHaveBeenCalledTimes(2)
    expect(result.coverage.communities[0]!.error).toContain("non-progressing")
  })
  it("serializes concurrent research calls", async () => {
    let running = 0
    let peak = 0
    const reader = {
      listSubredditPosts: vi.fn(async () => {
        running++
        peak = Math.max(peak, running)
        await new Promise((resolve) => setTimeout(resolve, 1))
        running--
        return Right<RedditError, Page<RedditPost>>(page([]))
      }),
    }
    const service = new ResearchService(reader, () => NOW)
    await Promise.all([
      service.search("kernel", { subreddits: ["lowlevel"] }),
      service.search("driver", { subreddits: ["lowlevel"] }),
    ])
    expect(peak).toBe(1)
  })
})

describe("live Reddit research", () => {
  it("routes live API research, expands BOLA and exposes unread original links", async () => {
    const reader = {
      source: "reddit_api" as const,
      listSubredditPosts: vi.fn(),
      searchLivePosts: vi.fn().mockImplementation(async (_query: string, subreddit: string) =>
        Right(
          page([
            {
              ...post(`p${subreddit.toLowerCase()}`, "Broken object level authorization", subreddit),
              isSelf: false,
              url: "https://example.org/original-disclosure",
            },
          ]),
        ),
      ),
    }
    const result = await new ResearchService(reader, () => NOW).search("BOLA", { strict: true })
    expect(result.topic).toBe("api_security")
    expect(result.selection.selectedCommunities).toContain("bugbounty")
    expect(result.selection.selectedCommunities).toContain("websecurityresearch")
    expect(result.selection.selectedCommunities).not.toContain("graphql")
    expect(reader.listSubredditPosts).not.toHaveBeenCalled()
    expect(reader.searchLivePosts.mock.calls[0]![0]).toContain('"broken object level authorization"')
    expect(result.results.length).toBeGreaterThan(0)
    expect(result.results[0]!.linkedResourceUrl).toBe("https://example.org/original-disclosure")
    expect(result.results[0]!.postKind).toBe("link_post")
    expect(result.evidenceScope.linkedResourcesRead).toBe(false)
    expect(result.evidenceScope.commentsSearched).toBe(false)
  })

  it("does not expose executable link schemes as linked resources", async () => {
    const reader = {
      listSubredditPosts: vi.fn().mockResolvedValue(
        Right(
          page([
            { ...post("bad", "IDOR", "bugbounty"), isSelf: false, url: "javascript:alert(1)" },
            {
              ...post("self", "IDOR", "bugbounty"),
              isSelf: true,
              url: "https://www.reddit.com/r/bugbounty/comments/self/",
            },
          ]),
        ),
      ),
    }
    const result = await new ResearchService(reader, () => NOW).search("IDOR", { subreddits: ["bugbounty"] })
    expect(result.results).toHaveLength(2)
    expect(result.results.every((item) => item.linkedResourceUrl === null)).toBe(true)
  })

  it("uses live search, expands EAC aliases and retains older Reddit matches", async () => {
    const reader = {
      source: "reddit_api" as const,
      listSubredditPosts: vi.fn(),
      searchLivePosts: vi
        .fn()
        .mockResolvedValue(Right(page([post("abc1", "EAC HWID report", "ReverseEngineering", 1433949174)]))),
    }
    const result = await new ResearchService(reader, () => NOW).search("EasyAntiCheat HWID", {
      subreddits: ["ReverseEngineering"],
      strict: true,
    })
    expect(reader.listSubredditPosts).not.toHaveBeenCalled()
    expect(reader.searchLivePosts).toHaveBeenCalledTimes(1)
    const query = reader.searchLivePosts.mock.calls[0]![0] as string
    expect(query).toContain('"EasyAntiCheat"')
    expect(query).toContain('"eac"')
    expect(query).toContain(" AND ")
    expect(result.results).toHaveLength(1)
    expect(result.results[0]!.source).toBe("reddit_api")
    expect(result.method).toBe("live_reddit_search")
    expect(result.coverage.requestedSince).toBeNull()
    expect(result.coverage.exhaustiveRedditSearch).toBe(false)
  })

  it("accepts Reddit fullnames and rejects archive cursors in live mode", async () => {
    const reader = {
      source: "reddit_api" as const,
      listSubredditPosts: vi.fn(),
      searchLivePosts: vi.fn().mockResolvedValue(Right(page([post("abc1", "HWID report")], "t3_abc1"))),
    }
    const service = new ResearchService(reader, () => NOW)
    const result = await service.search("HWID", { subreddits: ["ReverseEngineering"], pagesPerCommunity: 1 })
    expect(result.nextBeforeByCommunity).toEqual({ reverseengineering: "t3_abc1" })
    await service.search("HWID", {
      subreddits: ["ReverseEngineering"],
      beforeByCommunity: result.nextBeforeByCommunity as Record<string, string>,
    })
    expect(reader.searchLivePosts.mock.calls[1]![3]).toBe("t3_abc1")
    await expect(
      service.search("HWID", {
        subreddits: ["ReverseEngineering"],
        beforeByCommunity: { reverseengineering: "1796462000" },
      }),
    ).rejects.toThrow("Reddit post fullnames")
    expect(reader.listSubredditPosts).not.toHaveBeenCalled()
  })

  it("keeps live access failures explicit without using an archive reader", async () => {
    const reader = {
      source: "reddit_api" as const,
      listSubredditPosts: vi.fn(),
      searchLivePosts: vi.fn().mockResolvedValue(Left(new HttpError(403, "Reddit denied access"))),
    }
    const result = await new ResearchService(reader, () => NOW).search("HWID", {
      subreddits: ["ReverseEngineering"],
    })
    expect(result.results).toEqual([])
    expect(result.coverage.errors).toBe(1)
    expect(result.coverage.communities[0]!.error).toContain("Reddit denied access")
    expect(result.method).toBe("live_reddit_search")
    expect(reader.listSubredditPosts).not.toHaveBeenCalled()
  })
})
