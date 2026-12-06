#!/usr/bin/env node
/* eslint-disable functype/prefer-either, functype/no-let, functype/no-imperative-loops, functype/no-array-mutation --
 * Streaming import and bounded public-data synchronization are CLI I/O boundaries.
 */
import { createReadStream } from "node:fs"
import { resolve } from "node:path"
import { pipeline } from "node:stream/promises"
import { StringDecoder } from "node:string_decoder"
import { parseArgs } from "node:util"
import * as zlib from "node:zlib"

import { ApiError, ValidationError } from "./client/errors"
import { defaultLocalArchivePath, LocalArchive } from "./local-archive"
import { normalizeSubreddit } from "./utils/reddit-identifiers"

const API = "https://arctic-shift.photon-reddit.com/api"

async function readPublic(path: string, params: Record<string, string>): Promise<readonly unknown[]> {
  const url = `${API}${path}?${new URLSearchParams(params)}`
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(url, {
      headers: { "User-Agent": "node:reddit-local-archive:0.2.0", Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    })
    const body = await response.text()
    const json = JSON.parse(body) as { readonly data?: readonly unknown[]; readonly error?: string }
    if (response.ok && !json.error && Array.isArray(json.data)) return json.data
    const timeout = response.status === 422 && /timeout|timed out/iu.test(json.error ?? "")
    const reset = Number(response.headers.get("x-ratelimit-reset") ?? 3)
    const wait = response.status === 429 ? Math.max(0, Number.isFinite(reset) ? reset : 3) : 3
    if (attempt === 0 && (timeout || response.status === 429) && wait <= 10) {
      await new Promise((done) => setTimeout(done, wait * 1000))
      continue
    }
    throw new ApiError(
      `Import source HTTP ${response.status}: ${json.error ?? body.slice(0, 200)}. Already imported local records remain available.`,
    )
  }
  throw new ApiError("Public archive read failed.")
}

async function importJsonl(store: LocalArchive, file: string): Promise<number> {
  const input = createReadStream(file)
  let count = 0
  let lineNumber = 0
  let pending = ""
  let batch: unknown[] = []
  const decoder = new StringDecoder("utf8")
  const line = (value: string) => {
    lineNumber++
    const text = value.replace(/^\uFEFF/u, "").trim()
    if (!text) return
    if (text.length > 2_000_000) throw new ValidationError(`Oversized record at line ${lineNumber}.`)
    try {
      batch.push(JSON.parse(text) as unknown)
    } catch {
      throw new ValidationError(`Invalid JSON at line ${lineNumber}.`)
    }
    if (batch.length >= 500) {
      count += store.importPosts(batch, file)
      batch = []
    }
  }
  const consume = async (source: AsyncIterable<Buffer>) => {
    for await (const chunk of source) {
      pending += decoder.write(chunk)
      let end = pending.indexOf("\n")
      while (end !== -1) {
        line(pending.slice(0, end))
        pending = pending.slice(end + 1)
        end = pending.indexOf("\n")
      }
      if (pending.length > 2_000_000) throw new ValidationError(`Oversized record near line ${lineNumber + 1}.`)
    }
    pending += decoder.end()
    if (pending.trim()) line(pending)
    if (batch.length) count += store.importPosts(batch, file)
  }
  if (file.toLowerCase().endsWith(".gz")) await pipeline(input, zlib.createGunzip(), consume)
  else if (file.toLowerCase().endsWith(".zst")) {
    if (typeof zlib.createZstdDecompress !== "function")
      throw new ValidationError("Zstandard imports require a Node.js build with Zstd support (Node 24+).")
    await pipeline(input, zlib.createZstdDecompress(), consume)
  } else await pipeline(input, consume)
  return count
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      db: { type: "string" },
      file: { type: "string" },
      subreddit: { type: "string" },
      ids: { type: "string" },
      pages: { type: "string", default: "3" },
      query: { type: "string" },
      limit: { type: "string", default: "10" },
      refresh: { type: "boolean", default: false },
    },
  })
  const command = positionals[0] ?? "status"
  if (!["status", "search", "import", "sync", "fetch"].includes(command))
    throw new ValidationError(
      "Commands: status, search --query TEXT, import --file FILE.jsonl[.gz|.zst], sync --subreddit NAME --pages 1..50, fetch --ids ID,ID.",
    )
  if (command === "import" && !values.file) throw new ValidationError("import requires --file FILE.jsonl[.gz|.zst].")
  if (command === "fetch" && !values.ids) throw new ValidationError("fetch requires --ids ID,ID (at most 100).")
  const subreddit = values.subreddit ? normalizeSubreddit(values.subreddit) : ""
  if (command === "sync" && !/^[a-z0-9_]{2,24}$/iu.test(subreddit))
    throw new ValidationError("sync requires one --subreddit NAME.")
  const pages = Number(values.pages)
  if (command === "sync" && (!Number.isInteger(pages) || pages < 1 || pages > 50))
    throw new ValidationError("--pages must be 1..50 (100 posts per page).")
  const path = resolve(values.db ?? process.env.REDDIT_LOCAL_ARCHIVE_DB ?? defaultLocalArchivePath())
  const store = new LocalArchive(path, { readOnly: command === "search" || command === "status" })
  try {
    let processed = 0
    if (command === "import") processed = await importJsonl(store, resolve(values.file!))
    if (command === "fetch") {
      const ids = values.ids!.split(",").map((id) => id.trim().replace(/^t3_/u, ""))
      if (ids.length > 100 || ids.some((id) => !/^[a-z0-9]+$/iu.test(id)))
        throw new ValidationError("Supply 1..100 post ids.")
      processed = store.importPosts(
        await readPublic("/posts/ids", { ids: ids.join(",") }),
        `${API}/posts/ids (explicit ids)`,
      )
    }
    if (command === "sync") {
      const state = store.syncState(subreddit)
      let cursor = values.refresh ? undefined : state.nextBefore
      if (!state.exhausted || values.refresh) {
        for (let page = 0; page < pages; page++) {
          const records = await readPublic("/posts/search", {
            subreddit,
            sort: "desc",
            limit: "100",
            ...(cursor ? { before: cursor } : {}),
          })
          processed += store.importPosts(records, `${API}/posts/search (listing r/${subreddit})`)
          const dates = records.map((record) => Number((record as Record<string, unknown>).created_utc))
          const oldest = dates.length ? Math.min(...dates) : 0
          if (records.length >= 100 && cursor && oldest >= Number(cursor))
            throw new ApiError("Import cursor did not progress; stopping without overwriting its saved position.")
          cursor = records.length >= 100 ? String(oldest) : undefined
          if (!values.refresh) store.saveSyncState(subreddit, cursor)
          if (!cursor) break
          if (page + 1 < pages) await new Promise((done) => setTimeout(done, 1000))
        }
      }
    }
    if (command === "search")
      console.log(
        JSON.stringify(
          store.search(values.query ?? positionals.slice(1).join(" "), {
            subreddit: values.subreddit,
            limit: Number(values.limit),
          }),
          null,
          2,
        ),
      )
    else
      console.log(
        JSON.stringify({ database: path, processedPosts: processed, coverage: store.stats(values.subreddit) }, null, 2),
      )
  } finally {
    store.close()
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
