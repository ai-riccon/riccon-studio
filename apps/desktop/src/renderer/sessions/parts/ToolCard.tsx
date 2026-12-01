import React from 'react'
import type { ToolPart } from '@riccon/shared'

/**
 * 工具卡片（T022/T023）：折叠 + 状态 chip（文字+图标，不只靠颜色）+ 错误摘要。
 * 2.4.3 tool 事件不含工具名 → 空串占位「工具」；message.updated/终态快照补齐名称。
 */

const STATUS_META: Record<ToolPart['status'], { label: string; symbol: string }> = {
  streaming: { label: '准备中', symbol: '…' },
  running: { label: '运行中', symbol: '↻' },
  completed: { label: '完成', symbol: '✓' },
  error: { label: '失败', symbol: '✕' }
}

function formatInput(input: unknown): string {
  if (typeof input === 'string') {
    return input
  }
  try {
    return JSON.stringify(input, null, 2)
  } catch {
    return String(input)
  }
}

export interface ToolCardProps {
  part: ToolPart
}

export default function ToolCard(props: ToolCardProps): React.JSX.Element {
  const name = props.part.name.length > 0 ? props.part.name : '工具'
  const meta = STATUS_META[props.part.status]
  const open = props.part.status === 'streaming' || props.part.status === 'running'
  return (
    <details className="ric-tool" data-part="tool" data-tool-id={props.part.id} open={open}>
      <summary className="ric-tool__summary">
        <span
          className={`ric-tool__status ric-tool__status--${props.part.status}`}
          aria-hidden="true"
        >
          {meta.symbol}
        </span>
        <span className="ric-tool__name">{name}</span>
        <span className="ric-tool__chip">{meta.label}</span>
        <span className="ric-tool__ellipsis">…</span>
      </summary>
      <div className="ric-tool__body">
        {props.part.input !== undefined ? (
          <pre className="ric-tool__input">{formatInput(props.part.input)}</pre>
        ) : null}
        {props.part.error !== undefined ? (
          <div className="ric-tool__error" role="alert">
            错误：{props.part.error}
          </div>
        ) : null}
        {props.part.output !== undefined && props.part.output.length > 0 ? (
          <pre className="ric-tool__output">{props.part.output}</pre>
        ) : null}
      </div>
    </details>
  )
}
