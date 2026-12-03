import { zhCN } from '../i18n/zh-CN'
import { Alert, Button, Modal, Typography, message } from 'antd'
import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import {
  isRError,
  type AuthMethodView,
  type CredentialView,
  type ModelView,
  type ProviderView,
  type RError
} from '@riccon/shared'
import {
  getModelsBridge,
  openExternalUrl,
  type ModelsBridgeApi,
  type SettingsBridgeApi
} from './bridge'
import CredentialCreateModal, {
  buildExternalCredentialInput,
  buildKeyCredentialInput
} from './CredentialCreateModal'
import OAuthWizard, {
  createOAuthWizardController,
  type OAuthWizardController,
  type OAuthWizardState
} from './OAuthWizard'
import ModelList from './ModelList'
import { ProviderList } from './ProviderRow'
import { createModelsStore, type ModelsStore } from './modelsStore'

/**
 * 003 T018 设置页「模型」区块（US1）：
 * - Provider 列表（四态/认证方式/脱敏凭证）+ key/external/OAuth 凭证管理
 * - modelsStore：createModelsStore({ subscribeInvalidate: preload 桥 onModelsInvalidate })
 *   （B3 R2 接线）；凭证变更后强制重拉目录
 * - renderer 不直连引擎：仅经 preload 桥（globalThis.riccon.models.*）
 */

/** 模型区块 IPC 表面（bridge 类型别名；测试可直接注入）。 */
export type ModelsApi = ModelsBridgeApi
/** 默认模型持久化 IPC 表面（settings:get/update）。 */
export type ModelsSettingsApi = SettingsBridgeApi

/** 生产默认：modelsStore 接 preload 桥（invalidate 订阅随模型目录变更重拉）。 */
export function createBridgeModelsStore(): ModelsStore {
  const bridge = getModelsBridge()
  return createModelsStore({
    loadProviders: () => bridge.models.listProviders(),
    loadModels: () => bridge.models.listModels(),
    loadAgents: () => bridge.models.listAgents(),
    subscribeInvalidate: (listener) => bridge.onModelsInvalidate(listener)
  })
}

/** 006 T005（LOCAL-DEBT-004）：凭证保存提示固定 key——同文案合并，不同文案互不影响。 */
export const CREDENTIAL_SAVED_MESSAGE_KEY = 'ric-credentials-saved'

/** 凭证保存成功提示参数（既有文案 + 固定合并 key；导出以便 L1 断言）。 */
export function credentialSavedMessage(): { content: string; key: string } {
  return { content: zhCN.credentials.savedKey, key: CREDENTIAL_SAVED_MESSAGE_KEY }
}

function toRError(error: unknown): RError {
  if (isRError(error)) {
    return error
  }
  return {
    code: 'INTERNAL',
    message: '模型操作失败，请重试',
    detail: error instanceof Error ? error.message : String(error)
  }
}

export interface ModelsSectionProps {
  /** 测试注入；缺省经 preload 桥构建并随 invalidate 重拉。 */
  store?: ModelsStore
  api?: ModelsApi
  /** 默认模型持久化（settings:get/update）；测试注入，缺省经 preload 桥。 */
  settings?: ModelsSettingsApi
}

interface CredentialDialogState {
  mode: 'key' | 'external'
  provider: ProviderView
}

interface WizardState {
  provider: ProviderView
  controller: OAuthWizardController
  state: OAuthWizardState
  code: string
}

export default function ModelsSection(props: ModelsSectionProps): React.JSX.Element {
  const [store] = useState<ModelsStore>(() => props.store ?? createBridgeModelsStore())
  const api = props.api ?? getModelsBridge().models
  const settingsApi = props.settings ?? getModelsBridge().settings
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState)
  const [defaultModel, setDefaultModel] = useState<{ providerID: string; id: string } | null>(
    null
  )
  const [savingDefault, setSavingDefault] = useState(false)

  const [dialog, setDialog] = useState<CredentialDialogState | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [dialogError, setDialogError] = useState<RError | null>(null)
  const [actionError, setActionError] = useState<RError | null>(null)
  const [wizard, setWizard] = useState<WizardState | null>(null)
  const wizardRef = useRef<OAuthWizardController | null>(null)

  useEffect(() => {
    void store.ensureLoaded()
    return () => {
      if (props.store === undefined) {
        store.dispose()
      }
    }
  }, [store, props.store])

  useEffect(() => {
    if (wizard?.state.phase === 'complete') {
      void store.load()
    }
  }, [wizard?.state.phase, store])

  // 003 T021：读取 settings.models.defaultModel（旧配置缺省 → null）
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const result = await settingsApi.get()
        if (!cancelled && !isRError(result)) {
          setDefaultModel(result.models?.defaultModel ?? null)
        }
      } catch {
        // 默认模型展示失败不阻断 Provider/凭证管理
      }
    })()
    return () => {
      cancelled = true
    }
  }, [settingsApi])

  const setDefaultModelPersisted = async (model: ModelView): Promise<void> => {
    setSavingDefault(true)
    setActionError(null)
    try {
      const result = await settingsApi.update({
        models: { defaultModel: { providerID: model.providerID, id: model.id } }
      })
      if (isRError(result)) {
        setActionError(result)
        return
      }
      setDefaultModel(result.models?.defaultModel ?? null)
      void message.success(zhCN.models.setDefaultSuccess(model.name))
    } catch (error) {
      setActionError(toRError(error))
    } finally {
      setSavingDefault(false)
    }
  }

  const closeWizard = useCallback((): void => {
    wizardRef.current?.dispose()
    wizardRef.current = null
    setWizard(null)
  }, [])

  const openKeyDialog = (provider: ProviderView): void => {
    setDialogError(null)
    setDialog({ mode: 'key', provider })
  }

  const openExternalDialog = (provider: ProviderView): void => {
    setDialogError(null)
    setDialog({ mode: 'external', provider })
  }

  const openOAuth = (provider: ProviderView, method: AuthMethodView): void => {
    wizardRef.current?.dispose()
    const controller = createOAuthWizardController({
      api,
      openUrl: (url) => {
        openExternalUrl(url)
      }
    })
    wizardRef.current = controller
    controller.subscribe((next) => {
      setWizard((current) => (current === null ? current : { ...current, state: next }))
    })
    setWizard({ provider, controller, state: controller.getState(), code: '' })
    void controller.start({
      providerID: provider.id,
      methodID: method.methodID ?? ''
    })
  }

  const closeDialog = (): void => {
    if (submitting) {
      return
    }
    setDialog(null)
    setDialogError(null)
  }

  const submitKey = async (values: { key: string; label?: string }): Promise<void> => {
    if (dialog === null) {
      return
    }
    setSubmitting(true)
    setDialogError(null)
    try {
      const result = await api.createCredential(
        buildKeyCredentialInput(dialog.provider.id, values)
      )
      if (isRError(result)) {
        setDialogError(result)
        return
      }
      setDialog(null)
      await store.load()
      void message.success(credentialSavedMessage())
    } catch (error) {
      setDialogError(toRError(error))
    } finally {
      setSubmitting(false)
    }
  }

  const submitExternal = async (values: { methodID: string; label?: string }): Promise<void> => {
    if (dialog === null) {
      return
    }
    setSubmitting(true)
    setDialogError(null)
    try {
      const result = await api.createCredential(
        buildExternalCredentialInput(dialog.provider.id, values)
      )
      if (isRError(result)) {
        setDialogError(result)
        return
      }
      setDialog(null)
      await store.load()
      void message.success(zhCN.credentials.savedExternal)
    } catch (error) {
      setDialogError(toRError(error))
    } finally {
      setSubmitting(false)
    }
  }

  const activateCredential = async (
    _provider: ProviderView,
    credential: CredentialView
  ): Promise<void> => {
    setActionError(null)
    try {
      const result = await api.activateCredential({ credentialID: credential.id })
      if (isRError(result)) {
        setActionError(result)
        return
      }
      await store.load()
    } catch (error) {
      setActionError(toRError(error))
    }
  }

  const removeCredential = (provider: ProviderView, credential: CredentialView): void => {
    Modal.confirm({
      title: '删除凭证？',
      content: `将删除 ${provider.name} 的凭证「${credential.label}」，删除后可能需要重新认证。`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        setActionError(null)
        try {
          const result = await api.removeCredential({ credentialID: credential.id })
          if (isRError(result)) {
            setActionError(result)
            return
          }
          await store.load()
        } catch (error) {
          setActionError(toRError(error))
        }
      }
    })
  }

  return (
    <section className="settings-section" data-testid="models-section">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 8
        }}
      >
        <Typography.Title level={5} style={{ margin: 0 }}>
          {zhCN.models.sectionTitle}
        </Typography.Title>
        <Button
          size="small"
          loading={state.status === 'loading'}
          onClick={() => {
            void store.load()
          }}
        >
          {zhCN.models.refreshAria}
        </Button>
      </div>
      <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
        {zhCN.models.sectionHint}
      </Typography.Paragraph>

      {actionError !== null ? (
        <Alert
          type="error"
          showIcon
          message={actionError.message}
          style={{ marginBottom: 8 }}
          closable
          onClose={() => setActionError(null)}
          data-testid="models-action-error"
        />
      ) : null}

      <ProviderList
        providers={state.providers}
        status={state.status}
        error={state.error}
        onRetry={() => {
          void store.load()
        }}
        onAddKey={openKeyDialog}
        onAddExternal={openExternalDialog}
        onOAuth={openOAuth}
        onActivate={(provider, credential) => {
          void activateCredential(provider, credential)
        }}
        onRemove={removeCredential}
      />

      <ModelList
        models={state.models}
        status={state.status}
        error={state.error}
        defaultModel={defaultModel}
        saving={savingDefault}
        onSetDefault={(model) => {
          void setDefaultModelPersisted(model)
        }}
        onRetry={() => {
          void store.load()
        }}
      />

      {dialog !== null ? (
        <CredentialCreateModal
          open
          mode={dialog.mode}
          provider={dialog.provider}
          submitting={submitting}
          error={dialogError}
          onCancel={closeDialog}
          onSubmitKey={(values) => {
            void submitKey(values)
          }}
          onSubmitExternal={(values) => {
            void submitExternal(values)
          }}
        />
      ) : null}

      {wizard !== null ? (
        <OAuthWizard
          open
          state={wizard.state}
          code={wizard.code}
          onCodeChange={(code) => {
            setWizard((current) => (current === null ? current : { ...current, code }))
          }}
          onOpenBrowser={() => {
            const url = wizard.state.attempt?.url
            if (url !== undefined) {
              openExternalUrl(url)
            }
          }}
          onSubmit={() => {
            void wizard.controller.submitCode(wizard.code)
          }}
          onCancel={() => {
            void wizard.controller.cancel()
          }}
          onRetry={() => {
            void wizard.controller.retry()
          }}
          onClose={closeWizard}
        />
      ) : null}
    </section>
  )
}
