import { ReloadOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Input } from 'antd'
import React from 'react'
import type { FileEntryView } from '@riccon/shared'
import { zhCN } from '../i18n/zh-CN'
import EmptyState from '../sessions/EmptyState'
import FileTree from './FileTree'
import type { FilePanelState } from './useFiles'

/**
 * 004 T012 右栏「工作区文件」面板壳（FR-016；design-decisions Q1/Q13/Q19）：
 * - 标题（视觉标题由 AppShell 面板头承载；此处 h2 仅供可访问性）+「筛选文件…」输入 + 刷新
 * - 空态：无活动工作空间 / 加载中 / 空目录；错误态：错误说明 + 重试（复用 EmptyState 基座）
 * - 工作空间切换重置由 useFiles 编排（setDirectory），本组件只消费状态
 * - B3：输入仅保持受控（搜索行为 T019/T020 接通）；文件点击仅选中（预览 T015+）
 */

export interface FilePanelProps {
  /** useFiles 控制器状态（data-model §3 FilePanelState）。 */
  view: FilePanelState
  /** 活动工作空间绝对路径；null=无（引导选择）。 */
  workspacePath: string | null
  /** 手动刷新（重载根目录，作废在途请求）。 */
  onRefresh: () => void
  /** 展开/折叠目录（懒加载由 useFiles 编排）。 */
  onToggleExpand: (path: string) => void
  /** 点击文件（B3 选中）。 */
  onSelect: (entry: FileEntryView) => void
  /** 搜索输入变化（T019 接通搜索；B3 仅受控）。 */
  onQueryChange: (query: string) => void
}

/** 输入事件取值（测试 tsconfig 无 DOM lib；与 models 组件同口径）。 */
function readInputValue(event: { target: unknown }): string {
  const target = event.target as { value?: unknown }
  return typeof target.value === 'string' ? target.value : ''
}

export default function FilePanel(props: FilePanelProps): React.JSX.Element {
  const rootEntries = props.view.childrenByPath['']
  const rootLoading = props.view.loadingPaths.includes('')
  const busy =
    props.workspacePath !== null &&
    props.view.error === null &&
    (rootLoading || rootEntries === undefined)

  const tree = (
    <FileTree
      childrenByPath={props.view.childrenByPath}
      expandedPaths={props.view.expandedPaths}
      loadingPaths={props.view.loadingPaths}
      selectedPath={props.view.selectedPath}
      onToggleExpand={props.onToggleExpand}
      onSelect={props.onSelect}
    />
  )

  let body: React.JSX.Element
  if (props.workspacePath === null) {
    body = (
      <EmptyState
        title={zhCN.files.noWorkspace}
        description="从左侧打开或切换工作空间后浏览文件"
      />
    )
  } else if (props.view.error !== null) {
    body = (
      <Alert
        type="error"
        showIcon
        message={zhCN.files.loadError}
        description={props.view.error.message}
        action={
          <Button size="small" danger onClick={props.onRefresh}>
            {zhCN.files.retry}
          </Button>
        }
      />
    )
  } else if (rootEntries === undefined) {
    body = <EmptyState tone="loading" title={zhCN.files.loading} />
  } else if (rootEntries.length === 0) {
    body = <EmptyState title={zhCN.files.empty} description={zhCN.files.emptyHint} />
  } else {
    body = tree
  }

  return (
    <section className="ric-files" aria-label={zhCN.files.panelTitle}>
      <h2 className="ric-visually-hidden">{zhCN.files.panelTitle}</h2>
      <div className="ric-files__toolbar">
        <Input
          size="small"
          allowClear
          prefix={<SearchOutlined />}
          placeholder={zhCN.files.filterPlaceholder}
          aria-label={zhCN.files.filterPlaceholder}
          value={props.view.query}
          disabled={props.workspacePath === null}
          onChange={(event) => {
            props.onQueryChange(readInputValue(event))
          }}
        />
        <Button
          size="small"
          type="text"
          icon={<ReloadOutlined />}
          aria-label={zhCN.files.refresh}
          title={zhCN.files.refresh}
          loading={rootLoading}
          disabled={props.workspacePath === null}
          onClick={props.onRefresh}
        />
      </div>
      <div className="ric-files__body" aria-busy={busy}>
        {body}
      </div>
    </section>
  )
}
