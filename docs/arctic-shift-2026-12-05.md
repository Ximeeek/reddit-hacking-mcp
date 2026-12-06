# Arctic Shift: December 5, 2026 incident and client mitigation

## Status

**The externally hosted API remains intermittently broken. Its server-side
incident is not fixed.** Local client changes recover some failures, retain
honest coverage and pagination, and pass deterministic tests. They do not
establish a repair of the remote database or query service.

## Verified observations

All live checks below used public read requests, without Reddit credentials.
The final production-build check ran at 16:31 UTC on December 5, 2026.

| Request                                                      | Observed HTTP behavior                 | Final MCP result                                                      |
| ------------------------------------------------------------ | -------------------------------------- | --------------------------------------------------------------------- |
| `FortiClient`, ReverseEngineering, ascending, limit 5        | 422, then 200 after one 3-second retry | `archive_fulltext`, status `ok`, one returned post                    |
| `HWID`, reverseengineering, ascending, limit 5               | 422, then 422                          | Explicit degraded scan of 100 recent posts; no matches in that sample |
| `EasyAntiCheat HWID`, ReverseEngineering, ascending, limit 5 | 422, then 422                          | Explicit degraded scan of 100 recent posts; no matches in that sample |

The successful FortiClient response returned post `1xwzr5v`, titled
`FortiClient, FortiShield_74.sys kernel driver oob`. The response came from the
keyword endpoint, not a substitute listing scan.

Earlier live checks returned five historical HWID posts with ascending order,
and another request returned its sixth match. This confirms that the keyword
endpoint can return useful historical records, but does not make it reliable.
A single successful parameter variant is insufficient evidence of a fix.

Several descending requests failed even with a one-result limit and a narrow
date window. Changing the subreddit name's case or reducing selected fields
did not establish a reliable repair. One exploratory projection used the
unsupported field `permalink` and returned HTTP 400; that invalid probe is not
evidence about performance or timeouts.

The upstream documentation recommends smaller or more specific requests and
notes that a second attempt may succeed while database data warms up. Those
are recovery suggestions, not proof of the internal cause of this incident.
Public HTTP responses alone do not identify a query plan, a missing index,
database load, or the server's internal timeout configuration.

## Local implementation

- Archive keyword requests use ascending pages of at most five matches.
  Results state `oldest_first`; listing scans state their actual direction.
- A server query timeout permits one identical retry after three seconds.
  HTTP 429 still follows the rate-limit reset header. Access-denied responses
  do not trigger another kind of search.
- Requests and retries share a 40-second deadline. Persistent errors remain
  visible, and fallback scans remain bounded rather than claiming full history.
- Ascending cursors preserve direction and the original upper bound. An
  ascending continuation that needs a listing scan does not jump backwards.
- A failed query's 60-second cooldown does not suspend unrelated queries in
  the same community.

These changes are in `src/client/archive-search.ts`,
`src/client/arctic-shift-client.ts`, and the search response/schema code.

## Validation

- 373 unit tests passed in 12 test files.
- Seven deterministic stdio MCP search scenarios passed, including a
  synthetic 422 followed by a successful keyword retry, exhausted retries,
  access denial, rate limiting, and ascending continuation.
- Type checking, targeted lint, formatting checks, and production build passed.
- Final live acceptance **did not pass all cases**: FortiClient succeeded;
  HWID and the original EAC/HWID query remained degraded.

Full public response and HTTP records are local ignored artifacts:

- `.local/arctic-query-probes-2026-12-05.json`
- `.local/arctic-warmup-probes-2026-12-05.json`
- `.local/arctic-final-live/2026-12-05T16-31-08-458Z/results.json`
- `.local/arctic-final-live/2026-12-05T16-31-08-458Z/http.jsonl`

## Remaining server work

The checked public `ArthurHeitmann/arctic_shift` revision
`11bbf2e62db1dd1d699e1280724916a079815ec8` contains the API documentation and
data-processing material, not the hosted API implementation or deployment.
No access to the hosted database, server logs, source, or deployment was
available in this workspace.

A genuine server fix requires the operator to inspect the failed queries and
execution plans, correct the implementation or database configuration as
appropriate, deploy the change, and rerun these failing requests. The root
cause and that deployment remain outstanding.

## Working local alternative

The later [local SQLite post index](local-search.md) removes the public keyword
API from post search and indexed post reads. A real-data offline check returned
six HWID matches from 306 imported posts with zero network requests, including
after restarting MCP. This is an alternative search backend; it does not mean
the externally hosted Arctic Shift incident was repaired.
