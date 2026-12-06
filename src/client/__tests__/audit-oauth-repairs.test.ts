import { afterEach, describe, expect, it, vi } from "vitest"

import { OAuthRequestBudget } from "../oauth-request"
import { RedditClient } from "../reddit-client"
import { config, listing, token } from "./audit-fixtures"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("audit OAuth token integrity and recovery", () => {
  it("refreshes a rejected unexpired token once and sends the replacement", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(new Response("", { status: 401 }))
      .mockResolvedValueOnce(token("token2"))
      .mockResolvedValueOnce(listing())
    vi.stubGlobal("fetch", fetch)
    expect((await new RedditClient(config).getPost("post1")).orThrow().id).toBe("post1")
    expect(fetch).toHaveBeenCalledTimes(4)
    expect(fetch.mock.calls[1]![1].headers.Authorization).toBe("Bearer token1")
    expect(fetch.mock.calls[3]![1].headers.Authorization).toBe("Bearer token2")
  })

  it.each([401, 503])("does not repeat refresh after refresh/retry failure %s", async (status) => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(token())
      .mockResolvedValueOnce(new Response("", { status: 401 }))
    if (status === 401) fetch.mockResolvedValueOnce(token("token2")).mockResolvedValueOnce(new Response("", { status }))
    else fetch.mockResolvedValueOnce(new Response("", { status }))
    vi.stubGlobal("fetch", fetch)
    expect((await new RedditClient(config).getPost("post1")).isLeft()).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(status === 401 ? 4 : 3)
  })

  it("coalesces concurrent token acquisition and concurrent rejected-token refresh", async () => {
    let exchanges = 0
    const headers: string[] = []
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, options: RequestInit) => {
        if (url.endsWith("/access_token")) {
          exchanges++
          await Promise.resolve()
          return token(`token${exchanges}`)
        }
        const bearer = (options.headers as Record<string, string>).Authorization!
        headers.push(bearer)
        return bearer === "Bearer token1" ? new Response("", { status: 401 }) : listing()
      }),
    )
    const client = new RedditClient(config)
    const values = await Promise.all(Array.from({ length: 8 }, () => client.getPost("post1")))
    expect(values.every((result) => result.isRight())).toBe(true)
    expect(exchanges).toBe(2)
    expect(headers.filter((value) => value === "Bearer token2")).toHaveLength(8)
  })

  it("never exchanges a rejected externally supplied static token", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("", { status: 401 }))
    vi.stubGlobal("fetch", fetch)
    const client = new RedditClient({ ...config, accessToken: "static" })
    expect((await client.getPost("post1")).isLeft()).toBe(true)
    expect(await client.checkAuthentication()).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    {},
    null,
    [],
    { access_token: null, expires_in: 1 },
    { access_token: "", expires_in: 1 },
    { access_token: "   ", expires_in: 1 },
    { access_token: "token", expires_in: "3600" },
    { access_token: "token", expires_in: 0 },
    { access_token: "token", expires_in: -1 },
    { access_token: "token", expires_in: Number.MAX_VALUE },
  ])("rejects malformed token response atomically: %j", async (body) => {
    const fetch = vi.fn().mockImplementation(async () => Response.json(body))
    vi.stubGlobal("fetch", fetch)
    const client = new RedditClient(config)
    expect((await client.authenticate()).isLeft()).toBe(true)
    expect(await client.checkAuthentication()).toBe(false)
    expect(fetch.mock.calls.every(([url]) => String(url).endsWith("/access_token"))).toBe(true)
  })

  it.each(["0", "-1", "Infinity", "nonsense", "Wed, 21 Oct 2015 07:28:00 GMT"])(
    "bounds Retry-After %s",
    async (retryAfter) => {
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(token())
        .mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": retryAfter } }))
        .mockResolvedValueOnce(listing())
      vi.stubGlobal("fetch", fetch)
      const result = await new RedditClient(config).getPost("post1")
      expect(result.isRight()).toBe(true)
      expect(fetch).toHaveBeenCalledTimes(3)
    },
  )
})

describe("audit absolute OAuth admission/body/cancellation bounds", () => {
  it("allows token acquisition with a single admitted operation", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(listing())
    vi.stubGlobal("fetch", fetch)
    expect((await new RedditClient({ ...config, requestPolicy: { maxPending: 1 } }).getPost("post1")).isRight()).toBe(
      true,
    )
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it("caps pending work and recovers slots after errors", async () => {
    const budget = new OAuthRequestBudget({ maxPending: 2, timeoutMs: 1000 })
    let finish!: () => void
    const gate = new Promise<void>((resolve) => {
      finish = resolve
    })
    const first = budget.run(async () => gate)
    const second = budget.run(async () => gate)
    await expect(budget.run(async () => undefined)).rejects.toThrow("CLIENT_BUSY")
    finish()
    await Promise.all([first, second])
    await expect(
      budget.run(async () => {
        throw new Error("fixture failure")
      }),
    ).rejects.toThrow("fixture failure")
    expect(await budget.run(async () => 42)).toBe(42)
  })

  it("enforces an absolute deadline even when fetch ignores abort", async () => {
    vi.useFakeTimers()
    const fetch = vi.fn((_url: string, _options: RequestInit) => new Promise<Response>(() => undefined))
    vi.stubGlobal("fetch", fetch)
    const pending = new RedditClient({ ...config, accessToken: "static", requestPolicy: { timeoutMs: 25 } }).getPost(
      "post1",
    )
    await vi.advanceTimersByTimeAsync(26)
    expect((await pending).swap().orThrow().message).toContain("REQUEST_TIMEOUT")
    expect(fetch.mock.calls[0]![1].signal?.aborted).toBe(true)
  })

  it("cancels public OAuth exact reads with the caller's signal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => undefined)),
    )
    const controller = new AbortController()
    const pending = new RedditClient({ ...config, accessToken: "static" }).getPost(
      "post1",
      undefined,
      controller.signal,
    )
    controller.abort(new Error("fixture cancellation"))
    expect((await pending).swap().orThrow().message).toContain("fixture cancellation")
  })

  it.each([true, false])("bounds declared and streamed body bytes, declared=%s", async (declared) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("x".repeat(21), { ...(declared ? { headers: { "content-length": "21" } } : {}) })),
    )
    const client = new RedditClient({ ...config, accessToken: "static", requestPolicy: { maxBodyBytes: 20 } })
    expect((await client.getPost("post1")).swap().orThrow().message).toContain("RESPONSE_TOO_LARGE")
  })

  it("includes stalled response bodies in the deadline and refuses redirects", async () => {
    vi.useFakeTimers()
    const fetch = vi.fn(
      async (_url: string, _options: RequestInit) =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array([1]))
            },
          }),
        ),
    )
    vi.stubGlobal("fetch", fetch)
    const pending = new RedditClient({ ...config, accessToken: "static", requestPolicy: { timeoutMs: 25 } }).getPost(
      "post1",
    )
    await vi.advanceTimersByTimeAsync(26)
    expect((await pending).swap().orThrow().message).toContain("REQUEST_TIMEOUT")
    expect(fetch.mock.calls[0]![1].redirect).toBe("error")
  })
})
