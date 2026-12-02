import { zhCN } from '../i18n/zh-CN'
import { SendOutlined, StopOutlined } from '@ant-design/icons'
import { Button, Select, Typography } from 'antd'
import React, { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AttachmentRef, DeliveryMode, ModelView, RError } from '@riccon/shared'
import AttachmentPicker from './AttachmentPicker'

/**
 * US3 Composer（T025，FR-012）：
 * - 多行自增高（44–180px）、Enter 发送 / Shift+Enter 换行、IME 组合态不误发
 * - 附件 chips（AttachmentPicker）；生成中 queue（默认）/steer 分段切换
 * - 停止/深色圆形发送按钮；焦点环/错误提示
 * 提交与乐观消息状态由 composer-state 管理（ChatPane 注入）。
 */

export const COMPOSER_MIN_HEIGHT = 44
export const COMPOSER_MAX_HEIGHT = 180

export function shouldSubmitOnKey(input: {
  key: string
  shiftKey?: boolean
  isComposing?: boolean
}): boolean {
  return input.key === 'Enter' && input.shiftKey !== true && input.isComposing !== true
}

export function computeComposerHeight(scrollHeight: number): number {
  if (!Number.isFinite(scrollHeight)) {
    return COMPOSER_MIN_HEIGHT
  }
  return Math.min(Math.max(scrollHeight, COMPOSER_MIN_HEIGHT), COMPOSER_MAX_HEIGHT)
}

interface ResizableTextarea {
  scrollHeight: number
  style: { height: string }
}

function resizeTextarea(element: ResizableTextarea | null): void {
  if (element === null) {
    return
  }
  element.style.height = 'auto'
  element.style.height = `${computeComposerHeight(element.scrollHeight)}px`
}

export interface ComposerProps {
  busy: boolean
  disabled?: boolean
  mode: DeliveryMode
  onModeChange(mode: DeliveryMode): void
  attachments: AttachmentRef[]
  picking?: boolean
  queued?: Array<{ id: string; text: string }>
  error?: RError | null
  onPickAttachments(): void
  onRemoveAttachment(attachment: AttachmentRef): void
  onSend(text: string): Promise<boolean>
  onStop(): void
  /** 003：工具栏模型/Agent 选择器（有会话时由 ChatPane 注入）。 */
  toolbar?: ReactNode
}

/** 003 T022：无会话/新建会话的模型选择（临时选择仅本次创建，不写回默认设置）。 */
export function modelSelectValue(model: { providerID: string; id: string }): string {
  return `${model.providerID}::${model.id}`
}

export function parseModelSelectValue(value: string): { providerID: string; id: string } | null {
  const separator = value.indexOf('::')
  if (separator <= 0 || separator >= value.length - 2) {
    return null
  }
  return { providerID: value.slice(0, separator), id: value.slice(separator + 2) }
}

export interface NoSessionModelOption {
  value: string
  label: string
  disabled: boolean
}

/**
 * 扁平选项（label 含 provider 名以支持搜索过滤；分组 dropdown 在 rc-select
 * 分组 + optionFilterProp 下不可搜索，T022 仅要求可临时选择）。
 */
export function buildNoSessionModelOptions(
  models: readonly ModelView[]
): NoSessionModelOption[] {
  return models.map((model) => ({
    value: modelSelectValue(model),
    label: model.enabled
      ? `${model.name}（${model.providerName}）`
      : `${model.name}（${model.providerName}）· 不可用`,
    disabled: !model.enabled
  }))
}

export interface NoSessionModelPickerProps {
  models: ModelView[]
  /** 当前有效选择：默认模型或用户临时选择；null = 未设置默认。 */
  value: { providerID: string; id: string } | null
  onChange(value: { providerID: string; id: string } | null): void
  disabled?: boolean
  loading?: boolean
}

export function NoSessionModelPicker(props: NoSessionModelPickerProps): React.JSX.Element {
  return (
    <div data-testid="no-session-model-picker">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {zhCN.sessionControls.temporaryModel}
        </Typography.Text>
        <Select
          aria-label={zhCN.sessionControls.temporaryAria}
          style={{ minWidth: 240, maxWidth: 280 }}
          size="small"
          allowClear
          showSearch
          optionFilterProp="label"
          placeholder={zhCN.sessionControls.followDefault}
          loading={props.loading === true}
          disabled={props.disabled === true}
          value={props.value !== null ? modelSelectValue(props.value) : undefined}
          options={buildNoSessionModelOptions(props.models)}
          onChange={(next?: string) => {
            props.onChange(next === undefined ? null : parseModelSelectValue(next))
          }}
        />
      </div>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {zhCN.sessionControls.temporaryHint}
      </Typography.Text>
    </div>
  )
}

export default function Composer(props: ComposerProps): React.JSX.Element {
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const composingRef = useRef(false)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  const disabled = props.disabled === true

  useEffect(() => {
    if (draft.length === 0) {
      resizeTextarea(textareaRef.current as unknown as ResizableTextarea | null)
    }
  }, [draft])

  const submit = async (): Promise<void> => {
    const text = draft.trim()
    if (disabled || sending || text.length === 0) {
      return
    }
    setSending(true)
    try {
      const ok = await props.onSend(text)
      if (ok) {
        setDraft('')
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <footer className="ric-composer" data-testid="composer">
      {props.queued !== undefined && props.queued.length > 0 ? (
        <div className="ric-composer__queue" data-testid="composer-queue">
          {props.queued.map((item) => (
            <div key={item.id} className="ric-composer__queue-item" title={item.text}>
              <span className="ric-composer__queue-tag">排队中</span>
              <span className="ric-composer__queue-text">{item.text}</span>
            </div>
          ))}
        </div>
      ) : null}

      <AttachmentPicker
        attachments={props.attachments}
        disabled={disabled}
        picking={props.picking === true}
        onPick={props.onPickAttachments}
        onRemove={props.onRemoveAttachment}
      />

      <textarea
        ref={textareaRef}
        className="ric-composer__input"
        aria-label="消息输入"
        placeholder="输入消息，Enter 发送，Shift+Enter 换行"
        rows={1}
        disabled={disabled}
        value={draft}
        onChange={(event) => {
          const target = event.target as unknown as ResizableTextarea & { value: string }
          setDraft(target.value)
          resizeTextarea(target)
        }}
        onCompositionStart={() => {
          composingRef.current = true
        }}
        onCompositionEnd={() => {
          composingRef.current = false
        }}
        onKeyDown={(event) => {
          const native = event.nativeEvent as { isComposing?: boolean }
          if (
            shouldSubmitOnKey({
              key: event.key,
              shiftKey: event.shiftKey,
              isComposing: composingRef.current || native.isComposing === true
            })
          ) {
            event.preventDefault()
            void submit()
          }
        }}
      />

      {props.error !== null && props.error !== undefined ? (
        <div className="ric-composer__error" role="alert">
          {props.error.message}
        </div>
      ) : null}

      <div className="ric-composer__toolbar">
        {props.toolbar !== undefined ? (
          <div className="ric-composer__selectors">{props.toolbar}</div>
        ) : null}
        {props.busy ? (
          <div className="ric-composer__delivery" role="group" aria-label="投递方式">
            <button
              type="button"
              className={`ric-composer__segment ${props.mode === 'queue' ? 'is-active' : ''}`}
              aria-label="队列投递"
              aria-pressed={props.mode === 'queue'}
              onClick={() => props.onModeChange('queue')}
            >
              排队
            </button>
            <button
              type="button"
              className={`ric-composer__segment ${props.mode === 'steer' ? 'is-active' : ''}`}
              aria-label="插话投递"
              aria-pressed={props.mode === 'steer'}
              onClick={() => props.onModeChange('steer')}
            >
              插话
            </button>
          </div>
        ) : (
          <span className="ric-composer__hint">Enter 发送 · Shift+Enter 换行</span>
        )}
        <div className="ric-composer__actions">
          {props.busy ? (
            <Button
              className="ric-composer__stop"
              shape="circle"
              danger
              icon={<StopOutlined />}
              aria-label="中断生成"
              onClick={props.onStop}
            />
          ) : null}
          <Button
            className="ric-composer__send"
            shape="circle"
            type="primary"
            icon={<SendOutlined />}
            aria-label="发送消息"
            disabled={disabled || sending || draft.trim().length === 0}
            loading={sending}
            onClick={() => {
              void submit()
            }}
          />
        </div>
      </div>
    </footer>
  )
}
