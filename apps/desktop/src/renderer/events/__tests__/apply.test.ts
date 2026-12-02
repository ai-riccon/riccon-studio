import { describe, expect, it } from 'vitest'
import type {
  ChatEvent,
  ChatSnapshotView,
  MessageView,
  SessionView
} from '@riccon/shared'
import {
  applyChatEvent,
  createInitialChatState,
  hydrateSnapshot,
  type ChatState
} from '../apply'

/**
 * T014 事件归并纯函数（data-model.md §SessionMessagesWindow / §ChatEvent）：
 * 幂等 ordinal、tool 状态机、会话生命周期、execution 终态、权限计数、快照水合。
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
    status: 'idle',
    ...overrides
  }
}

function baseState(): ChatState {
  const state = createInitialChatState()
  return {
    ...state,
    workspaces: [{ path: 'D:/ws/a', name: 'a', lastOpenedAt: '2026-12-02T00:00:00.000Z' }],
    activeWorkspacePath: 'D:/ws/a',
    sessionsByWorkspace: { 'D:/ws/a': [session()] },
    activeSessionByWorkspace: { 'D:/ws/a': 'ses_1' },
    windows: {
      ses_1: { items: [], oldestCursor: null, hasMore: false, lastStreamOrdinal: {} }
    },
    connection: { status: 'connected' }
  }
}

function textDelta(ordinal: number, delta: string, sessionID = 'ses_1', messageID = 'msg_1'): ChatEvent {
  return { type: 'text.delta', sessionID, messageID, ordinal, delta }
}

describe('applyChatEvent — streaming deltas', () => {
  it('appends text deltas and drops duplicate/out-of-order ordinals', () => {
    let state = baseState()
    state = applyChatEvent(state, textDelta(1, '你'))
    state = applyChatEvent(state, textDelta(2, '好'))

    const duplicate = applyChatEvent(state, textDelta(2, 'X'))
    expect(duplicate).toBe(state)
    const stale = applyChatEvent(state, textDelta(1, 'Y'))
    expect(stale).toBe(state)

    expect(state.streaming['msg_1']?.text).toBe('你好')
    expect(state.streaming['msg_1']?.lastTextOrdinal).toBe(2)
    expect(state.windows['ses_1']?.lastStreamOrdinal['msg_1']).toBe(2)
  })

  it('tracks reasoning ordinals independently from text ordinals', () => {
    let state = baseState()
    state = applyChatEvent(state, textDelta(5, 'text'))
    state = applyChatEvent(state, {
      type: 'reasoning.delta',
      sessionID: 'ses_1',
      messageID: 'msg_1',
      ordinal: 1,
      delta: 'think'
    })
    expect(state.streaming['msg_1']?.reasoning).toBe('think')
    expect(state.streaming['msg_1']?.text).toBe('text')
  })

  it('records step phases for visible step status (T051)', () => {
    const state = applyChatEvent(baseState(), {
      type: 'step',
      sessionID: 'ses_1',
      messageID: 'msg_1',
      phase: 'started'
    })
    expect(state.streaming['msg_1']?.stepPhase).toBe('started')
  })
})

describe('applyChatEvent — tool state machine', () => {
  it('transitions called → progress → success and preserves input/name', () => {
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
    expect(state.streaming['msg_1']?.toolParts[0]).toMatchObject({
      id: 'tool_1',
      status: 'streaming',
      name: '',
      input: { command: 'echo hi' }
    })

    state = applyChatEvent(state, {
      type: 'tool',
      sessionID: 'ses_1',
      messageID: 'msg_1',
      toolID: 'tool_1',
      name: '',
      phase: 'progress'
    })
    expect(state.streaming['msg_1']?.toolParts[0]?.status).toBe('running')

    state = applyChatEvent(state, {
      type: 'tool',
      sessionID: 'ses_1',
      messageID: 'msg_1',
      toolID: 'tool_1',
      name: 'shell',
      phase: 'success',
      output: 'hi'
    })
    expect(state.streaming['msg_1']?.toolParts[0]).toMatchObject({
      status: 'completed',
      name: 'shell',
      output: 'hi',
      input: { command: 'echo hi' }
    })
  })

  it('marks failed tools with the error and supports multiple tools', () => {
    let state = baseState()
    state = applyChatEvent(state, {
      type: 'tool',
      sessionID: 'ses_1',
      messageID: 'msg_1',
      toolID: 'tool_1',
      name: 'shell',
      phase: 'called',
      input: {}
    })
    state = applyChatEvent(state, {
      type: 'tool',
      sessionID: 'ses_1',
      messageID: 'msg_1',
      toolID: 'tool_2',
      name: 'edit',
      phase: 'failed',
      error: 'boom'
    })
    expect(state.streaming['msg_1']?.toolParts).toHaveLength(2)
    expect(state.streaming['msg_1']?.toolParts[1]).toMatchObject({ status: 'error', error: 'boom' })
  })
})

describe('applyChatEvent — session lifecycle', () => {
  it('updates title/archived/status in place', () => {
    let state = baseState()
    state = applyChatEvent(state, { type: 'session', sessionID: 'ses_1', kind: 'renamed', title: '改名' })
    state = applyChatEvent(state, { type: 'session', sessionID: 'ses_1', kind: 'archived' })
    state = applyChatEvent(state, { type: 'session', sessionID: 'ses_1', kind: 'status', status: 'busy' })

    const updated = state.sessionsByWorkspace['D:/ws/a']?.[0]
    expect(updated).toMatchObject({ title: '改名', archived: true, status: 'busy' })

    state = applyChatEvent(state, { type: 'session', sessionID: 'ses_1', kind: 'unarchived' })
    expect(state.sessionsByWorkspace['D:/ws/a']?.[0]?.archived).toBe(false)
  })

  it('removes deleted sessions and clears the active selection', () => {
    const state = applyChatEvent(baseState(), {
      type: 'session',
      sessionID: 'ses_1',
      kind: 'deleted'
    })
    expect(state.sessionsByWorkspace['D:/ws/a']).toEqual([])
    expect(state.activeSessionByWorkspace['D:/ws/a']).toBeNull()
  })

  it('converges execution terminals to idle and clears overlays', () => {
    let state = baseState()
    state = applyChatEvent(state, textDelta(1, 'partial'))
    expect(state.streaming['msg_1']).toBeDefined()

    state = applyChatEvent(state, {
      type: 'session',
      sessionID: 'ses_1',
      kind: 'execution',
      outcome: 'succeeded'
    })

    expect(state.sessionsByWorkspace['D:/ws/a']?.[0]?.status).toBe('idle')
    expect(state.streaming['msg_1']).toBeUndefined()
    expect(state.refreshRequested).toBe(true)
  })

  it('marks execution.started as busy without clearing overlays', () => {
    let state = baseState()
    state = applyChatEvent(state, textDelta(1, 'partial'))
    state = applyChatEvent(state, { type: 'session', sessionID: 'ses_1', kind: 'execution' })
    expect(state.sessionsByWorkspace['D:/ws/a']?.[0]?.status).toBe('busy')
    expect(state.streaming['msg_1']).toBeDefined()
  })
})

describe('applyChatEvent — permissions and message updates', () => {
  const asked = (
    id: string,
    sessionID: string,
    directory: string | undefined
  ): ChatEvent => ({
    type: 'permission',
    sessionID,
    kind: 'asked',
    ...(directory !== undefined ? { directory } : {}),
    request: { id, sessionID, action: 'shell', resources: ['echo'], createdAt: 0 }
  })

  it('upserts pending requests and tracks session/workspace counts', () => {
    let state = baseState()
    state = applyChatEvent(state, asked('per_1', 'ses_1', 'D:/ws/a'))
    state = applyChatEvent(state, asked('per_2', 'ses_2', 'D:/ws/b'))
    state = applyChatEvent(state, asked('per_1', 'ses_1', 'D:/ws/a'))

    expect(state.pendingPermissions).toHaveLength(2)
    expect(state.permissionCountBySession).toEqual({ ses_1: 1, ses_2: 1 })
    expect(state.permissionCountByWorkspace).toEqual({ 'D:/ws/a': 1, 'D:/ws/b': 1 })

    state = applyChatEvent(state, {
      type: 'permission',
      sessionID: 'ses_1',
      kind: 'replied',
      requestID: 'per_1',
      decision: 'once'
    })
    expect(state.pendingPermissions.map((entry) => entry.request.id)).toEqual(['per_2'])
    expect(state.permissionCountBySession).toEqual({ ses_2: 1 })
    expect(state.permissionCountByWorkspace).toEqual({ 'D:/ws/b': 1 })
  })

  it('keeps streaming overlays and requests a snapshot refresh on message.updated (T023)', () => {
    let state = baseState()
    state = applyChatEvent(state, textDelta(1, 'partial'))
    state = applyChatEvent(state, { type: 'message.updated', sessionID: 'ses_1', messageID: 'msg_1' })
    // 覆盖保留至 chat:refresh 水合（避免内容闪空）；由装配层触发刷新替换为完整消息
    expect(state.streaming['msg_1']?.text).toBe('partial')
    expect(state.refreshRequested).toBe(true)
  })
})

describe('hydrateSnapshot', () => {
  it('replaces workspaces/sessions/window/permissions/connection from a snapshot', () => {
    let state = baseState()
    state = applyChatEvent(state, textDelta(1, 'stale overlay'))

    const message: MessageView = {
      id: 'msg_snapshot',
      role: 'assistant',
      createdAt: 7,
      parts: [{ type: 'text', text: 'snapshot' }]
    }
    const snapshot: ChatSnapshotView = {
      workspacePath: 'D:/ws/a',
      sessions: {
        items: [session({ title: '快照会话', status: 'busy' })],
        cursor: null
      },
      activeSession: {
        session: session({ title: '快照会话', status: 'busy' }),
        messages: { items: [message], cursor: 'c_older', hasMore: true },
        pendingPermissions: [
          { id: 'per_1', sessionID: 'ses_1', action: 'shell', resources: ['echo'], createdAt: 0 }
        ]
      },
      pendingPermissionCounts: { ses_1: 2 },
      connection: { status: 'reconnecting', attempt: 2 }
    }

    const hydrated = hydrateSnapshot(state, snapshot)
    expect(hydrated.sessionsByWorkspace['D:/ws/a']?.[0]?.title).toBe('快照会话')
    expect(hydrated.windows['ses_1']).toEqual({
      items: [message],
      oldestCursor: 'c_older',
      hasMore: true,
      lastStreamOrdinal: { msg_1: 1 }
    })
    expect(hydrated.streaming['msg_1']).toBeUndefined()
    expect(hydrated.pendingPermissions).toHaveLength(1)
    expect(hydrated.permissionCountBySession).toEqual({ ses_1: 2 })
    expect(hydrated.permissionCountByWorkspace['D:/ws/a']).toBe(2)
    expect(hydrated.connection).toEqual({ status: 'reconnecting', attempt: 2 })
    expect(hydrated.refreshRequested).toBe(false)
  })
})
