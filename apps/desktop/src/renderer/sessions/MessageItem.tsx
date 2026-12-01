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

/** 长 system/synthetic 注入（工具目录变更等）折叠阈值（T048②）：超长或多行默认一行摘要。 */
const SYSTEM_COLLAPSE_THRESHOLD = 160

function systemText(message: MessageView): string {
  return message.parts
    .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
    .map((part) => part.text)
    .join('\n\n')
}

function systemSummary(text: string): string {
  const firstLine = text.split(/\r?\n/).find((line) => line.trim().length > 0)
  return firstLine?.trim() ?? text.trim()
}

function SystemNote(props: { message: MessageView }): React.JSX.Element {
  const text = systemText(props.message)
  const collapsible = text.length > SYSTEM_COLLAPSE_THRESHOLD || /[\r\n]/.test(text)
  const parts = (
    <div className="ric-message__parts">
      {props.message.parts.map((part, index) => renderPart(part, index))}
    </div>
  )

  if (!collapsible) {
    return (
      <article className="ric-message ric-message--system" data-testid="message-item" data-message-id={props.message.id} data-role="system">
        {parts}
      </article>
    )
  }

  return (
    <article
      className="ric-message ric-message--system"
      data-testid="message-item"
      data-message-id={props.message.id}
      data-role="system"
    >
      <details className="ric-system-note" data-testid="system-note">
        <summary className="ric-system-note__summary" data-testid="system-note-summary">
          <span className="ric-system-note__label">系统</span>
          <span className="ric-system-note__text">{systemSummary(text)}</span>
          <span className="ric-system-note__chevron" aria-hidden="true">
            …
          </span>
        </summary>
        <div className="ric-system-note__body">{parts}</div>
      </details>
    </article>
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

  if (message.role === 'system') {
    return <SystemNote message={message} />
  }

  const isUser = message.role === 'user'
  const toolParts = message.parts.filter((part): part is ToolPart => part.type === 'tool')
  const inlineParts = message.parts.filter((part) => part.type !== 'tool')
  const pending = message.pending === true

  return (
    <article
      className={`ric-message ${isUser ? 'ric-message--user' : 'ric-message--assistant'}`}
      data-testid="message-item"
      data-message-id={message.id}
      data-role={message.role}
    >
      {!isUser ? (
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
