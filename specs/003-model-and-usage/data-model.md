# Data Model — 003 模型配置与用量

> 派生自 spec.md + research.md；类型落点 `packages/shared`（renderer/main 共享），实体源自 opencode 引擎（2.4.3），客户端不复制引擎持久数据。
> 字段格式约定：`Entity.field`（G3 字段覆盖自检用）。

## 一、常量（`packages/shared/src/chat.ts`）

| 常量 | 值 | 用途 |
|---|---|---|
| `OAUTH_POLL_INTERVAL_MS` | 500（退避至 2000） | 授权状态轮询 |
| `OAUTH_ATTEMPT_MAX_MS` | 300000（5 分钟兜底） | 向导超时（引擎 expires 优先） |
| `MODEL_LIST_PAGE_SIZE` | 500 | 模型列表一次拉取上限（本地引擎） |
| `COST_DISPLAY_DECIMALS` | 4 | USD 显示精度（小额） |

## 二、实体与视图类型

### ProviderView（派生视图，不持久化）

| 字段 | 类型 | 说明 |
|---|---|---|
| `ProviderView.id` | string | provider id（如 `opencode`、`riccon-mock`） |
| `ProviderView.name` | string | 展示名 |
| `ProviderView.activation` | `'auto' \| 'enabled' \| 'disabled'` | 引擎启用态 |
| `ProviderView.status` | `'no-auth' \| 'connected' \| 'needs-auth' \| 'disabled'` | 四态（推导规则见状态机） |
| `ProviderView.integrationID` | string \| undefined | 关联 integration（缺省=免认证） |
| `ProviderView.methods` | `AuthMethodView[]` | 认证方式（key/oauth/external/command/env） |
| `ProviderView.credentials` | `CredentialView[]` | 已存凭证（脱敏） |

### AuthMethodView

| 字段 | 类型 | 说明 |
|---|---|---|
| `AuthMethodView.type` | `'key' \| 'oauth' \| 'external' \| 'command' \| 'env'` | 认证类型 |
| `AuthMethodView.methodID` | string \| undefined | oauth/external 的 method id |
| `AuthMethodView.label` | string | 展示名 |
| `AuthMethodView.fields` | `FormFieldView[] \| undefined` | 引擎表单字段（key 表单渲染用） |

### FormFieldView（认证表单字段）

| 字段 | 类型 | 说明 |
|---|---|---|
| `FormFieldView.name` | string | 字段名 |
| `FormFieldView.type` | string | 控件类型（text/password/select 等，引擎原值） |
| `FormFieldView.label` | string \| undefined | 展示名 |
| `FormFieldView.required` | boolean \| undefined | 是否必填 |
| `FormFieldView.options` | string[] \| undefined | 下拉选项（select 类） |

### CredentialView（脱敏；secret 永不出 main）

| 字段 | 类型 | 说明 |
|---|---|---|
| `CredentialView.id` | string | credential id |
| `CredentialView.integrationID` | string | 所属 integration |
| `CredentialView.label` | string | 用户标签 |
| `CredentialView.type` | `'key' \| 'oauth' \| 'external'` | 凭证类型 |
| `CredentialView.active` | boolean | 是否激活 |

### ModelView

| 字段 | 类型 | 说明 |
|---|---|---|
| `ModelView.id` | string | 目录键（会话/切换传参） |
| `ModelView.modelID` | string | 底层模型名 |
| `ModelView.providerID` / `ModelView.providerName` | string | 所属 provider |
| `ModelView.name` | string | 展示名 |
| `ModelView.tools` | boolean | 工具能力 |
| `ModelView.inputModalities` / `outputModalities` | string[] | 输入/输出模态 |
| `ModelView.contextLimit` / `outputLimit` | number | 上下文/输出上限 |
| `ModelView.cost` | `ModelCostView[]` | 价格档（USD/1M tokens） |
| `ModelView.status` | `'alpha' \| 'beta' \| 'deprecated' \| 'active'` | 引擎状态 |
| `ModelView.enabled` | boolean | 是否可选（叠加 provider 认证/启用态） |

`ModelCostView = { input: number; output: number; cacheRead?: number; cacheWrite?: number }`

### AgentView

| 字段 | 类型 | 说明 |
|---|---|---|
| `AgentView.id` / `AgentView.name` | string | 标识/展示名 |
| `AgentView.mode` | `'primary' \| 'all' \| 'subagent'` | 引擎模式（UI 过滤 subagent） |
| `AgentView.hidden` | boolean | 引擎隐藏标记 |

### OAuthAttemptView（main 内存，不持久化）

| 字段 | 类型 | 说明 |
|---|---|---|
| `OAuthAttemptView.attemptID` | string | 引擎 attempt |
| `OAuthAttemptView.integrationID` | string | 所属 integration |
| `OAuthAttemptView.url` | string | 授权页地址 |
| `OAuthAttemptView.instructions` | string | 授权说明 |
| `OAuthAttemptView.mode` | `'auto' \| 'code'` | 是否需要粘贴 code |
| `OAuthAttemptView.expiresAt` | number | 过期时间（引擎返回） |

### DefaultModelSetting（客户端 settings 持久化）

| 字段 | 类型 | 说明 |
|---|---|---|
| `DefaultModelSetting.defaultModel` | `{providerID: string; id: string} \| null` | 默认模型（null=未设；设置载体 `AppSettingsModels.defaultModel`） |

### 用量（会话/消息/事件）

| 实体 | 字段 | 说明 |
|---|---|---|
| `TokenUsageView.input` | number | 输入 tokens |
| `TokenUsageView.output` | number | 输出 tokens |
| `TokenUsageView.reasoning` | number | 推理 tokens |
| `TokenUsageView.cacheRead` | number | 缓存读 tokens |
| `TokenUsageView.cacheWrite` | number | 缓存写 tokens |
| `UsageEvent.sessionID` | string | 所属会话 |
| `UsageEvent.cost` | number（USD） | 会话累计成本（`session.usage.updated`） |
| `UsageEvent.tokens` | TokenUsageView | 会话累计 tokens |
| `MessageView.cost` | number \| undefined | 消息级 USD 成本（快照/step 收敛） |
| `MessageView.tokens` | TokenUsageView \| undefined | 消息级 tokens |

### ModelSwitchNotice（切换系统提示，派生自引擎消息）

| 字段 | 类型 | 说明 |
|---|---|---|
| `ModelSwitchNotice.sessionID` | string | 所属会话 |
| `ModelSwitchNotice.messageID` | string | 引擎 `model-switched`/`agent-switched` 消息 id |
| `ModelSwitchNotice.kind` | `'model' \| 'agent'` | 切换类型 |
| `ModelSwitchNotice.target` | string | 展示名（模型名/Agent 名，快照补齐） |

### 会话与事件扩展

| 类型 | 扩展 | 说明 |
|---|---|---|
| `SessionView.model` | `{providerID: string; id: string}` \| undefined | 当前模型（引擎持久） |
| `SessionView.agent` | string \| undefined | 当前 Agent（引擎持久） |
| `SessionEventKind` | `+ 'model' \| 'agent'` | `session.model.selected/agent.selected` |
| `SessionEvent.model` / `SessionEvent.agent` | `{providerID,id}` \| string | 切换事件载荷 |
| `StepEvent.cost` / `StepEvent.tokens` | 可选 | `session.step.ended` 即时用量 |

### IPC 请求输入

| 输入 | 字段 |
|---|---|
| `CreateCredentialInput.key` | `{providerID; type:'key'; key; label?; activate?}` |
| `CreateCredentialInput.external` | `{providerID; type:'external'; methodID; label?; activate?}` |
| `ChatSwitchModelInput.sessionID` | string |
| `ChatSwitchModelInput.model` | `{providerID: string; id: string}` |
| `ChatSwitchAgentInput.sessionID` | string |
| `ChatSwitchAgentInput.agent` | string |
| `OAuthConnectInput.providerID/methodID/label?` | string |
| `OAuthStatusInput.attemptID` | string |
| `OAuthCompleteInput.attemptID/code?` | string |

## 三、状态机

### Provider 四态推导（main 聚合，打开页签/`models:invalidate` 时重算）

```text
if ProviderInfo.integrationID == null            → no-auth
else if ProviderInfo.activation == 'disabled'    → disabled
else if Integration.connections 存在连接且无 needs_auth status → connected
else                                             → needs-auth
```

模型可选性：`ModelView.enabled` = `ModelInfo.enabled` ∧ provider.status ∈ {no-auth, connected} ∧ provider.activation ≠ disabled。

### OAuth attempt 状态机（main 内存，单并发）

```text
idle → connecting(connect) → pending(status=pending；轮询)
pending → complete(status=complete → 确保 credential 已建并激活 → 刷新目录)
pending → failed(status=failed)  → 向导提示重试
pending → expired(引擎 expires 或本地兜底超时) → 提示重试
pending → cancelled(cancel)      → 丢弃 attempt
应用重启 → 所有未完成 attempt 丢弃
```

### 默认模型解析（新建会话）

```text
请求含 model（无会话临时选择）
  → 校验该 {providerID,id} 在最新 ModelView 列表中 enabled
    → 是：session.create({model})
    → 否：MODEL_NOT_AVAILABLE（不静默回退）
请求无 model：
settings.models.defaultModel != null
  ∧ 该 {providerID,id} 在最新 ModelView 列表中 enabled
  → session.create({model})
否则 → session.create(无 model) + 响应标记 defaultModelFallback=true（UI 一次性提示）
```

### 会话切换

```text
生成中（SessionView.status == 'busy'）→ UI 禁用（不发请求）
空闲 → chat:switchModel/switchAgent
  成功 → 以 session.model.selected/agent.selected 事件 + 快照收敛；切换消息渲染系统提示
  失败 → UI 回滚原值 + RError 提示；不写本地持久
```

## 四、校验规则

- `CreateCredentialInput.key.key`：非空、trim 后长度 ≥8、≤4096；不落日志。
- `label`：可选 ≤64 字符；默认「provider 名 · 时间」。
- `switchModel.model`：providerID/id 均非空；目标必须在最新模型列表中 `enabled`（否则 `MODEL_NOT_AVAILABLE`）。
- `switchAgent.agent`：非空；目标在 agent 列表（排除 subagent/hidden）。
- `OAuthStatus/Complete/Cancel`：attemptID 必须属于当前 main 内存单例 attempt，否则 `MODEL_OAUTH_FAILED`。
- settings `models.defaultModel`：结构校验（providerID/id 字符串），非法回退 null（normalize）。

## 五、数据流

```text
设置页签打开 → models:listProviders/listModels/listAgents（main 聚合+脱敏）
credential 新增/激活/删除 → integration.connect.*/credential.* → 刷新上述列表
OAuth → oauthConnect → OAuthWizard 轮询 oauthStatus → oauthComplete/cancel → 刷新
默认模型 → settings:update(models.defaultModel) → 本地 settings.json
新会话 → chat:createSession（main 注入默认模型，失效回退+提示标记）
切换 → chat:switchModel/switchAgent → session.model.selected/agent.selected 事件 → store（头部/Composer/系统提示）
生成 → session.step.ended（cost/tokens）→ StepEvent → 消息用量
     → session.usage.updated → UsageEvent → 右栏累计卡
快照（chat:refresh）→ SessionView(model/agent/status) + 消息 cost/tokens → 校正
引擎目录变更 → provider.updated/model.updated/agent.updated/integration.updated/credential.updated → models:invalidate
```
