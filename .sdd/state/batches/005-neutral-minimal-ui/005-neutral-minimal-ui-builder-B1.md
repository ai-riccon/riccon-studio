# 批次报告：005-neutral-minimal-ui / builder / B1

- 批次幂等号：005-B1（lead 派发号；简报明确以此为准）
- 执行会话：builder 子代理会话（lead 经 MCP 派发；本报告为唯一证据）
- 分支：005-neutral-minimal-ui ｜ 起始 HEAD：76061a2（简报记 13cb350；lead 在其后追加 d15330e/76061a2 两个 state-only 提交，开工时工作树干净）
- 代码提交 HEAD：90e7cc9 ｜ 本报告 + skill-runs 随紧随其后的状态提交入库
- 本批任务子集：T001, T002, T003, T004, T005（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外任务 T006–T040 未触碰：是）

## 变更与提交

- commit 哈希：`90e7cc9`（代码/测试/tasks 勾选）；报告与 skill-runs 见后续状态提交
- 变更文件清单（20 files，+883/−98）：
  - `packages/shared/src/chat.ts`（修改）— `MAX_SCRATCH_WORKSPACES=20`、`ScratchWorkspaceRef`、`CreateScratchWorkspaceResult`、`WorkspaceStateView.scratchWorkspaces`（必填）
  - `packages/shared/src/ipc-contract.ts`（修改）— `workspaces:createScratch` 入 `IpcInvokeMap` 与 `IPC_INVOKE_CHANNELS`（白名单）
  - `packages/shared/src/__tests__/chat-types.test.ts`（修改）— scratch 常量/类型/createScratch 响应断言（+1 用例）
  - `packages/shared/src/__tests__/ipc-contract.test.ts`（修改）— 通道清单 + 请求/响应类型断言（+1 用例）
  - `apps/desktop/src/main/workspace/service.ts`（修改）— `toState` 返回 `scratchWorkspaces: []`（T006 前最小保持行为）
  - `apps/desktop/src/renderer/theme/tokens.css`（修改）— 方案 A 色板（旧变量名改值）+ 新色板/布局变量；圆角 8/14/18/24/16
  - `apps/desktop/src/renderer/theme/theme.ts`（修改）— `RICCON_TOKENS` 同步 + `primary`；AntD token（`colorPrimary` 仍 accent；Modal 圆角 16）
  - `apps/desktop/src/renderer/theme/__tests__/theme.test.ts`（修改）— 方案 A 值 + 仅浅色/深色预留断言
  - `apps/desktop/src/renderer/theme/__tests__/tokens.test.ts`（修改）— 镜像同步键补 `primary`、圆角/阴影新值（003 closeout 测试随基线更新）
  - `apps/desktop/src/renderer/app-shell/layout.ts`（新增）— `WORKBENCH`/`computeWorkbenchLayout`/`describeLayout`
  - `apps/desktop/src/renderer/app-shell/__tests__/layout.test.ts`（新增，14 用例）— 1784/1560/1464/1248/1000/1024/960、主页/预览/手动覆盖/覆盖树/data-*
  - `apps/desktop/src/renderer/i18n/zh-CN.ts`（修改）— home/settings/scratch/layout/preview 文案
  - `apps/desktop/src/renderer/home/suggestions.ts`（新增）— 四建议卡（id/title/description/icon）
  - `apps/desktop/src/renderer/home/__tests__/suggestions.test.ts`（新增，7 用例）— 四卡契约 + 005 文案基线
  - `apps/desktop/src/main/workspace/__tests__/workspace-service.test.ts`、`apps/desktop/src/main/ipc/__tests__/workspace.test.ts`、`apps/desktop/src/renderer/sessions/__tests__/session-actions.test.tsx`、`apps/desktop/src/preload/__tests__/bridge.test.ts`（修改）— T001 构造点最小补齐 + T002 待注册通道暂排除
  - `apps/desktop/tests/integration/ipc-contract.test.ts`（修改）— L2 桥面覆盖暂排除 createScratch（见 Deviations D2）
  - `specs/005-neutral-minimal-ui/tasks.md`（修改）— 仅勾选 T001–T005

## 验证（档位必须标注）

- 档位：**L0 全量 + L1 全量 + L2 定向（简报选择集 + 闭包补选）**；未跑 E2E（简报明确本批无 UI 行为，禁止全套）
- L0：
  - `npm run typecheck` → PASS（desktop tsconfig ×3 + shared）
  - `npm run lint` → PASS（0 error）
- L1：`npm run test:unit` → **854/854**（desktop 768/768，85 files；shared 86/86，6 files）。baseline 830/830（head 13cb350）→ +24 新用例
- L2：`cd apps/desktop && npx vitest run --config vitest.integration.config.ts tests/integration/ipc-contract.test.ts` → **7/7**
  - 选择集来源：简报指定（本批命中 shared IPC 契约/共享类型横切）
  - 闭包补选：`tests/integration/workspace-session.test.ts` → **2/2**（依据：`main/workspace/service.ts` 被 T001 最小修改，命中 testing-standards v1.6.0 `main/workspace/**` 映射；含真实 opencode 引擎会话命令）
- 新增测试明细：
  - `packages/shared/src/__tests__/chat-types.test.ts`：+1（scratch 类型/createScratch 响应）
  - `packages/shared/src/__tests__/ipc-contract.test.ts`：+1（createScratch 通道/载荷）
  - `apps/desktop/src/renderer/theme/__tests__/theme.test.ts`：+1（仅浅色/深色预留；其余断言随基线更新）
  - `apps/desktop/src/renderer/app-shell/__tests__/layout.test.ts`：新增 14
  - `apps/desktop/src/renderer/home/__tests__/suggestions.test.ts`：新增 7
  - 合计 +24（830 → 854）
- flake 复跑：全量 L1 共跑 2 次。第 1 次 1 failed：新增 `layout.test.ts` 自身期望错误（1459 被断言为 full，实际 1248–1463 档应为 rail），修正测试后第 2 次全绿；**非产品缺陷、非 flake，无需第 3 次**。L2 各 1 次通过
- 残留清理：无容器/卷/截图产物；vitest 与 integration 临时目录由测试自清理（tmpdir/rm）；`workspace-session` 引擎临时目录由测试 teardown 清理 → 是

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 00:05（本批开工时；每批重新调用，未复用旧上下文）｜args 摘要：`feature=specs/005-neutral-minimal-ui; scope=T001–T005（受限范围说明：仅此 5 项，T006–T040 不做、不注册 handler/不改 preload 桥）；checklists 53/53 + 16/16 已勾选；输入引用 plan/data-model/contracts/research/architecture；L1 全量 + L2 ipc-contract；不跑 E2E`
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（未以“已加载/已读 SKILL.md”替代）
- 降级（如有）：无（Skill 工具正常，无宿主故障）
- skill-runs 记录：`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 第 13 行（builder 行）
- hook 检查：`.specify/extensions.yml` `hooks: {}` → hooks no-op
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks` → `{"FEATURE_DIR":"...\\specs\\005-neutral-minimal-ui","AVAILABLE_DOCS":[...]}`；checklist 扫描：ui-refactor 53/53（`specs/005-neutral-minimal-ui/checklists/ui-refactor.md`）、requirements 16/16

## Deviations（均记录、均非削弱）

- **D1（T001 最小保持行为）**：`main/workspace/service.ts` 的 `toState` 恒返回 `scratchWorkspaces: []`（不读写 `scratch-workspaces.json`；scratch 行为归 T006/T007）。同步补齐构造点：`workspace-service.test` 全等断言、`ipc/__tests__/workspace.test` EMPTY/ADDED、`session-actions.test` STATE、`preload/__tests__/bridge.test` mock、`tests/integration/ipc-contract.test` emptyState。
- **D2（T002 待注册通道暂排除）**：`workspaces:createScratch` 已入 shared 白名单，但 handler（T007）与 preload 桥（T007）尚不存在，故 3 处“全通道覆盖”断言暂排除该通道并加注释：`main/ipc/__tests__/workspace.test.ts`（workspaces:* 注册面）、`preload/__tests__/bridge.test.ts`（桥面覆盖）、`tests/integration/ipc-contract.test.ts`（桥面覆盖 + 002 注册面）。既有通道覆盖与重复性断言全部保留；**T007 必须移除排除并恢复全量断言**。
- **D3（T003 既有测试修改）**：`theme.test.ts` 旧暖纸值断言按 FR-036 方案 A 基线替换（新增仅浅色/深色预留断言）；`tokens.test.ts` 镜像映射补 `primary`、半径 12/16→14/18、`borderRadiusLG` 12→14、阴影 rgba(16,17,20)（属测试目标随事实源更新，非删除/跳过/弱化）。
- **D4（T003 未定义 token 的取色决定）**：architecture 未枚举的旧变量按下述映射：`--ric-section-title`/`--ric-text-muted` → `#5f6066`（新 secondary，保 AA）；`--ric-warning-text` 保留 `#8f5d12`（新 `--ric-warning: #a8690f` 在白底小字号 ≈4.47:1，AA 边缘，故文字专用警告色不下调）；`--ric-sidebar-width-min: 240px`/`--ric-context-width-min: 300px` 保留（005 未重定义）；004 的 `--ric-context-files-width: 380px`（含 360–400 band）**未改**，待 T021/T023 迁移为新 320 文件树列时收口（`responsive.test.tsx` 相应断言未动）。
- **D5（T004 规则细化）**：预览态 `contextOpen` 恒 false（FR-037(f) 预览态右栏仅文件树）；手动 context 覆盖仅作用于非预览态；`treeOverlayOpen` 仅在 `<1784` 生效（≥1784 文件树常驻列优先，覆盖层不适用）；`<1000` 且 `previewActive=true` 时回退非预览布局（`previewWidth=null`），供 AppShell 执行自动关闭。
- **D6（L2 测试文件修改）**：`apps/desktop/tests/integration/ipc-contract.test.ts` 属 L2 定向测试，本批仅做 D2 所述排除与 `emptyState` 字段补齐，其余断言未动。

## 问题与风险

- 未决问题：无（checklists 全勾选；无 clarify 式交互问题）
- 规格疑点：简报给出的 ui-refactor checklist 路径为 `.sdd/features/005-neutral-minimal-ui/checklists/ui-refactor.md`，实际文件位于 `specs/005-neutral-minimal-ui/checklists/ui-refactor.md`（53/53 已核对）——仅路径口径差异，不影响执行
- 风险：① T007 必须移除 D2 的 3 处通道排除并注册 handler + preload 桥；② T021/T023 需迁移 `--ric-context-files-width` 380 band 至 320 文件树并更新 `responsive.test.tsx`；③ 本批只改 tokens 值，`styles.css` 仍按旧布局消费（T015 起收口），视觉中间态预期

## 边界自检

- 事实源（.sdd）未修改：是（仅 skill-runs 追加 + 本报告新增）｜ spec.md 未修改：是 ｜ plan.md 未修改：是 ｜ assessment.md：不适用 ｜ constitution 未修改：是 ｜ data-model/contracts/research/quickstart 未修改：是
- 本批外任务未触碰：是（tasks.md 仅 T001–T005 勾选；T006–T040 未动）
- 发现他人在工作区的未提交改动：无（开工时工作树干净；lead 的 2 个 state-only 提交已在其侧完成，未代提交）
- 禁止动作：未 push、未跑全套 E2E、未建分支、未改 `.specify`/`.qoder/skills`

## 上下文状态

- 是否紧张/曾被压缩：否（单会话完成，无压缩）
- 建议：B2 可继续由 lead 按批派发；本批无交接遗留
