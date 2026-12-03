# 批次报告：005-neutral-minimal-ui / builder / B6

- 批次幂等号：005-B6（lead 派发号；简报明确以此为准）
- 执行会话：builder 子代理会话（lead 经 MCP 派发；本报告为唯一证据）
- 分支：005-neutral-minimal-ui ｜ 起始 HEAD：62e5f45（B6 派发提交；工作树干净，除 `.qoder/repowiki` 主机临时目录）｜ 代码提交 HEAD：07db9a7 ｜ 本报告 + skill-runs 随紧随其后的状态提交入库
- 本批任务子集：T026, T027, T028, T029, T030（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外任务 T031–T040 未触碰：是）

## 变更与提交

- commit 哈希：`07db9a7`（代码/测试/截图/tasks 勾选）；报告与 skill-runs 见后续状态提交
- 变更文件清单（18 files，+1025/−47）：
  - `apps/desktop/src/renderer/sessions/scratch-mode.ts`（新增）— `scratchDisplayTitle`/`buildScratchSwitcherItems`/`filterScratchSessions`/时间戳格式（PII 规则：不含路径）
  - `apps/desktop/src/renderer/sessions/WorkspaceSwitcher.tsx`（修改）— 临时空间分组（标题/兜底、选中、可移除、无路径展示）；真实列表行为不变
  - `apps/desktop/src/renderer/sessions/session-actions.ts`（修改）— `selectScratchWorkspace`（setActive + 打开最新非归档会话/持久化）
  - `apps/desktop/src/renderer/sessions/useScratchSessions.ts`（修改）— `archived` 透传（已归档视图每目录取最新）
  - `apps/desktop/src/renderer/sessions/__tests__/{workspace-switcher,session-sidebar-scratch,scratch-lifecycle}.test.tsx`（新增，4+5+8 用例）
  - `apps/desktop/src/renderer/sessions/__tests__/use-scratch-sessions.test.tsx`（修改，+1）
  - `apps/desktop/src/renderer/App.tsx`（修改）— scratch 合并/过滤、归档、搜索分流、切换器条目、选中/移除/失效回主页、聚合失败提示、移除后重置
  - `apps/desktop/src/renderer/home/home-send.ts`（修改）— **修正 B3 偏差**：主页发送始终为新会话创建独立 scratch（一会话一目录，FR-040(a)）
  - `apps/desktop/src/renderer/home/__tests__/home-send.test.tsx`（修改）— 对应用例按 FR-040(a) 更新（非削弱）
  - `apps/desktop/src/renderer/i18n/zh-CN.ts`（修改）— scratch 不可用计数/选择失败文案
  - `apps/desktop/src/renderer/styles.css`（修改）— 临时空间分组标题/选中 pill 样式
  - `apps/desktop/src/main/ipc/__tests__/workspace.test.ts`（修改，+1）— getState scratch 透传与 scratch 路径委托
  - `apps/desktop/tests/integration/workspace-session.test.ts`（修改，+4）— 真实服务 scratch 边界（缺失文件/旧 ui-state 回退、create/getState、remove 仅索引、越界丢弃）
  - `apps/desktop/e2e/neutral-ui.spec.ts`（修改）— US4 段（两 scratch 聚合/切换器标题/移除重建/重启/真实目录分离）+ 截图
  - `.sdd/features/005-neutral-minimal-ui/acceptance/screenshots/scratch-recent-1280.png`（新增，1280×800）
  - `specs/005-neutral-minimal-ui/tasks.md`（修改）— 仅勾选 T026–T030

## 验证（档位必须标注）

- 档位：**L0 全量 + L1 全量 + L2 定向（简报选择集）+ E2E 定向（neutral-ui US1|US4、us7）**；未跑全套 E2E
- L0：`npm run typecheck` PASS；`npm run lint` PASS（0 error）
- L1：`npm run test:unit` → **923/923**（desktop 836/836，92 files；shared 87/87，6 files）。baseline 904 → +19（workspace-switcher 4、session-sidebar-scratch 5、scratch-lifecycle 8、use-scratch +1、ipc workspace +1）
- L2：`cd apps/desktop && npx vitest run --config vitest.integration.config.ts tests/integration/ipc-contract.test.ts tests/integration/workspace-session.test.ts` → **13/13**（ipc-contract 7 + workspace-session 6，含 4 个新 scratch 边界用例与真实 opencode 引擎会话命令）
- E2E（真实 Electron + 真实引擎、隔离 userData/XDG；运行前 `npm run build -w @riccon/desktop`）：
  - `neutral-ui.spec.ts --grep "US1|US4"` → **2/2 ×2 连续通过**（16.8s / 17.1s）；US4 修复后共 3 次连续通过（含截图尺寸修正）
  - `us7-ui-ux.spec.ts` → **1/1 ×2**（17.3s / 22.4s）
  - 截图：scratch-recent-1280 **1280×800**、`scale:'css'`；内容含「最近」两条（乙/甲）与切换器「临时空间」两条标题；面包屑「临时工作空间 / 临时会话乙」；无用户名/home/邮箱/绝对路径 → PII PASS
  - us7 写入的 002 acceptance 截图已 `git restore` → **0 diff**；004 acceptance 未触碰
- flake / 缺陷结论（均确定性，修复后连续绿）：
  1. US4 第一次：切换器临时空间条目 1（期望 2）——根因是 B3 的「主页发送复用活动 scratch」，第二会话写入同一目录（违反 FR-040(a) 一会话一目录）。修复 home-send：未选真实目录时始终 `createScratch()`；更新 B3 对应单测（断言按规格修正，非削弱）。
  2. US4 截图 1266×737：重启后的窗口未设置 1280×800。修复：relaunch 后 `resizeWindow(currentApp, second, 1280, 800)` 再截图。
  3. 其余无失败；最终 US4 3 连绿、US1 2 连绿、us7 2 连绿。
- 残留清理：E2E 临时 workspace/XDG/mock server 由 fixtures teardown；002 截图恢复；无容器/卷 → 是

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement（每批重新调用）
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 01:28｜args 摘要：`feature=specs/005-neutral-minimal-ui; scope=T026–T030（受限：T031–T040 不做）；checklists 53/53 + 16/16；L1 全量 + L2 {ipc-contract,workspace-session} + E2E {neutral-ui US1|US4, us7}；禁止全套 E2E`
- 通道：`Skill工具`；降级：无（Skill 工具正常，无宿主故障）
- skill-runs 记录：`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 第 18 行（builder B6 行）
- hook 检查：`.specify/extensions.yml` `hooks: {}` → hooks no-op
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks` → FEATURE_DIR=specs/005-neutral-minimal-ui；checklist：ui-refactor 53/53、requirements 16/16

## Deviations（均记录、均非削弱）

- **D1（修正 B3 行为，规格对齐）**：主页发送路径不再复用活动 scratch；未选真实目录时**始终创建新 scratch 目录**（FR-040(a)「scratchId 与 sessionId 一一映射」）。已存在的临时空间仅通过切换器主动选中复用其会话。B3 `home-send` 对应用例同步更新（目标随规格修正，非削弱）。
- **D2（hook 扩展）**：`useScratchSessions` 增加 `archived` 选项并透传 `listSessions({archived:true})`（T027 已归档视图；每目录仍取最新一条，符合 data-model §2.1）。
- **D3（scratch 搜索/归档分流）**：scratch 模式搜索按标题本地过滤（保持聚合顺序）；已归档视图由引擎过滤后聚合；真实目录保持 002 引擎搜索（App 搜索 effect 在 scratch 模式跳过）。
- **D4（PII）**：切换器 scratch 条目仅展示标题/时间戳兜底；DOM 不写入 `data-*` 路径或 `title=路径`（真实工作空间条目保留 002 的 `title=path` 行为）；上下文「来源」沿用 T019 `临时工作空间`。
- **D5（目录缺失处理）**：按 T028 允许的「renderer 侧跳过 + 提示」最小方案：聚合 `failedCount>0` 时一次性 warning（`N 个临时空间暂不可用，已跳过`）；切换器选中失效目录 → `selectScratchWorkspace` 抛 RError → 回主页 + `selectFailed` 提示；main `getState` 未增加 stat（与 B2 D1 一致）。
- **D6（移除/重建）**：移除仅 `workspaces:remove`（索引 + activeSession；不删目录）；下次发送创建**新目录**（不恢复旧目录）。
- **D7（E2E 结构）**：US4 通过重启两次切换主页以创建第二个 scratch（当前 UI 无显式「回主页」入口）；重启后显式 resize 1280×800 再截图；真实目录分离在第三实例验证。
- **D8（遗留数据）**：B3 期间可能已在同一 scratch 目录产生多个会话的历史数据——聚合每目录仅取最新；新行为不再产生此类数据。侧栏当前目录 store 并集仍可能显示同目录多条（仅遗留数据场景）。

## 问题与风险

- 未决问题：无
- 规格疑点：无
- 风险：① 「回主页」无显式入口（仅启动/移除当前 scratch 时出现），US4 E2E 用重启绕行；是否新增入口属产品决策（未在 005 任务中定义）；② 遗留同目录多会话数据（D8）；③ T031+ 设置模态/入口未涉及；④ `.qoder/repowiki` 主机临时目录仍未入库（非本批产物）

## 边界自检

- 事实源（.sdd）未修改：是（仅 skill-runs 追加、本报告新增、005 acceptance 截图按 T029 入库）｜ spec/plan/research/data-model/contracts 未修改：是 ｜ constitution 未修改：是
- 聊天/权限/文件/模型契约未变：是（仅 renderer 编排 + 既有 workspace 通道）
- 本批外任务未触碰：是（tasks.md 仅 T026–T030 勾选）
- 发现他人未提交改动：仅 `.qoder/repowiki/knowledge/.zh.tmp-*` 主机临时目录（未代提交）；002 已恢复 0 diff
- 禁止动作：未 push、未跑全套 E2E、未建分支、未改 `.specify`/`.qoder/skills`

## 上下文状态

- 是否紧张/曾被压缩：否（单会话完成，无压缩）
- 建议：B7（T031–T035 US5 设置模态）可继续派发；本批无交接遗留
