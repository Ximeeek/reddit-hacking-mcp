# Dated validation

## 2026-12-05 initial live validation

The source was tested through an actual MCP stdio client without Reddit
credentials. The handshake reported reddit-mcp 0.1.0 and 20 tools; none of
the eight mutation tools appeared.

- `research_catalog`: five current default recommendations; historical
  sources excluded and `liveStatusChecked=false`.
- `research_guide`: the requested kernel/anti-cheat topic routed to three
  preselected communities.
- `research_search` for `kernel driver bypass ac`: 600 archived posts from
  ReverseEngineering, ExploitDev and AskReverseEngineering, two pages each;
  zero source errors; approximately 6.2 seconds. Ten candidate results were
  returned. **None matched all four query groups**; missing groups were
  explicitly returned, rather than claiming these were working bypasses.
- A returned post opened successfully. Its comments tool completed.
- The inherited `search_reddit` for `kernel driver` in ReverseEngineering
  completed with explicit archive provenance in approximately 4.9 seconds.

This is one dated observation, not an uptime, completeness or freshness
promise. The ignored `.local/live-validation.json` holds the local report;
raw page captures and account data are not included in the repository.
Later validation should append its own dated results and preserve failures.

## 2026-12-05 repeat run and deterministic checks

The repeat live run scanned 400 posts and returned two partial candidates.
ExploitDev's first listing timed out, while the other two communities
completed. The failure stayed in coverage instead of being reported as zero
matches. Post reading, a known archived comment, inherited search and tool
registration checks passed. This demonstrates graceful partial results,
not guaranteed archive availability.

The deterministic suite contains 278 passing tests. It covers matching,
query-timeout recovery, access-denial and rate-limit behavior, bounded
pagination, partial-source failures and serial execution. The protocol
smoke test also verifies 20 default tools and 28 with explicit write-tool
registration opt-in, without invoking a mutation.
