# Reddit audit repairs - 6 December 2026

All Reddit implementation findings from the second reliability audit are fixed.
The original audit's live observations and synthetic fault ledgers remain dated
baseline evidence. This report describes the repaired wrapper and its checks.

| Finding | Repair                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F01     | A 401 invalidates the rejected cached token and performs one shared refresh before one retry. Concurrent requests share token exchange. Static tokens fail explicitly; second-401 and failed-refresh paths stay bounded.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| F02     | OAuth success bodies require a nonblank token and finite positive expiry. Authentication state is committed only after validation; malformed responses never produce Bearer undefined or partially authenticated startup.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| F03     | Ranked archive listings and top user activity enforce UTC creation windows in both upstream parameters and returned records. The aw1 cursor freezes the original range. Requested/effective time and sorting are separate. Non-ranking time semantics stay compatible: ineffective requested windows are reported as such. Archive ranking remains newest-first.                                                                                                                                                                                                                                                                                |
| F04     | Empty browse/top/user results retain source notices, effective filters, fallback errors, scope and available cursors. Empty threads preserve collapsed comment IDs and archive/sort notices. Empty expansion and rules responses retain their source caveats. No archive miss becomes a claim of current Reddit absence.                                                                                                                                                                                                                                                                                                                        |
| F05     | Every expanded comment is checked against the requested post and community where supplied; raw link_id and permalink coordinates are retained/verified. Mixed missing and mismatched comments generate an explicit error naming both groups. Invalid entity kinds fail.                                                                                                                                                                                                                                                                                                                                                                         |
| F06     | Exact post/user reads validate runtime shape and requested/resolved identity. Exact OAuth entity kinds and optional archive fullnames must agree. Reddit permalink scheme, host, post and community must match, including canonical /user/<author>/comments/<id> profile posts. Malformed archive members cannot become successful post objects.                                                                                                                                                                                                                                                                                                |
| F10     | Boundary-aware UTF-16 budgets preserve scalar values across post/comment/title/subreddit formatting, including tiny budgets and ellipses. Tests inspect actual decoded strings.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| F13     | Fatal startup failures set exit status 1. Corrupt SQLite has stable LOCAL_STORAGE_INVALID diagnostics, no MCP handshake and no hidden remote fallback.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| F14     | OAuth and RSS work now have admission, body, absolute deadline, AbortSignal and cleanup limits. Retry delays are bounded by the same OAuth operation deadline. RSS cache has byte/entry bounds, LRU eviction and global TTL cleanup. Existing Arctic protections are retained.                                                                                                                                                                                                                                                                                                                                                                  |
| F15     | Missing-body comment parents and surviving children retain context; Atom feeds validate template/permalink/ID/community/date; text and attributes receive complete entity decoding exactly once at the XML boundary. Typed text/html titles preserve their distinct semantics. Full RSS pages expose uncertain continuation. External /comments/ URLs stay external. Retry-After values are finite/nonnegative/bounded. Health identifies the actual backend and imported-only local scope; requested local archive_mode is preserved separately from not-applicable effective mode. Known semantic input errors return validation diagnostics. |

## Bounds and cancellation

- OAuth: at most 32 admitted operations plus one shared token exchange; 30-second
  absolute operation deadline, 4,000,000-byte response body, and at most 10 configured
  retry attempts (default three). Waits, forced refresh and streamed bodies consume
  the operation deadline. Redirects fail. The request boundary and exact-post API
  accept explicit cancellation signals.
- RSS: at most 32 requests, 15-second absolute fetch/body deadline, 4,000,000-byte
  response, no automatic retries. Cache: 128 entries / 8,000,000 bytes / 60-second TTL.
  Expired unrelated keys are purged on reads. Caller cancellation aborts network work.
- These defaults are application limits, not measured upstream service guarantees.
  Tests use gated local responses, never public concurrency/load probes.

## Verification

- **574 passing tests** across 21 files, **93 added** over the audited 481-test baseline.
- TypeScript, full-source ESLint, and full-source/scoped-script Prettier: pass.
- Production build and package dry run: pass.
- `pnpm test:mcp`: all five compiled stdio smoke suites pass. They cover the normal
  handshake/catalogue, archive search/recovery, isolated SQLite, synthetic OAuth,
  and 16 new end-to-end repair checks. All upstream replies in these runs are local
  synthetic fixtures; no external Reddit writes/private data were accessed.
- Production dependency audit: zero advisories. The transitive cross-spawn launcher
  resolves to 7.1.2 through the pnpm 12 workspace override.
- Independent bounded review caught the remaining typed-title/entity and health-scope
  gaps; both have dedicated checks. Actual literal &amp;copy; text is not double-decoded.

Recorded verification:
[audit-evidence/2026-12-06-repair-verification.json](audit-evidence/2026-12-06-repair-verification.json),
[unit tests](audit-evidence/2026-12-06-unit-tests.log),
[compiled MCP](audit-evidence/2026-12-06-compiled-mcp.log), and
[dependency audit](audit-evidence/2026-12-06-production-audit.log).
The recorded source commit precedes only this documentation/evidence commit.

Reproduce with `pnpm exec vitest run`, `pnpm exec tsc --noEmit`, `pnpm exec eslint src`,
`pnpm build`, `pnpm test:mcp`, and `pnpm audit --prod`.

## Preserved baseline and source constraints

Commit 30b74f8 preserves the preexisting local archive, live-search and related
research implementation before these repairs. It is a prerequisite, not an audit
fix. Seven unrelated preexisting research evidence documents remain byte-for-byte
unchanged and untracked; they were not swept into the repair commits. Existing
SQLite data and connection configuration were not changed.

No audited Reddit wrapper fix is deferred. Real OAuth approval, current RSS
availability, private data and external mutation behavior are not certified by
fixtures. Archive copies may be stale; timestamp-only upstream cursors can miss
same-second siblings. Local results cover imported posts only. Those limitations
remain explicit instead of becoming false completion or live-source claims.
Restart/reconnect existing MCP processes to load the rebuilt distribution.
