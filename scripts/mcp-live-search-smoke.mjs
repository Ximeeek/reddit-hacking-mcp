import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const directory = await fs.mkdtemp(path.join(os.tmpdir(), "reddit-live-smoke-"))
const log = path.join(directory, "requests.jsonl")
const sentinel = path.join(directory, "not-a-database.sqlite")
await fs.writeFile(sentinel, "This must never be opened by live search.")
const baseEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith("REDDIT_") && !key.startsWith("OAUTH_")),
)
const textOf = (result) =>
  (result.content ?? [])
    .filter((item) => item.type === "text")
    .map((item) => item.text)
    .join("\n")
const env = {
  ...baseEnv,
  TRANSPORT_TYPE: "stdio",
  REDDIT_ENABLE_WRITES: "false",
  REDDIT_AUTH_MODE: "auto",
  REDDIT_ACCESS_TOKEN: "synthetic_read_token",
  REDDIT_LOCAL_ARCHIVE_DB: sentinel,
  REDDIT_MAX_RETRIES: "0",
  REDDIT_CACHE: "off",
  MCP_LIVE_HTTP_LOG: log,
}

async function session(backend, status, check) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      "--import",
      pathToFileURL(path.join(root, "scripts/fixtures/live-search.mjs")).href,
      path.join(root, "dist/bin.js"),
    ],
    cwd: directory,
    env: { ...env, REDDIT_SEARCH_BACKEND: backend, MCP_LIVE_STATUS: String(status) },
    stderr: "pipe",
  })
  let stderr = ""
  transport.stderr?.on("data", (chunk) => {
    stderr = (stderr + String(chunk)).slice(-2500)
  })
  const client = new Client({ name: "reddit-live-routing-smoke", version: "0.2.0" }, { capabilities: {} })
  try {
    await client.connect(transport, { timeout: 20000 })
    await check(client)
    assert.ok(!stderr.includes("synthetic_read_token"), "Bearer leaked into server logs")
  } catch (error) {
    console.error(stderr)
    throw error
  } finally {
    await client.close().catch(() => {})
  }
}

try {
  const missing = spawnSync(process.execPath, [path.join(root, "dist/bin.js")], {
    cwd: directory,
    env: { ...baseEnv, REDDIT_SEARCH_BACKEND: "reddit", REDDIT_AUTH_MODE: "auto" },
    encoding: "utf8",
    timeout: 10000,
  })
  assert.equal(missing.status, 1, missing.stderr)
  assert.match(missing.stderr, /Live Reddit search requires/u)
  for (const backend of ["reddit", "auto"]) {
    await session(backend, 200, async (client) => {
      const first = await client.callTool({
        name: "search_reddit",
        arguments: { query: "HWID", subreddit: "ReverseEngineering", sort: "new" },
      })
      assert.ok(!first.isError, textOf(first))
      assert.equal(first.structuredContent.backend, "reddit_oauth")
      assert.equal(first.structuredContent.method, "live_reddit_search")
      assert.equal(first.structuredContent.next_cursor, "t3_a2")
      const next = await client.callTool({
        name: "search_reddit",
        arguments: { query: "HWID", subreddit: "ReverseEngineering", after: first.structuredContent.next_cursor },
      })
      assert.ok(!next.isError, textOf(next))
      assert.equal(next.structuredContent.next_cursor, null)
      assert.ok(textOf(next).includes("/a1/"))
      const absent = await client.callTool({ name: "search_reddit", arguments: { query: "unfindable" } })
      assert.ok(!absent.isError, textOf(absent))
      assert.equal(absent.structuredContent.returned_posts, 0)
      assert.equal(absent.structuredContent.exhaustive, false)
      const research = await client.callTool({
        name: "research_search",
        arguments: { query: "EasyAntiCheat HWID", subreddits: ["ReverseEngineering"], strict: true },
      })
      assert.ok(!research.isError, textOf(research))
      const data = JSON.parse(textOf(research))
      assert.equal(data.method, "live_reddit_search")
      assert.equal(data.results.length, 2)
      assert.ok(data.results.every((post) => post.source === "reddit_api"))
      assert.equal(data.coverage.requestedSince, null)
      const page = await client.callTool({
        name: "research_search",
        arguments: { query: "HWID", subreddits: ["ReverseEngineering"], pages_per_community: 1 },
      })
      const cursor = JSON.parse(textOf(page)).nextBeforeByCommunity
      const continued = await client.callTool({
        name: "research_search",
        arguments: { query: "HWID", subreddits: ["ReverseEngineering"], next_before_by_community: cursor },
      })
      assert.ok(!continued.isError, textOf(continued))
      assert.equal(JSON.parse(textOf(continued)).results[0].id, "a1")
    })
  }
  for (const status of [401, 403, 429]) {
    await session("reddit", status, async (client) => {
      const result = await client.callTool({ name: "search_reddit", arguments: { query: "HWID" } })
      assert.equal(result.isError, true)
      assert.ok(textOf(result).includes(String(status)))
      const research = await client.callTool({
        name: "research_search",
        arguments: { query: "HWID", subreddits: ["ReverseEngineering"] },
      })
      assert.equal(research.isError, true)
      assert.equal(JSON.parse(textOf(research)).method, "live_reddit_search")
    })
  }
  const requests = (await fs.readFile(log, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
  assert.ok(requests.length > 0)
  assert.ok(requests.every((request) => request.path.endsWith("/search.json")))
  console.log(
    JSON.stringify(
      {
        passed: true,
        responses: "synthetic OAuth fixtures",
        requests: requests.length,
        checks: [
          "live_mode_requires_oauth",
          "auto_prefers_oauth_over_existing_database",
          "live_search_and_pagination",
          "research_uses_reddit_search",
          "eac_aliases",
          "historical_live_results",
          "research_fullname_cursors",
          "401_403_429_without_fallback",
          "no_token_in_logs",
        ],
      },
      null,
      2,
    ),
  )
} finally {
  if (
    path.resolve(path.dirname(directory)) !== path.resolve(os.tmpdir()) ||
    !path.basename(directory).startsWith("reddit-live-smoke-")
  )
    throw new Error("Unsafe live smoke cleanup path")
  await fs.rm(directory, { recursive: true, force: true })
}
