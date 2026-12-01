import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

/**
 * E2E mock provider（research R6，spike 已验证）：
 * 本地 OpenAI 兼容 SSE 服务，供真实 opencode 引擎经 opencode.json `providers`
 * 指向本服务；引擎默认注入工具集，`permissions` effect=ask 时 shell 工具
 * 触发 `permission.asked`（permission 脚本 = tool-call('shell') + workspace permissions）。
 *
 * 协议要点（2.4.3 实测）：
 * - POST /v1/chat/completions + text/event-stream；chunk 含 id/object/choices[].delta/finish_reason
 * - 末块附 usage（引擎发送 stream_options.include_usage=true），以 `data: [DONE]` 结束
 * - 工具流用 delta.tool_calls + finish_reason:"tool_calls"
 * 本进程仅测试使用，不进入产品运行时。
 */

export interface MockTextStep {
  kind: 'text'
  text: string
  /** 每个增量块的最大字符数（默认 8），用于模拟流式分块 */
  chunkSize?: number
  /** 块间延迟（ms，默认 0） */
  chunkDelayMs?: number
}

export interface MockToolCallStep {
  kind: 'tool-call'
  /** 引擎工具名（引擎默认注入 12 个工具，含 shell；注意不是 bash） */
  tool: string
  /** 工具入参（JSON 序列化后作为 function.arguments） */
  input: Record<string, unknown>
  /** tool_call id（默认自动生成） */
  id?: string
}

export type MockScriptStep = MockTextStep | MockToolCallStep

export interface MockModelRequest {
  model: string | null
  stream: boolean
  messages: unknown[]
}

export interface MockModelServer {
  readonly url: string
  readonly baseURL: string
  readonly port: number
  /** 已收到的请求（便于 E2E 断言真实送达的轮次/消息） */
  readonly requests: MockModelRequest[]
  /** 追加脚本步骤（按请求顺序消费） */
  enqueue(...steps: MockScriptStep[]): void
  /** 替换脚本队列 */
  setScript(steps: MockScriptStep[]): void
  /** 清空脚本队列与请求记录 */
  reset(): void
  /** 关闭服务（幂等；销毁 keep-alive 连接） */
  close(): Promise<void>
}

const MAX_BODY_BYTES = 5 * 1024 * 1024
const DEFAULT_CHUNK_SIZE = 8

interface CompletionRequest {
  model: string
  stream: boolean
  messages: unknown[]
  lastUserText: string | null
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = chunk as Buffer
    size += buffer.length
    if (size > MAX_BODY_BYTES) {
      throw new Error('mock provider request body too large')
    }
    chunks.push(buffer)
  }
  if (size === 0) {
    return null
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

function parseCompletionRequest(body: unknown): CompletionRequest {
  const record = asRecord(body) ?? {}
  const messages = Array.isArray(record['messages']) ? (record['messages'] as unknown[]) : []
  let lastUserText: string | null = null
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = asRecord(messages[index])
    if (message?.['role'] === 'user' && typeof message['content'] === 'string') {
      lastUserText = message['content']
      break
    }
  }
  return {
    model: typeof record['model'] === 'string' ? record['model'] : 'echo',
    stream: record['stream'] === true,
    messages,
    lastUserText
  }
}

function splitText(text: string, chunkSize: number): string[] {
  const size = Math.max(1, Math.floor(chunkSize))
  const parts: string[] = []
  for (let index = 0; index < text.length; index += size) {
    parts.push(text.slice(index, index + size))
  }
  return parts.length > 0 ? parts : ['']
}

export async function createMockModelServer(
  options: { port?: number } = {}
): Promise<MockModelServer> {
  const script: MockScriptStep[] = []
  const requests: MockModelRequest[] = []
  let completionCounter = 0
  let closed = false

  const sockets = new Set<import('node:net').Socket>()
  const server: Server = createServer((req, res) => {
    void handleRequest(req, res).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message } }))
      } else {
        res.end()
      }
    })
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })

  function nextCompletionId(): string {
    completionCounter += 1
    return `chatcmpl-mock-${completionCounter}`
  }

  function writeSse(res: ServerResponse, payload: unknown): void {
    res.write(`data: ${JSON.stringify(payload)}\n\n`)
  }

  function baseChunk(id: string, created: number, model: string): Record<string, unknown> {
    return { id, object: 'chat.completion.chunk', created, model }
  }

  async function streamText(
    res: ServerResponse,
    request: CompletionRequest,
    step: MockTextStep
  ): Promise<void> {
    const id = nextCompletionId()
    const created = Math.floor(Date.now() / 1000)
    writeSse(res, {
      ...baseChunk(id, created, request.model),
      choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }]
    })
    for (const piece of splitText(step.text, step.chunkSize ?? DEFAULT_CHUNK_SIZE)) {
      if (step.chunkDelayMs !== undefined && step.chunkDelayMs > 0) {
        await delay(step.chunkDelayMs)
      }
      writeSse(res, {
        ...baseChunk(id, created, request.model),
        choices: [{ index: 0, delta: { content: piece }, finish_reason: null }]
      })
    }
    writeSse(res, {
      ...baseChunk(id, created, request.model),
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }]
    })
    writeSse(res, {
      ...baseChunk(id, created, request.model),
      choices: [],
      usage: { prompt_tokens: 16, completion_tokens: 8, total_tokens: 24 }
    })
    res.write('data: [DONE]\n\n')
    res.end()
  }

  async function streamToolCall(
    res: ServerResponse,
    request: CompletionRequest,
    step: MockToolCallStep,
    index: number
  ): Promise<void> {
    const id = nextCompletionId()
    const created = Math.floor(Date.now() / 1000)
    writeSse(res, {
      ...baseChunk(id, created, request.model),
      choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }]
    })
    writeSse(res, {
      ...baseChunk(id, created, request.model),
      choices: [
        {
          index: 0,
          delta: {
            tool_calls: [
              {
                index: 0,
                id: step.id ?? `call_mock_${index + 1}`,
                type: 'function',
                function: { name: step.tool, arguments: JSON.stringify(step.input) }
              }
            ]
          },
          finish_reason: null
        }
      ]
    })
    writeSse(res, {
      ...baseChunk(id, created, request.model),
      choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }]
    })
    writeSse(res, {
      ...baseChunk(id, created, request.model),
      choices: [],
      usage: { prompt_tokens: 16, completion_tokens: 12, total_tokens: 28 }
    })
    res.write('data: [DONE]\n\n')
    res.end()
  }

  async function handleCompletion(res: ServerResponse, request: CompletionRequest): Promise<void> {
    requests.push({ model: request.model, stream: request.stream, messages: request.messages })
    const step = script.shift()

    if (!request.stream) {
      const id = nextCompletionId()
      if (step?.kind === 'tool-call') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            id,
            object: 'chat.completion',
            created: Math.floor(Date.now() / 1000),
            model: request.model,
            choices: [
              {
                index: 0,
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: step.id ?? 'call_mock_1',
                      type: 'function',
                      function: { name: step.tool, arguments: JSON.stringify(step.input) }
                    }
                  ]
                },
                finish_reason: 'tool_calls'
              }
            ],
            usage: { prompt_tokens: 16, completion_tokens: 12, total_tokens: 28 }
          })
        )
        return
      }
      const text =
        step?.kind === 'text'
          ? step.text
          : `echo: ${request.lastUserText ?? 'mock response'}`
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          id,
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model: request.model,
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: text },
              finish_reason: 'stop'
            }
          ],
          usage: { prompt_tokens: 16, completion_tokens: 8, total_tokens: 24 }
        })
      )
      return
    }

    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive'
    })
    if (step?.kind === 'tool-call') {
      await streamToolCall(res, request, step, completionCounter)
    } else {
      const textStep: MockTextStep =
        step?.kind === 'text'
          ? step
          : { kind: 'text', text: `echo: ${request.lastUserText ?? 'mock response'}` }
      await streamText(res, request, textStep)
    }
  }

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
      const body = await readBody(req)
      await handleCompletion(res, parseCompletionRequest(body))
      return
    }
    if (req.method === 'GET' && url.pathname === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          object: 'list',
          data: [{ id: 'echo', object: 'model', owned_by: 'riccon-mock' }]
        })
      )
      return
    }
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message: `not found: ${req.method} ${url.pathname}` } }))
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port ?? 0, '127.0.0.1', () => {
      server.removeListener('error', reject)
      resolve()
    })
  })

  const address = server.address() as AddressInfo
  const host = `http://127.0.0.1:${address.port}`

  return {
    url: host,
    baseURL: `${host}/v1`,
    port: address.port,
    requests,
    enqueue: (...steps) => {
      script.push(...steps)
    },
    setScript: (steps) => {
      script.splice(0, script.length, ...steps)
    },
    reset: () => {
      script.length = 0
      requests.length = 0
    },
    close: async () => {
      if (closed) {
        return
      }
      closed = true
      server.closeAllConnections()
      for (const socket of sockets) {
        socket.destroy()
      }
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
      })
    }
  }
}
