/**
 * 开源引擎（opencode 2.4.3）原始事件 → 规范化 ChatEvent 映射（纯函数）。
 *
 * 契约（data-model.md §ChatEvent，FR-032）：
 * - 已知事件 → 规范化载荷；已知但未消费事件静默忽略（返回 null）
 * - 未知类型 / 字段缺失或类型不符的非法载荷 → 返回 null，不进入 IPC
 * - 任何输入不得抛出异常（不得中断 event.subscribe 订阅循环）
 *
 * 本模块只做防御性映射；未知事件的诊断日志由 main 进程 event-bridge 负责。
 */

import type {
  ChatEvent,
  MessageOutcome,
  PermissionDecision,
  PermissionRequestSource,
  SessionRunStatus,
  TokenUsageView
} from './chat'

type RawRecord = Record<string, unknown>

function asRecord(value: unknown): RawRecord | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }
  return value as RawRecord
}

function readString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function readNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function readStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null
  }
  const strings: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') {
      return null
    }
    strings.push(item)
  }
  return strings
}

/** 事件信封 location.directory（请求/回复均可能携带；用于跨工作空间角标）。 */
function readDirectory(raw: RawRecord): string | undefined {
  const location = asRecord(raw['location'])
  return location === null ? undefined : readString(location['directory']) ?? undefined
}

interface SessionScopedData {
  sessionID: string
  data: RawRecord
}

function readSessionScoped(raw: RawRecord): SessionScopedData | null {
  const data = asRecord(raw['data'])
  if (data === null) {
    return null
  }
  const sessionID = readString(data['sessionID'])
  if (sessionID === null) {
    return null
  }
  return { sessionID, data }
}

interface MessageScopedData extends SessionScopedData {
  messageID: string
}

function readMessageScoped(raw: RawRecord): MessageScopedData | null {
  const scoped = readSessionScoped(raw)
  if (scoped === null) {
    return null
  }
  const messageID = readString(scoped.data['assistantMessageID'])
  if (messageID === null) {
    return null
  }
  return { ...scoped, messageID }
}

function readToolName(data: RawRecord): string {
  // 2.4.3 的 session.tool.* 事件不带工具名；若上游补字段则直接采用，否则由
  // session.message.content.updated 触发的消息快照补齐（UI 层合并）。
  return readString(data['name']) ?? readString(data['tool']) ?? ''
}

function readToolOutput(content: unknown): string | undefined {
  if (!Array.isArray(content)) {
    return undefined
  }
  const texts: string[] = []
  for (const item of content) {
    const record = asRecord(item)
    if (record?.['type'] !== 'text') {
      continue
    }
    const text = readString(record['text'])
    if (text !== null) {
      texts.push(text)
    }
  }
  return texts.length > 0 ? texts.join('\n') : undefined
}

function readErrorMessage(value: unknown): string | undefined {
  const record = asRecord(value)
  return record === null ? undefined : readString(record['message']) ?? undefined
}

function readPermissionSource(value: unknown): PermissionRequestSource | undefined {
  const record = asRecord(value)
  if (record === null || record['type'] !== 'tool') {
    return undefined
  }
  const messageID = readString(record['messageID'])
  const id = readString(record['id'])
  if (messageID === null || id === null) {
    return undefined
  }
  return { type: 'tool', messageID, id }
}

/** 引擎 TokenUsageInfo（cache.read/write）→ TokenUsageView（cacheRead/cacheWrite）。 */
function readTokenUsage(value: unknown): TokenUsageView | undefined {
  const record = asRecord(value)
  if (record === null) {
    return undefined
  }
  const input = readNumber(record['input'])
  const output = readNumber(record['output'])
  const reasoning = readNumber(record['reasoning'])
  const cache = asRecord(record['cache'])
  const cacheRead = cache === null ? null : readNumber(cache['read'])
  const cacheWrite = cache === null ? null : readNumber(cache['write'])
  if (
    input === null ||
    output === null ||
    reasoning === null ||
    cacheRead === null ||
    cacheWrite === null
  ) {
    return undefined
  }
  return { input, output, reasoning, cacheRead, cacheWrite }
}

/** 引擎 ModelRef → 共享模型引用（会话切换事件）。 */
function readModelRef(value: unknown): { providerID: string; id: string } | undefined {
  const record = asRecord(value)
  if (record === null) {
    return undefined
  }
  const providerID = readString(record['providerID'])
  const id = readString(record['id'])
  if (providerID === null || id === null) {
    return undefined
  }
  return { providerID, id }
}

function readDecision(value: unknown): PermissionDecision | null {
  return value === 'once' || value === 'always' || value === 'reject' ? value : null
}

function readSessionRunStatus(value: unknown): SessionRunStatus | null {
  const status = asRecord(value)
  const type = status === null ? null : status['type']
  return type === 'idle' || type === 'busy' || type === 'retry' ? type : null
}

function readOutcome(kind: 'succeeded' | 'failed' | 'interrupted'): MessageOutcome {
  return kind
}

/**
 * 原始引擎事件 → 规范化 ChatEvent。
 * @returns ChatEvent；已知未消费/未知/非法载荷返回 null（绝不抛出）。
 */
export function toChatEvent(raw: unknown): ChatEvent | null {
  try {
    const envelope = asRecord(raw)
    if (envelope === null) {
      return null
    }
    const type = envelope['type']
    if (typeof type !== 'string') {
      return null
    }

    switch (type) {
      case 'session.text.delta': {
        const scoped = readMessageScoped(envelope)
        const ordinal = readNumber(scoped?.data['ordinal'])
        const delta = readString(scoped?.data['delta'])
        if (scoped === null || ordinal === null || delta === null) {
          return null
        }
        return {
          type: 'text.delta',
          sessionID: scoped.sessionID,
          messageID: scoped.messageID,
          ordinal,
          delta
        }
      }

      case 'session.reasoning.delta': {
        const scoped = readMessageScoped(envelope)
        const ordinal = readNumber(scoped?.data['ordinal'])
        const delta = readString(scoped?.data['delta'])
        if (scoped === null || ordinal === null || delta === null) {
          return null
        }
        return {
          type: 'reasoning.delta',
          sessionID: scoped.sessionID,
          messageID: scoped.messageID,
          ordinal,
          delta
        }
      }

      case 'session.tool.called': {
        const scoped = readMessageScoped(envelope)
        const toolID = readString(scoped?.data['id'])
        if (scoped === null || toolID === null) {
          return null
        }
        return {
          type: 'tool',
          sessionID: scoped.sessionID,
          messageID: scoped.messageID,
          toolID,
          name: readToolName(scoped.data),
          phase: 'called',
          input: scoped.data['input']
        }
      }

      case 'session.tool.progress': {
        const scoped = readMessageScoped(envelope)
        const toolID = readString(scoped?.data['id'])
        if (scoped === null || toolID === null) {
          return null
        }
        return {
          type: 'tool',
          sessionID: scoped.sessionID,
          messageID: scoped.messageID,
          toolID,
          name: readToolName(scoped.data),
          phase: 'progress'
        }
      }

      case 'session.tool.success': {
        const scoped = readMessageScoped(envelope)
        const toolID = readString(scoped?.data['id'])
        if (scoped === null || toolID === null) {
          return null
        }
        return {
          type: 'tool',
          sessionID: scoped.sessionID,
          messageID: scoped.messageID,
          toolID,
          name: readToolName(scoped.data),
          phase: 'success',
          input: scoped.data['input'],
          output: readToolOutput(scoped.data['content'])
        }
      }

      case 'session.tool.failed': {
        const scoped = readMessageScoped(envelope)
        const toolID = readString(scoped?.data['id'])
        if (scoped === null || toolID === null) {
          return null
        }
        return {
          type: 'tool',
          sessionID: scoped.sessionID,
          messageID: scoped.messageID,
          toolID,
          name: readToolName(scoped.data),
          phase: 'failed',
          input: scoped.data['input'],
          error: readErrorMessage(scoped.data['error'])
        }
      }

      case 'session.step.started':
      case 'session.step.streamed':
      case 'session.step.ended':
      case 'session.step.failed': {
        const scoped = readMessageScoped(envelope)
        if (scoped === null) {
          return null
        }
        const phase =
          type === 'session.step.started'
            ? 'started'
            : type === 'session.step.streamed'
              ? 'streamed'
              : type === 'session.step.ended'
                ? 'ended'
                : 'failed'
        if (type !== 'session.step.ended') {
          return {
            type: 'step',
            sessionID: scoped.sessionID,
            messageID: scoped.messageID,
            phase
          }
        }
        // 003：step.ended 携带即时 cost/tokens（data-model §StepEvent.cost/tokens）
        const cost = readNumber(scoped.data['cost'])
        const tokens = readTokenUsage(scoped.data['tokens'])
        return {
          type: 'step',
          sessionID: scoped.sessionID,
          messageID: scoped.messageID,
          phase,
          ...(cost !== null ? { cost } : {}),
          ...(tokens !== undefined ? { tokens } : {})
        }
      }

      case 'session.usage.updated': {
        const scoped = readSessionScoped(envelope)
        if (scoped === null) {
          return null
        }
        const cost = readNumber(scoped.data['cost'])
        const tokens = readTokenUsage(scoped.data['tokens'])
        if (cost === null || tokens === undefined) {
          return null
        }
        return { type: 'usage', sessionID: scoped.sessionID, cost, tokens }
      }

      case 'session.model.selected': {
        const scoped = readSessionScoped(envelope)
        if (scoped === null) {
          return null
        }
        const model = readModelRef(scoped.data['model'])
        if (model === undefined) {
          return null
        }
        return { type: 'session', sessionID: scoped.sessionID, kind: 'model', model }
      }

      case 'session.agent.selected': {
        const scoped = readSessionScoped(envelope)
        if (scoped === null) {
          return null
        }
        const agent = readString(scoped.data['agent'])
        if (agent === null) {
          return null
        }
        return { type: 'session', sessionID: scoped.sessionID, kind: 'agent', agent }
      }

      case 'session.created': {
        const scoped = readSessionScoped(envelope)
        if (scoped === null) {
          return null
        }
        return {
          type: 'session',
          sessionID: scoped.sessionID,
          kind: 'created',
          title: readString(scoped.data['title']) ?? undefined
        }
      }

      case 'session.renamed': {
        const scoped = readSessionScoped(envelope)
        if (scoped === null) {
          return null
        }
        return {
          type: 'session',
          sessionID: scoped.sessionID,
          kind: 'renamed',
          title: readString(scoped.data['title']) ?? undefined
        }
      }

      case 'session.archived':
      case 'session.unarchived':
      case 'session.deleted': {
        const scoped = readSessionScoped(envelope)
        if (scoped === null) {
          return null
        }
        const kind =
          type === 'session.archived'
            ? 'archived'
            : type === 'session.unarchived'
              ? 'unarchived'
              : 'deleted'
        return { type: 'session', sessionID: scoped.sessionID, kind }
      }

      case 'session.status': {
        const scoped = readSessionScoped(envelope)
        const status = readSessionRunStatus(scoped?.data['status'])
        if (scoped === null || status === null) {
          return null
        }
        return { type: 'session', sessionID: scoped.sessionID, kind: 'status', status }
      }

      case 'session.execution.started': {
        const scoped = readSessionScoped(envelope)
        if (scoped === null) {
          return null
        }
        return { type: 'session', sessionID: scoped.sessionID, kind: 'execution' }
      }

      case 'session.execution.succeeded': {
        const scoped = readSessionScoped(envelope)
        if (scoped === null) {
          return null
        }
        return {
          type: 'session',
          sessionID: scoped.sessionID,
          kind: 'execution',
          outcome: readOutcome('succeeded')
        }
      }

      case 'session.execution.failed': {
        const scoped = readSessionScoped(envelope)
        if (scoped === null) {
          return null
        }
        return {
          type: 'session',
          sessionID: scoped.sessionID,
          kind: 'execution',
          outcome: readOutcome('failed'),
          error: readErrorMessage(scoped.data['error'])
        }
      }

      case 'session.execution.interrupted': {
        const scoped = readSessionScoped(envelope)
        if (scoped === null) {
          return null
        }
        return {
          type: 'session',
          sessionID: scoped.sessionID,
          kind: 'execution',
          outcome: readOutcome('interrupted')
        }
      }

      case 'session.idle': {
        const scoped = readSessionScoped(envelope)
        if (scoped === null) {
          return null
        }
        return { type: 'session', sessionID: scoped.sessionID, kind: 'idle' }
      }

      case 'permission.asked': {
        const data = asRecord(envelope['data'])
        if (data === null) {
          return null
        }
        const id = readString(data['id'])
        const sessionID = readString(data['sessionID'])
        const action = readString(data['action'])
        const resources = readStringArray(data['resources'])
        if (id === null || sessionID === null || action === null || resources === null) {
          return null
        }
        const directory = readDirectory(envelope)
        return {
          type: 'permission',
          sessionID,
          ...(directory === undefined ? {} : { directory }),
          kind: 'asked',
          request: {
            id,
            sessionID,
            action,
            resources,
            message: readString(data['message']) ?? undefined,
            source: readPermissionSource(data['source']),
            createdAt: readNumber(envelope['created']) ?? 0
          }
        }
      }

      case 'permission.replied': {
        const data = asRecord(envelope['data'])
        if (data === null) {
          return null
        }
        const sessionID = readString(data['sessionID'])
        const requestID = readString(data['requestID'])
        const decision = readDecision(data['reply'])
        if (sessionID === null || requestID === null || decision === null) {
          return null
        }
        const directory = readDirectory(envelope)
        return {
          type: 'permission',
          sessionID,
          ...(directory === undefined ? {} : { directory }),
          kind: 'replied',
          requestID,
          decision
        }
      }

      case 'session.message.content.updated': {
        const scoped = readSessionScoped(envelope)
        if (scoped === null) {
          return null
        }
        const messageID = readString(scoped.data['messageID'])
        if (messageID === null) {
          return null
        }
        return { type: 'message.updated', sessionID: scoped.sessionID, messageID }
      }

      default:
        // 已知但未消费（server.connected/models-dev.refreshed/session.viewed 等）
        // 与未知类型同样静默丢弃；main 事件桥负责未知类型诊断日志（FR-032）。
        return null
    }
  } catch {
    // 防御性兜底：映射异常不得中断订阅循环。
    return null
  }
}
