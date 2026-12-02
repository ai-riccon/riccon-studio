# @opencode/client 2.4.3 SDK 事实核查（003 模型配置与用量）

核查对象：`@opencode/client@2.4.3`（ESM-only，`OpenCode.make({baseUrl,headers})`，入口 `dist/promise/index.d.ts`）。
证据缩写（均在本机 node_modules 内）：
- **T** = `D:\Development\riccon-studio\node_modules\@opencode\client\dist\promise\generated\types.d.ts`
- **C** = `D:\Development\riccon-studio\node_modules\@opencode\client\dist\promise\client.d.ts`
- **P** = `D:\Development\riccon-studio\node_modules\@opencode\protocol\dist\groups\*.d.ts`（HTTP 路由声明）
- **ENG** = `D:\Development\riccon-studio\apps\desktop\dist\win-unpacked\resources\engine\win32-x64\opencode.exe`（内嵌 JS，`grep -a` 取证，无稳定行号）
- **GW** = `D:\Development\riccon-studio\apps\desktop\src\main\chat\gateway.ts`

## A. credential 资源

结论：`credential.*` 是「已获取凭证」的 CRUD（返回值含 secret），OAuth 授权流程不在 credential 下，而在 `integration.oauth.*`；provider 没有创建/更新 API（只有 list/get），自定义 provider 只能写 `opencode.json`；`integration.connect.external` 仅登记外部凭证引用。

```ts
// C:183-189
credential.list(): Promise<CredentialEntry[]>                       // GET  /api/credential
credential.create(input: CredentialCreateInput): Promise<CredentialEntry> // POST /api/credential
credential.update(input: CredentialUpdateInput): Promise<void>      // PATCH /api/credential/:id（仅 label）
credential.activate(input: {credentialID}): Promise<void>           // POST .../activate
credential.remove(input: {credentialID}): Promise<void>             // DELETE /api/credential/:id
```

- `CredentialEntry = { id, integrationID, label, active: boolean, value: CredentialValue }`（T:3903-3909）。
- `CredentialValue = CredentialOAuth { type:'oauth', methodID, refresh, access, expires, metadata? } | CredentialKey { type:'key', key, metadata? } | CredentialExternal { type:'external', methodID, metadata? }`（T:1117-1131；联合 T:3225）。
- `CredentialCreateInput`：`{ id?, integrationID, label?, value, activate? }`，`value` 三分支同上；oauth 分支要求调用方**自带** `refresh/access/expires`（T:5515-5543）。`update` 仅 `{credentialID, label}`（T:5546-5549）。
- **OAuth 流程（引导式）**：`integration.oauth.connect/status/complete/cancel`（C:353-358；入参 T:5334-5375；路由 P/integration.d.ts:1664/1679/1653/1644）：`connect({integrationID, methodID, answer?, label?})` → `IntegrationAttempt { attemptID, url, instructions, mode:'auto'|'code', paste?: true, time{created,expires} }`（T:1146-1155）；随后轮询 `status({integrationID, attemptID})` → `{status:'pending'|'complete'|'failed'|'expired', time}`（T:317-341），必要时 `complete({integrationID, attemptID, code?})` 或 `cancel`。
- key 连接：`integration.connect.key({integrationID, key, answer?, label?})`（T:5310-5320；P/integration.d.ts:86）；external 连接（引擎语义 "Run an external authentication method and store a reference to its credential source"）：`integration.connect.external({integrationID, methodID, answer?, label?})`（T:5322-5332；P/integration.d.ts:76）。
- `IntegrationInfo = { id, name, metadata?, methods: IntegrationMethod[], connections: ConnectionInfo[] }`（T:4115-4123）；`IntegrationMethod` = oauth `{id,type,label,form?}` / key `{type,label?,form?}` / external `{id,type,label,form?}` / command `{id,type:'command',label,command:string[]}` / env `{type:'env',names:string[]}`（T:4021-4036, T:306-310, T:1111-1116）。`answer` 为表单字段值映射，表单字段形状见 `FormField`（T:956-999, T:1651）。
- 安全事实：引擎路由描述为 "List every stored integration credential, **including its secret values**"（ENG grep `credential.list`）；即 `credential.list` 返回明文密钥，不可透传渲染层。

## B. provider 列表与认证状态

结论：provider 用 `provider.list/get`；**ProviderInfo 没有 `models`/`enabled`/`authenticated` 字段**。认证状态需 join `integration.list` 的 `connections`；模型列表另取 `model.list`。

- `provider.list(input?: {location?}) → { location, data: ProviderInfo[] }`，`provider.get({providerID, location?}) → { location, data: ProviderInfo }`（C:180-181；T:5272-5290；路由 P/provider.d.ts:187）。
- `ProviderInfo = { id, canonical?, integrationID?, name, activation:'auto'|'enabled'|'disabled', package, compatibility?, settings?, headers?, body? }`（T:3391-3405）。无 `authenticated`、无 `models`。
- 认证状态：`integration.list() → { location, data: IntegrationInfo[] }`（C:347-348）；`ConnectionInfo = ConnectionCredentialInfo { type:'credential', id, label, method:'key'|'oauth'|'external', status? } | ConnectionEnvInfo { type:'env', name, status? }`（T:1134-1145）；`ConnectionStatus = { status:'needs_auth', message, url? }`（T:311-315）——无 status 视为已就绪。`ProviderInfo.integrationID` 指向 integration（可缺省，本地/免认证 provider 无此字段）。
- 自定义 provider（mock）只能写 `opencode.json` 的 `providers`（ConfigEntry.info.providers，T:3707-3781）：`{ [id]: { name?, package, settings.baseURL, models: { [model]: { name, limit, cost?, capabilities?, ... } } } }`。002 既有写法见 `apps/desktop/e2e/fixtures/workspace.ts:83-90`（`model: 'riccon-mock/echo'` + `providers['riccon-mock'].settings.baseURL`）。全局配置 `C:\Users\<user>\.config\opencode\opencode.json:1-14` 仅声明 `providers.opencode.models`，无 `model` 字段。
- 失效事件：`provider.updated`/`model.updated`/`agent.updated`/`integration.updated`/`credential.updated`/`credential.switched`/`models-dev.refreshed` 均在 V2Event 联合中（T:4125；C:405 的 subscribe 类型清单）。

## C. 模型列表

结论：`/api/model` 返回**扁平** `ModelInfo[]`（按 providerID 关联，不在 provider 对象内分组）；`cost` 单位为 **USD / 每百万 token**。

```ts
// T:5141-5144
ModelListOutput = { location: LocationPublicRef; data: Array<ModelInfo> }
// T:5145-5153
ModelDefaultInput = { location?: { directory?: string } }
ModelDefaultOutput = { location; data: ModelInfo | null }
```

- `ModelInfo = { id, modelID, providerID, canonical?, type?, family?, name, compatibility?, package?, settings?, headers?, body?, capabilities, variants: ModelVariant[], experimental?.speed?, time{released}, cost: ModelCost[], status:'alpha'|'beta'|'deprecated'|'active', enabled: boolean, limit{context, input?, output} }`（T:3407-3440）。`id` 是目录键（会话/切换用），`modelID` 是底层模型名。
- `ModelCapabilities = { tools: boolean, freeform?, input: string[], output: string[], temperature? }`（T:1058-1064）；`ModelCost = { tier?: {type:'context', size}, input: MoneyUSDPerMillionTokens, output: MoneyUSDPerMillionTokens, cache{read,write} }`（T:1065-1074）；`ModelInfo.cost` 为数组（多档 context tier）。
- 价格单位证据：`MoneyUSDPerMillionTokens = number`（T:254）+ schema brand `"Money.USDPerMillionTokens"`（`@opencode/schema/dist/model.d.ts:236-247`）。会话累计 `cost` 是 `MoneyUSD = number`（T:83）。
- `model.default()` → `{ location, data: ModelInfo | null }`（C:177），路由描述 "Retrieve the model used when a session has no explicit model selection."（ENG grep `model.default`）。
- `model.list` 支持 `types?: ['chat','decision','image','video','realtime','embedding','transcription', ...]`，默认 chat（T:5135-5140；路由 P/model.d.ts:270）。

## D. agent 列表

结论：`agent.list/get` 直接返回 `AgentInfo[]`；主 agent 过滤规则 `mode !== 'subagent' && !hidden`。

- `agent.list(input?: {location?}) → { location, data: AgentInfo[] }`；`agent.get({agentID}) → { location, data: AgentInfo }`（C:17-19；T:4431-4439）。
- `AgentInfo = { id, name, model?: ModelRef, request: ProviderRequest{settings,headers,body}, system?, instructions?, description?, mode:'subagent'|'primary'|'all', hidden: boolean, color?, steps?, permissions }`（T:3931-3956）。
- 引擎 UI 同款过滤：`agents.filter(a => a.mode !== 'subagent' && !a.hidden)` 作为可选主 agent（ENG grep `mode!=="subagent"&&!B.hidden`）。
- agent 级模型/描述/模式也可在 `opencode.json` 的 `agents` 配置出现（ConfigEntry.info.agents，T:3541-3564）。

## E. 会话级切换与会话创建

结论：`switchModel`/`switchAgent` 是**会话级持久状态**（引擎更新 SessionInfo 并记 durable 事件 + 一条 `model-switched`/`agent-switched` 消息）；`session.create` 可直接带 `model` 与 `agent`。

```ts
// T:4498-4512（截取）
SessionCreateInput = {
  id?, parentID?, title?,
  agent?: string | null,
  model?: { id: string; providerID: string; variant?: string } | null,
  location?: { directory: string } | null, metadata?, permissions?
}
// T:4545-4557
SessionSwitchAgentInput = { sessionID: string; agent: string }        // POST /api/session/:id/agent
SessionSwitchModelInput = { sessionID: string;
  model: { id: string; providerID: string; variant?: string } }       // POST /api/session/:id/model
```

- 返回均为 `Promise<void>`（C:276-277）；路由 P/session.d.ts:11772（switchAgent）、11778（switchModel）。
- 持久化证据：`SessionInfo.model?: ModelRef / agent?: AgentID`（T:3448-3450）；durable 事件 `session.model.selected`/`session.agent.selected` 含 `durable{aggregateID,seq,version}` 与 `previous`（T:1661-1699）；引擎在事件处理中更新 session info 并插入 `model-switched` 消息（T:1489-1499；ENG grep `session.model.selected`）。`message.list` 的 `type` 过滤含 `'model-switched'|'agent-switched'`（T:5127-5133）。
- `session.update` 只能改 `title/metadata/permissions/archived`（T:4559-4571）；`session.prompt` 入参**不含** model/agent（T:4573-4625），切换必须先 create 带参或调用 switch*。
- `ModelRef = { id: string; providerID: ProviderID; variant?: string }`（T:635-639）。

## F. 用量（usage）

结论：tokens 结构统一为 `TokenUsageInfo`；会话/消息/步骤三级都有 cost+tokens；事件侧有 `step.ended`（每步）、`usage.updated`（会话累计变更）、`usage.recorded`（durable，仅 title/compaction/generate）；**没有 per-session 统计端点**，全局统计用 `session.stats`。

```ts
// T:83-91
MoneyUSD = number
TokenUsageInfo = { input: number; output: number; reasoning: number;
                   cache: { read: number; write: number } }
```

- 会话累计：`SessionInfo.cost: MoneyUSD; tokens: TokenUsageInfo`（T:3451-3452）。助手消息：`SessionMessageAssistant.cost?/tokens?`（T:3978-4000）。
- 事件：
  - `session.step.ended` data `{ sessionID, assistantMessageID, finish, cost: MoneyUSD, tokens, snapshot?, files? }`（T:2140-2165）——每步成本。
  - `session.usage.updated`（无 durable，ephemeral）data `{ sessionID, cost, tokens }`（T:2580-2592）——会话累计变更。
  - `session.usage.recorded`（durable）data `{ sessionID, source:'title'|'compaction'|'generate', cost, tokens }`（T:2474-2495）——仅后台类用量。
  - `session.compaction.ended` data 含 `model?, cost?, tokens?`（T:2376-2396）。
- 会话级汇总：无专用端点；`session.get()` 的 `SessionInfo.cost/tokens` 即累计值（引擎随事件维护）。`session.stats(input?: {from?,to?,project?,timezone?,tools?}) → SessionStatsInfo`（C:316；T:3365-3380）是**全局/按项目**聚合：`{ range, sessions, subagents, prompts, steps, tokens, cost, tools, activeDays, streak, activity[], models: SessionStatsModelUsage[] }`，`SessionStatsModelUsage = { model: ModelRef, steps, tokens, cost }`（T:1518-1523）。
- `session.generate({sessionID, prompt}) → { text, tokens, cost }`（C:298-302；T:4739-4743）可用于一次性生成并直接取得用量。
- 002 现状：`session.step.ended` 已在 `MAPPED_EVENT_TYPES`，但 shared 映射为 `StepEvent` 时丢弃 cost/tokens（`packages/shared/src/chat-events.ts:265-285`）。

## G. 默认模型

结论：引擎默认模型来自**配置文件（opencode.json）的 `model` 字段**，只读；客户端无法通过 API 持久化“引擎默认模型”，因此 003 的「默认模型」必须本地存储并在 create/switch 时传入。

- 配置字段：`ConfigEntry.info.model?: string | { providerID: string; model: string; variant?: string }`（T:3521-3525），字符串形式为 `"provider/model"`（fixture 用法 `apps/desktop/e2e/fixtures/workspace.ts:83`）；另有 `default_agent?: string`（T:3526）。
- 解析规则（ENG grep）：`defaultModel = configs.findLast(c => c.type==='document' && c.info.model !== undefined)?.info.model`；`Model.default()`：`config 的 defaultModel` 若 `enabled` 则用之，否则回退 `available`（默认 chat 类型）第一个模型（ENG 片段 `return Z?.enabled?Z:J.available.find(hZ)`）。
- 无 model 时创建会话：`session.create` 的 `model` 可省略（T:4498+）；执行期按 `请求 model ?? session.model ?? agent.model` 继承（ENG grep `model:e.model??o?.model`、`oH.model??Y.model`、`mH.model??QH.info.model`），仍为空时回退默认模型（`model.default` 路由定义："Retrieve the model used when a session has no explicit model selection."）；全部不可得时抛 `No model is available for session <id>`（ENG grep `ModelNotSelectedError`）。
- 配置读写能力：`config.get() → ConfigEntry[]`（C:398；T:6403-6408，含 `{type:'directory'}` 条目）；`config.update` **只接受 `{ shell: string | null }`**（C:400；T:6410-6412）。即除 shell 外配置只读。
- 事实更正：项目根 `D:\Development\riccon-studio\opencode.json` **不存在**；mock provider 配置在 e2e fixture（workspace.ts）与全局 `~/.config/opencode/opencode.json`（该全局文件也未设 `model`）。

## H. 002 现有 gateway / IPC 是否已有相关通道

结论：没有。002 完全没有 model/provider/credential/agent/usage 通道，仅有会话/消息/权限/事件。

- IPC 契约 35 个 invoke 通道中无相关项（`packages/shared/src/ipc-contract.ts:165-211`）；无 `model:*`/`provider:*`/`credential:*`/`usage:*`。
- `GW:58-79` 网关接口仅暴露 `session` 子集（list/create/get/update/remove/active/prompt/interrupt）、`message`、`permission`、`project`；`GW:605-616` 创建会话不传 model/agent；`GW:681-701` prompt 不涉模型。
- `SessionView` 已携带快照字段 `agent?: string` / `model?: {providerID,id}`（`GW:354-369`，映射在 364-367；`packages/shared/src/chat.ts:78-79`），但只读展示，无切换能力。
- 事件桥把 `session.model.selected`/`session.agent.selected`/`session.usage.updated` 列入 `KNOWN_IGNORED_EVENT_TYPES`（`apps/desktop/src/main/chat/event-bridge.ts:99-126`），即引擎事件已到达 main，只是被静默丢弃。
- `model-switched`/`agent-switched` 消息目前映射为空 system 占位（`GW:484-486`）。

## 对 003 设计的直接影响

1. **默认模型/默认 agent 必须客户端本地存储**（settings）：创建会话时显式传 `model:{id,providerID,variant?}` 与 `agent`；引擎 `config` 除 `shell` 外只读，`model.default` 只反映 opencode.json 的 `model` 或首个可用 chat 模型。
2. **OAuth 必须做成引导式状态机**：`integration.oauth.connect` → 打开 `url`/展示 `instructions`（注意 `mode:'auto'|'code'`、`paste?:true`、`expires`）→ 轮询 `status` → `complete({code?})` 或 `cancel`；不能一次性提交 token。
3. **密钥边界**：`credential.list` 返回明文 secret（`refresh/access/key`），禁止经 IPC 进 renderer；renderer 只用 `integration.connections`/ProviderView 脱敏视图，credential/integration 调用全部留在 main（沿用 002 “headers 不出 main” 原则）。
4. **成本单位固定**：`ModelCost` 为 USD / 每百万 token（input/output/cache.read/cache.write，含 context tier），会话/消息 `cost` 为 USD；UI 换算与格式化按此实现。
5. **用量采集路径**：`session.step.ended` 已到 main 但 shared 丢弃 cost/tokens（需扩展 ChatEvent）；会话累计直接读 `SessionInfo.cost/tokens` 或消费 `session.usage.updated`；全局统计用 `session.stats`。
6. **认证状态需 join**：`ProviderInfo` 无 `authenticated` 字段，必须结合 `integration.connections`（`status:'needs_auth'`）与 `methods`（key/oauth/external/command/env）；订阅 `provider.updated`/`model.updated`/`agent.updated`/`integration.updated` 使缓存失效。
7. **会话切换是持久状态并产生消息**：`switchModel/switchAgent` 返回 void、写入会话并插入 `model-switched`/`agent-switched` 消息；003 渲染层需消费 `session.model.selected`/`agent.selected` 并美化切换标记（002 现为空 system 占位）。
8. **003 需新增 IPC 通道组与共享脱敏视图**（model/provider/credential/agent/usage + 默认模型本地设置），沿用 002 的通道常量断言与 `RError` 归一化模式；自定义 provider 只能引导用户写 opencode.json（external integration 仅存凭证引用）。

## B2 实现期实测补充（2026-12-02，003 B2）

- **`integration.oauth.complete`（及 auto 尝试 `status=complete`）由引擎自动落凭证并默认激活**；`credential.create` 默认激活（除非 `activate=false` 且已有激活凭证）。证据：引擎二进制内嵌文档字符串（"Complete a code-based OAuth attempt and store the resulting credential"）+ `credential.create` 描述（"becomes the integration's active credential unless activate is false…"）+ SDK 签名（oauth.complete/status 返回 void/status，不暴露 refresh/access/expires → 客户端结构上无法自行补建 oauth 凭证）。
- 真实引擎探针（隔离 XDG/随机端口）实测：`integration.oauth.connect`（如 digitalocean/browser）→ `{attemptID,url,instructions,mode:'auto',time.expires}`；`status=pending`；`cancel` 成功；connect 后 `credential.list` 仍为空（完成前无凭证）。success 分支需真实第三方账号，结论以上述文档+签名证据为准。
- 引擎集成目录依赖 models.dev 加载；隔离环境首次可能为空（需缓存或全局配置预热后 provider/integration 才可见）。
- 实现落点（003）：main `models/oauth.ts` 在 status/complete 成功后列凭证 → 取本次新增（或该 integration 唯一）oauth 凭证 → 未激活则 `credential.activate`；未发现凭证时抛 `MODEL_OAUTH_FAILED` 并保留 attempt（可重试）。
- 证据：`.sdd/state/batches/003-model-and-usage/003-model-and-usage-builder-B2.md §OAuth complete 真实引擎实测结论`（commit `3b5741a`）。
