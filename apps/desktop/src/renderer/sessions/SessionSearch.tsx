import { InboxOutlined, SearchOutlined } from '@ant-design/icons'
import { Button, Input } from 'antd'
import React from 'react'

/**
 * 会话搜索与归档筛选（T017）：搜索走引擎 search（按标题，App 防抖调用）；
 * 「已归档」筛选切换（默认仅显示未归档）。
 */

export interface SessionSearchProps {
  value: string
  onChange(value: string): void
  showArchived: boolean
  onToggleArchived(): void
}

export default function SessionSearch(props: SessionSearchProps): React.JSX.Element {
  return (
    <div className="ric-sessions__search">
      <Input
        allowClear
        size="small"
        prefix={<SearchOutlined />}
        placeholder="搜索会话"
        aria-label="搜索会话"
        value={props.value}
        onChange={(event) =>
          props.onChange((event.target as unknown as { value: string }).value)
        }
      />
      <Button
        size="small"
        type={props.showArchived ? 'primary' : 'text'}
        icon={<InboxOutlined />}
        aria-pressed={props.showArchived}
        aria-label="显示已归档"
        onClick={props.onToggleArchived}
      >
        已归档
      </Button>
    </div>
  )
}
