/* eslint-disable functype/prefer-either, functype/prefer-option, functype/no-let, functype/no-imperative-loops, functype/no-array-mutation --
 * Imperative fetch/stream boundary: pending counters, cancellation listeners and bounded chunks
 * retain constant admission state and avoid repeated copying. Callers capture failures in Try.
 */
import { ApiError } from "./errors"

export type OAuthRequestPolicy = {
  readonly maxPending?: number
  readonly timeoutMs?: number
  readonly maxBodyBytes?: number
}

/** One absolute budget covers authentication, retry waits, fetch and streamed bodies. */
export class OAuthRequestBudget {
  private pending = 0
  readonly maxPending: number
  readonly timeoutMs: number
  readonly maxBodyBytes: number

  constructor(policy: OAuthRequestPolicy = {}) {
    this.maxPending = policy.maxPending ?? 32
    this.timeoutMs = policy.timeoutMs ?? 30_000
    this.maxBodyBytes = policy.maxBodyBytes ?? 4_000_000
    for (const [name, value] of Object.entries({
      maxPending: this.maxPending,
      timeoutMs: this.timeoutMs,
      maxBodyBytes: this.maxBodyBytes,
    })) {
      if (!Number.isSafeInteger(value) || value < 1) throw new ApiError(`Invalid OAuth ${name} budget.`)
    }
  }

  async run<T>(
    operation: (signal: AbortSignal, deadline: number) => Promise<T>,
    externalSignal?: AbortSignal,
  ): Promise<T> {
    if (this.pending >= this.maxPending)
      throw new ApiError("CLIENT_BUSY: OAuth pending request limit reached; retry after existing requests finish.")
    this.pending++
    const controller = new AbortController()
    const timeout = setTimeout(
      () => controller.abort(new ApiError("REQUEST_TIMEOUT: OAuth request deadline exceeded.")),
      this.timeoutMs,
    )
    const cancel = () =>
      controller.abort(externalSignal?.reason ?? new ApiError("REQUEST_CANCELLED: OAuth request cancelled."))
    externalSignal?.addEventListener("abort", cancel, { once: true })
    if (externalSignal?.aborted) cancel()
    let rejectAbort: (() => void) | undefined
    const aborted = new Promise<never>((_resolve, reject) => {
      rejectAbort = () => reject(controller.signal.reason)
      controller.signal.addEventListener("abort", rejectAbort, { once: true })
      if (controller.signal.aborted) rejectAbort()
    })
    try {
      return await Promise.race([operation(controller.signal, Date.now() + this.timeoutMs), aborted])
    } finally {
      clearTimeout(timeout)
      externalSignal?.removeEventListener("abort", cancel)
      if (rejectAbort) controller.signal.removeEventListener("abort", rejectAbort)
      this.pending--
    }
  }

  async fetch(url: string, options: RequestInit, signal: AbortSignal): Promise<Response> {
    signal.throwIfAborted()
    const response = await fetch(url, { ...options, signal, redirect: "error" })
    signal.throwIfAborted()
    // Production fetch returns a Response. Lightweight legacy test doubles are left readable.
    if (!(response instanceof Response)) return response
    const declared = Number(response.headers.get("content-length"))
    if (Number.isFinite(declared) && declared > this.maxBodyBytes) {
      await response.body?.cancel().catch(() => undefined)
      throw new ApiError("RESPONSE_TOO_LARGE: OAuth response exceeds its byte budget.")
    }
    if (!response.body) return response
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    const onAbort = () => {
      void reader.cancel(signal.reason).catch(() => undefined)
    }
    signal.addEventListener("abort", onAbort, { once: true })
    try {
      while (!signal.aborted) {
        const chunk = await reader.read()
        signal.throwIfAborted()
        if (chunk.done) break
        size += chunk.value.byteLength
        if (size > this.maxBodyBytes) {
          await reader.cancel()
          throw new ApiError("RESPONSE_TOO_LARGE: OAuth response exceeds its byte budget.")
        }
        chunks.push(chunk.value)
      }
      signal.throwIfAborted()
    } finally {
      signal.removeEventListener("abort", onAbort)
      reader.releaseLock()
    }
    return new Response(Buffer.concat(chunks), {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    })
  }
}

export async function abortableWait(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    signal.addEventListener("abort", onAbort, { once: true })
  })
}
