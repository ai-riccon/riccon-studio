import {
  AppstoreOutlined,
  LinkOutlined,
  PaperClipOutlined,
  SafetyCertificateOutlined,
  ToolOutlined
} from '@ant-design/icons'
import React, { type ReactNode } from 'react'
import type {
  AttachmentRef,
  MessageView,
  PermissionRequestView,
  SessionView,
  ToolPartStatus
} from '@riccon/shared'
import { zhCN } from '../i18n/zh-CN'
import UsageCard, { type SessionUsageLike } from './UsageCard'

/**
 * 右侧上下文面板（T038，FR-034；005 T019 方案 A 样式）：
 * 会话概览 / 待处理权限 / 工具活动 / 附件 / 来源。
 * 分区标题灰 + 线性图标 + 计数；紧凑行；状态 chip。
 * 005：scratch 会话「来源」显示「临时工作空间」而非绝对路径（FR-040(f)，不展示 PII）。
 */

export interface ContextToolActivity {
  id: string
  name: string
  status: ToolPartStatus
  messageID: string
}

export function collectToolActivities(
  messages: readonly MessageView[],
  limit = 5
): ContextToolActivity[] {
  const activities: ContextToolActivity[] = []
  for (const message of messages) {
    for (const part of message.parts) {
      if (part.type === 'tool') {
        activities.push({
          id: part.id,
          name: part.name.length > 0 ? part.name : '工具',
          status: part.status,
          messageID: message.id
        })
      }
    }
  }
  return activities.slice(-limit)
}

const TOOL_STATUS_LABEL: Record<ToolPartStatus, string> = {
  streaming: '准备中',
  running: '运行中',
  completed: '完成',
  error: '失败'
}

function formatBytes(size: number): string {
  if (size < 1024) {
    return `${size} B`
  }
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`
  }
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
    date.getMinutes()
  )}`
}

function Section(props: {
  icon: ReactNode
  title: string
  count: number
  children: ReactNode
}): React.JSX.Element {
  return (
    <section className="ric-context__section" aria-label={props.title}>
      <header className="ric-context__section-header">
        <span className="ric-context__section-icon" aria-hidden="true">
          {props.icon}
        </span>
        <span className="ric-context__section-title">{props.title}</span>
        <span className="ric-context__section-count">{props.count}</span>
      </header>
      <div className="ric-context__section-body">{props.children}</div>
    </section>
  )
}

function EmptyRow(props: { text: string }): React.JSX.Element {
  return <div className="ric-context__row ric-context__row--empty">{props.text}</div>
}

export interface ContextPanelProps {
  session: SessionView | null
  messages: MessageView[]
  pendingPermissions: PermissionRequestView[]
  attachments: AttachmentRef[]
  workspacePath: string | null
  /** 当前工作空间会话数（可选；无则不展示）。 */
  sessionCount?: number
  /** 003：会话累计用量（usage 事件；快照校正由 UsageCard 处理）。 */
  usage?: SessionUsageLike | null
  /** 005：活动空间为临时工作空间时，来源显示「临时工作空间」而非绝对路径（FR-040(f)）。 */
  scratchWorkspace?: boolean
}

export default function ContextPanel(props: ContextPanelProps): React.JSX.Element {
  const tools = collectToolActivities(props.messages)
  const toolCount = props.messages.reduce(
    (total, message) => total + message.parts.filter((part) => part.type === 'tool').length,
    0
  )
  const statusText =
    props.session === null
      ? '—'
      : props.session.archived
        ? '已归档'
        : props.session.status === 'busy'
          ? '运行中'
          : props.session.status === 'retry'
            ? '重试中'
            : '空闲'
  const statusTone =
    props.session === null || props.session.archived
      ? 'muted'
      : props.session.status === 'busy'
        ? 'ok'
        : props.session.status === 'retry'
          ? 'warn'
          : 'muted'

  return (
    <div className="ric-context-panel" data-testid="context-panel" aria-label="上下文面板内容">
      <Section icon={<AppstoreOutlined />} title="会话概览" count={props.session === null ? 0 : 1}>
        {props.session === null ? (
          <EmptyRow text="未选择会话" />
        ) : (
          <>
            <div className="ric-context__row">
              <span className="ric-context__row-label">状态</span>
              <span
                className={`ric-context__row-value ric-context__chip ric-context__chip--${statusTone}`}
                data-status={props.session.status}
              >
                {statusText}
              </span>
            </div>
            <div className="ric-context__row">
              <span className="ric-context__row-label">消息</span>
              <span className="ric-context__row-value">{props.messages.length} 条</span>
            </div>
            {props.sessionCount !== undefined ? (
              <div className="ric-context__row">
                <span className="ric-context__row-label">会话数</span>
                <span className="ric-context__row-value">{props.sessionCount}</span>
              </div>
            ) : null}
            <UsageCard session={props.session} usage={props.usage ?? null} />
          </>
        )}
      </Section>

      <Section
        icon={<SafetyCertificateOutlined />}
        title="待处理权限"
        count={props.pendingPermissions.length}
      >
        {props.pendingPermissions.length === 0 ? (
          <EmptyRow text="暂无待处理权限" />
        ) : (
          props.pendingPermissions.map((request) => (
            <div key={request.id} className="ric-context__row" data-request-id={request.id}>
              <span className="ric-context__row-label">{request.action}</span>
              <span className="ric-context__row-value ric-context__row-value--truncate">
                {request.resources[0] ?? '—'}
              </span>
            </div>
          ))
        )}
      </Section>

      <Section icon={<ToolOutlined />} title="工具活动" count={toolCount}>
        {tools.length === 0 ? (
          <EmptyRow text="暂无工具活动" />
        ) : (
          tools.map((tool) => (
            <div key={`${tool.messageID}-${tool.id}`} className="ric-context__row">
              <span className="ric-context__row-label">{tool.name}</span>
              <span
                className={`ric-context__row-value ric-context__tool-status ric-context__tool-status--${tool.status}`}
              >
                {TOOL_STATUS_LABEL[tool.status]}
              </span>
            </div>
          ))
        )}
      </Section>

      <Section icon={<PaperClipOutlined />} title="附件" count={props.attachments.length}>
        {props.attachments.length === 0 ? (
          <EmptyRow text="暂无待发送附件" />
        ) : (
          props.attachments.map((attachment) => (
            <div key={attachment.path} className="ric-context__row" title={attachment.path}>
              <span className="ric-context__row-label ric-context__row-value--truncate">
                {attachment.name}
              </span>
              <span className="ric-context__row-value">{formatBytes(attachment.size)}</span>
            </div>
          ))
        )}
      </Section>

      <Section icon={<LinkOutlined />} title="来源" count={props.workspacePath === null ? 0 : 1}>
        {props.workspacePath === null ? (
          <EmptyRow text="未打开工作空间" />
        ) : props.scratchWorkspace === true ? (
          <div className="ric-context__source" data-testid="context-source-scratch">
            {zhCN.scratch.label}
          </div>
        ) : (
          <div className="ric-context__source" title={props.workspacePath}>
            {props.workspacePath}
          </div>
        )}
      </Section>
    </div>
  )
}

export { formatTime }
