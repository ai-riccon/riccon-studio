import React from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

/**
 * 文本分部分（T022）：Markdown + GFM（表格/任务列表/删除线）。
 * 安全基线（research R5）：不启用 rehype-raw，raw HTML 按文本转义；链接由 001
 * setWindowOpenHandler 统一外跳（应用内导航拒绝）。
 */

export interface TextPartProps {
  text: string
}

export default function TextPart(props: TextPartProps): React.JSX.Element {
  return (
    <div className="ric-markdown" data-part="text">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{props.text}</ReactMarkdown>
    </div>
  )
}
