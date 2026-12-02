# Tasks: 模型配置与用量（003）

**Input**: Design documents from `/specs/003-model-and-usage/`

**Prerequisites**: plan.md（required）、spec.md（required）、research.md、data-model.md、contracts/ipc-contract.md、quickstart.md、checklists/（requirements 17/17、model-usage 47/47）

**Tests**: 宪法与 `.sdd/testing-standards.md` 要求测试；每批收尾 L0 + L1 全量 + L2 闭包选择集；终局 L3 + L5 由 auditor 执行。以下任务包含对应测试与 E2E。

**Organization**: 按用户故事分阶段；US1–US4 依赖 Foundational，US2 依赖 US1 的页签骨架，US3 依赖 US1/US2 的目录与选择器基座，US4 独立（依赖事件映射）。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行（不同文件、无未完成依赖）
- **[Story]**: US1–US4
- 每个任务含精确文件路径；`验证：` 给出本地验证命令/断言；`引用 data-model.md §Entity.field` 为字段事实来源

---

## Phase 1: Setup（共享契约与桥）

**Purpose**: 共享类型、IPC 契约、settings 字段与 preload 桥的骨架（全部批次的前置）

- [X] T001 扩展 `packages/shared/src/chat.ts`：新增 `ProviderView/AuthMethodView/FormFieldView/CredentialView/ModelView/ModelCostView/AgentView/OAuthAttemptView/OAuthStatusView/TokenUsageView`、`UsageEvent`、`SessionEventKind += 'model'|'agent'`（含 `model?/agent?` 字段）、`StepEvent.cost?/tokens?`、`MessageView.cost?/tokens?`、`CreateCredentialInput/ChatSwitchModelInput/ChatSwitchAgentInput/OAuthConnectInput/OAuthStatusInput/OAuthCompleteInput` 与常量（OAUTH_POLL_INTERVAL_MS/OAUTH_ATTEMPT_MAX_MS/COST_DISPLAY_DECIMALS）；测试 `packages/shared/src/__tests__/model-types.test.ts`；引用 `data-model.md §ProviderView.status`、`§CredentialView.type`、`§ModelView.cost`、`§AgentView.mode`、`§OAuthAttemptView.mode`、`§TokenUsageView.input`、`§常量.OAUTH_POLL_INTERVAL_MS`
- [X] T002 [P] 扩展 `packages/shared/src/engine.ts`：`AppSettings.models.defaultModel`（`{providerID,id}|null`，默认 null，不 bump schemaVersion）、`AppSettingsView/Patch/models`、`createDefaultAppSettings`；`RErrorCode` 增 `MODEL_INVALID_INPUT/MODEL_PROVIDER_NOT_FOUND/MODEL_CREDENTIAL_INVALID/MODEL_OAUTH_FAILED/MODEL_NOT_AVAILABLE`；测试 `packages/shared/src/__tests__/errors.test.ts`、`ipc-contract.test.ts` 同步；引用 `data-model.md §DefaultModelSetting.defaultModel`、`contracts/ipc-contract.md §错误契约`
- [X] T003 扩展 `packages/shared/src/ipc-contract.ts`：`models:listProviders/listModels/listAgents/createCredential/activateCredential/removeCredential/oauthConnect/oauthStatus/oauthComplete/oauthCancel`、`chat:switchModel/chat:switchAgent`、事件 `models:invalidate`、`SettingsTab += 'models'`；更新 `IPC_INVOKE_CHANNELS/IPC_EVENT_CHANNELS` 与编译期断言；测试 `packages/shared/src/__tests__/ipc-contract.test.ts`；引用 `contracts/ipc-contract.md §模型目录`、`§会话切换`
- [X] T004 扩展 preload 桥：`apps/desktop/src/preload/bridge.ts`、`global.d.ts`（`window.riccon.models.*` 与 `chat.switchModel/switchAgent`、`onModelsInvalidate`）；测试 `apps/desktop/src/preload/__tests__/bridge.test.ts`；引用 `contracts/ipc-contract.md §调用通道`

**Checkpoint**: 类型/契约/桥就位，L0/L1 全绿。

---

## Phase 2: Foundational（阻塞性前置）

**Purpose**: 主进程模型目录/凭证/OAuth/切换/事件映射与 renderer 状态基座

**⚠️ CRITICAL**: 本阶段完成前不得开始用户故事实现。

- [X] T005 扩展 `apps/desktop/src/main/settings/store.ts`：读取/写入/normalize `models.defaultModel`（非法回退 null）、`toSettingsView` 透出；测试 `apps/desktop/src/main/settings/__tests__/store.test.ts`；引用 `data-model.md §DefaultModelSetting.defaultModel`
- [X] T006 新建 `apps/desktop/src/main/models/gateway.ts`（1/3）：`ModelsGatewayClient` 结构化 SDK 子集 + `listProviders`（ProviderInfo × integration.list 四态聚合、`CredentialView` 脱敏、methods/fields 映射）；测试 `.../__tests__/models-gateway.test.ts`（fake SDK）；引用 `data-model.md §ProviderView.status`、`§ProviderView.activation`、`§AuthMethodView.type`、`§CredentialView.active`
- [X] T007 扩展 `main/models/gateway.ts`（2/3）：`listModels`（扁平 ModelInfo → ModelView，providerName/cost/enabled 叠加规则）、`listAgents`（AgentInfo → AgentView）；补 shared 常量 `MODEL_LIST_PAGE_SIZE = 500`（B1 R3 裁决）；测试补 2 个用例；引用 `data-model.md §ModelView.enabled`、`§ModelView.contextLimit`、`§AgentView.hidden`
- [X] T008 扩展 `main/models/gateway.ts`（3/3）：`createKeyCredential`（`integration.connect.key`）、`createExternalCredential`（`integration.connect.external`）、`activateCredential/removeCredential`；输入校验与 `MODEL_*` 错误映射；测试补 3 个用例；引用 `data-model.md §CreateCredentialInput.key`、`§CreateCredentialInput.external`、`§CredentialView.id`
- [X] T009 新建 `apps/desktop/src/main/models/oauth.ts`：单并发 attempt 状态机（connect/status/complete/cancel、过期/取消/重启丢弃、完成后确保凭证创建并激活）；测试 `.../__tests__/oauth.test.ts`（fake SDK 全状态）；引用 `data-model.md §OAuthAttemptView.expiresAt`、`§OAuthAttemptView.mode`、`research.md R2`
- [X] T010 新建 `apps/desktop/src/main/ipc/models.ts` + 装配 `main/index.ts`：`models:*` 8 通道注册（白名单 + `normalizeError`）；测试 `apps/desktop/tests/integration/ipc-contract.test.ts` 扩展（含**脱敏断言**：全部响应序列化不含测试密钥串）；引用 `contracts/ipc-contract.md §脱敏断言`
- [X] T011 扩展 `apps/desktop/src/main/chat/gateway.ts`：`createSession` 接受 `model?/agent?`（默认模型由 IPC 层注入、失效回退并返回 `defaultModelFallback`）、`switchModel/switchAgent`、`SessionView.model/agent` 映射、`model-switched/agent-switched` 消息映射（空占位 → 系统提示）、`chat:switch*` 注册于 `main/ipc/chat.ts`；**移除 `main/ipc/__tests__/chat.test.ts` 的 `CHAT_SWITCH_CHANNELS_PENDING_T011` allowlist 并恢复全量通道断言（B1 D3 裁决延续，不得遗留）**；测试 `.../__tests__/gateway.test.ts`；引用 `data-model.md §SessionView.model`、`§SessionView.agent`、`§ChatSwitchModelInput.model`
- [X] T012 扩展事件映射：`packages/shared/src/chat-events.ts`（`session.usage.updated` → UsageEvent；`session.model.selected/agent.selected` → SessionEvent kind model/agent；`session.step.ended` 带 cost/tokens）与 `apps/desktop/src/main/chat/event-bridge.ts`（移出 KNOWN_IGNORED；provider/model/agent/integration/credential.updated → `models:invalidate`）；测试 `packages/shared/src/__tests__/chat-events.test.ts`、`.../event-bridge.test.ts`；引用 `data-model.md §UsageEvent.tokens`、`§SessionEventKind`、`§StepEvent.cost`
- [X] T013 扩展 renderer 状态：`renderer/events/store.ts`、`apply.ts`（defaultModel/会话 model/agent/usage 状态与归并；`models:invalidate` 订阅）；测试 `renderer/events/__tests__/models-state.test.ts`；引用 `data-model.md §UsageEvent.cost`、`§SessionView.model`、`§DefaultModelSetting.defaultModel`
- [X] T014 新建 `renderer/models/modelsStore.ts`：目录缓存（providers/models/agents）、invalidate 刷新、加载/错误态；测试 `renderer/models/__tests__/models-store.test.ts`；引用 `data-model.md §ProviderView`、`§ModelView`、`§AgentView`

**Checkpoint**: 主进程能力与 renderer 基座就绪，用户故事可开始。

---

## Phase 3: User Story 1 - Provider 与凭证管理（Priority: P1）🎯 MVP

**Goal**: 设置页「模型」页签：provider 四态、key/external/OAuth 凭证新增、激活/删除、脱敏展示。

**Independent Test**: 打开设置模型页签 → 四态正确 → 配置 Key 后状态已连接、模型可选 → 删除回到需认证；OAuth 向导状态机（mock）。

- [X] T015 [US1] 实现 `renderer/models/ProviderRow.tsx`（四态徽标/认证方式/凭证列表脱敏/禁用只读）与列表容器；测试 `renderer/models/__tests__/provider-row.test.tsx`；引用 `data-model.md §ProviderView.status`、`§CredentialView.label`、`§AuthMethodView.label`
- [X] T016 [P] [US1] 实现 `renderer/models/CredentialCreateModal.tsx`（key 表单按 FormFieldView 渲染、external 登记、提交/校验/错误态）；测试 `.../credential-modal.test.tsx`；引用 `data-model.md §CreateCredentialInput.key`、`§FormFieldView.required`
- [X] T017 [P] [US1] 实现 `renderer/models/OAuthWizard.tsx`（说明/打开浏览器/状态轮询/粘贴 code/取消/超时/重试）；测试 `.../oauth-wizard.test.tsx`（fake IPC 全状态）；引用 `data-model.md §OAuthAttemptView.instructions`、`§OAuthAttemptView.mode`
- [X] T018 [US1] 实现 `renderer/models/ModelsSection.tsx` + `renderer/settings/SettingsDrawer.tsx` 接入「模型」页签（排序：引擎/更新/模型/隐私/权限规则/关于）；测试 `renderer/settings/__tests__/settings-drawer.test.tsx`；引用 `contracts/ipc-contract.md §SettingsTab`
- [X] T019 [US1] US1 测试与 E2E 片段：组件空态/错误态/禁用态补齐；E2E `apps/desktop/e2e/us8-models-usage.spec.ts` 中 provider 四态 + credential CRUD（真实引擎 + 隔离 XDG + 无害值；环境无 key method integration 时按降级口径记录）；验证：`npm run test:e2e -w @riccon/desktop -- us8`

**Checkpoint**: 凭证配置闭环可演示。

---

## Phase 4: User Story 2 - 默认模型与新会话（Priority: P1）

**Goal**: 模型列表（能力/上下文/价格）+ 默认模型设置与持久化；新会话按默认/临时选择创建；失效回退提示。

**Independent Test**: 设默认 → 新建会话验证 → 重启保持 → 无会话临时改选不写回 → 未认证模型置灰。

- [X] T020 [US2] 实现 `renderer/models/ModelList.tsx`（分组展示、能力/上下文/价格、设为默认、未认证/禁用置灰与原因提示）；测试 `.../model-list.test.tsx`；引用 `data-model.md §ModelView.cost`、`§ModelView.enabled`、`§ModelView.status`
- [X] T021 [US2] 实现默认模型持久化接线：`renderer/models/`（settings:update(models.defaultModel)）与 `main/ipc/chat.ts` 创建时注入/失效回退（`defaultModelFallback` 提示一次）；测试 `main/ipc/__tests__/chat-default-model.test.ts`；引用 `data-model.md §默认模型解析`、`§DefaultModelSetting.defaultModel`
- [X] T022 [P] [US2] 实现 `renderer/sessions/Composer.tsx` 无会话模型选择（显示默认、临时改选仅用于本次 create、不写回）；测试 `renderer/sessions/__tests__/composer-model.test.tsx`；引用 `data-model.md §默认模型解析`
- [X] T023 [US2] US2 测试与 E2E 片段：默认模型持久化（重启）+ 临时选择 + 失效回退提示；E2E 扩展 `us8-models-usage.spec.ts`；验证：`npm run test:e2e -w @riccon/desktop -- us8`

**Checkpoint**: US1 + US2 构成「配置一次开箱即用」MVP。

---

## Phase 5: User Story 3 - 会话内模型/Agent 切换（Priority: P1）

**Goal**: Composer 模型/Agent 下拉、头部徽标、生成中禁用、切换系统提示、失败回滚。

**Independent Test**: 会话内切换 → 头部/Composer 同步 + 系统提示 + 后续消息生效；生成中禁用；重启后持久。

- [X] T024 [US3] 实现 `renderer/models/ModelSelect.tsx` 与 `AgentSelect.tsx`（按 provider 分组、subagent/hidden 排除、置灰规则、生成中 disabled+提示）接入 Composer 工具栏；测试 `.../model-select.test.tsx`；引用 `data-model.md §ModelView.enabled`、`§AgentView.mode`、`§AgentView.hidden`
- [X] T025 [US3] 实现 `renderer/sessions/ChatHeader.tsx` 模型/Agent 只读徽标（store 同源）与切换交互接线（chat:switchModel/switchAgent、失败回滚原值 + RError 提示）；测试 `renderer/sessions/__tests__/chat-header.test.tsx`；引用 `data-model.md §会话切换（状态机）`、`§SessionView.model`
- [X] T026 [US3] 实现切换系统提示渲染：`renderer/sessions/parts/SwitchNotice.tsx` + 消息映射消费（细线居中、「已切换模型至 X / 已切换 Agent 至 Y」）；测试 `renderer/sessions/__tests__/switch-notice.test.tsx`；引用 `data-model.md §ModelSwitchNotice`（spec Key Entities）
- [X] T027 [US3] US3 集成与 E2E 片段：切换事件→store→头部/提示全链路；E2E 扩展 `us8-models-usage.spec.ts`（切换生效/生成中禁用/重启持久）；验证：`npm run test:e2e -w @riccon/desktop -- us8`
- [X] T028 [US3] 切换失败与竞态路径测试：生成中禁用断言、目标列表过期（MODEL_NOT_AVAILABLE）、引擎错误回滚与提示（fake IPC）；测试 `renderer/sessions/__tests__/switch-failure.test.tsx`、`main/chat/__tests__/switch-errors.test.ts`；引用 `data-model.md §会话切换（状态机）`、`§校验规则`

**Checkpoint**: 切换能力完整，模型能力闭环。

---

## Phase 6: User Story 4 - 用量展示（Priority: P2）

**Goal**: 右栏会话累计用量卡 + assistant 消息级用量小字；USD 4 位小数；事件实时 + 快照一致。

**Independent Test**: 发消息 → 用量卡增长 → 消息小字 → 重开会话数值一致 → 新会话空态。

- [X] T029 [US4] 实现 `renderer/context-panel/UsageCard.tsx`（会话累计 cost/tokens 分项、事件覆盖、快照校正、空态）；测试 `renderer/context-panel/__tests__/usage-card.test.tsx`；引用 `data-model.md §TokenUsageView.input`、`§UsageEvent.cost`、`§常量.COST_DISPLAY_DECIMALS`
- [X] T030 [US4] 实现 `renderer/sessions/MessageItem.tsx` 消息级用量小字（assistant、step 即时 + message.updated 校正）；测试 `renderer/sessions/__tests__/message-usage.test.tsx`；引用 `data-model.md §MessageView.cost`、`§StepEvent.tokens`
- [X] T031 [US4] US4 测试与 E2E 片段：用量卡/消息级/快照一致/空态；E2E 扩展 `us8-models-usage.spec.ts`；验证：`npm run test:e2e -w @riccon/desktop -- us8`

**Checkpoint**: 全部 US 完成。

---

## Phase 7: Polish & Cross-Cutting

- [X] T032 完成 `apps/desktop/e2e/us8-models-usage.spec.ts` 全场景（全 US 串联 + 三档窗口 1280/1024/960 截图 + 状态覆盖）；**性能测量**：页签首载 ≤2s、切换请求往返 ≤1s、usage 事件到右栏呈现 ≤500ms（记录原始耗时入验收证据）；验证：`npm run test:e2e -w @riccon/desktop -- us8`
- [X] T033 [P] 文案集中与状态补全：`renderer/i18n/zh-CN.ts` 003 文案（模型/凭证/OAuth/用量/错误）；空态/loading/error/disabled 全审查；测试相关组件快照断言
- [X] T034 横切回归：`npm run build -w @riccon/desktop` + 启动探针 + **002 全量 E2E 回归**（IPC/事件映射/settings 变更闭包）；验证：`npm run test:e2e -w @riccon/desktop`
- [X] T035 quickstart 验证执行：按 `specs/003-model-and-usage/quickstart.md` 手工路径逐项执行并落证据（`.sdd/features/003-model-and-usage/acceptance/`）；验证：证据文件存在且完整
- [X] T036 收尾核对：tasks 全勾选复核、批次报告归档准备、`current.json` 基线与下一步更新
- [X] T037 [修复] 修复 us8 Polish 场景中断按钮瞬时断言（R-TST-04 flake 判定：lead 全量 E2E 1 failed / isolated 2/2 通过；失败快照显示回复已完成、状态空闲，mock 响应过快错过「中断生成」按钮捕获）：改为结果导向断言（等待助手回复文案 + 消息级用量出现 + 用量增长），中断按钮可见性覆盖保留给 US3 生成中禁用场景（hang 制造可控 busy）；验证：`npx playwright test --config e2e/playwright.config.ts us8-models-usage.spec.ts -g "Polish"` isolated ≥2 次 + us8 全场景 1 次稳定；测试 `apps/desktop/e2e/us8-models-usage.spec.ts`
- [X] T038 [修复·根因] 修复 us8 mock 响应队列场景间串扰（R-TST-04：B8/B9 两次全量 E2E 均为 Polish 场景失败、isolated 通过；B9 后失败快照显示 Polish prompt 消费到前序场景文本「用量测试回复」而非「Polish 用量回复」→ 共享 mock server 队列残留/错位，非产品缺陷）：Polish 场景开始前 `modelServer.reset()` 对齐队列；断言文本无关化（等待 assistant 回复出现 + `message-usage` 可见 + 用量 tokens 增长；或按 hang 可控 busy 恢复中断覆盖）；验证：Polish isolated ×2 + **us8 全场景连续 2 轮** + 全量 E2E 1 轮全部稳定；测试 `apps/desktop/e2e/us8-models-usage.spec.ts`（必要时 `fixtures/mock-model-server.ts`）

---

## 依赖关系

- **Setup（T001–T004）** → 全部后续（T001 与 T002 可并行；T003 依赖 T001/T002 类型；T004 依赖 T003）。
- **Foundational（T005–T014）** → 全部 US（T006 依赖 T001；T009 依赖 T001/T006；T010 依赖 T003/T006–T009；T011 依赖 T002/T003；T012 依赖 T001；T013 依赖 T001/T012；T014 依赖 T003/T013）。
- **US1（T015–T019）** 依赖 Foundational；T016/T017 与 T015 可并行（不同文件），T018 依赖 T015/T016/T017，T019 依赖 T018。
- **US2（T020–T023）** 依赖 US1（页签骨架）；T022 与 T020 可并行。
- **US3（T024–T028）** 依赖 US1/US2（目录 store 与 Composer 基座）。
- **US4（T029–T031）** 依赖 Foundational（事件映射 T012）；可与 US2/US3 并行推进，但按串行批次执行。
- **Polish（T032–T036）** 依赖全部 US。

## 并行示例

- T001 ∥ T002（shared 两个文件）
- T015 ∥ T016 ∥ T017（US1 三个独立组件）
- T020 ∥ T022（模型列表与 Composer 选择器）
- T029 ∥ T030（用量卡与消息小字）

## 实施策略

- **MVP**: US1 + US2（凭证配置 + 默认模型闭环）——游客可配置 Key 并开箱即用对话。
- **增量**: US3 切换 → US4 用量 → Polish（E2E/回归/证据）。
- **批次**: B1=T001–004；B2=T005–009；B3=T010–014；B4=T015–019；B5=T020–023；B6=T024–028；B7=T029–031；B8=T032–036（单批 ≤5，符合子代理路径约束；MCP 路径可放宽至 ≤8）。
- **横切必查**: T003/T011/T012/T013/T034 命中 IPC 契约/事件映射/settings schema/跨特性 UI → 闭包加宽 + converge 必查 002 E2E。

## Data Model Field Coverage

| data-model 字段 | 实现任务 | 测试任务 |
|---|---|---|
| `ProviderView.status/activation/integrationID/methods/credentials` | T006, T015 | T006, T015 |
| `AuthMethodView.type/methodID/label/fields` | T006, T016 | T006, T016 |
| `CredentialView.id/integrationID/label/type/active` | T006, T008, T015, T016 | T006/T008/T015 |
| `ModelView.*`（id/providerID/name/capabilities/limit/cost/status/enabled） | T007, T020 | T007, T020 |
| `ModelCostView.input/output/cacheRead/cacheWrite` | T007, T020 | T007, T020 |
| `AgentView.id/name/mode/hidden` | T007, T024 | T007, T024 |
| `OAuthAttemptView.attemptID/integrationID/url/instructions/mode/expiresAt` | T009, T017 | T009, T017 |
| `OAuthStatusView.status` | T009, T017 | T009, T017 |
| `DefaultModelSetting.defaultModel` | T002, T005, T021, T022 | T005, T021 |
| `TokenUsageView.input/output/reasoning/cacheRead/cacheWrite` | T001, T029, T030 | T029, T030 |
| `UsageEvent.cost/tokens` | T001, T012, T013, T029 | T012, T013 |
| `UsageEvent.sessionID` | T001, T012, T013 | T012 |
| `FormFieldView.name/type/label/required/options` | T006, T016 | T006, T016 |
| `ModelSwitchNotice.sessionID/messageID/kind/target` | T011, T026 | T026 |
| `MessageView.cost/tokens` | T001, T012, T030 | T030 |
| `SessionEventKind += model/agent`；`SessionEvent.model/agent` | T001, T012, T013, T025 | T012, T013 |
| `StepEvent.cost/tokens` | T001, T012, T030 | T012, T030 |
| `SessionView.model/agent` | T011, T013, T025 | T011 |
| `CreateCredentialInput.key/external` | T003, T008, T016 | T008, T016 |
| `ChatSwitchModelInput.model` / `ChatSwitchAgentInput.agent` | T003, T011, T024 | T011 |
| `OAuthConnectInput/StatusInput/CompleteInput` | T003, T009, T017 | T009, T017 |
| 常量 `OAUTH_POLL_INTERVAL_MS/OAUTH_ATTEMPT_MAX_MS/COST_DISPLAY_DECIMALS` | T001, T009, T029 | T009, T029 |

---

## Phase 8: Convergence

> converge-R1（2026-12-02，spec-auditor，执行 HEAD `b32011e`）：无视既有勾选状态按行为复核，发现以下差距并追加任务（不改既有任务）。证据见 `.sdd/features/003-model-and-usage/converge-report.md`。

- [X] T039 模型列表展示输入/输出模态 per FR-014 (partial)：`renderer/models/ModelList.tsx` 展示 `ModelView.inputModalities/outputModalities`（中文标签、空值不显示）；补 `model-list.test.tsx` 断言；验证：`npx vitest run apps/desktop/src/renderer/models/__tests__/model-list.test.tsx` + 验收截图复核
- [X] T040 用量快照校正覆盖 tokens（零成本模型不回退） per SC-007/FR-017 (partial)：`renderer/context-panel/UsageCard.tsx` 的 `resolveUsage` 在 cost 相等时比较 tokens 总量（快照更高则采用快照）或在快照水合时重置 live usage；补 0-cost/丢事件用例；验证：`npx vitest run apps/desktop/src/renderer/context-panel/__tests__/usage-card.test.tsx`（新增 ≥2 用例）
- [X] T041 设置页标记默认模型不可用 per FR-015 Edge (partial)：默认模型不在最新列表或 `enabled=false` 时，模型页签保留该选择并显示「默认模型不可用」提示/占位（含原因、引导重设）；补 `models-section`/`model-list` 测试；验证：组件测试 + 验收截图
- [X] T042 无可用模型/凭证失效给出可操作提示 per spec Edge (partial)：main 将引擎无模型/凭证失效错误映射为 `MODEL_NOT_AVAILABLE`（action `openSettings`），renderer 在新建会话/发送失败时提示引导「设置 → 模型」配置凭证；补 main/renderer 测试；验证：`main/ipc/__tests__/chat-default-model.test.ts` 扩展 + `composer-state` 测试
- [X] T043 OAuth 默认凭证标签 per Clarifications 2 (partial)：`main/models/oauth.ts` 的 `connect` 未传 label 时使用 `defaultCredentialLabel(provider.name)`（与 key/external 一致）；补 `oauth.test.ts`（fake SDK）；验证：`npx vitest run apps/desktop/src/main/models/__tests__/oauth.test.ts`
- [X] T044 切换系统提示使用展示名 per data-model §ModelSwitchNotice.target (partial)：`model-switched`/`agent-switched` 提示优先展示模型/Agent 名称（目录/快照补齐，缺失回退 id）；补 `switch-notice.test.tsx` 与 E2E 断言；验证：us8 US3 场景 + 组件测试
- [X] T045 003 文案集中 per NFR-008/T033 (partial)：迁移 `OAuthWizard.tsx` 全部硬编码文案（`zhCN.oauth` 已存在）、`ModelList` 状态标签/「重试」、`App.tsx` defaultModelFallback 提示、`ProviderRow` 凭证类型/环境方式展示到 zh-CN；无行为变化；验证：受影响组件测试 + L0
- [X] T046 极长模型名/价格截断+tooltip per spec Edge (partial)：Composer/头部徽标/模型列表对超长模型名与价格文本截断（省略号）并提供 title tooltip，1280/1024/960 三档不撑破；验证：组件测试 + 验收三档截图
- [X] T047 E2E 测试基座隔离缺口（PII 泄漏） per plan「隔离 XDG」/testing-standards §4.2 (contradicts)：`apps/desktop/e2e/fixtures/app.ts` 仅隔离 `XDG_STATE_HOME`（us8 另加 `XDG_CONFIG_HOME`），未隔离 `XDG_DATA_HOME`/`XDG_CACHE_HOME` → 引擎读取开发者真实 `~/.local/share/opencode/opencode.db`，设置-模型页显示真实 OAuth 凭证 label（真实邮箱）并写入 B8 已提交截图 `acceptance/screenshots/models-1280.png` 等（PII 入库），且 E2E 会话污染真实 opencode 数据。修复：fixtures/app.ts 为每次 launch 增加独立临时 `XDG_DATA_HOME`/`XDG_CACHE_HOME`（含清理与 Windows 句柄重试），全量 E2E（001/002/003）在空数据下通过（models.dev 首载允许网络/预热策略）；重新生成并替换 003 `acceptance/screenshots/` 中含 PII 的 8 张套件截图（或移入 `suite-output/` 并替换为干净证据）；验证：全量 E2E 1 轮 + 人工检查截图无真实凭证/邮箱 + 真实 opencode.db mtime 不再变化
- [X] T048 [修复] E2E 冷隔离稳定性（models.dev 冷加载波动，R-TST-04）：T047 隔离 XDG_DATA_HOME 后每次测试冷加载 models.dev，全量首轮出现 002 us5「初始回复 20s 未出现」/us4 时延 1419ms 波动（isolated 复跑均通过；B13 第 2 轮与 lead 复跑各 29/29）；加固：fixture 在每测试隔离目录预置 models.dev 缓存 seed（优先复制本机既有缓存快照到测试临时根，不入库大文件；无缓存时允许网络并记录）或采用引擎离线/禁用刷新开关（调查后择一并登记缓存位置/体积）；目标：全量 E2E **连续 2 轮 29 passed 无波动**；验证：全量 E2E ×2 + us5/us4 冷启动专项 ≥2 次；测试 `apps/desktop/e2e/fixtures/**`（必要时 us5 预热等待）
- [X] T049 无默认模型/默认失效回退时显示引擎实际默认模型 per FR-015/US2 AC3 (partial)：`chat:createSession` 未传 model（未设默认或默认失效回退）时，main 经引擎 `model.default()` 解析实际默认模型并随 `CreateSessionResult`（复用 `SessionView.model`）返回，renderer 头部/Composer 显示该值（不再「—」）；补 main 测试（model.default 可用/为空）、renderer 断言与 E2E 两路径（无默认 + 回退）；验证：`npx vitest run apps/desktop/src/main/ipc/__tests__/chat-default-model.test.ts` + us8/验收脚本断言 header 显示实际模型（探针证据 PROBE-us2-ac3.png：现状请求 model=echo 而 header=—）
- [X] T050 [修复] 极长模型名截断失效（T046 Edge 部分满足，R3 UX 候选 MEDIUM）：`.ric-truncate` 应用于 inline span 时 max-width 失效 → ModelList 行不省略、设置抽屉出现横向滚动；修复为 `display:inline-block`（或块级容器结构）使 ellipsis 生效，设置抽屉无横向滚动（`scrollWidth <= clientWidth`）、三档窗口（1280/1024/960）不撑破、长名保留 title 全文；补/调整 `model-list.test.tsx` 断言与 us8 Polish 截图取证；验证：定向单测 + us8 1 轮
