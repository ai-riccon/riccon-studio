# 批次报告：005-neutral-minimal-ui / builder / B2

- 批次幂等号：005-B2（lead 派发号；简报明确以此为准）
- 执行会话：builder 子代理会话（lead 经 MCP 派发；本报告为唯一证据）
- 分支：005-neutral-minimal-ui ｜ 起始 HEAD：704defc（B2 派发提交；工作树干净）｜ 代码提交 HEAD：4d49b55 ｜ 本报告 + skill-runs 随紧随其后的状态提交入库
- 本批任务子集：T006, T007, T008, T009, T010（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外任务 T011–T040 未触碰：是）

## 变更与提交

- commit 哈希：`4d49b55`（代码/测试/tasks 勾选）；报告与 skill-runs 见后续状态提交
- 变更文件清单（23 files，+1555/−209）：
  - `packages/shared/src/engine.ts`（修改）— RErrorCode + `WORKSPACE_SCRATCH_FAILED`
  - `packages/shared/src/__tests__/errors.test.ts`（修改）— 005 错误码断言（+1 用例）
  - `apps/desktop/src/main/workspace/service.ts`（修改）— scratch-workspaces.json 读写/归一化（UUID、路径越界、重复、损坏丢弃、≤20）、`createScratchWorkspace`、remove/setActive/setActiveSession 双识别、`toState` 双列表校验、`WORKSPACE_SCRATCH_FAILED`
  - `apps/desktop/src/main/workspace/__tests__/scratch.test.ts`（新增，12 用例）
  - `apps/desktop/src/main/workspace/__tests__/workspace-service.test.ts`（修改）— 注释/期望同步
  - `apps/desktop/src/main/ipc/workspace.ts`（修改）— 注册 `workspaces:createScratch`
  - `apps/desktop/src/main/ipc/__tests__/workspace.test.ts`（修改）— D2 排除移除；+2 用例（委托/错误规范化）
  - `apps/desktop/src/preload/bridge.ts`（修改）— `workspaces.createScratch()`
  - `apps/desktop/src/preload/__tests__/bridge.test.ts`（修改）— D2 排除移除 + createScratch 调用/无载荷断言
  - `apps/desktop/src/renderer/app-shell/WorkbenchTopbar.tsx`（新增）— 面包屑/状态胶囊/面板开关/展开侧栏
  - `apps/desktop/src/renderer/app-shell/AppShell.tsx`（修改）— 52px 顶栏、品牌入侧栏头、引擎/设置/工作空间卡入侧栏底、data-testid/data-layout-sidebar
  - `apps/desktop/src/renderer/app-shell/__tests__/app-shell.test.ts`（修改）— 骨架测试 +4
  - `apps/desktop/src/renderer/sessions/ChatPane.tsx`（修改）— 移除 ChatHeader 与模型/Agent 徽标
  - `apps/desktop/src/renderer/sessions/session-actions.ts`（修改）— `restoreWorkspace` 返回 `activeSessionID=null`（FR-039(c)）
  - `apps/desktop/src/renderer/sessions/__tests__/session-actions.test.tsx`（修改）— 2 用例按新语义重写（非削弱声明）
  - `apps/desktop/src/renderer/sessions/useScratchSessions.ts`（新增）— 聚合 controller + hook 壳
  - `apps/desktop/src/renderer/sessions/__tests__/use-scratch-sessions.test.tsx`（新增，11 用例）
  - `apps/desktop/src/renderer/App.tsx`（修改）— 启动不自动选会话；breadcrumb/sessionStatus/workspaceCard 装配
  - `apps/desktop/src/renderer/styles.css`（修改）— T008 壳层骨架最小 CSS（顶栏左区/面包屑/胶囊/侧栏头尾）
  - `apps/desktop/tests/integration/ipc-contract.test.ts`（修改）— D2 排除移除、桥面/注册面全量恢复 + createScratch 路由断言
  - `apps/desktop/e2e/us7-ui-ux.spec.ts`（修改）— 顶栏/Tab/对比度选择器、重载后手动打开会话
  - `apps/desktop/e2e/us1-workspace-sessions.spec.ts`（修改）— 重启断言改为「回主页 + 列表仍在 + 可手动打开」
  - `specs/005-neutral-minimal-ui/tasks.md`（修改）— 仅勾选 T006–T010

## 验证（档位必须标注）

- 档位：**L0 全量 + L1 全量 + L2 定向（简报选择集）+ E2E 定向（us7 全文件 + us1「重启」用例）**；未跑全套 E2E
- L0：
  - `npm run typecheck` → PASS（desktop tsconfig ×3 + shared）
  - `npm run lint` → PASS（0 error）
- L1：`npm run test:unit` → **884/884**（desktop 797/797，87 files；shared 87/87，6 files）。baseline 854 → +30 新用例
- L2：`cd apps/desktop && npx vitest run --config vitest.integration.config.ts tests/integration/ipc-contract.test.ts tests/integration/workspace-session.test.ts` → **9/9**（ipc-contract 7 + workspace-session 2，含恢复后的 createScratch 全通道/桥面/注册面断言与真实 opencode 引擎）
- E2E（真实 Electron + 真实引擎、隔离 XDG；E2E 加载 `out/` 构建产物，运行前执行 `npm run build -w @riccon/desktop`）：
  - `npx playwright test --config e2e/playwright.config.ts e2e/us7-ui-ux.spec.ts` → **1/1 ×2 连续通过**（22.1s / 22.1s）
  - `npx playwright test --config e2e/playwright.config.ts e2e/us1-workspace-sessions.spec.ts --grep "重启"` → **1/1 ×2 连续通过**（6.2s / 6.1s）
  - 截图副作用：us7 写入 `.sdd/features/002-workspace-chat-core/acceptance/` 9 张 PNG，运行后已 `git restore` 恢复 → **002 目录 0 diff**
- 新增测试明细（+30）：
  - `packages/shared/src/__tests__/errors.test.ts`：+1（WORKSPACE_SCRATCH_FAILED）
  - `apps/desktop/src/main/workspace/__tests__/scratch.test.ts`：+12（创建/配额淘汰/mkdir 失败/归一化丢弃/损坏回退/排序/移除不删目录/双识别/激活置顶/独立持久化/active 回退/原子写）
  - `apps/desktop/src/main/ipc/__tests__/workspace.test.ts`：+2（createScratch 委托 + 错误规范化）
  - `apps/desktop/src/renderer/sessions/__tests__/use-scratch-sessions.test.tsx`：+11（空集合/≤20 上限/并行发起/每目录取最新+排序/部分失败/全失败/控制器 idle/加载与重置/过期丢弃/幂等）
  - `apps/desktop/src/renderer/app-shell/__tests__/app-shell.test.ts`：+4（品牌入侧栏/顶栏仅面包屑状态开关/data-* 属性/收起态展开入口与工作空间卡）
- flake 结论：us7 前 3 次失败均为**确定性原因**而非 flake——① 未构建（E2E 加载 out 旧产物）；② T009 后点击会话导致 body.focus 未从文档起点 Tab（改为 blur + 临时 body tabindex）；③ 焦点环断岩取精确 `2px`（AntD Button 实测 2.66667px，改为 ≥2px 且非 none）。修复后连续 2 次全绿；us1 重启 2 次全绿
- 残留清理：无容器/卷；vitest/integration 临时目录自清理；E2E 临时 workspace/XDG 由 fixtures teardown；002 截图已恢复 → 是

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement（每批重新调用，未复用 B1 上下文）
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 00:13｜args 摘要：`feature=specs/005-neutral-minimal-ui; scope=T006–T010（受限：T011–T040 不做；不写 HomeView/Settings/四栏预览）；checklists 53/53 + 16/16；L1 全量 + L2 {ipc-contract,workspace-session} + E2E {us7,us1 重启}；不跑全套 E2E`
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 降级（如有）：无（Skill 工具正常，无宿主故障）
- skill-runs 记录：`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 第 14 行（builder B2 行）
- hook 检查：`.specify/extensions.yml` `hooks: {}` → hooks no-op
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks` → FEATURE_DIR=specs/005-neutral-minimal-ui；checklist：ui-refactor 53/53、requirements 16/16

## Deviations（均记录、均非削弱）

- **D1（T006 相对 data-model §5.1 的取舍）**：`getState` 不逐条 stat scratch 目录（目录缺失的索引清理由 T028/US4「加载会话失败跳过并提示」承担）；本批按简报只做 normalize 路径越界/非法丢弃与 active 双列表回退。T028 落地时补「缺失目录丢弃」。
- **D2（T007 = B1/D2 恢复）**：移除 3 处 `workspaces:createScratch` 排除并恢复全量断言：`main/ipc/__tests__/workspace.test.ts`（workspaces:* 注册面）、`preload/__tests__/bridge.test.ts`（桥面覆盖 + 无载荷）、`tests/integration/ipc-contract.test.ts`（桥面覆盖 + 002/005 注册面 + registry 路由断言）。属**恢复**而非削弱。
- **D3（T008 ChatHeader 处置）**：ChatPane 已不使用 ChatHeader；组件与 `chat-header.test.tsx` 保留（`visual.test.tsx` 仍直接渲染它，属 T020 视觉任务范围），T020 决定删除/替换。
- **D4（T008 顶栏构成）**：侧栏收起时顶栏提供「展开侧栏」入口（无新快捷键，属面板开关）；状态胶囊先「圆点 + 文案」，`elapsedLabel` 属性已预留、计时由 T015/T017 接线；styles.css 仅新增 T008 骨架类，完整视觉归 T015。
- **D5（T009 范围边界）**：仅启动语义改为不自动打开会话；运行期打开/切换工作空间仍沿用 002 `loadWorkspaceSelection` 的选中回退（未扩大范围）。
- **D6（E2E 既有断言修改，非削弱）**：
  - us7：Tab 顺序改为「面板开关 → 收起侧栏」；设置入口改为侧栏齿轮（顶栏设置按钮按 FR-038(e) 移除）；对比度探针改用 `.ric-topbar__breadcrumb`/`.ric-session-pill`；重载后因 FR-039(c) 需手动点击会话恢复视图；焦点环断言由精确 2px 改为 ≥2px 非 none（AntD Button 计算值 2.66667px，语义仍为「焦点环可见」）。
  - us1：重启断言按 FR-039(c) 由「自动打开上次会话」改为「回主页（无 aria-current）+ 列表仍在 + 可手动打开」——spec 明确替代 002 行为。
- **D7（T006 服务边界）**：remove/setActive 的 scratch 索引写入失败中，setActive 映射 `WORKSPACE_SCRATCH_FAILED`；remove 未包裹（经 registry 规范化为 `INTERNAL`）。契约 §3 仅要求 mkdir/写索引失败可读错误，均为 RError，无裸异常。
- **D8（构建前置）**：E2E 加载 `out/` 产物，本批运行前执行 `npm run build -w @riccon/desktop`（无依赖/打包配置变更；E2E 即运行时验证）。构建产物 `out/` 未入库（gitignore）。

## 问题与风险

- 未决问题：无
- 规格疑点：无（deviations 内已按任务边界取舍记录）
- 风险：① T020 需决定 ChatHeader 组件去留（当前无引用）；② T028 需补目录缺失索引清理与提示；③ T022 引入 rail/预览列后需扩展 AppShell 的 data-*（当前 data-layout-sidebar 仅 full/hidden）；④ T015 视觉细化会覆盖本批最小骨架 CSS

## 边界自检

- 事实源（.sdd）未修改：是（仅 skill-runs 追加 + 本报告新增）｜ spec.md/plan.md/research.md/data-model.md/contracts 未修改：是 ｜ constitution 未修改：是
- shared 契约补充边界：仅错误码（`WORKSPACE_SCRATCH_FAILED`）按任务允许补齐；聊天/权限/文件/模型契约未变
- 本批外任务未触碰：是（tasks.md 仅 T006–T010 勾选）
- 发现他人未提交改动：无（开工工作树干净；E2E 截图副作用已恢复）
- 禁止动作：未 push、未跑全套 E2E、未建分支、未改 `.specify`/`.qoder/skills`

## 上下文状态

- 是否紧张/曾被压缩：否（单会话完成，无压缩）
- 建议：B3 可继续按批派发；本批无交接遗留
