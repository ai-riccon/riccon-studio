import { DeleteOutlined, ReloadOutlined } from '@ant-design/icons'
import { Alert, Button, Empty, Spin, Tooltip } from 'antd'
import React from 'react'
import type { RError, SavedPermissionView } from '@riccon/shared'

/**
 * 已保存权限规则面板（T030/T031，设置「权限规则」页签）：
 * - 展示 always 规则（action/resource/updatedAt）；客户端不缓存，按工作空间查询引擎
 * - 撤销（二次确认在 SettingsDrawer）；撤销后引擎立即生效（再次触发重新询问）
 */

export function formatRuleTime(timestamp: number): string {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

export interface SavedPermissionsPanelProps {
  rules: SavedPermissionView[]
  loading?: boolean
  error?: RError | null
  disabled?: boolean
  onRefresh(): void
  onRemove(rule: SavedPermissionView): void
}

export default function SavedPermissionsPanel(
  props: SavedPermissionsPanelProps
): React.JSX.Element {
  return (
    <section className="ric-saved-permissions" aria-label="已保存的权限规则">
      <header className="ric-saved-permissions__header">
        <span className="ric-saved-permissions__hint">
          已保存规则由引擎持久化；撤销后再次触发同类操作将重新询问。
        </span>
        <Tooltip title="刷新">
          <Button
            size="small"
            type="text"
            icon={<ReloadOutlined />}
            aria-label="刷新权限规则"
            disabled={props.disabled === true}
            onClick={props.onRefresh}
          />
        </Tooltip>
      </header>

      {props.error !== null && props.error !== undefined ? (
        <Alert type="error" showIcon message={props.error.message} role="alert" />
      ) : null}

      {props.loading === true ? (
        <div className="ric-saved-permissions__loading">
          <Spin size="small" />
        </div>
      ) : props.rules.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无已保存的权限规则" />
      ) : (
        <ul className="ric-saved-permissions__list">
          {props.rules.map((rule) => (
            <li key={rule.id} className="ric-saved-permissions__item" data-rule-id={rule.id}>
              <span className="ric-saved-permissions__action">{rule.action}</span>
              <code className="ric-saved-permissions__resource">{rule.resource}</code>
              <span className="ric-saved-permissions__time" title={new Date(rule.updatedAt).toISOString()}>
                {formatRuleTime(rule.updatedAt)}
              </span>
              <Button
                size="small"
                type="text"
                danger
                icon={<DeleteOutlined />}
                aria-label={`撤销规则 ${rule.action} ${rule.resource}`}
                disabled={props.disabled === true}
                onClick={() => props.onRemove(rule)}
              >
                撤销
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
