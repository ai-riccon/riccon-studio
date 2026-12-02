import { PlusOutlined } from '@ant-design/icons'
import { Empty, Spin } from 'antd'
import React from 'react'
import type { SessionView } from '@riccon/shared'
import SessionItem from './SessionItem'
import SessionSearch from './SessionSearch'

/**
 * 会话侧栏（T017；005 T016 方案 A 样式）：
 * 分组（运行中/最近）、搜索、已归档筛选、选中 pill、运行脉冲、待审批角标。
 * 纯展示组件；数据/动作由 App 注入（引擎查询与状态收敛在 App/session-actions）。
 */

export interface SessionSidebarProps {
  sessions: SessionView[]
  activeSessionID: string | null
  search: string
  showArchived: boolean
  loading?: boolean
  disabled?: boolean
  /** 005 T047：新建会话不可用原因（禁用时作为可读提示；由 App 按引擎/工作空间状态注入）。 */
  createDisabledReason?: string | null
  permissionCountBySession?: Record<string, number>
  onSearchChange(value: string): void
  onToggleArchived(): void
  onCreate(): void
  onSelectSession(sessionID: string): void
  onRename(session: SessionView): void
  onArchive(session: SessionView): void
  onDelete(session: SessionView): void
}

function sortedByUpdatedAt(sessions: SessionView[]): SessionView[] {
  return [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)
}

export default function SessionSidebar(props: SessionSidebarProps): React.JSX.Element {
  const sessions = sortedByUpdatedAt(props.sessions)
  const running = sessions.filter(
    (session) => session.status === 'busy' || session.status === 'retry'
  )
  const recent = sessions.filter(
    (session) => session.status !== 'busy' && session.status !== 'retry'
  )
  const groups: Array<{ title: string; items: SessionView[] }> = [
    { title: '运行中', items: running },
    { title: props.showArchived ? '已归档' : '最近', items: recent }
  ].filter((group) => group.items.length > 0)

  const emptyText =
    props.showArchived
      ? '没有已归档的会话'
      : props.search.trim().length > 0
        ? '未找到匹配会话'
        : '尚无会话'

  // 005 T047：无工作空间/引擎未就绪时新建按钮禁用，并用 title 给出可执行原因
  const createDisabled = props.disabled === true
  const createDisabledReason = createDisabled
    ? (props.createDisabledReason ?? '引擎未就绪或未打开工作空间，暂不能新建会话')
    : null

  return (
    <section className="ric-sessions" aria-label="会话列表">
      <button
        type="button"
        className="ric-sidebar__new"
        aria-label="新建会话"
        disabled={createDisabled}
        aria-disabled={createDisabled ? 'true' : undefined}
        title={createDisabledReason ?? undefined}
        onClick={props.onCreate}
      >
        <PlusOutlined aria-hidden="true" />
        <span>新建会话</span>
      </button>

      <SessionSearch
        value={props.search}
        onChange={props.onSearchChange}
        showArchived={props.showArchived}
        onToggleArchived={props.onToggleArchived}
      />

      <div className="ric-sessions__list" role="list">
        {props.loading === true ? (
          <div className="ric-sessions__loading">
            <Spin size="small" />
          </div>
        ) : groups.length === 0 ? (
          <div className="ric-sessions__empty">
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.title} className="ric-sessions__group">
              <div className="ric-sessions__group-title" data-running={group.title === '运行中'}>
                {group.title === '运行中' ? (
                  <span className="ric-sessions__pulse" aria-hidden="true" />
                ) : null}
                <span>{group.title}</span>
              </div>
              <ul className="ric-sessions__group-list">
                {group.items.map((session) => (
                  <SessionItem
                    key={session.id}
                    session={session}
                    active={session.id === props.activeSessionID}
                    permissionCount={props.permissionCountBySession?.[session.id] ?? 0}
                    disabled={props.disabled === true}
                    onSelect={() => props.onSelectSession(session.id)}
                    onRename={() => props.onRename(session)}
                    onArchive={() => props.onArchive(session)}
                    onDelete={() => props.onDelete(session)}
                  />
                ))}
              </ul>
            </div>
          ))
        )}
      </div>
    </section>
  )
}
