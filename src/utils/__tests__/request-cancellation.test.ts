import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { createServer } from "somamcp/node"
import { describe, expect, it, vi } from "vitest"
import { z } from "zod"

import { OAuthRequestBudget } from "../../client/oauth-request"
import { CancellationTransport, createCancellationBackend } from "../cancellation-backend"
import { HttpRequestSessions } from "../http-request-sessions"
import { createRequestContext, currentRequestContext, runWithRequestContext } from "../request-context"

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe("MCP request cancellation bridge", () => {
  it("executes concurrent numeric and string IDs and preserves both response identities", async () => {
    const [peer, inner] = InMemoryTransport.createLinkedPair()
    const server = createServer({
      name: "typed-id-execution",
      version: "1.0.0",
      enableIntrospection: false,
      backend: createCancellationBackend,
      backendOptions: { stdioTransport: inner },
    })
    const observed = new Map<string, AbortSignal>()
    const responses: Array<{ id: string | number; result?: unknown }> = []
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    server.addTool({
      name: "wait",
      parameters: z.object({ key: z.string() }),
      execute: async ({ key }) => {
        observed.set(key, currentRequestContext()!.signal)
        await gate
        return key
      },
    })
    peer.onmessage = (message) => {
      if (!("method" in message) && "id" in message && message.id !== undefined)
        responses.push({ id: message.id, result: "result" in message ? message.result : undefined })
    }
    await server.start({ transportType: "stdio" })
    await peer.start()
    try {
      await peer.send({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "wait", arguments: { key: "numeric" } },
      })
      await peer.send({
        jsonrpc: "2.0",
        id: "1",
        method: "tools/call",
        params: { name: "wait", arguments: { key: "string" } },
      })
      await vi.waitFor(() => expect(observed.size).toBe(2))
      expect(observed.get("numeric")).not.toBe(observed.get("string"))
      release()
      await vi.waitFor(() => expect(responses).toHaveLength(2))
      expect(responses).toEqual(
        expect.arrayContaining([
          { id: 1, result: { content: [{ type: "text", text: "numeric" }] } },
          { id: "1", result: { content: [{ type: "text", text: "string" }] } },
        ]),
      )
    } finally {
      release()
      await peer.close()
      await server.stop()
    }
  })

  it("does not revive cancelled validation through a newer request using the same wire ID", async () => {
    const [peer, inner] = InMemoryTransport.createLinkedPair()
    const server = createServer({
      name: "cancelled-validation-id-reuse",
      version: "1.0.0",
      enableIntrospection: false,
      backend: createCancellationBackend,
      backendOptions: { stdioTransport: inner },
    })
    let validating = false
    let validationFinished = false
    let releaseValidation = () => {}
    let releaseExecution = () => {}
    const validation = new Promise<void>((resolve) => {
      releaseValidation = resolve
    })
    const execution = new Promise<void>((resolve) => {
      releaseExecution = resolve
    })
    const observed = new Map<string, AbortSignal>()
    server.addTool({
      name: "wait",
      parameters: z.object({ key: z.string() }).superRefine(async ({ key }) => {
        if (key === "cancelled") {
          validating = true
          await validation
          validationFinished = true
        }
      }),
      execute: async ({ key }) => {
        observed.set(key, currentRequestContext()!.signal)
        await execution
        return key
      },
    })
    await server.start({ transportType: "stdio" })
    await peer.start()
    try {
      await peer.send({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "wait", arguments: { key: "cancelled" } },
      })
      await vi.waitFor(() => expect(validating).toBe(true))
      await peer.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 7 } })
      await peer.send({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "wait", arguments: { key: "newer" } },
      })
      await vi.waitFor(() => expect(observed.has("newer")).toBe(true))
      releaseValidation()
      await vi.waitFor(() => expect(validationFinished).toBe(true))
      await pause(25)
      expect([...observed.keys()]).toEqual(["newer"])
      expect(observed.get("newer")?.aborted).toBe(false)
      await peer.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 7 } })
      expect(observed.get("newer")?.aborted).toBe(true)
    } finally {
      releaseValidation()
      releaseExecution()
      await peer.close()
      await server.stop()
    }
  })

  it("discards an expired execution's late response without retiring a reused wire ID", async () => {
    const [peer, inner] = InMemoryTransport.createLinkedPair()
    const bridge = new CancellationTransport(inner, 75)
    const executions: Array<{ id: string | number; signal: AbortSignal }> = []
    const replies: unknown[] = []
    peer.onmessage = (message) => {
      replies.push(message)
    }
    bridge.onmessage = (message) => {
      if ("method" in message && message.method === "tools/call" && "id" in message)
        executions.push({ id: message.id, signal: currentRequestContext()!.signal })
    }
    await bridge.start()
    await peer.start()
    try {
      const call = { jsonrpc: "2.0" as const, id: 9, method: "tools/call", params: { name: "wait", arguments: {} } }
      await peer.send(call)
      await vi.waitFor(() => expect(executions[0]?.signal.aborted).toBe(true))
      await peer.send(call)
      expect(executions).toHaveLength(2)
      await bridge.send({
        jsonrpc: "2.0",
        id: executions[0]!.id,
        result: { content: [{ type: "text", text: "stale" }] },
      })
      expect(replies).toEqual([])
      expect(executions[1]!.signal.aborted).toBe(false)
      await peer.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 9 } })
      expect(executions[1]!.signal.aborted).toBe(true)
    } finally {
      await bridge.close()
      await peer.close()
    }
  })

  it("keeps numeric and string request IDs distinct for cancellation", async () => {
    const [peer, inner] = InMemoryTransport.createLinkedPair()
    const bridge = new CancellationTransport(inner)
    const signals: AbortSignal[] = []
    let executionId: string | undefined
    bridge.onmessage = (message) => {
      if ("method" in message && message.method === "tools/call" && "id" in message) {
        signals.push(currentRequestContext()!.signal)
        executionId = String(message.id)
      }
    }
    await bridge.start()
    await peer.start()
    try {
      await peer.send({ jsonrpc: "2.0", id: "1", method: "tools/call", params: { name: "fixture", arguments: {} } })
      await peer.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } })
      expect(bridge.contextFor(executionId)?.signal.aborted).toBe(false)
      await peer.send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "fixture", arguments: {} } })
      expect(signals).toHaveLength(2)
      await peer.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: "1" } })
      expect(signals[0]!.aborted).toBe(true)
      expect(signals[1]!.aborted).toBe(false)
      await peer.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } })
      expect(signals[1]!.aborted).toBe(true)
    } finally {
      await bridge.close()
      await peer.close()
    }
  })
  it("forwards actual SDK cancellation and keeps independent requests isolated", async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const server = createServer({
      name: "cancel-test",
      version: "1.0.0",
      enableIntrospection: false,
      backend: createCancellationBackend,
      backendOptions: { stdioTransport: serverTransport },
    })
    const observed = new Map<string, AbortSignal>()
    server.addTool({
      name: "deferred",
      parameters: z.object({ key: z.string() }),
      execute: async ({ key }) => {
        const context = currentRequestContext()!
        observed.set(key, context.signal)
        await pause(90)
        return context.signal.aborted ? "cancelled" : "finished"
      },
    })
    const client = new Client({ name: "cancel-client", version: "1.0.0" })
    await server.start({ transportType: "stdio" })
    await client.connect(clientTransport)
    try {
      const abort = new AbortController()
      const cancelled = client.callTool({ name: "deferred", arguments: { key: "first" } }, undefined, {
        signal: abort.signal,
      })
      const cancelledOutcome = cancelled.catch((error: unknown) => error)
      const independent = client.callTool({ name: "deferred", arguments: { key: "second" } })
      await vi.waitFor(() => expect(observed.size).toBe(2))
      abort.abort()
      await cancelledOutcome
      await vi.waitFor(() => expect(observed.get("first")?.aborted).toBe(true))
      expect(observed.get("second")?.aborted).toBe(false)
      expect((await independent).content).toEqual([{ type: "text", text: "finished" }])
    } finally {
      await client.close()
      await server.stop()
    }
  })

  it("forwards HTTP Request.signal through the listening backend entry point", async () => {
    const server = createServer({
      name: "http-cancel",
      version: "1.0.0",
      enableIntrospection: false,
      backend: createCancellationBackend,
    })
    let signal: AbortSignal | undefined
    server.addTool({
      name: "wait",
      execute: async () => {
        signal = currentRequestContext()?.signal
        await pause(70)
        return "finished"
      },
    })
    const abort = new AbortController()
    const response = server.fetch(
      new Request("http://localhost/mcp", {
        method: "POST",
        signal: abort.signal,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "MCP-Protocol-Version": "2025-06-18",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "wait", arguments: {} } }),
      }),
    )
    await vi.waitFor(() => expect(signal).toBeDefined())
    abort.abort()
    expect(signal?.aborted).toBe(true)
    const result = await response
    await result.text()
    await server.stop()
  })

  it("binds HTTP protocol cancellation to isolated initialize sessions", async () => {
    const server = createServer({
      name: "http-session-cancel",
      version: "1.0.0",
      enableIntrospection: false,
      backend: createCancellationBackend,
    })
    const observed = new Map<string, AbortSignal>()
    server.addTool({
      name: "wait",
      parameters: z.object({ key: z.string() }),
      execute: async ({ key }) => {
        observed.set(key, currentRequestContext()!.signal)
        await pause(100)
        return "finished"
      },
    })
    const send = (message: object, session?: string) =>
      server.fetch(
        new Request("http://localhost/mcp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            "MCP-Protocol-Version": "2025-06-18",
            ...(session ? { "Mcp-Session-Id": session } : {}),
          },
          body: JSON.stringify(message),
        }),
      )
    const initialize = async (id: number) => {
      const response = await send({
        jsonrpc: "2.0",
        id,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fixture", version: "1.0.0" } },
      })
      await response.text()
      expect(response.status).toBe(200)
      expect(response.headers.get("Mcp-Session-Id")).toBeTruthy()
      return response.headers.get("Mcp-Session-Id")!
    }
    try {
      const first = await initialize(1)
      const second = await initialize(1)
      expect(first).not.toBe(second)
      const original = send(
        { jsonrpc: "2.0", id: 101, method: "tools/call", params: { name: "wait", arguments: { key: "first" } } },
        first,
      )
      const independent = send(
        { jsonrpc: "2.0", id: 101, method: "tools/call", params: { name: "wait", arguments: { key: "second" } } },
        second,
      )
      await vi.waitFor(() => expect(observed.size).toBe(2))
      const notification = { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 101 } }
      expect((await send(notification, first)).status).toBe(202)
      expect(observed.get("first")?.aborted).toBe(true)
      expect(observed.get("second")?.aborted).toBe(false)
      expect((await send(notification)).status).toBe(400)
      expect((await send(notification, "unknown-session")).status).toBe(404)
      await (await original).text()
      await (await independent).text()
      const closed = await server.fetch(
        new Request("http://localhost/mcp", { method: "DELETE", headers: { "Mcp-Session-Id": second } }),
      )
      expect(closed.status).toBe(204)
      expect((await send(notification, second)).status).toBe(404)
    } finally {
      await server.stop()
    }
  })

  it("rejects cancellation delivered before delayed tool validation finishes", async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const server = createServer({
      name: "early-cancel",
      version: "1.0.0",
      enableIntrospection: false,
      backend: createCancellationBackend,
      backendOptions: { stdioTransport: serverTransport },
    })
    let validating = false
    const execute = vi.fn(async () => "must not execute")
    server.addTool({
      name: "slow-validation",
      parameters: z.object({ key: z.string() }).superRefine(async () => {
        validating = true
        await pause(70)
      }),
      execute,
    })
    const client = new Client({ name: "early-cancel-client", version: "1.0.0" })
    await server.start({ transportType: "stdio" })
    await client.connect(clientTransport)
    const abort = new AbortController()
    try {
      const result = client
        .callTool({ name: "slow-validation", arguments: { key: "fixture" } }, undefined, { signal: abort.signal })
        .catch((error: unknown) => error)
      await vi.waitFor(() => expect(validating).toBe(true))
      abort.abort()
      await result
      await pause(100)
      expect(execute).not.toHaveBeenCalled()
    } finally {
      await client.close()
      await server.stop()
    }
  })

  it("does not let a cancelled HTTP response retire a reused request ID", async () => {
    const server = createServer({
      name: "http-id-reuse",
      version: "1.0.0",
      enableIntrospection: false,
      backend: createCancellationBackend,
    })
    const observed = new Map<string, AbortSignal>()
    server.addTool({
      name: "wait",
      parameters: z.object({ key: z.string() }),
      execute: async ({ key }) => {
        observed.set(key, currentRequestContext()!.signal)
        await pause(key === "first" ? 120 : 300)
        return "finished"
      },
    })
    const send = (body: object, session?: string) =>
      server.fetch(
        new Request("http://localhost/mcp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            "MCP-Protocol-Version": "2025-06-18",
            ...(session ? { "Mcp-Session-Id": session } : {}),
          },
          body: JSON.stringify(body),
        }),
      )
    try {
      const init = await send({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fixture", version: "1.0.0" } },
      })
      const session = init.headers.get("Mcp-Session-Id")!
      await init.text()
      const first = send(
        { jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "wait", arguments: { key: "first" } } },
        session,
      )
      await vi.waitFor(() => expect(observed.has("first")).toBe(true))
      await send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 10 } }, session)
      const second = send(
        { jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "wait", arguments: { key: "second" } } },
        session,
      )
      await vi.waitFor(() => expect(observed.has("second")).toBe(true))
      await (await first).text()
      expect(observed.get("second")?.aborted).toBe(false)
      await send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 10 } }, session)
      expect(observed.get("second")?.aborted).toBe(true)
      await (await second).text()
    } finally {
      await server.stop()
    }
  })

  it("cancels both inbound tee branches when rejecting a streamed oversized envelope", async () => {
    const server = createServer({
      name: "http-size-cap",
      version: "1.0.0",
      enableIntrospection: false,
      backend: createCancellationBackend,
    })
    const cancelled = vi.fn()
    const source = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(1024 * 1024))
      },
      cancel: cancelled,
    })
    try {
      const response = await server.fetch(
        new Request("http://localhost/mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
          body: source,
          duplex: "half",
        } as RequestInit & { duplex: "half" }),
      )
      expect(response.status).toBe(413)
      await vi.waitFor(() => expect(cancelled).toHaveBeenCalledTimes(1))
    } finally {
      await server.stop()
    }
  })
})

describe("bounded HTTP cancellation sessions", () => {
  it("limits admission, expires idle sessions, binds credentials and closes active requests", async () => {
    const registry = new HttpRequestSessions({ maxSessions: 1, maxPending: 1, idleMs: 25 })
    const input = new Request("http://localhost/mcp", { headers: { Authorization: "Bearer fixture" } })
    const id = registry.open(input)!
    expect(registry.open(input)).toBeUndefined()
    expect(registry.get(id, new Request("http://localhost/mcp"))).toBeUndefined()
    const session = registry.get(id, input)!
    const first = createRequestContext(1000)
    const second = createRequestContext(1000)
    expect(registry.bind(session, 1, first)).toBeUndefined()
    expect(registry.bind(session, 2, second)?.status).toBe(503)
    registry.close(id)
    expect(first.context.signal.aborted).toBe(true)
    expect(second.context.signal.aborted).toBe(false)
    first.dispose()
    second.dispose()
    const expires = registry.open(input)!
    await pause(35)
    expect(registry.get(expires, input)).toBeUndefined()
    expect(registry.open(input)).toBeTruthy()
    registry.closeAll()
  })
})

describe("request-aware client budgets", () => {
  it("uses an inherited deadline and aborts ignored fetches without late success", async () => {
    const budget = new OAuthRequestBudget({ timeoutMs: 5_000 })
    const parent = new AbortController()
    let observed: AbortSignal | undefined
    const result = runWithRequestContext({ signal: parent.signal, deadline: Date.now() + 25 }, () =>
      budget.run(async (signal) => {
        observed = signal
        await pause(100)
        return "late"
      }),
    )
    await expect(result).rejects.toThrow("deadline")
    expect(observed?.aborted).toBe(true)
    expect(await budget.run(async () => "recovered")).toBe("recovered")
  })

  it("rejects an already cancelled context before dispatch", async () => {
    const controller = new AbortController()
    controller.abort(new Error("cancelled before dispatch"))
    const operation = vi.fn(async () => "bad")
    await expect(
      runWithRequestContext({ signal: controller.signal, deadline: Date.now() + 1000 }, () =>
        new OAuthRequestBudget().run(operation),
      ),
    ).rejects.toThrow("cancelled before")
    expect(operation).not.toHaveBeenCalled()
  })
})
