import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { MessagePageView, MessageView, RError } from '@riccon/shared'
import MessageList from '../MessageList'
import {
  createMessageWindowController,
  mergeMessages,
  mergeWithOverlays,
  type MessagePageLoader
} from '../useMessageWindow'

/**
 * T021 消息窗口与列表：
 * - 首屏 desc → 反转升序；cursor 加载更早页（去重、hasMore/oldestCursor 更新）
 * - refreshLatest 合并最新页（发送回显/终态快照）且不清掉已加载更早页
 * - 会话切换取消在途请求；加载错误进入 error 状态
 * - 列表组件结构（node SSR 降级全量渲染）
 */

function message(id: string, createdAt: number, text: string, role: MessageView['role'] = 'assistant'): MessageView {
  return { id, role, createdAt, parts: [{ type: 'text', text }] }
}

const PAGE_LATEST: MessagePageView = {
  items: [message('m3', 3, '三'), message('m2', 2, '二'), message('m1', 1, '一')],
  cursor: 'older-1',
  hasMore: true
}

const PAGE_OLDER: MessagePageView = {
  items: [message('m0', 0, '零')],
  cursor: null,
  hasMore: false
}

function makeLoader(pages: Record<string, MessagePageView>): {
  loadPage: MessagePageLoader
  calls: Array<{ sessionID: string; cursor?: string; limit?: number }>
} {
  const calls: Array<{ sessionID: string; cursor?: string; limit?: number }> = []
  const loadPage: MessagePageLoader = vi.fn(async (input) => {
    calls.push(input)
    const key = input.cursor ?? 'initial'
    const page = pages[key]
    if (page === undefined) {
      throw { code: 'INTERNAL', message: `missing page ${key}` } satisfies RError
    }
    return page
  })
  return { loadPage, calls }
}

describe('message window controller', () => {
  it('loads the first page (desc → ascending) and then older pages', async () => {
    const { loadPage, calls } = makeLoader({
      initial: PAGE_LATEST,
      'older-1': PAGE_OLDER
    })
    const controller = createMessageWindowController({ loadPage })
    controller.reset('ses_1')
    await controller.loadInitial()

    const initial = controller.getState()
    expect(initial.items.map((item) => item.id)).toEqual(['m1', 'm2', 'm3'])
    expect(initial.hasMore).toBe(true)
    expect(initial.oldestCursor).toBe('older-1')
    expect(calls[0]).toEqual({ sessionID: 'ses_1', limit: 50 })

    await controller.loadOlder()
    const older = controller.getState()
    expect(older.items.map((item) => item.id)).toEqual(['m0', 'm1', 'm2', 'm3'])
    expect(older.hasMore).toBe(false)
    expect(older.oldestCursor).toBeNull()
    expect(calls[1]).toEqual({ sessionID: 'ses_1', limit: 50, cursor: 'older-1' })
  })

  it('dedupes overlapping pages and merges the latest page via refreshLatest', async () => {
    const { loadPage } = makeLoader({
      initial: PAGE_LATEST,
      'older-1': { items: [message('m1', 1, '一(旧)'), message('m0', 0, '零')], cursor: null, hasMore: false }
    })
    const controller = createMessageWindowController({
      loadPage: async (input) => {
        if (input.cursor === undefined) {
          const current = controller.getState()
          return current.items.length === 0
            ? PAGE_LATEST
            : { items: [message('m4', 4, '四'), message('m3', 3, '三(更)')], cursor: null, hasMore: false }
        }
        return await loadPage(input)
      }
    })
    controller.reset('ses_1')
    await controller.loadInitial()
    await controller.loadOlder()

    const deduped = controller.getState()
    expect(deduped.items.map((item) => item.id)).toEqual(['m0', 'm1', 'm2', 'm3'])

    await controller.refreshLatest()
    const refreshed = controller.getState()
    expect(refreshed.items.map((item) => item.id)).toEqual(['m0', 'm1', 'm2', 'm3', 'm4'])
    // 最新页覆盖同 id 旧内容（工具终态/文本收敛优先）
    expect(refreshed.items.find((item) => item.id === 'm3')?.parts[0]).toEqual({
      type: 'text',
      text: '三(更)'
    })
    // 已加载更早页的游标/是否还有更多保持
    expect(refreshed.oldestCursor).toBeNull()
    expect(refreshed.hasMore).toBe(false)
  })

  it('cancels in-flight loads when the session changes', async () => {
    let resolveFirst!: (page: MessagePageView) => void
    const loadPage: MessagePageLoader = vi.fn(
      async () =>
        await new Promise<MessagePageView>((resolve) => {
          resolveFirst = resolve
        })
    )
    const controller = createMessageWindowController({ loadPage })
    controller.reset('ses_1')
    const pending = controller.loadInitial()
    controller.reset('ses_2')
    resolveFirst(PAGE_LATEST)
    await pending

    expect(controller.getState().sessionID).toBe('ses_2')
    expect(controller.getState().items).toEqual([])
  })

  it('stores loader errors without throwing', async () => {
    const loadPage: MessagePageLoader = async () => {
      throw { code: 'CHAT_ENGINE_UNAVAILABLE', message: '引擎不可用' } satisfies RError
    }
    const controller = createMessageWindowController({ loadPage })
    controller.reset('ses_1')
    await controller.loadInitial()
    expect(controller.getState().error?.code).toBe('CHAT_ENGINE_UNAVAILABLE')
    expect(controller.getState().loading).toBe(false)
  })
})

describe('message merge helpers', () => {
  it('merges by id with later content winning while staying ascending', () => {
    const merged = mergeMessages(
      [message('b', 2, '旧'), message('a', 1, '甲')],
      [message('b', 2, '新'), message('c', 3, '丙')]
    )
    expect(merged.map((item) => item.id)).toEqual(['a', 'b', 'c'])
    expect(merged.find((item) => item.id === 'b')?.parts[0]).toEqual({ type: 'text', text: '新' })
  })

  it('keeps history messages over streaming overlays with the same id', () => {
    const history = [message('m1', 1, '已落盘')]
    const overlays = [message('m1', 0, '流式覆盖'), message('m2', 0, '新覆盖')]
    const merged = mergeWithOverlays(history, overlays)
    expect(merged.map((item) => item.id)).toEqual(['m1', 'm2'])
    expect(merged[0]?.parts[0]).toEqual({ type: 'text', text: '已落盘' })
  })
})

describe('MessageList (SSR / non-virtual)', () => {
  const props = {
    hasMore: false,
    loading: false,
    loadingOlder: false,
    onLoadOlder: vi.fn()
  }

  it('renders messages with roles and markdown text', () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageList, {
        ...props,
        virtualize: false,
        messages: [
          message('u1', 1, '你好', 'user'),
          message('a1', 2, '**加粗**回复', 'assistant'),
          { id: 'i1', role: 'system', createdAt: 3, parts: [], outcome: 'interrupted' }
        ]
      })
    )
    expect(html).toContain('data-role="user"')
    expect(html).toContain('data-role="assistant"')
    expect(html).toContain('<strong>加粗</strong>')
    expect(html).toContain('已中断')
  })

  it('renders empty and loading states', () => {
    const empty = renderToStaticMarkup(
      React.createElement(MessageList, { ...props, virtualize: false, messages: [] })
    )
    expect(empty).toContain('尚无消息')

    const loading = renderToStaticMarkup(
      React.createElement(MessageList, {
        ...props,
        virtualize: false,
        loading: true,
        messages: []
      })
    )
    expect(loading).toContain('ant-spin')
  })
})
