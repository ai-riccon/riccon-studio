import { zhCN } from '../i18n/zh-CN'
import React from 'react'
import { Select, Typography } from 'antd'
import type { AgentView } from '@riccon/shared'

/**
 * 003 T024 会话内 Agent 选择（data-model.md §AgentView.mode/hidden）：
 * - 排除 subagent 与 hidden（与引擎 UI 同规则）
 * - 生成中 disabled + 文案提示（不只靠颜色）
 */

export function selectableAgents(agents: readonly AgentView[]): AgentView[] {
  return agents.filter((agent) => agent.mode !== 'subagent' && !agent.hidden)
}

export function agentDisplayName(
  agents: readonly AgentView[],
  agentID: string | undefined
): string | undefined {
  if (agentID === undefined) {
    return undefined
  }
  return agents.find((agent) => agent.id === agentID)?.name ?? agentID
}

export interface AgentSelectProps {
  agents: AgentView[]
  value?: string
  busy?: boolean
  switching?: boolean
  disabled?: boolean
  onChange(agentID: string): void
}

export default function AgentSelect(props: AgentSelectProps): React.JSX.Element {
  const disabled = props.disabled === true || props.busy === true || props.switching === true
  return (
    <div className="ric-agent-select" data-testid="agent-select" data-busy={props.busy === true}>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {zhCN.sessionControls.agentLabel}
      </Typography.Text>
      <Select
        aria-label={zhCN.sessionControls.agentSelectAria}
        size="small"
        style={{ minWidth: 120, maxWidth: 200 }}
        placeholder={zhCN.sessionControls.defaultAgent}
        disabled={disabled}
        title={props.busy === true ? zhCN.sessionControls.busyAgentTitle : undefined}
        value={props.value}
        options={selectableAgents(props.agents).map((agent) => ({
          value: agent.id,
          label: agent.name
        }))}
        onChange={(next?: string) => {
          if (next !== undefined) {
            props.onChange(next)
          }
        }}
      />
      {props.busy === true ? (
        <Typography.Text
          type="secondary"
          style={{ fontSize: 12 }}
          data-testid="agent-select-busy"
        >
          {zhCN.sessionControls.busyHint}
        </Typography.Text>
      ) : null}
    </div>
  )
}
