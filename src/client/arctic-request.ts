/* eslint-disable functype/prefer-either, functype/no-let, functype/no-imperative-loops, functype/no-array-mutation --
 * Bounded I/O boundary: admission counters, abort listeners and streamed byte accounting.
 * All failures are captured by the archive client's public Try/Either boundary.
 */
import { ApiError } from "./errors"

export type ArcticRequestPolicy = {
  readonly maxPending?: number
  readonly timeoutMs?: number
  readonly maxBodyBytes?: number
}

/** A request and all its retries share an admission-time absolute deadline. */
export class ArcticRequestBudget {
  private pending = 0
  readonly maxPending: number
  readonly timeoutMs: number
  readonly maxBodyBytes: number

  constructor(policy: ArcticRequestPolicy = {}) {
    this.maxPending = policy.maxPending ?? 32
    this.timeoutMs = policy.timeoutMs ?? 30_000
    this.maxBodyBytes = policy.maxBodyBytes ?? 4_000_000
    for (const [name, value] of Object.entries({
      maxPending: this.maxPending,
      timeoutMs: this.timeoutMs,
      maxBodyBytes: this.maxBodyBytes,
    })) {
      if (!Number.isSafeInteger(value) || value < 1) throw new ApiError(`Invalid Arctic ${name} budget.`)
    }
  }

  async run<T>(
    operation: (signal: AbortSignal, deadline: number) => Promise<T>,
    externalSignal?: AbortSignal,
    externalDeadline?: number,
  ): Promise<T> {
    externalSignal?.throwIfAborted()
    const deadline = Math.min(Date.now() + this.timeoutMs, externalDeadline ?? Infinity)
    if (Date.now() >= deadline) throw new ApiError("REQUEST_TIMEOUT: Arctic request time budget exhausted.")
    if (this.pending >= this.maxPending)
      throw new ApiError("CLIENT_BUSY: Arctic pending request limit reached; retry after existing requests finish.")
    this.pending++
    const controller = new AbortController()
    const cancel = () =>
      controller.abort(externalSignal?.reason ?? new ApiError("REQUEST_CANCELLED: Arctic request cancelled."))
    externalSignal?.addEventListener("abort", cancel, { once: true })
    if (externalSignal?.aborted) cancel()
    const timeout = setTimeout(
      () => controller.abort(new ApiError("REQUEST_TIMEOUT: Arctic request time budget exhausted.")),
      Math.max(1, deadline - Date.now()),
    )
    try {
      controller.signal.throwIfAborted()
      return await abortable(operation(controller.signal, deadline), controller.signal)
    } finally {
      clearTimeout(timeout)
      externalSignal?.removeEventListener("abort", cancel)
      this.pending--
    }
  }

  async body(url: string, options: RequestInit, signal: AbortSignal): Promise<{ response: Response; body: string }> {
    signal.throwIfAborted()
    // A fetch implementation may ignore abort. Release this caller immediately, and
    // dispose of a late response instead of allowing its body to stay open.
    const pendingResponse = fetch(url, { ...options, signal, redirect: "error" })
    void pendingResponse.then(
      (response) => {
        if (signal.aborted) void response.body?.cancel(signal.reason).catch(() => undefined)
      },
      () => undefined,
    )
    const response = await abortable(pendingResponse, signal)
    signal.throwIfAborted()
    const declared = Number(response.headers.get("content-length"))
    if (Number.isFinite(declared) && declared > this.maxBodyBytes) {
      void response.body?.cancel().catch(() => undefined)
      throw new ApiError("RESPONSE_TOO_LARGE: Arctic response exceeds its byte budget.")
    }
    // Older injected readers expose text() only. Production Response always streams.
    if (!response.body) {
      const body = await abortable(response.text(), signal)
      signal.throwIfAborted()
      if (Buffer.byteLength(body, "utf8") > this.maxBodyBytes)
        throw new ApiError("RESPONSE_TOO_LARGE: Arctic response exceeds its byte budget.")
      return { response, body }
    }
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    const cancel = () => {
      void reader.cancel(signal.reason).catch(() => undefined)
    }
    signal.addEventListener("abort", cancel, { once: true })
    try {
      for (;;) {
        signal.throwIfAborted()
        const chunk = await abortable(reader.read(), signal)
        signal.throwIfAborted()
        if (chunk.done) break
        size += chunk.value.byteLength
        if (size > this.maxBodyBytes) {
          void reader.cancel().catch(() => undefined)
          throw new ApiError("RESPONSE_TOO_LARGE: Arctic response exceeds its byte budget.")
        }
        chunks.push(chunk.value)
      }
      return { response, body: Buffer.concat(chunks, size).toString("utf8") }
    } finally {
      signal.removeEventListener("abort", cancel)
      reader.releaseLock()
    }
  }
}

function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()
  return new Promise<T>((resolve, reject) => {
    const cancel = () => {
      signal.removeEventListener("abort", cancel)
      reject(signal.reason)
    }
    signal.addEventListener("abort", cancel, { once: true })
    work.then(
      (result) => {
        signal.removeEventListener("abort", cancel)
        if (signal.aborted) reject(signal.reason)
        else resolve(result)
      },
      (error: unknown) => {
        signal.removeEventListener("abort", cancel)
        reject(error)
      },
    )
    if (signal.aborted) cancel()
  })
}
