import { AsyncLocalStorage } from "node:async_hooks"

export type RequestContext = {
  readonly signal: AbortSignal
  readonly deadline: number
  readonly transport?: "stdio" | "http"
}

const requests = new AsyncLocalStorage<RequestContext>()

/** @interop AsyncLocalStorage returns undefined outside a request; context follows each individual async call. */
export function currentRequestContext(): RequestContext | undefined {
  return requests.getStore()
}

/** @interop Fetch/AbortSignal consumers accept undefined when there is no enclosing request. */
export function currentRequestSignal(): AbortSignal | undefined {
  return currentRequestContext()?.signal
}

export function runWithRequestContext<T>(context: RequestContext, operation: () => T): T {
  return requests.run(context, operation)
}

export function requestAbortError(message = "REQUEST_CANCELLED: MCP request cancelled."): Error {
  return Object.assign(new Error(message), { name: "AbortError" })
}

/** Includes dispatch/admission time rather than starting when a backend eventually runs. */
export function createRequestContext(timeoutMs = 60_000, parent?: RequestContext) {
  const controller = new AbortController()
  const deadline = Math.min(Date.now() + timeoutMs, parent?.deadline ?? Infinity)
  const cancel = () => controller.abort(parent?.signal.reason ?? requestAbortError())
  parent?.signal.addEventListener("abort", cancel, { once: true })
  if (parent?.signal.aborted) cancel()
  const timer = setTimeout(
    () => controller.abort(requestAbortError("REQUEST_TIMEOUT: MCP request deadline exceeded.")),
    Math.max(0, deadline - Date.now()),
  )
  timer.unref()
  return {
    context: { signal: controller.signal, deadline } satisfies RequestContext,
    abort: (reason?: unknown) => controller.abort(reason ?? requestAbortError()),
    dispose: () => {
      clearTimeout(timer)
      parent?.signal.removeEventListener("abort", cancel)
    },
  }
}
