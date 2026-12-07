import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { RedditClient } from "../client/reddit-client"
import { LocalArchive } from "../local-archive"

const NOW = Date.parse("2026-12-05T18:00:00Z")
const SECOND = NOW / 1000
const post = (
  id: string,
  title = "HWID report",
  selftext = "",
  created = SECOND - 10,
  subreddit = "ReverseEngineering",
) => ({
  id,
  title,
  selftext,
  created_utc: created,
  subreddit,
  author: "fixture_author",
  score: 0,
})

describe.skipIf(Number(process.versions.node.split(".")[0]) < 24)("persistent local archive", () => {
  let store: LocalArchive
  const originalFetch = global.fetch
  beforeEach(() => {
    store = new LocalArchive(":memory:", { now: () => NOW })
  })
  afterEach(() => {
    store.close()
    global.fetch = originalFetch
  })

  it("preserves unknown metrics and missing attribution through local JSON storage", () => {
    store.importPosts(
      [
        {
          ...post("unknown"),
          score: null,
          upvoteRatio: null,
          numComments: null,
          author: "[unknown]",
          missingAuthor: true,
        },
        { ...post("zero"), score: 0, upvote_ratio: 0, num_comments: 0 },
      ],
      "metric_fixture",
    )
    expect(store.getPost("unknown")).toMatchObject({
      score: null,
      upvoteRatio: null,
      numComments: null,
      missingAuthor: true,
    })
    expect(store.getPost("zero")).toMatchObject({ score: 0, upvoteRatio: 0, numComments: 0 })
    expect(store.search("HWID").items.find((item) => item.id === "unknown")).toMatchObject({
      score: null,
      upvoteRatio: null,
      numComments: null,
    })
  })

  it("retains null snake-case metric precedence and rejects malformed supplied metrics atomically", () => {
    store.importPosts(
      [{ ...post("nulls"), upvote_ratio: null, upvoteRatio: 1, num_comments: null, numComments: 100 }],
      "metric_fixture",
    )
    expect(store.getPost("nulls")).toMatchObject({ upvoteRatio: null, numComments: null })
    expect(() => store.importPosts([{ ...post("bad"), score: "not a number" }], "invalid_metrics")).toThrow(
      "numeric metric",
    )
    expect(store.stats().indexedPosts).toBe(1)
  })

  it("finds imported historical HWID posts without a network request", () => {
    store.importPosts([post("a1", "Older HWID report", "", 1433949174)], "synthetic_unit_fixture")
    const network = vi.fn().mockRejectedValue(new Error("Network disabled"))
    global.fetch = network
    const page = store.search("HWID", { subreddit: "reverseengineering" })
    expect(page.items.map((item) => item.id)).toEqual(["a1"])
    expect(page.source).toBe("local_archive")
    expect(page.searchCoverage).toMatchObject({
      method: "local_fulltext",
      status: "ok",
      localIndex: { indexedPosts: 1, scopePosts: 1 },
    })
    expect(network).not.toHaveBeenCalled()
  })

  it("retains explicit archive mode while local execution stays not applicable", () => {
    store.importPosts([post("a1")], "synthetic_unit_fixture")
    expect(store.search("HWID", { archiveMode: "scan" }).searchCoverage?.requestedMode).toBe("scan")
    expect(store.search("HWID").searchCoverage?.requestedMode).toBe("auto")
  })

  it("normalizes EAC product spellings without equating Faceit with EAC", () => {
    store.importPosts(
      [post("a1", "EAC analysis", "Contains HWID details"), post("a2", "Faceit HWID analysis")],
      "synthetic_unit_fixture",
    )
    expect(store.search("EasyAntiCheat HWID").items.map((item) => item.id)).toEqual(["a1"])
    expect(store.search("Easy Anti-Cheat HWID").items.map((item) => item.id)).toEqual(["a1"])
    expect(store.search("HWID").items).toHaveLength(2)
  })

  it("searches body text and identifier components", () => {
    store.importPosts([post("a1", "FortiShield_74.sys", "get_hwid_value")], "synthetic_unit_fixture")
    expect(store.search("FortiShield HWID").items).toHaveLength(1)
  })

  it("post-filters tokenization so C++ does not become C", () => {
    store.importPosts([post("a1", "C compiler HWID"), post("a2", "C++ compiler HWID")], "synthetic_unit_fixture")
    expect(store.search("C++ HWID").items.map((item) => item.id)).toEqual(["a2"])
  })

  it("updates existing records and removes stale full-text entries", () => {
    store.importPosts([post("a1")], "synthetic_unit_fixture")
    store.importPosts([post("a1", "Kernel driver report")], "synthetic_unit_fixture_update")
    expect(store.search("HWID").items).toEqual([])
    expect(store.search("kernel driver").items).toHaveLength(1)
    expect(store.stats().indexedPosts).toBe(1)
  })

  it("validates an entire import batch before committing any record", () => {
    store.importPosts([post("a1")], "synthetic_unit_fixture")
    expect(() => store.importPosts([post("a2"), {}], "bad_fixture")).toThrow("requires")
    expect(store.stats().indexedPosts).toBe(1)
    expect(store.stats().sources).not.toContain("bad_fixture")
  })

  it("paginates same-second matches without losing or repeating an id", () => {
    store.importPosts([post("a1"), post("a2"), post("a3")], "synthetic_unit_fixture")
    const first = store.search("HWID", { limit: 1 })
    const second = store.search("HWID", { limit: 1, after: first.after })
    const third = store.search("HWID", { limit: 1, after: second.after })
    expect([first, second, third].flatMap((page) => page.items.map((item) => item.id))).toEqual(["a3", "a2", "a1"])
    expect(third.after).toBeUndefined()
  })

  it("binds cursors to the query and community scope", () => {
    store.importPosts(
      [post("a1"), post("a2"), post("a3", "HWID report", "", SECOND - 5, "netsec")],
      "synthetic_unit_fixture",
    )
    const first = store.search("HWID", { subreddit: "ReverseEngineering", limit: 1 })
    expect(() => store.search("driver", { subreddit: "ReverseEngineering", after: first.after })).toThrow(
      "changed query scope",
    )
    expect(() => store.search("HWID", { subreddit: "netsec", after: first.after })).toThrow("changed query scope")
  })

  it("keeps a relative time window stable across continuation calls", () => {
    let clock = NOW
    store.close()
    store = new LocalArchive(":memory:", { now: () => clock })
    store.importPosts(
      [post("a1", "HWID one", "", SECOND - 3600), post("a2", "HWID two", "", SECOND - 7200)],
      "synthetic_unit_fixture",
    )
    const first = store.search("HWID", { timeFilter: "week", limit: 1 })
    clock += 14 * 86400000
    expect(
      store.search("HWID", { timeFilter: "week", limit: 1, after: first.after }).items.map((item) => item.id),
    ).toEqual(["a2"])
  })

  it("reports missing local coverage instead of pretending a whole-Reddit zero", () => {
    expect(() => store.search("HWID")).toThrow("Import or sync data first")
    store.importPosts([post("a1")], "synthetic_unit_fixture")
    expect(() => store.search("HWID", { subreddit: "netsec" })).toThrow("No local posts indexed")
    const absent = store.search("FortiClient")
    expect(absent.items).toEqual([])
    expect(absent.searchCoverage?.localIndex?.scopePosts).toBe(1)
    expect(absent.searchCoverage?.complete).toBe(false)
  })

  it.each(['"HWID"', "author:alice", "HWID OR EAC", "...", ""])("rejects unsupported query %s", (query) => {
    store.importPosts([post("a1")], "synthetic_unit_fixture")
    expect(() => store.search(query)).toThrow()
  })

  it("rejects corrupted cursor versions and missing ids", () => {
    store.importPosts([post("a1"), post("a2")], "synthetic_unit_fixture")
    const first = store.search("HWID", { limit: 1 })
    const cursor = JSON.parse(Buffer.from(first.after!.slice(4), "base64url").toString("utf8")) as Record<
      string,
      unknown
    >
    const encode = (value: Record<string, unknown>) => `la1.${Buffer.from(JSON.stringify(value)).toString("base64url")}`
    expect(() => store.search("HWID", { after: encode({ ...cursor, v: 2 }) })).toThrow("Invalid local cursor")
    expect(() => store.search("HWID", { after: encode({ ...cursor, id: undefined }) })).toThrow("Invalid local cursor")
  })

  it("persists data and serves the production Reddit client with fetch disabled", async () => {
    const directory = mkdtempSync(join(tmpdir(), "reddit-local-unit-"))
    const database = join(directory, "archive.sqlite")
    const writer = new LocalArchive(database)
    writer.importPosts([post("a1", "HWID persisted")], "synthetic_unit_fixture")
    writer.close()
    const network = vi.fn().mockRejectedValue(new Error("Network disabled"))
    global.fetch = network
    const client = new RedditClient({
      clientId: "",
      clientSecret: "",
      userAgent: "fixture",
      authMode: "anonymous",
      localArchiveDb: database,
    })
    try {
      const result = (await client.searchReddit("HWID", { subreddit: "ReverseEngineering" })).orThrow()
      expect(result.items.map((item) => item.id)).toEqual(["a1"])
      expect(result.searchCoverage?.method).toBe("local_fulltext")
      expect((await client.getPost("a1", "ReverseEngineering")).orThrow().title).toBe("HWID persisted")
      expect(network).not.toHaveBeenCalled()
    } finally {
      client.closeLocalArchive()
      if (resolve(dirname(directory)) === resolve(tmpdir()) && basename(directory).startsWith("reddit-local-unit-"))
        rmSync(directory, { recursive: true, force: true })
    }
  })
})
