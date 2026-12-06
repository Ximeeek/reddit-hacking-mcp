import { describe, expect, it } from "vitest"

import type { Page, RedditPost, SearchCoverage } from "../../types"
import { archiveSearchResult } from "../archive-search-result"

const coverage: SearchCoverage = {
  method: "bounded_archive_scan",
  order: "desc",
  status: "degraded",
  scannedPosts: 100,
  matchedPosts: 0,
  returnedPosts: 0,
  pages: 1,
  complete: false,
  exhausted: false,
  requestedMode: "auto",
  observedAt: "2026-12-05T15:00:00.000Z",
  pageBudget: 1,
  timeBudgetMs: 40_000,
  stopReason: "page_limit",
  oldestPostAt: "2026-11-21T12:00:00.000Z",
  newestPostAt: "2026-12-05T12:00:00.000Z",
  upstreamError: { message: "Timeout", httpStatus: 422, occurredAt: "2026-12-05T15:00:00.000Z" },
}

describe("archive search tool response", () => {
  const page: Page<RedditPost> = { items: [], source: "arctic", after: "1795250894", searchCoverage: coverage }

  it("leads empty scans with their limitation and preserves continuation", () => {
    const result = archiveSearchResult(page, "needle", " in r/fixture", "", "")
    const text = result.content[0]
    expect(text.type).toBe("text")
    if (text.type !== "text") throw new Error("Expected text content")
    expect(text.text).toMatch(/^# Limited archive scan — degraded search/)
    expect(text.text).not.toContain("No results found")
    expect(text.text).toContain("Inspected 100")
    expect(text.text).toContain(coverage.oldestPostAt)
    expect(text.text).toContain(coverage.newestPostAt)
    expect(text.text).toContain('after="1795250894"')
    expect(text.text).toContain('archive_mode="scan"')
    expect(result.structuredContent).toMatchObject({
      status: "degraded",
      inspected_posts: 100,
      matched_posts: 0,
      next_cursor: "1795250894",
      exhaustive: false,
      upstream_error: { http_status: 422 },
    })
    const json = result.content[1]
    expect(json.type).toBe("text")
    if (json.type !== "text") throw new Error("Expected JSON text content")
    expect(JSON.parse(json.text)).toEqual(result.structuredContent)
  })

  it("reports local requested and effective modes independently", () => {
    const result = archiveSearchResult(
      {
        items: [],
        source: "local_archive",
        searchCoverage: {
          ...coverage,
          method: "local_fulltext",
          requestedMode: "scan",
          localIndex: { indexedPosts: 1, scopePosts: 1, sources: [], inspectedCandidates: 0 },
        },
      },
      "needle",
      "",
      "",
      "",
    )
    expect(result.structuredContent).toMatchObject({
      requested_archive_mode: "scan",
      effective_archive_mode: "not_applicable",
    })
  })

  it("does not invent inspected records or date coverage for upstream keyword results", () => {
    const result = archiveSearchResult(
      {
        ...page,
        after: undefined,
        searchCoverage: {
          ...coverage,
          status: "ok",
          method: "archive_fulltext",
          order: "asc",
          keywordPageSize: 5,
          scannedPosts: undefined,
          matchedPosts: undefined,
          oldestPostAt: undefined,
          newestPostAt: undefined,
          upstreamError: undefined,
        },
      },
      "needle",
      "",
      "",
      "",
    )
    expect(result.structuredContent).toMatchObject({
      status: "ok",
      result_order: "oldest_first",
      keyword_page_size: 5,
      inspected_posts: null,
      matched_posts: null,
      effective_date_range: null,
      exhaustive: false,
      next_cursor: null,
    })
    expect(result.content[0]).toMatchObject({ type: "text", text: expect.stringContaining("oldest first") })
  })
})
