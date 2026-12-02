# IPC 契约：renderer ↔ main（003 增量）

> 在 001/002 契约基础上增量扩展；所有通道必须同步 `packages/shared/src/ipc-contract.ts` 常量与编译期断言、契约测试（横切清单命中）。
> **安全边界（硬约束）**：`credential.value`（key/access/refresh）与引擎 URL/口令永不出现在任何 IPC 载荷、日志、事件中；renderer 只见脱敏视图。`OAuthAttemptView.url` 是第三方授权页地址，不是引擎地址。

## 调用通道（invoke/handle）

### 模型目录（`models:*`）

| 通道 | 请求 | 响应 | 说明 |
|---|---|---|---|
| `models:listProviders` | — | `ProviderView[]` | provider 全量 + 四态 + 脱敏凭证列表 |
| `models:listModels` | — | `ModelView[]` | 扁平模型列表（含 providerName、cost、能力、limit、enabled） |
| `models:listAgents` | — | `AgentView[]` | agent 列表（含 mode/hidden，UI 过滤 subagent） |
| `models:createCredential` | `CreateCredentialInput` | `CredentialView` | key：`{providerID,type:'key',key,label?,activate?}`；external：`{providerID,type:'external',methodID,label?,activate?}`；oauth 走 oauth 通道。**main 由 providerID 解析 integrationID（ProviderView.integrationID）并调用 integration.connect.***；对 renderer 保持 providerID 语义 |
| `models:activateCredential` | `{credentialID}` | `{ok:true}` | 同 provider 多凭证切换激活 |
| `models:removeCredential` | `{credentialID}` | `{ok:true}` | 删除凭证 |
| `models:oauthConnect` | `{providerID,methodID,label?}` | `OAuthAttemptView` | 发起授权（单并发；已有进行中 attempt 时报 `MODEL_OAUTH_FAILED`）；main 由 providerID 解析 integrationID |
| `models:oauthStatus` | `{attemptID}` | `OAuthStatusView` | 轮询（pending/complete/failed/expired） |
| `models:oauthComplete` | `{attemptID,code?}` | `OAuthStatusView` | code 模式提交；成功即凭证就绪 |
| `models:oauthCancel` | `{attemptID}` | `{ok:true}` | 取消并丢弃 attempt |

### 会话切换（`chat:*` 扩展）

| 通道 | 请求 | 响应 | 说明 |
|---|---|---|---|
| `chat:switchModel` | `{sessionID,model:{providerID,id}}` | `SessionView` | 目标须在最新列表 enabled；失败返回 RError |
| `chat:switchAgent` | `{sessionID,agent:string}` | `SessionView` | 同上；subagent/hidden 不可选 |

### 设置（复用 001/002 通道，扩展载荷）

| 通道 | 扩展 | 说明 |
|---|---|---|
| `settings:get` | `AppSettingsView.models = {defaultModel: {providerID,id} \| null}` | 新增字段 |
| `settings:update` | `AppSettingsPatch.models?: Partial<AppSettingsModels>` | 设置默认模型（不 bump schemaVersion） |

### 会话创建（扩展载荷）

| 通道 | 扩展 | 说明 |
|---|---|---|
| `chat:createSession` | 请求增加可选 `model?: {providerID, id}`（FR-015 无会话临时选择）；响应 `CreateSessionResult = SessionView & {defaultModelFallback?: boolean}` | 请求 model 优先（须在最新列表中 enabled，否则 `MODEL_NOT_AVAILABLE`）；未传时 main 注入默认模型；默认不可用回退引擎默认并置 `defaultModelFallback=true`（B5 裁决回源：原「请求不变」与 FR-015 冲突） |

## 事件通道（main → renderer）

| 事件 | 载荷 | 触发 |
|---|---|---|
| `chat:events`（扩展 ChatEvent） | `UsageEvent`：`{type:'usage',sessionID,cost,tokens}` | `session.usage.updated`（会话累计变更） |
| 同上 | `SessionEvent.kind += 'model' \| 'agent'`，带 `model?/agent?` | `session.model.selected/agent.selected` |
| 同上 | `StepEvent.cost?/tokens?` | `session.step.ended`（即时用量） |
| `models:invalidate`（新事件） | `{}`（无载荷） | `provider.updated/model.updated/agent.updated/integration.updated/credential.updated` → renderer 重拉目录 |

## 类型（`packages/shared/src/chat.ts` 摘要）

```ts
type ProviderAuthStatus = 'no-auth' | 'connected' | 'needs-auth' | 'disabled'
interface ProviderView { id: string; name: string; activation: 'auto'|'enabled'|'disabled'
  status: ProviderAuthStatus; integrationID?: string
  methods: AuthMethodView[]; credentials: CredentialView[] }
interface AuthMethodView { type: 'key'|'oauth'|'external'|'command'|'env'
  methodID?: string; label: string; fields?: FormFieldView[] }
interface FormFieldView { name: string; type: string; label?: string
  required?: boolean; options?: string[] }
interface CredentialView { id: string; integrationID: string; label: string
  type: 'key'|'oauth'|'external'; active: boolean }
interface ModelView { id: string; modelID: string; providerID: string; providerName: string
  name: string; tools: boolean; inputModalities: string[]; outputModalities: string[]
  contextLimit: number; outputLimit: number; cost: ModelCostView[]
  status: 'alpha'|'beta'|'deprecated'|'active'; enabled: boolean }
interface ModelCostView { input: number; output: number; cacheRead?: number; cacheWrite?: number }
interface AgentView { id: string; name: string; mode: 'primary'|'all'|'subagent'; hidden: boolean }
interface OAuthAttemptView { attemptID: string; integrationID: string; url: string
  instructions: string; mode: 'auto'|'code'; expiresAt: number }
interface OAuthStatusView { status: 'pending'|'complete'|'failed'|'expired' }
interface TokenUsageView { input: number; output: number; reasoning: number
  cacheRead: number; cacheWrite: number }
type CreateCredentialInput =
  | { providerID: string; type: 'key'; key: string; label?: string; activate?: boolean }
  | { providerID: string; type: 'external'; methodID: string; label?: string; activate?: boolean }
```

## 错误契约（RErrorCode 扩展）

| 新增码 | 触发 | action 建议 |
|---|---|---|
| `MODEL_INVALID_INPUT` | 参数校验失败（空 key/非法 label/未知 type） | — |
| `MODEL_PROVIDER_NOT_FOUND` | provider/integration 不存在或无对应认证方式 | `openSettings` |
| `MODEL_CREDENTIAL_INVALID` | 凭证激活/删除失败、引擎返回认证错误 | — |
| `MODEL_OAUTH_FAILED` | attempt 不存在/已被占用/引擎失败/完成失败 | `retry` |
| `MODEL_NOT_AVAILABLE` | 切换目标模型/Agent 不在可用列表 | — |

约束：
- 所有 handler 抛错统一 `normalizeError` → `RError`。
- **脱敏断言（契约测试强制）**：对 `models:*` 全部响应与 `chat:switch*`/`chat:createSession` 响应序列化后断言不含测试密钥串（如 `sk-test-riccon-`）与 `refresh/access` 字段名。
- `CredentialView` 不含 `value`；`OAuthAttemptView` 不含任何 token；`models:invalidate` 无载荷。
- IPC 白名单 + preload 类型化桥；renderer 不暴露 `ipcRenderer`。
