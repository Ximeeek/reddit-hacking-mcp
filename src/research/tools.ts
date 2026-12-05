import type { createServer } from "somamcp/node"
import { z } from "zod"

import { ArcticShiftClient } from "../client/arctic-shift-client"
import { ResponseCache } from "../client/response-cache"
import { COMMUNITIES, EXCLUDED_COMMUNITIES, inferTopic, selectCommunities, TOPICS } from "./catalog"
import { ResearchService } from "./service"

export function registerResearchTools(server: ReturnType<typeof createServer>): void {
  const service = new ResearchService(
    new ArcticShiftClient(
      "node:reddit-mcp:0.1.0 (independent research reader)",
      new ResponseCache({ maxBytes: 12 * 1024 * 1024 }),
    ),
  )
  server.addTool({
    name: "research_catalog",
    description:
      "Get the curated technical-community catalogue and evidence for its selection, including Windows kernel, driver, reverse-engineering and anti-cheat research. Offline; dated archive observations are not live subreddit status. Historical communities are excluded unless requested.",
    annotations: { readOnlyHint: true, openWorldHint: false },
    parameters: z.object({ topic: z.enum(TOPICS).optional(), include_historical: z.boolean().default(false) }),
    execute: (args) =>
      Promise.resolve(
        JSON.stringify({
          curatedAt: "2026-12-05",
          source: "dated_archive_audit",
          liveStatusChecked: false,
          communities: args.topic
            ? selectCommunities(args.topic, args.include_historical)
            : COMMUNITIES.filter((item) => args.include_historical || item.tier !== "historical"),
          excluded: EXCLUDED_COMMUNITIES,
          notice:
            "Chosen for observed technical relevance, not certified as the best or as a source of working bypasses. Counts and activity in archives may lag Reddit.",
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
      return Promise.resolve(
        JSON.stringify({
          topic,
          communities: selectCommunities(topic).map((item) => item.name),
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
            "Default research is a bounded archive scan, not a global Reddit search. The catalogue deliberately excludes dormant or unverified communities from defaults.",
        }),
      )
    },
  })
  server.addTool({
    name: "research_search",
    description:
      "Search a curated set of technical subreddits by locally ranking bounded archived pages, avoiding the archive's unreliable full-text query endpoint. Explicitly reports scanned pages, original dates, partial query-group matches, errors and continuation cursors. Default is at most 200 posts per selected community; never claims exhaustive Reddit coverage.",
    annotations: { readOnlyHint: true, openWorldHint: true },
    parameters: z.object({
      query: z.string().trim().min(1).max(300),
      topic: z.enum(TOPICS).optional(),
      subreddits: z.array(z.string().min(2).max(24)).min(1).max(6).optional(),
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
