import React from 'react'
import type { FilePart as FilePartView } from '@riccon/shared'

/**
 * 文件分部分（T022）：用户消息附件引用（名称/大小/mime）；不发起网络或本地读取。
 */

function formatSize(size: number | undefined): string | null {
  if (size === undefined) {
    return null
  }
  if (size < 1024) {
    return `${size} B`
  }
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`
  }
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

export interface FilePartProps {
  part: FilePartView
}

export default function FilePart(props: FilePartProps): React.JSX.Element {
  const label = props.part.name ?? props.part.uri
  const size = formatSize(props.part.size)
  return (
    <div className="ric-file" data-part="file" title={props.part.uri}>
      <span className="ric-file__name">{label}</span>
      {props.part.mime !== undefined ? (
        <span className="ric-file__mime">{props.part.mime}</span>
      ) : null}
      {size !== null ? <span className="ric-file__size">{size}</span> : null}
    </div>
  )
}
