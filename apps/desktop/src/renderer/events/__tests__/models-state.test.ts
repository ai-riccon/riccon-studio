import { describe, expect, it } from 'vitest'
import type { ChatEventBatch, SessionView, TokenUsageView } from '@riccon/shared'
import { overlayToMessage } from '../apply'
import { createChatStore } from '../store'

/**
 * 003 T013：renderer 状态扩展
 * - usage 事件覆盖会话累计（非本地累加）
 * - step.ended cost/tokens 累加到流式消息（overlayToMessage 透出）
 * - session kind=model/agent 更新会话快照字段
 * - defaultModel 镜像与 models:invalidate 信号
 * - 会话删除清理用量；快照水合不丢事件用量
 */

function tokens(input: number, output = 0): TokenUsageView {
  return { input, output, reasoning: 0, cacheRead: 0, cacheWrite: 0 }
}

function session(overrides: Partial<SessionView> = {}): SessionView {
  return {
    id: 'ses_1',
    projectID: 'prj_1',
    directory: 'D:/ws/a',
    title: '会话',
    archived: false,
    createdAt: 1,
    updatedAt: 2,
    status: 'idle',
    ...overrides
  }
}

function batch(seq: number, events: ChatEventBatch['events']): ChatEventBatch {
  return { seq, events }
}

describe('003 renderer state — usage events', () => {
  it('overrides session usage from session.usage.updated (not accumulating)', () => {
    const store = createChatStore()
    store.applyBatch(
      batch(1, [{ type: 'usage', sessionID: 'ses_1', cost: 0.1, tokens: tokens(10) }])
    )
    expect(store.getState().sessionUsage['ses_1']).toEqual({
      cost: 0.1,
      tokens: tokens(10)
    })

    store.applyBatch(
      batch(2, [{ type: 'usage', sessionID: 'ses_1', cost: 0.3, tokens: tokens(25, 5) }])
    )
    expect(store.getState().sessionUsage['ses_1']).toEqual({
      cost: 0.3,
      tokens: tokens(25, 5)
    })
  })

  it('accumulates step cost/tokens on the streaming message and exposes them via overlayToMessage', () => {
    const store = createChatStore()
    store.applyBatch(
      batch(1, [{ type: 'step', sessionID: 'ses_1', messageID: 'msg_1', phase: 'started' }])
    )
    store.applyBatch(
      batch(2, [
        {
          type: 'step',
          sessionID: 'ses_1',
          messageID: 'msg_1',
          phase: 'ended',
          cost: 0.2,
          tokens: tokens(3, 1)
        }
      ])
    )
    store.applyBatch(
      batch(3, [{ type: 'step', sessionID: 'ses_1', messageID: 'msg_1', phase: 'started' }])
    )
    store.applyBatch(
      batch(4, [
        {
          type: 'step',
          sessionID: 'ses_1',
          messageID: 'msg_1',
          phase: 'ended',
          cost: 0.1,
          tokens: tokens(1, 2)
        }
      ])
    )

    const overlay = store.getState().streaming['msg_1']
    expect(overlay?.cost).toBeCloseTo(0.3)
    expect(overlay?.tokens).toEqual({ ...tokens(4, 3) })

    const message = overlayToMessage(overlay!)
    expect(message.cost).toBeCloseTo(0.3)
    expect(message.tokens).toEqual(tokens(4, 3))
    expect(message.pending).toBe(true)
  })

  it('clears session usage when the session is deleted', () => {
    const store = createChatStore()
    store.applyBatch(
      batch(1, [{ type: 'usage', sessionID: 'ses_1', cost: 0.1, tokens: tokens(1) }])
    )
    store.applyBatch(batch(2, [{ type: 'session', sessionID: 'ses_1', kind: 'deleted' }]))
    expect(store.getState().sessionUsage['ses_1']).toBeUndefined()
  })
})

describe('003 renderer state — session model/agent switches', () => {
  it('updates the session snapshot from session kind=model/agent events', () => {
    const store = createChatStore()
    store.mergeSessions('D:/ws/a', [session()])
    store.applyBatch(
      batch(1, [
        {
          type: 'session',
          sessionID: 'ses_1',
          kind: 'model',
          model: { providerID: 'riccon-mock', id: 'echo' }
        },
        { type: 'session', sessionID: 'ses_1', kind: 'agent', agent: 'build' }
      ])
    )

    const updated = store.getState().sessionsByWorkspace['D:/ws/a']?.[0]
    expect(updated?.model).toEqual({ providerID: 'riccon-mock', id: 'echo' })
    expect(updated?.agent).toBe('build')
  })

  it('ignores switch events without payload and unknown sessions', () => {
    const store = createChatStore()
    store.mergeSessions('D:/ws/a', [session()])
    store.applyBatch(
      batch(1, [
        { type: 'session', sessionID: 'ses_1', kind: 'model' },
        { type: 'session', sessionID: 'ses_missing', kind: 'agent', agent: 'build' }
      ])
    )
    const unchanged = store.getState().sessionsByWorkspace['D:/ws/a']?.[0]
    expect(unchanged?.model).toBeUndefined()
    expect(unchanged?.agent).toBeUndefined()
  })
})

describe('003 renderer state — default model and invalidate signal', () => {
  it('mirrors the settings default model and clears it', () => {
    const store = createChatStore()
    expect(store.getState().defaultModel).toBeNull()
    store.setDefaultModel({ providerID: 'p', id: 'm1' })
    expect(store.getState().defaultModel).toEqual({ providerID: 'p', id: 'm1' })
    store.setDefaultModel(null)
    expect(store.getState().defaultModel).toBeNull()
  })

  it('increments the models invalidate signal per event', () => {
    const store = createChatStore()
    expect(store.getState().modelsInvalidatedAt).toBe(0)
    store.markModelsInvalidated()
    store.markModelsInvalidated()
    expect(store.getState().modelsInvalidatedAt).toBe(2)
  })

  it('preserves event usage across snapshot hydration', () => {
    const store = createChatStore()
    store.applyBatch(
      batch(1, [{ type: 'usage', sessionID: 'ses_1', cost: 0.5, tokens: tokens(7) }])
    )
    store.hydrate({
      workspacePath: 'D:/ws/a',
      sessions: {
        items: [session({ model: { providerID: 'p', id: 'm1' } })],
        cursor: null
      },
      activeSession: {
        session: session({ model: { providerID: 'p', id: 'm1' } }),
        messages: { items: [], cursor: null, hasMore: false },
        pendingPermissions: []
      },
      pendingPermissionCounts: {},
      connection: { status: 'connected' }
    })
    expect(store.getState().sessionUsage['ses_1']).toEqual({ cost: 0.5, tokens: tokens(7) })
    expect(store.getState().sessionsByWorkspace['D:/ws/a']?.[0]?.model).toEqual({
      providerID: 'p',
      id: 'm1'
    })
  })
})
