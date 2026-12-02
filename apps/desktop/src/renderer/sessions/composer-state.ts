import {
  isRError,
  type AttachmentRef,
  type DeliveryMode,
  type MessagePart,
  type MessageView,
  type RError
} from '@riccon/shared'

/**
 * US3 Composer 状态（T027）：
 * - 乐观用户消息（MessageView.pending）与 queue 队列列表
 * - 发送：生成中按当前模式 delivery=queue|steer；空闲不传 delivery
 * - 失败回显（RError）并移除对应乐观项；accepted=false 视为失败
 * - 快照合并：真实用户消息（非 pending）按文本消费乐观项（同文本按到达顺序一一对应）
 * - 切换会话重置 pending/队列/错误（模式恢复默认 queue）
 */

export interface PendingMessage {
  id: string
  text: string
  attachments: AttachmentRef[]
  createdAt: number
  delivery: DeliveryMode
}

export interface QueuedMessage {
  id: string
  text: string
  attachments: AttachmentRef[]
  createdAt: number
}

export interface ComposerState {
  sessionID: string | null
  mode: DeliveryMode
  pending: PendingMessage[]
  queued: QueuedMessage[]
  error: RError | null
}

export interface SendPromptInput {
  sessionID: string
  text: string
  files?: AttachmentRef[]
  delivery?: DeliveryMode
}

export interface ComposerControllerOptions {
  sendPrompt: (
    input: SendPromptInput
  ) => Promise<{ accepted: boolean } | RError>
  now?: () => number
  idFactory?: () => string
}

export interface SubmitInput {
  text: string
  attachments?: AttachmentRef[]
  busy: boolean
}

export interface ComposerController {
  getState(): ComposerState
  subscribe(listener: (state: ComposerState) => void): () => void
  setSession(sessionID: string | null): void
  setMode(mode: DeliveryMode): void
  submit(input: SubmitInput): Promise<boolean>
  reconcile(messages: readonly MessageView[]): void
  clearError(): void
}

function initial(sessionID: string | null): ComposerState {
  return { sessionID, mode: 'queue', pending: [], queued: [], error: null }
}

/** 乐观用户消息 → MessageView（pending=true；文本 + 附件 file parts）。 */
export function pendingToMessageView(pending: PendingMessage): MessageView {
  const parts: MessagePart[] = []
  if (pending.text.length > 0) {
    parts.push({ type: 'text', text: pending.text })
  }
  for (const attachment of pending.attachments) {
    parts.push({ type: 'file', uri: attachment.path, name: attachment.name, size: attachment.size })
  }
  return {
    id: pending.id,
    role: 'user',
    createdAt: pending.createdAt,
    parts,
    pending: true
  }
}

export function createComposerController(
  options: ComposerControllerOptions
): ComposerController {
  let state = initial(null)
  let counter = 0
  const listeners = new Set<(state: ComposerState) => void>()
  const now = options.now ?? Date.now
  const idFactory = options.idFactory ?? (() => `local-${++counter}-${now()}`)

  function setState(next: ComposerState): void {
    state = next
    for (const listener of [...listeners]) {
      listener(state)
    }
  }

  function removeEntry(id: string): void {
    setState({
      ...state,
      pending: state.pending.filter((item) => item.id !== id),
      queued: state.queued.filter((item) => item.id !== id)
    })
  }

  return {
    getState: () => state,

    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    setSession: (sessionID) => {
      setState(initial(sessionID))
    },

    setMode: (mode) => {
      setState({ ...state, mode })
    },

    submit: async (input) => {
      const sessionID = state.sessionID
      const text = input.text.trim()
      if (sessionID === null || text.length === 0) {
        return false
      }
      const attachments = input.attachments ?? []
      const delivery: DeliveryMode | undefined = input.busy ? state.mode : undefined
      const entry: PendingMessage = {
        id: idFactory(),
        text,
        attachments,
        createdAt: now(),
        delivery: delivery ?? 'queue'
      }

      if (delivery === 'queue') {
        const queued: QueuedMessage = {
          id: entry.id,
          text,
          attachments,
          createdAt: entry.createdAt
        }
        setState({ ...state, queued: [...state.queued, queued], error: null })
      } else {
        setState({ ...state, pending: [...state.pending, entry], error: null })
      }

      try {
        const result = await options.sendPrompt({
          sessionID,
          text,
          ...(attachments.length > 0 ? { files: attachments } : {}),
          ...(delivery !== undefined ? { delivery } : {})
        })
        if (isRError(result)) {
          removeEntry(entry.id)
          setState({ ...state, error: result })
          return false
        }
        if (result.accepted !== true) {
          removeEntry(entry.id)
          setState({
            ...state,
            error: { code: 'CHAT_INVALID_INPUT', message: '消息未被引擎接受' }
          })
          return false
        }
        return true
      } catch (caught) {
        removeEntry(entry.id)
        setState({
          ...state,
          error: isRError(caught)
            ? caught
            : {
                code: 'INTERNAL',
                message: caught instanceof Error ? caught.message : '发送失败'
              }
        })
        return false
      }
    },

    reconcile: (messages) => {
      if (state.pending.length === 0 && state.queued.length === 0) {
        return
      }
      const realUserMessages = messages.filter(
        (message) => message.role === 'user' && message.pending !== true
      )
      const consumed = new Set<string>()
      const nextPending = [...state.pending]
      const nextQueued = [...state.queued]

      for (const message of realUserMessages) {
        const text = message.parts
          .filter((part): part is Extract<MessagePart, { type: 'text' }> => part.type === 'text')
          .map((part) => part.text)
          .join('')
          .trim()
        if (consumed.has(message.id)) {
          continue
        }
        // 仅消费一条同文本乐观项（重复文本按队列顺序匹配）
        const queueIndex = nextQueued.findIndex((item) => item.text === text)
        if (queueIndex >= 0) {
          nextQueued.splice(queueIndex, 1)
          consumed.add(message.id)
          continue
        }
        const pendingIndex = nextPending.findIndex((item) => item.text === text)
        if (pendingIndex >= 0) {
          nextPending.splice(pendingIndex, 1)
          consumed.add(message.id)
        }
      }

      if (
        nextPending.length !== state.pending.length ||
        nextQueued.length !== state.queued.length
      ) {
        setState({ ...state, pending: nextPending, queued: nextQueued })
      }
    },

    clearError: () => {
      if (state.error !== null) {
        setState({ ...state, error: null })
      }
    }
  }
}
