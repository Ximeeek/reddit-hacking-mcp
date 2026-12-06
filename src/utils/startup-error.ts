/** Fatal startup failures must be visible to MCP process supervisors. */
export function reportStartupFailure(error: unknown): void {
  const message = error instanceof Error ? error.message : "Unexpected startup failure"
  const storage = /(?:not a database|database disk image|SQLITE_(?:CORRUPT|NOTADB)|malformed database)/iu.test(message)
  console.error(`[${storage ? "LOCAL_STORAGE_INVALID" : "STARTUP_FAILED"}] ${message}`)
  process.exitCode = 1
}
