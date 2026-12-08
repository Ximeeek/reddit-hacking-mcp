import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const live = process.argv.includes("--live")
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith("REDDIT_") && !key.startsWith("OAUTH_")),
)
Object.assign(env, { TRANSPORT_TYPE: "stdio", REDDIT_ENABLE_WRITES: "false", REDDIT_AUTH_MODE: "anonymous" })
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(root, "dist/bin.js")],
  cwd: root,
  env,
  stderr: "pipe",
})
let stderr = ""
transport.stderr?.on("data", (chunk) => {
  stderr = (stderr + String(chunk)).slice(-2000)
})
const client = new Client({ name: "reddit-hacking-mcp-smoke", version: "0.2.0" }, { capabilities: {} })
const report = { checkedAt: new Date().toISOString(), live, checks: [] }
const call = async (name, args) => {
  const started = Date.now()
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 90000 })
  const text = (result.content ?? [])
    .filter((item) => item.type === "text")
    .map((item) => item.text)
    .join("\n")
  assert.ok(!result.isError, `${name}: ${text.slice(0, 500)}`)
  report.checks.push({ name, elapsedMs: Date.now() - started, outputCharacters: text.length })
  return text
}
try {
  await client.connect(transport, { timeout: 20000 })
  const tools = (await client.listTools()).tools
  report.toolCount = tools.length
  report.server = client.getServerVersion()
  assert.equal(report.server.name, "reddit-hacking-mcp")
  assert.equal(report.server.version, "0.2.0")
  const canonicalInstructions = (await fs.readFile(path.join(root, "src/instructions.ts"), "utf8")).match(
    /export const SERVER_INSTRUCTIONS = `([\s\S]*?)`/u,
  )?.[1]
  // JavaScript normalizes source line endings inside template literals; Git's
  // Windows checkout can still leave CRLF in the source file read above.
  assert.equal(client.getInstructions(), canonicalInstructions?.replace(/\r\n?/gu, "\n"))
  report.instructionCharacters = client.getInstructions().length
  assert.equal(tools.length, 20)
  assert.ok(
    tools.every((tool) => !/^(create_post|reply_to_post|delete_|edit_|save_content|unsave_content)/.test(tool.name)),
  )
  const catalog = JSON.parse(await call("research_catalog", {}))
  assert.equal(catalog.communities.length, 36)
  assert.equal(catalog.scope, "shared_built_in_catalogue")
  assert.equal(catalog.topics.length, 21)
  assert.ok(catalog.communities.every((item) => item.tier !== "historical"))
  assert.equal(catalog.liveStatusChecked, false)
  const guide = JSON.parse(await call("research_guide", { query: "kernel driver bypass AC" }))
  assert.equal(guide.topic, "anti_cheat")
  assert.ok(guide.communities.includes("cheatengine"))
  assert.equal(guide.firstCall.arguments.pages_per_community, 1)
  assert.deepEqual(guide.firstCall.arguments.subreddits, guide.communities.slice(0, 1))
  const webGuide = JSON.parse(await call("research_guide", { query: "authentication bypass" }))
  assert.equal(webGuide.topic, "web_authentication")
  assert.ok(webGuide.communities.includes("websecurityresearch"))
  assert.ok(webGuide.webResearch.evidenceChecklist.length > 0)
  const apiGuide = JSON.parse(await call("research_guide", { query: "GraphQL IDOR" }))
  assert.equal(apiGuide.topic, "api_security")
  assert.ok(!apiGuide.communities.includes("graphql"))
  assert.ok(apiGuide.webResearch.contextualSources.some((item) => item.subreddit === "graphql"))
  assert.equal(catalog.oauthAvailabilityChecked, false)
  assert.ok(catalog.communities.some((item) => item.name === "websecurityresearch" && item.webRole === "core"))
  const fullCatalog = JSON.parse(await call("research_catalog", { include_historical: true }))
  assert.equal(fullCatalog.communities.length, 46)
  for (const topic of catalog.topics) {
    const route = JSON.parse(await call("research_guide", { query: topic.replaceAll("_", " ") }))
    assert.ok(route.communities.length > 0 && route.communities.length <= 6)
  }
  if (live) {
    const search = JSON.parse(
      await call("research_search", { query: "kernel driver bypass ac", pages_per_community: 2, limit: 10 }),
    )
    assert.ok(search.results.length > 0, "No topic candidates in reported archive sample")
    assert.ok(
      search.coverage.communities.filter((item) => item.pages > 0).length >= 2,
      "Fewer than two communities read",
    )
    assert.equal(search.coverage.exhaustiveRedditSearch, false)
    assert.ok(search.results.every((item) => item.matchedGroups.length >= 2 && item.source === "arctic_shift_archive"))
    report.search = {
      results: search.results.length,
      exactGroupMatches: search.results.filter((item) => item.match === "all_query_groups").length,
      scannedPosts: search.coverage.scannedPosts,
      errors: search.coverage.errors,
      communities: search.coverage.communities,
      candidates: search.results.map((item) => ({
        id: item.id,
        subreddit: item.subreddit,
        title: item.title,
        url: item.url,
        match: item.match,
        matchedGroups: item.matchedGroups,
        missingGroups: item.missingGroups,
      })),
    }
    const hit = search.results[0]
    const post = await call("get_reddit_post", { post_id: hit.id, subreddit: hit.subreddit })
    assert.ok(post.includes(hit.title))
    await call("get_post_comments", { post_id: hit.id, subreddit: hit.subreddit, limit: 5 })
    const knownComments = await call("get_post_comments", { post_id: "reg8c9", subreddit: "anticheat", limit: 5 })
    assert.ok(knownComments.includes("modify the process"), "Known archived comment was not returned")
    const native = await call("search_reddit", {
      query: "kernel driver",
      subreddit: "ReverseEngineering",
      limit: 5,
      time_filter: "year",
    })
    assert.ok(native.includes("Archive mode"), "Native keyless search omitted archive provenance")
  }
  const optTransport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(root, "dist/bin.js")],
    cwd: root,
    env: { ...env, REDDIT_ENABLE_WRITES: "true" },
    stderr: "pipe",
  })
  optTransport.stderr?.on("data", () => {})
  const optClient = new Client({ name: "reddit-hacking-mcp-opt-in-check", version: "0.2.0" }, { capabilities: {} })
  try {
    await optClient.connect(optTransport, { timeout: 20000 })
    const optTools = (await optClient.listTools()).tools
    assert.equal(optTools.length, 28)
    assert.ok(optTools.some((tool) => tool.name === "create_post"))
    report.optInRegistrationPassed = true
  } finally {
    await optClient.close().catch(() => {})
  }
  report.passed = true
  console.log(JSON.stringify(report, null, 2))
} catch (error) {
  report.passed = false
  report.error = String(error)
  console.log(JSON.stringify(report, null, 2))
  console.error(stderr)
  process.exitCode = 1
} finally {
  await client.close().catch(() => {})
  if (live) {
    await fs.mkdir(path.join(root, ".local"), { recursive: true })
    await fs.writeFile(path.join(root, ".local/live-validation.json"), JSON.stringify(report, null, 2) + "\n")
  }
}
