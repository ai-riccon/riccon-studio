import { zhCN } from '../i18n/zh-CN'
import React from 'react'
import { Select, Typography } from 'antd'
import type { ModelView } from '@riccon/shared'

/**
 * 003 T024 会话内模型选择（data-model.md §ModelView.enabled）：
 * - 按 provider 分组（视觉分组保留）；未认证/禁用模型置灰（disabled option + 原因标签）
 * - 生成中 disabled + 文案提示「生成中，暂不可切换」（不只靠颜色）
 * 纯展示组件：切换请求与回滚由 ChatPane/switch-actions 负责。
 */

export function modelOptionValue(model: { providerID: string; id: string }): string {
  return `${model.providerID}::${model.id}`
}

export function parseModelOptionValue(
  value: string
): { providerID: string; id: string } | null {
  const separator = value.indexOf('::')
  if (separator <= 0 || separator >= value.length - 2) {
    return null
  }
  return { providerID: value.slice(0, separator), id: value.slice(separator + 2) }
}

export interface GroupedModelOption {
  label: string
  title?: string
  options: Array<{ value: string; label: string; disabled: boolean }>
}

export function groupedModelOptions(models: readonly ModelView[]): GroupedModelOption[] {
  const groups = new Map<string, GroupedModelOption>()
  for (const model of models) {
    const option = {
      value: modelOptionValue(model),
      label: model.enabled ? model.name : `${model.name}（不可用）`,
      disabled: !model.enabled
    }
    const group = groups.get(model.providerID)
    if (group === undefined) {
      groups.set(model.providerID, { label: model.providerName, options: [option] })
    } else {
      group.options.push(option)
    }
  }
  return [...groups.values()]
}

export function modelDisplayName(
  models: readonly ModelView[],
  ref: { providerID: string; id: string } | undefined
): string | undefined {
  if (ref === undefined) {
    return undefined
  }
  const found = models.find(
    (model) => model.providerID === ref.providerID && model.id === ref.id
  )
  return found?.name ?? ref.id
}

export interface ModelSelectProps {
  models: ModelView[]
  value?: { providerID: string; id: string }
  busy?: boolean
  switching?: boolean
  disabled?: boolean
  onChange(model: { providerID: string; id: string }): void
}

export default function ModelSelect(props: ModelSelectProps): React.JSX.Element {
  const disabled = props.disabled === true || props.busy === true || props.switching === true
  return (
    <div className="ric-model-select" data-testid="model-select" data-busy={props.busy === true}>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {zhCN.sessionControls.modelLabel}
      </Typography.Text>
      <Select
        aria-label={zhCN.sessionControls.modelSelectAria}
        size="small"
        style={{ minWidth: 150, maxWidth: 220 }}
        placeholder={zhCN.sessionControls.modelSelectAria}
        disabled={disabled}
        title={props.busy === true ? zhCN.sessionControls.busyModelTitle : undefined}
        value={props.value !== undefined ? modelOptionValue(props.value) : undefined}
        options={groupedModelOptions(props.models)}
        // 006 T002（LOCAL-DEBT-002）：目录未含当前引用时显示 id（无 provider 前缀、无占位）；
        // value 协议不变（providerID::id）；目录加载完成后自动显示展示名。
        labelRender={(option) => {
          const parsed =
            typeof option.value === 'string' ? parseModelOptionValue(option.value) : null
          return modelDisplayName(props.models, parsed ?? props.value) ?? ''
        }}
        onChange={(next?: string) => {
          if (next === undefined) {
            return
          }
          const parsed = parseModelOptionValue(next)
          if (parsed !== null) {
            props.onChange(parsed)
          }
        }}
      />
      {props.busy === true ? (
        <Typography.Text
          type="secondary"
          style={{ fontSize: 12 }}
          data-testid="model-select-busy"
        >
          {zhCN.sessionControls.busyHint}
        </Typography.Text>
      ) : null}
    </div>
  )
}
