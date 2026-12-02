import { zhCN } from '../i18n/zh-CN'
import React from 'react'
import { CheckCircleFilled, ToolOutlined } from '@ant-design/icons'
import { Alert, Button, Space, Tag, Typography } from 'antd'
import type { ModelCostView, ModelView, RError } from '@riccon/shared'
import EmptyState from '../sessions/EmptyState'

/**
 * 003 T020 模型列表（data-model.md §ModelView.cost/enabled/status、§ModelCostView）：
 * - 按 provider 分组；展示能力（tools）、上下文窗口、价格（USD / 1M tokens，不换算）
 * - 未认证/禁用 provider 的模型置灰不可选，并给出原因（不只靠颜色）
 * - 设为默认（写入 settings.models.defaultModel；由 ModelsSection 接线）
 */

export interface ModelGroup {
  providerID: string
  providerName: string
  models: ModelView[]
}

export function groupModelsByProvider(models: readonly ModelView[]): ModelGroup[] {
  const groups = new Map<string, ModelGroup>()
  for (const model of models) {
    const group = groups.get(model.providerID)
    if (group === undefined) {
      groups.set(model.providerID, {
        providerID: model.providerID,
        providerName: model.providerName,
        models: [model]
      })
    } else {
      group.models.push(model)
    }
  }
  return [...groups.values()]
}

/** 上下文窗口：1,000,000 → 1M；128,000 → 128K；其它原样数字。 */
export function formatContextWindow(limit: number): string {
  if (!Number.isFinite(limit) || limit <= 0) {
    return '—'
  }
  if (limit >= 1_000_000) {
    return `${Number((limit / 1_000_000).toFixed(1))}M`
  }
  if (limit >= 1000) {
    return `${Number((limit / 1000).toFixed(1))}K`
  }
  return String(limit)
}

/** USD/1M tokens 原值展示（小数去尾 0，最多 4 位）。 */
export function formatUsdPerMillion(value: number): string {
  if (!Number.isFinite(value)) {
    return '—'
  }
  return Number(value.toFixed(4)).toString()
}

export function formatModelCost(cost: readonly ModelCostView[]): string {
  if (cost.length === 0) {
    return zhCN.models.priceMissing
  }
  return cost
    .map((tier) => {
      const parts = [
        `${zhCN.usage.input} $${formatUsdPerMillion(tier.input)}`,
        `${zhCN.usage.output} $${formatUsdPerMillion(tier.output)}`
      ]
      if (tier.cacheRead !== undefined) {
        parts.push(`${zhCN.usage.cacheRead} $${formatUsdPerMillion(tier.cacheRead)}`)
      }
      if (tier.cacheWrite !== undefined) {
        parts.push(`${zhCN.usage.cacheWrite} $${formatUsdPerMillion(tier.cacheWrite)}`)
      }
      return parts.join(' / ')
    })
    .join('；')
}

/** 置灰原因（enabled 为 false 时）：provider 认证/启用态叠加结果。 */
export function modelDisabledReason(model: ModelView): string | null {
  return model.enabled ? null : zhCN.models.disabledReason
}

export function isDefaultModel(
  model: ModelView,
  target: { providerID: string; id: string } | null
): boolean {
  return target !== null && target.providerID === model.providerID && target.id === model.id
}

/** 003 T039：输入/输出模态展示（中文映射；空列表 → null 不显示）。 */
export function formatModalities(modalities: readonly string[]): string | null {
  if (modalities.length === 0) {
    return null
  }
  return modalities.map((value) => zhCN.models.modality[value] ?? value).join('/')
}

/** 003 T041：默认模型可用性（不在列表=已删除；enabled=false=未认证/禁用）。 */
export type DefaultUnavailableReason = 'deleted' | 'disabled'

export interface DefaultModelAvailability {
  available: boolean
  reason: DefaultUnavailableReason | null
  message: string | null
}

export function defaultModelAvailability(
  models: readonly ModelView[],
  target: { providerID: string; id: string } | null
): DefaultModelAvailability {
  if (target === null) {
    return { available: true, reason: null, message: null }
  }
  const found = models.find(
    (model) => model.providerID === target.providerID && model.id === target.id
  )
  if (found === undefined) {
    return {
      available: false,
      reason: 'deleted',
      message: zhCN.models.defaultUnavailableDeleted
    }
  }
  if (!found.enabled) {
    return {
      available: false,
      reason: 'disabled',
      message: zhCN.models.defaultUnavailableDisabled
    }
  }
  return { available: true, reason: null, message: null }
}

export const MODEL_STATUS_LABEL: Record<ModelView['status'], string> = {
  active: zhCN.models.status.active,
  alpha: zhCN.models.status.alpha,
  beta: zhCN.models.status.beta,
  deprecated: zhCN.models.status.deprecated
}

export interface ModelListProps {
  models: ModelView[]
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: RError | null
  defaultModel: { providerID: string; id: string } | null
  saving?: boolean
  onSetDefault(model: ModelView): void
  onRetry?(): void
}

export default function ModelList(props: ModelListProps): React.JSX.Element {
  const { models, status, error, defaultModel } = props

  const header = (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        margin: '12px 0 8px'
      }}
    >
      <Typography.Title level={5} style={{ margin: 0 }}>
        {zhCN.models.listTitle}
      </Typography.Title>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {zhCN.models.priceHint}
      </Typography.Text>
    </div>
  )

  if (models.length === 0) {
    const state =
      status === 'loading' || status === 'idle' ? (
        <EmptyState title={zhCN.models.loading} tone="loading" />
      ) : status === 'error' ? (
        <EmptyState
          title={zhCN.models.loadError}
          description={error?.message ?? zhCN.provider.loadErrorHint}
          tone="error"
          action={
            props.onRetry !== undefined ? (
              <Button size="small" onClick={props.onRetry}>
                {zhCN.common.retry}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <EmptyState title={zhCN.models.empty} description={zhCN.models.emptyHint} />
      )
    return (
      <section data-testid="model-list">
        {header}
        {state}
      </section>
    )
  }

  const defaultAvailability = defaultModelAvailability(models, defaultModel)

  return (
    <section data-testid="model-list">
      {header}
      {defaultAvailability.message !== null ? (
        <Alert
          type="warning"
          showIcon
          data-testid="default-model-unavailable"
          data-reason={defaultAvailability.reason ?? undefined}
          message={zhCN.models.defaultUnavailableTitle}
          description={defaultAvailability.message}
          style={{ marginBottom: 8 }}
        />
      ) : null}
      {groupModelsByProvider(models).map((group) => (
        <div key={group.providerID} data-testid="model-group" data-provider-id={group.providerID}>
          <Typography.Text strong style={{ fontSize: 13 }}>
            {group.providerName}
          </Typography.Text>
          <Space direction="vertical" size={4} style={{ width: '100%', marginTop: 4 }}>
            {group.models.map((model) => {
              const disabledReason = modelDisabledReason(model)
              const isDefault = isDefaultModel(model, defaultModel)
              const inputModalities = formatModalities(model.inputModalities)
              const outputModalities = formatModalities(model.outputModalities)
              return (
                <div
                  key={model.id}
                  data-testid="model-item"
                  data-model-id={model.id}
                  data-provider-id={model.providerID}
                  data-enabled={model.enabled}
                  data-default={isDefault}
                  aria-disabled={!model.enabled}
                  style={{
                    border: '1px solid var(--ric-border)',
                    borderRadius: 8,
                    background: model.enabled ? 'var(--ric-surface)' : 'var(--ric-surface-subtle)',
                    color: model.enabled ? 'var(--ric-text)' : 'var(--ric-text-tertiary)',
                    padding: '8px 10px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <Space size={6} wrap>
                      <Typography.Text
                        className="ric-truncate"
                        title={model.name}
                        style={{
                          // T050：inline span 的 max-width 不生效（ellipsis 失效）→ 显式 inline-block
                          display: 'inline-block',
                          maxWidth: 280,
                          color: model.enabled ? 'var(--ric-text)' : 'var(--ric-text-tertiary)'
                        }}
                      >
                        {model.name}
                      </Typography.Text>
                      {isDefault ? (
                        <Tag color="green" icon={<CheckCircleFilled />} data-testid="model-default">
                          {zhCN.models.defaultTag}
                        </Tag>
                      ) : null}
                      {model.status !== 'active' ? (
                        <Tag data-testid="model-status">{zhCN.models.status[model.status]}</Tag>
                      ) : null}
                    </Space>
                    <div style={{ fontSize: 12, color: 'var(--ric-text-secondary)', marginTop: 2 }}>
                      {model.tools ? (
                        <span style={{ marginRight: 8 }}>
                          <ToolOutlined aria-hidden="true" /> {zhCN.models.tools}
                        </span>
                      ) : null}
                      <span>{zhCN.models.context} {formatContextWindow(model.contextLimit)}</span>
                      {inputModalities !== null || outputModalities !== null ? (
                        <span style={{ marginLeft: 8 }} data-testid="model-modalities">
                          {inputModalities !== null
                            ? `${zhCN.models.modalitiesInput} ${inputModalities}`
                            : ''}
                          {inputModalities !== null && outputModalities !== null ? ' · ' : ''}
                          {outputModalities !== null
                            ? `${zhCN.models.modalitiesOutput} ${outputModalities}`
                            : ''}
                        </span>
                      ) : null}
                      <span
                        className="ric-truncate"
                        title={formatModelCost(model.cost)}
                        style={{ marginLeft: 8, maxWidth: 280, display: 'inline-block', verticalAlign: 'bottom' }}
                      >
                        {formatModelCost(model.cost)}
                      </span>
                    </div>
                    {disabledReason !== null ? (
                      <div
                        style={{ fontSize: 12, color: 'var(--ric-text-secondary)', marginTop: 2 }}
                        data-testid="model-disabled-reason"
                      >
                        {disabledReason}
                      </div>
                    ) : null}
                  </div>
                  <Button
                    size="small"
                    disabled={!model.enabled || isDefault || props.saving === true}
                    loading={props.saving === true && !isDefault}
                    aria-label={
                      isDefault
                        ? zhCN.models.alreadyDefaultAria(model.name)
                        : zhCN.models.setDefaultAria(model.name)
                    }
                    onClick={() => props.onSetDefault(model)}
                  >
                    {isDefault ? zhCN.models.defaultTag : zhCN.models.setDefault}
                  </Button>
                </div>
              )
            })}
          </Space>
        </div>
      ))}
    </section>
  )
}
