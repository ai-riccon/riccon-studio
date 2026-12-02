import { zhCN } from '../i18n/zh-CN'
import { RobotOutlined } from '@ant-design/icons'
import React from 'react'
import type { MessagePart, MessageView, StepEventPhase, ToolPart } from '@riccon/shared'
import FilePart from './parts/FilePart'
import ReasoningPart from './parts/ReasoningPart'
import TextPart from './parts/TextPart'
import SwitchNotice, { parseSwitchNotice } from './parts/SwitchNotice'
import { formatCostUsd, formatTokenCount } from '../context-panel/UsageCard'
import ToolCard from './parts/ToolCard'

/**
 * 消息行（T037 视觉细化）：
 * - assistant 扁平布局：圆形头像 + 名称 + 工具活动可折叠（已处理 · N）/运行中状态
 * - user 右对齐浅灰绿气泡；system 状态行
 * - 文本 Markdown（禁 raw HTML）、推理折叠、工具白卡、文件 chip
 */

/** 本地时间（T050 / FR-008）：HH:mm；无有效时间（流式占位 createdAt=0）返回空串。 */
export function formatMessageTime(createdAt: number): string {
  if (!Number.isFinite(createdAt) || createdAt <= 0) {
    return ''
  }
  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function MessageTime(props: { createdAt: number }): React.JSX.Element | null {
  const text = formatMessageTime(props.createdAt)
  if (text.length === 0) {
    return null
  }
  return (
    <time
      className="ric-message__time"
      dateTime={new Date(props.createdAt).toISOString()}
      data-testid="message-time"
    >
      {text}
    </time>
  )
}

const STEP_PHASE_LABEL: Record<StepEventPhase, string> = {
  started: '步骤开始',
  streamed: '步骤进行中',
  ended: '步骤完成',
  failed: '步骤失败'
}

/** step 阶段仅存在于 renderer 流式覆盖（共享 MessageView 契约未扩展）。 */
function stepPhaseOf(message: MessageView): StepEventPhase | undefined {
  return (message as MessageView & { stepPhase?: StepEventPhase }).stepPhase
}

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

/** 003 T030：assistant 消息级用量文本（tokens 分项 + USD 4 位）；无值 → null（不显示）。 */
export function messageUsageText(message: MessageView): string | null {
  if (message.role !== 'assistant') {
    return null
  }
  if (message.cost === undefined && message.tokens === undefined) {
    return null
  }
  const parts: string[] = []
  if (message.tokens !== undefined) {
    parts.push(
      `${zhCN.usage.input} ${formatTokenCount(message.tokens.input)}`,
      `${zhCN.usage.output} ${formatTokenCount(message.tokens.output)}`,
      `${zhCN.usage.reasoning} ${formatTokenCount(message.tokens.reasoning)}`,
      `${zhCN.usage.cacheRead} ${formatTokenCount(message.tokens.cacheRead)}`,
      `${zhCN.usage.cacheWrite} ${formatTokenCount(message.tokens.cacheWrite)}`
    )
  }
  if (message.cost !== undefined) {
    parts.push(formatCostUsd(message.cost))
  }
  return parts.join(' · ')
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
      <article
        className="ric-message ric-message--system"
        data-testid="message-item"
        data-message-id={props.message.id}
        data-role="system"
      >
        <header className="ric-message__meta ric-message__meta--system">
          <span className="ric-message__author">系统</span>
          <MessageTime createdAt={props.message.createdAt} />
        </header>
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
          <MessageTime createdAt={props.message.createdAt} />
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
          <span className="ric-message-status__role">系统</span>
          <span>已中断</span>
          <MessageTime createdAt={message.createdAt} />
        </div>
      )
    }
    if (message.outcome === 'failed') {
      return (
        <div className="ric-message-status" data-testid="message-status" data-outcome="failed">
          <span className="ric-message-status__role">系统</span>
          <span>生成失败</span>
          <MessageTime createdAt={message.createdAt} />
        </div>
      )
    }
    return null
  }

  if (message.role === 'system') {
    // 003：模型/Agent 切换消息 → 细线居中系统提示（B3 映射为单条 system text）
    const notice = parseSwitchNotice(message)
    if (notice !== null) {
      return <SwitchNotice notice={notice} />
    }
    return <SystemNote message={message} />
  }

  const isUser = message.role === 'user'
  const toolParts = message.parts.filter((part): part is ToolPart => part.type === 'tool')
  const inlineParts = message.parts.filter((part) => part.type !== 'tool')
  const pending = message.pending === true
  const stepPhase = stepPhaseOf(message)
  const usageText = messageUsageText(message)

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
          {stepPhase !== undefined ? (
            <span
              className={`ric-message__step ric-message__step--${stepPhase}`}
              data-testid="step-status"
              data-phase={stepPhase}
              aria-label={`步骤状态：${STEP_PHASE_LABEL[stepPhase]}`}
            >
              {STEP_PHASE_LABEL[stepPhase]}
            </span>
          ) : null}
          {pending ? (
            <span className="ric-message__pending-label">生成中…</span>
          ) : toolParts.length > 0 ? (
            <span className="ric-message__processed-chip">已处理</span>
          ) : null}
          <MessageTime createdAt={message.createdAt} />
        </header>
      ) : (
        <header className="ric-message__meta ric-message__meta--user">
          <span className="ric-message__author">你</span>
          <MessageTime createdAt={message.createdAt} />
        </header>
      )}
      <div className="ric-message__parts">
        {inlineParts.map((part, index) => renderPart(part, index))}
        {toolParts.length > 0 ? <ToolActivity tools={toolParts} pending={pending} /> : null}
        {pending && message.parts.length === 0 ? (
          <span className="ric-message__pending">正在思考…</span>
        ) : null}
      </div>
      {usageText !== null ? (
        <div
          className="ric-message__usage"
          data-testid="message-usage"
          style={{ fontSize: 12, color: 'var(--ric-text-secondary)', marginTop: 4 }}
        >
          {usageText}
        </div>
      ) : null}
    </article>
  )
}
