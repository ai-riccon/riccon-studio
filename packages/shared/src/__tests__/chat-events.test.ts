import { describe, expect, it } from 'vitest'
import { toChatEvent } from '../chat-events'

/**
 * T005 事件映射纯函数（data-model.md §ChatEvent、§MessageView）：
 * - 已知事件 → ChatEvent（text/reasoning/tool/step/session/permission/message.updated）
 * - 已知但未消费事件静默（null）
 * - 未知类型 / 非法载荷 / 任意异常输入 → null，绝不抛出（FR-032）
 * 原始形状取自 @opencode/client 2.4.3 生成类型（session.* / permission.*）。
 */

function raw(type: string, data: unknown, extra: Record<string, unknown> = {}): unknown {
  return { id: 'evt_1', created: 1700000000000, type, data, ...extra }
}

describe('toChatEvent — streaming deltas', () => {
  it('maps session.text.delta', () => {
    const event = toChatEvent(
      raw('session.text.delta', {
        sessionID: 'ses_1',
        assistantMessageID: 'msg_1',
        ordinal: 3,
        delta: '你好'
      })
    )
    expect(event).toEqual({
      type: 'text.delta',
      sessionID: 'ses_1',
      messageID: 'msg_1',
      ordinal: 3,
      delta: '你好'
    })
  })

  it('maps session.reasoning.delta', () => {
    const event = toChatEvent(
      raw('session.reasoning.delta', {
        sessionID: 'ses_1',
        assistantMessageID: 'msg_1',
        ordinal: 2,
        delta: 'thinking'
      })
    )
    expect(event).toEqual({
      type: 'reasoning.delta',
      sessionID: 'ses_1',
      messageID: 'msg_1',
      ordinal: 2,
      delta: 'thinking'
    })
  })
})

describe('toChatEvent — tool state machine', () => {
  it('maps session.tool.called (name falls back when engine omits it)', () => {
    const event = toChatEvent(
      raw('session.tool.called', {
        sessionID: 'ses_1',
        assistantMessageID: 'msg_1',
        id: 'tool_1',
        input: { command: 'echo hi' },
        executed: false
      })
    )
    expect(event).toMatchObject({
      type: 'tool',
      sessionID: 'ses_1',
      messageID: 'msg_1',
      toolID: 'tool_1',
      phase: 'called',
      name: '',
      input: { command: 'echo hi' }
    })
  })

  it('maps session.tool.called with an explicit name when present', () => {
    const event = toChatEvent(
      raw('session.tool.called', {
        sessionID: 'ses_1',
        assistantMessageID: 'msg_1',
        id: 'tool_1',
        name: 'shell',
        input: {}
      })
    )
    expect(event).toMatchObject({ type: 'tool', name: 'shell', phase: 'called' })
  })

  it('maps session.tool.progress', () => {
    const event = toChatEvent(
      raw('session.tool.progress', {
        sessionID: 'ses_1',
        assistantMessageID: 'msg_1',
        id: 'tool_1',
        metadata: { lines: 3 }
      })
    )
    expect(event).toMatchObject({ type: 'tool', phase: 'progress', toolID: 'tool_1' })
  })

  it('maps session.tool.success and extracts text output', () => {
    const event = toChatEvent(
      raw('session.tool.success', {
        sessionID: 'ses_1',
        assistantMessageID: 'msg_1',
        id: 'tool_1',
        content: [
          { type: 'text', text: 'done' },
          { type: 'file', uri: 'file:///tmp/x', mime: 'text/plain' }
        ],
        executed: true
      })
    )
    expect(event).toMatchObject({ type: 'tool', phase: 'success', output: 'done' })
  })

  it('maps session.tool.failed with the engine error message', () => {
    const event = toChatEvent(
      raw('session.tool.failed', {
        sessionID: 'ses_1',
        assistantMessageID: 'msg_1',
        id: 'tool_1',
        error: { type: 'tool_error', message: 'command failed' },
        executed: true
      })
    )
    expect(event).toMatchObject({ type: 'tool', phase: 'failed', error: 'command failed' })
  })

  it('ignores fine-grained tool input events (known but unconsumed)', () => {
    expect(
      toChatEvent(
        raw('session.tool.input.delta', {
          sessionID: 'ses_1',
          assistantMessageID: 'msg_1',
          id: 'tool_1',
          delta: '{'
        })
      )
    ).toBeNull()
  })
})

describe('toChatEvent — steps', () => {
  it.each([
    ['session.step.started', 'started'],
    ['session.step.streamed', 'streamed'],
    ['session.step.ended', 'ended'],
    ['session.step.failed', 'failed']
  ] as const)('maps %s → step phase %s', (type, phase) => {
    const event = toChatEvent(
      raw(type, { sessionID: 'ses_1', assistantMessageID: 'msg_1' })
    )
    expect(event).toEqual({
      type: 'step',
      sessionID: 'ses_1',
      messageID: 'msg_1',
      phase
    })
  })

  it('ignores session.step.first-token', () => {
    expect(
      toChatEvent(raw('session.step.first-token', { sessionID: 'ses_1', assistantMessageID: 'msg_1' }))
    ).toBeNull()
  })
})

describe('toChatEvent — session lifecycle and execution terminals', () => {
  it('maps session.created and session.renamed titles', () => {
    expect(
      toChatEvent(raw('session.created', { sessionID: 'ses_1', title: '新会话' }))
    ).toEqual({ type: 'session', sessionID: 'ses_1', kind: 'created', title: '新会话' })

    expect(
      toChatEvent(raw('session.renamed', { sessionID: 'ses_1', title: '改名' }))
    ).toEqual({ type: 'session', sessionID: 'ses_1', kind: 'renamed', title: '改名' })
  })

  it.each([
    ['session.archived', 'archived'],
    ['session.unarchived', 'unarchived'],
    ['session.deleted', 'deleted']
  ] as const)('maps %s → %s', (type, kind) => {
    expect(toChatEvent(raw(type, { sessionID: 'ses_1' }))).toEqual({
      type: 'session',
      sessionID: 'ses_1',
      kind
    })
  })

  it('maps session.status busy/retry/idle', () => {
    expect(
      toChatEvent(raw('session.status', { sessionID: 'ses_1', status: { type: 'busy' } }))
    ).toEqual({ type: 'session', sessionID: 'ses_1', kind: 'status', status: 'busy' })

    expect(
      toChatEvent(
        raw('session.status', {
          sessionID: 'ses_1',
          status: { type: 'retry', attempt: 2, message: 'rate limited', next: 0 }
        })
      )
    ).toEqual({ type: 'session', sessionID: 'ses_1', kind: 'status', status: 'retry' })

    expect(
      toChatEvent(raw('session.status', { sessionID: 'ses_1', status: { type: 'idle' } }))
    ).toEqual({ type: 'session', sessionID: 'ses_1', kind: 'status', status: 'idle' })
  })

  it('maps execution terminals (2.4.3: session.idle never fires)', () => {
    expect(
      toChatEvent(raw('session.execution.started', { sessionID: 'ses_1' }))
    ).toEqual({ type: 'session', sessionID: 'ses_1', kind: 'execution' })

    expect(
      toChatEvent(raw('session.execution.succeeded', { sessionID: 'ses_1' }))
    ).toEqual({ type: 'session', sessionID: 'ses_1', kind: 'execution', outcome: 'succeeded' })

    expect(
      toChatEvent(
        raw('session.execution.failed', {
          sessionID: 'ses_1',
          error: { type: 'api_error', message: 'provider down' }
        })
      )
    ).toEqual({
      type: 'session',
      sessionID: 'ses_1',
      kind: 'execution',
      outcome: 'failed',
      error: 'provider down'
    })

    expect(
      toChatEvent(raw('session.execution.interrupted', { sessionID: 'ses_1', reason: 'user' }))
    ).toEqual({
      type: 'session',
      sessionID: 'ses_1',
      kind: 'execution',
      outcome: 'interrupted'
    })
  })

  it('maps session.idle as a compatibility fallback', () => {
    expect(toChatEvent(raw('session.idle', { sessionID: 'ses_1' }))).toEqual({
      type: 'session',
      sessionID: 'ses_1',
      kind: 'idle'
    })
  })
})

describe('toChatEvent — permissions', () => {
  it('maps permission.asked with directory and request view', () => {
    const event = toChatEvent(
      raw(
        'permission.asked',
        {
          id: 'per_1',
          sessionID: 'ses_1',
          action: 'shell',
          resources: ['echo hi'],
          message: '需要执行命令',
          source: { type: 'tool', messageID: 'msg_1', id: 'tool_1' }
        },
        { location: { directory: 'D:/ws/a' } }
      )
    )
    expect(event).toEqual({
      type: 'permission',
      sessionID: 'ses_1',
      directory: 'D:/ws/a',
      kind: 'asked',
      request: {
        id: 'per_1',
        sessionID: 'ses_1',
        action: 'shell',
        resources: ['echo hi'],
        message: '需要执行命令',
        source: { type: 'tool', messageID: 'msg_1', id: 'tool_1' },
        createdAt: 1700000000000
      }
    })
  })

  it('maps permission.replied with decision', () => {
    const event = toChatEvent(
      raw(
        'permission.replied',
        { sessionID: 'ses_1', requestID: 'per_1', reply: 'always' },
        { location: { directory: 'D:/ws/a' } }
      )
    )
    expect(event).toEqual({
      type: 'permission',
      sessionID: 'ses_1',
      directory: 'D:/ws/a',
      kind: 'replied',
      requestID: 'per_1',
      decision: 'always'
    })
  })

  it('rejects invalid permission payloads', () => {
    expect(
      toChatEvent(raw('permission.asked', { id: 'per_1', sessionID: 'ses_1', action: 'shell' }))
    ).toBeNull()
    expect(
      toChatEvent(
        raw('permission.asked', {
          id: 'per_1',
          sessionID: 'ses_1',
          action: 'shell',
          resources: 'not-an-array'
        })
      )
    ).toBeNull()
    expect(
      toChatEvent(raw('permission.replied', { sessionID: 'ses_1', requestID: 'per_1', reply: 'maybe' }))
    ).toBeNull()
  })
})

describe('toChatEvent — message content updates', () => {
  it('maps session.message.content.updated → message.updated', () => {
    expect(
      toChatEvent(
        raw('session.message.content.updated', {
          sessionID: 'ses_1',
          messageID: 'msg_1',
          content: [{ type: 'text', text: 'full text' }]
        })
      )
    ).toEqual({ type: 'message.updated', sessionID: 'ses_1', messageID: 'msg_1' })
  })
})

describe('toChatEvent — 003 usage / model / agent', () => {
  const tokens = { input: 10, output: 5, reasoning: 2, cache: { read: 3, write: 1 } }

  it('maps session.usage.updated → usage event (会话累计)', () => {
    expect(
      toChatEvent(raw('session.usage.updated', { sessionID: 'ses_1', cost: 0.0123, tokens }))
    ).toEqual({
      type: 'usage',
      sessionID: 'ses_1',
      cost: 0.0123,
      tokens: { input: 10, output: 5, reasoning: 2, cacheRead: 3, cacheWrite: 1 }
    })
  })

  it('returns null for usage events with malformed cost/tokens', () => {
    expect(
      toChatEvent(raw('session.usage.updated', { sessionID: 'ses_1', cost: 'x', tokens }))
    ).toBeNull()
    expect(
      toChatEvent(raw('session.usage.updated', { sessionID: 'ses_1', cost: 0, tokens: { input: 1 } }))
    ).toBeNull()
  })

  it('maps session.model.selected / session.agent.selected to switch events', () => {
    expect(
      toChatEvent(
        raw('session.model.selected', {
          sessionID: 'ses_1',
          model: { providerID: 'p', id: 'm1' },
          previous: { providerID: 'p', id: 'm0' }
        })
      )
    ).toEqual({
      type: 'session',
      sessionID: 'ses_1',
      kind: 'model',
      model: { providerID: 'p', id: 'm1' }
    })
    expect(
      toChatEvent(raw('session.agent.selected', { sessionID: 'ses_1', agent: 'build', previous: 'plan' }))
    ).toEqual({ type: 'session', sessionID: 'ses_1', kind: 'agent', agent: 'build' })

    expect(
      toChatEvent(raw('session.model.selected', { sessionID: 'ses_1', model: { providerID: 'p' } }))
    ).toBeNull()
    expect(toChatEvent(raw('session.agent.selected', { sessionID: 'ses_1' }))).toBeNull()
  })

  it('attaches cost/tokens to session.step.ended only', () => {
    const ended = toChatEvent(
      raw('session.step.ended', {
        sessionID: 'ses_1',
        assistantMessageID: 'msg_1',
        cost: 0.5,
        tokens
      })
    )
    expect(ended).toMatchObject({
      type: 'step',
      phase: 'ended',
      cost: 0.5,
      tokens: { input: 10, output: 5, reasoning: 2, cacheRead: 3, cacheWrite: 1 }
    })

    const started = toChatEvent(
      raw('session.step.started', {
        sessionID: 'ses_1',
        assistantMessageID: 'msg_1',
        cost: 0.5,
        tokens
      })
    )
    expect(started).not.toHaveProperty('cost')
    expect(started).not.toHaveProperty('tokens')
  })
})

describe('toChatEvent — ignore/unknown/invalid', () => {
  it('silently ignores known but unconsumed events', () => {
    expect(toChatEvent(raw('server.connected', {}))).toBeNull()
    expect(toChatEvent(raw('models-dev.refreshed', {}))).toBeNull()
    expect(toChatEvent(raw('session.viewed', { sessionID: 'ses_1', idle: 0 }))).toBeNull()
    expect(toChatEvent(raw('session.synthetic', { sessionID: 'ses_1', text: 'x' }))).toBeNull()
    expect(toChatEvent(raw('session.text.started', { sessionID: 'ses_1' }))).toBeNull()
    expect(toChatEvent(raw('session.compaction.started', { sessionID: 'ses_1' }))).toBeNull()
  })

  it('returns null for unknown event types', () => {
    expect(toChatEvent(raw('future.event.type', { sessionID: 'ses_1' }))).toBeNull()
  })

  it('returns null for malformed envelopes or payloads', () => {
    expect(toChatEvent(null)).toBeNull()
    expect(toChatEvent(undefined)).toBeNull()
    expect(toChatEvent('session.text.delta')).toBeNull()
    expect(toChatEvent({})).toBeNull()
    expect(toChatEvent({ type: 42 })).toBeNull()
    expect(toChatEvent(raw('session.text.delta', null))).toBeNull()
    expect(
      toChatEvent(raw('session.text.delta', { sessionID: 'ses_1', assistantMessageID: 'msg_1' }))
    ).toBeNull()
    expect(
      toChatEvent(
        raw('session.text.delta', {
          sessionID: 'ses_1',
          assistantMessageID: 'msg_1',
          ordinal: '3',
          delta: 'x'
        })
      )
    ).toBeNull()
    expect(
      toChatEvent(
        raw('session.text.delta', {
          sessionID: 'ses_1',
          assistantMessageID: 'msg_1',
          ordinal: 3,
          delta: 42
        })
      )
    ).toBeNull()
    expect(toChatEvent(raw('session.renamed', { title: '无 sessionID' }))).toBeNull()
    expect(toChatEvent(raw('session.status', { sessionID: 'ses_1', status: { type: 'unknown' } }))).toBeNull()
  })

  it('never throws on arbitrary garbage (FR-032)', () => {
    const garbage: unknown[] = [
      Symbol('x'),
      () => undefined,
      [],
      [1, 2, 3],
      new Date(),
      { type: 'session.text.delta', data: { get sessionID(): string { throw new Error('boom') } } },
      new Proxy({}, { get: () => { throw new Error('proxy trap') } })
    ]
    for (const value of garbage) {
      expect(() => toChatEvent(value)).not.toThrow()
      expect(toChatEvent(value)).toBeNull()
    }
  })
})
