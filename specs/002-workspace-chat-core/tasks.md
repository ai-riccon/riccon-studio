# Tasks: 工作空间与会话聊天核心（002）

**Input**: Design documents from `/specs/002-workspace-chat-core/`

**Prerequisites**: plan.md（required）、spec.md（required）、research.md、data-model.md、contracts/ipc-contract.md、quickstart.md、checklists/（requirements 17/17、chat-core 40/40、ux 30/30）

**Tests**: 本项目宪法与 `.sdd/testing-standards.md` 要求测试；每个批次收尾 L0 + L1 全量 + L2 闭包选择集，终局 L3 + L5 由 auditor 执行。以下任务包含对应测试与 E2E。

**Organization**: 按用户故事分阶段；US1–US6 均依赖 Foundational，US6 视觉基线在组件就绪后收口。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行（不同文件、无未完成依赖）
- **[Story]**: US1–US6
- 每个任务含精确文件路径；`验证：` 给出该任务的本地验证命令/断言

---

## Phase 1: Setup（共享基础设施）

**Purpose**: 依赖、共享契约与 E2E 基座骨架

- [X] T001 在 `apps/desktop/package.json` 显式声明 `@ant-design/icons@5.6.1`、`@tanstack/react-virtual@3.14.31`、`react-markdown@10.1.0`、`remark-gfm@4.0.1`，更新 lockfile；验证：`npm install` + typecheck/lint + **L4 构建探针**（依赖变更命中横切清单，B1 收口执行 `npm run build -w @riccon/desktop`）
- [X] T002 实现 E2E mock provider 基座 `apps/desktop/e2e/fixtures/mock-model-server.ts`（OpenAI 兼容 SSE：text/tool_calls/usage/[DONE]；permission 脚本）与 `apps/desktop/e2e/fixtures/workspace.ts`（临时 workspace + `opencode.json` 的 providers/model/permissions + provider 预热等待）；验证：fixture 自检通过，可供 US2/US4 E2E 直接使用（research R6）
- [X] T003 实现共享领域类型与常量 `packages/shared/src/chat.ts`（WorkspaceStateView/SessionView/MessageView/PermissionRequestView/SavedPermissionView/AttachmentRef/ChatConnectionState/ChatEvent 与 MAX_* 常量）；测试 `packages/shared/src/__tests__/chat-types.test.ts`；引用 `data-model.md §AttachmentRef.size`、`§SessionMessagesWindow.items`、`§ChatConnectionState.status`
- [X] T004 扩展 IPC 契约与 preload：`packages/shared/src/ipc-contract.ts`（workspaces:*、chat:*、chat:events/chat:connection）、`apps/desktop/src/preload/bridge.ts`、`apps/desktop/src/preload/global.d.ts`；测试 `packages/shared/src/__tests__/ipc-contract.test.ts`、`apps/desktop/src/preload/__tests__/bridge.test.ts`；引用 `contracts/ipc-contract.md`
- [X] T005 实现共享事件映射纯函数 `packages/shared/src/chat-events.ts`（`toChatEvent`、已知未消费静默、未知/非法载荷返回 null、`session.execution.*` 终态映射）；测试 `packages/shared/src/__tests__/chat-events.test.ts`；引用 `data-model.md §ChatEvent`、`§MessageView`

---

## Phase 2: Foundational（阻塞性前置）

**Purpose**: 所有用户故事共用的主进程传输、持久化、IPC、主题与状态基座

**⚠️ CRITICAL**: 本阶段完成前不得开始用户故事实现。

- [X] T006 为 `apps/desktop/src/main/engine/lifecycle.ts` 增加只读 `getEndpoint()`（返回 url + auth），不改变生命周期语义；测试 `apps/desktop/src/main/engine/__tests__/lifecycle.test.ts`；验证：现有引擎测试全绿
- [X] T007 实现 `apps/desktop/src/main/chat/gateway.ts`：`OpenCode.make({baseUrl,headers})` 封装（session list/create/update/remove、message list、prompt files/delivery、interrupt、permission request/reply/saved、project list）；扩展 `packages/shared/src/engine.ts` 的 `RErrorCode`（WORKSPACE_INVALID/WORKSPACE_NOT_FOUND/CHAT_ENGINE_UNAVAILABLE/CHAT_SESSION_NOT_FOUND/CHAT_PERMISSION_NOT_FOUND/ATTACHMENT_INVALID/CHAT_INVALID_INPUT）并补 shared 测试；测试 `apps/desktop/src/main/chat/__tests__/gateway.test.ts`；引用 `data-model.md §SessionView.id`、`§SessionView.projectID`、`§SessionView.directory`、`§SessionView.createdAt`、`§SessionView.updatedAt`、`§SessionView.archived`、`§SessionView.retry`、`§MessageView.id`、`§MessageView.createdAt`、`§MessageView.parts`、`§PermissionRequestView.resources`、`§SavedPermissionView.projectID`
- [X] T008 实现 `apps/desktop/src/main/chat/connection.ts`：bundled 用 lifecycle endpoint + Service.headers、external 用持久化凭证构建 headers；测试 `.../__tests__/connection.test.ts`；引用 `data-model.md §ChatConnectionState.status`
- [X] T009 实现 `apps/desktop/src/main/workspace/service.ts`：workspaces.json ≤10 去重/移除、ui-state.json（activeWorkspacePath/activeSessionByWorkspace）、目录校验；测试 `.../__tests__/workspace-service.test.ts`；引用 `data-model.md §WorkspaceRef.path`、`§WorkspaceRef.name`、`§WorkspaceRef.lastOpenedAt`、`§UIState.activeWorkspacePath`、`§UIState.activeSessionByWorkspace`、`§常量.MAX_WORKSPACES`
- [X] T010 实现 `apps/desktop/src/main/chat/attachments.ts`：原生多选、realpath 工作空间前缀、普通文件、数量/大小校验、`file://` URI 转换；测试 `.../__tests__/attachments.test.ts`；引用 `data-model.md §AttachmentRef.path`、`§AttachmentRef.name`、`§AttachmentRef.size`、`§常量.MAX_ATTACHMENTS`、`§常量.MAX_ATTACHMENT_BYTES`
- [X] T011 实现 `apps/desktop/src/main/chat/event-bridge.ts`：`event.subscribe()` 订阅、连接状态机、1/2/5/10s 退避、16ms/200 条批处理、未知/非法载荷日志（同类型 1 条/分钟、≤1MB 滚动）；测试 `.../__tests__/event-bridge.test.ts`；引用 `data-model.md §ChatEvent`、`§ChatConnectionState.attempt`、`§ChatConnectionState.reconnected`、`§常量.EVENT_BATCH_INTERVAL_MS`、`§常量.EVENT_BATCH_MAX`
- [X] T012 实现 IPC 注册与装配：`apps/desktop/src/main/ipc/chat.ts`、`apps/desktop/src/main/ipc/workspace.ts`、`apps/desktop/src/main/index.ts`（gateway/event-bridge/workspace service 生命周期）；测试 `apps/desktop/tests/integration/ipc-contract.test.ts`；引用 `contracts/ipc-contract.md §WorkspaceStateView`、`§ChatSnapshotView`
- [X] T013 实现主题基座：`apps/desktop/src/renderer/theme/tokens.css`（暖纸 tokens）、`theme.ts`（AntD ConfigProvider 映射、系统字体、动效）、`renderer/main.tsx` 注入；测试 `renderer/theme/__tests__/theme.test.ts`；引用 `.sdd/architecture.md §UI/UX 设计基线`
- [X] T014 实现 renderer 收敛 store：`renderer/events/store.ts`、`apply.ts`、`selectors.ts`（事件幂等、seq 断档刷新、窗口/流式/权限/连接状态）；测试 `renderer/events/__tests__/*.test.ts`；引用 `data-model.md §SessionMessagesWindow.oldestCursor`、`§SessionMessagesWindow.hasMore`、`§SessionMessagesWindow.lastStreamOrdinal`、`§ChatEvent`
- [X] T015 实现三栏骨架：`renderer/app-shell/AppShell.tsx`、`renderer/App.tsx`、`renderer/styles.css`（侧栏/对话/上下文面板占位、1024/960 折叠）；测试 `renderer/app-shell/__tests__/app-shell.test.ts`；引用 `spec §FR-034`

---

## Phase 3: User Story 1 - 工作空间与会话管理（Priority: P1）🎯 MVP

**Goal**: 打开/切换工作空间、最近列表、会话分组、新建/搜索/重命名/归档/删除、重启恢复。

**Independent Test**: 打开两个目录 → 各建会话 → 切换空间验证隔离 → 重命名/归档/删除 → 重启恢复。

- [X] T016 [US1] 实现 workspace/session 命令处理：`main/ipc/workspace.ts`（openDialog/add/remove/setActive/setActiveSession）与 `main/ipc/chat.ts`（listSessions/createSession/getSession/updateSession/deleteSession；`chat:refresh` 的 activeSession 在非首屏/归档时按 id 回退获取）；测试 `tests/integration/workspace-session.test.ts`；引用 `data-model.md §SessionView.title`、`§SessionView.status`、`§UIState.activeSessionByWorkspace`
- [X] T017 [US1] 实现侧栏与工作空间切换：`renderer/sessions/WorkspaceSwitcher.tsx`、`SessionSidebar.tsx`、`SessionItem.tsx`、`SessionSearch.tsx`（分组/搜索/已归档筛选/角标/选中 pill）；测试 `renderer/sessions/__tests__/sidebar.test.tsx`；引用 `data-model.md §SessionView.updatedAt`、`§SessionView.archived`
- [X] T018 [US1] 实现会话生命周期交互：重命名/归档/取消归档/删除二次确认/归档当前会话选中回退/工作空间打开校验与重启恢复（`renderer/sessions/session-actions.ts` + `AppShell` 接线）；测试 `renderer/sessions/__tests__/session-actions.test.tsx`；引用 `data-model.md §SessionView.archived`、`§UIState.activeWorkspacePath`
- [X] T019 [US1] US1 测试与 E2E：`apps/desktop/e2e/us1-workspace-sessions.spec.ts`（两目录隔离/搜索/归档筛选/删除确认/重启恢复/无效目录）；验证：`npm run test:e2e -w @riccon/desktop -- us1`

**Checkpoint**: US1 独立可演示。

---

## Phase 4: User Story 2 - 对话与流式渲染（Priority: P1）

**Goal**: 历史消息、流式 text/reasoning、工具卡片、中断、长会话分页/虚拟滚动。

**Independent Test**: 发送消息观察流式/工具卡片；中断；重开会话验证历史完整；1000 条会话可浏览。

- [X] T020 [US2] 实现 message/prompt/interrupt 命令处理：`main/ipc/chat.ts` + `main/chat/gateway.ts`（listMessages/sendPrompt/interrupt，分页与错误映射）；测试 `tests/integration/messages-prompt.test.ts`；引用 `data-model.md §MessageView.role`、`§MessageView.outcome`、`§SessionMessagesWindow.items`、`§常量.SESSION_PAGE_SIZE`、`§常量.MESSAGE_PAGE_SIZE`
- [X] T021 [US2] 实现消息列表与虚拟滚动：`renderer/sessions/MessageList.tsx`、`MessageItem.tsx`、`useMessageWindow`（首屏 desc→反转、向上 cursor 加载、TanStack Virtual 锚点）；**必须在真实 2.4.3 引擎验证 `cursor.next` 指向更早一页**，不符则调整网关映射并记录；测试 `renderer/sessions/__tests__/message-list.test.tsx`；引用 `data-model.md §SessionMessagesWindow.oldestCursor`、`§SessionMessagesWindow.hasMore`、`§MessageView.id`、`§MessageView.createdAt`
- [X] T022 [US2] 实现消息分部分渲染：`renderer/sessions/parts/TextPart.tsx`（Markdown/GFM、禁 raw HTML）、`ReasoningPart.tsx`、`ToolCard.tsx`（折叠/状态/错误摘要）、`FilePart.tsx`；测试 `renderer/sessions/__tests__/parts.test.tsx`；引用 `data-model.md §MessageView.parts`
- [X] T023 [US2] 实现流式归并与中断收敛：`renderer/events/apply.ts` + `renderer/sessions/ChatPane.tsx`（ordinal 幂等、tool 状态机、tool name 缺失占位并在 message.updated 补齐、execution.* 终态刷新、interrupt 按钮/中断态）；测试 `renderer/events/__tests__/streaming.test.ts`；引用 `data-model.md §ChatEvent`、`§SessionMessagesWindow.lastStreamOrdinal`
- [X] T024 [US2] US2 测试与 E2E：`apps/desktop/e2e/us2-chat-streaming.spec.ts`（文本流式/工具卡/中断/历史回显/切走切回快照/长会话分页）；验证：`npm run test:e2e -w @riccon/desktop -- us2`

**Checkpoint**: US1 + US2 主闭环可用。

---

## Phase 5: User Story 3 - Composer 输入增强（Priority: P2）

**Goal**: 文本/附件/queue·steer/Enter·Shift+Enter/中断按钮。

**Independent Test**: Enter/Shift+Enter；附件随消息发送；生成中 queue/steer 行为。

- [X] T025 [US3] 实现 Composer 组件：`renderer/sessions/Composer.tsx`（多行自增高、Enter/Shift+Enter、IME 组合态、生成中 queue/steer 分段、停止/发送按钮）；测试 `renderer/sessions/__tests__/composer.test.tsx`；引用 `spec §FR-012`、`data-model.md §AttachmentRef.name`
- [X] T026 [US3] 实现附件选择与校验接线：`renderer/sessions/AttachmentPicker.tsx` + `main/chat/attachments.ts` 的 E2E 路径注入（仅未打包 + env）；测试 `renderer/sessions/__tests__/attachment-picker.test.tsx`、`main/chat/__tests__/attachments.test.ts`；引用 `data-model.md §AttachmentRef.path`、`§AttachmentRef.size`、`§常量.MAX_ATTACHMENT_BYTES`
- [X] T027 [US3] 实现乐观用户消息与 queue/steer 状态：`renderer/sessions/composer-state.ts`（pending 消息、队列列表、失败回显、发送后快照合并）；测试 `renderer/sessions/__tests__/composer-state.test.ts`；引用 `data-model.md §MessageView.pending`
- [X] T028 [US3] US3 测试与 E2E：`apps/desktop/e2e/us3-composer.spec.ts`（键盘/附件/超限拦截/queue/steer）；验证：`npm run test:e2e -w @riccon/desktop -- us3`

**Checkpoint**: Composer 完整可用。

---

## Phase 6: User Story 4 - 权限审批（Priority: P1）

**Goal**: 审批卡片、once/always/reject、已保存规则查看/撤销、跨会话/跨空间角标。

**Independent Test**: 触发 shell 工具 → 三种决策 → 撤销 always 后重新询问。

- [X] T029 [US4] 实现权限命令与作用域：`main/chat/permissions.ts` + `main/ipc/chat.ts`（request.list/reply/saved.list/remove、projectID 解析）；测试 `main/chat/__tests__/permissions.test.ts`；引用 `data-model.md §PermissionRequestView.action`、`§PermissionRequestView.resources`、`§SavedPermissionView.id`、`§SavedPermissionView.projectID`、`§SavedPermissionView.action`、`§SavedPermissionView.resource`
- [X] T030 [US4] 实现权限 UI：`renderer/permissions/PermissionCard.tsx`（操作/资源/说明/三决策）、`PermissionBadge.tsx`、`SavedPermissionsPanel.tsx`；测试 `renderer/permissions/__tests__/*.test.tsx`；引用 `data-model.md §PermissionRequestView.id`、`§PermissionRequestView.sessionID`、`§PermissionRequestView.message`、`§PermissionRequestView.source`、`§PermissionRequestView.createdAt`、`§SavedPermissionView.createdAt`、`§SavedPermissionView.updatedAt`
- [X] T031 [US4] 实现跨工作空间角标与设置页签：`renderer/sessions/WorkspaceSwitcher.tsx` + `renderer/settings/SettingsDrawer.tsx`（权限规则页签）；测试 `renderer/permissions/__tests__/badges.test.tsx`；引用 `data-model.md §ChatEvent`（permission.directory）
- [X] T032 [US4] US4 测试与 E2E：`apps/desktop/e2e/us4-permissions.spec.ts`（卡片 ≤1s/三种决策/其他会话不串台/跨空间角标/撤销重问）；验证：`npm run test:e2e -w @riccon/desktop -- us4`

**Checkpoint**: 权限闭环可用。

---

## Phase 7: User Story 5 - 连接韧性与恢复（Priority: P1）

**Goal**: 连接状态、自动重连、快照刷新、引擎不可用可操作错误。

**Independent Test**: 杀引擎/断流 → 状态提示 → 恢复后消息/列表/权限/状态补齐。

- [X] T033 [US5] 完成连接状态机与重连：`main/chat/event-bridge.ts` + `main/chat/connection.ts`（SSE 断线仅重建流、引擎 restart/failed 停订阅、reconnected 标记）；测试 `main/chat/__tests__/reconnect.test.ts`；引用 `data-model.md §ChatConnectionState.status`、`§ChatConnectionState.error`
- [X] T034 [US5] 实现连接 UI 与快照刷新：`renderer/sessions/ConnectionBanner.tsx` + `renderer/events/store.ts`（`chat:refresh`：列表+当前消息+待处理权限+运行状态；**disconnected→connected 迁移与 reconnected=true 双路径均触发刷新；activeSession 非首屏时按 id 回退**）；测试 `renderer/events/__tests__/refresh.test.ts`；引用 `data-model.md §ChatConnectionState.reconnected`、`§ChatEvent`
- [X] T035 [US5] US5 测试与 E2E：`apps/desktop/e2e/us5-connection.spec.ts`（杀本测试引擎→状态≤1s→重启→10s 补齐→无重复）；验证：`npm run test:e2e -w @riccon/desktop -- us5`

**Checkpoint**: 韧性闭环可用。

---

## Phase 8: User Story 6 - Qoder 式工作台视觉与交互（Priority: P1）

**Goal**: 暖纸浅色 tokens、三栏布局、侧栏/消息/Composer/右栏组件规范、响应式与可访问性。

**Independent Test**: 1280/1024/960 截图 + 键盘主流程 + UX checklist 0C/0H。

- [X] T036 [US6] 完成主题 tokens 与 AntD 映射：`renderer/theme/tokens.css`、`theme.ts`、`renderer/styles.css`（颜色/字体/间距/圆角/阴影/动效；替换默认蓝）；测试 `renderer/theme/__tests__/tokens.test.ts`；引用 `.sdd/architecture.md §UI/UX 设计基线`
- [X] T037 [US6] 视觉细化侧栏/对话头部/消息/Composer：`renderer/sessions/WorkspaceSwitcher.tsx`、`ChatHeader.tsx`、`MessageItem.tsx`、`Composer.tsx`、`styles.css`（选中 pill/分区标题/运行计时/深色圆形发送/工具活动行）；测试 `renderer/sessions/__tests__/visual.test.tsx`
- [X] T038 [US6] 实现右侧上下文面板：`renderer/context-panel/ContextPanel.tsx`（会话概览/待处理权限/工具活动/附件/来源；分区标题+紧凑行；折叠）；测试 `renderer/context-panel/__tests__/context-panel.test.tsx`；引用 `data-model.md §PermissionRequestView.id`、`§PermissionRequestView.action`、`§AttachmentRef.name`、`§AttachmentRef.size`
- [X] T039 [US6] 实现响应式与可访问性：`renderer/app-shell/AppShell.tsx`、`styles.css`（1024–1279 右栏折叠、<1024 侧栏收起、焦点环、Tab 顺序、Esc、reduced-motion、对比度）；测试 `renderer/app-shell/__tests__/responsive.test.tsx`；引用 `spec §FR-035`
- [X] T040 [US6] 设置与状态页换肤：`renderer/settings/SettingsDrawer.tsx`、`renderer/sessions/EmptyState.tsx`、`renderer/sessions/ConnectionBanner.tsx`（同一 tokens；loading/empty/error/disabled）；测试 `renderer/settings/__tests__/settings-visual.test.tsx`
- [X] T041 [US6] US6 视觉与键盘验收：`apps/desktop/e2e/us7-ui-ux.spec.ts`（1280/1024/960 截图、关键状态、焦点/键盘、对比度检查）；验证：`npm run test:e2e -w @riccon/desktop -- us7`；引用 `spec §SC-017/§SC-018`

**Checkpoint**: 视觉基线与核心闭环同批可用。

---

## Phase 9: Polish & Cross-Cutting

**Purpose**: E2E 基座、长会话、全量回归与文档

- [X] T042 扩展 mock provider 场景脚本：`e2e/fixtures/mock-model-server.ts`（失败/中断/工具错误/长文本流）与 `e2e/fixtures/workspace.ts`（预热硬化/多场景 workspace）；验证：US2/US4/US5 E2E 复用同一基座（research R6）
- [X] T043 实现 1000 条消息种子与长会话 E2E：`e2e/fixtures/seed-session.ts`（优先 `experimental.session.import`，回退 synthetic 批量）+ `e2e/us6-long-session.spec.ts`（打开 ≤2s、滚动、输入不阻塞）；验证：`npm run test:e2e -w @riccon/desktop -- us6`；引用 `data-model.md §SessionMessagesWindow`
- [X] T044 E2E 全套整合与清理：`e2e/fixtures/app.ts`（附件路径注入/临时目录/进程清理）、全部 chat E2E 串行；验证：无残留引擎进程、用户既有进程基线不变
- [X] T045 Polish 全量收口：`apps/desktop` 全量 typecheck/lint/unit/integration + build + 启动探针；删除未被引用的 `renderer/app-shell/App.tsx`（001 空态壳）；**修复 E2E status locator strict-mode（us1–us4 的 `getByRole('status')` 与 ConnectionBanner `role=status` 冲突 → 收窄为 `.ric-status`）并复跑全部 002 E2E 两轮**；更新 batch 报告；验证：命令与数字入报告（L3/L5 由 auditor 终局执行）
- [X] T046 文档与契约同步：`specs/002-workspace-chat-core/quickstart.md`、`contracts/ipc-contract.md`、`.sdd/testing-standards.md` 如有漂移；验证：derived 文档与 .sdd 一致
- [X] T047 quickstart 场景实跑与证据准备：按 `quickstart.md` 跑 US1–US6 手工场景；记录截图/命令输出到 `.sdd/features/002-workspace-chat-core/acceptance/` 预备目录（最终由 auditor 复核）
- [X] T048 [US6] B9 截图审阅 UX 修复：① 上下文面板折叠态保留可见展开入口（右侧窄轨/浮动按钮或 ChatHeader 面板切换），1024/960 可手动展开并验证 aria-expanded；② 引擎注入的长 system/synthetic 文本（工具目录变更等）默认折叠为一行摘要、可展开，不铺满消息区；③ ConnectionBanner 与引擎状态一致（engine ready + connection disconnected → “正在连接引擎…”；仅 engine 非 ready 才显示“引擎未连接”）；④ 滚动条细化（accent 细条，不抢视觉）。文件：`renderer/app-shell/AppShell.tsx`、`renderer/sessions/{ChatHeader,MessageItem,ConnectionBanner}.tsx`、`renderer/App.tsx`、`renderer/styles.css`；测试 `visual/context-panel/responsive/refresh` + `e2e/us7-ui-ux.spec.ts`（更新三档截图）；引用 spec §FR-034/035、SC-017（不改事实源）
- [X] T049 001 E2E 壳兼容修复（跨特性）：更新 `apps/desktop/e2e/us1-shell-engine.spec.ts` 选择器以适配 002 新三栏壳（`.app-shell__header`→`.ric-topbar`、`.app-shell__home`→`.ric-empty-state`）；`.app-shell__footer` 重启计数断言改为「引擎就绪 + 引擎 PID 变化」并声明非削弱；场景4 header 同步；跑 001 全套 E2E（us1-shell-engine/us2-update-external/us3-update-privacy），记录测试修改声明与结果（001 覆盖不得删除）

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup（Phase 1）**：无依赖，立即开始。
- **Foundational（Phase 2）**：依赖 Setup；完成前阻塞所有用户故事。
- **US1/US2/US4/US5（P1）**：依赖 Foundational，可并行；建议顺序 US1 → US2 → US4 → US5。
- **US3（P2）**：依赖 US2（Composer 接流式状态）。
- **US6（P1 视觉）**：T036 可在 T013 后开始；T037–T041 依赖 US1–US5 组件就绪。
- **Polish**：依赖全部用户故事。

### User Story Dependencies

- US1：无跨故事依赖。
- US2：依赖 US1 的会话选择/列表。
- US3：依赖 US2 的生成状态与消息发送。
- US4：依赖事件 store/消息流（US2）。
- US5：依赖事件 store 与 IPC（Foundational）。
- US6：依赖 US1–US5 组件；视觉验收最后收口。

### Within Each User Story

- 契约/服务实现 → 组件 → 交互 → 测试/E2E；测试先行的条目按任务说明执行。
- 每个批次收尾：L0 + L1 全量 + L2 闭包选择集（命中 L4 追加）。

---

## Batch Plan（单批 ≤5 任务，子代理降级路径）

| 批次 | 任务 | 主题 |
|---|---|---|
| B1 | T001–T005 | Setup：依赖（含 L4 构建探针）/共享契约/事件映射/E2E 基座 |
| B2 | T006–T010 | Foundational：引擎端点/连接/gateway/workspace/attachments |
| B3 | T011–T015 | Foundational：事件桥/IPC/主题/store/三栏骨架 |
| B4 | T016–T019 | US1 工作空间与会话 |
| B5 | T020–T024 | US2 对话与流式 |
| B6 | T025–T028 | US3 Composer |
| B7 | T029–T032 | US4 权限 |
| B8 | T033–T036 | US5 连接 + US6 主题 tokens |
| B9 | T037–T041 | US6 视觉/右栏/响应式/设置/UX 验收 |
| B10 | T042–T044 + T048 | Polish：mock provider/1000 条/E2E 整合 + B9 截图审阅 UX 修复 |
| B11 | T045–T047 | 全量收口（含 T048 后）/文档/quickstart 实跑 |
| B12 | T049 | 001 E2E 壳兼容修复（跨特性回归） |

---

## Parallel Examples

- B1：T002（E2E 骨架）与 T003（shared 类型）可并行；T004 依赖 T003。
- B2：T006/T009/T010 可并行；T007 依赖 T006；T008 依赖 T006。
- B3：T013/T014/T015 可在 T012 后并行；T011 依赖 T005/T007。
- US1：T017/T018 可并行（不同文件）；T016 先行。
- US2：T021/T022 可并行；T023 依赖 T014/T021。
- US4：T030/T031 可并行；T029 先行。
- US6：T036 先行；T037/T038/T039/T040 可并行。

---

## Data Model Field Coverage（G3 必查）

| 约束字段 | 引用任务 |
|---|---|
| WorkspaceRef.path/name/lastOpenedAt | T009、T016、T018 |
| UIState.activeWorkspacePath/activeSessionByWorkspace | T009、T016、T018 |
| SessionView.id/projectID/directory/title/archived/createdAt/updatedAt/status/retry | T007、T016、T017、T018 |
| MessageView.id/role/createdAt/parts/outcome/pending | T007、T020、T021、T022、T027 |
| SessionMessagesWindow.items/oldestCursor/hasMore/lastStreamOrdinal | T014、T020、T021、T023、T043 |
| PermissionRequestView.id/sessionID/action/resources/message/source/createdAt | T007、T029、T030、T031、T038 |
| SavedPermissionView.id/projectID/action/resource/createdAt/updatedAt | T007、T029、T030 |
| AttachmentRef.path/name/size | T010、T026、T038 |
| ChatConnectionState.status/attempt/reconnected/error | T008、T011、T033、T034 |
| ChatEvent（全部变体） | T005、T011、T014、T023、T031、T034 |
| 常量 MAX_WORKSPACES/MAX_ATTACHMENTS/MAX_ATTACHMENT_BYTES/SESSION_PAGE_SIZE/MESSAGE_PAGE_SIZE/EVENT_BATCH_* | T003、T009、T010、T011、T020、T026 |

---

## Implementation Strategy

### MVP First

1. Phase 1 Setup → Phase 2 Foundational（阻塞）。
2. US1 → 独立验证（工作空间/会话生命周期）。
3. US2 → 主对话闭环（流式/工具/中断/长会话）。
4. US4 → 权限闭环；US5 → 韧性；US3 → Composer 增强。
5. US6 → Qoder 参照视觉基线收口（三档截图/UX checklist）。
6. Polish → E2E 基座/1000 条/全量回归/文档。

### Incremental Delivery

- B1–B3 后建立首条可运行骨架（主题+三栏+IPC+空态）。
- B4–B5 后 US1+US2 可演示。
- B6–B8 后 Composer/权限/韧性可用。
- B9 后视觉验收；B10–B11 后交付准备。

### Notes

- 批次报告落 `.sdd/state/batches/002-workspace-chat-core/`；每个任务/批次提交后勾选 tasks.md。
- 任一任务若需修改 `.sdd` 事实源或规格，停止并上报 spec-lead（constitution II）。
- 真实引擎 E2E 使用隔离 XDG/端口/临时工作空间；禁止误杀用户既有 opencode 进程。
- 视觉验收证据（1280/1024/960 + 关键状态）入 `.sdd/features/002-workspace-chat-core/acceptance/`，禁止 gitignore。

---

## Phase 10: Convergence

> R1（2026-12-02，审计 HEAD `dda2cb1`）：行为复核发现 3 项差距，按 append-only 追加。

- [ ] T050 [US2] 消息历史显示角色与时间：`renderer/sessions/MessageItem.tsx` + `styles.css` 为 user/assistant/system 消息呈现角色标识与本地时间（system 折叠与展开态均标注「系统」；时间以低调 meta/可访问文本呈现，不破坏 Qoder 参照视觉与虚拟滚动行高测量），补充组件测试断言（`renderer/sessions/__tests__/visual.test.tsx`）；验证：定向 vitest + us2 截图复核；引用 spec §FR-008（显示角色与时间）、.sdd FR-008（时间戳与角色标识） per FR-008 (partial)
- [ ] T051 [US2] 落地 FR-009「step 状态可见」：为 step 事件（started/streamed/ended/failed）定义并实现用户可见呈现（如消息内处理阶段/步骤指示或运行态细分），在 `renderer/events/apply.ts`（当前显式忽略 step）与 `MessageItem.tsx` 消费并渲染；补充 `renderer/events/__tests__/streaming.test.ts` 断言；验证：定向 vitest + us2 截图复核；引用 spec §FR-009 per FR-009 (partial)
- [ ] T052 [US1] 删除引擎端已不存在会话时刷新列表并提示：`renderer/App.tsx` `handleDelete` 对 `CHAT_SESSION_NOT_FOUND` 追加列表重载（`reloadSessions`/`loadWorkspaceSelection`）并保持选中回退；补充测试覆盖（`session-actions`/组件或集成用例）；验证：定向 vitest；引用 spec §Edge Cases「删除他人正在使用的会话（引擎端不存在）→ 刷新列表并提示已不存在」、checklists/chat-core CHK031 per FR-007 edge (partial)
