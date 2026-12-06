# Live Reddit search

`search_reddit` and `research_search` can query Reddit's OAuth API directly.
They do not import posts into SQLite or call Arctic Shift in this mode. The
existing archive and offline index remain available as separate choices.

## Configuration

Use an existing Reddit OAuth bearer token with permission to read posts:

```dotenv
REDDIT_AUTH_MODE=auto
REDDIT_SEARCH_BACKEND=reddit
REDDIT_ACCESS_TOKEN=<your existing Reddit OAuth access token>
REDDIT_ENABLE_WRITES=false
```

Alternatively, use your existing approved Reddit application's
`REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET` instead of `REDDIT_ACCESS_TOKEN`.
The existing application authentication flow still acquires and renews tokens.
A supplied access token is used directly and must be replaced when it expires;
it is not renewed using unrelated application credentials. Do not supply a
Reddit password or browser session cookie in the token field.

Pass these variables in your MCP client's environment, or put them in the
ignored `.env` file in the process working directory. Restart the MCP process
after changing its environment. No real credential belongs in this document,
source control, test fixtures, or validation reports.

The repository ignores `.env`, `.env.*`, `.secrets/` and local
`reddit-oauth*.json` / `reddit-oauth*.token` exports. Published examples must
contain only empty values or clearly synthetic fixtures. Each installation
supplies its own OAuth access; a shared real token is never bundled with the
GitHub source.

For public post search, the existing application-only `client_credentials`
flow can use an approved application's client ID and client secret without a
Reddit account password. User-specific endpoints still need a suitable user
authorization token.

Explicit `reddit` mode fails at startup if OAuth access is not configured or
`REDDIT_AUTH_MODE=anonymous` is selected. A 401, 403 or 429 from Reddit stays
visible; the request never quietly changes to a local database or an archive.
With `auto`, configured OAuth takes precedence over a detected local index.

## Rate limits and availability

Checked December 5, 2026 against Reddit's
[Data API Wiki](https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki):
eligible free-access clients have a budget of **100 requests per minute per
OAuth client ID**, averaged over a **10-minute window**. This is an application
budget: requests using the same client ID share it. Monitor
`X-Ratelimit-Used`, `X-Ratelimit-Remaining` and `X-Ratelimit-Reset` rather than
assuming every request gets a fresh budget. This client retries HTTP 429
within its configured retry/wait bounds; a remaining rate-limit error is
returned without changing to an archive.

One `research_search` call can request up to six communities and three pages
per community: **18 page requests**, plus any authentication or retry requests.
The default is two pages per community. It also has a 40-second orchestration
budget, checked between page requests; a page already in flight can finish
after that budget. These are MCP bounds, separate from Reddit's shared quota.

Reddit's [October 8, 2026 changelog](https://support.reddithelp.com/hc/en-us/articles/54353370049684-Changelog-October-8-2026)
announces that new public API access requests stop on October 31, 2026,
access removal begins for unregistered/unresponsive apps and users on January
12, 2027, and remaining public API access ends in March 2027. An existing
approved OAuth application is therefore a current integration route, not a
promise of permanent public API access. Creating an account alone does not
establish approval or lift these access restrictions.

## Calls and source labels

```json
{ "query": "HWID", "subreddit": "ReverseEngineering", "sort": "new", "time_filter": "all", "limit": 10 }
```

Send this to `search_reddit`. Its structured response identifies
`backend: "reddit_oauth"`, `method: "live_reddit_search"` and
`source: "reddit_api"`. The returned cursor is a Reddit fullname (`t3_...`).
This tool retains Reddit's own search syntax and sort/time options.

```json
{ "query": "HWID", "subreddits": ["ReverseEngineering"], "pages_per_community": 2, "limit": 10 }
```

Send this to `research_search`. In OAuth mode it searches the selected
communities on Reddit and applies the existing group matching and ranking to
returned posts. Plain research terms are expanded into bounded Boolean
queries with aliases. Strict mode requires all groups. Results identify
`method: "live_reddit_search"` and `source: "reddit_api"`; they do not carry
archive provenance. Unlike archive scans, live search has no ten-year lower
date bound. Each community still has a page budget and the whole call has a
time budget. Continue with `next_before_by_community` copied from the response;
live cursors are fullnames, archive cursors are timestamps.

Live access means Reddit was queried, not that every Reddit post was searched.
Reddit's search index may lag or omit posts. Empty results never establish
whole-Reddit absence.

## Validation in this checkout

On December 5, 2026, unauthenticated JSON search requests from this machine
returned HTTP 403. Search RSS probes returned 404/429, and HTML search served a
verification page rather than search results. No Reddit OAuth credentials
were configured during those probes. Those responses are not evidence that
authenticated live search succeeded.

The live unit/protocol tests use synthetic Reddit responses and a dummy token;
they verify routing, bearer headers, pagination, aliases, source labels and
failure handling without contacting Reddit. They do not replace a real-token
live check. The existing real-data local proof remains separate.
