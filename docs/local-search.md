# Offline local post search

Post search can use a persistent SQLite FTS5 index instead of the external
Arctic Shift keyword endpoint. It makes no network requests during post search
or reading an indexed post. Other MCP tools, including `research_search` and
comment reads, retain their existing backends.

The local feature requires **Node.js 24+**. Remote-only MCP operation remains
compatible with Node 22+. The database uses the built-in SQLite module; no
database server, API key, port, or additional dependency is required.

## Create and populate the index

```powershell
pnpm build
pnpm archive:sync --subreddit ReverseEngineering --pages 3
pnpm archive:status
pnpm archive:search --query HWID --subreddit ReverseEngineering
```

Synchronization uses public chronological listings, not the failing keyword
search. It reads at most 100 posts per page and accepts 1–50 pages per command
(default 3). Progress is saved so the next invocation backfills older pages.
`--refresh` reads recent pages without replacing the saved backfill cursor.
Source failures preserve the records already imported; queries against the
local index continue to work.

Recent pages need not contain a requested historical topic. Import additional
known post IDs or existing Reddit/Arctic Shift post dumps:

```powershell
pnpm archive:fetch --ids 39b0x0,1ci7y3a,1l10j8f,1xiiam6
pnpm archive:import --file C:\data\posts.jsonl
pnpm archive:import --file C:\data\posts.jsonl.gz
pnpm archive:import --file C:\data\posts.jsonl.zst
```

Imports stream JSONL, gzip or Zstandard files. Each line must contain a post
object with `id`, `subreddit`, `title`, and `created_utc` (or `createdUtc`).
Updates replace the indexed version of an existing ID, including its text.
Each batch is atomic. If a large file fails after earlier completed batches,
those batches remain available; importing it again is idempotent by post ID.
Corrupt input exits with an error rather than claiming a complete import.

## MCP selection

The default database is `.local/reddit-archive.sqlite`, resolved relative to
the installed package, **independently of the client's working directory**.
In keyless mode, the default `REDDIT_SEARCH_BACKEND=auto` uses it when present;
otherwise it preserves the remote behavior. A running MCP process needs to
be restarted to load a newly built implementation or changed configuration.

Explicit environment settings:

```text
REDDIT_AUTH_MODE=anonymous
REDDIT_SEARCH_BACKEND=local
REDDIT_LOCAL_ARCHIVE_DB=C:/Users/jakub/Documents/reddit-mcp/.local/reddit-archive.sqlite
```

Use `REDDIT_SEARCH_BACKEND=arctic` to explicitly select the old remote backend.
An explicitly selected missing, invalid or empty local index produces an
actionable error; it does not silently send the query to a remote service.

In local mode, `search_reddit` post queries and `get_reddit_post` use SQLite.
The local post search can span all imported communities if `subreddit` is
omitted. It requires all non-filler query groups and recognizes the existing
EAC/EasyAntiCheat aliases. It sorts newest-first. Opaque local cursors retain
the query scope and timestamp/ID position, including posts sharing a timestamp.

## Coverage and limitations

Responses state `backend: "local_sqlite"`, `method: "local_fulltext"`, the
number of indexed records in total and in the selected scope, imported date
range, source labels, and evaluated candidate count. `exhaustive: false`
always refers to Reddit-wide coverage, even when the local query is exhausted.

An empty local query means no matches in the imported records. It never means
that the discussion does not exist elsewhere on Reddit. An unindexed
community or an empty database is reported as missing coverage, not an empty
whole-Reddit search. Search covers post titles and bodies; it does not fetch
linked articles, executables, or comments.

The query has a bounded candidate budget. If that budget is reached, the
response retains a cursor even with zero matches. Database updates and imports
are separate operations; no whole-Reddit mirror or automatic freshness is
implied. The database and imported records are ignored by Git.

## Verification

`pnpm test:mcp` includes a local SQLite stdio test with network access disabled.
It verifies CLI import (plain/gzip/Zstd), persistence, HWID search, EAC aliases,
same-timestamp pagination, local post reads, honest empty results, and cursor
scope checks. Synthetic fixtures are confined to temporary test databases.

### Real-data verification in this checkout

On December 5, 2026, the package-local index was populated with 306 real
archived posts: 300 chronological records and six explicitly fetched
historical HWID records. No synthetic test fixtures were imported into that
database.

A fresh production MCP process was launched from a different working
directory with all network fetches disabled, without an explicit database
path or backend setting. Default auto-detection selected the package-local
SQLite index. The checks returned:

- `HWID`: six matches, `status: ok`, `method: local_fulltext`.
- `FortiClient`: one match from the local index.
- `EasyAntiCheat HWID`: zero matches in the 306 imported records, with honest
  local coverage and no whole-Reddit absence claim.
- Indexed post reads worked with the network disabled.
- Restarting MCP preserved the same six HWID matches.
- The network-attempt log contained zero requests.

The full unit suite passed 390 tests. The stdio suites passed both the
existing remote recovery cases and the network-disabled local cases,
including gzip/Zstandard import and rejection of corrupt input.

The full local proof is stored in the ignored artifact
`.local/local-search-validation/2026-12-05T17-02-07-127Z/results.json`.
Counts describe this imported dataset, not Reddit as a whole.
