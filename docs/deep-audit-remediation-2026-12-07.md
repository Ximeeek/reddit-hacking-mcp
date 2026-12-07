# Deep audit repairs — 7 December 2026

All Reddit findings in `MCP-UNKNOWNCHEATS-REDDIT-DEEP-AUDIT-2026-12-06.md`
are repaired. Earlier audit documents describe their dated baseline revisions.

| Finding | Result                                                                                                                                                                                                                                                                                                                                                    |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D01     | All-history bounds use supported absolute ISO epoch syntax. Community newest, ranked-all fallback and default user post/comment reads retain their frozen upper bounds and continuation semantics. Explicit zero-based ranges use the same supported syntax.                                                                                              |
| D02     | Metadata, rules, listings, scoped search and user activity validate requested normalized community/author identity. Contradictory mixed samples and unrelated first rules entries fail before rendering. Global/multireddit scopes and unavailable attribution remain explicit. OAuth rules without a body identity do not invent one.                    |
| D03     | A local transport adapter restores request cancellation omitted by the framework. Stdio cancellation binds exact request IDs at execution, and HTTP cancellation binds IDs within standard MCP sessions. Signals/deadlines reach OAuth, RSS, Arctic, shared authentication and research orchestration. Independent subscribers do not cancel one another. |
| D05     | Arctic response bodies and admitted work are bounded before full buffering/dispatch. Retry, fetch and streamed-body work share admission-time budgets. Research has a removable bounded queue and an earlier shared deadline that reaches its separately constructed archive client. Slots release on failure, cancellation and timeout.                  |
| D07     | Excerpt start/end boundaries use the shared Unicode-safe UTF-16 slicing contract. Astral characters survive JSON round trips without lone surrogates.                                                                                                                                                                                                     |
| D10     | HTTP status classification precedes successful-envelope validation. Canonical, malformed, empty and text 429/timeout responses retain bounded retry/fallback policy, status metadata and bounded diagnostics.                                                                                                                                             |
| D12     | Consumed optional fields, metric types and date ranges are validated at the wire boundary. Unknown metrics use null rather than invented zero, including RSS and SQLite import round trips. An iterative comment walker bounds nodes/depth/output, preserves exact IDs and exposes partial coverage, collapsed placeholders and incomplete recovery.      |

## Bounds and cancellation

- Arctic: 32 admitted requests, 4,000,000-byte bodies, 30-second absolute
  logical-request budget including retry waits. An earlier caller/research
  deadline wins. Oversized declared or streamed responses fail explicitly.
- Research: 32 admitted operations, serialized execution and a 40-second
  admission-time budget including queue wait. Cancelled/expired waiting work is
  removed and never launches later source reads.
- MCP request context: 60-second dispatch/lifecycle deadline. Existing OAuth
  and RSS limits remain in force; all client paths inherit earlier deadlines.
- Comment traversal: at most 10,000 inspected nodes/collapsed IDs, depth 256,
  500 returned comments by default and 1,000 recovery IDs. Endpoint-specific
  smaller limits apply first. Coverage records reached limits, omitted roots,
  unresolved placeholders and whether recovery IDs are complete. Unvisited
  descendants are not counted as parsed material.

HTTP initialization returns `Mcp-Session-Id`. Include it on subsequent requests
and `notifications/cancelled` to target an exact request in that session.
`DELETE` closes the session and aborts its work. The registry admits at most
128 sessions, expires them after 15 idle minutes, and admits at most 128 active
session requests with 32 per session. Sessions bind the originating authorization
header fingerprint; raw credentials are not stored in the registry.

Unknown/expired sessions fail explicitly. A standalone cancellation without a
session returns `CANCELLATION_SESSION_REQUIRED`; direct stateless calls retain
request/response-stream abort support. Late completion of a cancelled request
cannot retire a newer request's slot. Numeric and string cancellation IDs do not
alias. The already installed MCP SDK was moved into runtime dependencies without
changing its version; no dependency source was patched.

Each stdio tool execution has a unique internal ID. Numeric and string wire IDs
can coexist, and responses retain their original wire IDs and types. Cancelled
validation cannot inherit a newer request's context when its wire ID is reused.
Late replies from cancelled or expired executions are discarded without clearing
the newer execution's admission slot, cancellation signal or deadline.

## Verification and source boundaries

Regression tests cover supported date windows and continuation, wrong/mixed
source scopes, optional-field/date/metric rejection, Unicode excerpt boundaries,
deep/wide/collapsed comment trees, null-metric storage, admission/body limits,
ignored aborts, slow bodies, retry recovery, shared authentication isolation and
actual SDK cancellation over stdio and HTTP.

Final deterministic verification: 681 unit tests across 25 files, TypeScript,
ESLint, formatting, production build and all five compiled MCP smoke suites pass.
Three request-ID regressions first reproduced the reviewed failures, then passed
with isolated execution IDs. Public MCP reads verify newest-page continuation,
default user posts/comments and the ranked-all RSS-to-Arctic fallback.

Reproduce the full checks with `pnpm exec vitest run`, `pnpm exec tsc --noEmit`,
`pnpm exec eslint src`, `pnpm exec prettier --check src`, `pnpm build` and
`pnpm test:mcp`. The parent repair report retains independent compiled-handler,
live public-source and review evidence with exact results. Load rebuilt `dist`
by restarting the configured MCP process.

No real account mutation, approved OAuth login or private-source read was needed
for these repairs. Those platform/account permissions remain separate from
synthetic wrapper acceptance. Archive results retain their archive provenance,
window bounds and explicit source-timeout diagnostics.
