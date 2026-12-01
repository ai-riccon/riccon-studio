import { afterEach, describe, expect, it } from 'vitest'
import {
  createMockModelServer,
  type MockModelServer
} from '../mock-model-server'

/**
 * T002 基座自检：OpenAI 兼容 mock provider（SSE text/tool_calls/usage/[DONE]）。
 * 不依赖 Playwright/Electron——直接以 HTTP 客户端验证流式协议形状，
 * 供 US2 流式/US4 权限 E2E 复用（research R6）。
 */

const servers: MockModelServer[] = []

async function startServer(): Promise<MockModelServer> {
  const server = await createMockModelServer()
  servers.push(server)
  return server
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map(async (server) => await server.close()))
})

interface SseChunk {
  choices?: Array<{
    delta?: { role?: string; content?: string; tool_calls?: Array<Record<string, unknown>> }
    finish_reason?: string | null
  }>
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number }
}

function parseSse(raw: string): { chunks: SseChunk[]; done: boolean } {
  const dataLines = raw
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => line.slice('data: '.length).trim())
  const done = dataLines.includes('[DONE]')
  const chunks = dataLines
    .filter((line) => line !== '[DONE]')
    .map((line) => JSON.parse(line) as SseChunk)
  return { chunks, done }
}

async function readBody(response: Response): Promise<string> {
  expect(response.body).not.toBeNull()
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    text += decoder.decode(value, { stream: true })
  }
  return text + decoder.decode()
}

function postChat(server: MockModelServer, body: unknown): Promise<Response> {
  return fetch(`${server.baseURL}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
}

describe('mock-model-server (OpenAI-compatible SSE)', () => {
  it('exposes an ephemeral localhost URL with /v1 base', async () => {
    const server = await startServer()
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    expect(server.baseURL).toBe(`${server.url}/v1`)
  })

  it('streams scripted text with finish_reason, usage and [DONE]', async () => {
    const server = await startServer()
    server.enqueue({ kind: 'text', text: 'Hello world', chunkSize: 4, chunkDelayMs: 5 })

    const response = await postChat(server, {
      model: 'echo',
      stream: true,
      messages: [{ role: 'user', content: 'ignored' }]
    })
    expect(response.headers.get('content-type')).toContain('text/event-stream')

    const { chunks, done } = parseSse(await readBody(response))
    expect(done).toBe(true)

    const content = chunks
      .flatMap((chunk) => chunk.choices ?? [])
      .map((choice) => choice.delta?.content ?? '')
      .join('')
    expect(content).toBe('Hello world')

    const finishReasons = chunks
      .flatMap((chunk) => chunk.choices ?? [])
      .map((choice) => choice.finish_reason)
      .filter((reason) => reason !== null && reason !== undefined)
    expect(finishReasons).toContain('stop')

    const usage = chunks.find((chunk) => chunk.usage !== undefined)?.usage
    expect(usage).toBeDefined()
    expect(usage!.total_tokens).toBeGreaterThan(0)
  })

  it('streams tool_calls for permission scenarios (shell)', async () => {
    const server = await startServer()
    server.enqueue({
      kind: 'tool-call',
      tool: 'shell',
      input: { command: 'echo permission-check' },
      id: 'call_fixed_1'
    })

    const response = await postChat(server, {
      model: 'echo',
      stream: true,
      messages: [{ role: 'user', content: 'run a command' }]
    })
    const { chunks, done } = parseSse(await readBody(response))
    expect(done).toBe(true)

    const toolCalls = chunks
      .flatMap((chunk) => chunk.choices ?? [])
      .flatMap((choice) => choice.delta?.tool_calls ?? [])
    expect(toolCalls).toHaveLength(1)

    const call = toolCalls[0] as {
      id: string
      type: string
      function: { name: string; arguments: string }
    }
    expect(call.id).toBe('call_fixed_1')
    expect(call.type).toBe('function')
    expect(call.function.name).toBe('shell')
    expect(JSON.parse(call.function.arguments)).toEqual({ command: 'echo permission-check' })

    const finishReasons = chunks
      .flatMap((chunk) => chunk.choices ?? [])
      .map((choice) => choice.finish_reason)
    expect(finishReasons).toContain('tool_calls')
  })

  it('falls back to an echo text response when the script queue is empty', async () => {
    const server = await startServer()
    const response = await postChat(server, {
      model: 'echo',
      stream: true,
      messages: [{ role: 'user', content: 'ping-12345' }]
    })
    const { chunks } = parseSse(await readBody(response))
    const content = chunks
      .flatMap((chunk) => chunk.choices ?? [])
      .map((choice) => choice.delta?.content ?? '')
      .join('')
    expect(content).toContain('ping-12345')
  })

  it('records requests for E2E assertions', async () => {
    const server = await startServer()
    await postChat(server, {
      model: 'echo',
      stream: true,
      messages: [{ role: 'user', content: 'hello' }]
    })
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0]).toMatchObject({ model: 'echo', stream: true })
    expect(server.requests[0]?.messages).toHaveLength(1)

    server.reset()
    expect(server.requests).toHaveLength(0)
  })

  it('answers non-stream requests with a JSON completion', async () => {
    const server = await startServer()
    server.enqueue({ kind: 'text', text: 'plain response' })
    const response = await postChat(server, {
      model: 'echo',
      stream: false,
      messages: [{ role: 'user', content: 'hi' }]
    })
    expect(response.headers.get('content-type')).toContain('application/json')
    const body = (await response.json()) as {
      object: string
      choices: Array<{ message?: { content?: string } }>
    }
    expect(body.object).toBe('chat.completion')
    expect(body.choices[0]?.message?.content).toBe('plain response')
  })

  it('rejects after close', async () => {
    const server = await createMockModelServer()
    await server.close()
    await expect(
      postChat(server, { model: 'echo', stream: true, messages: [] })
    ).rejects.toThrow()
  })
})
