// Synthetic upstream used only through node --import by mcp-search-smoke.mjs.
// No request in these protocol regressions may reach the network.
const second = Date.parse("2026-12-05T15:00:00Z") / 1000
const post = (index, title = "Unrelated record") => ({
  id: `fixture${index}`,
  title,
  selftext: "Synthetic archive test data",
  subreddit: "fixture",
  author: "fixture_author",
  created_utc: second - index,
  score: 0,
  num_comments: 0,
  upvote_ratio: 0.5,
  is_self: true,
  over_18: false,
  edited: false,
  permalink: `/r/fixture/comments/fixture${index}/`,
})
const response = (data, status = 200, error) =>
  new Response(JSON.stringify({ data, ...(error ? { error } : {}) }), {
    status,
    headers: { "content-type": "application/json", "x-ratelimit-reset": "0" },
  })

let keywordRequests = 0

globalThis.fetch = async (input) => {
  const url = new URL(String(input))
  if (url.origin !== "https://arctic-shift.photon-reddit.com" || url.pathname !== "/api/posts/search")
    throw new Error(`Unexpected request in offline MCP regression: ${url.origin}${url.pathname}`)
  const scenario = process.env.MCP_SEARCH_FIXTURE
  if (scenario === "healthy-keyword" || scenario === "warmup-keyword") {
    if (!url.searchParams.has("query")) throw new Error("Healthy keyword search unexpectedly used a listing scan")
    keywordRequests++
    if (scenario === "warmup-keyword" && keywordRequests === 1)
      return response(null, 422, "Timeout. Maybe slow down a bit")
    if (scenario === "warmup-keyword" && keywordRequests > 2)
      throw new Error("Warm-up scenario exceeded its single keyword retry")
    if (url.searchParams.get("sort") !== "asc" || Number(url.searchParams.get("limit")) > 5)
      return response(null, 422, "Timeout. Maybe slow down a bit")
    if (!url.searchParams.has("after"))
      return response(Array.from({ length: 5 }, (_, index) => post(4 - index, "needle")))
    if (url.searchParams.get("after") === String(second))
      return response([{ ...post(5, "needle"), created_utc: second + 1 }])
    throw new Error("Ascending keyword cursor did not progress correctly")
  }
  if (scenario === "forbidden") return response(null, 403, "Forbidden")
  if (scenario === "rate-limit") return response(null, 429, "Rate limited")
  if (scenario === "total-failure" || (scenario === "recovery" && url.searchParams.has("query")))
    return response(null, 422, "Timeout. Maybe slow down a bit")
  if (scenario === "empty-keyword") return response([])
  if (scenario !== "recovery") throw new Error("Unknown offline MCP search fixture")
  if (!url.searchParams.has("before")) return response(Array.from({ length: 100 }, (_, index) => post(index)))
  if (url.searchParams.get("before") === String(second - 99))
    return response([post(100, "FortiClient driver analysis"), post(101, "EAC HWID report")])
  return response([])
}
