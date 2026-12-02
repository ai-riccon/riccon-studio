import React from 'react'

/**
 * 推理分部分（T022）：可折叠；生成中默认展开，完成后默认折叠。
 */

export interface ReasoningPartProps {
  text: string
  completed?: boolean
}

export default function ReasoningPart(props: ReasoningPartProps): React.JSX.Element {
  const completed = props.completed === true
  return (
    <details className="ric-reasoning" data-part="reasoning" open={!completed}>
      <summary className="ric-reasoning__summary">
        推理过程{completed ? '（已完成）' : '（进行中）'}
      </summary>
      <div className="ric-reasoning__text">{props.text}</div>
    </details>
  )
}
