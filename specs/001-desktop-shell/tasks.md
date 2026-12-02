---

description: "Task list for 001-desktop-shell"
---

# Tasks: 桌面应用壳与引擎管理（Desktop Shell）

**Input**: Design documents from `/specs/001-desktop-shell/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/ipc-contract.md, quickstart.md

**Tests**: 包含测试任务（项目测试标准 .sdd/testing-standards.md 强制要求批次 L1+L2；E2E 见 quickstart）。

**Organization**: 按用户故事分阶段，可独立实现与验证。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行（不同文件、无未完成依赖）
- **[Story]**: US1/US2/US3（对应 spec.md 用户故事）
- 所有描述含精确文件路径

## Phase 1: Setup（共享基础设施）

**Purpose**: monorepo 与工具链初始化

- [x] T001 初始化 monorepo 根配置：`package.json`（workspaces: apps/*、packages/*）、`tsconfig.base.json`、`eslint.config.mjs`、`.editorconfig`、根 npm scripts（typecheck/lint/test 聚合）
- [x] T002 [P] 初始化 `packages/shared`：`package.json`、`tsconfig.json`、`src/index.ts` 占位导出
- [x] T003 [P] 初始化 `apps/desktop` 骨架：`electron-vite.config.ts`、`package.json`、`tsconfig.json`、`src/main/index.ts`、`src/preload/index.ts`、`src/renderer/main.tsx` 与 `index.html` 占位、`electron-builder.yml`（win nsis；mac/linux 目标占位）
- [x] T004 [P] 配置 L0/L1 测试基建：`apps/desktop/vitest.config.ts`、`vitest.integration.config.ts`、`tsconfig.tests.json`（typecheck 覆盖测试）、一个冒烟单测 `src/main/engine/__tests__/smoke.test.ts`
- [x] T005 [P] 配置 E2E 基建：`apps/desktop/e2e/playwright.config.ts`、`e2e/fixtures/app.ts`（临时 userData + 独立 `XDG_STATE_HOME` + 随机端口 + 进程/目录清理）

---

## Phase 2: Foundational（阻塞性前置）

**Purpose**: 所有用户故事依赖的契约、设置、IPC 与引擎分发基础

**⚠️ CRITICAL**: 用户故事阶段开始前必须完成

- [x] T006 实现 shared 契约类型：`packages/shared/src/ipc-contract.ts`（通道常量、调用/事件载荷）与 `packages/shared/src/engine.ts`（`RError`、`EngineRuntimeState`、`AppSettingsView/Patch`、`UpdateManifest`）；字段约束以 `data-model.md` 为唯一来源：`AppSettings.schemaVersion`、`AppSettings.update.channel` 枚举、`AppSettings.update.autoCheck` 默认 true、`AppSettings.privacy.telemetryOptIn`/`AppSettings.privacy.crashReportingOptIn` 默认 false、`AppSettings.engine.mode` 枚举、`AppSettings.engine.activeVersion`/`AppSettings.engine.previousVersion`、`AppSettings.externalServer.enabled`/`AppSettings.externalServer.url`/`AppSettings.externalServer.authType` 枚举/`AppSettings.externalServer.username`/`AppSettings.externalServer.headerName`、`EngineRuntimeState.status` 枚举、`EngineRuntimeState.url`/`version`/`error`/`restarts`、`UpdateManifest.engine.versions[].compatMin/compatMax`、`WorkspaceRef.path/name/lastOpenedAt`
- [x] T007 实现设置持久化：`apps/desktop/src/main/settings/store.ts`（settings.json 原子写、`schemaVersion` 迁移骨架、workspaces.json 存储 `WorkspaceRef.path/name/lastOpenedAt`）与 `secure.ts`（safeStorage encrypt/decrypt；不可用返回 `SETTINGS_INVALID`，禁止明文降级）；覆盖 `data-model.md` `AppSettings.update.sourceUrl`（HTTPS 校验）、`AppSettings.externalServer.secretRef`
- [x] T008 实现 IPC 注册框架与 preload 桥：`apps/desktop/src/main/ipc/registry.ts`（白名单注册、未知通道拒绝、异常→`RError` 规范化）与 `apps/desktop/src/preload/index.ts`（contextBridge 暴露类型化 `window.riccon`）
- [x] T009 实现引擎二进制获取脚本：`scripts/fetch-engine.mjs`（从 npm 平台包或 GitHub Releases 下载指定版本、SHA256 校验、注入 `apps/desktop/resources/engine/<platform>/`、生成 `NOTICE-opencode.md` 版权声明）；平台映射含 win32-x64 与 mac/linux 目标（Linux 变体规则见 research R1 deferred 说明）
- [x] T010 IPC 契约集成测试：`apps/desktop/tests/integration/ipc-contract.test.ts`（通道清单与 shared 类型一致、未注册通道拒绝、错误规范化、`secretRef` 不经 preload 泄露）

**Checkpoint**: 契约/设置/IPC/引擎分发就绪，用户故事可开始

---

## Phase 3: User Story 1 - 开箱即用的本地引擎 (Priority: P1) 🎯 MVP

**Goal**: 安装即用：单实例壳 + 引擎自动就绪/复用/恢复

**Independent Test**: 干净 userData 启动应用见引擎就绪；二次启动聚焦；杀进程一次操作恢复

### Tests for User Story 1

- [x] T016 [P] [US1] 单元测试：`apps/desktop/src/main/engine/__tests__/locate.test.ts`（平台/架构/路径解析）、`lifecycle.test.ts`（状态机：20s 超时、重试 ≤2、异常退出自动重启 1 次后 failed，注入 mock Service）
- [x] T017 [US1] L2 集成测试：`apps/desktop/tests/integration/engine-lifecycle.test.ts`（真实引擎 + 独立 XDG/userData：启动→就绪→杀进程→恢复；无残留进程断言）
- [x] T018 [US1] E2E：`apps/desktop/e2e/us1-shell-engine.spec.ts`（quickstart 场景 1–4：首启≤3s 计时口径、单实例 10/10、杀引擎恢复、缺二进制错误卡）

### Implementation for User Story 1

- [x] T011 [US1] 实现单实例与主窗口：`apps/desktop/src/main/index.ts`（`requestSingleInstanceLock`、second-instance focus、窗口创建与生命周期、`app:getInfo` 基础）
- [x] T012 [US1] 实现引擎定位：`apps/desktop/src/main/engine/locate.ts`（resources 路径解析、PATH 注入、`OPENCODE_BIN` 开发覆盖；安装元数据按 `data-model.md` `EngineInstallation.platform`/`EngineInstallation.bundledVersion` 记录）
- [x] T013 [US1] 实现引擎生命周期：`apps/desktop/src/main/engine/lifecycle.ts`（动态 `import('@opencode/client/service')`、ensure 探活/复用、就绪判据与 20s 超时、重试 2 次、异常退出自动重启 1 次；按 `data-model.md` `EngineRuntimeState.status`/`EngineRuntimeState.url`/`EngineRuntimeState.version`/`EngineRuntimeState.error`/`EngineRuntimeState.restarts` 维护状态机）
- [x] T014 [US1] 引擎状态 IPC 与事件：`apps/desktop/src/main/ipc/engine.ts`（`engine:getState`/`engine:restart`/`engine:stateChanged`）+ renderer 订阅封装 `src/renderer/app-shell/useEngine.ts`
- [x] T015 [US1] 实现 renderer app-shell：`src/renderer/app-shell/App.tsx`（布局、引擎三态指示、失败卡含 `RError.action` 操作、空态工作空间入口）+ `styles.css`

**Checkpoint**: US1 独立可演示（MVP）

---

## Phase 4: User Story 2 - 引擎版本与外部 server (Priority: P2)

**Goal**: 版本谓词/更新/回滚 + 外部 server 模式

**Independent Test**: mock 清单完成检查→安装→回滚；外部 server 连通测试成功

### Tests for User Story 2

- [x] T024 [P] [US2] 单元测试：`updater/__tests__/manifest.test.ts`（HTTPS/SHA256/schema）、`version.test.ts`（谓词与 compatMin/Max 裁决）、`engine-update.test.ts`（回滚状态机）
- [x] T025 [US2] L2 集成测试：`tests/integration/engine-update.test.ts`（本地 mock 清单服务器：下载/校验/替换/回滚/清理未完成 tmp）、`external-server.test.ts`（真实引擎扮演外部 server：Basic 连通与失败原因）
- [x] T026 [US2] E2E：`e2e/us2-update-external.spec.ts`（quickstart 场景 5–8）

### Implementation for User Story 2

- [x] T019 [US2] 实现版本校验：`apps/desktop/src/main/engine/version.ts`（ensure version 谓词为主判据 + `UpdateManifest.engine.versions[].compatMin/compatMax` 展示门槛；冲突时以 ensure 结果为准）
- [x] T020 [US2] 实现清单模块：`apps/desktop/src/main/updater/manifest.ts`（HTTPS 强制、JSON 校验、SHA256 工具）
- [x] T021 [US2] 实现引擎更新：`apps/desktop/src/main/updater/engine-update.ts`（`userData/updates/tmp/` 下载→校验→原子替换→N-1 保留/回滚；启动清理；进度事件 `update:progress`；按 `data-model.md` `EngineInstallation.installed[]`/`EngineInstallation.activeVersion`/`EngineInstallation.rollbackVersion` 与 `AppSettings.engine.activeVersion`/`AppSettings.engine.previousVersion` 持久化）
- [x] T022 [US2] 实现外部 server：`apps/desktop/src/main/engine/external.ts`（Basic/Bearer/自定义 Header、连通测试、切换时先停内置；外部模式禁用更新/回滚；覆盖 `data-model.md` `AppSettings.externalServer.enabled`/`AppSettings.externalServer.url`/`AppSettings.externalServer.authType`/`AppSettings.externalServer.username`/`AppSettings.externalServer.headerName` 与 `AppSettings.engine.mode`）
- [x] T023 [US2] IPC 扩展与设置页引擎区块：`src/main/ipc/update.ts`、`src/main/ipc/engine.ts`（`update:check/install/rollback`、`engine:setMode/testConnection/checkCompat`、`workspaces:list` 空实现返回 `WorkspaceRef[]`）+ `src/renderer/settings/EngineSection.tsx`

**Checkpoint**: US1+US2 可独立验证

---

## Phase 5: User Story 3 - 客户端更新与隐私基线 (Priority: P3)

**Goal**: 可控客户端更新 + 隐私默认关闭

**Independent Test**: 禁用更新时检查提示"已禁用"；新装设置隐私均 false

### Tests for User Story 3

- [x] T030 [P] [US3] 单元测试：`updater/__tests__/app-update.test.ts`（禁用逻辑/feed 配置）、`settings/__tests__/privacy.test.ts`（默认 false、同意门控、日志滚动清理）
- [x] T031 [US3] E2E：`e2e/us3-update-privacy.spec.ts`（quickstart 场景 9–10）

### Implementation for User Story 3

- [x] T027 [US3] 实现客户端更新：`apps/desktop/src/main/updater/app-update.ts`（electron-updater generic provider、按 `data-model.md` `AppSettings.update.channel`=disabled 不检查、`AppSettings.update.autoCheck` 控制启动静默检查、进度事件）
- [x] T028 [US3] 实现隐私基线：`apps/desktop/src/main/settings/privacy.ts`（按 `data-model.md` `AppSettings.privacy.telemetryOptIn`/`AppSettings.privacy.crashReportingOptIn` 默认 false、同意门控、崩溃日志 `userData/logs/` 本地留存 100MB/7 天滚动）
- [x] T029 [US3] 设置页更新与隐私区块：`src/renderer/settings/UpdateSection.tsx`（`AppSettings.update.channel`/`AppSettings.update.sourceUrl`/`AppSettings.update.autoCheck`）、`PrivacySection.tsx`（`AppSettings.privacy.telemetryOptIn`/`AppSettings.privacy.crashReportingOptIn`）

**Checkpoint**: US1–US3 全部可独立验证

---

## Phase 6: Polish & Cross-Cutting

- [x] T032 [P] 关于页与诊断：`src/renderer/settings/AboutSection.tsx`（`app:getInfo`、打开日志目录 action `openLogs`）
- [x] T033 [P] 三平台构建配置：完善 `apps/desktop/electron-builder.yml` macOS/Linux 目标与签名注解（mac 投产需签名+公证，见 research R4）、CI 构建矩阵占位
- [x] T034 文档：`apps/desktop/README.md`（开发/构建/引擎镜像双产物规范/许可 NOTICE）
- [x] T035 L4 打包 smoke：`scripts/pack-smoke.mjs`（win nsis 打包 + 启动探针 + 退出清理；无残留进程）

---

## Dependencies

- **Foundational（T006–T010）** 必须先于全部用户故事
- **US1（T011–T018）** 依赖 Foundational；是 MVP
- **US2（T019–T026）** 依赖 US1（引擎运行/官方更新对象）
- **US3（T027–T031）** 依赖 Foundational + US1（设置页骨架）；与 US2 无代码依赖，可顺序或交叉
- **Polish（T032–T035）** 依赖 US1–US3 完成

## Parallel Execution Examples

- Setup：T002/T003/T004/T005 可并行（T001 先行）
- US1：T016 与 T012/T013 可并行推进（测试先写）；T014 依赖 T013；T015 依赖 T008/T014
- US2：T024 可随 T019–T021 并行（不同于实现文件）
- US3：T030 可随 T027/T028 并行

## Implementation Strategy

- **MVP = US1**（T001–T018）：壳 + 引擎开箱即用闭环，可独立演示与验收
- 增量交付：US2（版本/外部）→ US3（更新/隐私）→ Polish
- 批次建议（builder 每批 ≤5）：B1=T001–T005；B2=T006–T010；B3=T011–T015；B4=T016–T018；B5=T019–T022；B6=T023–T026；B7=T027–T031；B8=T032–T035

## Phase 7: Convergence

- [x] T036 实现应用基础菜单（含“关于”入口，打开设置抽屉关于页签）并补充主进程菜单断言 per FR-001 (partial)
- [x] T037 引擎更新安装与回滚完成后自动重启引擎（等待就绪并刷新运行版本，失败给出可读原因）并补充 L2/E2E 断言 per FR-003 / US2/AC2 (partial)
- [x] T038 外部 server 模式下灰置引擎更新检查/安装/回滚入口并显示原因说明；后端 update:check 在 external 模式返回可读不可用 per FR-004 (partial)
- [x] T039 补齐客户端更新安装步骤（下载完成后按用户确认执行 quitAndInstall/退出安装，进度与文案同步）并补充单测 per FR-019 (partial)
- [x] T040 外部 server 连通测试校验 opencode 服务身份与版本兼容（非 opencode 或版本不兼容返回可读原因）并补充测试 per SC-006（spec-local：外部 server）/ Edge Case (partial)
- [x] T041 将 official 更新源占位 URL 替换为可配置/真实来源（或明确“官方源未配置”提示与文档），保证默认通道可诊断 per FR-003 / FR-019 (partial)
- [x] T042 打包 smoke 覆盖 NSIS 安装包（electron-builder --win 安装包 + 启动/卸载探针）或经用户批准调整 T035 口径 per T035 (partial)
- [x] T043 切换 external 模式前检查未完成引擎更新任务并拒绝（data-model 校验规则）并补充单测 per plan: data-model 校验规则 (missing)
- [x] T044 引擎更新安装前校验磁盘可用空间并给出可操作提示（不破坏现有引擎）并补充单测 per Edge Case: 磁盘空间不足 (missing)
