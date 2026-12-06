import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import * as zlib from "node:zlib"

import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
if (Number(process.versions.node.split(".")[0]) < 24) {
  console.log(
    JSON.stringify({
      skipped: true,
      reason: "Local SQLite feature requires Node 24+; remote MCP remains Node 22 compatible.",
    }),
  )
} else {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "reddit-local-smoke-"))
  const database = path.join(directory, "archive.sqlite")
  const fixture = path.join(directory, "posts.jsonl")
  const preload = path.join(directory, "offline.mjs")
  const base = { subreddit: "fixture", author: "fixture_author", created_utc: 1796486400, selftext: "", score: 0 }
  await fs.writeFile(
    fixture,
    [
      { ...base, id: "a1", title: "EAC HWID report" },
      { ...base, id: "a2", title: "EasyAntiCheat HWID report" },
      { ...base, id: "b1", title: "FortiClient driver analysis" },
    ]
      .map((post) => JSON.stringify(post))
      .join("\n") + "\n",
  )
  await fs.writeFile(preload, `globalThis.fetch=async()=>{throw new Error("NETWORK_DISABLED_FOR_LOCAL_ARCHIVE_TEST")};`)
  const imported = spawnSync(
    process.execPath,
    [path.join(root, "dist/archive.js"), "import", "--db", database, "--file", fixture],
    { cwd: root, encoding: "utf8" },
  )
  assert.equal(imported.status, 0, imported.stderr)
  const fixtureBytes = await fs.readFile(fixture)
  for (const [suffix, bytes] of [
    [".gz", zlib.gzipSync(fixtureBytes)],
    [".zst", zlib.zstdCompressSync(fixtureBytes)],
  ]) {
    const compressed = fixture + suffix
    await fs.writeFile(compressed, bytes)
    const result = spawnSync(
      process.execPath,
      [path.join(root, "dist/archive.js"), "import", "--db", database, "--file", compressed],
      { cwd: root, encoding: "utf8", timeout: 10000 },
    )
    assert.equal(result.status, 0, result.stderr)
  }
  const corrupt = path.join(directory, "corrupt.jsonl.gz")
  await fs.writeFile(corrupt, "not a gzip stream")
  const invalid = spawnSync(
    process.execPath,
    [path.join(root, "dist/archive.js"), "import", "--db", database, "--file", corrupt],
    { cwd: root, encoding: "utf8", timeout: 10000 },
  )
  assert.equal(invalid.status, 1, "Corrupt input must fail, not report a successful import")
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("REDDIT_") && !key.startsWith("OAUTH_")),
  )
  Object.assign(env, {
    TRANSPORT_TYPE: "stdio",
    REDDIT_ENABLE_WRITES: "false",
    REDDIT_AUTH_MODE: "anonymous",
    REDDIT_SEARCH_BACKEND: "local",
    REDDIT_LOCAL_ARCHIVE_DB: database,
  })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", pathToFileURL(preload).href, path.join(root, "dist/bin.js")],
    cwd: root,
    env,
    stderr: "pipe",
  })
  let stderr = ""
  transport.stderr?.on("data", (chunk) => {
    stderr = (stderr + String(chunk)).slice(-2500)
  })
  const client = new Client({ name: "reddit-local-offline-smoke", version: "0.2.0" }, { capabilities: {} })
  const textOf = (result) =>
    (result.content ?? [])
      .filter((item) => item.type === "text")
      .map((item) => item.text)
      .join("\n")
  try {
    await client.connect(transport, { timeout: 20000 })
    const health = await client.callTool({ name: "test_reddit_mcp_server", arguments: {} })
    assert.match(textOf(health), /local_sqlite/)
    assert.match(textOf(health), /imported_posts_only_no_remote_fallback/)
    assert.match(textOf(health), /indexedPosts/)
    assert.match(textOf(health), /lastImportAt/)
    const explicitMode = await client.callTool({
      name: "search_reddit",
      arguments: { query: "HWID", subreddit: "fixture", archive_mode: "scan" },
    })
    assert.equal(explicitMode.structuredContent.requested_archive_mode, "scan")
    assert.equal(explicitMode.structuredContent.effective_archive_mode, "not_applicable")
    const first = await client.callTool({
      name: "search_reddit",
      arguments: { query: "HWID", subreddit: "fixture", limit: 1 },
    })
    assert.ok(!first.isError, textOf(first))
    assert.equal(first.structuredContent.backend, "local_sqlite")
    assert.equal(first.structuredContent.method, "local_fulltext")
    assert.equal(first.structuredContent.local_index.scopePosts, 3)
    assert.equal(first.structuredContent.upstream_error, null)
    assert.match(first.structuredContent.next_cursor, /^la1\./)
    const second = await client.callTool({
      name: "search_reddit",
      arguments: { query: "HWID", subreddit: "fixture", limit: 1, after: first.structuredContent.next_cursor },
    })
    assert.ok(!second.isError, textOf(second))
    assert.equal(second.structuredContent.next_cursor, null)
    assert.ok(textOf(first).includes("a2/"))
    assert.ok(textOf(second).includes("a1/"))
    const aliases = await client.callTool({
      name: "search_reddit",
      arguments: { query: "EasyAntiCheat HWID", subreddit: "fixture" },
    })
    assert.ok(!aliases.isError, textOf(aliases))
    assert.equal(aliases.structuredContent.returned_posts, 2)
    const post = await client.callTool({ name: "get_reddit_post", arguments: { post_id: "a1", subreddit: "fixture" } })
    assert.ok(!post.isError, textOf(post))
    assert.ok(textOf(post).includes("EAC HWID report"))
    assert.ok(textOf(post).includes("Local archive"))
    const absent = await client.callTool({
      name: "search_reddit",
      arguments: { query: "unfindable", subreddit: "fixture" },
    })
    assert.ok(!absent.isError, textOf(absent))
    assert.equal(absent.structuredContent.returned_posts, 0)
    assert.equal(absent.structuredContent.exhaustive, false)
    const mismatch = await client.callTool({
      name: "search_reddit",
      arguments: { query: "FortiClient", subreddit: "fixture", after: first.structuredContent.next_cursor },
    })
    assert.equal(mismatch.isError, true)
    console.log(
      JSON.stringify(
        {
          passed: true,
          network: "disabled",
          checks: [
            "persistent_cli_import",
            "gzip_and_zstd_import",
            "corrupt_input_rejected",
            "local_hwid_search",
            "same_timestamp_pagination",
            "eac_aliases",
            "local_post_read",
            "honest_empty_scope",
            "cursor_scope_binding",
          ],
        },
        null,
        2,
      ),
    )
  } catch (error) {
    console.error(stderr)
    throw error
  } finally {
    await client.close().catch(() => {})
    if (
      path.resolve(path.dirname(directory)) !== path.resolve(os.tmpdir()) ||
      !path.basename(directory).startsWith("reddit-local-smoke-")
    )
      throw new Error("Unsafe smoke cleanup path")
    await fs.rm(directory, { recursive: true, force: true })
  }
}
