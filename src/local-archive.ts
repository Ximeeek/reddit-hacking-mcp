/* eslint-disable functype/prefer-either, functype/prefer-list, functype/no-let, functype/no-imperative-loops, functype/no-array-mutation --
 * Native SQLite/transaction boundary. The Reddit client captures failures in its typed error channel.
 */
import { createHash } from "node:crypto"
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname } from "node:path"
import type * as Sqlite from "node:sqlite"
import { fileURLToPath } from "node:url"

import { Option } from "functype"

import { ApiError, NotFoundError, ValidationError } from "./client/errors"
import { unavailableAuthor } from "./client/source-scope"
import { canonicalText, matchQuery, queryGroups, queryIssue } from "./research/matching"
import type { LocalIndexInfo, Page, RedditMetric, RedditPost } from "./types"
import { normalizeSubreddit, normalizeThingId } from "./utils/reddit-identifiers"

const SCHEMA_VERSION = "1"
const MAX_CANDIDATES = 10_000
const ID = /^[a-z0-9]+$/iu
const WINDOWS: Readonly<Record<string, number>> = {
  all: 0,
  hour: 3600,
  day: 86400,
  week: 604800,
  month: 2592000,
  year: 31536000,
}
type Candidate = { readonly id: string; readonly created_utc: number; readonly record_json: string }
type StatsRow = { readonly count: number; readonly oldest?: number; readonly newest?: number }
type Cursor = {
  readonly v: number
  readonly fingerprint: string
  readonly time: number
  readonly id: string
  readonly since: number
  readonly until: number
}
export type LocalSearchOptions = {
  readonly subreddit?: string
  readonly timeFilter?: string
  readonly limit?: number
  readonly after?: string
  readonly archiveMode?: "auto" | "scan"
}

export function defaultLocalArchivePath(): string {
  // Both source and bundled entry points live one directory below the package root.
  return fileURLToPath(new URL("../.local/reddit-archive.sqlite", import.meta.url))
}

function archiveMetric(value: unknown, name: string, min = -Infinity, max = Infinity): RedditMetric {
  if (value === undefined || value === null) return null
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
    throw new ValidationError(`Invalid local post ${name}: expected a finite numeric metric or null.`)
  return value
}

function normalizePost(value: unknown): RedditPost {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ValidationError("Expected a Reddit post object.")
  const raw = value as Readonly<Record<string, unknown>>
  const id = typeof raw.id === "string" ? normalizeThingId(raw.id).toLowerCase() : ""
  const subreddit = typeof raw.subreddit === "string" ? normalizeSubreddit(raw.subreddit) : ""
  const createdUtc = Number(raw.created_utc ?? raw.createdUtc)
  if (
    !ID.test(id) ||
    !/^[a-z0-9_]{2,24}$/iu.test(subreddit) ||
    typeof raw.title !== "string" ||
    !Number.isSafeInteger(createdUtc) ||
    createdUtc <= 0 ||
    createdUtc > 9_999_999_999
  )
    throw new ValidationError("A post requires a valid id, subreddit, title and created_utc timestamp.")
  const post: RedditPost = {
    id,
    subreddit,
    title: raw.title,
    author: typeof raw.author === "string" ? raw.author : "[unknown]",
    ...(typeof raw.author !== "string" || unavailableAuthor(raw.author) ? { missingAuthor: true } : {}),
    selftext: typeof raw.selftext === "string" ? raw.selftext : "",
    url: typeof raw.url === "string" ? raw.url : undefined,
    score: archiveMetric(raw.score, "score"),
    upvoteRatio: archiveMetric(
      raw.upvote_ratio !== undefined ? raw.upvote_ratio : raw.upvoteRatio,
      "upvote_ratio",
      0,
      1,
    ),
    numComments: archiveMetric(raw.num_comments !== undefined ? raw.num_comments : raw.numComments, "num_comments", 0),
    createdUtc,
    over18: Boolean(raw.over_18 ?? raw.over18),
    spoiler: Boolean(raw.spoiler),
    edited: Boolean(raw.edited),
    isSelf: Boolean(raw.is_self ?? raw.isSelf),
    linkFlairText:
      typeof (raw.link_flair_text ?? raw.linkFlairText) === "string"
        ? String(raw.link_flair_text ?? raw.linkFlairText)
        : undefined,
    permalink:
      typeof raw.permalink === "string" && raw.permalink.startsWith("/r/")
        ? raw.permalink
        : `/r/${subreddit}/comments/${id}/`,
  }
  if (JSON.stringify(post).length > 2_000_000) throw new ValidationError("Post exceeds the local record size limit.")
  return post
}

function decodeCursor(value: string, fingerprint: string): Cursor {
  try {
    if (value.length > 2048 || !/^la1\.[A-Za-z0-9_-]+$/u.test(value)) throw new Error("format")
    const parsed = JSON.parse(Buffer.from(value.slice(4), "base64url").toString("utf8")) as Cursor
    if (
      parsed.v !== 1 ||
      parsed.fingerprint !== fingerprint ||
      typeof parsed.id !== "string" ||
      !ID.test(parsed.id) ||
      !Number.isSafeInteger(parsed.time) ||
      !Number.isSafeInteger(parsed.since) ||
      !Number.isSafeInteger(parsed.until) ||
      parsed.time <= 0 ||
      parsed.since < 0 ||
      parsed.since > parsed.time ||
      parsed.time >= parsed.until
    )
      throw new Error("bounds")
    return parsed
  } catch {
    throw new ValidationError(
      "Invalid local cursor or changed query scope. Reuse the same query, subreddit and time_filter.",
    )
  }
}

/** Persistent local post index. This class never performs a network request. */
export class LocalArchive {
  private readonly db: Sqlite.DatabaseSync
  private readonly readOnly: boolean
  private readonly now: () => number

  constructor(
    readonly path: string,
    options: { readonly readOnly?: boolean; readonly now?: () => number } = {},
  ) {
    if (Number(process.versions.node.split(".")[0]) < 24)
      throw new ValidationError("The local SQLite archive requires Node.js 24 or newer.")
    this.readOnly = options.readOnly ?? false
    this.now = options.now ?? Date.now
    if (!this.readOnly && path !== ":memory:") mkdirSync(dirname(path), { recursive: true })
    // Lazy built-in loading keeps the existing remote-only MCP compatible with Node 22.
    const sqlite = createRequire(import.meta.url)("node:sqlite") as typeof Sqlite
    this.db = new sqlite.DatabaseSync(path, { readOnly: this.readOnly })
    this.db.exec("PRAGMA busy_timeout=5000")
    if (!this.readOnly) {
      this.db.exec(`
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS archive_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        INSERT OR IGNORE INTO archive_meta VALUES('schema_version', '${SCHEMA_VERSION}');
        CREATE TABLE IF NOT EXISTS posts(
          id TEXT PRIMARY KEY, subreddit TEXT NOT NULL COLLATE NOCASE, created_utc INTEGER NOT NULL,
          record_json TEXT NOT NULL, search_text TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS posts_scope_date ON posts(subreddit, created_utc DESC, id DESC);
        CREATE INDEX IF NOT EXISTS posts_date ON posts(created_utc DESC, id DESC);
        CREATE VIRTUAL TABLE IF NOT EXISTS posts_fts USING fts5(search_text, content='posts', content_rowid='rowid');
        CREATE TRIGGER IF NOT EXISTS posts_ai AFTER INSERT ON posts BEGIN
          INSERT INTO posts_fts(rowid, search_text) VALUES(new.rowid, new.search_text);
        END;
        CREATE TRIGGER IF NOT EXISTS posts_ad AFTER DELETE ON posts BEGIN
          INSERT INTO posts_fts(posts_fts, rowid, search_text) VALUES('delete', old.rowid, old.search_text);
        END;
        CREATE TRIGGER IF NOT EXISTS posts_au AFTER UPDATE ON posts BEGIN
          INSERT INTO posts_fts(posts_fts, rowid, search_text) VALUES('delete', old.rowid, old.search_text);
          INSERT INTO posts_fts(rowid, search_text) VALUES(new.rowid, new.search_text);
        END;
        CREATE TABLE IF NOT EXISTS imports(source TEXT NOT NULL, imported_at TEXT NOT NULL, processed_posts INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS sync_state(subreddit TEXT PRIMARY KEY COLLATE NOCASE, next_before TEXT, exhausted INTEGER NOT NULL);
      `)
    }
    const version = this.db.prepare("SELECT value FROM archive_meta WHERE key='schema_version'").get()
    if (version?.value !== SCHEMA_VERSION) {
      this.db.close()
      throw new ApiError("Unsupported local archive schema.")
    }
  }

  close(): void {
    this.db.close()
  }

  importPosts(values: readonly unknown[], source: string): number {
    if (this.readOnly) throw new ApiError("Local archive is open read-only.")
    if (!source.trim() || source.length > 2048) throw new ValidationError("Supply a short data source label.")
    const posts = values.map(normalizePost)
    const insert = this.db
      .prepare(`INSERT INTO posts(id, subreddit, created_utc, record_json, search_text) VALUES(?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET subreddit=excluded.subreddit, created_utc=excluded.created_utc,
        record_json=excluded.record_json, search_text=excluded.search_text`)
    this.db.exec("BEGIN IMMEDIATE")
    try {
      for (const post of posts)
        insert.run(
          post.id,
          post.subreddit,
          post.createdUtc,
          JSON.stringify(post),
          canonicalText(`${post.title}\n${post.selftext ?? ""}`),
        )
      this.db.prepare("INSERT INTO imports VALUES(?,?,?)").run(source, new Date(this.now()).toISOString(), posts.length)
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
    return posts.length
  }

  stats(subreddit?: string): LocalIndexInfo {
    const total = this.db.prepare("SELECT count(*) count FROM posts").get() as unknown as StatsRow
    const scope = (subreddit
      ? this.db
          .prepare(
            "SELECT count(*) count, min(created_utc) oldest, max(created_utc) newest FROM posts WHERE subreddit=?",
          )
          .get(subreddit)
      : this.db
          .prepare("SELECT count(*) count, min(created_utc) oldest, max(created_utc) newest FROM posts")
          .get()) as unknown as StatsRow
    const imported = this.db.prepare("SELECT max(imported_at) imported_at FROM imports").get()
    const sources = this.db.prepare("SELECT DISTINCT source FROM imports ORDER BY source LIMIT 20").all()
    return {
      indexedPosts: total.count,
      scopePosts: scope.count,
      inspectedCandidates: 0,
      oldestPostAt: typeof scope.oldest === "number" ? new Date(scope.oldest * 1000).toISOString() : undefined,
      newestPostAt: typeof scope.newest === "number" ? new Date(scope.newest * 1000).toISOString() : undefined,
      lastImportAt: typeof imported?.imported_at === "string" ? imported.imported_at : undefined,
      sources: sources.map((row) => String(row.source)),
    }
  }

  getPost(id: string, subreddit?: string): RedditPost {
    const key = normalizeThingId(id).toLowerCase()
    if (!ID.test(key)) throw new ValidationError("Invalid post id.")
    const row = this.db.prepare("SELECT record_json FROM posts WHERE id=?").get(key)
    if (typeof row?.record_json !== "string")
      throw new NotFoundError(`Post ${key} is not in the local index. No remote lookup was attempted.`)
    const post = JSON.parse(row.record_json) as RedditPost
    if (subreddit && post.subreddit.toLowerCase() !== normalizeSubreddit(subreddit).toLowerCase())
      throw new NotFoundError("Post is not in the requested community.")
    return post
  }

  syncState(subreddit: string): { readonly nextBefore?: string; readonly exhausted: boolean } {
    const row = this.db.prepare("SELECT next_before, exhausted FROM sync_state WHERE subreddit=?").get(subreddit)
    return {
      nextBefore: typeof row?.next_before === "string" ? row.next_before : undefined,
      exhausted: row?.exhausted === 1,
    }
  }

  saveSyncState(subreddit: string, nextBefore?: string): void {
    if (this.readOnly) throw new ApiError("Local archive is open read-only.")
    this.db
      .prepare(
        `INSERT INTO sync_state VALUES(?,?,?) ON CONFLICT(subreddit) DO UPDATE
      SET next_before=excluded.next_before, exhausted=excluded.exhausted`,
      )
      .run(subreddit, nextBefore ?? null, nextBefore === undefined ? 1 : 0)
  }

  search(query: string, options: LocalSearchOptions = {}): Page<RedditPost> {
    const issue = queryIssue(query).orUndefined()
    if (issue) throw new ValidationError(issue)
    const limit = options.limit ?? 10
    const window = options.timeFilter ?? "all"
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Object.hasOwn(WINDOWS, window))
      throw new ValidationError("Invalid local search limit or time filter.")
    const subreddit = options.subreddit ? normalizeSubreddit(options.subreddit).toLowerCase() : ""
    if (subreddit && !/^[a-z0-9_]{2,24}$/u.test(subreddit)) throw new ValidationError("Use one subreddit name.")
    const info = this.stats(subreddit || undefined)
    if (info.scopePosts === 0)
      throw new NotFoundError(
        `No local posts indexed${subreddit ? ` for r/${subreddit}` : ""}. Import or sync data first; no remote keyword lookup was attempted.`,
      )
    const groups = queryGroups(query)
    const fingerprint = createHash("sha256").update(JSON.stringify({ groups, subreddit, window })).digest("hex")
    const cursor = options.after ? Option(decodeCursor(options.after, fingerprint)) : Option.none<Cursor>()
    const second = Math.floor(this.now() / 1000)
    const since = cursor
      .map((value) => value.since)
      .getOrElse(() => (WINDOWS[window] === 0 ? 0 : second - WINDOWS[window]!))
    const until = cursor
      .map((value) => value.until)
      .getOrElse(() => Math.max(second, Date.parse(info.newestPostAt!) / 1000) + 1)
    const fts = groups
      .map((group) => `(${group.terms.map((term) => `"${canonicalText(term).replace(/"/gu, '""')}"`).join(" OR ")})`)
      .join(" AND ")
    const hits: RedditPost[] = []
    let position = cursor.map((value) => ({ id: value.id, created_utc: value.time }))
    let checked = 0
    let exhausted = false
    let more = false
    while (checked < MAX_CANDIDATES && hits.length <= limit) {
      const where = [
        "posts_fts MATCH ?",
        "p.created_utc > ?",
        "p.created_utc < ?",
        ...(subreddit ? ["p.subreddit=?"] : []),
        ...(!position.isEmpty ? ["(p.created_utc < ? OR (p.created_utc = ? AND p.id < ?))"] : []),
      ]
      const values: Sqlite.SQLInputValue[] = [
        fts,
        since,
        until,
        ...(subreddit ? [subreddit] : []),
        ...position.fold<Sqlite.SQLInputValue[]>(
          () => [],
          (row) => [row.created_utc, row.created_utc, row.id],
        ),
      ]
      const batchSize = Math.min(250, MAX_CANDIDATES - checked)
      const rows = this.db
        .prepare(
          `SELECT p.id, p.created_utc, p.record_json FROM posts p JOIN posts_fts ON posts_fts.rowid=p.rowid
        WHERE ${where.join(" AND ")} ORDER BY p.created_utc DESC, p.id DESC LIMIT ?`,
        )
        .all(...values, batchSize) as unknown as readonly Candidate[]
      if (!rows.length) {
        exhausted = true
        break
      }
      for (const row of rows) {
        checked++
        position = Option(row)
        const post = JSON.parse(row.record_json) as RedditPost
        if (matchQuery(query, `${post.title}\n${post.selftext ?? ""}`).exact) hits.push(post)
        if (hits.length > limit) {
          more = true
          break
        }
      }
      if (more) break
      if (rows.length < batchSize) {
        exhausted = true
        break
      }
    }
    const items = hits.slice(0, limit)
    const boundary = more
      ? Option(items.at(-1)).map((post) => ({ id: post.id, created_utc: post.createdUtc }))
      : position
    const hasNext = more || !exhausted
    const next = hasNext
      ? boundary
          .map(
            (row) =>
              `la1.${Buffer.from(JSON.stringify({ v: 1, fingerprint, time: row.created_utc, id: row.id, since, until })).toString("base64url")}`,
          )
          .orUndefined()
      : undefined
    return {
      items,
      source: "local_archive",
      ...(next ? { after: next } : {}),
      notice:
        "Queried the persistent local SQLite index without network access. Coverage is limited to imported records; no whole-Reddit absence claim is possible.",
      searchCoverage: {
        method: "local_fulltext",
        order: "desc",
        status: !exhausted && !more ? "sampled" : "ok",
        localIndex: { ...info, inspectedCandidates: checked },
        returnedPosts: items.length,
        matchedPosts: hits.length,
        pages: 1,
        complete: false,
        exhausted: !hasNext,
        requestedMode: options.archiveMode ?? "auto",
        observedAt: new Date(this.now()).toISOString(),
        pageBudget: 1,
        timeBudgetMs: 0,
        stopReason: more ? "result_limit" : exhausted ? "source_exhausted" : "candidate_limit",
        ...(next ? { nextCursor: next } : {}),
      },
    }
  }
}
