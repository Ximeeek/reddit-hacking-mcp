import { Option } from "functype"
import type { ContentResult } from "somamcp/node"

import type { Page, RedditPost, SearchSourceError } from "../types"

const errorDetails = (error?: SearchSourceError) =>
  error ? { message: error.message, occurred_at: error.occurredAt, http_status: error.httpStatus ?? null } : null
const SEARCHED_FIELDS: readonly string[] = ["title", "selftext"]

/** Keep coverage in both MCP structuredContent and a JSON text block for older clients. */
export function archiveSearchResult(
  page: Page<RedditPost>,
  query: string,
  location: string,
  results: string,
  disclaimer: string,
): ContentResult & { readonly structuredContent: Readonly<Record<string, unknown>> } {
  const coverage = Option(page.searchCoverage).orThrow(new Error("Archive search response requires coverage metadata."))
  const scan = coverage.method === "bounded_archive_scan"
  const local = coverage.method === "local_fulltext"
  const localInfo = local
    ? Option(coverage.localIndex).orThrow(new Error("Local search requires index coverage."))
    : undefined
  const range =
    coverage.oldestPostAt && coverage.newestPostAt
      ? { oldest_post_at: coverage.oldestPostAt, newest_post_at: coverage.newestPostAt }
      : null
  const metadata = {
    status: coverage.status,
    method: coverage.method,
    backend: local ? "local_sqlite" : "arctic_shift",
    local_index: localInfo ?? null,
    result_order: coverage.order === "asc" ? "oldest_first" : "newest_first",
    keyword_page_size: coverage.keywordPageSize ?? null,
    query,
    observed_at: coverage.observedAt,
    requested_archive_mode: coverage.requestedMode,
    effective_archive_mode: local ? "not_applicable" : scan ? "scan" : "auto",
    inspected_posts: coverage.scannedPosts ?? null,
    matched_posts: coverage.matchedPosts ?? null,
    returned_posts: coverage.returnedPosts,
    scanned_pages: scan ? coverage.pages : null,
    effective_date_range: range,
    page_budget: coverage.pageBudget,
    time_budget_ms: coverage.timeBudgetMs,
    stop_reason: coverage.stopReason,
    source_exhausted: coverage.exhausted,
    next_cursor: page.after ?? null,
    continuation_archive_mode: page.after ? (local ? coverage.requestedMode : scan ? "scan" : "auto") : null,
    exhaustive: false,
    matching: scan || local ? "all_query_groups_with_aliases" : "upstream_keyword_search",
    searched_fields: SEARCHED_FIELDS,
    upstream_error: errorDetails(coverage.upstreamError),
    scan_error: errorDetails(coverage.scanError),
    fallback_reason: coverage.fallbackReason ?? null,
    keyword_cooldown_until: coverage.cooldownUntil ?? null,
  }
  const heading = local
    ? "Local archive search results"
    : scan
      ? coverage.status === "degraded"
        ? "Limited archive scan — degraded search"
        : "Limited archive scan"
      : "Archive keyword search results"
  const scope = localInfo
    ? `Returned ${coverage.returnedPosts} matching posts from the local SQLite index, newest first. No network requests were made. The index contains ${localInfo.indexedPosts} posts in total and ${localInfo.scopePosts} in the selected community scope. Indexed scope dates (UTC): ${localInfo.oldestPostAt} — ${localInfo.newestPostAt}. Checked ${localInfo.inspectedCandidates} candidate records for this page. Coverage is limited to imported data, not all Reddit history.`
    : scan
      ? `Inspected ${coverage.scannedPosts} archived posts across ${coverage.pages} page(s); matched ${coverage.matchedPosts}; returned ${coverage.returnedPosts}.\n\nActual inspected post dates (UTC): ${range ? `${range.oldest_post_at} — ${range.newest_post_at}` : "none (the archive listing was empty)"}.\n\nThis is not an exhaustive search. Only titles and Reddit post bodies were searched, not linked articles or comments.`
      : `Returned ${coverage.returnedPosts} archived posts, ${coverage.order === "asc" ? "oldest" : "newest"} first. Keyword requests use pages of at most ${coverage.keywordPageSize ?? 5} matches to avoid the observed expensive query shape. The number of records inspected by the upstream keyword engine is unknown. This page does not establish exhaustive archive or Reddit coverage.`
  const failure = coverage.upstreamError ? `\n\nFull-text search unavailable: ${coverage.upstreamError.message}` : ""
  const interrupted = coverage.scanError ? `\n\nScan interrupted: ${coverage.scanError.message}` : ""
  const continuation = page.after
    ? local
      ? `\n\nMore imported records may match. Continue with the same query, subreddit and time_filter, after="${page.after}", archive_mode="${coverage.requestedMode}". Archive mode is not applicable to the selected local backend.`
      : scan
        ? `\n\nMore archive pages may be available; matching posts are not guaranteed. Continue with the same query, subreddit and time_filter, after="${page.after}", archive_mode="scan", and the desired scan_pages budget.`
        : `\n\nMore archive results may be available. Continue with the same query, subreddit and time_filter, after="${page.after}", archive_mode="auto". The opaque cursor preserves the search direction; do not replace it with a timestamp.`
    : ""
  const empty = local
    ? "No matches in the imported local index."
    : scan
      ? "No matches in the inspected archive sample."
      : "No matches returned by the archive keyword search."
  return {
    content: [
      {
        type: "text",
        text: `# ${heading} for: "${query}"${location}\n\n${scope}${failure}${interrupted}\n\n${results || empty}${continuation}${disclaimer}`,
      },
      { type: "text", text: JSON.stringify(metadata) },
    ],
    structuredContent: metadata,
  }
}
