import { appendFile, mkdir, rename, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import {
  EVENT_BATCH_INTERVAL_MS,
  EVENT_BATCH_MAX,
  isRError,
  toChatEvent,
  type ChatConnectionState,
  type ChatEvent,
  type ChatEventBatch,
  type EngineRuntimeState,
  type RError
} from '@riccon/shared'
import type { ChatConnectionInfo } from './connection'

/**
 * 002 SSE 事件桥（data-model.md §ChatEvent / §ChatConnectionState，research R2）：
 * - main 进程持有 `event.subscribe()`；逐条经 shared.toChatEvent 映射（防御性，绝不抛断订阅循环）
 * - 已知未消费事件静默；未知类型/非法载荷写 userData/logs/chat-events.log
 *   （同类型 1 条/分钟、文件 ≤1MB 滚动；日志绝不含 headers/secret）
 * - 16ms 或满 200 条批处理，seq 单调，经 chat:events 推送
 * - 连接状态机：connecting → connected；流断/连接失败 → reconnecting（1/2/5/10s 封顶退避）；
 *   引擎 failed → 停订阅 + failed；引擎非 ready → disconnected，ready 后由装配层重新 start
 * 本模块不 import electron，可纯 Node 测试（注入 client/logger/状态源）。
 */

export interface EventBridgeClient {
  event: {
    subscribe(options: {
      signal?: AbortSignal
      onActivity?: () => void
    }): AsyncIterable<unknown>
  }
}

export interface ChatEventLogEntry {
  type: string
  reason: 'unknown-event' | 'invalid-payload' | 'invalid-envelope'
  sessionID?: string
  at?: string
}

export interface ChatEventLogger {
  log(entry: ChatEventLogEntry): void | Promise<void>
}

export interface ChatEventBridgeOptions {
  getConnection: () => Promise<ChatConnectionInfo>
  /** 测试注入；默认 dynamic import('@opencode/client').OpenCode.make。 */
  createClient?: (connection: ChatConnectionInfo) => Promise<EventBridgeClient>
  getEngineState: () => EngineRuntimeState
  onBatch: (batch: ChatEventBatch) => void
  onConnection: (state: ChatConnectionState) => void
  /** 003：模型目录失效（provider/model/agent/integration/credential.updated → models:invalidate）。 */
  onModelsInvalidate?: () => void
  logger?: ChatEventLogger
  batchIntervalMs?: number
  batchMax?: number
  /** 断线退避序列（默认 1/2/5/10s；测试可注入短序列）。 */
  reconnectDelaysMs?: readonly number[]
}

export interface ChatEventBridge {
  start(): void
  stop(): Promise<void>
  handleEngineState(state: EngineRuntimeState): void
  getState(): ChatConnectionState
}

const DEFAULT_RECONNECT_DELAYS_MS = [1000, 2000, 5000, 10_000] as const

/** toChatEvent 已消费的原始类型（用于区分"非法载荷"与"未知类型"）。 */
const MAPPED_EVENT_TYPES: ReadonlySet<string> = new Set([
  'session.text.delta',
  'session.reasoning.delta',
  'session.tool.called',
  'session.tool.progress',
  'session.tool.success',
  'session.tool.failed',
  'session.step.started',
  'session.step.streamed',
  'session.step.ended',
  'session.step.failed',
  'session.created',
  'session.renamed',
  'session.archived',
  'session.unarchived',
  'session.deleted',
  'session.status',
  'session.execution.started',
  'session.execution.succeeded',
  'session.execution.failed',
  'session.execution.interrupted',
  'session.idle',
  'permission.asked',
  'permission.replied',
  'session.message.content.updated',
  // 003
  'session.usage.updated',
  'session.model.selected',
  'session.agent.selected'
])

/** 003：模型目录失效事件（无载荷轻量事件，渲染层据此重拉 models:*）。 */
const MODELS_INVALIDATE_EVENT_TYPES: ReadonlySet<string> = new Set([
  'provider.updated',
  'model.updated',
  'agent.updated',
  'integration.updated',
  'credential.updated'
])

/** 已知但本特性不消费的引擎事件（静默忽略，不写诊断日志）。 */
const KNOWN_IGNORED_EVENT_TYPES: ReadonlySet<string> = new Set([
  'server.connected',
  'models-dev.refreshed',
  'location.shutdown',
  'session.viewed',
  'session.synthetic',
  'session.skill.activated',
  'session.shell.started',
  'session.shell.ended',
  'session.text.started',
  'session.text.ended',
  'session.reasoning.started',
  'session.reasoning.ended',
  'session.step.first-token',
  'session.tool.input.started',
  'session.tool.input.delta',
  'session.tool.input.ended',
  'session.retry.scheduled',
  'session.compaction.started',
  'session.compaction.delta',
  'session.compaction.ended',
  'session.compaction.failed',
  'session.revert.staged',
  'session.revert.cleared',
  'session.revert.committed',
  'session.moved',
  'session.metadata.updated',
  'session.permissions',
  'session.instructions.updated',
  'session.forked',
  'session.inbox.delivered',
  'session.inbox.enqueued',
  'session.inbox.cancelled',
  'session.inbox.delivery.changed',
  'project.updated',
  'worktree.updated',
  'worktree.resolved',
  'filesystem.changed',
  'reference.updated',
  'plugin.updated',
  'command.updated',
  'config.updated',
  'skill.updated',
  'pty.created',
  'pty.updated',
  'pty.exited',
  'pty.deleted',
  'persistent-pty.added',
  'persistent-pty.removed',
  'persistent-pty.updated',
  'shell.created',
  'shell.exited',
  'shell.deleted',
  'form.created',
  'form.replied',
  'form.cancelled',
  'websearch.updated',
  'experimental.job.updated',
  'experimental.push.updated',
  'artifact.updated',
  'tui.prompt.append',
  'tui.command.execute',
  'tui.toast.show',
  'tui.session.select',
  'installation.updated',
  'installation.update-available',
  'vcs.branch.updated',
  'mcp.status.changed',
  'mcp.resources.changed',
  'experimental.mcp.event',
  'credential.switched'
])

function isKnownIgnoredType(type: string): boolean {
  return KNOWN_IGNORED_EVENT_TYPES.has(type) || type.startsWith('rpc.')
}

function readEnvelope(raw: unknown): { type: string; sessionID?: string } | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const type = (raw as { type?: unknown }).type
  if (typeof type !== 'string') {
    return null
  }
  const data = (raw as { data?: unknown }).data
  const sessionID =
    typeof data === 'object' && data !== null && typeof (data as { sessionID?: unknown }).sessionID === 'string'
      ? ((data as { sessionID: string }).sessionID)
      : undefined
  return sessionID === undefined ? { type } : { type, sessionID }
}

function engineUnavailable(message: string): RError {
  return { code: 'CHAT_ENGINE_UNAVAILABLE', message, action: 'retry' }
}

/**
 * userData/logs/chat-events.log 限频滚动写入：
 * - 同类型 1 条/分钟
 * - 文件 ≤ maxBytes；超限时滚动到 `.1`（单备份）
 * 内容仅类型/原因/时间/sessionID，不含 headers/secret。
 */
export class ChatEventLog implements ChatEventLogger {
  private readonly logDir: string
  private readonly maxBytes: number
  private readonly minIntervalMs: number
  private readonly now: () => number
  private readonly lastByType = new Map<string, number>()
  private chain: Promise<void> = Promise.resolve()

  constructor(options: {
    logDir: string
    maxBytes?: number
    minIntervalMs?: number
    now?: () => number
  }) {
    this.logDir = options.logDir
    this.maxBytes = options.maxBytes ?? 1024 * 1024
    this.minIntervalMs = options.minIntervalMs ?? 60_000
    this.now = options.now ?? Date.now
  }

  log(entry: ChatEventLogEntry): Promise<void> {
    const now = this.now()
    const last = this.lastByType.get(entry.type)
    if (last !== undefined && now - last < this.minIntervalMs) {
      return Promise.resolve()
    }
    this.lastByType.set(entry.type, now)
    const line = `${JSON.stringify({
      at: new Date(now).toISOString(),
      type: entry.type,
      reason: entry.reason,
      ...(entry.sessionID !== undefined ? { sessionID: entry.sessionID } : {})
    })}\n`
    this.chain = this.chain.then(() => this.append(line)).catch(() => undefined)
    return this.chain
  }

  private async append(line: string): Promise<void> {
    await mkdir(this.logDir, { recursive: true })
    const file = join(this.logDir, 'chat-events.log')
    try {
      const current = await stat(file)
      if (current.size + Buffer.byteLength(line, 'utf8') > this.maxBytes) {
        const backup = `${file}.1`
        await unlink(backup).catch(() => undefined)
        await rename(file, backup)
      }
    } catch {
      // 文件尚不存在：直接追加
    }
    await appendFile(file, line, 'utf8')
  }
}

class EngineEventBridge implements ChatEventBridge {
  private readonly options: ChatEventBridgeOptions
  private readonly reconnectDelays: readonly number[]
  private stopped = true
  private generation = 0
  private loop: Promise<void> | null = null
  private abort: AbortController | null = null
  private waitAbort: AbortController | null = null
  private queue: ChatEvent[] = []
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private seq = 0
  private attempt = 0
  private state: ChatConnectionState = { status: 'disconnected' }

  constructor(options: ChatEventBridgeOptions) {
    this.options = options
    this.reconnectDelays = options.reconnectDelaysMs ?? DEFAULT_RECONNECT_DELAYS_MS
  }

  getState(): ChatConnectionState {
    return { ...this.state, ...(this.state.error !== undefined ? { error: { ...this.state.error } } : {}) }
  }

  start(): void {
    if (!this.stopped && this.loop !== null) {
      return
    }
    this.stopped = false
    this.attempt = 0
    this.waitAbort = new AbortController()
    this.generation += 1
    this.loop = this.runLoop(this.generation)
  }

  async stop(): Promise<void> {
    this.haltLoop()
    const loop = this.loop
    this.loop = null
    if (loop !== null) {
      await loop.catch(() => undefined)
    }
  }

  handleEngineState(state: EngineRuntimeState): void {
    if (state.status === 'ready') {
      this.start()
      return
    }
    if (state.status === 'failed') {
      this.haltLoop()
      this.setConnection({
        status: 'failed',
        error: engineUnavailable('引擎不可用，事件流已停止；请重试或检查设置')
      })
      return
    }
    // starting / stopped：停订阅，等待 ready 后重新连接
    this.haltLoop()
    this.setConnection({ status: 'disconnected' })
  }

  /** 停止当前循环（不等待）；中止订阅与退避等待，清空批处理定时器并冲刷已排队事件。 */
  private haltLoop(): void {
    this.stopped = true
    this.generation += 1
    this.abort?.abort()
    this.abort = null
    this.waitAbort?.abort()
    this.waitAbort = null
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
    }
    this.flushNow()
  }

  private setConnection(state: ChatConnectionState): void {
    this.state = state
    try {
      this.options.onConnection(this.getState())
    } catch {
      // 渲染侧广播失败不影响订阅循环
    }
  }

  private async runLoop(generation: number): Promise<void> {
    let first = true
    let hadConnection = false
    while (this.isActive(generation)) {
      if (first) {
        this.setConnection({ status: 'connecting' })
        first = false
      } else {
        this.setConnection({ status: 'reconnecting', attempt: Math.max(this.attempt, 1) })
      }

      let client: EventBridgeClient
      try {
        const connection = await this.options.getConnection()
        client = await (this.options.createClient ?? defaultCreateClient)(connection)
      } catch (error) {
        if (!this.isActive(generation)) {
          return
        }
        if (isRError(error) && error.code === 'CHAT_ENGINE_UNAVAILABLE' && this.options.getEngineState().status !== 'ready') {
          this.haltLoop()
          this.setConnection({ status: 'failed', error: { ...error } })
          return
        }
        this.attempt += 1
        this.setConnection({ status: 'reconnecting', attempt: this.attempt })
        await this.waitBackoff(this.attempt, generation)
        continue
      }

      const abort = new AbortController()
      this.abort = abort
      let connected = false
      const markConnected = (): void => {
        if (connected || !this.isActive(generation)) {
          return
        }
        connected = true
        const reconnected = hadConnection || this.attempt > 0
        hadConnection = true
        this.attempt = 0
        this.setConnection({
          status: 'connected',
          ...(reconnected ? { reconnected: true } : {})
        })
      }

      try {
        const stream = client.event.subscribe({
          signal: abort.signal,
          onActivity: markConnected
        })
        for await (const raw of stream) {
          if (!this.isActive(generation)) {
            break
          }
          markConnected()
          this.handleRaw(raw)
        }
      } catch {
        // 流错误按断线处理（下方退避重连）
      } finally {
        if (this.abort === abort) {
          this.abort = null
        }
      }

      if (!this.isActive(generation)) {
        return
      }
      // 流结束（SSE 无重放）：退避重连；引擎 ready 时仅重建流
      this.attempt += 1
      this.setConnection({ status: 'reconnecting', attempt: this.attempt })
      await this.waitBackoff(this.attempt, generation)
    }
  }

  private isActive(generation: number): boolean {
    return !this.stopped && this.generation === generation
  }

  private waitBackoff(attempt: number, generation: number): Promise<void> {
    const index = Math.min(attempt - 1, this.reconnectDelays.length - 1)
    const delayMs = this.reconnectDelays[Math.max(0, index)] ?? 10_000
    return new Promise<void>((resolve) => {
      const signal = this.waitAbort?.signal
      const timer = setTimeout(done, delayMs)
      function done(): void {
        clearTimeout(timer)
        signal?.removeEventListener('abort', done)
        resolve()
      }
      signal?.addEventListener('abort', done, { once: true })
      queueMicrotask(() => {
        if (!this.isActive(generation)) {
          done()
        }
      })
    })
  }

  private handleRaw(raw: unknown): void {
    const mapped = toChatEvent(raw)
    if (mapped !== null) {
      this.enqueue(mapped)
      return
    }
    const envelope = readEnvelope(raw)
    if (envelope === null) {
      this.writeLog({ type: '<invalid>', reason: 'invalid-envelope' })
      return
    }
    if (MAPPED_EVENT_TYPES.has(envelope.type)) {
      this.writeLog({
        type: envelope.type,
        reason: 'invalid-payload',
        ...(envelope.sessionID !== undefined ? { sessionID: envelope.sessionID } : {})
      })
      return
    }
    if (MODELS_INVALIDATE_EVENT_TYPES.has(envelope.type)) {
      try {
        this.options.onModelsInvalidate?.()
      } catch {
        // 广播失败不得中断订阅循环
      }
      return
    }
    if (isKnownIgnoredType(envelope.type)) {
      return
    }
    this.writeLog({
      type: envelope.type,
      reason: 'unknown-event',
      ...(envelope.sessionID !== undefined ? { sessionID: envelope.sessionID } : {})
    })
  }

  private writeLog(entry: ChatEventLogEntry): void {
    const logger = this.options.logger
    if (logger === undefined) {
      return
    }
    try {
      void Promise.resolve(logger.log(entry)).catch(() => undefined)
    } catch {
      // 日志失败不得中断订阅循环
    }
  }

  private enqueue(event: ChatEvent): void {
    this.queue.push(event)
    const batchMax = this.options.batchMax ?? EVENT_BATCH_MAX
    if (this.queue.length >= batchMax) {
      this.flushNow()
      return
    }
    if (this.flushTimer === null) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null
        this.flushNow()
      }, this.options.batchIntervalMs ?? EVENT_BATCH_INTERVAL_MS)
      if (typeof this.flushTimer === 'object' && this.flushTimer !== null && 'unref' in this.flushTimer) {
        const unref = this.flushTimer.unref
        if (typeof unref === 'function') {
          unref.call(this.flushTimer)
        }
      }
    }
  }

  private flushNow(): void {
    if (this.queue.length === 0) {
      return
    }
    const events = this.queue.splice(0, this.queue.length)
    this.seq += 1
    try {
      this.options.onBatch({ seq: this.seq, events })
    } catch {
      // 广播失败不影响订阅循环
    }
  }
}

async function defaultCreateClient(connection: ChatConnectionInfo): Promise<EventBridgeClient> {
  const { OpenCode } = await import('@opencode/client')
  return OpenCode.make({ baseUrl: connection.baseUrl, headers: connection.headers })
}

export function createChatEventBridge(options: ChatEventBridgeOptions): ChatEventBridge {
  return new EngineEventBridge(options)
}
