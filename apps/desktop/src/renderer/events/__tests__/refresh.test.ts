import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type {
  ChatConnectionState,
  ChatSnapshotView,
  MessageView,
  SessionView
} from '@riccon/shared'
import ConnectionBanner from '../../sessions/ConnectionBanner'
import { createChatStore } from '../store'
import { selectSessionMessages, selectSessions } from '../selectors'

/**
 * T034 连接恢复与快照刷新：
 * - 双路径触发刷新：reconnected=true 与 非 connected→connected（引擎重启）
 * - chat:refresh 水合：activeSession 非首屏/归档按 id 回退后补入列表；清空流式覆盖；无重复
 * - ConnectionBanner：状态/尝试次数/失败可操作错误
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

const MESSAGE: MessageView = {
  id: 'msg_1',
  role: 'assistant',
  createdAt: 5,
  parts: [{ type: 'text', text: '快照消息' }]
}

function snapshot(overrides: Partial<ChatSnapshotView> = {}): ChatSnapshotView {
  return {
    workspacePath: 'D:/ws/a',
    sessions: { items: [], cursor: null },
    activeSession: {
      session: session({ archived: true }),
      messages: { items: [MESSAGE], cursor: 'older', hasMore: true },
      pendingPermissions: []
    },
    pendingPermissionCounts: {},
    connection: { status: 'connected' },
    ...overrides
  }
}

describe('connection recovery triggers refresh (dual path)', () => {
  it('refreshes when transitioning from non-connected to connected (engine restart path)', () => {
    const onRefresh = vi.fn()
    const store = createChatStore({ onRefresh })

    store.applyConnection({ status: 'reconnecting', attempt: 2 })
    expect(onRefresh).not.toHaveBeenCalled()

    store.applyConnection({ status: 'connected' })
    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(onRefresh).toHaveBeenCalledWith('connection-restored')
    expect(store.getState().refreshRequested).toBe(true)

    store.applyConnection({ status: 'connected' })
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('refreshes when reconnected=true from reconnect path', () => {
    const onRefresh = vi.fn()
    const store = createChatStore({ onRefresh })
    store.applyConnection({ status: 'reconnecting', attempt: 1 })
    store.applyConnection({ status: 'connected', reconnected: true })

    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(onRefresh).toHaveBeenCalledWith('reconnected')
  })

  it('does not refresh on initial mount or while disconnected', () => {
    const onRefresh = vi.fn()
    const store = createChatStore({ onRefresh })
    store.applyConnection({ status: 'disconnected' })
    store.applyConnection({ status: 'failed', error: { code: 'X', message: 'x' } })
    store.applyConnection({ status: 'connecting' })
    expect(onRefresh).not.toHaveBeenCalled()
  })
})

describe('chat:refresh hydration (off-page active session, overlays, duplicates)', () => {
  it('upserts a missing active session and clears streaming overlays without duplicates', () => {
    const store = createChatStore()
    store.mergeSessions('D:/ws/a', [session({ id: 'ses_other' })])
    // 模拟流式：同 id 覆盖 + ordinal 记录
    store.applyBatch({
      seq: 1,
      events: [
        { type: 'text.delta', sessionID: 'ses_1', messageID: 'msg_1', ordinal: 5, delta: '流式' }
      ]
    })
    expect(store.getState().streaming['msg_1']).toBeDefined()

    store.hydrate(snapshot())
    const state = store.getState()

    // activeSession 不在一页列表（归档）→ 水合后补入列表
    expect(selectSessions(state, 'D:/ws/a').map((item) => item.id)).toContain('ses_1')
    // 消息以快照为准：仅一条，无覆盖残留/重复
    expect(state.streaming['msg_1']).toBeUndefined()
    expect(selectSessionMessages(state, 'ses_1')).toHaveLength(1)
    expect(state.windows['ses_1']?.lastStreamOrdinal['msg_1']).toBe(5)
    expect(state.windows['ses_1']?.oldestCursor).toBe('older')
    expect(state.windows['ses_1']?.hasMore).toBe(true)
  })

  it('is idempotent across repeated hydrates (no duplicate rows)', () => {
    const store = createChatStore()
    store.hydrate(snapshot())
    store.hydrate(snapshot())
    expect(selectSessionMessages(store.getState(), 'ses_1')).toHaveLength(1)
    expect(selectSessions(store.getState(), 'D:/ws/a')).toHaveLength(1)
  })
})

describe('ConnectionBanner', () => {
  function render(connection: ChatConnectionState): string {
    return renderToStaticMarkup(
      React.createElement(ConnectionBanner, { connection, onRetry: vi.fn() })
    )
  }

  it('hides when connected and shows progress while reconnecting', () => {
    expect(render({ status: 'connected' })).toBe('')
    expect(render({ status: 'connecting' })).toContain('正在连接引擎')
    const reconnecting = render({ status: 'reconnecting', attempt: 2 })
    expect(reconnecting).toContain('连接中断，正在重连…（第 2 次）')
    expect(reconnecting).toContain('data-status="reconnecting"')
  })

  it('shows actionable failed error with retry and disconnected hint', () => {
    const failed = render({
      status: 'failed',
      error: { code: 'CHAT_ENGINE_UNAVAILABLE', message: '引擎不可用，请重试', action: 'retry' }
    })
    expect(failed).toContain('引擎不可用，请重试')
    expect(failed).toContain('aria-label="重新连接"')

    expect(render({ status: 'disconnected' })).toContain('引擎未连接')
  })

  it('does not claim the engine is offline while it is ready (T048③)', () => {
    const html = renderToStaticMarkup(
      React.createElement(ConnectionBanner, {
        connection: { status: 'disconnected' },
        engineReady: true,
        onRetry: vi.fn()
      })
    )
    expect(html).toContain('正在连接引擎')
    expect(html).not.toContain('引擎未连接')
    expect(html).toContain('data-status="disconnected"')
  })
})
