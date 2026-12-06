import assert from "node:assert/strict"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { spawn } from "node:child_process"
import { fileURLToPath, pathToFileURL } from "node:url"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "reddit-audit-regression-"))
const checks = []
const text = (result) =>
  result.content
    ?.filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n") ?? ""
const base = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !/^(REDDIT_|OAUTH_|MCP_AUDIT_)/u.test(key)),
)
const env = (mode, extra = {}) => ({
  ...base,
  TRANSPORT_TYPE: "stdio",
  REDDIT_ENABLE_WRITES: "false",
  REDDIT_AUTH_MODE: "anonymous",
  REDDIT_SEARCH_BACKEND: "arctic",
  REDDIT_CACHE: "off",
  REDDIT_MAX_RETRIES: "0",
  MCP_AUDIT_FIXTURE: mode,
  ...extra,
})
async function open(mode, extra = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      "--import",
      pathToFileURL(path.join(repo, "scripts/fixtures/audit-regressions.mjs")).href,
      path.join(repo, "dist/bin.js"),
    ],
    cwd: temporary,
    env: env(mode, extra),
    stderr: "pipe",
  })
  let stderr = ""
  transport.stderr?.on("data", (b) => {
    stderr += b
  })
  const client = new Client({ name: "audit-repair-regressions", version: "1.0.0" })
  await client.connect(transport, { timeout: 15000 })
  return { client, stderr: () => stderr }
}
async function call(client, name, args) {
  return client.callTool({ name, arguments: args }, undefined, { timeout: 15000 })
}
async function exited(extra) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        "--import",
        pathToFileURL(path.join(repo, "scripts/fixtures/audit-regressions.mjs")).href,
        path.join(repo, "dist/bin.js"),
      ],
      { cwd: temporary, env: env("empty", extra), stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    )
    let stdout = "",
      stderr = ""
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error("Startup did not finish within 10 seconds"))
    }, 10000)
    child.stdout.on("data", (b) => {
      stdout += b
    })
    child.stderr.on("data", (b) => {
      stderr += b
    })
    child.once("error", reject)
    child.once("exit", (code) => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    })
  })
}
try {
  const h = await open("empty")
  try {
    for (const [name, args] of [
      ["browse_subreddit", { subreddit: "fixture" }],
      ["get_top_posts", { subreddit: "fixture", time_filter: "hour" }],
      ["get_user_posts", { username: "fixture_author", sort: "top", time_filter: "hour" }],
      ["get_user_comments", { username: "fixture_author", sort: "top", time_filter: "hour" }],
    ]) {
      const result = await call(h.client, name, args)
      assert.ok(!result.isError, text(result))
      assert.match(text(result), /archive/i)
      assert.equal(result.structuredContent.source, "arctic")
      assert.equal(result.structuredContent.returned_items, 0)
      assert.equal(result.structuredContent.exhaustive, false)
      if (args.time_filter === "hour")
        assert.equal(result.structuredContent.filter_coverage.effectiveTimeFilter, "hour")
      checks.push({ check: `empty-provenance:${name}`, passed: true })
    }
    const thread = await call(h.client, "get_post_comments", { post_id: "abc123", subreddit: "fixture", sort: "new" })
    assert.ok(!thread.isError, text(thread))
    assert.match(text(thread), /Archive mode/)
    assert.match(text(thread), /def456/)
    assert.match(text(thread), /sort="new"/)
    checks.push({ check: "empty-thread-keeps-more-ids-and-source", passed: true })
    for (const args of [
      { query: "driver", subreddits: ["bad!name"] },
      { query: "driver", subreddits: ["fixture"], next_before_by_community: { other: "1700000000" } },
    ]) {
      const result = await call(h.client, "research_search", args)
      assert.equal(result.isError, true)
      assert.equal(result.structuredContent.errorCategory, "validation")
      checks.push({ check: "semantic-validation", passed: true })
    }
  } finally {
    await h.client.close()
  }
  for (const mode of ["refresh", "second-401"]) {
    const log = path.join(temporary, mode + ".jsonl")
    const h = await open(mode, {
      REDDIT_AUTH_MODE: "authenticated",
      REDDIT_SEARCH_BACKEND: "reddit",
      REDDIT_CLIENT_ID: "fixture",
      REDDIT_CLIENT_SECRET: "synthetic_only",
      MCP_AUDIT_LOG: log,
    })
    try {
      const result = await call(h.client, "get_user_info", { username: "fixture_author" })
      assert.equal(Boolean(result.isError), mode === "second-401", text(result))
      const requests = (await fs.readFile(log, "utf8")).trim().split("\n").map(JSON.parse)
      assert.equal(requests.filter((r) => r.exchange).length, 2)
      const resources = requests.filter((r) => r.path === "/user/fixture_author/about.json")
      assert.equal(resources.length, 2)
      assert.equal(resources[0].authorization, "Bearer audit_token_1")
      assert.equal(resources[1].authorization, "Bearer audit_token_2")
      assert.ok(resources.every((r) => r.signal))
      checks.push({ check: `oauth:${mode}`, passed: true })
    } finally {
      await h.client.close()
    }
  }
  for (const mode of ["wrong-post", "malformed-post", "wrong-comment"]) {
    const h = await open(mode)
    try {
      const result =
        mode === "wrong-comment"
          ? await call(h.client, "get_more_comments", { link_id: "t3_abc123", comment_ids: ["def456"] })
          : await call(h.client, "get_reddit_post", { post_id: "abc123", subreddit: "fixture" })
      assert.equal(result.isError, true, text(result))
      checks.push({ check: `archive-source-identity:${mode}`, passed: true })
    } finally {
      await h.client.close()
    }
  }
  const exact = await open("identity", {
    REDDIT_AUTH_MODE: "auto",
    REDDIT_SEARCH_BACKEND: "reddit",
    REDDIT_ACCESS_TOKEN: "synthetic_static",
  })
  try {
    for (const [name, args] of [
      ["get_reddit_post", { post_id: "abc123", subreddit: "fixture" }],
      ["get_post_comments", { post_id: "abc123", subreddit: "different" }],
    ]) {
      const result = await call(exact.client, name, args)
      assert.equal(result.isError, true, text(result))
      checks.push({ check: `oauth-source-identity:${name}`, passed: true })
    }
  } finally {
    await exact.client.close()
  }
  const malformed = await exited({
    MCP_AUDIT_FIXTURE: "malformed-auth",
    REDDIT_AUTH_MODE: "authenticated",
    REDDIT_SEARCH_BACKEND: "reddit",
    REDDIT_CLIENT_ID: "fixture",
    REDDIT_CLIENT_SECRET: "synthetic_only",
  })
  assert.equal(malformed.code, 1)
  assert.doesNotMatch(malformed.stderr, /Bearer undefined/)
  checks.push({ check: "malformed-oauth-fails-startup", passed: true })
  if (Number(process.versions.node.split(".")[0]) >= 24) {
    const corrupt = path.join(temporary, "corrupt.sqlite")
    await fs.writeFile(corrupt, "This is not SQLite")
    const broken = await exited({ REDDIT_SEARCH_BACKEND: "local", REDDIT_LOCAL_ARCHIVE_DB: corrupt })
    assert.equal(broken.code, 1)
    assert.match(broken.stderr, /LOCAL_STORAGE_INVALID/)
    assert.equal(broken.stdout, "")
    checks.push({ check: "corrupt-sqlite-nonzero-exit", passed: true })
  }
  console.log(
    JSON.stringify(
      { checkedAt: new Date().toISOString(), network: "synthetic upstream only; no external writes", checks },
      null,
      2,
    ),
  )
} finally {
  await fs.rm(temporary, { recursive: true, force: true })
}
