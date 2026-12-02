# 批次报告：005-neutral-minimal-ui / builder / B3

- 批次幂等号：005-B3（lead 派发号；简报明确以此为准）
- 执行会话：builder 子代理会话（lead 经 MCP 派发；本报告为唯一证据）
- 分支：005-neutral-minimal-ui ｜ 起始 HEAD：9df9533（B3 派发提交；工作树干净）｜ 代码提交 HEAD：43fb54e ｜ 本报告 + skill-runs 随紧随其后的状态提交入库
- 本批任务子集：T011, T012, T013, T014, T015（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外任务 T016–T040 未触碰：是）

## 变更与提交

- commit 哈希：`43fb54e`（代码/测试/截图/tasks 勾选）；报告与 skill-runs 见后续状态提交
- 变更文件清单（15 files，+1198/−52）：
  - `apps/desktop/src/renderer/home/HomeView.tsx`（新增）— 问候/副标题/四卡/居中 Composer；建议卡填标题并聚焦；引擎未就绪/无模型/附件禁用状态
  - `apps/desktop/src/renderer/home/home-send.ts`（新增）— 主页发送纯编排（真实目录/复用 scratch/新建 scratch → createSession → sendPrompt）
  - `apps/desktop/src/renderer/home/__tests__/home-view.test.tsx`（新增，8 用例）
  - `apps/desktop/src/renderer/home/__tests__/home-send.test.tsx`（新增，7 用例）
  - `apps/desktop/src/renderer/App.tsx`（修改）— 主页装配、模型目录/默认模型、主页发送、scratch 会话聚合并集、选择 scratch 会话 setActive+setActiveSession+打开；修复启动恢复 effect 误清空选择
  - `apps/desktop/src/renderer/sessions/Composer.tsx`（修改）— 受控草稿/聚焦令牌/附件禁用 tooltip/`canSend`；`data-testid` send/stop
  - `apps/desktop/src/renderer/sessions/session-actions.ts`（修改）— `WorkspaceSessionApi` 增 `createScratch` 类型面（复用既有通道）
  - `apps/desktop/src/renderer/sessions/__tests__/session-actions.test.tsx`（修改）— fake API 补 createScratch（无行为改动断言）
  - `apps/desktop/src/renderer/i18n/zh-CN.ts`（修改）— 主页引擎/附件/模型引导文案
  - `apps/desktop/src/renderer/app-shell/AppShell.tsx`（修改）— `isHome` 主页上下文默认 40 轨（UI contract §2）
  - `apps/desktop/src/renderer/app-shell/__tests__/app-shell.test.ts`（修改）— 壳层样式断言 + 主页 40 轨（+1 用例）
  - `apps/desktop/src/renderer/styles.css`（修改）— 52px 顶栏/发丝线/侧栏品牌头与底部/主页与 Composer 骨架样式；移除顶栏品牌/副标题残留
  - `apps/desktop/e2e/neutral-ui.spec.ts`（新增）— US1：启动主页/四卡/填标题聚焦/发送建 scratch 会话/重启仍主页可打开
  - `.sdd/features/005-neutral-minimal-ui/acceptance/screenshots/home-1280.png`（新增）— 1280×800，`scale:'css'`，无 PII
  - `specs/005-neutral-minimal-ui/tasks.md`（修改）— 仅勾选 T011–T015

## 验证（档位必须标注）

- 档位：**L0 全量 + L1 全量 + E2E 定向（neutral-ui US1 + us7）**；未跑全套 E2E
- L0：
  - `npm run typecheck` → PASS（desktop tsconfig ×3 + shared）
  - `npm run lint` → PASS（0 error）
- L1：`npm run test:unit` → **900/900**（desktop 813/813，89 files；shared 87/87，6 files）。baseline 884 → +16 新用例
- E2E（真实 Electron + 真实引擎、隔离 userData/XDG；运行前 `npm run build -w @riccon/desktop`）：
  - `npx playwright test --config e2e/playwright.config.ts e2e/neutral-ui.spec.ts --grep "US1"` → **1/1，最终代码连续 2 次通过**（5.0s / 5.0s）
  - `npx playwright test --config e2e/playwright.config.ts e2e/us7-ui-ux.spec.ts` → **1/1 ×2 连续通过**（22.5s / 22.4s；本批未改 us7，样式/选择器无回归）
  - 截图：`home-1280.png` IHDR 1280×800；目视无用户名/home 路径/邮箱（无 PII）。us7 覆盖的 `.sdd/features/002-workspace-chat-core/acceptance/` 已 `git restore` → **0 diff**
- 新增测试明细（+16）：
  - `home-view.test.tsx`：+8（结构/四卡/chip/引擎未就绪/无模型引导/附件 tooltip/卡可填/helpers）
  - `home-send.test.tsx`：+7（真实目录/复用 scratch/新建 scratch/失效路径重建/创建失败/建会话与发送失败/空文本与未接受）
  - `app-shell.test.ts`：+1（主页上下文默认 40 轨）
- flake / 缺陷结论（本批 E2E 多次失败均为确定性原因，已修复）：
  1. US1 首次失败：`message-item` 同时匹配 user/assistant（mock 默认回显用户文本）→ 改为按 `data-role` 定位；同时发现引擎自动命名请求会消费 mock 脚本队列 → 断言改用 mock 默认回显。
  2. US1 第二次失败：**真实产品缺陷**——B2 的「启动列表恢复」effect 在首个 scratch 激活（workspacePath null→scratch）时再次执行并 `setActiveSessionID(null)`，发送后 ChatPane 立即被主页替换。修复：该 effect 标记为启动一次性（`workspaceState` 就绪即完成，无活动空间也标记），不再清除用户选择。修复后连续 2 次绿（最终代码）。
  3. us7 无失败（1/1 ×2）。
- 残留清理：E2E 临时 workspace/XDG/userData 由 fixtures teardown；mock server 关闭；002 截图已恢复；无容器/卷 → 是

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement（每批重新调用，未复用 B2 上下文）
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 00:29｜args 摘要：`feature=specs/005-neutral-minimal-ui; scope=T011–T015（受限：T016–T040 不做）；checklists 53/53 + 16/16；L1 全量 + E2E {neutral-ui US1, us7}；禁止全套 E2E`
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 降级（如有）：无（Skill 工具正常，无宿主故障）
- skill-runs 记录：`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 第 15 行（builder B3 行）
- hook 检查：`.specify/extensions.yml` `hooks: {}` → hooks no-op
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks` → FEATURE_DIR=specs/005-neutral-minimal-ui；checklist：ui-refactor 53/53、requirements 16/16

## Deviations（均记录、均非削弱）

- **D1（T011 交互测试口径）**：点击建议卡「填标题 + 聚焦」在 node SSR 单测中无法驱动事件（项目无 jsdom/testing-library）；单元测试覆盖结构/状态/helper，真实点击与焦点由 T014 E2E 断言（`toHaveValue` + activeElement aria-label）。非削弱（新增 E2E 覆盖同一行为）。
- **D2（T012 编排抽取）**：主页发送逻辑抽为 `home/home-send.ts` 纯函数（注入 createScratch/createSession/sendPrompt），App 调用；满足任务单测要求且不新增 IPC/契约。`WorkspaceSessionApi` 仅补 `createScratch` 类型面（T007 已存在通道）。
- **D3（T012 scratch 侧栏口径）**：scratch 模式侧栏 = `useScratchSessions` 聚合 ∪ 当前活动 scratch 目录 store 会话（保证发送后即时可见、无需等待聚合刷新）；搜索/已归档筛选仍作用于真实目录 store，scratch 模式搜索语义归 T027（US4）。
- **D4（T013 Composer 扩展）**：新增可选 props（`value/onChange/focusToken/attachmentsDisabledReason/canSend`），ChatPane 既有用法不受影响；发送禁用条件叠加 `canSend`。附件禁用用原生 `title` tooltip（包裹 disabled 控件）。
- **D5（T015 主页上下文默认态）**：AppShell 新增 `isHome` → 主页上下文默认 40 轨（UI contract §2/FR-037(f)），手动展开仍生效；属壳层默认行为，非 T016+ 组件重样式。
- **D6（T015 主页样式）**：主页/建议卡/Composer 骨架样式随 T011 交付一并落入 styles.css（否则 T014 截图不可评估）；T016–T020 的组件视觉细化未做。
- **D7（T014 断言口径）**：mock 默认回显（`echo: <用户文本>`）作为助手消息断言依据；mock 脚本队列可能被引擎自动命名请求消费，不在本用例使用队列脚本。
- **D8（启动恢复缺陷修复）**：App.tsx 启动列表恢复 effect 的语义修正（见验证 §flake 2），属 T009/B2 引入缺陷的本批修复，附 E2E 证据；无既有断言削弱。

## 问题与风险

- 未决问题：无
- 规格疑点：无
- 风险：① ContextPanel「来源」在 scratch 会话下仍显示绝对路径（含用户名）——FR-040(f)/T019 范围，验收截图前必须修复（本批 home-1280 截图不含会话来源，无 PII）；② scratch 模式搜索/已归档筛选语义待 T027；③ HomeView 模型 chip 在设置默认模型变更后依赖 `models:invalidate` 刷新（settings 更新无专用事件），T031/T035 验收时确认；④ ChatHeader 组件仍无引用（T020 去留）

## 边界自检

- 事实源（.sdd）未修改：是（仅 skill-runs 追加、本报告新增、acceptance 截图按 T014 入库）｜ spec/plan/research/data-model/contracts 未修改：是 ｜ constitution 未修改：是
- 聊天/权限/文件/模型契约未变：是（仅 renderer 复用既有通道；`WorkspaceSessionApi` 为类型面补充）
- 本批外任务未触碰：是（tasks.md 仅 T011–T015 勾选）
- 发现他人未提交改动：无；E2E 对 002 截图的副作用已恢复（0 diff）
- 禁止动作：未 push、未跑全套 E2E、未建分支、未改 `.specify`/`.qoder/skills`

## 上下文状态

- 是否紧张/曾被压缩：否（单会话完成，无压缩）
- 建议：B4（T016–T020 US2 组件视觉）可继续派发；本批无交接遗留
