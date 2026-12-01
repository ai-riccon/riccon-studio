import { Button } from 'antd'
import React from 'react'
import type { ChatConnectionState } from '@riccon/shared'

/**
 * US5 连接状态横幅（T034）：
 * - connected 时隐藏；connecting/reconnecting 提示进度（含尝试次数）
 * - failed 展示可操作错误 + 重试；disconnected（引擎未就绪）提示未连接
 * - 文案与颜色均来自主题 tokens；不遮挡对话操作（置于对话区顶部）
 */

export function connectionBannerText(
  connection: ChatConnectionState,
  engineReady = false
): string | null {
  switch (connection.status) {
    case 'connected':
      return null
    case 'connecting':
      return '正在连接引擎…'
    case 'reconnecting':
      return connection.attempt !== undefined && connection.attempt > 0
        ? `连接中断，正在重连…（第 ${connection.attempt} 次）`
        : '连接中断，正在重连…'
    case 'failed':
      return connection.error?.message ?? '事件流连接失败，请重试'
    default:
      // T048③：引擎已就绪而事件流尚未连上时，不显示「引擎未连接」（避免与顶栏矛盾）
      return engineReady ? '正在连接引擎…' : '引擎未连接'
  }
}

export interface ConnectionBannerProps {
  connection: ChatConnectionState
  /** 引擎运行时是否 ready（ready + disconnected → “正在连接引擎…”）。 */
  engineReady?: boolean
  onRetry?: () => void
}

export default function ConnectionBanner(
  props: ConnectionBannerProps
): React.JSX.Element | null {
  const text = connectionBannerText(props.connection, props.engineReady === true)
  if (text === null) {
    return null
  }
  const failed = props.connection.status === 'failed'
  return (
    <div
      className={`ric-connection-banner ric-connection-banner--${props.connection.status}`}
      data-testid="connection-banner"
      data-status={props.connection.status}
      role="status"
      aria-live="polite"
    >
      <span className="ric-connection-banner__dot" aria-hidden="true" />
      <span className="ric-connection-banner__text">{text}</span>
      {failed && props.onRetry !== undefined ? (
        <Button size="small" aria-label="重新连接" onClick={props.onRetry}>
          重试
        </Button>
      ) : null}
    </div>
  )
}
