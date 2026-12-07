/* eslint-disable functype/prefer-either -- Window validation runs inside the clients' Try boundary. */
import type { Page } from "../types"
import { ValidationError } from "./errors"

const WINDOWS: Readonly<Partial<Record<string, number>>> = {
  hour: 3600,
  day: 86400,
  week: 604800,
  month: 2592000,
  year: 31536000,
}
export type ArchiveWindow = {
  readonly since: number
  readonly until: number
  readonly timeFilter: string
  readonly before?: string
}

/** Freeze the original UTC window in continuations, rather than sliding it between pages. */
export function archiveWindow(timeFilter: string = "all", after?: string): ArchiveWindow {
  if (timeFilter !== "all" && WINDOWS[timeFilter] === undefined)
    throw new ValidationError(`Invalid time filter "${timeFilter}".`)
  if (after?.startsWith("aw1:")) {
    const match = /^aw1:([a-z]+):(\d{1,11}):(\d{1,11}):(\d{1,11})$/.exec(after)
    if (match?.[1] !== timeFilter) throw new ValidationError("Invalid archive window cursor or changed time_filter.")
    const since = Number(match[2]),
      until = Number(match[3]),
      before = Number(match[4])
    if (
      since > before ||
      before > until ||
      until > Math.floor(Date.now() / 1000) + 60 ||
      (timeFilter !== "all" && until - since !== WINDOWS[timeFilter])
    )
      throw new ValidationError("Invalid archive window cursor bounds.")
    return { since, until, timeFilter, before: String(before) }
  }
  const until = Math.floor(Date.now() / 1000)
  if (after !== undefined && !/^\d{9,10}$/.test(after)) throw new ValidationError("Invalid archive pagination cursor.")
  return {
    since: timeFilter === "all" ? 0 : until - WINDOWS[timeFilter]!,
    until,
    timeFilter,
    ...(after !== undefined ? { before: after } : {}),
  }
}

export function archiveWindowParams(window: ArchiveWindow): Record<string, string> {
  return {
    after: archiveTimestampParam(window.since),
    before: archiveTimestampParam(Math.min(Number(window.before ?? window.until), window.until)),
  }
}

/** Arctic rejects tiny numeric epochs, including zero; ISO retains the actual bound. */
export function archiveTimestampParam(seconds: number): string {
  return seconds < 100_000_000 ? new Date(seconds * 1000).toISOString() : String(seconds)
}

export function windowedArchivePage<T extends { readonly createdUtc: number }>(
  items: readonly T[],
  size: number,
  window: ArchiveWindow,
  requestedSort: string,
  requestedTimeFilter: string = window.timeFilter,
): Page<T> {
  const within = items.filter(
    (item) => Number.isFinite(item.createdUtc) && item.createdUtc >= window.since && item.createdUtc <= window.until,
  )
  const oldest = items.at(-1)?.createdUtc
  const more =
    items.length >= size &&
    oldest !== undefined &&
    oldest > window.since &&
    oldest < Number(window.before ?? window.until)
  return {
    items: within,
    source: "arctic",
    ...(more ? { after: `aw1:${window.timeFilter}:${window.since}:${window.until}:${oldest}` } : {}),
    notice: `Archive results use newest-first creation order; requested sort="${requestedSort}"${requestedSort === "new" ? " is retained" : " is unavailable"}. The requested time_filter="${requestedTimeFilter}" ${requestedTimeFilter !== window.timeFilter ? `does not apply to sort="${requestedSort}"; effective time_filter="${window.timeFilter}"` : "is enforced in UTC"}${window.timeFilter === "all" ? "." : ` from ${new Date(window.since * 1000).toISOString()} through ${new Date(window.until * 1000).toISOString()}.`} Timestamp pagination can omit siblings at an identical boundary second.`,
    filterCoverage: {
      requestedSort,
      effectiveSort: "new",
      requestedTimeFilter,
      effectiveTimeFilter: window.timeFilter,
      sinceUtc: new Date(window.since * 1000).toISOString(),
      untilUtc: new Date(window.until * 1000).toISOString(),
    },
  }
}
