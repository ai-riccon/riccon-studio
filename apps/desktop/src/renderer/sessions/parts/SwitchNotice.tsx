import { zhCN } from '../../i18n/zh-CN'
import React from 'react'
import type { MessageView } from '@riccon/shared'

/**
 * 003 T026 切换系统提示（data-model.md §ModelSwitchNotice）：
 * B3 将 model-switched/agent-switched 消息映射为 system MessageView（单条 text：
 * 「已切换模型至 <id>」/「已切换 Agent 至 <id>」）；此处识别并渲染细线居中提示。
 */

export interface SwitchNoticeData {
  kind: 'model' | 'agent'
  target: string
}

const MODEL_SWITCH_PATTERN = /^已切换模型至 (.+)$/
const AGENT_SWITCH_PATTERN = /^已切换 Agent 至 (.+)$/

export function parseSwitchNotice(message: MessageView): SwitchNoticeData | null {
  if (message.role !== 'system') {
    return null
  }
  const texts = message.parts
    .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
    .map((part) => part.text.trim())
  if (texts.length !== 1) {
    return null
  }
  const model = MODEL_SWITCH_PATTERN.exec(texts[0] ?? '')
  if (model !== null && model[1] !== undefined) {
    return { kind: 'model', target: model[1] }
  }
  const agent = AGENT_SWITCH_PATTERN.exec(texts[0] ?? '')
  if (agent !== null && agent[1] !== undefined) {
    return { kind: 'agent', target: agent[1] }
  }
  return null
}

export interface SwitchNoticeProps {
  notice: SwitchNoticeData
}

export default function SwitchNotice(props: SwitchNoticeProps): React.JSX.Element {
  const prefix =
    props.notice.kind === 'model'
      ? zhCN.switchNotice.modelPrefix
      : zhCN.switchNotice.agentPrefix
  return (
    <div
      className="ric-switch-notice"
      data-testid="switch-notice"
      data-kind={props.notice.kind}
      role="note"
    >
      <span className="ric-switch-notice__line" aria-hidden="true" />
      <span className="ric-switch-notice__text">
        {prefix} {props.notice.target}
      </span>
      <span className="ric-switch-notice__line" aria-hidden="true" />
    </div>
  )
}
