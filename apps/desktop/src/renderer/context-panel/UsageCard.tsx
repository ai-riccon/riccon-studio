import { zhCN } from '../i18n/zh-CN'
import React from 'react'
import { COST_DISPLAY_DECIMALS, type SessionView, type TokenUsageView } from '@riccon/shared'

/**
 * 003 T029 会话累计用量卡（data-model.md §UsageEvent.cost、§TokenUsageView）：
 * - 数据源：usage 事件（store sessionUsage 覆盖）优先；快照（SessionView.cost/tokens）校正
 * - cost USD 固定 4 位小数（COST_DISPLAY_DECIMALS，不换算）；tokens 千分位
 * - 新会话 0 值可显示（$0.0000 / 0）；无会话显示空态；NaN 防护
 */

export interface SessionUsageLike {
  cost: number
  tokens: TokenUsageView
}

export const ZERO_TOKEN_USAGE: TokenUsageView = {
  input: 0,
  output: 0,
  reasoning: 0,
  cacheRead: 0,
  cacheWrite: 0
}

export function formatCostUsd(cost: number): string {
  const safe = Number.isFinite(cost) ? cost : 0
  return `$${safe.toLocaleString('en-US', {
    minimumFractionDigits: COST_DISPLAY_DECIMALS,
    maximumFractionDigits: COST_DISPLAY_DECIMALS
  })}`
}

export function formatTokenCount(value: number): string {
  return (Number.isFinite(value) ? value : 0).toLocaleString('en-US')
}

/** 会话快照中的用量（SessionView.cost/tokens；旧快照缺省 → null）。 */
export function usageFromSession(session: SessionView | null): SessionUsageLike | null {
  if (session === null) {
    return null
  }
  if (session.cost === undefined && session.tokens === undefined) {
    return null
  }
  return { cost: session.cost ?? 0, tokens: session.tokens ?? ZERO_TOKEN_USAGE }
}

/** tokens 总量（T040：cost 相等时用于快照校正，覆盖零成本模型丢事件场景）。 */
export function totalTokens(tokens: TokenUsageView): number {
  return (
    tokens.input + tokens.output + tokens.reasoning + tokens.cacheRead + tokens.cacheWrite
  )
}

/**
 * 快照校正：事件值通常最新；快照累计成本更高时以快照为准；
 * 成本相等（含零成本模型）时比较 tokens 总量，快照更高则采用快照（SC-007）。
 */
export function resolveUsage(
  session: SessionView | null,
  live: SessionUsageLike | null | undefined
): SessionUsageLike | null {
  const snapshot = usageFromSession(session)
  if (live === null || live === undefined) {
    return snapshot
  }
  if (snapshot === null) {
    return live
  }
  if (snapshot.cost > live.cost) {
    return snapshot
  }
  if (snapshot.cost < live.cost) {
    return live
  }
  return totalTokens(snapshot.tokens) > totalTokens(live.tokens) ? snapshot : live
}

export function isZeroUsage(usage: SessionUsageLike): boolean {
  return (
    usage.cost === 0 &&
    usage.tokens.input === 0 &&
    usage.tokens.output === 0 &&
    usage.tokens.reasoning === 0 &&
    usage.tokens.cacheRead === 0 &&
    usage.tokens.cacheWrite === 0
  )
}

export interface UsageCardProps {
  session: SessionView | null
  usage?: SessionUsageLike | null
}

function UsageRow(props: { label: string; value: string; testID?: string }): React.JSX.Element {
  return (
    <div className="ric-context__row" data-testid={props.testID}>
      <span className="ric-context__row-label">{props.label}</span>
      <span className="ric-context__row-value">{props.value}</span>
    </div>
  )
}

export default function UsageCard(props: UsageCardProps): React.JSX.Element {
  const usage = resolveUsage(props.session, props.usage ?? null)

  if (props.session === null || usage === null) {
    return (
      <div className="ric-usage-card" data-testid="usage-card" data-empty="true">
        <div className="ric-context__row ric-context__row--empty" data-testid="usage-empty">
          {zhCN.usage.empty}
        </div>
      </div>
    )
  }

  const tokens = usage.tokens
  return (
    <div className="ric-usage-card" data-testid="usage-card" data-empty={isZeroUsage(usage)}>
      <div className="ric-usage-card__title">{zhCN.usage.title}</div>
      <UsageRow label={zhCN.usage.cost} value={formatCostUsd(usage.cost)} testID="usage-cost" />
      <UsageRow label={zhCN.usage.input} value={formatTokenCount(tokens.input)} testID="usage-token-input" />
      <UsageRow label={zhCN.usage.output} value={formatTokenCount(tokens.output)} testID="usage-token-output" />
      <UsageRow
        label={zhCN.usage.reasoning}
        value={formatTokenCount(tokens.reasoning)}
        testID="usage-token-reasoning"
      />
      <UsageRow
        label={zhCN.usage.cacheRead}
        value={formatTokenCount(tokens.cacheRead)}
        testID="usage-token-cache-read"
      />
      <UsageRow
        label={zhCN.usage.cacheWrite}
        value={formatTokenCount(tokens.cacheWrite)}
        testID="usage-token-cache-write"
      />
    </div>
  )
}
