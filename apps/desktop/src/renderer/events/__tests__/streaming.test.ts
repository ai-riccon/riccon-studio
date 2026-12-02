import { describe, expect, it } from 'vitest'
import type { ChatEvent, ChatSnapshotView, MessageView, SessionView } from '@riccon/shared'
import {
  applyChatEvent,
  createInitialChatState,
  hydrateSnapshot,
  overlayToMessage,
  type ChatState
} from '../apply'

/**
 * T023 流式归并与终态收敛：
 * - tool 事件 name 空串占位 → message.updated 触发快照刷新 → 完整工具名
 * - execution.* 终态清覆盖 + 标记刷新（App 装配层调用 chat:refresh）
 * - ordinal 幂等（重复/乱序丢弃）、message.updated 后增量继续可按序追加
 */

function session(overrides: Partial<SessionView> = {}): SessionView {
  return {
    id: 'ses_1',
    projectID: 'prj_1',
    directory: 'D:/ws/a',
    title: '会话',
    archived: false,
    createdAt: 1,
    updatedAt: 2,
    status: 'busy',
    ...overrides
  }
}

function baseState(): ChatState {
  const state = createInitialChatState()
  return {
    ...state,
    activeWorkspacePath: 'D:/ws/a',
    sessionsByWorkspace: { 'D:/ws/a': [session()] },
    activeSessionByWorkspace: { 'D:/ws/a': 'ses_1' },
    windows: {
      ses_1: { items: [], oldestCursor: null, hasMore: false, lastStreamOrdinal: {} }
    },
    connection: { status: 'connected' }
  }
}

function textDelta(ordinal: number, delta: string): ChatEvent {
  return { type: 'text.delta', sessionID: 'ses_1', messageID: 'msg_1', ordinal, delta }
}

describe('streaming convergence', () => {
  it('uses a placeholder tool name until the snapshot arrives via message.updated', () => {
    let state = baseState()
    state = applyChatEvent(state, {
      type: 'tool',
      sessionID: 'ses_1',
      messageID: 'msg_1',
      toolID: 'tool_1',
      name: '',
      phase: 'called',
      input: { command: 'echo hi' }
    })
    expect(state.streaming['msg_1']?.toolParts[0]?.name).toBe('')

    // message.updated：保留覆盖并标记刷新（App 拉 chat:refresh）
    state = applyChatEvent(state, {
      type: 'message.updated',
      sessionID: 'ses_1',
      messageID: 'msg_1'
    })
    expect(state.refreshRequested).toBe(true)
    expect(state.streaming['msg_1']).toBeDefined()

    const message: MessageView = {
      id: 'msg_1',
      role: 'assistant',
      createdAt: 5,
      parts: [
        {
          type: 'tool',
          id: 'tool_1',
          name: 'shell',
          status: 'completed',
          input: { command: 'echo hi' },
          output: 'hi'
        }
      ]
    }
    const snapshot: ChatSnapshotView = {
      workspacePath: 'D:/ws/a',
      sessions: { items: [session({ status: 'idle' })], cursor: null },
      activeSession: {
        session: session({ status: 'idle' }),
        messages: { items: [message], cursor: null, hasMore: false },
        pendingPermissions: []
      },
      pendingPermissionCounts: {},
      connection: { status: 'connected' }
    }
    state = hydrateSnapshot(state, snapshot)

    expect(state.windows['ses_1']?.items[0]?.parts[0]).toMatchObject({
      type: 'tool',
      name: 'shell',
      output: 'hi'
    })
    expect(state.streaming['msg_1']).toBeUndefined()
    expect(state.refreshRequested).toBe(false)
  })

  it('converges execution terminals: clears overlays, marks refresh, preserves stream ordinals', () => {
    let state = baseState()
    state = applyChatEvent(state, textDelta(1, 'a'))
    state = applyChatEvent(state, textDelta(2, 'b'))
    expect(state.windows['ses_1']?.lastStreamOrdinal['msg_1']).toBe(2)

    state = applyChatEvent(state, {
      type: 'session',
      sessionID: 'ses_1',
      kind: 'execution',
      outcome: 'interrupted'
    })

    expect(state.streaming['msg_1']).toBeUndefined()
    expect(state.windows['ses_1']?.lastStreamOrdinal['msg_1']).toBe(2)
    expect(state.sessionsByWorkspace['D:/ws/a']?.[0]?.status).toBe('idle')
    expect(state.refreshRequested).toBe(true)
  })

  it('drops duplicate/out-of-order deltas but accepts later ordinals after message.updated', () => {
    let state = baseState()
    state = applyChatEvent(state, textDelta(2, 'b'))
    state = applyChatEvent(state, textDelta(1, 'a'))
    expect(state.streaming['msg_1']?.text).toBe('b')

    state = applyChatEvent(state, { type: 'message.updated', sessionID: 'ses_1', messageID: 'msg_1' })
    state = applyChatEvent(state, textDelta(3, 'c'))
    expect(state.streaming['msg_1']?.text).toBe('bc')
    expect(state.streaming['msg_1']?.lastTextOrdinal).toBe(3)
  })

  it('tool state machine transitions are idempotent across updates', () => {
    let state = baseState()
    const phases = ['called', 'progress', 'success'] as const
    for (const phase of phases) {
      state = applyChatEvent(state, {
        type: 'tool',
        sessionID: 'ses_1',
        messageID: 'msg_1',
        toolID: 'tool_1',
        name: '',
        phase,
        ...(phase === 'success' ? { output: 'done' } : {})
      })
    }
    expect(state.streaming['msg_1']?.toolParts[0]).toMatchObject({
      status: 'completed',
      output: 'done'
    })
  })

  it('tracks step phases and exposes them on the streamed message (T051 / FR-009)', () => {
    let state = baseState()
    const phases = ['started', 'streamed', 'ended', 'failed'] as const
    for (const phase of phases) {
      state = applyChatEvent(state, {
        type: 'step',
        sessionID: 'ses_1',
        messageID: 'msg_1',
        phase
      })
      expect(state.streaming['msg_1']?.stepPhase).toBe(phase)
    }

    const view = overlayToMessage(state.streaming['msg_1']!)
    expect(view.stepPhase).toBe('failed')
    expect(view).toMatchObject({ id: 'msg_1', role: 'assistant', pending: true })
  })
})
