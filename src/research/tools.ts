import { Try } from "functype"
import type { createServer } from "somamcp/node"
import { z } from "zod"

import { ArcticShiftClient } from "../client/arctic-shift-client"
import { ValidationError } from "../client/errors"
import type { RedditClient } from "../client/reddit-client"
import { ResponseCache } from "../client/response-cache"
import {
  CATALOGUE_AUDITED_AT,
  COMMUNITIES,
  DEFAULT_ROUTES,
  EXCLUDED_COMMUNITIES,
  inferTopic,
  MAX_SEARCH_COMMUNITIES,
  selectCommunities,
  selectSearchCommunities,
  TOPICS,
} from "./catalog"
import { ResearchService } from "./service"
import { getWebResearchPlan, WEB_AUDITED_AT } from "./web"

export function registerResearchTools(
  server: ReturnType<typeof createServer>,
  version: string,
  getClient?: () => RedditClient,
): void {
  const service = new ResearchService(
    new ArcticShiftClient(
      `node:reddit-hacking-mcp:${version} (independent security research reader)`,
      new ResponseCache({ maxBytes: 12 * 1024 * 1024 }),
    ),
  )
  const liveService = getClient
    ? new ResearchService({
        source: "reddit_api",
        listSubredditPosts: (subreddit, limit, cursor) =>
          getClient().browseSubreddit(subreddit, "new", "all", limit, cursor),
        searchLivePosts: (query, subreddit, limit, cursor) =>
          getClient().searchReddit(query, { subreddit, sort: "new", timeFilter: "all", limit, after: cursor }),
      })
    : undefined
  server.addTool({
    name: "research_catalog",
    description:
      "Optional routing catalogue when the relevant communities are unknown; not routine preflight. Covers web bug bounty and reversing/kernel/game research, with source evidence dates, roles, limits and bounded defaults. Public-page/archive observations do not verify OAuth availability. References require include_historical.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    parameters: z.object({ topic: z.enum(TOPICS).optional(), include_historical: z.boolean().default(false) }),
    execute: (args) =>
      Promise.resolve(
        JSON.stringify({
          curatedAt: CATALOGUE_AUDITED_AT,
          scope: "shared_built_in_catalogue",
          source: "dated_archive_and_public_page_audits",
          liveStatusChecked: false,
          publicWebAuditAt: WEB_AUDITED_AT,
          oauthAvailabilityChecked: false,
          topics: TOPICS,
          defaultRoutes: args.topic ? { [args.topic]: DEFAULT_ROUTES[args.topic] } : DEFAULT_ROUTES,
          maxSearchCommunities: MAX_SEARCH_COMMUNITIES,
          communities: args.topic
            ? selectCommunities(args.topic, args.include_historical)
            : COMMUNITIES.filter((item) => args.include_historical || item.tier !== "historical"),
          excluded: EXCLUDED_COMMUNITIES,
          notice:
            "Shared catalogue with per-entry provenance. Web roles distinguish core research, supporting Q&A, technology context and opt-in references. Priorities are editorial, not measured confidence scores. Public pages may be cached and Restricted describes posting permissions, not necessarily reading. Catalogue membership does not guarantee API access. Use defaultRoutes or explicitly select up to six communities.",
        }),
      ),
  })
  server.addTool({
    name: "research_guide",
    description:
      "Optional offline routing aid when community selection or query syntax is unknown. For web/bug bounty, returns focused query variants, conditional technology sources, primary documentation and evidence checks. Executes no search; not required before research_search or a known post read.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    parameters: z.object({ query: z.string().trim().min(1).max(300) }),
    execute: (args) => {
      const topic = inferTopic(args.query)
      const selected = selectSearchCommunities(topic).map((item) => item.name)
      const webResearch = getWebResearchPlan(args.query, topic)
      return Promise.resolve(
        JSON.stringify({
          topic,
          communities: selected,
          additionalCommunities: selectCommunities(topic)
            .filter((item) => !selected.includes(item.name))
            .map((item) => item.name),
          referenceCommunities: selectCommunities(topic, true)
            .filter((item) => item.tier === "historical")
            .map((item) => item.name),
          firstCall: {
            tool: "research_search",
            arguments: {
              query: args.query,
              topic,
              subreddits: selected.slice(0, 1),
              pages_per_community: 1,
              limit: 10,
            },
          },
          ...(webResearch ? { webResearch } : {}),
          workflow: [
            "Read matchedGroups, missingGroups, dates and coverage before drawing conclusions.",
            "Read decisive candidates with get_reddit_post; request a small get_post_comments window only for relevant discussion or corrections.",
            "Follow primary article or documentation links when needed; Reddit discussion is evidence, not validation.",
            "Continue only named communities using next_before_by_community and the same query.",
            "A date, vote count or keyword score never proves target applicability, vulnerability, severity or compatibility with a particular build.",
          ],
          limits:
            "Research uses live Reddit search when OAuth access is configured, otherwise a bounded archive scan. At most six prioritized communities are selected. Reference-only sources are opt-in; additional communities can be searched in separate bounded calls. Neither backend guarantees exhaustive Reddit coverage. A generic bypass query does not imply anti-cheat.",
        }),
      )
    },
  })
  server.addTool({
    name: "research_search",
    description:
      "Search curated web/bug-bounty or other security communities using short plain terms. OAuth uses LIVE Reddit search; otherwise bounded Arctic Shift pages. Returns source, coverage, dates, partial groups, linked-resource URLs (unread), errors and cursors. Matches titles/selftext, not linked articles/comments. At most six communities and 200 returned posts each by default. No live-to-archive fallback; never exhaustive.",
    annotations: { readOnlyHint: true, openWorldHint: true },
    parameters: z.object({
      query: z.string().trim().min(1).max(300),
      topic: z.enum(TOPICS).optional(),
      subreddits: z.array(z.string().min(2).max(24)).min(1).max(MAX_SEARCH_COMMUNITIES).optional(),
      pages_per_community: z.number().int().min(1).max(3).default(2),
      limit: z.number().int().min(1).max(30).default(10),
      include_historical: z.boolean().default(false),
      strict: z
        .boolean()
        .default(false)
        .describe(
          "Require all query groups; otherwise partial matches are labeled and must cover at least two groups.",
        ),
      next_before_by_community: z
        .record(z.string(), z.string().regex(/^(?:\d{9,10}|t3_[a-z0-9]+)$/iu))
        .optional()
        .describe("Copy returned cursors unchanged: Reddit t3_ fullnames in live mode, timestamps in archive mode."),
    }),
    execute: async (args) => {
      const selectedService = liveService && getClient && !getClient().keyless ? liveService : service
      const attempt = await Try.async(async () => {
        const result = await selectedService.search(args.query, {
          ...(args.topic ? { topic: args.topic } : {}),
          ...(args.subreddits ? { subreddits: args.subreddits } : {}),
          pagesPerCommunity: args.pages_per_community,
          limit: args.limit,
          includeHistorical: args.include_historical,
          strict: args.strict,
          ...(args.next_before_by_community ? { beforeByCommunity: args.next_before_by_community } : {}),
        })
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result) }],
          ...(result.coverage.scannedPosts === 0 && result.coverage.errors > 0 ? { isError: true } : {}),
        }
      })
      return attempt.fold(
        (error) => {
          // Unexpected failures must retain the MCP host diagnostic path.
          // eslint-disable-next-line functype/prefer-either
          if (!(error instanceof ValidationError)) throw error
          const metadata = { errorCategory: "validation", code: "INVALID_RESEARCH_INPUT", message: error.message }
          return {
            isError: true,
            content: [{ type: "text" as const, text: JSON.stringify(metadata) }],
            structuredContent: metadata,
          }
        },
        (result) => result,
      )
    },
  })
}
