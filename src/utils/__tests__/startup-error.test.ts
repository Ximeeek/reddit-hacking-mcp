import { afterEach, describe, expect, it, vi } from "vitest"

import { reportStartupFailure } from "../startup-error"

const previousExitCode = process.exitCode
afterEach(() => {
  process.exitCode = previousExitCode
  vi.restoreAllMocks()
})

describe("fatal startup diagnostics (F13)", () => {
  it("marks corrupt SQLite as a failed process with a stable category", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined)
    reportStartupFailure(new Error("file is not a database"))
    expect(process.exitCode).toBe(1)
    expect(log).toHaveBeenCalledWith("[LOCAL_STORAGE_INVALID] file is not a database")
  })
  it("keeps unexpected startup failures fatal", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined)
    reportStartupFailure(new Error("Fixture initialization failed"))
    expect(process.exitCode).toBe(1)
    expect(log).toHaveBeenCalledWith("[STARTUP_FAILED] Fixture initialization failed")
  })
})
