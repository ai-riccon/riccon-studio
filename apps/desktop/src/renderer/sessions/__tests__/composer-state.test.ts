import { describe, expect, it, vi } from 'vitest'
import type { MessageView, RError } from '@riccon/shared'
import {
  createComposerController,
  pendingToMessageView,
  type SendPromptInput
} from '../composer-state'

/**
 * T027 Composer 状态：乐观 pending / queue 队列 / 失败回显 / 快照文本合并 / 会话切换重置。
 */

function realUser(id: string, text: string, pending = false): MessageView {
  return {
    id,
    role: 'user',
    createdAt: 1,
    parts: [{ type: 'text', text }],
    ...(pending ? { pending: true } : {})
  }
}

function makeController(result: { accepted: boolean } | RError = { accepted: true }) {
  const sendPrompt = vi.fn(async (_input: SendPromptInput) => result)
  let tick = 0
  let counter = 0
  const controller = createComposerController({
    sendPrompt,
    now: () => {
      tick += 1
      return tick
    },
    idFactory: () => `local-${++counter}`
  })
  controller.setSession('ses_1')
  return { controller, sendPrompt }
}

describe('composer controller — send', () => {
  it('adds an optimistic pending message for idle sends without delivery', async () => {
    const { controller, sendPrompt } = makeController()
    const ok = await controller.submit({ text: '  你好  ', busy: false })

    expect(ok).toBe(true)
    expect(sendPrompt).toHaveBeenCalledWith({ sessionID: 'ses_1', text: '你好' })
    expect(controller.getState().pending).toMatchObject([{ text: '你好' }])
    expect(controller.getState().queued).toEqual([])
  })

  it('passes attachments as prompt files', async () => {
    const { controller, sendPrompt } = makeController()
    await controller.submit({
      text: '带附件',
      busy: false,
      attachments: [{ path: 'D:/ws/a/note.txt', name: 'note.txt', size: 3 }]
    })
    expect(sendPrompt).toHaveBeenCalledWith({
      sessionID: 'ses_1',
      text: '带附件',
      files: [{ path: 'D:/ws/a/note.txt', name: 'note.txt', size: 3 }]
    })
  })

  it('queues by default while busy and steers when mode is steer', async () => {
    const { controller, sendPrompt } = makeController()
    await controller.submit({ text: '排队消息', busy: true })
    expect(sendPrompt).toHaveBeenLastCalledWith({
      sessionID: 'ses_1',
      text: '排队消息',
      delivery: 'queue'
    })
    expect(controller.getState().queued.map((item) => item.text)).toEqual(['排队消息'])
    expect(controller.getState().pending).toEqual([])

    controller.setMode('steer')
    await controller.submit({ text: '插话消息', busy: true })
    expect(sendPrompt).toHaveBeenLastCalledWith({
      sessionID: 'ses_1',
      text: '插话消息',
      delivery: 'steer'
    })
    expect(controller.getState().pending.map((item) => item.text)).toEqual(['插话消息'])
  })

  it('echoes failures and removes the optimistic entry', async () => {
    const error: RError = { code: 'CHAT_ENGINE_UNAVAILABLE', message: '引擎不可用' }
    const { controller } = makeController(error)
    const ok = await controller.submit({ text: '失败消息', busy: false })

    expect(ok).toBe(false)
    expect(controller.getState().error).toEqual(error)

    const modelError: RError = {
      code: 'MODEL_NOT_AVAILABLE',
      message: '当前没有可用模型',
      action: 'openSettings'
    }
    const guided = makeController(modelError)
    const guidedOk = await guided.controller.submit({ text: '无模型', busy: false })
    expect(guidedOk).toBe(false)
    expect(guided.controller.getState().error).toEqual(modelError)
    expect(controller.getState().pending).toEqual([])
    expect(controller.getState().queued).toEqual([])

    controller.clearError()
    expect(controller.getState().error).toBeNull()
  })

  it('treats accepted=false and thrown errors as failures', async () => {
    const rejected = makeController({ accepted: false })
    expect(await rejected.controller.submit({ text: 'x', busy: false })).toBe(false)
    expect(rejected.controller.getState().error?.code).toBe('CHAT_INVALID_INPUT')

    const sendPrompt = vi.fn(async () => {
      throw new Error('bridge down')
    })
    const controller = createComposerController({ sendPrompt })
    controller.setSession('ses_1')
    expect(await controller.submit({ text: 'x', busy: false })).toBe(false)
    expect(controller.getState().error?.code).toBe('INTERNAL')
  })

  it('rejects empty text and missing session without calling the bridge', async () => {
    const { controller, sendPrompt } = makeController()
    expect(await controller.submit({ text: '   ', busy: false })).toBe(false)
    expect(sendPrompt).not.toHaveBeenCalled()

    controller.setSession(null)
    expect(await controller.submit({ text: 'x', busy: false })).toBe(false)
    expect(sendPrompt).not.toHaveBeenCalled()
  })
})

describe('composer controller — snapshot reconciliation', () => {
  it('consumes by text in order and ignores pending messages', async () => {
    const { controller } = makeController()
    await controller.submit({ text: '重复文本', busy: false })
    await controller.submit({ text: '重复文本', busy: false })
    await controller.submit({ text: '未落盘', busy: false })

    const assistant: MessageView = {
      id: 'a1',
      role: 'assistant',
      createdAt: 2,
      parts: [{ type: 'text', text: '重复文本' }]
    }
    controller.reconcile([
      realUser('u1', '重复文本'),
      assistant,
      realUser('local-3', '未落盘', true)
    ])

    expect(controller.getState().pending.map((item) => item.text)).toEqual([
      '重复文本',
      '未落盘'
    ])

    controller.reconcile([realUser('u1', '重复文本'), realUser('u2', '重复文本')])
    expect(controller.getState().pending.map((item) => item.text)).toEqual(['未落盘'])
  })

  it('clears queued entries when the engine delivers them as real messages', async () => {
    const { controller } = makeController()
    await controller.submit({ text: '排队一', busy: true })
    await controller.submit({ text: '排队二', busy: true })
    expect(controller.getState().queued).toHaveLength(2)

    controller.reconcile([realUser('u1', '排队一')])
    expect(controller.getState().queued.map((item) => item.text)).toEqual(['排队二'])
  })
})

describe('composer controller — session/mode/message mapping', () => {
  it('resets state and mode when switching sessions', async () => {
    const { controller } = makeController()
    controller.setMode('steer')
    await controller.submit({ text: 'x', busy: false })
    controller.setSession('ses_2')

    expect(controller.getState()).toEqual({
      sessionID: 'ses_2',
      mode: 'queue',
      pending: [],
      queued: [],
      error: null
    })
  })

  it('maps pending entries to pending user MessageView with file parts', () => {
    const view = pendingToMessageView({
      id: 'local-1',
      text: '你好',
      attachments: [{ path: 'D:/ws/a/note.txt', name: 'note.txt', size: 3 }],
      createdAt: 9,
      delivery: 'queue'
    })
    expect(view).toMatchObject({ id: 'local-1', role: 'user', pending: true, createdAt: 9 })
    expect(view.parts).toEqual([
      { type: 'text', text: '你好' },
      { type: 'file', uri: 'D:/ws/a/note.txt', name: 'note.txt', size: 3 }
    ])
  })

  it('notifies subscribers on state changes', async () => {
    const { controller } = makeController()
    const listener = vi.fn()
    const unsubscribe = controller.subscribe(listener)
    controller.setMode('steer')
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
    controller.setMode('queue')
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
