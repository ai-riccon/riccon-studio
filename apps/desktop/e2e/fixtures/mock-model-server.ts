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

/** 失败场景（T042）：HTTP 错误响应（流式请求同样返回 JSON 错误，引擎标记生成失败）。 */
export interface MockErrorStep {
  kind: 'error'
  /** 默认 500 */
  status?: number
  /** 默认 mock provider error */
  message?: string
  /** 默认 mock_error */
  code?: string
}

/** 中断场景（T042）：先流出少量文本后断开连接（无 finish/usage/[DONE]）。 */
export interface MockAbortStep {
  kind: 'abort'
  text?: string
  chunkSize?: number
  chunkDelayMs?: number
  /** 断开前写出的文本块数（默认 2） */
  afterChunks?: number
}

/** 长文本流（T042）：生成指定字符数并带首尾标记，验证大 payload 流式渲染。 */
export interface MockLongTextStep {
  kind: 'long-text'
  /** 总字符数（默认 20000） */
  chars?: number
  /** 默认 512（大块降低测试耗时） */
  chunkSize?: number
  chunkDelayMs?: number
  /** 前缀标记（默认 long-stream） */
  marker?: string
}

/** 工具错误场景（T042）：发出一个确定性失败的本机 shell 命令。 */
export interface MockToolErrorStep {
  kind: 'tool-error'
  /** 覆盖默认失败命令 */
  command?: string
  id?: string
}

/** 保持流打开一段时间（T042 中断用例：UI 点击停止/中断）。 */
export interface MockHangStep {
  kind: 'hang'
  /** 默认 20000ms */
  durationMs?: number
  /** 可选先输出的文本 */
  text?: string
}

export type MockScriptStep =
  | MockTextStep
  | MockToolCallStep
  | MockErrorStep
  | MockAbortStep
  | MockLongTextStep
  | MockToolErrorStep
  | MockHangStep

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

  /** 失败场景：非 SSE 错误响应（流式请求也以 HTTP 错误结束，便于引擎走失败分支）。 */
  function respondError(res: ServerResponse, step: MockErrorStep): void {
    const status = step.status ?? 500
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        error: {
          message: step.message ?? 'mock provider error',
          type: 'mock_error',
          code: step.code ?? 'mock_error'
        }
      })
    )
  }

  /** 中断场景：写出少量增量后断开连接（无 [DONE]）。 */
  async function streamAbort(
    res: ServerResponse,
    request: CompletionRequest,
    step: MockAbortStep
  ): Promise<void> {
    const id = nextCompletionId()
    const created = Math.floor(Date.now() / 1000)
    const text = step.text ?? 'partial response before abort'
    const pieces = splitText(text, step.chunkSize ?? DEFAULT_CHUNK_SIZE)
    const limit = Math.max(0, Math.min(step.afterChunks ?? 2, pieces.length))
    res.flushHeaders()
    writeSse(res, {
      ...baseChunk(id, created, request.model),
      choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }]
    })
    for (let index = 0; index < limit; index += 1) {
      if (step.chunkDelayMs !== undefined && step.chunkDelayMs > 0) {
        await delay(step.chunkDelayMs)
      }
      writeSse(res, {
        ...baseChunk(id, created, request.model),
        choices: [{ index: 0, delta: { content: pieces[index] }, finish_reason: null }]
      })
    }
    // 给客户端留出读取已写增量的时间，再在 finish/usage/[DONE] 之前结束（不完整流）
    await delay(step.chunkDelayMs ?? 20)
    res.end()
  }

  function longTextContent(marker: string, chars: number): string {
    const head = `[${marker}:start]`
    const tail = `[${marker}:end]`
    const bodyLength = Math.max(0, chars - head.length - tail.length)
    return `${head}${'abcdefghij'.repeat(Math.ceil(bodyLength / 10)).slice(0, bodyLength)}${tail}`
  }

  async function streamLongText(
    res: ServerResponse,
    request: CompletionRequest,
    step: MockLongTextStep
  ): Promise<void> {
    await streamText(res, request, {
      kind: 'text',
      text: longTextContent(step.marker ?? 'long-stream', step.chars ?? 20_000),
      chunkSize: step.chunkSize ?? 512,
      ...(step.chunkDelayMs !== undefined ? { chunkDelayMs: step.chunkDelayMs } : {})
    })
  }

  /** 保持 SSE 打开直到客户端中断或到时正常收尾（用于 UI 停止/中断场景）。 */
  async function streamHang(
    res: ServerResponse,
    request: CompletionRequest,
    step: MockHangStep
  ): Promise<void> {
    const id = nextCompletionId()
    const created = Math.floor(Date.now() / 1000)
    writeSse(res, {
      ...baseChunk(id, created, request.model),
      choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }]
    })
    if (step.text !== undefined && step.text.length > 0) {
      writeSse(res, {
        ...baseChunk(id, created, request.model),
        choices: [{ index: 0, delta: { content: step.text }, finish_reason: null }]
      })
    }
    const closed = new Promise<void>((resolve) => {
      res.once('close', () => resolve())
    })
    await Promise.race([closed, delay(step.durationMs ?? 20_000)])
    if (res.writableEnded || res.destroyed) {
      return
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

  function toolErrorStep(step: MockToolErrorStep): MockToolCallStep {
    return {
      kind: 'tool-call',
      tool: 'shell',
      input: {
        command:
          step.command ??
          (process.platform === 'win32'
            ? 'powershell -NoProfile -Command "exit 1"'
            : 'exit 1')
      },
      ...(step.id !== undefined ? { id: step.id } : {})
    }
  }

  async function handleCompletion(res: ServerResponse, request: CompletionRequest): Promise<void> {
    requests.push({ model: request.model, stream: request.stream, messages: request.messages })
    const step = script.shift()

    if (step?.kind === 'error') {
      respondError(res, step)
      return
    }

    const toolStep: MockToolCallStep | null =
      step?.kind === 'tool-call'
        ? step
        : step?.kind === 'tool-error'
          ? toolErrorStep(step)
          : null

    if (!request.stream) {
      const id = nextCompletionId()
      if (toolStep !== null) {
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
                      id: toolStep.id ?? 'call_mock_1',
                      type: 'function',
                      function: { name: toolStep.tool, arguments: JSON.stringify(toolStep.input) }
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
      if (step?.kind === 'abort') {
        respondError(res, { kind: 'error', status: 500, message: 'mock stream aborted' })
        return
      }
      let text: string
      if (step?.kind === 'text') {
        text = step.text
      } else if (step?.kind === 'long-text') {
        text = longTextContent(step.marker ?? 'long-stream', step.chars ?? 20_000)
      } else {
        text = `echo: ${request.lastUserText ?? 'mock response'}`
      }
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
    if (toolStep !== null) {
      await streamToolCall(res, request, toolStep, completionCounter)
    } else if (step?.kind === 'abort') {
      await streamAbort(res, request, step)
    } else if (step?.kind === 'long-text') {
      await streamLongText(res, request, step)
    } else if (step?.kind === 'hang') {
      await streamHang(res, request, step)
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
