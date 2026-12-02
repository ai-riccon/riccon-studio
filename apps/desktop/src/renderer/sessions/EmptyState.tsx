import { InboxOutlined } from '@ant-design/icons'
import { Button, Spin } from 'antd'
import React, { type ReactNode } from 'react'

/**
 * 空/加载/错误/禁用状态统一基座（T040）：同一 tokens；线性图标 + 一句引导 + 主操作。
 */

export type EmptyStateTone = 'default' | 'loading' | 'error' | 'disabled'

export interface EmptyStateProps {
  title: string
  description?: ReactNode
  action?: ReactNode
  icon?: ReactNode
  tone?: EmptyStateTone
}

export default function EmptyState(props: EmptyStateProps): React.JSX.Element {
  const tone = props.tone ?? 'default'
  return (
    <section
      className={`ric-empty-state ric-empty-state--${tone}`}
      data-testid="empty-state"
      data-tone={tone}
      aria-live="polite"
    >
      <div className="ric-empty-state__icon" aria-hidden="true">
        {tone === 'loading' ? <Spin size="small" /> : (props.icon ?? <InboxOutlined />)}
      </div>
      <h3 className="ric-empty-state__title">{props.title}</h3>
      {props.description !== undefined ? (
        <p className="ric-empty-state__description">{props.description}</p>
      ) : null}
      {props.action !== undefined ? (
        <div className="ric-empty-state__action">{props.action}</div>
      ) : null}
    </section>
  )
}

export function EmptyStateActionButton(props: {
  label: string
  disabled?: boolean
  onClick?: () => void
}): React.JSX.Element {
  return (
    <Button
      type="primary"
      size="small"
      disabled={props.disabled === true}
      onClick={props.onClick}
    >
      {props.label}
    </Button>
  )
}
