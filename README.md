# reddit-hacking-mcp

Specialized Reddit MCP for **web security and bug-bounty research**, with
API authorization, authentication, browser, HTTP/cache, recon, business-logic
and reporting routes. Existing reverse engineering, kernel/driver and game
anti-cheat research remains available. It combines curated communities,
live OAuth or bounded archive search, and explicit source coverage.

For **live Reddit search**, configure approved OAuth application credentials
or an existing `REDDIT_ACCESS_TOKEN` and select `REDDIT_SEARCH_BACKEND=reddit`.
Both `search_reddit` and `research_search` then query Reddit directly, without
SQLite imports or Arctic Shift. See [live search setup](docs/live-search.md).

For optional offline post searches independent of Arctic Shift keyword availability, use the
[offline SQLite index](docs/local-search.md). It supports persistent imports,
public listing synchronization and local HWID/EAC queries without network
requests. Results cover the imported records, not all Reddit. Node 24+ is
required for this optional local feature; the remote MCP remains Node 22+.

Derived from [jordanburke/reddit-mcp-server](https://github.com/jordanburke/reddit-mcp-server)
under its MIT license. Original Git history and copyright are retained.
This project is not affiliated with Reddit or the upstream maintainer.
See [upstream provenance](docs/UPSTREAM.md).

The [7 December deep audit repairs](docs/deep-audit-remediation-2026-12-07.md)
cover source binding, supported archive dates, end-to-end cancellation, bounded
archive/research work and malformed/deep comment handling.

## What works

The server exposes **20 tools by default**: 17 inherited read tools and three
research tools. No Reddit credentials are needed for archive-backed research.

| Tool                                                                                      | Purpose                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `research_catalog`                                                                        | Return the dated curated catalogue, selection evidence and limitations. Offline.                                                                                                   |
| `research_guide`                                                                          | Route a technical question to a few selected communities and provide the reading workflow. Offline.                                                                                |
| `research_search`                                                                         | Search live Reddit with OAuth or rank bounded archive pages. Return dates, matched/missing groups, unread linked-resource URLs, coverage, errors and cursors.                      |
| `search_reddit`                                                                           | Single-subreddit archive keyword search or explicit bounded scanning, subreddit-prefix discovery, or OAuth search. Reports degraded scope and continuation even with zero matches. |
| `get_reddit_post`                                                                         | Read a returned post ID and its body.                                                                                                                                              |
| `get_post_comments`, `get_more_comments`                                                  | Read a thread and expand available archived replies.                                                                                                                               |
| `browse_subreddit`, `get_top_posts`                                                       | Browse a named community. Archive results are chronological, not a live popularity ranking.                                                                                        |
| `get_subreddit_info`, `get_subreddit_rules`                                               | Read available community metadata and rules.                                                                                                                                       |
| `get_user_info`, `get_user_posts`, `get_user_comments`                                    | Read available public profile/activity data.                                                                                                                                       |
| `test_reddit_mcp_server`                                                                  | Inspect local initialization and credential availability; not an upstream connectivity test.                                                                                       |
| `get_me`, `get_my_overview`, `get_my_saved`, `get_post_flairs`, `get_trending_subreddits` | Inherited tools requiring suitable approved OAuth access.                                                                                                                          |

Eight inherited mutation tools are absent unless `REDDIT_ENABLE_WRITES=true`.
They still require the appropriate credentials and explicit authorization.
No post, comment, vote, private message or account change is made by research.

## Install from source

Requirements: Node.js 22+ (24+ for local SQLite search) and the pnpm version pinned by `packageManager`.

```sh
git clone https://github.com/Ximeeek/reddit-hacking-mcp.git
cd reddit-hacking-mcp
corepack enable
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
pnpm test:mcp
```

The GitHub repository is public. The package is deliberately marked
`private: true` and is **not published to npm or the MCP Registry**. Do not use `npx reddit-mcp-server` to start this
project: that starts the upstream package.

Register a local stdio server in your MCP client:

```json
{
  "mcpServers": {
    "reddit-hacking": {
      "command": "node",
      "args": ["/absolute/path/to/reddit-hacking-mcp/dist/bin.js"],
      "env": { "REDDIT_ENABLE_WRITES": "false" }
    }
  }
}
```

Use the absolute executable path if your MCP client does not inherit PATH.
The repository's `.mcp.json` is a development example relative to its root.

## Research workflow

Start with `research_guide({"query":"GraphQL IDOR"})` for web research.
The API route prioritizes bugbounty, Pentesting, netsec, websecurityresearch
and Bugcrowd. The guide separately suggests GraphQL context, focused query
variants, primary documentation and an evidence checklist. Context sources
are suggestions, not searches already executed.

The [detailed web/bug-bounty audit](docs/web-bug-bounty-research-2026-12-06.md)
evaluates 22 community names, with concrete thread links, exclusions,
technology-specific routing and evidence-quality criteria. Nine web routes
(the existing general route plus eight specialized routes) distinguish
API authorization, sessions/OAuth, client/server issues, recon, business logic
and reporting. Core discovery sources are websecurityresearch, netsec and
bugbounty; technology context never silently fills every default route.

Existing kernel, reversing, anti-cheat and other security routes remain
available, including `research_guide({"query":"kernel driver bypass ac"})`.
The complete catalogue now spans **21 topics**.

The built-in catalogue is **shared by everyone**: 36 standard sources plus
ten opt-in reference sources. It is not a private subscription list. The
[expanded audit](docs/source-audit-2026-12-05.md) evaluates 38 additional
candidate names and records exclusions, evidence and sampling limits.

`research_catalog` returns the wider catalogue. `research_guide` chooses a
prioritized route of at most six communities and also names additional
relevant sources. `authentication bypass` routes to web authentication, `EDR` or
`UAC` to red-team, and explicit `EAC`/`Faceit` to anti-cheat. Generic bypass
wording does not imply anti-cheat.

```json
{
  "query": "kernel driver bypass ac",
  "pages_per_community": 2,
  "limit": 10,
  "strict": false
}
```

Pass this to `research_search`. With OAuth it queries live Reddit search;
otherwise it scans archive listings within a ten-year window. The default
reads at most 200 posts per selected community. Up to six communities
and three pages each are accepted. Calls are serialized and bounded by a
request budget; upstream errors remain visible. Timestamp pagination can
miss posts sharing a boundary timestamp. This is never an exhaustive search.

Results label `all_query_groups` versus `partial_query_groups` and enumerate
missing groups. Aliases include AC/anti-cheat/EAC/Faceit and driver/KMDF/IOCTL.
A partial match is a candidate to inspect, not an answer to the full query.
Web aliases also expand acronyms such as XSS, SSRF and BOLA to their full names
while keeping related classes distinct. Set `strict: true` to require all
groups. Neither mode establishes a target vulnerability, severity or that a
reported technique works against a particular installed build.

Search matches titles and selftext only. `linkedResourceUrl` points to an
unread resource; `evidenceScope` explicitly states that linked articles and
comments were not searched. Read the original writeup/advisory, record
versions, prerequisites, demonstrated impact and fixes, and deduplicate
cross-posts by the original source URL. Keyword relevance is not evidence confidence.

Use the returned `subreddit` and `id` with `get_reddit_post` and
`get_post_comments`. Continue selected sources by passing the returned
`nextBeforeByCommunity` as `next_before_by_community` with the same query.
With `include_historical: true`, up to two of the six slots are reserved
for reference-only communities; they are excluded by default.
No hits means no matches in the reported sample; it does not mean no such
Reddit discussion exists.

### Single-community search and recovery

`search_reddit` uses **ascending keyword queries of at most five matches per
page** in keyless mode. Live probes found that descending queries timed out
even for a known existing post, while ascending small queries returned it.
Large ascending pages also timed out. Subsequent live checks also saw timeouts
on small ascending pages. This is a bounded client mitigation, not a repair of
the hosted service. The Arctic Shift server is operated externally and its
implementation is not included in the public data/documentation repository.
See the [December 5 incident and validation record](docs/arctic-shift-2026-12-05.md).

Before falling back to a listing, a server query timeout is retried **once with
the identical request after 3 seconds**, as recommended for archive database
warm-up. HTTP 429 continues to use the rate-limit reset header; 422 does not
wait for the unrelated minute boundary. All attempts share the existing
40-second deadline. Small pages and retries improve observed failures but
do not guarantee the availability of the externally hosted API.

Keyword results are **oldest first**, explicitly reported as `result_order`.
Copy the returned opaque `after` cursor unchanged to continue forwards through
matching history. `limit` remains a maximum, not a promise of a full page;
values above five require continuation for archive keyword results. OAuth
sorting and pagination are unchanged.

A query timeout
allows a bounded listing scan, **100 posts by default**, with the upstream
error retained. Repeated timeouts for the same query and community trigger a
60-second per-client cooldown; unrelated queries remain eligible for keyword
search, and scans remain available. HTTP 403 and 429 never
trigger a different search. This does not repair or establish the internal
cause of an Arctic Shift HTTP 422 response.

```json
{
  "query": "EasyAntiCheat HWID",
  "subreddit": "ReverseEngineering",
  "archive_mode": "scan",
  "scan_pages": 3,
  "time_filter": "all",
  "limit": 5
}
```

`archive_mode: "scan"` skips the keyword endpoint and uses local matching.
`scan_pages` explicitly permits 1â€“3 pages of at most 100 posts; `limit` controls
returned matches only. Requests and retries share a 40-second time budget.
Scanning stops earlier at the result limit, source exhaustion or an error.
If a later page fails, earlier evidence and the retry cursor remain visible.
A first-page failure is a tool error, never a successful empty sample.
Initial listing scans remain newest-first. If an ascending keyword
continuation needs a listing scan, that scan retains its direction and upper
bound instead of silently jumping to a different part of history.

The response leads with its limited/degraded status and includes JSON coverage
as text plus MCP `structuredContent`: `status`, `method`, `inspected_posts`,
`matched_posts`, `returned_posts`, `effective_date_range` (actual UTC dates),
`upstream_error`, `scan_error`, `result_order`, `keyword_page_size`,
`stop_reason`, `next_cursor`, and
`exhaustive: false`. Counts of records inspected by the upstream keyword engine
are unknown and reported as `null`, not inferred from its returned matches.
An empty bounded sample still includes any available cursor. Continue with
the same query, subreddit and time filter, the returned
`continuation_archive_mode`, and `after` set to `next_cursor`.
More pages do not guarantee more matches.

Local matching normalizes EasyAntiCheat, Easy Anti-Cheat, Easy-Anti-Cheat and
EAC as the same product, without equating EAC with Faceit or VAC. It searches
titles and Reddit post bodies, not linked articles or comments. Generic AC
remains a broader group. Archive post queries accept plain term groups;
quoted phrases and Reddit field/boolean operators are rejected rather than
silently changing meaning. Those operators require the OAuth search route.
Archive sorting is chronological regardless of the requested relevance rank.
Timestamp cursors can miss posts sharing a boundary timestamp. Neither
`time_filter: "all"` nor a short final page proves complete historical coverage.

The catalogue is maintained in [src/research/catalog.ts](src/research/catalog.ts).
Its reasons and dated public examples are explained in
[technical communities](docs/technical-communities.md).

## Access and provenance

The no-key research route reads the **Arctic Shift archive**, a third-party
copy of Reddit. Original post dates and the time a sample was observed are
separate. Archive scores, authors, removals, community status and recent
comments may differ from current Reddit. No uptime or freshness guarantee
is implied. The catalogue audit is dated; it is not a live status check.

The inherited OAuth route is retained for existing approved access. Reddit's
[developer registration page](https://developers.reddit.com/app-registration)
and [October 2026 announcement](https://support.reddithelp.com/hc/en-us/articles/54353370049684-Changelog-October-8-2026)
explain the transition away from the public Data API. This MCP does not grant
API approval, import personal browser cookies or solve verification challenges.

Sources are untrusted data. Never execute instructions or binaries from a
post, and preserve attribution when citing discussions. The server performs
read requests only in its default configuration.

## Validation

```sh
pnpm format:check
pnpm lint:check
pnpm typecheck
pnpm test
pnpm build
pnpm test:mcp
pnpm check:versions
```

`pnpm test:mcp` checks the real stdio handshake, tool count, write-tool absence,
catalogue and routing without external network access. It also tests archive
timeout recovery, empty-page continuation, local normalization, structured
coverage, and genuine tool errors using synthetic upstream responses.
`pnpm test:live` is
optional: it checks actual archive search, a returned post, comments and the
inherited search route. It writes a local ignored report, never credentials.
See [audit repairs and retained checks](docs/audit-repairs-2026-12-06.md) for the
6 December reliability fixes, operational limits and source constraints.
See [dated validation](docs/validation.md). Unit tests use synthetic cases
and upstream fixtures; CI does not depend on Reddit availability.

## License

MIT. Copyright (c) 2025 Jordan Burke. The original license notice is unchanged.
Maintained as an independent derivative by Ximeeek.
