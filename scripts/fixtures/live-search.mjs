// Synthetic OAuth server used only by the live-routing protocol regression.
import { appendFileSync } from "node:fs"

globalThis.fetch = async (input, init) => {
  const url = new URL(String(input))
  if (url.origin !== "https://oauth.reddit.com" || !url.pathname.endsWith("/search.json"))
    throw new Error("Live search attempted a non-Reddit or non-search request")
  if (init?.headers?.Authorization !== "Bearer synthetic_read_token") throw new Error("Missing fixture bearer")
  if (process.env.MCP_LIVE_HTTP_LOG)
    appendFileSync(process.env.MCP_LIVE_HTTP_LOG, JSON.stringify({ path: url.pathname, query: url.search }) + "\n")
  const status = Number(process.env.MCP_LIVE_STATUS ?? 200)
  if (status !== 200) return new Response(JSON.stringify({ error: status }), { status })
  const second = Boolean(url.searchParams.get("after"))
  const subreddit = url.pathname.match(/^\/r\/([^/]+)\//u)?.[1] ?? "ReverseEngineering"
  const id = second ? "a1" : "a2"
  const data = {
    id,
    subreddit,
    title: `${second ? "EAC" : "EasyAntiCheat"} HWID report`,
    author: "fixture_author",
    created_utc: second ? 1433949174 : Math.floor(Date.now() / 1000) - 100,
    selftext: "Synthetic live-routing test data",
    permalink: `/r/${subreddit}/comments/${id}/fixture/`,
    score: 5,
    upvote_ratio: 0.9,
    num_comments: 2,
    is_self: true,
    over_18: false,
    edited: false,
  }
  const absent = (url.searchParams.get("q") ?? "").includes("unfindable")
  return new Response(
    JSON.stringify({
      kind: "Listing",
      data: {
        after: absent || second ? null : `t3_${id}`,
        before: null,
        children: absent ? [] : [{ kind: "t3", data }],
      },
    }),
    { headers: { "content-type": "application/json" } },
  )
}
