import { Badge } from 'antd'
import React from 'react'

/**
 * 待处理权限角标（T030/T031）：count<=0/未定义不渲染；用于会话行与工作空间切换器。
 */

export interface PermissionBadgeProps {
  count?: number
  className?: string
}

export default function PermissionBadge(props: PermissionBadgeProps): React.JSX.Element | null {
  const count = props.count ?? 0
  if (count <= 0) {
    return null
  }
  return <Badge count={count} size="small" className={props.className} />
}
