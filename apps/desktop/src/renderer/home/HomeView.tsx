import {
  FileTextOutlined,
  MessageOutlined,
  ThunderboltOutlined,
  ToolOutlined
} from '@ant-design/icons'
import { Button } from 'antd'
import React, { useState } from 'react'
import type { ModelView, RError } from '@riccon/shared'
import { zhCN } from '../i18n/zh-CN'
import Composer from '../sessions/Composer'
import { HOME_SUGGESTIONS, type HomeSuggestionIcon } from './suggestions'

/**
 * 005 T011/T013 主页（FR-039；contracts/ui-contract.md §3/§4）：
 * - 问候标题 + 副标题 + 2×2 建议卡 + 居中 Composer；建议卡点击填入标题并聚焦（不发送）
 * - 引擎未就绪：Composer 禁用 + 状态提示
 * - 无启用模型：发送禁用 + 「设置 → 模型」可操作引导
 * - 无真实工作目录：附件禁用（tooltip：发送首条后可用）；有真实目录可用
 * - 模型 chip 只读展示默认模型（未设默认时显示引擎默认）
 */

export interface HomeViewProps {
  engineReady: boolean
  models: ModelView[]
  modelsLoading?: boolean
  defaultModel: { providerID: string; id: string } | null
  /** 有真实活动目录时为 true（附件可用）。 */
  attachmentsEnabled: boolean
  error?: RError | null
  onSend(text: string): Promise<boolean>
  onOpenModelSettings(): void
}

const SUGGESTION_ICONS: Record<HomeSuggestionIcon, React.ReactNode> = {
  msg: <MessageOutlined />,
  wrench: <ToolOutlined />,
  file: <FileTextOutlined />,
  sparkle: <ThunderboltOutlined />
}

/** 存在至少一个启用模型（FR-039(f)：无启用模型时禁用发送）。 */
export function hasEnabledModel(models: readonly ModelView[]): boolean {
  return models.some((model) => model.enabled)
}

/** 只读模型 chip 文案（默认模型优先；未设默认时「引擎默认模型」）。 */
export function describeHomeModel(
  models: readonly ModelView[],
  defaultModel: { providerID: string; id: string } | null
): string {
  if (!hasEnabledModel(models)) {
    return zhCN.home.noModel
  }
  if (defaultModel === null) {
    return zhCN.home.modelDefaultFallback
  }
  const matched = models.find(
    (model) => model.providerID === defaultModel.providerID && model.id === defaultModel.id
  )
  return matched !== undefined
    ? `${matched.name}（${matched.providerName}）`
    : zhCN.home.modelDefaultFallback
}

export default function HomeView(props: HomeViewProps): React.JSX.Element {
  const [draft, setDraft] = useState('')
  const [focusToken, setFocusToken] = useState(0)

  const modelReady = hasEnabledModel(props.models)
  const modelsLoading = props.modelsLoading === true
  // 目录重拉（models:invalidate）期间保留既有可用模型 → 不阻塞发送
  const canSend = props.engineReady && modelReady

  const applySuggestion = (title: string): void => {
    setDraft(title)
    setFocusToken((token) => token + 1)
  }

  return (
    <div className="ric-home" data-testid="home">
      <div className="ric-home__content">
        <h1 className="ric-home__greeting">{zhCN.home.greeting}</h1>
        <p className="ric-home__subtitle">{zhCN.home.subtitle}</p>

        <div className="ric-home__suggestions" role="list" aria-label={zhCN.home.suggestionHint}>
          {HOME_SUGGESTIONS.map((card) => (
            <button
              key={card.id}
              type="button"
              role="listitem"
              className="ric-home__suggestion"
              data-testid="suggestion-card"
              data-suggestion-id={card.id}
              aria-label={`${card.title}：${card.description}`}
              onClick={() => applySuggestion(card.title)}
            >
              <span
                className="ric-home__suggestion-icon"
                data-icon={card.icon}
                aria-hidden="true"
              >
                {SUGGESTION_ICONS[card.icon]}
              </span>
              <span className="ric-home__suggestion-title">{card.title}</span>
              <span className="ric-home__suggestion-description">{card.description}</span>
            </button>
          ))}
        </div>

        <div className="ric-home__composer" data-testid="home-composer">
          <Composer
            busy={false}
            disabled={!props.engineReady}
            mode="queue"
            onModeChange={() => undefined}
            attachments={[]}
            queued={[]}
            error={props.error ?? null}
            onPickAttachments={() => undefined}
            onRemoveAttachment={() => undefined}
            onSend={props.onSend}
            onStop={() => undefined}
            value={draft}
            onChange={setDraft}
            focusToken={focusToken}
            canSend={canSend}
            attachmentsDisabledReason={
              props.attachmentsEnabled ? null : zhCN.home.attachmentsAfterFirst
            }
            toolbar={
              <span className="ric-home__model-chip" data-testid="home-model-chip">
                {describeHomeModel(props.models, props.defaultModel)}
              </span>
            }
          />
        </div>

        {!props.engineReady ? (
          <div className="ric-home__notice" role="status">
            {zhCN.home.engineNotReady}
          </div>
        ) : null}

        {props.engineReady && !modelsLoading && !modelReady ? (
          <div className="ric-home__notice ric-home__notice--warning" role="alert">
            <span>{zhCN.models.guidance}</span>
            <Button type="link" size="small" onClick={props.onOpenModelSettings}>
              {zhCN.home.openModelSettings}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
