# Tasks: 中性极简 UI 重构（方案 A）

**Input**: Design documents from `/specs/005-neutral-minimal-ui/`

**Prerequisites**: plan.md、spec.md、research.md、data-model.md、contracts/ipc-contract.md、contracts/ui-contract.md、quickstart.md

**Tests**: 项目宪法要求分层测试；每个实现任务包含对应单测/集成测试。E2E 仅跑本特性 `neutral-ui.spec.ts` 与受影响旧特性定向用例；**全套 E2E 仅 converge 终局执行一次，不写入任何任务**。

**Organization**: 按用户故事分组，支持独立实现与验证；批次见文末 Batch Plan（每批 ≤5）。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行（不同文件、无未完成依赖）
- **[Story]**: 所属用户故事（US1–US5）
- 每个任务含明确文件路径与验证方式

## Path Conventions

沿用 monorepo：`apps/desktop/src/{main,preload,renderer}`＋`packages/shared/src`＋`apps/desktop/e2e`。

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: 共享类型/契约、主题 tokens、布局纯函数、文案与建议卡配置

- [X] T001 [P] 新增 scratch 共享类型与常量：`packages/shared/src/chat.ts`（`MAX_SCRATCH_WORKSPACES=20`、`ScratchWorkspaceRef`、`CreateScratchWorkspaceResult`、`WorkspaceStateView.scratchWorkspaces`），单测 `packages/shared/src/__tests__/chat-types.test.ts`；字段以 `data-model.md` §1/§2.1/§2.3/§3.1 为准（`ScratchWorkspaceRef.path`/`.scratchId`/`.createdAt`/`.lastOpenedAt`、`WorkspaceStateView.scratchWorkspaces`、`CreateScratchWorkspaceResult.state`/`.workspace`）
- [X] T002 [P] 扩展 IPC 契约：`packages/shared/src/ipc-contract.ts` 新增 `workspaces:createScratch`（request/response）与白名单，更新 `packages/shared/src/__tests__/ipc-contract.test.ts`；响应见 `contracts/ipc-contract.md` §2
- [X] T003 [P] 方案 A 主题双源：`apps/desktop/src/renderer/theme/tokens.css`（保留旧变量名改值 + 新布局/色板变量）与 `apps/desktop/src/renderer/theme/theme.ts`（`RICCON_TOKENS`/AntD token），更新 `apps/desktop/src/renderer/theme/__tests__/theme.test.ts`（含「仅浅色、深色 tokens 预留不实现」断言）；值以 `data-model.md` §1 与 architecture §UI/UX tokens 为准
- [X] T004 [P] 布局纯函数：`apps/desktop/src/renderer/app-shell/layout.ts`（`computeWorkbenchLayout`、`WORKBENCH` 常量、`describeLayout`）＋单测 `apps/desktop/src/renderer/app-shell/__tests__/layout.test.ts` 覆盖 1784/1560/1464/1248/1000/1024 边界与主页/预览/手动覆盖；字段见 `data-model.md` §4.1
- [X] T005 [P] 文案与建议卡：`apps/desktop/src/renderer/i18n/zh-CN.ts` 新增主页/设置/scratch/四栏/预览状态栏文案；`apps/desktop/src/renderer/home/suggestions.ts` 四卡（id/title/description/icon），字段见 `data-model.md` §4.2；单测 `apps/desktop/src/renderer/home/__tests__/suggestions.test.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: scratch 服务/IPC、启动回主页、scratch 聚合、AppShell 顶栏骨架；完成前不得开始用户故事

**⚠️ CRITICAL**: 用户故事开始前必须完成本阶段

- [X] T006 实现 workspace scratch 服务：`apps/desktop/src/main/workspace/service.ts`（`scratch-workspaces.json` 读写/normalize/路径越界丢弃/≤20 淘汰；`createScratchWorkspace` mkdir+激活；`remove/setActive/setActiveSession` 支持 real/scratch，remove 不删目录）；单测 `apps/desktop/src/main/workspace/__tests__/scratch.test.ts` 与既有 service 测试更新；字段 `ScratchWorkspaceRef.path`/`.scratchId`/`.createdAt`/`.lastOpenedAt`（`data-model.md` §2.1）
- [X] T007 注册 scratch IPC 与 preload：`apps/desktop/src/main/ipc/workspace.ts`（`workspaces:createScratch`、getState 含 scratch、错误 `WORKSPACE_SCRATCH_FAILED`）、`apps/desktop/src/preload/bridge.ts`（`workspaces.createScratch()`）与既有契约测试更新；见 `contracts/ipc-contract.md` §2
- [X] T008 AppShell 顶栏与侧栏骨架：`apps/desktop/src/renderer/app-shell/AppShell.tsx` + `WorkbenchTopbar.tsx`（52px 顶栏：面包屑/状态胶囊/面板开关；品牌入侧栏头部；引擎/设置/工作空间入侧栏底部；`sessions/ChatPane.tsx` 移除 ChatHeader、模型/Agent 徽标不在顶栏；data-* 按 `contracts/ui-contract.md` §3），更新 `apps/desktop/src/renderer/app-shell/__tests__/app-shell.test.ts`；同步更新 `apps/desktop/e2e/us7-ui-ux.spec.ts` 的顶栏/Tab 顺序/焦点断言并定向运行（非削弱声明）
- [X] T009 启动回主页：`apps/desktop/src/renderer/sessions/session-actions.ts`（`restoreWorkspace` 不返回选中会话）与 `apps/desktop/src/renderer/App.tsx`（引擎 ready 后不自动选会话；恢复活动空间/列表）；单测 `apps/desktop/src/renderer/sessions/__tests__/session-actions.test.tsx` 更新；同步更新 `apps/desktop/e2e/us1-workspace-sessions.spec.ts` 重启断言为「回主页 + 列表仍在 + 可手动打开」并定向运行（非削弱声明）
- [X] T010 scratch 会话聚合：`apps/desktop/src/renderer/sessions/useScratchSessions.ts`（≤20 并行 `chat.listSessions`、updatedAt desc、同值路径排序、单目录取最新、加载/错误态）＋单测 `apps/desktop/src/renderer/sessions/__tests__/use-scratch-sessions.test.tsx`；字段 `ScratchWorkspaceRef.path`（`data-model.md` §2.1）

**Checkpoint**: scratch 数据/契约/启动语义/聚合就绪，可开始 US1–US5

---

## Phase 3: User Story 1 - 启动即主页与一步开始 (Priority: P1) 🎯 MVP

**Goal**: 启动回主页；建议卡填标题；无会话发送自动建会话；无模型/引擎未就绪有引导

**Independent Test**: 清空用户数据启动 → 主页/建议卡/发送 → 会话出现在侧栏 → 重启仍主页

- [X] T011 [US1] 实现主页视图：`apps/desktop/src/renderer/home/HomeView.tsx`（问候/副标题/四卡/居中 Composer；点击填标题并 focus，不发送）＋单测 `apps/desktop/src/renderer/home/__tests__/home-view.test.tsx`
- [X] T012 [US1] 主页发送编排：`apps/desktop/src/renderer/App.tsx`（有真实目录 → `createSession` → `sendPrompt`；否则 `workspaces.createScratch()` → `createSession` → `sendPrompt`；失败保留草稿；会话出现在侧栏）；单测 `apps/desktop/src/renderer/home/__tests__/home-send.test.tsx`
- [X] T013 [US1] 主页 Composer 状态：`apps/desktop/src/renderer/home/HomeView.tsx` + `sessions/Composer.tsx`（引擎未就绪禁用；无启用模型禁用发送 + 「设置 → 模型」引导；无工作空间附件禁用，有真实目录可用；模型 chip 只读）＋测试
- [X] T014 [US1] 主页/scratch E2E：`apps/desktop/e2e/neutral-ui.spec.ts` US1 段（启动主页/建议卡/发送建会话/重启仍主页）＋截图 `.sdd/features/005-neutral-minimal-ui/acceptance/screenshots/home-1280.png`；仅跑 `--grep "US1"`

**Checkpoint**: US1 可独立演示（主页与一步开始）

---

## Phase 4: User Story 2 - 中性极简工作台与组件一致性 (Priority: P1)

**Goal**: 壳/侧栏/会话/消息/权限/工具/Composer/上下文统一方案 A 视觉与状态

**Independent Test**: 1280×800 逐组件对照 A 截图；状态胶囊/权限卡/工具卡/Composer 一致；对比度 AA

- [X] T015 [US2] AppShell 壳层样式：`apps/desktop/src/renderer/styles.css`（顶栏/侧栏/品牌/底部引擎与设置/工作空间卡；顶部移除品牌/设置）＋更新 `app-shell/__tests__/app-shell.test.ts`
- [X] T016 [US2] 会话侧栏样式：`apps/desktop/src/renderer/sessions/SessionSidebar.tsx`/`SessionItem.tsx`（分组/选中 pill/运行脉冲/待审批角标/行高 33）＋更新 `sessions/__tests__/visual.test.tsx` 与组件测试
- [X] T017 [US2] 消息/权限/工具/空态样式：`sessions/MessageItem.tsx`、`permissions/PermissionCard.tsx`、`sessions/parts/*`、`sessions/EmptyState.tsx`（扁平 assistant/用户气泡/14 圆角卡/状态 chip）＋测试更新
- [X] T018 [US2] Composer 单停止与工具排：`apps/desktop/src/renderer/sessions/Composer.tsx`（busy 仅 stop、排队/插话保留、Enter 逻辑不变、单行工具排、圆角 24）＋测试 `sessions/__tests__/composer.test.tsx` 与 visual 更新
- [X] T019 [US2] 上下文面板样式：`apps/desktop/src/renderer/context-panel/ContextPanel.tsx`/`UsageCard.tsx`（分区/紧凑行/状态 chip；scratch 来源显示「临时工作空间」）＋测试
- [X] T020 [US2] 视觉回归更新：`apps/desktop/src/renderer/sessions/__tests__/visual.test.tsx` 选择器/断言更新；新增/更新 `neutral-ui.spec.ts` US2 会话截图 `chat-1280.png`（含权限卡/工具卡/Composer 状态）；仅跑受影响单测与定向 E2E
- [X] T041 [US2] 修正 B3 视觉偏差：`AppShell.tsx` 外层改为「侧栏全高 + 主区列（52px 顶栏 + workarea）」，顶栏不横跨侧栏；侧栏头部加品牌 R mark；`home/suggestions.ts` 与 i18n 主页副标题/卡描述对齐 A-home 原型；更新 app-shell/home 测试与 `home-1280.png`（1280×800）
- [X] T042 [US2] 顶栏运行计时与聊天 720 列：`WorkbenchTopbar` busy 计时（`0m00s`，App 传 busy/startedAt 或内部过渡计时）；`.ric-chat` 会话线程/Composer/权限区 max-width 720 居中；更新 app-shell/styles/visual/neutral-ui 断言与 `chat-1280.png`（1280×800，无 PII）

**Checkpoint**: US2 可独立演示（视觉基线一致）

---

## Phase 5: User Story 3 - 四栏文件预览与会话共存 (Priority: P1)

**Goal**: 预览独立中栏；四栏/断点/覆盖树/<1000 守门；会话始终可见 ≥640

**Independent Test**: 1920 四栏、1560/1464/1280/1024 实测；1280 覆盖树；960 拦截；1280 预览降级截图

- [X] T021 [US3] 预览中栏与状态栏：`apps/desktop/src/renderer/files/FilePreview.tsx`（路径/体积/修改时间/刷新/复制绝对路径/外部打开/关闭；代码区；底部语言/编码/换行/只读；图片/二进制显示类型与只读）＋`files/format.ts`（`detectLanguage`/`detectEol`/`previewStatusMeta`，字段见 `data-model.md` §4.4）＋单测 `files/__tests__/preview-status.test.tsx`
- [X] T022 [US3] 四栏布局与覆盖树：`apps/desktop/src/renderer/app-shell/AppShell.tsx`（预览列 560、会话保持挂载、<1784 覆盖树、<1000 守门/缩窗自动关闭、data-*）＋布局测试 `app-shell/__tests__/layout.test.ts` 扩展
- [X] T023 [US3] 文件面板/预览编排：`apps/desktop/src/renderer/files/FilePanel.tsx`（320/行高 29）、`files/useFiles.ts`（openFile 前置 `canPreview`；缩窗关闭协调）＋测试 `files/__tests__/file-panel.test.tsx`/`use-files.test.ts`
- [X] T024 [US3] 四栏/断点 E2E：`apps/desktop/e2e/neutral-ui.spec.ts` US3 段（1920 四栏、1560/1464/1280/1024、覆盖树 Esc、<1000 拦截、1280 降级）＋截图 `files-1920.png`/`files-1280.png`/`files-overlay-1280.png`/`preview-blocked-960.png`；仅跑 `--grep "US3"`
- [X] T025 [US3] 既有文件测试更新：`apps/desktop/e2e/file-panel.spec.ts` 与 `us7-ui-ux.spec.ts` 的预览/顶栏断言更新（预览可见、树覆盖、data-*），仅跑受影响 spec；声明非削弱

**Checkpoint**: US3 可独立演示（四栏与降级）

---

## Phase 6: User Story 4 - 默认临时工作空间与最近会话 (Priority: P1)

**Goal**: scratch 会话在侧栏「最近」聚合；切换器显示标题、可移除/重建；真实目录分离

**Independent Test**: 无目录发送 → 最近出现；切换真实目录 → 分离；移除 → 重建；重启仍在

- [X] T026 [US4] 切换器 scratch 分组：`apps/desktop/src/renderer/sessions/WorkspaceSwitcher.tsx`（真实工作空间 + 临时空间分组；scratch 显示会话标题/兜底「临时工作空间 · MM-DD HH:mm」；可移除；不显示路径）＋测试
- [X] T027 [US4] 侧栏 scratch 模式：`apps/desktop/src/renderer/sessions/SessionSidebar.tsx`/`App.tsx`（未选真实目录时聚合 scratch 会话；已选真实目录仅该目录；选中 scratch 会话 setActive+setActiveSession）＋测试
- [X] T028 [US4] scratch 生命周期 UI：`App.tsx`（移除当前 scratch → 主页；下次发送重建；目录缺失/引擎不可用跳过并提示；PII 标题/路径规则）＋测试 `sessions/__tests__/scratch-lifecycle.test.tsx`
- [X] T029 [US4] scratch E2E：`apps/desktop/e2e/neutral-ui.spec.ts` US4 段（聚合/切换器标题/移除重建/重启/真实目录分离）＋截图；仅跑 `--grep "US4"`
- [X] T030 [US4] scratch IPC/兼容边界测试：`apps/desktop/src/main/ipc/__tests__/workspace.test.ts`（`workspaces:createScratch` 错误映射；旧 `ui-state.json`/缺失 `scratch-workspaces.json` 回退；remove scratch 不删除目录；getState 丢弃越界条目）＋preload 桥契约补充

**Checkpoint**: US4 可独立演示（默认空间与最近会话）

---

## Phase 7: User Story 5 - 统一设置模态 (Priority: P1)

**Goal**: 居中模态 + 左导航六项 + 单列内容 + Provider 行式；入口侧栏齿轮/菜单；IPC 不变

**Independent Test**: 1280/1024×768/960×640 打开；六项切换；Provider 认证方式一次；两入口打开同一模态

- [X] T031 [US5] 设置模态壳：`apps/desktop/src/renderer/settings/SettingsModal.tsx`（Modal 1024×640、max-width/max-height、左 nav 六项、内容滚动、Esc/焦点；`SettingsModalState.open`/`.activeTab` 字段见 `data-model.md` §4.3），替换 `SettingsDrawer.tsx` 并更新 `App.tsx`；测试 `settings/__tests__/settings-modal.test.tsx`
- [X] T032 [US5] Provider 行式布局：`apps/desktop/src/renderer/models/ProviderRow.tsx`（连接方式一行/凭证一行/头部操作；认证方式仅一次；移除分散按钮区）＋测试 `models/__tests__/provider-row.test.tsx` 更新
- [X] T033 [US5] 设置入口迁移：`apps/desktop/src/renderer/app-shell/AppShell.tsx`（侧栏底部齿轮）+ `App.tsx`（菜单 `app:navigateSettings` 同一模态）；移除顶栏设置；更新 `app-shell`/菜单测试
- [X] T034 [US5] 设置 E2E：`apps/desktop/e2e/neutral-ui.spec.ts` US5 段（两入口/六项/Provider 认证一次/小窗滚动）＋截图 `settings-1280.png`；仅跑 `--grep "US5"`
- [X] T035 [US5] 设置视觉测试更新：`settings/__tests__/settings-visual.test.tsx`（Modal 替代 Drawer/Tabs；tokens 断言）＋`us8-models-usage.spec.ts` 设置选择器定向更新

**Checkpoint**: US5 可独立演示（设置模态）

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: 可访问性/响应式/性能/PII/构建探针/文档同步

- [X] T036 可访问性与视觉合规：扩展 `apps/desktop/e2e/us7-ui-ux.spec.ts`/`neutral-ui.spec.ts` 对比度探针（中性正文/次要/占位）、reduced-motion、焦点环、Esc/aria；断言无 Qoder 素材/外部字体；补充组件测试
- [X] T037 响应式收尾：`apps/desktop/e2e/neutral-ui.spec.ts` 1024/960 三栏与折叠态、1280 预览态侧栏 rail 图标/展开入口、覆盖树焦点返回、预览拦截、长标题/路径/MIME 省略；截图 1024/960；无横向溢出断言
- [X] T038 性能证据：布局重算/scratch 聚合测量，输出 `.sdd/features/005-neutral-minimal-ui/acceptance/performance.json`（≤16ms/≤2s 目标；本地引擎基线）
- [X] T039 验收证据治理：最终截图集（home/chat/settings 1280、chat 上下文展开版（非用户目录）、files 1920、files 1280 降级、overlay/blocked）尺寸/PII 校验；`.sdd/features/005-neutral-minimal-ui/acceptance/screenshots/` 入库与清单 manifest（acceptance-matrix 由 auditor 终审生成）
- [X] T040 L4 与文档：`npm run build -w @riccon/desktop` + Electron 启动探针（隔离 XDG）+ `typecheck`/`lint`；README 特性范围/旅程数同步（如适用）
- [X] T043 [US5] 应用菜单独立「设置」入口：`apps/desktop/src/main/menu/app-menu.ts` 新增顶层「设置」菜单项（无快捷键，点击 `onSettings` → `app:navigateSettings`），保留「关于」；更新菜单单测与 `neutral-ui.spec.ts` US5 菜单入口（由「关于」改为「设置」）；重跑 US5 定向

---

## Data Model Field Coverage

| data-model 字段 | 实现任务 | 测试任务 |
|---|---|---|
| `ScratchWorkspaceRef.path` | T006 | T030 |
| `ScratchWorkspaceRef.scratchId` | T006 | T030 |
| `ScratchWorkspaceRef.createdAt` | T006 | T030 |
| `ScratchWorkspaceRef.lastOpenedAt` | T006 | T030 |
| `WorkspaceStateView.scratchWorkspaces` | T001/T007 | T002/T007 |
| `CreateScratchWorkspaceResult.state/.workspace` | T001/T007 | T002/T007 |
| `WorkbenchLayout.sidebarMode/contextOpen/previewWidth/fileTreeMode/canPreview` | T004/T008/T022 | T004/T022 |
| `HomeSuggestion.id/title/description/icon` | T005/T011 | T005/T011 |
| `SettingsModalState.open/activeTab` | T031 | T031 |
| `PreviewStatusMeta.language/encoding/eol/readOnly` | T021 | T021 |

> 迭代（T056–T064）不新增/修改 data-model 字段；`HomeSuggestion`/`SettingsModalState`/`WorkbenchLayout` 结构不变（data-model §7）。

## Requirement Traceability

| Requirement | Tasks |
|---|---|
| FR-036 | T003/T008/T015/T016/T017/T018/T019/T020/T036/T041/T042 |
| FR-037 | T004/T021/T022/T023/T024/T025/T037 |
| FR-038 | T031/T032/T033/T034/T035/T043 |
| FR-039 | T009/T011/T012/T013/T014/T018/T041/T042 |
| FR-040 | T006/T007/T010/T026/T027/T028/T029/T030 |
| FR-041 | T015/T016/T017/T018/T019/T020/T021/T023/T031/T032/T036/T041 |
| SC-019 | T020/T024/T036/T039 |
| SC-020 | T022/T024/T037 |
| SC-021 | T031/T032/T033/T034/T035/T043 |
| SC-022 | T011/T012/T013/T014/T026/T027/T028/T029/T038 |
| NFR-013 | T003/T036 |
| NFR-014 | T004/T022/T024/T037 |
| FR-036(c)（迭代） | T057/T062 |
| FR-037(h)（迭代） | T061/T062 |
| FR-038(b)（迭代） | T059/T060/T062 |
| FR-039(a)(e)(f)（迭代） | T056/T058/T062 |
| LOCAL-UI-001 | T056/T062/T064 |
| LOCAL-UI-002 | T057/T062 |
| LOCAL-UI-003 | T058/T062 |
| LOCAL-UI-004 | T059/T060/T062 |
| LOCAL-UI-005 | T061/T062 |
| LOCAL-UI-006 | T063 |

## Batch Plan（每批 ≤5，MCP/子代理均适用）

| 批次 | 任务 | 主题 |
|---|---|---|
| B1 | T001–T005 | Setup：类型/契约/主题/布局/文案 |
| B2 | T006–T010 | Foundational：scratch 服务/IPC/顶栏骨架/启动回主页/聚合 |
| B3 | T011–T015 | US1 主页 + US2 壳层样式起步 |
| B4 | T016–T020 + T041 | US2 组件视觉与回归 + B3 壳层/文案修正 |
| B5 | T021–T025 + T042 | US3 四栏/预览/断点/E2E + 顶栏计时/720 列 |
| B6 | T026–T030 | US4 scratch UI/边界 + US5 起步 |
| B7 | T031–T035 | US5 设置模态/Provider/入口/E2E |
| B8 | T036–T040 + T043 | Polish：a11y/响应式/性能/PII/L4 + 菜单设置项 |
| B13 | T056–T060 | US6 视觉/文案实现（M1/L1/L2/L3） |
| B14 | T061–T064 | US6 L5 标题 + E2E/防回归/迭代截图 |

## Dependencies & Execution Order

- Setup（T001–T005）→ Foundational（T006–T010）：类型/契约先于服务；主题/布局先于壳层。
- US1（T011–T014）依赖 T008–T010；US2（T015–T020）依赖 T008/T003；US3（T021–T025）依赖 T004/T008/T021；US4（T026–T030）依赖 T006/T009/T015/T016；US5（T031–T035）依赖 T008/T009。
- Polish（T036–T040 + T043）依赖全部用户故事。
- US6（T056–T064）依赖既有全部任务（交付后迭代）；T056–T061 可并行（不同文件），T062 依赖 T056–T061，T063 依赖 T056–T061，T064 依赖 T062。
- 每批结束 L1 全量 + L2 闭包；E2E 仅受影响 spec；**全套 E2E 仅 converge 终局一次**。

## Notes

- 修改既有测试（us1 重启、us7 顶栏/布局、settings-visual、visual）必须在批次报告声明「非削弱」与理由。
- 禁止在任务中预置“全量 E2E/两轮”；flake 复跑按 testing-standards §5。
- 截图使用非用户目录工作空间与 `scale:'css'`；PII 校验内置。

---

## Phase 9: Convergence

> 来源：converge R1（审计 HEAD `dbd51c8`，2026-12-03）。证据：`.sdd/features/005-neutral-minimal-ui/converge-report.md` R1、`.sdd/features/005-neutral-minimal-ui/acceptance/audit/converge-probes/`（真实 Electron + 真实引擎探针）。

- [X] T044 修复设置模态打开后的 Esc 与焦点：任一入口（侧栏齿轮/应用菜单「设置」）打开后焦点必须进入对话框，直接按 Esc 即关闭并释放焦点；当前焦点停留触发按钮（`document.activeElement`=齿轮/设置菜单按钮），rc-dialog 收不到 Esc（实测 1280/960 均不关闭，需先点击模态内部）per FR-038(a)/US5-AC5 (contradicts)。文件：`apps/desktop/src/renderer/settings/SettingsModal.tsx`（打开后聚焦导航首项或对话框容器，关闭后焦点回触发按钮）、必要时 `styles.css`；测试：`settings/__tests__/settings-modal.test.tsx` 焦点断言、`apps/desktop/e2e/neutral-ui.spec.ts` US5 改为两入口打开后直接 Esc 关闭（非削弱，新增真实按键断言）。验证：真实 Electron 1280×800：齿轮/菜单打开 → 立即 Esc → 模态关闭、焦点回到触发按钮；小窗 960 同样成立；L1 全量 + L2（设置无 IPC 变更）
- [X] T045 scratch 模式「新建会话」必须创建独立临时空间（一会话一目录）：当前在活动 scratch 会话中点击「新建会话」复用当前 `<userData>/scratch/<date>/<scratchId>` 目录，实测 1 条 scratch 索引 / 引擎 2 个同目录会话，违反 scratchId↔sessionId 一一映射，且切换真实目录后旧会话在聚合中不可见 per FR-040(a) (contradicts)。文件：`apps/desktop/src/renderer/App.tsx`（新建会话提交路径：未选真实目录 → 先 `workspaces.createScratch()` 再 createSession，并更新 active/列表；不得复用当前 scratch 目录）、`renderer/home/home-send.ts` 语义保持一致；测试：`sessions/__tests__/scratch-lifecycle.test.tsx`/`home/__tests__/home-send.test.tsx` 增用例、`e2e/neutral-ui.spec.ts` US4 增断言。验证：真实 Electron：scratch 会话内新建 → scratch 索引 +1、旧目录仍 1 会话；重启/切换真实目录再回 scratch，两个会话均可在侧栏「最近」看到；L1 全量 + L2（`workspaces:*` 闭包）
- [X] T046 预览态窄窗手动展开侧栏不得横向溢出：实测预览打开时 1280 从 rail 展开 → `document.scrollWidth` 1464、1024 从 hidden 展开 → 1288（均 > 视口），违反断点矩阵（1248–1463 侧栏 48 / 1000–1247 侧栏隐藏）与「无横向溢出或破版」per NFR-014/FR-037(b) (contradicts)。实现选项：预览态视口不足以容纳「264+会话≥640+预览宽」时禁用/隐藏展开入口，或以覆盖层展开侧栏（不挤压会话/预览）；≥1464 预览态维持可展开。文件：`apps/desktop/src/renderer/app-shell/AppShell.tsx`、`app-shell/layout.ts`、`styles.css`；测试：`app-shell/__tests__/layout.test.ts` 断言、`e2e/neutral-ui.spec.ts` US3/T037 增「1280/1024 展开尝试后 `scrollWidth ≤ innerWidth`、会话 ≥640」断言（非削弱）。验证：真实 Electron 1280/1024 预览态尝试展开（或被禁用/覆盖层）→ 无横向溢出；1560/1920 无回归；L1 全量 + E2E 定向 {neutral-ui US3/T037}
- [X] T047 无工作空间时「新建会话」禁用并给出可读状态：首启/无工作空间时按钮当前可点击，确认后模态不关闭且无任何反馈（静默无操作，实测）；`App` 已计算 `disabled`（`workspacePath===null || 引擎未就绪`）但 `SessionSidebar` 未应用到新建按钮 per FR-041(c)/FR-039(f) (partial)。文件：`apps/desktop/src/renderer/sessions/SessionSidebar.tsx`（新建按钮应用 `disabled`/`aria-disabled` 与可读提示；保留有工作空间/scratch 时可用）、必要时 `App.tsx` 传递；测试：`sessions/__tests__/sidebar.test.tsx`/`sidebar-scratch` 增断言、`e2e/neutral-ui.spec.ts` US1 首启断言（按钮禁用或点击给出可操作提示，无静默失败）。验证：真实 Electron 清空 userData 首启：按钮不可触发且原因可读；打开工作空间后恢复；L1 全量

---

## Phase 10: Convergence（R2）

> 来源：converge R2（审计 HEAD `00ef5fe`，2026-12-03）。证据：`.sdd/features/005-neutral-minimal-ui/converge-report.md` R2、`acceptance/audit/converge-probes/`（probe4/probe5、r2-fix-A/B）与 `acceptance/audit/`（修复前验收截图/run.json）。T044–T047 复核通过，以下为 R2 新发现。

- [X] T048 修复 SC-019/NFR-013 全量文本 AA 未达标：承载可读信息的 tertiary（#93949B）实测 3.02:1（侧栏底 ~2.9:1）——至少 `.ric-message__meta` 包裹的用量文本/用户消息作者（`.ric-message__meta--user .ric-message__author` "你"）、`.ric-context__section-count`（11px 计数）、`.ric-context__chip--muted`（"空闲"）、`.ric-tool__ellipsis`、Composer 模型/Agent `Typography.Text type="secondary"`（AntD `colorTextDescription` 实测 93949B）、`.ric-workspaces__empty`（"尚无工作空间"）per SC-019/NFR-013 (partial)。修复：所有承载可读信息的文本 ≥4.5:1（tertiary 仅保留 aria-hidden 装饰/图标；必要时补 `colorTextDescription` token=secondary）；测试：新增「全量可见文本 AA 扫描」E2E（home/chat/上下文/设置/文件四态；排除 aria-hidden 与禁用控件；正文 <4.5 即失败），并同步 us7 探针与 `chat-1280`/`chat-context-1280`/`settings-1280`/`files-*` 截图（非削弱，新增全量断言）。验证：真实 Electron 扫描 0 处 <4.5（小字号）/ <3.0（大字），截图重拍；L1 + E2E 定向 {us7, neutral-ui}
- [X] T049 scratch 切换器在真实工作空间激活时须显示会话标题：实测两条临时空间显示相同兜底「临时工作空间 · 12-03 03:18」，而引擎实际标题为「诊断临时甲/乙」（`buildScratchSwitcherItems` 仅使用 scratch 模式聚合结果，真实目录激活时为空）per FR-040(c) (partial)。修复：无论当前模式，切换器临时空间条目均显示对应目录最新会话标题（可后台 ≤20 目录批量取标题；仍不得展示路径；无标题才用时间戳兜底）；测试：`sessions/__tests__/workspace-switcher*`/`scratch-mode` 增用例、`e2e/neutral-ui.spec.ts` US4 增「切真实目录后切换器仍显示标题」断言。验证：真实 Electron：真实目录激活时切换器显示「验收临时甲/乙」而非时间戳；L1 + L2（`workspaces:*` 闭包）+ E2E 定向 {neutral-ui US4}
- [X] T050 修复 1024 非预览 + 文件面板打开时 Composer 工具栏叠压：聊天列 440 时 `.ric-composer__selectors` 内容溢出（`scrollWidth 274 > clientWidth 199`，第二个选择器伸入 hint 区域），`files-1024.png` 可见文字叠压 per NFR-014/FR-041(c) (partial)。修复：窄聊天列下工具栏换行/隐藏提示/压缩选择器（保证控件可点、无叠压），或将 <1280 文件面板改为覆盖层不挤压聊天；测试：`e2e/neutral-ui.spec.ts` T037/1024 断言工具栏子元素无交叠且 `scrollWidth ≤ clientWidth`，`files-1024.png` 重拍。验证：真实 Electron 1024 文件面板打开：无叠压/裁剪、控件可点击；1280/1920 无回归；L1 + E2E 定向 {neutral-ui T037}

---

## Phase 11: Convergence（R3）

> 来源：converge R3（审计 HEAD `c1ce384`，2026-12-03）。证据：`.sdd/features/005-neutral-minimal-ui/converge-report.md` R3、`acceptance/audit/converge-probes/r3-*.json`。T049/T050 复核通过；T048 仍有 1 处 AA 遗漏。

- [X] T051 修复设置-模型页 Provider 状态 Tag「需认证」AA：AntD 预设 `ant-tag-gold` 文字 `#D48806` on `#FFFBE6` 实测 **2.76:1**（12px），B10 仅覆盖绿 Tag；须使可读状态 Tag 文字 ≥4.5:1（gold→`--ric-warning-text` 或自定义 class），并检查其它 AntD 预设 Tag（needs-auth 金/connected 绿/已禁用 默认/no-auth 蓝/凭据 Tag）per SC-019/NFR-013 (partial)。测试：`neutral-ui.spec.ts` T048 扫描须覆盖**设置-模型页**（存在 needs-auth Provider 时）而非仅引擎页，并断言所有 `[data-testid="provider-row"] .ant-tag` 对比度 ≥4.5（新增断言，非削弱）；`settings-visual` 同步。验证：真实 Electron 设置-模型页全量扫描 0 违规、截图重拍；L1 + E2E 定向 {neutral-ui T048/US5}

---

## Phase 12: Convergence（R4 终局 L5 回归缺口）

> 来源：converge R4 终局块 L5 全套 E2E（审计 HEAD `5e0a992`，2026-12-03）。34 passed / 4 failed / 12 did not run；失败按 flake 政策复跑分类：neutral-ui US3 复跑 2/2 通过（时序 flake），其余 3 个旧特性 spec 2 次均稳定失败（选择器过期/未随 005 更新）。证据：`.sdd/features/005-neutral-minimal-ui/l3-evidence.md`、`acceptance/audit/final/l5-raw.log` 与 `l5-rerun-raw.log`。gate③ 阻断，需修复后重跑 L3/L4/L5（当前 L3 证据将因测试变更失效）。

- [X] T052 更新 `e2e/us1-shell-engine.spec.ts` 场景1 适配 005 主页语义：旧断言等待 `.ric-chat .ric-empty-state`（已由主页取代，FR-039(c)），改为断言 `[data-testid="home"]` + 问候可见，保留 SC-001 首启 ≤3s/引擎就绪/顶栏断言（非削弱：以新行为更强断言替代旧空态，声明理由）per FR-041(e) (contradicts)。文件：`apps/desktop/e2e/us1-shell-engine.spec.ts`；验证：该 spec 全量重跑通过；L5 全套重跑纳入
- [X] T053 更新 `e2e/us3-update-privacy.spec.ts` 设置导航适配 005 模态：`openSettings`/T036 使用 `getByRole('tab')`/`aria-selected` 已不存在（SettingsDrawer→Modal 左导航按钮），改为 `[data-testid="settings-nav"]` 按钮点击 + `aria-current="page"` 断言；保留「关于」菜单入口与「打开日志目录」等既有断言（非削弱）per FR-038(b)/FR-041(e) (contradicts)。文件：`apps/desktop/e2e/us3-update-privacy.spec.ts`；验证：该 spec 全量重跑通过（含未运行的 3 个用例）
- [X] T054 更新 `e2e/us4-permissions.spec.ts` 设置导航适配 005 模态：`openPermissionsSettings` 的 `getByRole('tab', {name:'权限规则'})` 与关闭后 `tab hidden` 断言改为模态导航按钮（`settings-nav` + aria-current）与模态关闭断言；保留三决策/跨会话跨空间角标/规则撤销重问全部行为断言（非削弱）per FR-038(b)/FR-041(e) (contradicts)。文件：`apps/desktop/e2e/us4-permissions.spec.ts`；验证：该 spec 全量重跑通过（含未运行用例）
- [X] T055 稳定 `neutral-ui.spec.ts` US3 的 1248 断点溢出断言（flake）：全套运行中在侧栏 264→48 的 160ms 宽度过渡未结束时测得 `scrollWidth 1257`（稳态 1248；单跑 2/2 通过）。修复：断言前等待布局过渡结束（如轮询 `.ric-sidebar` 宽度稳定 48 或 `document.getAnimations()` 结束），保留「稳态 `scrollWidth ≤ innerWidth+1`、会话 ≥640」断言（非削弱）；如产品决定去除 rail 过渡须另行评审。文件：`apps/desktop/e2e/neutral-ui.spec.ts`（必要时 styles.css）；验证：neutral-ui 全套连续 2 轮通过；flake 登记由 lead 写入 `.sdd/testing-standards.md`（审计不改）per NFR-014/R-TST-04 (partial)

---

## Phase 13: User Story 6 - 原型保真补齐（UX backlog 迭代）(Priority: P2)

**Goal**: 按 2026-12-03 裁决补齐 M1（建议卡布局）、L1（顶栏胶囊顺序）、L2（Composer 提示/chip）、L3（设置导航图标/版本 footer/标题）、L5（「工作区文件」标题）；L4/L6 不修并保留防回归断言。

**Independent Test**: 1280×800 主页/会话/设置 + 1920×1080 四栏 + 1280/960 预览与覆盖层；逐项对照 `ux-review.md` M1/L1/L2/L3/L5 与 plan 迭代落点；截图入 `.sdd/features/005-neutral-minimal-ui/acceptance/iteration/`。

- [X] T056 [P] [US6] M1 建议卡网格布局：`apps/desktop/src/renderer/styles.css` 将 `.ric-home__suggestion` 改为两列 grid（icon 30×30 跨两行、gap 11、padding 14×15、文本列 title/description），保持 DOM 与点击行为；更新 `apps/desktop/src/renderer/home/__tests__/home-view.test.tsx` 结构断言（非削弱）per FR-039(a)/LOCAL-UI-001
- [X] T057 [P] [US6] L1 顶栏顺序：`apps/desktop/src/renderer/app-shell/WorkbenchTopbar.tsx` 将 `session-status-pill` 移入 `ric-topbar__left`（面包屑后），`ric-topbar__actions` 仅保留面板开关/展开按钮；同步 `styles.css`；更新 `apps/desktop/src/renderer/app-shell/__tests__/app-shell.test.ts` DOM 顺序断言（非削弱）per FR-036(c)/LOCAL-UI-002
- [X] T058 [P] [US6] L2 Composer：`apps/desktop/src/renderer/sessions/Composer.tsx` 将提示移至输入卡下方（composer-wrap 内、卡外居中），`styles.css` 调整；`apps/desktop/src/renderer/home/HomeView.tsx` 模型 chip 固定只读文案「Riccon Agent · 默认」（如 `describeHomeModel` 不再使用则移除，避免死代码）；`apps/desktop/src/renderer/i18n/zh-CN.ts` 文案；更新 `composer.test.tsx`/`home-view.test.tsx`（非削弱）per FR-039(e)(f)/LOCAL-UI-003
- [X] T059 [P] [US6] L3 设置导航：`apps/desktop/src/renderer/settings/SettingsModal.tsx` NAV_ITEMS 增线性图标（engine=ControlOutlined、update=SyncOutlined、models=ThunderboltOutlined、privacy=SafetyCertificateOutlined、permissions=KeyOutlined、about=InfoCircleOutlined；装饰性 `aria-hidden`），nav 底部 `Riccon Studio v<appVersion>`（`app:getInfo`，失败隐藏）；`styles.css` 与设置测试更新（非削弱）per FR-038(b)/LOCAL-UI-004
- [X] T060 [P] [US6] L3 模型页标题：`apps/desktop/src/renderer/models/ModelsSection.tsx` 区块标题改「模型」、`ModelList` 列表标题改「可用模型」；`i18n/zh-CN.ts` 文案；更新模型/设置测试（非削弱）；不新增「查看模型」入口 per FR-038(b)/LOCAL-UI-004
- [X] T061 [P] [US6] L5 文件面板标题：`apps/desktop/src/renderer/app-shell/AppShell.tsx` 覆盖层 header、常驻列 title 与对应 aria-label 统一使用 `zhCN.layout.fileTree`（值改「工作区文件」）；顶栏开关动作文案保留「切换文件树」；更新 `home/__tests__/suggestions.test.ts` 期望与 app-shell 测试（非削弱）per FR-037(h)/LOCAL-UI-005
- [X] T062 [US6] E2E 断言同步（定向）：`apps/desktop/e2e/neutral-ui.spec.ts`（M1 computed style ≤1px、L1 pill 顺序、L2 hint/chip、L3 图标/footer/标题、L5 标题）、`us8-models-usage.spec.ts`、`us1-shell-engine.spec.ts`、`file-panel.spec.ts`、`us3-update-privacy.spec.ts`、`us4-permissions.spec.ts` 的必要选择器/文案；批次报告声明非削弱；仅定向执行，不跑全套 per plan §测试与 E2E 预算
- [X] T063 [US6] L4/L6 防回归：在 `neutral-ui.spec.ts`/相关组件测试断言会话行不出现新增时间/状态文案、1024 非预览聊天 440 与 T050 无叠压行为保持（LOCAL-UI-006）；不做行为变更
- [X] T064 [US6] 迭代截图与证据：1280×800 主页/会话/设置、1920×1080 四栏、1280/960 预览与覆盖层 → `.sdd/features/005-neutral-minimal-ui/acceptance/iteration/`；校验尺寸/PII（非用户目录、无 home/邮箱）；1920 例外沿用既有记录

---

## Phase 14: Convergence

> 来源：converge-iteration-R1（产品 HEAD `78d52f0`，审计 HEAD `dd495be`，2026-12-03）。证据：`.sdd/features/005-neutral-minimal-ui/converge-report.md` 迭代 R1 段、`.sdd/features/005-neutral-minimal-ui/acceptance/audit/iteration/iteration-r1-probe.json`（真实 Electron + 真实引擎独立探针）。本节仅追加，不改写 Phase 9–13。

- [X] T065 修复 Composer 卡片宽度溢出与提示相对卡片不居中：T058 新增的 `.ric-composer-wrap > .ric-composer { width: 100% }`（`apps/desktop/src/renderer/styles.css`）在默认 `content-box` 下使卡片外宽 = wrap + padding(27px) + border(1.33px)：主页卡 **748.33px** > wrap **720px**（右缘超出 720 内容列 28.33px），聊天态卡 **676.33px** > wrap **648px** 且右缘 964.33 > 会话列 960（越入上下文列 4.33px）；提示中心相对卡片中心偏 **14.17px**（hint 仅相对 wrap 居中）per FR-039(e)/LOCAL-UI-003、ui-contract §6「位于输入卡下方、卡外居中」与 FR-036(b) 内容列 max 720 (partial)。文件：`apps/desktop/src/renderer/styles.css`（给 Composer 卡片设 `box-sizing: border-box`，或改回 `width: auto` 并保持 wrap 宽度/居中；确认 chat 与 home 两态一致）、必要时 `sessions/Composer.tsx`；测试：`apps/desktop/e2e/neutral-ui.spec.ts` US6 的 L2 断言由 hint↔wrap 改为 hint↔**card** 中心 ≤2px 且 card 外宽 ≤ wrap+1（更强，非削弱；当前断言未覆盖卡片），`sessions/__tests__/composer.test.tsx`/`home/__tests__/home-view.test.tsx` 补盒模型契约；重拍并更新 `acceptance/iteration/home-1280.png`、`chat-1280.png`、`files-*.png` 与 `manifest.json`（尺寸/PII 校验不变）。验证：真实 Electron 1280：卡片外宽 = wrap ±1px、提示相对卡中心 ≤2px、卡不越入上下文/预览列；1024 文件面板（聊天 440 与 T050 无叠压）与 1920 四栏无回归；L1 全量 + E2E 定向 {neutral-ui}；后续 converge 复核以 hint↔card 实测为准。
