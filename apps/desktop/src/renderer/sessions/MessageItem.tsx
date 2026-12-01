import React from 'react'
import type { MessagePart, MessageView } from '@riccon/shared'
import FilePart from './parts/FilePart'
import ReasoningPart from './parts/ReasoningPart'
import TextPart from './parts/TextPart'
import ToolCard from './parts/ToolCard'

/**
 * 消息行（T021/T022）：assistant 扁平布局 / user 右对齐气泡 / system 状态行；
 * 文本 Markdown（禁 raw HTML）、推理折叠、工具卡、文件 chip。
 */

function renderPart(part: MessagePart, index: number): React.JSX.Element | null {
  switch (part.type) {
    case 'text':
      return <TextPart key={`text-${index}`} text={part.text} />
    case 'reasoning':
      return (
        <ReasoningPart key={`reasoning-${index}`} text={part.text} completed={part.completed} />
      )
    case 'tool':
      return <ToolCard key={`tool-${part.id}`} part={part} />
    case 'file':
      return <FilePart key={`file-${index}`} part={part} />
    default:
      return null
  }
}

export interface MessageItemProps {
  message: MessageView
}

export default function MessageItem(props: MessageItemProps): React.JSX.Element | null {
  const { message } = props

  if (message.role === 'system' && message.parts.length === 0) {
    if (message.outcome === 'interrupted') {
      return (
        <div className="ric-message-status" data-testid="message-status" data-outcome="interrupted">
          已中断
        </div>
      )
    }
    if (message.outcome === 'failed') {
      return (
        <div className="ric-message-status" data-testid="message-status" data-outcome="failed">
          生成失败
        </div>
      )
    }
    return null
  }

  const isUser = message.role === 'user'
  return (
    <article
      className={`ric-message ${isUser ? 'ric-message--user' : 'ric-message--assistant'} ${
        message.role === 'system' ? 'ric-message--system' : ''
      }`}
      data-testid="message-item"
      data-message-id={message.id}
      data-role={message.role}
    >
      {!isUser && message.role !== 'system' ? (
        <header className="ric-message__meta">
          <span className="ric-message__author">助手</span>
          {message.pending === true ? <span className="ric-message__pending-label">生成中…</span> : null}
        </header>
      ) : null}
      <div className="ric-message__parts">
        {message.parts.map(renderPart)}
        {message.pending === true && message.parts.length === 0 ? (
          <span className="ric-message__pending">正在思考…</span>
        ) : null}
      </div>
    </article>
  )
}
