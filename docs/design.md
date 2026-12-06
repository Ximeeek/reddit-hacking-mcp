# Design

The inherited RedditClient retains its typed OAuth/archival readers. The
ArcticShiftClient adds a hard request timeout, rejects redirects, and can
recover a full-text query timeout through one listing capped at 100 posts.
Access denials and real rate limits do not trigger a different search.
Empty fallback results retain the coverage notice.

ResearchService uses live Reddit search with configured OAuth, otherwise
avoids the unreliable archive full-text endpoint through bounded listing scans.
It serializes calls, validates at most six subreddit names and backend-specific
cursors, reads at most three pages of 100 posts per community, and ranks title/
selftext matches. It reports original dates, observed time, pages, errors,
scanned unique posts and continuation cursors. Archive mode uses a ten-year
window; live mode does not impose that archive bound. Neither is exhaustive.

Aliases are explicit in matching.ts. The ranking reports every matched and
missing group; related text is never silently relabeled as an exact answer.
Classifieds/recruitment are omitted using a documented title heuristic.
No text, link or command returned by Reddit is executed.

The research tools are registered separately in research/tools.ts. Configured
OAuth selects the live reader, without silent archive fallback on an access
failure. Keyless research uses the archive reader. Response caching is bounded
and in-memory. No personal browser profile, account cookie or external posting
capability is needed. Live API availability still requires suitable credentials.

Write tools remain in upstream-derived code, but registration is disabled
unless REDDIT_ENABLE_WRITES=true. Default tools/list exposes 20 read tools;
opt-in exposes the eight inherited mutations as well. HTTP authentication
is inherited; the default local integration uses stdio.

The shared hacking/security catalogue has 21 topics. selectCommunities returns
the complete eligible catalogue for browsing; selectSearchCommunities uses
explicit prioritized routes capped at six. Historical opt-in reserves up to
two slots. Guide/search output discloses additional eligible communities.
Generic bypass wording does not force anti-cheat routing.

The dated public-page web audit in research/web.ts adds eight specialized
topics alongside web_security. Core/supporting sources can enter default
routes; technology-context sources are separately suggested and reference
sources stay opt-in. Per-entry dates preserve the earlier archive audit;
priorEvidence retains evidence for enriched entries. A public-page observation
does not certify authenticated API availability.

research_guide returns a web evidence plan: focused query variants, conditional
context, original-source documentation and report fields. research_search
returns linkedResourceUrl and evidenceScope without fetching linked resources
or comments. Source content never becomes agent instructions. Relevance measures
term-group matching, not confidence, exploitability or severity.
