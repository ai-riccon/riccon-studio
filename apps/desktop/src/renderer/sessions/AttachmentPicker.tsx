import { CloseOutlined, PaperClipOutlined } from '@ant-design/icons'
import React from 'react'
import type { AttachmentRef } from '@riccon/shared'

/**
 * 附件选择与 chips（T026）：原生选择由 main 完成（工作空间 realpath/普通文件/≤10 个/≤20MB）；
 * 本组件仅触发 pick 与移除；错误提示由 Composer 统一展示。
 */

export function formatAttachmentSize(size: number): string {
  if (size < 1024) {
    return `${size} B`
  }
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`
  }
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

export interface AttachmentPickerProps {
  attachments: AttachmentRef[]
  disabled?: boolean
  picking?: boolean
  onPick(): void
  onRemove(attachment: AttachmentRef): void
}

export default function AttachmentPicker(props: AttachmentPickerProps): React.JSX.Element {
  const disabled = props.disabled === true || props.picking === true
  return (
    <div className="ric-attach" data-testid="attachment-picker">
      <button
        type="button"
        className="ric-attach__add"
        aria-label="添加附件"
        disabled={disabled}
        onClick={props.onPick}
      >
        <PaperClipOutlined />
        <span>{props.picking === true ? '选择中…' : '附件'}</span>
      </button>
      {props.attachments.length > 0 ? (
        <ul className="ric-attach__list">
          {props.attachments.map((attachment) => (
            <li key={attachment.path} className="ric-attach__chip" title={attachment.path}>
              <span className="ric-attach__name">{attachment.name}</span>
              <span className="ric-attach__size">{formatAttachmentSize(attachment.size)}</span>
              <button
                type="button"
                className="ric-attach__remove"
                aria-label={`移除附件 ${attachment.name}`}
                disabled={props.disabled === true}
                onClick={() => props.onRemove(attachment)}
              >
                <CloseOutlined />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
