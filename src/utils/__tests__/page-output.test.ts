import { describe, expect, it } from "vitest"

import { emptyPageResult } from "../page-output"

describe("empty page source integrity (F04)", () => {
  it("keeps archive notices, cursors, scope and effective filters with zero items", () => {
    const filters = {
      requestedSort: "top",
      effectiveSort: "new",
      requestedTimeFilter: "hour",
      effectiveTimeFilter: "hour",
    }
    const result = emptyPageResult(
      "No archived records returned.",
      {
        items: [],
        source: "arctic",
        after: "aw1.fixture",
        notice: "RSS failed; archive ranking unavailable.",
        filterCoverage: filters,
      },
      "\nContinue aw1.fixture.\nArchive snapshot; RSS failed.",
    )
    expect(result.structuredContent).toMatchObject({
      source: "arctic",
      returned_items: 0,
      next_cursor: "aw1.fixture",
      empty_scope: "archive_snapshot",
      exhaustive: false,
      filter_coverage: filters,
    })
    expect(result.content[0]).toEqual({ type: "text", text: expect.stringContaining("Archive snapshot; RSS failed.") })
    const json = result.content[1]
    if (json?.type !== "text") throw new Error("Expected metadata")
    expect(JSON.parse(json.text)).toEqual(result.structuredContent)
  })
  it("distinguishes an empty imported index from live source absence", () => {
    expect(
      emptyPageResult("No imported matches.", { items: [], source: "local_archive" }, "").structuredContent,
    ).toMatchObject({ empty_scope: "imported_records", next_cursor: null, exhaustive: false })
  })
})
