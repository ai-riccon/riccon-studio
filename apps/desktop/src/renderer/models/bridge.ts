import type {
  AgentView,
  AppSettingsPatch,
  AppSettingsView,
  CredentialView,
  ModelView,
  OAuthAttemptView,
  OAuthCompleteInput,
  OAuthConnectInput,
  OAuthStatusInput,
  OAuthStatusView,
  ProviderView,
  RError
} from '@riccon/shared'

/**
 * 003 renderer ↔ preload 桥的最小结构化访问器：
 * - 测试 tsconfig 不含 DOM lib（组件被单测导入时不识别 window 字面量），故经 globalThis 取 riccon
 * - 仅声明本区块使用的 models 表面；renderer 不直连引擎（NFR-002）
 */

export interface ModelsBridgeApi {
  listProviders(): Promise<ProviderView[] | RError>
  listModels(): Promise<ModelView[] | RError>
  listAgents(): Promise<AgentView[] | RError>
  createCredential(input: {
    providerID: string
    type: 'key'
    key: string
    label?: string
    activate?: boolean
  } | {
    providerID: string
    type: 'external'
    methodID: string
    label?: string
    activate?: boolean
  }): Promise<CredentialView | RError>
  activateCredential(input: { credentialID: string }): Promise<{ ok: true } | RError>
  removeCredential(input: { credentialID: string }): Promise<{ ok: true } | RError>
  oauthConnect(input: OAuthConnectInput): Promise<OAuthAttemptView | RError>
  oauthStatus(input: OAuthStatusInput): Promise<OAuthStatusView | RError>
  oauthComplete(input: OAuthCompleteInput): Promise<OAuthStatusView | RError>
  oauthCancel(input: OAuthStatusInput): Promise<{ ok: true } | RError>
}

export interface SettingsBridgeApi {
  get(): Promise<AppSettingsView | RError>
  update(patch: AppSettingsPatch): Promise<AppSettingsView | RError>
}

export interface ModelsBridge {
  models: ModelsBridgeApi
  settings: SettingsBridgeApi
  onModelsInvalidate(listener: () => void): () => void
}

export function getModelsBridge(): ModelsBridge {
  const scope = globalThis as unknown as { riccon?: ModelsBridge }
  if (scope.riccon === undefined) {
    throw new Error('riccon bridge 不可用（preload 未注入）')
  }
  return scope.riccon
}

/** 打开第三方授权页（浏览器）；renderer 不接触 shell API。 */
export function openExternalUrl(url: string): void {
  const scope = globalThis as unknown as {
    open?: (url: string, target?: string, features?: string) => unknown
  }
  scope.open?.(url, '_blank', 'noopener,noreferrer')
}
