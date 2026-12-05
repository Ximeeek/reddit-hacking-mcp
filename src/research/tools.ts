import type { createServer } from "somamcp/node"
import { z } from "zod"

import { ArcticShiftClient } from "../client/arctic-shift-client"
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

export function registerResearchTools(server: ReturnType<typeof createServer>, version: string): void {
  const service = new ResearchService(
    new ArcticShiftClient(
      `node:reddit-hacking-mcp:${version} (independent security research reader)`,
      new ResponseCache({ maxBytes: 12 * 1024 * 1024 }),
    ),
  )
  server.addTool({
    name: "research_catalog",
    description:
      "Get the shared hacking/security research catalogue: kernel drivers, game anti-cheat, reversing, exploit development, malware, web security, red-team, hardware and learning communities. Returns dated evidence, limits and small default routes. Offline archive observations are not live status. Reference-only sources require include_historical.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    parameters: z.object({ topic: z.enum(TOPICS).optional(), include_historical: z.boolean().default(false) }),
    execute: (args) =>
      Promise.resolve(
        JSON.stringify({
          curatedAt: CATALOGUE_AUDITED_AT,
          scope: "shared_built_in_catalogue",
          source: "dated_archive_audit",
          liveStatusChecked: false,
          topics: TOPICS,
          defaultRoutes: args.topic ? { [args.topic]: DEFAULT_ROUTES[args.topic] } : DEFAULT_ROUTES,
          maxSearchCommunities: MAX_SEARCH_COMMUNITIES,
          communities: args.topic
            ? selectCommunities(args.topic, args.include_historical)
            : COMMUNITIES.filter((item) => args.include_historical || item.tier !== "historical"),
          excluded: EXCLUDED_COMMUNITIES,
          notice:
            "Shared by all installations, not personal subscriptions. Chosen for observed technical relevance, not certified as the best or as working bypasses. A catalogue topic can contain more communities than one bounded search; use defaultRoutes or explicitly select up to six. Archive status may lag Reddit.",
        }),
      ),
  })
  server.addTool({
    name: "research_guide",
    description:
      "Route a research question to a small curated set of communities and return the evidence-first workflow. Works offline. Use before research_search instead of guessing dozens of subreddit names.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    parameters: z.object({ query: z.string().trim().min(1).max(300) }),
    execute: (args) => {
      const topic = inferTopic(args.query)
      const selected = selectSearchCommunities(topic).map((item) => item.name)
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
            arguments: { query: args.query, topic, pages_per_community: 2, limit: 10 },
          },
          workflow: [
            "Read matchedGroups, missingGroups, dates and coverage before drawing conclusions.",
            "Use get_reddit_post and get_post_comments with returned subreddit and post IDs to verify a candidate.",
            "Follow primary article or documentation links when needed; Reddit discussion is evidence, not validation.",
            "Continue only named communities using next_before_by_community and the same query.",
            "A date or vote count never proves compatibility with a particular kernel, game or anti-cheat build.",
          ],
          limits:
            "Default research is a bounded archive scan, not global Reddit search. At most six prioritized communities are selected. Reference-only sources are opt-in; additional communities can be searched in separate bounded calls. A generic bypass query does not imply anti-cheat.",
        }),
      )
    },
  })
  server.addTool({
    name: "research_search",
    description:
      "Search prioritized hacking/security communities by ranking bounded archived pages. Supports kernel/driver, game anti-cheat, reversing, exploit, malware, web, red-team and hardware topics. Reports selected/additional sources, scanned pages, dates, partial matches, errors and cursors. At most six communities, default 200 posts each; not exhaustive Reddit coverage.",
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
      next_before_by_community: z.record(z.string(), z.string().regex(/^\d{9,10}$/)).optional(),
    }),
    execute: async (args) => {
      const result = await service.search(args.query, {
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
    },
  })
}
