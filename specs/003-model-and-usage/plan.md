# Implementation Plan: 模型配置与用量（Model Configuration & Usage）

**Branch**: `003-model-and-usage` | **Date**: 2026-12-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/003-model-and-usage/spec.md`（含 Clarifications 5 条）；决策依据 `.sdd/features/003-model-and-usage/design-decisions.md`（grilling 15 项）+ `sdk-facts.md`（SDK 2.4.3 核查）。

## Summary

交付模型与用量闭环：设置页「模型」页签（provider 四态 + key/oauth/external 凭证新增/激活/删除 + 模型列表 + 默认模型）、会话级模型/Agent 切换（Composer 下拉 + 头部徽标 + 切换系统提示）、用量展示（右栏会话累计卡 + 消息级小字）。

技术路径：main 新增 `main/models` 薄封装（provider/model/agent/credential/integration.oauth），**凭证与 OAuth attempt 全部留 main**，renderer 只接收脱敏视图；默认模型存客户端 `settings.json`（`models.defaultModel`），`session.create` 时传参；切换经 `session.switchModel/switchAgent`（引擎 durable 状态 + `model-switched` 消息）；shared 事件映射扩展 `usage.updated`、`model/agent.selected`（002 现为 KNOWN_IGNORED）与 `step.ended` cost/tokens（002 现丢弃）；renderer 单一 store 增量收敛；E2E 真实 Electron + 真实引擎 + 隔离 XDG。

## Technical Context

**Language/Version**: TypeScript 5.9（strict）/ Node 22+（Electron 45 内置）/ React 19.3

**Primary Dependencies**: 沿用 002（Electron 45、@opencode/client 2.4.3、React 19 + Ant Design 5 + Zustand、Vite 6）；**本特性不新增运行时依赖**

**Storage**: `userData/settings.json` 增加 `models.defaultModel {providerID,id} | null`（normalize 默认 null；**不 bump schemaVersion**——新增可选字段向后兼容，见 research R3）；凭证/连接状态由 opencode 引擎（credential/integration 资源）托管，客户端不落盘任何密钥

**Testing**: L0 tsc+eslint；L1 Vitest（shared 映射/类型、store reducer、models 组件、main 聚合/脱敏/状态机纯逻辑）；L2 集成（IPC 契约全集、ModelsGateway fake SDK、OAuth 状态机、真实引擎桥接冒烟）；L5 Playwright（真实 Electron + 真实 2.4.3 引擎 + 隔离 XDG）

**Target Platform**: Windows 10/11 x64 交付基线；不写死平台路径（NFR-006）

**Project Type**: desktop-app（monorepo：apps/desktop + packages/shared）

**Performance Goals**: 模型页签首载 ≤2s（本地引擎、≤200 模型）；切换请求往返 ≤1s 且 UI 即时反馈；usage 事件到右栏呈现 ≤500ms（NFR-001 口径）；模型下拉 200 项打开不卡顿（虚拟化可选）

**Constraints**: 凭证明文永不出 main（契约+测试双重断言）；OAuth attempt 仅内存、单并发、应用重启放弃；生成中禁止切换（002 busy 态复用）；SSE 无重放 → usage 快照兜底；简体中文文案集中（NFR-008）；改 002 事件映射/契约 → 横切闭包加宽（R-TST-03）

**Scale/Scope**: 单用户单窗口；provider ≤30、模型 ≤200、每 provider 凭证 ≤10；不建本地模型缓存库（每次打开页签拉取 + 事件失效）

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原则 | 核对结论 | 证据/实现方式 |
|---|---|---|
| I. 证据驱动验收 | PASS | 批次报告 + lead L2 重跑 + converge L3/E2E；验收矩阵含 FR-014/015/017 与全部 SC-007 检查点 |
| II. 单一事实源 | PASS | spec/plan 只引用 .sdd FR-014/015/017、SC-007；architecture 模块表已含 renderer/models、renderer/insight，本 plan 落实并回写变更记录 |
| III. 评审门与独立审计 | PASS | 本计划提交门②；converge/验收由 spec-auditor 独立执行 |
| IV. 分层测试与闭包 | PASS | 批次 L1 + L2 闭包；IPC 契约/事件映射/settings schema 命中横切清单 → 闭包加宽 + converge 必查 002 E2E 回归 |
| V. 真实环境验收 | PASS | E2E 真实 Electron + 真实引擎；mock provider 免认证继续用于对话类场景；credential 路径用引擎真实 API + 隔离 XDG（无害值） |
| VI. 代码质量与反脆弱 | PASS | TS strict、eslint；不新增依赖；断言基于行为字段；禁止硬编码 provider/模型计数 |
| VII. UX 与性能基线 | PASS | 沿用 002 暖纸 tokens；页签/下拉/用量卡状态齐全（loading/empty/error/disabled）；三档窗口截图入验收 |
| VIII. 简单性（YAGNI） | PASS | 不做 variant/默认 Agent/汇率/全局统计页；provider 编辑不做（SDK 无写 API）；OAuth 单并发内存态 |
| IX. 上游绑定与薄业务层 | PASS | provider/credential/model/agent/oauth/usage 全部经 SDK；不写 provider 配置、不代管凭证存储 |
| 项目特有条款（安全/边界） | PASS | 凭证明文不出 main；IPC 白名单扩展 + 脱敏断言；P1 无服务端 |

**结论：无违规，Complexity Tracking 为空。**（Phase 1 后复核结论不变。）

## 架构设计（Phase 1 结论）

### main 进程

- `main/models/gateway.ts`（新增）：`ModelsGatewayClient`（SDK 结构化子集：provider.list/get、model.list、agent.list、credential.list/create/activate/remove、integration.list/connect.key/connect.external/oauth.*）；聚合 `ProviderView`（ProviderInfo × IntegrationInfo.connections → 四态；无 integrationID = no-auth；activation=disabled 优先）与脱敏 `CredentialView`；`listModels`（/api/model 扁平 → 分组字段）；`listAgents`；`createKeyCredential/externalCredential`（走 integration.connect.*）、`activate/removeCredential`；错误映射 `MODEL_*` RError。
- `main/models/oauth.ts`（新增）：OAuth 引导状态机——`connect → attempt{attemptID,url,instructions,mode,expiresAt}`（仅内存，单并发）→ 轮询 `status` → `complete(code?)`/`cancel`；attempt 过期/取消/重启即弃；**完成后确保 credential 已创建并激活**（若 complete 不自动落凭证则由 main 用授权响应创建，语义对 renderer 单一化；以真实引擎实测为准，见 research R2）。
- `main/ipc/models.ts`（新增）：`models:*` 通道注册（白名单 + 契约测试）；所有响应经脱敏断言（不含 secret 字段）。
- `main/chat/gateway.ts`（扩展）：`createSession` 接受 `model?/agent?`（默认模型由 IPC 层注入）；新增 `switchModel/switchAgent`（返回更新后 SessionView）；`SessionView` 映射 model/agent；消息映射识别 `model-switched/agent-switched` → 系统提示消息（替换 002 空占位）。
- `main/chat/event-bridge.ts`（扩展）：`session.usage.updated`、`session.model.selected`、`session.agent.selected` 移出 KNOWN_IGNORED 进入正式映射；`provider.updated/model.updated/agent.updated/integration.updated/credential.updated` 触发 renderer 模型目录失效信号（新增轻量事件 `models:invalidate`）。
- `main/settings/store.ts`（扩展）：`models.defaultModel` 读写 + normalize；`toSettingsView` 透出；`settings:update` patch 合并。
- `main/ipc/chat.ts`（扩展）：`chat:switchModel` / `chat:switchAgent` 注册。

### renderer

- `renderer/models/`（新增）：`ModelsSection`（设置页签：Provider 列表 + 模型列表两块）、`ProviderRow`（四态徽标/认证方式/凭证列表/操作）、`CredentialCreateModal`（key 表单按 FormField 渲染；external 登记；oauth 分支打开 `OAuthWizard`）、`OAuthWizard`（说明+打开浏览器+轮询+code 输入+取消/超时）、`ModelList`（能力/上下文/价格 + 设为默认）、`ModelSelect`（Composer 用：按 provider 分组、未认证/禁用置灰、搜索）、`AgentSelect`、`modelsStore`（目录缓存 + invalidate 订阅，供设置页与 Composer 复用）。
- `renderer/settings/SettingsDrawer.tsx`（扩展）：新增「模型」页签（SettingsTab 增 `'models'`；排序：引擎/更新/模型/隐私/权限规则/关于）。
- `renderer/sessions/Composer.tsx`（扩展）：模型/Agent 选择器（生成中 disabled + 提示；无会话时展示默认模型并可临时改，仅用于本次 create）。
- `renderer/sessions/ChatHeader.tsx`（扩展）：当前模型/Agent 只读徽标（与 store 同源）。
- `renderer/sessions/MessageItem.tsx`（扩展）：assistant 消息底部用量小字（tokens 分项 + cost）；`parts/` 新增切换系统提示样式（细线居中）。
- `renderer/context-panel/`（扩展）：会话概览新增 `UsageCard`（cost + tokens 分项，usage 事件实时 + 快照兜底）。
- `renderer/events/store.ts` + `apply.ts`（扩展）：`defaultModel`、会话 model/agent、usage 状态；`usage`/`session(kind=model|agent)`/`step(cost,tokens)` 归并；`models:invalidate` 触发目录刷新。
- `renderer/i18n/zh-CN.ts`（扩展）：003 文案。

### packages/shared

- `chat.ts`（扩展）：`ProviderView/AuthMethodView/CredentialView/ModelView/ModelCostView/AgentView/OAuthAttemptView/OAuthStatusView/TokenUsageView`；`SessionView.model` 复用 `{providerID,id}`；`MessageView.cost/tokens?`；`StepEvent.cost/tokens?`；新 `UsageEvent`；`SessionEventKind` 增 `'model' | 'agent'` 与对应字段；常量（OAUTH_ATTEMPT_TIMEOUT_MS 等）。
- `chat-events.ts`（扩展）：上述三类事件映射 + 防御性字段解析。
- `engine.ts`（扩展）：`AppSettingsModels` + `AppSettings/View/Patch.models`；`createDefaultAppSettings` 默认 `defaultModel: null`；`RErrorCode` 增 `MODEL_*`。
- `ipc-contract.ts`（扩展）：`models:*` 8 通道 + `chat:switchModel/switchAgent`；`SettingsTab` 增 `'models'`；事件 `models:invalidate`；编译期断言覆盖。

### 测试与证据

- L1：shared 映射（usage/model-selected/step cost/脱敏类型）、store reducer（切换/用量/回退）、组件（ProviderRow/CredentialCreateModal/OAuthWizard/ModelSelect/UsageCard/MessageItem 用量）、main（状态聚合、脱敏映射、默认模型 normalize、OAuth 状态机 transition）。
- L2：IPC 契约全集（含新通道 + 脱敏断言：响应序列化不含测试密钥串）、ModelsGateway fake SDK、OAuth 状态机 fake（pending/complete/failed/expired/cancel）、真实引擎桥接（provider/model/agent 列表、createSession 带 model、switchModel 生效）。
- L5：`us8-models-usage.spec.ts`——设置页签四态、凭证 CRUD（真实引擎+隔离 XDG）、默认模型持久化（重启）、无会话临时选择、会话内切换（头部/Composer/系统提示/后续消息生效）、生成中禁用、用量卡与消息级更新、快照恢复一致；三档窗口截图与 UX 证据。
- L4：不新增依赖，但 renderer bundle 变更 → 批次 build + 启动探针。
- `.sdd/testing-standards.md`：新增 `main/models/**`、`renderer/models/**`、`packages/shared/chat*`、`settings` 映射行；IPC 契约/事件映射/settings schema 命中横切清单 → 批次闭包加宽 + converge 必查 002 E2E 回归。

## Project Structure

### Documentation (this feature)

```text
specs/003-model-and-usage/
├── plan.md              # 本文件
├── research.md          # Phase 0：认证聚合/OAuth/默认模型/切换/用量/E2E/IPC 安全
├── data-model.md        # Phase 1：实体、状态机、校验
├── contracts/
│   └── ipc-contract.md  # Phase 1：003 IPC 增量契约
├── quickstart.md        # Phase 1：可运行验证场景
├── checklists/          # G2 输出（下一步）
└── tasks.md             # /speckit-tasks 生成
```

### Source Code (repository root)

```text
apps/desktop/src/
├── main/
│   ├── models/
│   │   ├── gateway.ts          # provider/model/agent/credential 聚合 + 脱敏
│   │   ├── oauth.ts            # OAuth attempt 状态机（内存、单并发）
│   │   └── __tests__/
│   ├── chat/
│   │   ├── gateway.ts          # + createSession(model/agent)、switchModel/switchAgent、切换消息
│   │   ├── event-bridge.ts     # + usage/model/agent 事件映射、models:invalidate
│   │   └── __tests__/
│   ├── ipc/
│   │   ├── models.ts           # models:* 通道
│   │   ├── chat.ts             # + chat:switchModel/switchAgent
│   │   └── __tests__/
│   ├── settings/
│   │   ├── store.ts            # + models.defaultModel
│   │   └── __tests__/
│   └── index.ts                # 装配 ModelsService
├── preload/
│   └── bridge.ts               # + models API + 新 chat 方法
└── renderer/
    ├── models/
    │   ├── ModelsSection.tsx / ProviderRow.tsx / CredentialCreateModal.tsx
    │   ├── OAuthWizard.tsx / ModelList.tsx / ModelSelect.tsx / AgentSelect.tsx
    │   ├── modelsStore.ts      # 目录缓存 + models:invalidate
    │   └── __tests__/
    ├── settings/SettingsDrawer.tsx   # + 模型页签
    ├── sessions/Composer.tsx / ChatHeader.tsx / MessageItem.tsx  # + 选择器/徽标/用量小字
    ├── context-panel/UsageCard.tsx   # + 会话用量卡
    ├── events/store.ts / apply.ts    # + usage/model-agent/defaultModel 状态
    └── i18n/zh-CN.ts
packages/shared/src/
├── chat.ts / chat-events.ts / engine.ts / ipc-contract.ts / index.ts
apps/desktop/e2e/
├── us8-models-usage.spec.ts
└── fixtures/workspace.ts       # 复用 mock provider（免认证）
```

**Structure Decision**: 沿用 001/002 三段式；新增 `main/models` 聚合层与 `renderer/models` 组件域（architecture 模块表已预留 renderer/models、renderer/insight，本特性落实）；renderer 不新增引擎直连，凭证零落地。

## Complexity Tracking

无违规项，空。
