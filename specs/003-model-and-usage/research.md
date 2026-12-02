# Research — 003 模型配置与用量（Phase 0）

> 事实基线：`.sdd/features/003-model-and-usage/sdk-facts.md`（@opencode/client 2.4.3 类型/源码/引擎二进制核查）+ 002 已交付代码（ipc-contract/chat-events/event-bridge/settings store/SettingsDrawer/fixture）。
> 每条：Decision / Rationale / Alternatives。

## R1 — Provider 认证状态聚合与凭证脱敏

**Decision**: main 端聚合视图：`ProviderInfo × integration.list` 推导四态——无 `integrationID` → `no-auth`；`activation=disabled` → `disabled`（优先）；关联 integration 的 `connections` 含无 `needs_auth` 状态的连接 → `connected`；否则 `needs-auth`。`CredentialView` 仅 `{id, integrationID, label, type, active}`；`credential.list` 的明文 `value` 永不进入视图/IPC/日志。凭证新增走 `integration.connect.key` / `integration.connect.external`（由引擎验证并保存），`activate/remove` 走 `credential.activate/remove`。

**Rationale**: SDK 的 `ProviderInfo` 无 `authenticated/models` 字段（sdk-facts §B）；认证语义在 integration 层；`credential.list` 返回明文 secret（sdk-facts §A），NFR-003 与 002「headers 不出 main」要求 main-only。以 integration 为行符合 FR-014 与 Qoder 参照。

**Alternatives**: ① 用 `credential.create` 直接建凭证（oauth 分支需自带 token，key 分支绕过引擎验证——弃）；② renderer 直接拿 credential 列表（泄密——弃）；③ 以 provider.activation 推导状态（与认证无关——弃）。

## R2 — OAuth 引导状态机

**Decision**: main 内存状态机（单并发）：`connect({integrationID, methodID, answer?, label?})` → `{attemptID, url, instructions, mode:'auto'|'code', expiresAt}` → renderer 向导（打开浏览器/展示 instructions/必要时输入 code）→ 轮询 `status`（500ms 退避至 2s）→ `complete({code?})` 或 `cancel`。attempt 过期、取消、应用重启均丢弃（不持久化 attemptID）。**完成后统一保证 credential 存在并激活**：若引擎 `complete` 已自动落凭证则直接刷新；若未落，则 main 以授权结果调用 `credential.create({value:{type:'oauth',refresh,access,expires,...},activate:true})`（具体行为在实现首批用真实引擎实测确认并登记批次报告）。

**Rationale**: sdk-facts §A 给出的完整链路；credential.create 的 oauth 分支要求自带 token，说明引擎可能不自动持久化——适配层吸收差异，对 renderer 暴露单一「授权完成」语义。内存态满足「重启放弃」的产品决策（Clarifications 2）。

**Alternatives**: ① 不做 OAuth（不满足 FR-014——弃）；② 引擎 CLI 引导（设置页死胡同——弃）；③ attempt 持久化恢复（复杂度高、SDK 无恢复 API——弃）。

## R3 — 默认模型持久化（settings 扩展）

**Decision**: `AppSettings` 增加 `models: { defaultModel: { providerID: string; id: string } | null }`；`normalizeSettings` 默认 null、非法结构回退 null；**不 bump `APP_SETTINGS_SCHEMA_VERSION`**（新增可选字段向后兼容，旧文件加载得到 null；bump 只在结构不兼容时使用）。`settings:get/update` 复用既有通道（`AppSettingsPatch.models`）。新建会话由 main IPC 层读取默认模型（校验当前模型列表可用性）注入 `session.create({model})`；不可用时回退不传并返回一次性提示标记（`ChatSnapshotView` 或响应字段 `defaultModelFallback?: true`）。

**Rationale**: config 除 shell 外只读（sdk-facts §G），引擎默认来自 opencode.json；客户端默认只能本地存。settings 已有 normalize/migrate 骨架（main/settings/store.ts）。不 bump 版本符合「迁移仅结构不兼容时」原则。

**Alternatives**: ① 写引擎全局 config（不可行——只读）；② 每次会话手动选（违反「开箱即用」——弃）；③ 单独新 JSON 文件（无必要，YAGNI——弃）。

## R4 — 会话级切换与消息呈现

**Decision**: 切换 = `session.switchModel({sessionID, model:{id, providerID}})` / `switchAgent({sessionID, agent})`（返回 void，随后读 `session.get` 或由 durable 事件收敛）；引擎持久化并插入 `model-switched`/`agent-switched` 消息。renderer：生成中（002 busy 态）禁用；切换失败回滚 UI；成功以 `session.model.selected`/`agent.selected` 事件 + 快照为准。002 当前把这两类消息映射为空 system 占位（gateway.ts:484-486）——003 渲染为「已切换模型至 X / 已切换 Agent 至 Y」细线提示（消息内容取引擎消息 parts 或事件 previous/next 字段，映射时补齐名称）。

**Rationale**: sdk-facts §E（持久状态 + 消息 + durable 事件）；FR-015「头部显示 + 影响后续消息」；Q4/Q15 决策。

**Alternatives**: ① 本地记录切换不同步引擎（与引擎状态分叉——弃）；② 乐观更新不依赖事件（SSE 无重放会漂移——弃）；③ 隐藏切换消息（丢语义——弃）。

## R5 — 用量采集与 UI 更新链路

**Decision**: 会话累计：`SessionInfo.cost/tokens` 为快照事实；`session.usage.updated`（ephemeral）→ 新 `UsageEvent` 直接覆盖 store；断线/丢事件由 002 快照刷新校正。消息级：`session.step.ended` 已带 `cost/tokens`——扩展 `StepEvent` 可选字段即时更新当前 assistant 消息；`message.updated` 快照仍是最终校正。UI：右栏 `UsageCard`（cost 固定 4 位 USD；tokens 千分位，分项 input/output/reasoning/cache read/write）；`MessageItem` 底部小字。002 的 `session.step.ended` 映射目前丢弃 cost/tokens（chat-events.ts:263-285），本特性补齐。

**Rationale**: sdk-facts §F；FR-017；Clarifications 5（不做本地累加，事件覆盖 + 快照兜底）。

**Alternatives**: ① 仅靠 message.updated 刷新（会话累计滞后——弃）；② 本地累加 tokens（与引擎漂移——弃）；③ 用 `session.stats`（全局聚合，非会话级——不适用）。

## R6 — E2E 策略（credential 路径与隔离环境）

**Decision**: 沿用 002 隔离（临时 XDG_STATE_HOME/端口）与 mock provider（免认证，provider 无 integrationID → `no-auth`）。credential E2E 在**真实引擎 + 隔离 XDG** 下进行：从 `integration.list` 选择具备 key method 的 integration（若无，fallback：在 fixture workspace 写 `opencode.json` 声明无 key provider，观察其 integration 呈现；仍无则按 Q9 批准降级——credential 覆盖降为集成测试并在 spec/quickstart 记录）。测试值使用无害串（如 `sk-test-riccon-0000`），断言创建/激活/删除与 UI 状态流转；**不断言真实连通**（无第三方）。OAuth 向导状态机用集成测试（fake SDK 事件流）覆盖 pending/complete/failed/expired/cancel，不驱动真实第三方。

**Rationale**: Q9 决策；宪法 V（真实引擎不可 mock 替代）；002 E2E 既有隔离机制。风险与降级口径已获用户确认（grilling R2-⑨）。

**Alternatives**: ① 真实第三方 key（CI 不可用——弃）；② 全部 mock（违反宪法 V——弃）。

## R7 — IPC 通道设计与安全边界

**Decision**: 新增 10 通道：`models:listProviders/listModels/listAgents/createCredential/activateCredential/removeCredential/oauthConnect/oauthStatus/oauthComplete/oauthCancel` + `chat:switchModel/switchAgent`；复用 `settings:get/update`（defaultModel）；事件 `models:invalidate`（目录失效，驱动 renderer 重拉）。脱敏约束：`CredentialView` 无 secret；`OAuthAttemptView` 仅 `{attemptID, integrationID, url, instructions, mode, expiresAt}`（url 为授权页地址）；契约测试对每个响应做「序列化后不含注入的测试密钥串」断言；错误码新增 `MODEL_INVALID_INPUT / MODEL_PROVIDER_NOT_FOUND / MODEL_CREDENTIAL_INVALID / MODEL_OAUTH_FAILED / MODEL_NOT_AVAILABLE`，沿用 `normalizeError`。

**Rationale**: 002 契约模式（IpcInvokeMap + 常量 + 编译期断言 + 白名单）；安全边界来自 sdk-facts §A/H；`models:invalidate` 轻量事件避免把 provider/model 大列表推入事件流。

**Alternatives**: ① 复用 `chat:*` 前缀（语义混杂——弃）；② 通过 `chat:events` 推送目录变更（事件流膨胀——弃）；③ 不提供 invalidate（目录陈旧——弃）。
