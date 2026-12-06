// All upstream calls are synthetic and restricted to the production source hosts.
import { appendFileSync } from "node:fs"
const mode = process.env.MCP_AUDIT_FIXTURE ?? "empty"
const log = (entry) => {
  if (process.env.MCP_AUDIT_LOG) appendFileSync(process.env.MCP_AUDIT_LOG, JSON.stringify(entry) + "\n")
}
let exchanges = 0
const post = {
  id: "abc123",
  name: "t3_abc123",
  title: "Fixture post",
  author: "fixture_author",
  subreddit: "fixture",
  selftext: "Fixture text",
  url: "https://www.reddit.com/r/fixture/comments/abc123/",
  permalink: "/r/fixture/comments/abc123/",
  score: 0,
  num_comments: 0,
  upvote_ratio: 0.5,
  created_utc: 1700000000,
  is_self: true,
  over_18: false,
  edited: false,
}
const listing = (children = []) => ({ kind: "Listing", data: { children, after: null, before: null } })
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input))
  if (!["www.reddit.com", "oauth.reddit.com", "arctic-shift.photon-reddit.com"].includes(url.hostname))
    throw new Error("Unexpected fixture host")
  const authorization = new Headers(init.headers).get("authorization")
  log({ path: url.pathname, authorization, signal: Boolean(init.signal) })
  if (url.pathname === "/api/v1/access_token") {
    exchanges++
    log({ exchange: exchanges })
    return Response.json(
      mode === "malformed-auth" ? {} : { access_token: `audit_token_${exchanges}`, expires_in: 3600 },
    )
  }
  if (url.hostname === "oauth.reddit.com") {
    if (
      (mode === "refresh" || mode === "second-401") &&
      (authorization === "Bearer audit_token_1" || mode === "second-401")
    )
      return new Response("Rejected", { status: 401 })
    if (url.pathname.endsWith("/about.json"))
      return Response.json({
        kind: "t2",
        data: {
          id: "fixtureid",
          name: "fixture_author",
          created_utc: 1600000000,
          link_karma: 2,
          comment_karma: 3,
          over_18: false,
        },
      })
    if (url.pathname.includes("/comments/"))
      return Response.json([
        listing([
          {
            kind: "t3",
            data:
              mode === "identity" && url.pathname.startsWith("/r/fixture/")
                ? { ...post, id: "wrong1", name: "t3_wrong1" }
                : post,
          },
        ]),
        listing(),
      ])
    if (url.pathname === "/api/info.json")
      return Response.json(listing([{ kind: "t3", data: { ...post, id: "wrong1", name: "t3_wrong1" } }]))
    return Response.json(listing())
  }
  if (url.hostname === "www.reddit.com") return new Response("Synthetic RSS unavailable", { status: 503 })
  if (url.pathname === "/api/posts/ids")
    return Response.json({
      data:
        mode === "malformed-post"
          ? [{}]
          : mode === "wrong-post"
            ? [{ ...post, id: "wrong1", name: "t3_wrong1" }]
            : [post],
    })
  if (url.pathname === "/api/comments/tree")
    return Response.json({ data: [{ kind: "more", data: { children: ["def456"], count: 1, parent_id: "t3_abc123" } }] })
  if (url.pathname === "/api/comments/ids")
    return Response.json({
      data:
        mode === "wrong-comment"
          ? [
              {
                id: "def456",
                name: "t1_def456",
                author: "fixture_author",
                body: "Wrong thread",
                subreddit: "fixture",
                created_utc: 1700000000,
                parent_id: "t3_wrong1",
                link_id: "t3_wrong1",
                permalink: "/r/fixture/comments/wrong1/title/def456/",
                score: 0,
                controversiality: 0,
                edited: false,
                is_submitter: false,
              },
            ]
          : [],
    })
  return Response.json({ data: [] })
}
