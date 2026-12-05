# Design

The inherited RedditClient retains its typed OAuth/archival readers. The
ArcticShiftClient adds a hard request timeout, rejects redirects, and can
recover a full-text query timeout through one listing capped at 100 posts.
Access denials and real rate limits do not trigger a different search.
Empty fallback results retain the coverage notice.

ResearchService avoids the unreliable archive full-text query endpoint.
It serializes calls, validates at most six subreddit names and timestamp
cursors, reads at most three pages of 100 posts per community, and ranks
local text matches. It reports original dates, observed time, pages, errors,
scanned unique posts and continuation cursors. It uses a ten-year window;
reported page coverage never means exhaustive Reddit coverage.

Aliases are explicit in matching.ts. The ranking reports every matched and
missing group; related text is never silently relabeled as an exact answer.
Classifieds/recruitment are omitted using a documented title heuristic.
No text, link or command returned by Reddit is executed.

The new tools are registered separately in research/tools.ts. Their reads
use the archive regardless of whether the inherited OAuth client has
credentials; each result states this source. Response caching is bounded
and in-memory. No personal browser profile, account cookie or external
posting capability is needed for research.

Write tools remain in upstream-derived code, but registration is disabled
unless REDDIT_ENABLE_WRITES=true. Default tools/list exposes 20 read tools;
opt-in exposes the eight inherited mutations as well. HTTP authentication
is inherited; the default local integration uses stdio.

The shared hacking/security catalogue has 13 topics. selectCommunities returns
the complete eligible catalogue for browsing; selectSearchCommunities uses
explicit prioritized routes capped at six. Historical opt-in reserves up to
two slots. Guide/search output discloses additional eligible communities.
Generic bypass wording does not force anti-cheat routing.
