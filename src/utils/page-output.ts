import type { ContentResult } from "somamcp/node"

import type { Page } from "../types"

/** Empty source snapshots retain the same notices and cursors as nonempty pages. */
export function emptyPageResult(
  message: string,
  page: Page<unknown>,
  footer: string,
): ContentResult & { readonly structuredContent: Readonly<Record<string, unknown>> } {
  const metadata = {
    source: page.source ?? "api",
    returned_items: page.items.length,
    next_cursor: page.after ?? null,
    previous_cursor: page.before ?? null,
    notice: page.notice ?? null,
    exhaustive: false,
    empty_scope:
      page.source === "arctic"
        ? "archive_snapshot"
        : page.source === "local_archive"
          ? "imported_records"
          : "source_response",
    filter_coverage: page.filterCoverage ?? null,
  }
  return {
    content: [
      { type: "text", text: message + footer },
      { type: "text", text: JSON.stringify(metadata) },
    ],
    structuredContent: metadata,
  }
}
