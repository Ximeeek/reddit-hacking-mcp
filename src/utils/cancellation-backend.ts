/* eslint-disable functype/no-let, functype/no-imperative-loops, functype/prefer-option, functype/prefer-try --
 * Protocol adapter: each transport owns its request IDs, controllers and lifecycle;
 * try/finally cleanup spans the HTTP stream and cannot be captured as a synchronous Try.
 */
import { randomUUID } from "node:crypto"

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js"
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js"
import { type BackendFactory, createNodeBackend } from "somamcp/node"

import { HttpRequestSessions, protocolResponse, readHttpMessage } from "./http-request-sessions"
import {
  createRequestContext,
  currentRequestContext,
  requestAbortError,
  runWithRequestContext,
} from "./request-context"

/** Somamcp's public Context omits the SDK signal. Bridge it at the transport boundary. */
export class CancellationTransport implements Transport {
  onclose?: Transport["onclose"]
  onerror?: Transport["onerror"]
  onmessage?: Transport["onmessage"]
  private readonly idPrefix = `mcp-execution:${randomUUID()}:`
  private readonly pending = new Map<
    string,
    { id: string | number; request: ReturnType<typeof createRequestContext> }
  >()
  private readonly incomingIds = new Map<string | number, string>()

  contextFor(id?: string) {
    return id === undefined ? undefined : this.pending.get(id)?.request.context
  }

  constructor(
    private readonly inner: Transport,
    private readonly timeoutMs = 60_000,
    private readonly maxPending = 128,
  ) {
    inner.onclose = () => {
      this.abortAll()
      this.onclose?.()
    }
    inner.onerror = (error) => this.onerror?.(error)
    inner.onmessage = (message, extra) => {
      if ("method" in message && message.method === "notifications/cancelled") {
        const params = message.params as { requestId?: unknown } | undefined
        if (typeof params?.requestId === "string" || typeof params?.requestId === "number") {
          const internalId = this.incomingIds.get(params.requestId)
          if (internalId !== undefined) {
            this.pending.get(internalId)?.request.abort(requestAbortError())
            this.onmessage?.({ ...message, params: { ...message.params, requestId: internalId } }, extra)
            return
          }
        }
      }
      if ("method" in message && message.method === "tools/call" && "id" in message) {
        if (this.pending.size >= this.maxPending || this.incomingIds.has(message.id)) {
          void inner
            .send({
              jsonrpc: "2.0",
              id: message.id,
              result: {
                isError: true,
                content: [{ type: "text", text: "CLIENT_BUSY: MCP pending request limit reached or duplicate ID." }],
              },
            })
            .catch((error: unknown) => this.onerror?.(error instanceof Error ? error : new Error(String(error))))
          return
        }
        const request = createRequestContext(this.timeoutMs)
        // Somamcp stringifies context.requestId. A unique internal identity keeps
        // typed wire IDs and later executions of the same ID independent there too.
        const internalId = `${this.idPrefix}${randomUUID()}`
        this.pending.set(internalId, { id: message.id, request })
        this.incomingIds.set(message.id, internalId)
        // An abandoned/ignored-abort backend cannot retain the admission slot indefinitely.
        request.context.signal.addEventListener("abort", () => this.finish(internalId), { once: true })
        runWithRequestContext({ ...request.context, transport: "stdio" }, () =>
          this.onmessage?.({ ...message, id: internalId }, extra),
        )
        return
      }
      this.onmessage?.(message, extra)
    }
  }

  private finish(internalId: string) {
    const entry = this.pending.get(internalId)
    if (!entry) return
    this.pending.delete(internalId)
    if (this.incomingIds.get(entry.id) === internalId) this.incomingIds.delete(entry.id)
    entry.request.dispose()
  }

  private abortAll() {
    for (const { request } of this.pending.values()) request.abort()
    this.pending.clear()
    this.incomingIds.clear()
  }

  start() {
    return this.inner.start()
  }

  async send(message: JSONRPCMessage) {
    if (!("method" in message) && typeof message.id === "string" && message.id.startsWith(this.idPrefix)) {
      const entry = this.pending.get(message.id)
      // Late replies from expired/cancelled executions cannot answer or retire
      // a newer request, even when the caller has reused the original wire ID.
      if (!entry) return
      this.finish(message.id)
      await this.inner.send({ ...message, id: entry.id })
      return
    }
    await this.inner.send(message)
  }

  async close() {
    this.abortAll()
    await this.inner.close()
  }
}

export const createCancellationBackend: BackendFactory = (config, options) => {
  const transport = new CancellationTransport(
    (options?.stdioTransport as Transport | undefined) ?? new StdioServerTransport(),
  )
  const backend = createNodeBackend(config, {
    ...options,
    stdioTransport: transport,
  })
  const addTool = backend.addTool.bind(backend)
  backend.addTool = (tool) =>
    addTool({
      ...tool,
      execute: (args, context) => {
        // SDK dispatch may serialize callbacks on an earlier promise chain. Bind again
        // at execution using the exact protocol request ID rather than inherited state.
        const inherited = currentRequestContext()
        const request = inherited?.transport === "http" ? inherited : transport.contextFor(context.requestId)
        if (!request)
          return Promise.reject(requestAbortError("REQUEST_CANCELLED: MCP request context is no longer active."))
        request.signal.throwIfAborted()
        return runWithRequestContext(request, () => tool.execute(args, context))
      },
    })
  const app = backend.getApp()
  const dispatch = app.fetch.bind(app)
  const sessions = new HttpRequestSessions()
  const stop = backend.stop.bind(backend)
  backend.stop = async () => {
    sessions.closeAll()
    await stop()
  }
  // The Node listener and public fetch both use this same Hono entry point.
  app.fetch = async (...args): Promise<Response> => {
    const input = args[0]
    const request = createRequestContext(60_000, { signal: input.signal, deadline: Infinity })
    let session: ReturnType<typeof sessions.get>
    let requestId: string | number | undefined
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      if (session && requestId !== undefined) sessions.finish(session, requestId, request)
      request.dispose()
    }
    const discard = () => {
      // Bounded inspection uses a clone/tee; abandoning only that branch leaves
      // the original request owning the inbound source and its buffered chunks.
      void input.body?.cancel().catch(() => undefined)
      finish()
    }
    try {
      const message = await readHttpMessage(input, request.context.signal)
      const sessionId = input.headers.get("mcp-session-id")
      if (sessionId) {
        session = sessions.get(sessionId, input)
        if (!session) {
          discard()
          return protocolResponse(
            404,
            "SESSION_NOT_FOUND",
            "MCP session is unknown, expired or belongs to different credentials; initialize a new session.",
          )
        }
      }
      if (input.method === "DELETE" && sessionId) {
        sessions.close(sessionId)
        discard()
        return new Response(null, { status: 204 })
      }
      if (message?.method === "notifications/cancelled") {
        const params = message.params as { requestId?: unknown } | undefined
        if (!session) {
          discard()
          return protocolResponse(
            400,
            "CANCELLATION_SESSION_REQUIRED",
            "HTTP protocol cancellation requires the Mcp-Session-Id returned by initialize. Stateless requests support request/stream abort.",
          )
        }
        if (typeof params?.requestId !== "string" && typeof params?.requestId !== "number") {
          discard()
          return protocolResponse(400, "INVALID_CANCEL_REQUEST", "Cancellation requires an exact requestId.")
        }
        sessions.cancel(session, params.requestId)
        discard()
        return new Response(null, { status: 202 })
      }
      if (
        session &&
        message?.method === "tools/call" &&
        (typeof message.id === "string" || typeof message.id === "number")
      ) {
        requestId = message.id
        const rejected = sessions.bind(session, requestId, request)
        if (rejected) {
          // This request never acquired the duplicate slot; do not retire its owner.
          requestId = undefined
          discard()
          return rejected
        }
        request.context.signal.addEventListener("abort", finish, { once: true })
      }
      const response = await runWithRequestContext({ ...request.context, transport: "http" }, () => dispatch(...args))
      const headers = new Headers(response.headers)
      if (message?.method === "initialize" && response.ok) {
        const opened = sessions.open(input)
        if (!opened) {
          void response.body?.cancel().catch(() => undefined)
          discard()
          return protocolResponse(
            503,
            "CLIENT_BUSY",
            "HTTP MCP session limit reached; close an existing session or retry after expiry.",
          )
        }
        headers.set("Mcp-Session-Id", opened)
        const exposed = headers.get("Access-Control-Expose-Headers")
        headers.set("Access-Control-Expose-Headers", [exposed, "Mcp-Session-Id"].filter(Boolean).join(", "))
      }
      if (!response.body) {
        finish()
        return new Response(null, { headers, status: response.status, statusText: response.statusText })
      }
      const reader = response.body.getReader()
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const chunk = await reader.read()
            if (chunk.done) {
              finish()
              controller.close()
            } else controller.enqueue(chunk.value)
          } catch (error) {
            request.abort(error)
            finish()
            controller.error(error)
          }
        },
        async cancel(reason) {
          request.abort(reason)
          finish()
          await reader.cancel(reason)
        },
      })
      return new Response(body, { headers, status: response.status, statusText: response.statusText })
    } catch (error) {
      request.abort(error)
      discard()
      if (error instanceof Error && error.message === "HTTP_MESSAGE_TOO_LARGE")
        return protocolResponse(
          413,
          "HTTP_MESSAGE_TOO_LARGE",
          "MCP HTTP protocol envelope exceeds the 4 MiB byte limit.",
        )
      throw error
    }
  }
  return backend
}
