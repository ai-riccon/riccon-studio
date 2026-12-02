# Tasks: 工作区文件面板

**Input**: Design documents from `/specs/004-workspace-file-panel/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/ipc-contract.md, quickstart.md

**Tests**: 项目宪法要求分层测试；每个实现任务包含对应单测/集成测试。E2E 仅跑本特性 `file-panel.spec.ts` 的定向用例；全套仅在 converge 终局执行一次（不写入任何任务）。

**Organization**: 按用户故事分组，支持独立实现与验证。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行（不同文件、无未完成依赖）
- **[Story]**: 所属用户故事（US1–US4）
- 每个任务含明确文件路径与验证方式

## Path Conventions

沿用 monorepo：`apps/desktop/src/{main,preload,renderer}`＋`packages/shared/src`＋`apps/desktop/e2e`。

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: 共享类型、IPC 契约、路径守卫与 preload 桥接

- [X] T001 [P] 新增共享文件视图类型与错误码常量（`FileEntryView`/`FileListResult`/`FileFindResult`/`FileTarget`/`FilePreviewView` 判别联合；`FILE_*` 常量）于 `packages/shared/src/files.ts`，单测 `packages/shared/src/__tests__/files.test.ts`；字段定义以 `data-model.md` §1/§2 为准（`FileEntryView.path`/`.name`/`.type`、`FileListResult.directory`/`.entries`、`FileFindResult.query`/`.entries`/`.truncated`、`FilePreviewView.path`/`.name`/`.kind`/`.size`/`.modifiedAt`、text 分支 `.text`/`.truncated`/`.encoding`、image 分支 `.mime`/`.bytes`、binary/too-large 分支 `.reason`/`.mimeHint`、`FileTarget.directory`/`.path`、`FileActionInput.action`）
- [X] T002 扩展 IPC 契约：`files:list`/`files:read`/`files:find`/`files:reveal`/`files:open` 与事件 `app:navigateFiles` 于 `packages/shared/src/ipc-contract.ts`（常量清单 + 编译期断言），更新 `packages/shared/src/__tests__/ipc-contract.test.ts`；错误码 `FILE_INVALID_INPUT`/`FILE_PATH_DENIED`/`FILE_NOT_FOUND`/`FILE_UNSUPPORTED`/`FILE_ENGINE_UNAVAILABLE` 与 `data-model.md` §2 一致
- [X] T003 [P] 实现路径守卫与 MIME/截断工具：`apps/desktop/src/main/files/path.ts`（拒绝绝对路径/盘符/UNC/`..`、根内校验、realpath 逃逸拒绝）与 `apps/desktop/src/main/files/mime.ts`（magic bytes png/jpeg/gif/webp、NUL/UTF-8 判定、256KB 截断元数据），单测 `apps/desktop/src/main/files/__tests__/path.test.ts`、`mime.test.ts`
- [X] T004 扩展 preload 桥：`apps/desktop/src/preload/bridge.ts` 新增 `files` 命名空间与 `app:navigateFiles` 订阅，类型补 `apps/desktop/src/preload/global.d.ts`，更新 `apps/desktop/src/preload/__tests__/` 契约测试

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: 文件服务双后端、IPC 注册与装配、AppShell 容器；完成前不得开始用户故事

- [X] T005 [P] 实现 `FileService` 与本地后端：`apps/desktop/src/main/files/service.ts`、`local-backend.ts`（readdir/stat/按上限读取/realpath；`directory=''` 根路径；`FileListResult.entries` 过滤 `.git`/`node_modules`；`FileFindResult.truncated`（>50）；读取目录返回 `FILE_UNSUPPORTED`；list/find/read 映射为 `FileListResult`/`FileFindResult`/`FilePreviewView`，字段见 `data-model.md` §1），单测 `apps/desktop/src/main/files/__tests__/local-backend.test.ts`、`service.test.ts`
- [X] T006 [P] 实现引擎后端：`apps/desktop/src/main/files/engine-backend.ts`（注入 `client.file.list/find/read`；`limit=50`；过滤 `.git`/`node_modules`；`FileFindResult.truncated`；`FilePreviewView.size`/`.modifiedAt`=null；读后截断/二进制/超限；读取目录返回 `FILE_UNSUPPORTED`），fake client 单测 `apps/desktop/src/main/files/__tests__/engine-backend.test.ts`；执行 B1 探针 P1–P5 并记录到批次报告
- [X] T007 注册 `files:*` IPC：`apps/desktop/src/main/ipc/files.ts`（白名单/输入校验/活动工作空间校验/错误规范化 `FILE_INVALID_INPUT`/`FILE_PATH_DENIED`/`FILE_NOT_FOUND`/`FILE_UNSUPPORTED`/`FILE_ENGINE_UNAVAILABLE`；`reveal/open` 外部模式返回 `FILE_UNSUPPORTED`），契约测试 `apps/desktop/src/main/ipc/__tests__/files.test.ts` 与 registry 测试更新
- [X] T008 主进程装配与菜单：`apps/desktop/src/main/index.ts` 注入 FileService（模式/连接/workspaceService）、注册 files IPC；`apps/desktop/src/main/menu/app-menu.ts` 新增「打开工作区文件」`CmdOrCtrl+Shift+E` 并发送 `app:navigateFiles`；菜单单测 `apps/desktop/src/main/menu/__tests__/app-menu.test.ts`
- [X] T009 AppShell 容器扩展：`apps/desktop/src/renderer/app-shell/AppShell.tsx` 右栏视图 `'context' \| 'files'`、文件预览主视图状态（返回恢复对话/滚动位置）、面板宽度 360–400；更新 `apps/desktop/src/renderer/app-shell/__tests__/app-shell.test.ts`、`responsive.test.tsx`
- [X] T010 i18n 与渲染工具：`apps/desktop/src/renderer/i18n/zh-CN.ts` 文件面板文案；`apps/desktop/src/renderer/files/format.ts`（formatBytes/路径展示/复制路径组合）＋单测 `apps/desktop/src/renderer/files/__tests__/format.test.ts`

**Checkpoint**: 双后端与容器就绪，可开始 US1–US4

---

## Phase 3: User Story 1 - 浏览工作区文件树 (Priority: P1) 🎯 MVP

**Goal**: 右栏「工作区文件」视图可打开、懒加载树可浏览、隐藏规则/排序/刷新/错误态生效

**Independent Test**: fixture 工作空间打开面板，逐层展开并核对条目/排序/隐藏规则；无工作空间与引擎错误态可见

- [X] T011 [US1] 实现 `FileTree.tsx`：`apps/desktop/src/renderer/files/FileTree.tsx`（AntD Tree virtual、懒加载、目录优先/名称排序、隐藏 `.git`/`node_modules`、类型图标、选中态、键盘）；单测 `apps/desktop/src/renderer/files/__tests__/file-tree.test.tsx`（字段 `FileEntryView.path`/`.name`/`.type`）
- [X] T012 [US1] 实现 `FilePanel.tsx` 壳：`apps/desktop/src/renderer/files/FilePanel.tsx`（标题/「筛选文件…」输入/刷新/空态/错误+重试/工作空间切换重置）；单测 `apps/desktop/src/renderer/files/__tests__/file-panel.test.tsx`（状态 `FilePanelState.mode`/`.expandedPaths`/`.childrenByPath`/`.loadingPaths`/`.error`）
- [X] T013 [US1] 接通入口与容器：`apps/desktop/src/renderer/app-shell/AppShell.tsx` 头部图标/菜单事件 `app:navigateFiles` 切换文件视图；`apps/desktop/src/renderer/files/useFiles.ts` 树加载编排（缓存/请求序号/`FilePanelState.selectedPath`）；测试 `apps/desktop/src/renderer/app-shell/__tests__/app-shell.test.ts`、`__tests__/use-files.test.ts`
- [X] T014 [US1] E2E 基座与浏览用例：`apps/desktop/e2e/fixtures/files.ts`（深层目录/大文本/PNG/二进制/搜索样本种子）与 `apps/desktop/e2e/file-panel.spec.ts`（打开面板/展开/隐藏/空态）；仅跑 `npx playwright test apps/desktop/e2e/file-panel.spec.ts --grep "US1"`，截图入库 `.sdd/features/004-workspace-file-panel/acceptance/screenshots/`

**Checkpoint**: US1 可独立演示（打开面板、浏览树）

---

## Phase 4: User Story 2 - 文本与图片预览 (Priority: P1)

**Goal**: 点击文件在中央画布预览；文本截断提示、图片预览、二进制/超限说明、返回恢复对话

**Independent Test**: fixture 文本/>256KB 文本/PNG/二进制逐一预览；返回后对话与滚动位置恢复

- [X] T015 [P] [US2] 实现 `FilePreview.tsx`：`apps/desktop/src/renderer/files/FilePreview.tsx`（面包屑/行号/等宽不折行；text/image/binary/too-large 四态；返回/刷新/复制路径/系统打开仅本地）；单测 `apps/desktop/src/renderer/files/__tests__/file-preview.test.tsx`（字段 `FilePreviewView.path`/`.name`/`.kind`/`.size`/`.modifiedAt`/`.text`/`.truncated`/`.encoding`/`.mime`/`.bytes`/`.reason`/`.mimeHint`）
- [X] T016 [P] [US2] 实现预览编排：`apps/desktop/src/renderer/files/useFiles.ts`（`FilePreviewState.status`/`.target`/`.preview`/`.error`/`.requestSeq`；过期响应丢弃、刷新、关闭回收 Blob URL）；单测 `apps/desktop/src/renderer/files/__tests__/use-files.test.ts`
- [X] T017 [US2] 集成预览视图：`apps/desktop/src/renderer/app-shell/AppShell.tsx` 点击文件打开中央预览、返回恢复对话/滚动位置、树状态保留；测试 `apps/desktop/src/renderer/app-shell/__tests__/app-shell.test.ts`
- [X] T018 [US2] 预览 E2E：`apps/desktop/e2e/file-panel.spec.ts` 增加文本/截断/图片/二进制用例；仅跑 `--grep "US2"`，截图入库

**Checkpoint**: US2 可独立演示（预览与截断）

---

## Phase 5: User Story 3 - 按文件名搜索 (Priority: P2)

**Goal**: 「筛选文件…」按文件名全空间搜索，结果 ≤50 并提示超限，清空恢复树

**Independent Test**: 输入唯一文件名样本查看结果/超限提示/清空恢复/失败重试

- [X] T019 [US3] 实现搜索编排：`apps/desktop/src/renderer/files/useFiles.ts`（300ms 防抖、≥1 字符、结果替换树、`truncated` 提示、错误+重试、请求序号；`FilePanelState.query`/`.searchResults`/`.searchTruncated`/`.selectedPath`）；单测 `apps/desktop/src/renderer/files/__tests__/use-files.test.ts`（字段 `FileFindResult.query`/`.entries`/`.truncated`）
- [X] T020 [US3] 接通搜索 UI：`apps/desktop/src/renderer/files/FilePanel.tsx`（输入/清空/空结果/超 50 提示/失败重试）；测试 `apps/desktop/src/renderer/files/__tests__/file-panel.test.tsx`
- [X] T021 [US3] 搜索 E2E：`apps/desktop/e2e/file-panel.spec.ts` 增加唯一文件名/空结果/超限提示用例；仅跑 `--grep "US3"`，截图入库

**Checkpoint**: US3 可独立演示（搜索）

---

## Phase 6: User Story 4 - 文件操作辅助 (Priority: P2)

**Goal**: 右键菜单复制路径/相对路径；本地模式资源管理器显示/系统打开；只读无写入口

**Independent Test**: 右键文件/目录核对菜单与复制结果；外部模式隐藏本地动作；无编辑/新建/删除入口

- [X] T022 [P] [US4] 实现右键菜单：`apps/desktop/src/renderer/files/FileContextMenu.tsx`（复制路径/复制相对路径/资源管理器显示/系统打开；仅本地动作按模式隐藏）；单测 `apps/desktop/src/renderer/files/__tests__/file-context-menu.test.tsx`（`FileActionInput.action`）
- [X] T023 [P] [US4] 实现本地动作 IPC：`apps/desktop/src/main/ipc/files.ts` 的 `files:reveal`/`files:open`（`shell.showItemInFolder/openPath`、路径复核、外部模式 `FILE_UNSUPPORTED`）；测试 `apps/desktop/src/main/ipc/__tests__/files.test.ts`（`FileTarget.directory`/`.path`）
- [X] T024 [US4] 操作 E2E：`apps/desktop/e2e/file-panel.spec.ts` 增加菜单可见性/复制路径断言（资源管理器/系统打开不实际触发）；仅跑 `--grep "US4"`，截图入库

**Checkpoint**: US4 可独立演示（操作辅助）

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: 边界加固、响应式/可访问性、性能证据、构建探针

- [X] T025 边界加固：大目录/深层目录、快速切换文件（过期响应）、文件消失、外部模式（fake engine backend）浏览/预览/搜索与 `size`/`modifiedAt`=null、引擎不可用错误+重试；断言无写通道且未调用 `fs.write`；补充 `apps/desktop/src/renderer/files/__tests__/` 与 `apps/desktop/src/main/files/__tests__/` 用例
- [X] T026 响应式与可访问性：`apps/desktop/src/renderer/files/` 键盘/Esc/焦点/对比度；1280×800 与 1024×768 截图入库 + `apps/desktop/e2e/file-panel.spec.ts` 相应断言
- [X] T027 性能证据：浏览/展开/预览/搜索时延测量（本地引擎基线），记录至 `.sdd/features/004-workspace-file-panel/acceptance/performance.json`（converge 前由 builder 提供初测）
- [X] T028 L4 构建与启动探针：`npm run build -w @riccon/desktop` + 启动探针（隔离 userData/XDG），记录原始输出；回归 `typecheck`/`lint`

---

## Dependencies

- Setup（T001–T004）→ Foundational（T005–T010）：类型/契约/守卫/桥接先行
- Foundational → US1：容器/服务/IPC 就绪后才能浏览
- US1 → US2：点击文件依赖树与选中态
- US1 → US3：搜索入口在文件面板内
- US1/US2 → US4：右键菜单作用于树/预览目标
- Polish 依赖 US1–US4 完成

## Parallel Execution Examples

- Setup：T001 与 T003 可并行（不同文件）；T002 依赖 T001；T004 依赖 T002
- Foundational：T005 与 T006 可并行（本地/引擎后端不同文件）；T007 依赖 T005/T006；T008 依赖 T007；T009/T010 可与 T005–T008 并行（renderer 独立）
- US2：T015 与 T016 可并行（组件/hook 不同文件）
- US4：T022 与 T023 可并行（renderer/main）

## Data Model Field Coverage

| 字段（data-model.md） | 约束/要点 | 实现任务 |
|---|---|---|
| `FileEntryView.path` / `.name` / `.type` | 相对路径/展示名/file\|directory | T001, T005, T006, T011 |
| `FileListResult.directory` / `.entries` | 单层、已排序/过滤 | T001, T005, T006, T007 |
| `FileFindResult.query` / `.entries` / `.truncated` | ≥1 字符、≤50、超限标记 | T001, T005, T006, T019 |
| `FilePreviewView.path` / `.name` / `.kind` / `.size` / `.modifiedAt` | 判别联合；外部 size/modifiedAt=null | T001, T005, T006, T015 |
| `FilePreviewView.text` / `.truncated` / `.encoding` | UTF-8；≤256KB；截断标记 | T001, T005, T006, T015 |
| `FilePreviewView.mime` / `.bytes` | png/jpeg/gif/webp；≤10MB | T001, T005, T006, T015 |
| `FilePreviewView.reason` / `.mimeHint` | 二进制/超限说明 | T001, T015 |
| `FileTarget.directory` / `.path` | 活动工作空间+相对路径 | T001, T007, T023 |
| `FileActionInput.action` | reveal\|open；仅本地 | T001, T023 |
| `FilePanelState.mode` / `.expandedPaths` / `.childrenByPath` / `.loadingPaths` / `.query` / `.searchResults` / `.searchTruncated` / `.searching` / `.selectedPath` / `.error` | 会话内内存；工作空间切换重置（`.searching` 为 B5 D10 派生状态） | T012, T019 |
| `FilePreviewState.status` / `.target` / `.preview` / `.error` / `.requestSeq` / `.imageUrl` | 生命周期/过期丢弃/Blob 回收（`.imageUrl` 为 B4 D7 派生字段） | T016 |
| 错误码 `FILE_*` | 6 类；契约测试 | T002, T007 |

## Batch Plan（≤8 任务/批）

| 批 | 任务 | 内容 | L2 闭包（定向，不跑全套） |
|---|---|---|---|
| B1 | T001–T004 | Setup：shared 类型/契约、路径守卫/MIME、preload | shared 测试 + IPC 契约 + preload 契约；typecheck |
| B2 | T005–T010 | Foundational：双后端、IPC、装配/菜单、AppShell、i18n | files 服务/IPC 测试 + app-shell 测试 + 受影响 002 壳定向 E2E（`us1-shell-engine.spec.ts`/`us7-ui-ux.spec.ts` 用例级） |
| B3 | T011–T014 | US1 浏览 + E2E 基座 | renderer/files + app-shell + `file-panel.spec.ts --grep US1` |
| B4 | T015–T018 | US2 预览 | renderer/files + app-shell + `--grep US2` |
| B5 | T019–T021 | US3 搜索 | renderer/files + `--grep US3` |
| B6 | T022–T024 | US4 操作辅助 | renderer/files + main/ipc + `--grep US4` |
| B7 | T025–T028 | Polish：边界/响应式/性能/L4 | files/app-shell 测试 + 定向 E2E 收尾 + build/启动探针 |

> E2E 预算：实现期仅跑本特性 `file-panel.spec.ts` 的定向用例与受影响旧特性定向用例；全套 E2E 仅 converge 终局执行一次；任务中不预置全量运行。

## Implementation Strategy

- MVP 优先：B1→B2→B3（US1 浏览）即可独立演示；随后 B4（预览）→B5（搜索）→B6（操作）→B7（Polish）。
- 每批收尾：L1 全量 + L2 闭包定向 + 批次报告落盘；批次核验由 spec-lead 独立重跑 L2。
- 横切：IPC 契约/共享类型/AppShell 变更 → 批次闭包加宽并标记 converge 必查；不触发中途 L3。

## Phase 8: Convergence

- [X] T029 修复 002 us7 键盘验收与 004 顶栏入口的集成回归：更新 `apps/desktop/e2e/us7-ui-ux.spec.ts` 的 Tab 序列——首 Tab 仍为「收起侧栏」并断言 2px 焦点环；第二 Tab 命中新增「打开工作区文件」按钮（断言 aria-label 与焦点环）；第三 Tab 命中「设置」并保留 Esc 关闭设置抽屉断言；不得删除/弱化既有焦点环、Esc、对比度断言；运行 `npx playwright test --config e2e/playwright.config.ts us7-ui-ux.spec.ts`（真实 Electron+真实引擎）与 `e2e/file-panel.spec.ts --grep "US5"` 通过 per plan §测试与证据（横切 002 壳定向 E2E）/SC-008 测试档位 (partial)
- [X] T030 外部模式搜索与本地语义对齐：`apps/desktop/src/main/files/engine-backend.ts` 的 `find` 向 `client.file.find` 传 `type: 'file'`，并对返回条目防御性过滤 `type !== 'file'`（`truncated` 以过滤后条目计算）；扩展 `apps/desktop/src/main/files/__tests__/engine-backend.test.ts` 断言请求含 `type:'file'` 且目录条目不进入结果；如可行用真实引擎探针复核 `type` 参数语义；运行 `npx vitest run --config vitest.config.ts src/main/files` per FR-016(f)/(j)、US3 搜索结果可打开预览 (partial)
- [X] T031 文件面板 WCAG AA 对比度修正：调整 `apps/desktop/src/renderer/styles.css` 中 `.ric-file-preview__meta`、`.ric-file-preview__crumb-root`、`.ric-file-preview__line-number`、`.ric-file-preview__details`、`.ric-file-preview__path`、`.ric-file-preview__notice`、`.ric-file-search__notice` 的前景/背景组合至 ≥4.5:1（按各自底色实测；保持 `--ric-text-tertiary`=占位/禁用语义，必要时新增局部 token）；扩展 `apps/desktop/e2e/file-panel.spec.ts` US5 对比度断言覆盖上述元素并重拍受影响检查点截图；运行 `e2e/file-panel.spec.ts` 全套通过 per FR-016(k)、SC-008 可访问性 (partial)
- [X] T032 文件消失自动刷新当前目录：`apps/desktop/src/renderer/files/useFiles.ts` 在预览读取返回 `FILE_NOT_FOUND` 时自动重载该文件所在目录（根层为根目录），保留错误提示与重试且无循环请求；`apps/desktop/src/renderer/files/__tests__/use-files.test.ts` 增加「文件被删除 → 提示 + 目录自动刷新移除条目」用例（含竞态/无循环）；运行 `npx vitest run --config vitest.config.ts src/renderer/files` per Edge Cases（文件在列表与读取之间被删除/修改）、design-decisions Q19 (partial)
