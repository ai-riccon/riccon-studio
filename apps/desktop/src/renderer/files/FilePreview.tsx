import {
  ArrowLeftOutlined,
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
import { formatBytes, splitPathSegments } from './format'
import type { FilePreviewState } from './useFiles'

/**
 * 004 T015 中央画布文件预览（FR-016；design-decisions Q4/Q11/Q19；data-model §1 FilePreviewView）：
 * - 头部：返回对话、面包屑「工作空间 › 相对路径」、大小/修改时间（本地；外部 null 时隐藏）、
 *   刷新、复制路径、复制相对路径；「用系统应用打开」仅本地（localActions）
 * - 文本：行号 + 等宽不折行（样式契约）；UTF-8 标注；截断提示（本地含总大小，外部仅前缀）
 * - 图片：内嵌 <img>（Blob URL 由 useFiles 生成/回收）；二进制/超限：类型/大小/说明
 * - 纯展示组件；动作经回调交由容器执行（复制/系统打开）
 */

export interface FilePreviewProps {
  /** useFiles 预览状态（data-model §3 FilePreviewState）。 */
  state: FilePreviewState
  /** bundled 本地工作空间 → 显示「用系统应用打开」；外部模式隐藏。 */
  localActions: boolean
  onBack: () => void
  onRefresh: () => void
  onCopyPath: () => void
  onCopyRelativePath: () => void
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
  if (preview.kind === 'text') {
    items.push(zhCN.files.utf8)
  } else if (preview.kind === 'image') {
    items.push(preview.mime)
  } else if (preview.mimeHint !== null) {
    items.push(preview.mimeHint)
  }
  return items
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
      <header className="ric-file-preview__header">
        <Tooltip title={zhCN.files.backToChat}>
          <Button
            size="small"
            type="text"
            icon={<ArrowLeftOutlined />}
            aria-label={zhCN.files.backToChat}
            onClick={props.onBack}
          />
        </Tooltip>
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
          <Tooltip title={zhCN.files.copyRelativePath}>
            <Button
              size="small"
              type="text"
              icon={<CopyOutlined />}
              aria-label={zhCN.files.copyRelativePath}
              disabled={!hasTarget}
              onClick={props.onCopyRelativePath}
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
        </span>
      </header>
      <div className="ric-file-preview__body">
        <PreviewBody state={state} onRefresh={props.onRefresh} />
      </div>
    </section>
  )
}
