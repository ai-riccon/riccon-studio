import { zhCN } from '../i18n/zh-CN'
import React, { useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * 对话头部（T037）：面包屑（工作空间 / 会话标题）+ 绿色状态 pill（空闲/运行中计时）+ 操作槽。
 * 计时格式参照 Qoder 实窗「正在执行中 · 1m09s」。
 */

export function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}m${String(seconds).padStart(2, '0')}s`
}

export function workspaceLabel(directory: string): string {
  const normalized = directory.replace(/[\\/]+$/, '')
  const parts = normalized.split(/[\\/]/)
  return parts[parts.length - 1] ?? normalized
}

function useElapsed(startedAt: number | null): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (startedAt === null) {
      return
    }
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [startedAt])
  return startedAt === null ? 0 : Math.max(0, now - startedAt)
}

export interface ChatHeaderProps {
  title: string
  directory: string
  busy: boolean
  /** 生成开始时间（busy=true 时传入；用于运行计时）。 */
  startedAt?: number | null
  /** 003：当前模型/Agent 只读徽标（与 store 同源）。 */
  modelLabel?: string
  agentLabel?: string
  switching?: boolean
  actions?: ReactNode
}

export default function ChatHeader(props: ChatHeaderProps): React.JSX.Element {
  const elapsed = useElapsed(props.busy ? (props.startedAt ?? null) : null)
  const startedRef = useRef<number | null>(null)
  if (props.busy && startedRef.current === null) {
    startedRef.current = props.startedAt ?? Date.now()
  }
  if (!props.busy) {
    startedRef.current = null
  }

  return (
    <header className="ric-chat-header" data-testid="chat-header">
      <div className="ric-chat-header__crumbs">
        <span className="ric-chat-header__workspace">{workspaceLabel(props.directory)}</span>
        <span className="ric-chat-header__separator" aria-hidden="true">
          /
        </span>
        <span className="ric-chat-header__title" title={props.title}>
          {props.title}
        </span>
      </div>
      <div className="ric-chat-header__actions">
        {props.modelLabel !== undefined || props.agentLabel !== undefined ? (
          <span
            className="ric-chat-header__badges"
            data-testid="header-badges"
            aria-busy={props.switching === true}
          >
            <span
              className="ric-chat-header__badge ric-truncate"
              data-testid="header-model"
              title={`${zhCN.sessionControls.headerModel}${props.modelLabel ?? '—'}`}
            >
              {zhCN.sessionControls.headerModel}{props.modelLabel ?? '—'}
            </span>
            <span
              className="ric-chat-header__badge ric-truncate"
              data-testid="header-agent"
              title={`${zhCN.sessionControls.headerAgent}${props.agentLabel ?? zhCN.sessionControls.defaultAgent}`}
            >
              {zhCN.sessionControls.headerAgent}{props.agentLabel ?? zhCN.sessionControls.defaultAgent}
            </span>
          </span>
        ) : null}
        {props.busy ? (
          <span
            className="ric-chat-header__status ric-chat-header__status--busy"
            data-testid="generation-running"
          >
            <span className="ric-chat-header__dot" aria-hidden="true" />
            正在执行中 · {formatElapsed(elapsed)}
          </span>
        ) : (
          <span className="ric-chat-header__status ric-chat-header__status--idle">
            <span className="ric-chat-header__dot" aria-hidden="true" />
            空闲
          </span>
        )}
        {props.actions}
      </div>
    </header>
  )
}
