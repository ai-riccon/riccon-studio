import {
  CloseOutlined,
  CopyOutlined,
  ExportOutlined,
  FileExclamationOutlined,
  ReloadOutlined
} from '@ant-design/icons'
import { Alert, Button, Spin, Tooltip } from 'antd'
import React from 'react'
import type {
  FileImagePreview,
  FilePreviewView,
  FileTextPreview,
  FileUnavailablePreview
} from '@riccon/shared'
import { zhCN } from '../i18n/zh-CN'
import { formatBytes, previewStatusMeta, splitPathSegments } from './format'
import type { FilePreviewState } from './useFiles'

/**
 * 005 T021 文件预览中栏（FR-037；data-model §4.4）：
 * - 编辑器式头部：关闭、路径、「体积 · 修改时间」、刷新、复制绝对路径、外部打开
 *   （相对路径复制保留在树/搜索右键菜单，不保留重复按钮）
 * - 文本：行号 + 等宽不折行；截断提示；底部状态栏（语言/编码/换行/只读）
 * - 图片：内嵌 <img>（Blob URL 由 useFiles 生成/回收）；二进制/超限：类型/大小/说明 + 只读
 * - 纯展示组件；动作经回调交由容器执行
 */

export interface FilePreviewProps {
  /** useFiles 预览状态（data-model §3 FilePreviewState）。 */
  state: FilePreviewState
  /** bundled 本地工作空间 → 显示「用系统应用打开」；外部模式隐藏。 */
  localActions: boolean
  onClose: () => void
  onRefresh: () => void
  onCopyPath: () => void
  onOpenWithSystem: () => void
}

/** epoch ms → 本地 `YYYY-MM-DD HH:mm`；null/非法 → null（外部模式不展示）。 */
export function formatModifiedAt(modifiedAt: number | null): string | null {
  if (modifiedAt === null || !Number.isFinite(modifiedAt)) {
    return null
  }
  const date = new Date(modifiedAt)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

function Breadcrumb(props: { path: string }): React.JSX.Element {
  const segments = splitPathSegments(props.path)
  return (
    <nav className="ric-file-preview__breadcrumb" aria-label={zhCN.files.previewBreadcrumbAria}>
      <span className="ric-file-preview__crumb-root">{zhCN.files.previewWorkspaceRoot}</span>
      {segments.map((segment, index) => (
        <React.Fragment key={`${index}-${segment}`}>
          <span className="ric-file-preview__crumb-sep" aria-hidden="true">
            ›
          </span>
          <span
            className={
              index === segments.length - 1
                ? 'ric-file-preview__crumb-current'
                : 'ric-file-preview__crumb-segment'
            }
            title={segment}
          >
            {segment}
          </span>
        </React.Fragment>
      ))}
    </nav>
  )
}

function previewMeta(preview: FilePreviewView): string[] {
  const items: string[] = []
  if (preview.size !== null) {
    items.push(formatBytes(preview.size))
  }
  const modified = formatModifiedAt(preview.modifiedAt)
  if (modified !== null) {
    items.push(zhCN.files.modifiedAt(modified))
  }
  return items
}

/** 005 T021：底部状态栏（语言/编码/换行/只读；非文本显示类型与只读）。 */
function StatusBar(props: { preview: FilePreviewView | null }): React.JSX.Element | null {
  if (props.preview === null) {
    return null
  }
  const meta = previewStatusMeta(props.preview)
  const items = [
    meta.language,
    meta.encoding,
    meta.eol,
    zhCN.preview.statusBar.readOnly
  ].filter((item): item is string => item !== null)
  return (
    <footer className="ric-file-preview__statusbar" data-testid="preview-statusbar">
      {items.join(' · ')}
    </footer>
  )
}

function TextBody(props: { preview: FileTextPreview }): React.JSX.Element {
  const { preview } = props
  const lines = preview.text.split('\n')
  return (
    <>
      {preview.truncated ? (
        <div className="ric-file-preview__notice" role="status">
          {preview.size !== null
            ? zhCN.files.truncatedWithSize(formatBytes(preview.size))
            : zhCN.files.truncatedOnly}
        </div>
      ) : null}
      <div className="ric-file-preview__code" role="region" aria-label={zhCN.files.previewContent}>
        {lines.map((line, index) => (
          <div className="ric-file-preview__line" key={index}>
            <span className="ric-file-preview__line-number" aria-hidden="true">
              {index + 1}
            </span>
            <span className="ric-file-preview__line-text">{line.length > 0 ? line : '\u00a0'}</span>
          </div>
        ))}
      </div>
    </>
  )
}

function ImageBody(props: {
  preview: FileImagePreview
  imageUrl: string | null
}): React.JSX.Element {
  if (props.imageUrl === null) {
    return (
      <div className="ric-file-preview__center">
        <Spin tip={zhCN.files.previewLoading}>
          <div className="ric-file-preview__spin-anchor" />
        </Spin>
      </div>
    )
  }
  return (
    <div className="ric-file-preview__image-wrap">
      <img
        className="ric-file-preview__image"
        src={props.imageUrl}
        alt={props.preview.name}
        draggable={false}
      />
    </div>
  )
}

function UnavailableBody(props: { preview: FileUnavailablePreview }): React.JSX.Element {
  const details = [
    props.preview.size !== null ? formatBytes(props.preview.size) : null,
    props.preview.mimeHint
  ].filter((item): item is string => item !== null)
  return (
    <div className="ric-file-preview__unavailable">
      <FileExclamationOutlined className="ric-file-preview__unavailable-icon" aria-hidden="true" />
      <p className="ric-file-preview__reason">{props.preview.reason}</p>
      {details.length > 0 ? (
        <p className="ric-file-preview__details">{details.join(' · ')}</p>
      ) : null}
      <p className="ric-file-preview__path">{props.preview.path}</p>
    </div>
  )
}

function PreviewBody(props: {
  state: FilePreviewState
  onRefresh: () => void
}): React.JSX.Element {
  const { state } = props
  if (state.status === 'loading') {
    return (
      <div className="ric-file-preview__center">
        <Spin tip={zhCN.files.previewLoading}>
          <div className="ric-file-preview__spin-anchor" />
        </Spin>
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="ric-file-preview__center">
        <Alert
          className="ric-file-preview__alert"
          type="error"
          showIcon
          message={zhCN.files.previewError}
          description={state.error?.message ?? null}
          action={
            <Button size="small" danger onClick={props.onRefresh}>
              {zhCN.files.retry}
            </Button>
          }
        />
      </div>
    )
  }
  if (state.status === 'ready' && state.preview !== null) {
    const preview = state.preview
    switch (preview.kind) {
      case 'text':
        return <TextBody preview={preview} />
      case 'image':
        return <ImageBody preview={preview} imageUrl={state.imageUrl} />
      case 'binary':
      case 'too-large':
        return <UnavailableBody preview={preview} />
      default:
        return <div className="ric-file-preview__placeholder">{zhCN.files.previewSelectHint}</div>
    }
  }
  return <div className="ric-file-preview__placeholder">{zhCN.files.previewSelectHint}</div>
}

export default function FilePreview(props: FilePreviewProps): React.JSX.Element {
  const { state } = props
  const displayPath = state.preview?.path ?? state.target?.path ?? null
  const meta = state.preview !== null ? previewMeta(state.preview) : []
  const busy = state.status === 'loading'
  const hasTarget = state.target !== null

  return (
    <section
      className="ric-file-preview"
      aria-label={zhCN.files.previewTitle}
      data-status={state.status}
      data-kind={state.preview?.kind ?? 'none'}
    >
      {/* 006 T006（LOCAL-DEBT-005）：窄档（@container <560px）隐藏 meta 后，原生 title 仍可读出「体积 · 修改时间」 */}
      <header
        className="ric-file-preview__header"
        title={meta.join(' · ') || undefined}
      >
        {displayPath !== null ? <Breadcrumb path={displayPath} /> : <span className="ric-file-preview__breadcrumb" />}
        {meta.length > 0 ? (
          <span className="ric-file-preview__meta" aria-label={zhCN.files.previewMetaAria}>
            {meta.join(' · ')}
          </span>
        ) : null}
        <span className="ric-file-preview__actions">
          <Tooltip title={zhCN.files.refresh}>
            <Button
              size="small"
              type="text"
              icon={<ReloadOutlined />}
              aria-label={zhCN.files.refresh}
              loading={busy}
              disabled={!hasTarget}
              onClick={props.onRefresh}
            />
          </Tooltip>
          <Tooltip title={zhCN.files.copyPath}>
            <Button
              size="small"
              type="text"
              icon={<CopyOutlined />}
              aria-label={zhCN.files.copyPath}
              disabled={!hasTarget}
              onClick={props.onCopyPath}
            />
          </Tooltip>
          {props.localActions ? (
            <Tooltip title={zhCN.files.openWithSystem}>
              <Button
                size="small"
                type="text"
                icon={<ExportOutlined />}
                aria-label={zhCN.files.openWithSystem}
                disabled={!hasTarget}
                onClick={props.onOpenWithSystem}
              />
            </Tooltip>
          ) : null}
          <Tooltip title={zhCN.files.closePreview}>
            <Button
              size="small"
              type="text"
              icon={<CloseOutlined />}
              aria-label={zhCN.files.closePreview}
              onClick={props.onClose}
            />
          </Tooltip>
        </span>
      </header>
      <div className="ric-file-preview__body">
        <PreviewBody state={state} onRefresh={props.onRefresh} />
      </div>
      <StatusBar preview={state.preview} />
    </section>
  )
}
