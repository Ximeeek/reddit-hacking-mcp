import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const report = { checkedAt: new Date().toISOString(), network: "synthetic_only", checks: [] }

const textOf = (result) =>
  (result.content ?? [])
    .filter((item) => item.type === "text")
    .map((item) => item.text)
    .join("\n")

const metadataOf = (result) => {
  assert.ok(!result.isError, textOf(result))
  const json = result.content.findLast((item) => item.type === "text")
  assert.equal(json?.type, "text")
  const metadata = JSON.parse(json.text)
  assert.deepEqual(result.structuredContent, metadata, "MCP structuredContent and JSON text must agree")
  return metadata
}

async function withFixture(scenario, check) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("REDDIT_") && !key.startsWith("OAUTH_")),
  )
  Object.assign(env, {
    TRANSPORT_TYPE: "stdio",
    REDDIT_ENABLE_WRITES: "false",
    REDDIT_AUTH_MODE: "anonymous",
    REDDIT_SEARCH_BACKEND: "arctic",
    MCP_SEARCH_FIXTURE: scenario,
  })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      "--import",
      pathToFileURL(path.join(root, "scripts/fixtures/archive-search.mjs")).href,
      path.join(root, "dist/bin.js"),
    ],
    cwd: root,
    env,
    stderr: "pipe",
  })
  let stderr = ""
  transport.stderr?.on("data", (chunk) => {
    stderr = (stderr + String(chunk)).slice(-2000)
  })
  const client = new Client({ name: "reddit-mcp-search-regression", version: "0.2.0" }, { capabilities: {} })
  try {
    await client.connect(transport, { timeout: 20000 })
    await check(client)
    report.checks.push({ scenario, passed: true })
  } catch (error) {
    throw new Error(`${scenario}: ${String(error)}\n${stderr}`, { cause: error })
  } finally {
    await client.close().catch(() => {})
  }
}

try {
  await withFixture("healthy-keyword", async (client) => {
    const result = await client.callTool({
      name: "search_reddit",
      arguments: { query: "needle", subreddit: "fixture", limit: 100 },
    })
    const metadata = metadataOf(result)
    assert.equal(metadata.method, "archive_fulltext")
    assert.equal(metadata.status, "ok")
    assert.equal(metadata.returned_posts, 5)
    assert.equal(metadata.result_order, "oldest_first")
    assert.equal(metadata.keyword_page_size, 5)
    assert.equal(metadata.upstream_error, null)
    assert.equal(metadata.continuation_archive_mode, "auto")
    assert.match(metadata.next_cursor, /^as1:\d{9,10}:0$/)
    const next = await client.callTool({
      name: "search_reddit",
      arguments: { query: "needle", subreddit: "fixture", limit: 100, after: metadata.next_cursor },
    })
    const nextMetadata = metadataOf(next)
    assert.equal(nextMetadata.method, "archive_fulltext")
    assert.equal(nextMetadata.returned_posts, 1)
    assert.equal(nextMetadata.next_cursor, null)
    assert.equal(nextMetadata.result_order, "oldest_first")
  })
  await withFixture("warmup-keyword", async (client) => {
    const result = await client.callTool({
      name: "search_reddit",
      arguments: { query: "needle", subreddit: "fixture" },
    })
    const metadata = metadataOf(result)
    assert.equal(metadata.method, "archive_fulltext")
    assert.equal(metadata.status, "ok")
    assert.equal(metadata.returned_posts, 5)
    assert.equal(metadata.upstream_error, null)
  })
  await withFixture("recovery", async (client) => {
    const tools = (await client.listTools()).tools
    const search = tools.find((tool) => tool.name === "search_reddit")
    assert.ok(search.description.includes("ZERO MATCHES"))
    assert.deepEqual(search.inputSchema.properties.archive_mode.enum, ["auto", "scan"])
    assert.equal(search.inputSchema.properties.scan_pages.maximum, 3)

    const first = await client.callTool({
      name: "search_reddit",
      arguments: { query: "FortiClient", subreddit: "fixture", time_filter: "all", limit: 5 },
    })
    const metadata = metadataOf(first)
    assert.equal(metadata.status, "degraded")
    assert.equal(metadata.method, "bounded_archive_scan")
    assert.equal(metadata.inspected_posts, 100)
    assert.equal(metadata.matched_posts, 0)
    assert.equal(metadata.exhaustive, false)
    assert.equal(metadata.upstream_error.http_status, 422)
    assert.equal(metadata.next_cursor, String(Date.parse("2026-12-05T15:00:00Z") / 1000 - 99))
    assert.match(textOf(first), /^# Limited archive scan — degraded search/)
    assert.ok(!textOf(first).includes("No results found"))
    assert.ok(textOf(first).includes(metadata.effective_date_range.oldest_post_at))

    const next = await client.callTool({
      name: "search_reddit",
      arguments: {
        query: "FortiClient",
        subreddit: "fixture",
        after: metadata.next_cursor,
        archive_mode: "scan",
        limit: 5,
      },
    })
    const nextMetadata = metadataOf(next)
    assert.equal(nextMetadata.returned_posts, 1)
    assert.equal(nextMetadata.inspected_posts, 2)
    assert.ok(textOf(next).includes("FortiClient driver analysis"))
    assert.equal(nextMetadata.next_cursor, null)

    const normalized = await client.callTool({
      name: "search_reddit",
      arguments: {
        query: "EasyAntiCheat HWID",
        subreddit: "fixture",
        archive_mode: "scan",
        scan_pages: 2,
        limit: 5,
      },
    })
    const normalizedMetadata = metadataOf(normalized)
    assert.equal(normalizedMetadata.scanned_pages, 2)
    assert.equal(normalizedMetadata.inspected_posts, 102)
    assert.equal(normalizedMetadata.matched_posts, 1)
    assert.ok(textOf(normalized).includes("EAC HWID report"))

    const quoted = await client.callTool({
      name: "search_reddit",
      arguments: { query: '"exact phrase"', subreddit: "fixture" },
    })
    assert.equal(quoted.isError, true)
    assert.ok(textOf(quoted).includes("quoted phrases"))
  })
  await withFixture("empty-keyword", async (client) => {
    const result = await client.callTool({
      name: "search_reddit",
      arguments: { query: "needle", subreddit: "fixture" },
    })
    const metadata = metadataOf(result)
    assert.equal(metadata.method, "archive_fulltext")
    assert.equal(metadata.status, "ok")
    assert.equal(metadata.inspected_posts, null)
    assert.equal(metadata.effective_date_range, null)
    assert.equal(metadata.exhaustive, false)
  })
  for (const scenario of ["forbidden", "rate-limit", "total-failure"]) {
    await withFixture(scenario, async (client) => {
      const result = await client.callTool({
        name: "search_reddit",
        arguments: { query: "needle", subreddit: "fixture" },
      })
      assert.equal(result.isError, true, textOf(result))
      assert.ok(!textOf(result).includes("No results found"))
    })
  }
  report.passed = true
  console.log(JSON.stringify(report, null, 2))
} catch (error) {
  report.passed = false
  report.error = String(error)
  console.error(JSON.stringify(report, null, 2))
  process.exitCode = 1
}
