import { RobotOutlined } from '@ant-design/icons'
import React from 'react'
import type { MessagePart, MessageView, ToolPart } from '@riccon/shared'
import FilePart from './parts/FilePart'
import ReasoningPart from './parts/ReasoningPart'
import TextPart from './parts/TextPart'
import ToolCard from './parts/ToolCard'

/**
 * 消息行（T037 视觉细化）：
 * - assistant 扁平布局：圆形头像 + 名称 + 工具活动可折叠（已处理 · N）/运行中状态
 * - user 右对齐浅灰绿气泡；system 状态行
 * - 文本 Markdown（禁 raw HTML）、推理折叠、工具白卡、文件 chip
 */

function renderPart(part: MessagePart, index: number): React.JSX.Element | null {
  switch (part.type) {
    case 'text':
      return <TextPart key={`text-${index}`} text={part.text} />
    case 'reasoning':
      return (
        <ReasoningPart key={`reasoning-${index}`} text={part.text} completed={part.completed} />
      )
    case 'file':
      return <FilePart key={`file-${index}`} part={part} />
    default:
      return null
  }
}

function ToolActivity(props: { tools: ToolPart[]; pending: boolean }): React.JSX.Element {
  const active = props.tools.some((tool) => tool.status === 'running' || tool.status === 'streaming')
  const open = props.pending || active
  return (
    <details className="ric-tool-activity" open={open}>
      <summary className="ric-tool-activity__summary">
        <span className="ric-tool-activity__label">
          {props.pending ? '工具活动' : '已处理'} · {props.tools.length} 个工具活动
        </span>
        <span className="ric-tool-activity__chevron" aria-hidden="true">
          …
        </span>
      </summary>
      <div className="ric-tool-activity__list">
        {props.tools.map((tool) => (
          <ToolCard key={tool.id} part={tool} />
        ))}
      </div>
    </details>
  )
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
  const toolParts = message.parts.filter((part): part is ToolPart => part.type === 'tool')
  const inlineParts = message.parts.filter((part) => part.type !== 'tool')
  const pending = message.pending === true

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
          <span className="ric-message__avatar" aria-hidden="true">
            <RobotOutlined />
          </span>
          <span className="ric-message__author">助手</span>
          {pending ? (
            <span className="ric-message__pending-label">生成中…</span>
          ) : toolParts.length > 0 ? (
            <span className="ric-message__processed-chip">已处理</span>
          ) : null}
        </header>
      ) : null}
      <div className="ric-message__parts">
        {inlineParts.map((part, index) => renderPart(part, index))}
        {toolParts.length > 0 ? <ToolActivity tools={toolParts} pending={pending} /> : null}
        {pending && message.parts.length === 0 ? (
          <span className="ric-message__pending">正在思考…</span>
        ) : null}
      </div>
    </article>
  )
}
