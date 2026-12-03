# Implementation Plan: 中性极简 UI 重构（方案 A）

**Branch**: `005-neutral-minimal-ui` | **Date**: 2026-12-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/005-neutral-minimal-ui/spec.md`

## Summary

以方案 A（中性极简 / ChatGPT 式）替换 002 暖纸视觉基线，并修正 004「预览隐藏会话」：tokens/theme 换肤、AppShell 三栏/四栏与断点、ChatGPT 式主页、设置居中模态、组件统一重样式；新增按会话的默认临时工作空间（scratch）与侧栏「最近」聚合。技术路径：`main/workspace` 增补 scratch 创建/索引（`scratch-workspaces.json`、`workspaces:createScratch`、`WorkspaceStateView.scratchWorkspaces`）；renderer 增加纯函数布局模型、主页与 scratch 聚合；聊天/权限/文件/模型协议不变；无新增运行时依赖。

## Technical Context

**Language/Version**: TypeScript 5（strict）；Electron main/preload（Node 24）+ renderer（React 19）

**Primary Dependencies**: Electron/electron-vite；Ant Design 5 + @ant-design/icons；@opencode/client 2.4.3（仅 main）；Vitest/Playwright（既有）。**无新增运行时依赖**

**Storage**: 新增 `userData/scratch-workspaces.json`（独立索引，≤20）；既有 `workspaces.json` / `ui-state.json` 结构不变；布局/主页/设置状态仅内存

**Testing**: Vitest（L1/L2）+ Playwright Electron（L5）；档位遵循 `.sdd/testing-standards.md` v1.6.0（005 新增映射）

**Target Platform**: Windows/macOS 桌面（P1）；最小窗口 960×640；方案 A 仅浅色

**Project Type**: desktop-app monorepo（`apps/desktop` + `packages/shared`）

**Performance Goals**: 布局重算单次 ≤16ms 且 resize 不卡顿；scratch 会话聚合 ≤2s（≤20 并行，本地引擎基线）；主题切换 0 运行时开销；既有 002 性能基线不回归

**Constraints**: 不新增聊天/权限/文件/模型契约；仅 workspace scratch IPC 增补；scratch 目录仅 `<userData>/scratch/**`；预览打开会话 ≥640（视口 ≥1000）；PII 路径不展示；E2E 全套仅终局一次

**Scale/Scope**: 真实工作空间 ≤10；scratch ≤20；四栏 1920；设置六项；组件约 15 个域；PLAN 产出 5 份设计文档

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原则 | 结论 | 证据/说明 |
|---|---|---|
| I. 证据驱动验收 | PASS | SC-019~022 检查点由 E2E + 截图 + 原始输出支撑；批次/审计报告落盘；quickstart 可执行 |
| II. 单一事实源 | PASS | spec 引用 `.sdd` FR-036~041/SC-019~022/NFR-013/014；architecture/ADR-010/testing-standards 由 lead 回写 |
| III. 人工评审门与独立审计 | PASS | 门①已通过；门②/门③与独立审计按协议执行；G1 5 问已代答留痕 |
| IV. 分层测试与选择集闭包 | PASS | testing-standards v1.6.0 新增 workspace/app-shell/settings/home/files 映射；批次 L1+闭包 L2；converge L3；全套 E2E 仅终局 |
| V. 真实环境行为验收 | PASS | 真实 Electron + 真实引擎 + 非用户目录 fixture；四栏/断点/scratch 全 E2E；截图入库 |
| VI. 代码质量与测试反脆弱 | PASS | TS strict/ESLint；布局/断点用纯函数断言；修改 002 重启断言声明非削弱；无固定数量断言 |
| VII. UX 一致性与性能基线 | PASS | 方案 A tokens/组件规范写入 architecture；SC-019/020 量化；性能目标入 quickstart |
| VIII. 简单性与边界诚实 | PASS | 无新依赖；预览覆盖树/scratch 索引为最小实现；不做暗色/清理策略/跨真实目录聚合 |
| IX. 上游绑定与薄业务层 | PASS | 会话仍由 opencode 创建/管理；scratch 仅目录与索引；不 fork/不改协议 |
| 项目条款（安全/数据/部署） | PASS | scratch 仅 userData 内；不展示绝对路径；无新网络；单机边界不变 |

**Post-Design 复评**: 10/10 PASS（Phase 1 设计未引入新违规）。

## 架构设计（Phase 1 结论）

### 1. packages/shared

- `src/chat.ts`：新增 `MAX_SCRATCH_WORKSPACES=20`、`ScratchWorkspaceRef`、`CreateScratchWorkspaceResult`；`WorkspaceStateView` 增 `scratchWorkspaces`。
- `src/ipc-contract.ts`：`workspaces:createScratch` 入 `IpcInvokeMap` 与白名单；编译期断言与契约测试更新。
- 既有类型（SessionView/FilePreviewView/SettingsTab）不变。

### 2. main/workspace + IPC

- `service.ts`：
  - 新增 `scratchPath`、`listScratch()`、`normalizeScratch()`、`createScratchWorkspace()`、`removeScratch()`。
  - `getState/add/remove/setActive/setActiveSession` 同时识别 real/scratch；scratch 路径 resolve 后必须位于 `<userData>/scratch`。
  - 原子写 `scratch-workspaces.json`；上限 20；损坏/越界丢弃；remove 不删目录。
  - 错误 `WORKSPACE_SCRATCH_FAILED`（新增 shared RErrorCode）与既有错误码复用。
- `ipc/workspace.ts`：注册 `workspaces:createScratch`；其余响应自动含 scratch。
- `main/index.ts`：装配不变（服务已注入 userDataDir）；无需新事件。
- `preload/bridge.ts`：`workspaces.createScratch()` 增补。

### 3. renderer/app-shell

- `layout.ts`（新增）：`computeWorkbenchLayout(width, { previewActive, isHome, manual })` 纯函数；`WORKBENCH` 常量（264/48/52/560/320/40/360/640/1000/1784…）；`describeLayout()` 供 E2E data-*。
- `AppShell.tsx`（重构）：
  - 顶栏 52px（面包屑 + 状态胶囊 + 面板开关）；品牌移入侧栏头部；引擎状态/设置齿轮/工作空间卡在侧栏底部。
  - 三栏/四栏组合；`chat` 列在预览打开时保持挂载可见（移除 `hidden`）。
  - `<1784` 覆盖式文件树；<1000 预览守门与缩窗自动关闭。
  - data-testid/data-* 按 UI contract。
- `WorkbenchTopbar.tsx`（新增）：从 ChatPane 迁出面包屑/状态；模型/Agent 徽标不再在顶栏（选择器保留在 Composer）。
- `HomeView` 由 App 装配为 chat 内容；引擎加载/错误态仍由 AppShell 承载。

### 4. renderer/home + sessions

- `home/suggestions.ts`（新增）：四卡文案/图标。
- `home/HomeView.tsx`（新增）：问候 + 卡 + Composer；发送回调由 App 注入（create session/send）；无模型/引擎未就绪状态。
- `App.tsx`：
  - 启动：`restoreWorkspace` 返回 state + sessions，`activeSessionID=null`；不自动打开。
  - scratch 模式：`isScratchWorkspace` → `useScratchSessions` 聚合（≤20 并行，updatedAt desc，单目录取最新）。
  - 主页发送：真实活动目录 → createSession → sendPrompt；否则 `workspaces.createScratch()` → createSession → sendPrompt；失败保留草稿。
  - 选择 scratch 会话 → setActive(scratch path) + setActiveSession + 打开；选择真实工作空间 → 回主页/列表。
  - 设置入口：侧栏齿轮 + 菜单事件；移除顶栏按钮。
- `sessions/SessionSidebar.tsx` / `SessionItem.tsx`：方案 A 样式；scratch 会话标题；running/recent 分组保持。
- `sessions/WorkspaceSwitcher.tsx`：真实工作空间 + 临时空间分组；scratch 显示会话标题、可移除；不显示路径。
- `sessions/ChatPane.tsx`：移除 ChatHeader；Composer busy 时仅 stop；queue/steer 保留；其余状态机不变。
- `sessions/Composer.tsx`：单行工具排、浮动圆角 24；busy 仅 stop；Enter 逻辑不变。
- `context-panel/ContextPanel.tsx`：样式与状态 chip；scratch「来源」显示「临时工作空间」而非路径。

### 5. renderer/settings

- `SettingsModal.tsx`（新增，替代 `SettingsDrawer.tsx`）：AntD Modal + 左侧六项 nav + 右侧单列内容；`SettingsTab`/`navigateSettings` 不变；权限规则加载逻辑迁移。
- `models/ProviderRow.tsx`：行式布局（连接方式一行、凭证一行、头部操作）；认证方式仅一次；移除分散按钮区。
- 其他 Section 仅换肤/间距；IPC 调用不变。
- 旧 `SettingsDrawer.tsx` 删除；测试更新为 Modal。

### 6. renderer/files + theme/styles

- `files/FilePreview.tsx`：头部路径/体积/修改时间/刷新/复制绝对路径/外部打开；底部状态栏（`PreviewStatusMeta`）；关闭按钮；保留截断/二进制/图片态。
- `files/format.ts`：`detectLanguage`、`detectEol`、`previewStatusMeta`。
- `files/FilePanel.tsx`/`FileTree.tsx`：320 宽、行高 29、选中 pill；`FileTreeOverlay` 由 AppShell 承载；搜索/右键菜单不变。
- `files/useFiles.ts`：`openFile` 前置 `canPreview` 检查；<1000 缩窗关闭由 AppShell/App 协调。
- `theme/tokens.css`：方案 A 色板 + 新布局变量（保留旧变量名改值）。
- `theme/theme.ts`：`RICCON_TOKENS` 同步；AntD token/组件映射更新（Modal、Button、Select、Tree 等）。
- `styles.css`：全局换肤与新布局；删除暖纸专属样式；组件尺寸/圆角/阴影按 architecture。

### 7. 测试与证据

- L1：`workspace/service` scratch、`ipc/workspace`、`preload`、`shared` 契约；`app-shell/layout` 六档边界；`home` 组件；`files/format`；`settings` 视觉；`sessions` 视觉。
- L2：IPC 契约（scratch/getState/remove/setActive）；真实引擎桥接冒烟（createSession in scratch）。
- L5：新增 `neutral-ui.spec.ts`（主页/scratch/四栏/断点/设置/覆盖树/拦截 + 截图）；更新 `us1-workspace-sessions`、`us7-ui-ux`、`file-panel`、`us8-models-usage` 的定向断言。
- 横切：IPC/共享类型/全局壳/主题变更 → 批次闭包加宽；受影响旧特性定向 spec 在当前批执行，不跑全套；converge 必查。
- 证据：截图与矩阵 `.sdd/features/005-neutral-minimal-ui/acceptance/`；PII/尺寸校验内置。

## Project Structure

### Documentation (this feature)

```text
specs/005-neutral-minimal-ui/
├── plan.md              # This file
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   ├── ipc-contract.md
│   └── ui-contract.md
├── checklists/
│   └── requirements.md
└── tasks.md             # /speckit-tasks 生成
```

### Source Code (repository root)

```text
packages/shared/src/
├── chat.ts                     # ScratchWorkspaceRef / MAX_SCRATCH_WORKSPACES / WorkspaceStateView
├── ipc-contract.ts             # workspaces:createScratch + 白名单
└── __tests__/

apps/desktop/src/
├── main/
│   ├── workspace/service.ts    # scratch 创建/索引/识别
│   └── ipc/workspace.ts        # createScratch 注册
├── preload/bridge.ts           # workspaces.createScratch
└── renderer/
    ├── app-shell/
    │   ├── AppShell.tsx        # 三栏/四栏/顶栏/覆盖树
    │   ├── layout.ts           # 纯函数断点
    │   └── WorkbenchTopbar.tsx
    ├── home/
    │   ├── HomeView.tsx
    │   └── suggestions.ts
    ├── sessions/               # Sidebar/ChatPane/Composer/WorkspaceSwitcher 重样式
    ├── settings/
    │   └── SettingsModal.tsx   # 替代 SettingsDrawer
    ├── files/                  # FilePreview 中栏 + 状态栏 + 格式探测
    ├── context-panel/          # 重样式 + scratch 来源
    ├── theme/                  # tokens.css / theme.ts
    └── styles.css
apps/desktop/e2e/
├── neutral-ui.spec.ts          # 新特性验收
├── us1-workspace-sessions.spec.ts
├── us7-ui-ux.spec.ts
├── file-panel.spec.ts
└── us8-models-usage.spec.ts
```

**Structure Decision**: 沿用 main/preload/renderer + shared 三段式；新增 `renderer/home` 与 `renderer/app-shell/layout.ts`；scratch 能力收敛在 `main/workspace`；不新增依赖、不改变聊天/文件/模型通道。

## Complexity Tracking

> Constitution Check 无违规；以下为必要的复杂度说明。

| 复杂度 | 为什么需要 | 更简单方案为何不足 |
|---|---|---|
| 四栏布局 + 覆盖式文件树 + 预览拦截 | 用户要求预览与会话共存且会话 ≥640；固定四栏在 <1784 无法满足 | 固定四栏会压缩会话到 <640；预览抽屉仍隐藏/遮挡会话（004 缺陷） |
| scratch 工作空间独立索引 + 新 IPC | Q10-C 每会话一目录；不能挤占真实工作空间配额；renderer 不能 mkdir | 混入 workspaces.json 会淘汰真实目录；每会话复用目录违反隔离/标题语义 |
| 启动不恢复上次会话 | 用户 Q11-B 明确要求回主页；改动 002 既有断言 | 保留旧行为违背需求；自动建空会话制造垃圾会话 |
| 设置模态替代 Drawer | FR-038 明确布局；Provider 行式只出现一次认证方式 | 保留 Drawer 仅换皮无法满足；自定义模态焦点管理成本更高 |
| 主题变量保留旧名改值 | 降低 styles.css 全量重写回归风险 | 全量重命名 churn 大、易漏改；仅 AntD token 会双源分叉 |

## 迭代计划（2026-12-03）— UX backlog（M1/L1/L2/L3/L5）

**Branch**: `iterate/005-ux-backlog` ｜ **Spec**: Story 6 + LOCAL-UI-001..006 + Clarifications Session 2026-12-03 ｜ **事实源**: `.sdd/requirements.md` FR-036/037/038/039 修订与 `design-decisions.md` §五（I1–I7）

### 迭代技术上下文

- **无新增依赖 / 无 IPC、共享类型、持久化、主进程变更**；仅 renderer 组件结构、CSS、i18n 文案与测试断言。
- 版本 footer 复用既有 `app:getInfo`（与 AboutSection 同源）；失败隐藏 footer，不新增通道。
- 图标复用 `@ant-design/icons`（既有依赖）。
- 测试档位：`.sdd/testing-standards.md` v1.7.0；批次 L0+L1 全量+L2 定向；converge L3 全量一次+L4（如命中）+L5 全套一次。

### 变更落点

| 项 | 落点 | 变更要点 | 测试/证据 |
|---|---|---|---|
| M1 | `home/HomeView.tsx`、`styles.css` | 建议卡由纵向 flex 改为 CSS grid：icon 30×30 跨两行居左，title/description 右列；padding 14×15、gap 11；DOM 顺序不变（可访问性/点击行为不变） | `home-view.test`；`neutral-ui` 截图 + computed style（误差 ≤1px） |
| L1 | `app-shell/WorkbenchTopbar.tsx`、`styles.css` | 状态胶囊从 `ric-topbar__actions` 移入 `ric-topbar__left`（面包屑后）；右侧 actions 仅保留面板开关/侧栏展开 | `app-shell.test` DOM 顺序；`neutral-ui`/`us1-shell-engine` 定向 |
| L2 | `sessions/Composer.tsx`、`styles.css`；`home/HomeView.tsx`；`i18n/zh-CN.ts` | 提示从工具栏移至输入卡下方（composer-wrap 内、卡外，居中）；主页 chip 固定只读文案「Riccon Agent · 默认」；无模型时文案不变、发送禁用与引导沿用 FR-039(f) | `composer.test`/`home-view.test`；`neutral-ui` 定向 |
| L3 | `settings/SettingsModal.tsx`、`styles.css`、`i18n/zh-CN.ts`、`models/ModelsSection.tsx` | 六项导航加线性图标（engine=ControlOutlined、update=SyncOutlined、models=ThunderboltOutlined、privacy=SafetyCertificateOutlined、permissions=KeyOutlined、about=InfoCircleOutlined；装饰性 `aria-hidden`）；nav 底部 `Riccon Studio v<appVersion>`（app:getInfo，失败隐藏）；模型页标题「模型」，`ModelList` 列表标题改「可用模型」避免重复；不新增「查看模型」入口 | settings 组件测试；`us8-models-usage`/`neutral-ui` 定向 |
| L5 | `app-shell/AppShell.tsx`、`i18n/zh-CN.ts` | 覆盖层标题、常驻列标题与对应 aria-label 统一「工作区文件」；顶栏开关动作文案保留「切换文件树」；`FileTree` 内部 aria-label「工作区文件树」不变 | `app-shell.test`；`file-panel`/`neutral-ui` 定向 |
| L4/L6 | —（不修） | 会话行不加时间/状态；1024 非预览聊天 440 不调整；仅保留防回归断言 | LOCAL-UI-006 |

### Constitution Check（迭代复评）

| 原则 | 结论 | 说明 |
|---|---|---|
| I 证据驱动 | PASS | LOCAL-UI-001..006 由单测+E2E+截图+原始输出支撑 |
| II 单一事实源 | PASS | spec 引用 .sdd FR 修订；`contracts/ui-contract.md` §6 同步 |
| III 评审与隔离 | PASS | 门①已过；实现/审计角色隔离不变 |
| IV 分层与闭包 | PASS | testing-standards v1.7.0 映射；批次不跑 L3/全套 |
| V 真实环境验收 | PASS | 真实 Electron + 引擎；受影响 spec 定向 + converge 全套一次 |
| VI 反脆弱 | PASS | 测试选择器更新均声明非削弱；不以固定计数替代行为断言 |
| VII UX/性能 | PASS | 视觉对照原型；无性能目标变化 |
| VIII 简单性 | PASS | 纯 UI/CSS/文案；无新依赖/实体/IPC |
| IX 上游绑定 | PASS | 聊天/权限/文件协议不变 |

**结论**: 10/10 PASS；无例外。

### 测试与 E2E 预算

- 批次：L0（typecheck/lint）+ L1 全量 + L2 定向（映射：`renderer/home/**`、`renderer/app-shell/**`、`renderer/settings/**`、`renderer/sessions/**`、`renderer/files/**`）。
- 批次 E2E（按影响面选择）：`neutral-ui`、`us7-ui-ux`、`us8-models-usage`、`file-panel`、`us1-shell-engine`、`us3-update-privacy`、`us4-permissions`；命中全局壳/设置入口 → 同批跑受影响旧特性定向，不跑全套。
- converge：L3 全量一次 + L4（无构建/依赖变更则按需）+ L5 全套一次；不预置“两轮全套”。
- 截图：主页/会话/设置 1280×800、四栏 1920×1080（既有例外记录）、预览 1280/960；迭代截图入 `.sdd/features/005-neutral-minimal-ui/acceptance/iteration/`。

### 风险

1. L5 标题/aria-label 变更会影响 `app-shell`/`file-panel`/`neutral-ui` 断言 → 同批更新并在批次报告声明非削弱。
2. L3 版本 footer 依赖 `app:getInfo` 失败态 → 隐藏 footer，不阻断设置；测试注入 mock。
3. Composer 提示位置改变会影响主页/会话高度与截图 → 重拍对应截图，检查无溢出。
4. 建议卡 grid 可能改变卡片高度 → 1280/1024 截图核对与原型一致。
