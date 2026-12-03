import { SafetyCertificateOutlined } from '@ant-design/icons'
import { Button, Tag } from 'antd'
import React from 'react'
import type { PermissionDecision, PermissionRequestView } from '@riccon/shared'

/**
 * 权限审批卡片（T030；005 T017 方案 A 样式）：
 * - 操作（action）/资源（resources）/说明（message）/来源（source 不单独展示，保留契约字段）
 * - 三决策（拒绝 ghost danger / 总是允许 outline / 允许一次 primary）；决策中禁用防重复
 * - 快照 createdAt=0（permission.request.list 无事件时间），UI 不展示时间
 */

export interface PermissionCardProps {
  request: PermissionRequestView
  deciding?: boolean
  disabled?: boolean
  onDecide(decision: PermissionDecision): void
}

export default function PermissionCard(props: PermissionCardProps): React.JSX.Element {
  const { request } = props
  return (
    <section
      className="ric-permission"
      data-testid="permission-card"
      data-request-id={request.id}
      data-session-id={request.sessionID}
      role="alert"
      aria-label={`权限请求 ${request.action}`}
    >
      <header className="ric-permission__header">
        <SafetyCertificateOutlined className="ric-permission__icon" aria-hidden="true" />
        <span className="ric-permission__title">权限请求</span>
        <Tag className="ric-permission__action">{request.action}</Tag>
      </header>

      <div className="ric-permission__resources" aria-label="请求资源">
        {request.resources.map((resource) => (
          <code key={resource} className="ric-permission__resource">
            {resource}
          </code>
        ))}
      </div>

      {request.message !== undefined && request.message.length > 0 ? (
        <p className="ric-permission__message">{request.message}</p>
      ) : null}

      <footer className="ric-permission__actions">
        <Button
          size="small"
          type="text"
          danger
          className="ric-permission__reject"
          loading={props.deciding === true}
          disabled={props.disabled === true}
          aria-label="权限拒绝"
          onClick={() => props.onDecide('reject')}
        >
          拒绝
        </Button>
        <Button
          size="small"
          className="ric-permission__always"
          loading={props.deciding === true}
          disabled={props.disabled === true}
          aria-label="权限总是允许"
          onClick={() => props.onDecide('always')}
        >
          总是允许
        </Button>
        <Button
          size="small"
          type="primary"
          className="ric-permission__once"
          loading={props.deciding === true}
          disabled={props.disabled === true}
          aria-label="权限允许一次"
          onClick={() => props.onDecide('once')}
        >
          允许一次
        </Button>
      </footer>
    </section>
  )
}
