import { afterEach, describe, expect, it, vi } from "vitest"

import { RedditClient } from "../reddit-client"

const originalFetch = global.fetch
const config = {
  clientId: "",
  clientSecret: "",
  accessToken: "synthetic_read_token",
  userAgent: "fixture/1.0",
  retry: { maxRetries: 0, baseDelayMs: 0, maxDelayMs: 0 },
}
const listing = {
  kind: "Listing",
  data: {
    after: "t3_a1",
    before: null,
    children: [
      {
        kind: "t3",
        data: {
          id: "a1",
          title: "HWID live fixture",
          subreddit: "ReverseEngineering",
          author: "fixture_author",
          created_utc: 1796486400,
          selftext: "Synthetic data",
          permalink: "/r/ReverseEngineering/comments/a1/fixture/",
          score: 5,
          upvote_ratio: 0.9,
          num_comments: 2,
          is_self: true,
          over_18: false,
          edited: false,
        },
      },
    ],
  },
}

afterEach(() => {
  global.fetch = originalFetch
})

describe("live OAuth search", () => {
  it("uses a supplied bearer directly on Reddit with the requested scope and cursor", async () => {
    const network = vi.fn().mockResolvedValue(new Response(JSON.stringify(listing)))
    global.fetch = network
    const client = new RedditClient(config)
    expect(client.keyless).toBe(false)
    expect(client.localSearch).toBe(false)
    expect((await client.authenticate()).isRight()).toBe(true)
    expect(network).not.toHaveBeenCalled()
    const page = (
      await client.searchReddit("HWID", {
        subreddit: "ReverseEngineering",
        sort: "new",
        timeFilter: "all",
        after: "t3_a2",
      })
    ).orThrow()
    expect(network).toHaveBeenCalledTimes(1)
    const [url, init] = network.mock.calls[0]!
    const parsed = new URL(String(url))
    expect(parsed.origin).toBe("https://oauth.reddit.com")
    expect(parsed.pathname).toBe("/r/ReverseEngineering/search.json")
    expect(parsed.searchParams.get("q")).toBe("HWID")
    expect(parsed.searchParams.get("restrict_sr")).toBe("true")
    expect(parsed.searchParams.get("after")).toBe("t3_a2")
    expect(init.headers.Authorization).toBe("Bearer synthetic_read_token")
    expect(page.source).toBe("api")
    expect(page.after).toBe("t3_a1")
    expect(page.items[0]!.title).toBe("HWID live fixture")
  })

  it.each([401, 403, 429])("surfaces Reddit HTTP %s without an archive or local fallback", async (status) => {
    const network = vi.fn().mockResolvedValue(new Response("", { status }))
    global.fetch = network
    const result = await new RedditClient(config).searchReddit("HWID")
    const error = result.swap().orThrow()
    expect(error).toMatchObject({ _tag: "HttpError", status })
    expect(network).toHaveBeenCalledTimes(1)
    expect(network.mock.calls.every(([url]) => new URL(String(url)).hostname === "oauth.reddit.com")).toBe(true)
    if (status === 401) expect(error.message).toContain("REDDIT_ACCESS_TOKEN expired")
  })

  it("keeps explicit anonymous mode keyless even when a bearer was supplied", () => {
    const client = new RedditClient({ ...config, authMode: "anonymous" })
    expect(client.keyless).toBe(true)
  })
})
