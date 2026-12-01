import { SendOutlined, StopOutlined } from '@ant-design/icons'
import { Button, Spin, message } from 'antd'
import React, { useCallback, useState } from 'react'
import { isRError, type MessagePageView, type MessageView, type RError, type SessionView } from '@riccon/shared'
import MessageList from './MessageList'
import { mergeWithOverlays, useMessageWindow } from './useMessageWindow'

/**
 * 会话对话面板（T021/T023，US2）：
 * - 历史消息分页/虚拟滚动；流式覆盖合并（store overlay → pending assistant message）
 * - execution.* 终态由 App 触发 chat:refresh → refreshToken +1 → 合并最新一页（含工具名/终态）
 * - 最小发送入口（Enter 发送；附件/queue·steer/完整 Composer 归 T025）
 * - 中断按钮（生成中）；中断终态由 execution.interrupted 收敛为「已中断」状态行
 */

export interface ChatPaneProps {
  session: SessionView | null
  busy: boolean
  liveOverlays: MessageView[]
  refreshToken?: number
  onAfterSend?: () => void
}

export default function ChatPane(props: ChatPaneProps): React.JSX.Element {
  const { session } = props
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<RError | null>(null)

  const loadPage = useCallback(
    async (input: { sessionID: string; cursor?: string; limit?: number }): Promise<MessagePageView> =>
      (await window.riccon.chat.listMessages({
        sessionID: input.sessionID,
        ...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
        ...(input.limit !== undefined ? { limit: input.limit } : {})
      })) as MessagePageView,
    []
  )

  const windowState = useMessageWindow({
    sessionID: session?.id ?? null,
    loadPage,
    refreshToken: props.refreshToken ?? 0
  })

  const messages = mergeWithOverlays(windowState.items, props.liveOverlays)

  const handleError = (caught: unknown): void => {
    const rerror: RError = isRError(caught)
      ? caught
      : { code: 'INTERNAL', message: caught instanceof Error ? caught.message : '操作失败' }
    setError(rerror)
    message.error(rerror.message)
  }

  const send = async (): Promise<void> => {
    if (session === null) {
      return
    }
    const text = draft.trim()
    if (text.length === 0 || sending) {
      return
    }
    setSending(true)
    setError(null)
    try {
      const result = await window.riccon.chat.sendPrompt({ sessionID: session.id, text })
      if (isRError(result)) {
        handleError(result)
        return
      }
      setDraft('')
      props.onAfterSend?.()
    } catch (caught) {
      handleError(caught)
    } finally {
      setSending(false)
    }
  }

  const interrupt = async (): Promise<void> => {
    if (session === null) {
      return
    }
    try {
      const result = await window.riccon.chat.interrupt({ sessionID: session.id })
      if (isRError(result)) {
        handleError(result)
      }
    } catch (caught) {
      handleError(caught)
    }
  }

  if (session === null) {
    return (
      <div className="ric-chat-pane ric-chat-pane--empty" data-testid="chat-pane">
        <div className="ric-chat-pane__empty">选择或新建会话开始对话</div>
      </div>
    )
  }

  const title = session.title.length > 0 ? session.title : '未命名会话'

  return (
    <div className="ric-chat-pane" data-testid="chat-pane" data-session-id={session.id}>
      <header className="ric-chat-pane__header">
        <span className="ric-chat-pane__title">{title}</span>
        {props.busy ? (
          <span className="ric-chat-pane__running" data-testid="generation-running">
            <Spin size="small" /> 正在执行中
          </span>
        ) : (
          <span className="ric-chat-pane__idle">空闲</span>
        )}
        {props.busy ? (
          <Button
            danger
            size="small"
            icon={<StopOutlined />}
            aria-label="中断生成"
            onClick={() => {
              void interrupt()
            }}
          >
            停止
          </Button>
        ) : null}
      </header>

      {error !== null ? (
        <div className="ric-chat-pane__error" role="alert">
          {error.message}
        </div>
      ) : null}

      <MessageList
        messages={messages}
        hasMore={windowState.hasMore}
        loading={windowState.loading}
        loadingOlder={windowState.loadingOlder}
        onLoadOlder={windowState.loadOlder}
      />

      <footer className="ric-composer">
        <textarea
          className="ric-composer__input"
          aria-label="消息输入"
          placeholder="输入消息，Enter 发送，Shift+Enter 换行"
          rows={2}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !(event.nativeEvent as { isComposing?: boolean }).isComposing
            ) {
              event.preventDefault()
              void send()
            }
          }}
        />
        <Button
          type="primary"
          icon={<SendOutlined />}
          aria-label="发送消息"
          disabled={draft.trim().length === 0 || sending}
          loading={sending}
          onClick={() => {
            void send()
          }}
        >
          发送
        </Button>
      </footer>
    </div>
  )
}
