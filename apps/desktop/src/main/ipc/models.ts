import type { ModelsGateway } from '../models/gateway'
import type { ModelsOAuth } from '../models/oauth'
import type { IpcRegistry } from './registry'

/**
 * 003 models:* IPC（specs/003-model-and-usage/contracts/ipc-contract.md §模型目录）：
 * - 白名单注册（IpcRegistry 仅接受 shared 契约通道）
 * - 错误统一经 registry.dispatch → normalizeError（RError）
 * - 响应均为脱敏视图（CredentialView 无 value；OAuthAttemptView 无 token）
 * - 凭证明文只在 main/models 内部流转，不进入任何 IPC 载荷/日志
 */

export interface ModelsIpcDeps {
  gateway: ModelsGateway
  oauth: ModelsOAuth
}

export function registerModelsIpc(registry: IpcRegistry, deps: ModelsIpcDeps): void {
  const { gateway, oauth } = deps

  registry.register('models:listProviders', async () => await gateway.listProviders())
  registry.register('models:listModels', async () => await gateway.listModels())
  registry.register('models:listAgents', async () => await gateway.listAgents())
  registry.register('models:createCredential', async (input) =>
    await gateway.createCredential(input)
  )
  registry.register('models:activateCredential', async (input) =>
    await gateway.activateCredential(input)
  )
  registry.register('models:removeCredential', async (input) =>
    await gateway.removeCredential(input)
  )
  registry.register('models:oauthConnect', async (input) => await oauth.connect(input))
  registry.register('models:oauthStatus', async (input) => await oauth.status(input))
  registry.register('models:oauthComplete', async (input) => await oauth.complete(input))
  registry.register('models:oauthCancel', async (input) => await oauth.cancel(input))
}
