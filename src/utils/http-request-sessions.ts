/* eslint-disable functype/no-let, functype/no-imperative-loops, functype/no-array-mutation, functype/prefer-option, functype/prefer-try, functype/prefer-functype-map, functype/prefer-list, functype/prefer-either --
 * Standard MCP session handles scope cancellation to one client and own conditional cleanup.
 * Native mutable Maps/chunks keep bounded protocol state and stream assembly linear.
 */
import { createHash, randomUUID } from "node:crypto"

import type { createRequestContext } from "./request-context"

type ActiveRequest = ReturnType<typeof createRequestContext>
type Session = {
  readonly credential: string
  readonly requests: Map<string, ActiveRequest>
  expiresAt: number
}

export function protocolResponse(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

const keyFor = (id: string | number) => `${typeof id}:${id}`
const credentialFor = (request: Request) =>
  createHash("sha256")
    .update(request.headers.get("authorization") ?? "")
    .digest("hex")

/** A bounded, idle-expiring registry, never a global request-ID namespace. */
export class HttpRequestSessions {
  private readonly sessions = new Map<string, Session>()

  constructor(
    private readonly policy: {
      readonly maxSessions?: number
      readonly maxPending?: number
      readonly maxPerSession?: number
      readonly idleMs?: number
    } = {},
  ) {}

  private prune() {
    for (const [id, session] of this.sessions) {
      if (session.expiresAt <= Date.now()) this.close(id)
    }
  }

  open(request: Request): string | undefined {
    this.prune()
    if (this.sessions.size >= (this.policy.maxSessions ?? 128)) return undefined
    const id = randomUUID()
    this.sessions.set(id, {
      credential: credentialFor(request),
      requests: new Map(),
      expiresAt: Date.now() + (this.policy.idleMs ?? 900_000),
    })
    return id
  }

  get(id: string, request: Request): Session | undefined {
    this.prune()
    const session = this.sessions.get(id)
    if (session?.credential !== credentialFor(request)) return undefined
    session.expiresAt = Date.now() + (this.policy.idleMs ?? 900_000)
    return session
  }

  bind(session: Session, id: string | number, request: ActiveRequest): Response | undefined {
    const pending = [...this.sessions.values()].reduce((sum, item) => sum + item.requests.size, 0)
    if (pending >= (this.policy.maxPending ?? 128) || session.requests.size >= (this.policy.maxPerSession ?? 32))
      return protocolResponse(503, "CLIENT_BUSY", "HTTP MCP pending request limit reached.")
    if (session.requests.has(keyFor(id)))
      return protocolResponse(409, "DUPLICATE_REQUEST_ID", "Request ID is already active in this MCP session.")
    session.requests.set(keyFor(id), request)
    return undefined
  }

  cancel(session: Session, id: string | number) {
    session.requests.get(keyFor(id))?.abort()
  }

  finish(session: Session, id: string | number, owner: ActiveRequest) {
    if (session.requests.get(keyFor(id)) === owner) session.requests.delete(keyFor(id))
  }

  close(id: string) {
    const session = this.sessions.get(id)
    this.sessions.delete(id)
    for (const request of session?.requests.values() ?? []) request.abort()
    session?.requests.clear()
  }

  closeAll() {
    for (const id of this.sessions.keys()) this.close(id)
  }
}

/** Inspect only the bounded JSON protocol envelope, retaining the original body for the SDK. */
export async function readHttpMessage(
  request: Request,
  signal: AbortSignal,
): Promise<Record<string, unknown> | undefined> {
  if (request.method !== "POST" || !request.headers.get("content-type")?.includes("application/json")) return undefined
  const cap = 4_194_304
  const declared = Number(request.headers.get("content-length"))
  if (Number.isFinite(declared) && declared > cap) throw new Error("HTTP_MESSAGE_TOO_LARGE")
  const reader = request.clone().body?.getReader()
  if (!reader) return undefined
  const chunks: Uint8Array[] = []
  let bytes = 0
  const cancel = () => {
    void reader.cancel(signal.reason).catch(() => undefined)
  }
  signal.addEventListener("abort", cancel, { once: true })
  try {
    signal.throwIfAborted()
    for (;;) {
      const chunk = await reader.read()
      signal.throwIfAborted()
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > cap) {
        void reader.cancel().catch(() => undefined)
        throw new Error("HTTP_MESSAGE_TOO_LARGE")
      }
      chunks.push(chunk.value)
    }
    try {
      const value: unknown = JSON.parse(Buffer.concat(chunks, bytes).toString("utf8"))
      return typeof value === "object" && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : undefined
    } catch {
      return undefined
    }
  } finally {
    signal.removeEventListener("abort", cancel)
    reader.releaseLock()
  }
}
