/* eslint-disable functype/prefer-either, functype/no-array-mutation -- Validators collect bounded mismatch diagnostics inside the clients' Try boundary. */
import { normalizeSubreddit, normalizeUsername } from "../utils/reddit-identifiers"
import { ApiError } from "./errors"

type ScopedRow = { readonly id: string; readonly subreddit: string; readonly author: string }

export const unavailableAuthor = (author: string): boolean =>
  author === "" || /^\[(?:deleted|removed|unknown)\]$/i.test(author)

/** Reject the entire contradictory sample, including mixed correct/wrong rows. */
export function assertRequestedScope(
  rows: readonly ScopedRow[],
  scope: { readonly subreddit?: string; readonly username?: string },
): void {
  const requested = scope.subreddit === undefined ? "" : normalizeSubreddit(scope.subreddit).toLowerCase()
  // Reddit's global aggregate feeds deliberately include arbitrary communities.
  const communities = requested === "" || requested === "all" || requested === "popular" ? [] : requested.split("+")
  const author = scope.username === undefined ? undefined : normalizeUsername(scope.username).toLowerCase()
  const mismatches = rows.flatMap((row) => {
    const mismatch: string[] = []
    if (communities.length && !communities.includes(row.subreddit.toLowerCase()))
      mismatch.push(`${row.id}:r/${row.subreddit}`)
    if (author !== undefined && !unavailableAuthor(row.author) && row.author.toLowerCase() !== author)
      mismatch.push(`${row.id}:u/${row.author}`)
    return mismatch
  })
  if (mismatches.length)
    throw new ApiError(
      `SOURCE_IDENTITY_MISMATCH: requested ${[requested && `r/${requested}`, author && `u/${author}`].filter(Boolean).join(" ")}; ` +
        `contradictory rows (${mismatches.length}) [${mismatches.slice(0, 20).join(", ")}].`,
    )
}

export function assertSubredditScope(actual: unknown, requested: string): void {
  if (typeof actual !== "string" || actual.toLowerCase() !== normalizeSubreddit(requested).toLowerCase())
    throw new ApiError(
      `SOURCE_IDENTITY_MISMATCH: requested community ${normalizeSubreddit(requested)}; resolved community ${String(actual)}.`,
    )
}

export function attributionNotice(rows: readonly { readonly author: string }[]): { readonly notice?: string } {
  const count = rows.filter((row) => unavailableAuthor(row.author)).length
  return count
    ? {
        notice: `${count} returned row(s) have unavailable author attribution; requested authorship is unverified for those rows.`,
      }
    : {}
}
