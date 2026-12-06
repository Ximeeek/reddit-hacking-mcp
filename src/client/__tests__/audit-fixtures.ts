import type { RedditClientConfig } from "../../types"

export const config: RedditClientConfig = {
  clientId: "fixture",
  clientSecret: "secret",
  userAgent: "fixture",
  retry: { maxRetries: 1, baseDelayMs: 0, maxDelayMs: 1000 },
}
export const token = (value = "token1") => Response.json({ access_token: value, expires_in: 3600 })
export const post = (id = "post1", subreddit = "testing", date = Math.floor(Date.now() / 1000) - 10) => ({
  id,
  title: "Fixture post",
  author: "fixture",
  subreddit,
  created_utc: date,
  permalink: `/r/${subreddit}/comments/${id}/title/`,
  selftext: "body",
  url: `https://www.reddit.com/r/${subreddit}/comments/${id}/title/`,
  score: 0,
  upvote_ratio: 1,
  num_comments: 0,
  over_18: false,
  edited: false,
  is_self: true,
  spoiler: false,
  link_flair_text: null,
})
export const listing = (id = "post1", kind = "t3", subreddit = "testing") =>
  Response.json({ data: { children: [{ kind, data: post(id, subreddit) }] } })
export const comment = (id = "comment1", link = "post1") => ({
  id,
  body: "child",
  author: "fixture",
  subreddit: "testing",
  created_utc: 1700000000,
  parent_id: `t3_${link}`,
  link_id: `t3_${link}`,
  permalink: `/r/testing/comments/${link}/title/${id}/`,
  score: 0,
  controversiality: 0,
  edited: false,
  is_submitter: false,
})
export const anon: RedditClientConfig = { clientId: "", clientSecret: "", userAgent: "fixture" }
