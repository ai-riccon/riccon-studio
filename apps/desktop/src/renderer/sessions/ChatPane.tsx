import { message } from 'antd'
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  MAX_ATTACHMENTS,
  isRError,
  type AgentView,
  type AttachmentRef,
  type MessagePageView,
  type ModelView,
  type MessageView,
  type PermissionDecision,
  type PermissionRequestView,
  type RError,
  type SessionView
} from '@riccon/shared'
import AgentSelect, { agentDisplayName } from '../models/AgentSelect'
import { modelUnavailableGuidance } from '../models/model-guidance'
import ModelSelect, { modelDisplayName } from '../models/ModelSelect'
import PermissionCard from '../permissions/PermissionCard'
import ChatHeader from './ChatHeader'
import Composer from './Composer'
import { createComposerController, pendingToMessageView } from './composer-state'
import MessageList from './MessageList'
import { requestAgentSwitch, requestModelSwitch } from './switch-actions'
import { mergeWithOverlays, useMessageWindow } from './useMessageWindow'

/**
 * 会话对话面板（US2 + US3）：
 * - 历史分页/虚拟滚动 + 流式覆盖合并（US2）
 * - 完整 Composer（US3：附件/queue·steer/停止/发送）替换 US2 最小发送入口
 * - 乐观用户消息（pending）与 engine 真实用户消息按文本收敛（composer.reconcile）
 * - execution.* 终态由 App 触发 chat:refresh → refreshToken +1 → 合并最新一页
 */

export interface ChatPaneProps {
  session: SessionView | null
  busy: boolean
  liveOverlays: MessageView[]
  pendingPermissions: PermissionRequestView[]
  onDecidePermission(
    request: PermissionRequestView,
    decision: PermissionDecision
  ): Promise<boolean>
  refreshToken?: number
  onAfterSend?: () => void
  /** 供右侧上下文面板展示当前 Composer 待发送附件（T038）。 */
  onAttachmentsChange?: (attachments: AttachmentRef[]) => void
}

export default function ChatPane(props: ChatPaneProps): React.JSX.Element {
  const { session } = props
  const [attachments, setAttachments] = useState<AttachmentRef[]>([])
  const [picking, setPicking] = useState(false)
  const [attachmentError, setAttachmentError] = useState<RError | null>(null)
  const [error, setError] = useState<RError | null>(null)
  const [decidingID, setDecidingID] = useState<string | null>(null)
  // 003 US3：目录缓存（模型/Agent 选择器）与切换态
  const [models, setModels] = useState<ModelView[]>([])
  const [agents, setAgents] = useState<AgentView[]>([])
  const [switching, setSwitching] = useState<'model' | 'agent' | null>(null)
  const busyStartedAtRef = useRef<number | null>(null)
  if (props.busy && busyStartedAtRef.current === null) {
    busyStartedAtRef.current = Date.now()
  }
  if (!props.busy) {
    busyStartedAtRef.current = null
  }

  const composer = useMemo(
    () =>
      createComposerController({
        sendPrompt: async (input) => await window.riccon.chat.sendPrompt(input)
      }),
    []
  )
  const composerState = useSyncExternalStore(
    composer.subscribe,
    composer.getState,
    composer.getState
  )

  const loadPage = useCallback(
    async (input: { sessionID: string; cursor?: string; limit?: number }): Promise<MessagePageView> =>
      (await window.riccon.chat.listMessages({
        sessionID: input.sessionID,
        ...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
        ...(input.limit !== undefined ? { limit: input.limit } : {})
      })) as MessagePageView,
    []
  )

  const windowState = useMessageWindow({
    sessionID: session?.id ?? null,
    loadPage,
    refreshToken: props.refreshToken ?? 0
  })

  useEffect(() => {
    composer.setSession(session?.id ?? null)
    setAttachments([])
    setAttachmentError(null)
    setError(null)
  }, [composer, session?.id])

  useEffect(() => {
    props.onAttachmentsChange?.(attachments)
  }, [attachments, props.onAttachmentsChange])

  useEffect(() => {
    composer.reconcile(windowState.items)
  }, [composer, windowState.items])

  // 003 US3：加载模型/Agent 目录；models:invalidate 时重拉（共享 preload 桥）
  useEffect(() => {
    let cancelled = false
    const load = async (): Promise<void> => {
      try {
        const [modelsResult, agentsResult] = await Promise.all([
          window.riccon.models.listModels(),
          window.riccon.models.listAgents()
        ])
        if (cancelled) {
          return
        }
        if (!isRError(modelsResult)) {
          setModels(modelsResult)
        }
        if (!isRError(agentsResult)) {
          setAgents(agentsResult)
        }
      } catch {
        // 选择器数据不可用时保持空列表（不影响 002 会话/发送行为）
      }
    }
    void load()
    const off = window.riccon.onModelsInvalidate(() => {
      void load()
    })
    return () => {
      cancelled = true
      off()
    }
  }, [])

  const pendingViews = composerState.pending.map(pendingToMessageView)
  const messages = [...mergeWithOverlays(windowState.items, props.liveOverlays), ...pendingViews]

  const handleError = (caught: unknown): void => {
    const rerror: RError = isRError(caught)
      ? caught
      : { code: 'INTERNAL', message: caught instanceof Error ? caught.message : '操作失败' }
    setError(rerror)
    // 003 T042：无可用模型 → 可操作引导
    const guidance = modelUnavailableGuidance(rerror)
    if (guidance !== null) {
      message.warning(guidance)
    } else {
      message.error(rerror.message)
    }
  }

  const pickAttachments = async (): Promise<void> => {
    if (session === null) {
      return
    }
    setPicking(true)
    setAttachmentError(null)
    try {
      const result = await window.riccon.chat.pickAttachments({
        workspacePath: session.directory
      })
      if (isRError(result)) {
        setAttachmentError(result)
        return
      }
      const merged = [...attachments, ...result]
      if (merged.length > MAX_ATTACHMENTS) {
        setAttachmentError({
          code: 'ATTACHMENT_INVALID',
          message: `单条消息最多 ${MAX_ATTACHMENTS} 个附件`
        })
      } else {
        setAttachments(merged)
      }
    } catch (caught) {
      handleError(caught)
    } finally {
      setPicking(false)
    }
  }

  const send = async (text: string): Promise<boolean> => {
    if (session === null) {
      return false
    }
    const ok = await composer.submit({ text, attachments, busy: props.busy })
    if (ok) {
      setAttachments([])
      setAttachmentError(null)
      props.onAfterSend?.()
    }
    return ok
  }

  const decide = async (
    request: PermissionRequestView,
    decision: PermissionDecision
  ): Promise<void> => {
    if (session === null) {
      return
    }
    setDecidingID(request.id)
    try {
      await props.onDecidePermission(request, decision)
    } catch (caught) {
      handleError(caught)
    } finally {
      setDecidingID(null)
    }
  }

  const switchModel = async (model: { providerID: string; id: string }): Promise<void> => {
    if (session === null || switching !== null) {
      return
    }
    setSwitching('model')
    try {
      const outcome = await requestModelSwitch(window.riccon.chat, {
        sessionID: session.id,
        model,
        busy: props.busy,
        current: { model: session.model, agent: session.agent }
      })
      if (!outcome.ok) {
        // 失败不写本地状态（回滚即原值）；错误提示
        handleError(outcome.error)
      } else {
        // 成功：以 session.model.selected 事件收敛 store；拉取消息以渲染切换系统提示
        props.onAfterSend?.()
      }
    } finally {
      setSwitching(null)
    }
  }

  const switchAgent = async (agentID: string): Promise<void> => {
    if (session === null || switching !== null) {
      return
    }
    setSwitching('agent')
    try {
      const outcome = await requestAgentSwitch(window.riccon.chat, {
        sessionID: session.id,
        agent: agentID,
        busy: props.busy,
        current: { model: session.model, agent: session.agent }
      })
      if (!outcome.ok) {
        handleError(outcome.error)
      } else {
        props.onAfterSend?.()
      }
    } finally {
      setSwitching(null)
    }
  }

  const interrupt = async (): Promise<void> => {
    if (session === null) {
      return
    }
    try {
      const result = await window.riccon.chat.interrupt({ sessionID: session.id })
      if (isRError(result)) {
        handleError(result)
      }
    } catch (caught) {
      handleError(caught)
    }
  }

  if (session === null) {
    return (
      <div className="ric-chat-pane ric-chat-pane--empty" data-testid="chat-pane">
        <div className="ric-chat-pane__empty">选择或新建会话开始对话</div>
      </div>
    )
  }

  const title = session.title.length > 0 ? session.title : '未命名会话'

  return (
    <div className="ric-chat-pane" data-testid="chat-pane" data-session-id={session.id}>
      <ChatHeader
        title={title}
        directory={session.directory}
        busy={props.busy}
        startedAt={busyStartedAtRef.current}
        modelLabel={modelDisplayName(models, session.model)}
        agentLabel={agentDisplayName(agents, session.agent) ?? '默认'}
        switching={switching !== null}
      />

      {props.pendingPermissions.length > 0 ? (
        <div className="ric-permissions" aria-label="待处理权限">
          {props.pendingPermissions.map((request) => (
            <PermissionCard
              key={request.id}
              request={request}
              deciding={decidingID === request.id}
              onDecide={(decision) => {
                void decide(request, decision)
              }}
            />
          ))}
        </div>
      ) : null}

      {error !== null ? (
        <div className="ric-chat-pane__error" role="alert">
          {error.message}
        </div>
      ) : null}

      <MessageList
        messages={messages}
        hasMore={windowState.hasMore}
        loading={windowState.loading}
        loadingOlder={windowState.loadingOlder}
        onLoadOlder={windowState.loadOlder}
      />

      <Composer
        busy={props.busy}
        mode={composerState.mode}
        onModeChange={(mode) => composer.setMode(mode)}
        attachments={attachments}
        picking={picking}
        queued={composerState.queued.map((item) => ({ id: item.id, text: item.text }))}
        error={attachmentError ?? composerState.error}
        onPickAttachments={() => {
          void pickAttachments()
        }}
        onRemoveAttachment={(attachment) =>
          setAttachments((previous) => previous.filter((item) => item.path !== attachment.path))
        }
        onSend={send}
        onStop={() => {
          void interrupt()
        }}
        toolbar={
          <>
            <ModelSelect
              models={models}
              value={session.model}
              busy={props.busy}
              switching={switching === 'model'}
              onChange={(model) => {
                void switchModel(model)
              }}
            />
            <AgentSelect
              agents={agents}
              value={session.agent}
              busy={props.busy}
              switching={switching === 'agent'}
              onChange={(agentID) => {
                void switchAgent(agentID)
              }}
            />
          </>
        }
      />
    </div>
  )
}
