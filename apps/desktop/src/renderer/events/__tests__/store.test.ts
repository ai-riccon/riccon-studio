import { describe, expect, it, vi } from 'vitest'
import type { ChatEventBatch, SessionView } from '@riccon/shared'
import { createChatStore } from '../store'
import {
  selectConnection,
  selectPendingPermissions,
  selectSessionMessages,
  selectSessions,
  selectWorkspacePermissionCount
} from '../selectors'

/**
 * T014 收敛 store：seq 断档触发 chat:refresh、execution 终态/重连刷新、订阅通知与选择器。
 */

function batch(seq: number, events: ChatEventBatch['events']): ChatEventBatch {
  return { seq, events }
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

describe('createChatStore — seq and refresh', () => {
  it('accepts contiguous batches and triggers refresh exactly on seq gaps', () => {
    const onRefresh = vi.fn()
    const store = createChatStore({ onRefresh })

    store.applyBatch(batch(1, []))
    store.applyBatch(batch(2, []))
    expect(onRefresh).not.toHaveBeenCalled()

    store.applyBatch(batch(4, []))
    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(onRefresh).toHaveBeenCalledWith('seq-gap')
    expect(store.getState().lastSeq).toBe(4)
    expect(store.getState().refreshRequested).toBe(true)
  })

  it('accepts the first batch regardless of seq (renderer may attach mid-stream)', () => {
    const onRefresh = vi.fn()
    const store = createChatStore({ onRefresh })
    store.applyBatch(batch(5, []))
    expect(onRefresh).not.toHaveBeenCalled()
    expect(store.getState().lastSeq).toBe(5)
  })

  it('requests a refresh on execution terminals', () => {
    const onRefresh = vi.fn()
    const store = createChatStore({ onRefresh })
    store.applyBatch(
      batch(1, [
        { type: 'session', sessionID: 'ses_1', kind: 'execution', outcome: 'interrupted' }
      ])
    )
    expect(onRefresh).toHaveBeenCalledWith('execution-terminal')
    expect(store.getState().refreshRequested).toBe(true)
  })

  it('requests a refresh when the connection reports reconnected=true', () => {
    const onRefresh = vi.fn()
    const store = createChatStore({ onRefresh })
    store.applyConnection({ status: 'connected', reconnected: true })
    expect(onRefresh).toHaveBeenCalledWith('reconnected')
    expect(store.getState().refreshRequested).toBe(true)
    expect(selectConnection(store.getState())).toEqual({ status: 'connected', reconnected: true })
  })
})

describe('createChatStore — notifications and hydration', () => {
  it('notifies subscribers and stops after unsubscribe', () => {
    const store = createChatStore()
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)

    store.applyBatch(batch(1, []))
    expect(listener).toHaveBeenCalledTimes(1)

    unsubscribe()
    store.applyBatch(batch(2, []))
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('hydrates a snapshot and clears refreshRequested', () => {
    const store = createChatStore()
    store.applyBatch(
      batch(1, [{ type: 'session', sessionID: 'ses_1', kind: 'execution', outcome: 'failed' }])
    )
    expect(store.getState().refreshRequested).toBe(true)

    store.hydrate({
      workspacePath: 'D:/ws/a',
      sessions: { items: [session({ title: '快照' })], cursor: null },
      activeSession: {
        session: session({ title: '快照' }),
        messages: { items: [], cursor: null, hasMore: false },
        pendingPermissions: []
      },
      pendingPermissionCounts: { ses_1: 1 },
      connection: { status: 'connected' }
    })

    const state = store.getState()
    expect(state.refreshRequested).toBe(false)
    expect(selectSessions(state, 'D:/ws/a')[0]?.title).toBe('快照')
    expect(state.permissionCountBySession).toEqual({ ses_1: 1 })
    expect(selectWorkspacePermissionCount(state, 'D:/ws/a')).toBe(1)
  })

  it('reset restores the initial state', () => {
    const store = createChatStore()
    store.applyBatch(batch(3, []))
    store.reset()
    expect(store.getState().lastSeq).toBeNull()
    expect(store.getState().sessionsByWorkspace).toEqual({})
  })
})

describe('selectors — streaming overlay merge', () => {
  it('merges overlay parts into a pending assistant message', () => {
    const store = createChatStore()
    store.mergeSessions('D:/ws/a', [session()])
    store.applyBatch(
      batch(1, [
        { type: 'text.delta', sessionID: 'ses_1', messageID: 'msg_1', ordinal: 1, delta: '你' },
        { type: 'text.delta', sessionID: 'ses_1', messageID: 'msg_1', ordinal: 2, delta: '好' },
        {
          type: 'tool',
          sessionID: 'ses_1',
          messageID: 'msg_1',
          toolID: 'tool_1',
          name: 'shell',
          phase: 'called',
          input: { command: 'echo' }
        },
        {
          type: 'permission',
          sessionID: 'ses_1',
          directory: 'D:/ws/a',
          kind: 'asked',
          request: {
            id: 'per_1',
            sessionID: 'ses_1',
            action: 'shell',
            resources: ['echo'],
            createdAt: 0
          }
        }
      ])
    )

    const state = store.getState()
    const messages = selectSessionMessages(state, 'ses_1')
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatchObject({ id: 'msg_1', role: 'assistant', pending: true })
    expect(messages[0]?.parts[0]).toEqual({ type: 'text', text: '你好' })
    expect(messages[0]?.parts[1]).toMatchObject({ type: 'tool', id: 'tool_1', status: 'streaming' })

    expect(selectPendingPermissions(state, 'ses_1').map((request) => request.id)).toEqual(['per_1'])
    expect(selectWorkspacePermissionCount(state, 'D:/ws/a')).toBe(1)
  })
})
