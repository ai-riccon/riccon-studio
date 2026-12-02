# 批次报告：005-neutral-minimal-ui / builder / B4

- 批次幂等号：005-B4（lead 派发号；简报明确以此为准）
- 执行会话：builder 子代理会话（lead 经 MCP 派发；本报告为唯一证据）
- 分支：005-neutral-minimal-ui ｜ 起始 HEAD：898ce54（B4 派发提交；工作树干净）｜ 代码提交 HEAD：3b15126 ｜ 本报告 + skill-runs 随紧随其后的状态提交入库
- 本批任务子集：T016, T017, T018, T019, T020, T041（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外任务 T021–T040 未触碰：是）

## 变更与提交

- commit 哈希：`3b15126`（代码/测试/截图/tasks 勾选）；报告与 skill-runs 见后续状态提交
- 变更文件清单（21 files，+953/−417）：
  - `apps/desktop/src/renderer/app-shell/AppShell.tsx`（修改）— T041：侧栏全高 + 主区列（顶栏不横跨侧栏）；品牌 R mark + Riccon Studio
  - `apps/desktop/src/renderer/app-shell/__tests__/app-shell.test.ts`（修改）— 结构/样式钩子断言（+1 用例）
  - `apps/desktop/src/renderer/i18n/zh-CN.ts`（修改）— 主页副标题与四卡描述对齐 A-home
  - `apps/desktop/src/renderer/home/HomeView.tsx`（修改）— canSend 修正（目录重拉不阻塞发送）
  - `apps/desktop/src/renderer/sessions/SessionSidebar.tsx`（修改）— 新会话行/分组脉冲/样式钩子；移除旧「会话」标题行
  - `apps/desktop/src/renderer/sessions/SessionItem.tsx`（修改）— 运行/重试脉冲点
  - `apps/desktop/src/renderer/sessions/Composer.tsx`（修改）— 流式态仅停止（发送隐藏）；排队/插话保留
  - `apps/desktop/src/renderer/permissions/PermissionCard.tsx`（修改）— 三决策主次与原型顺序（拒绝/总是允许/允许一次）
  - `apps/desktop/src/renderer/context-panel/ContextPanel.tsx`（修改）— 状态 chip；scratch 来源显示「临时工作空间」（FR-040(f)）
  - `apps/desktop/src/renderer/App.tsx`（修改）— 传递 scratchWorkspace 到上下文面板
  - `apps/desktop/src/renderer/styles.css`（修改）— T016–T019/T041 方案 A 组件样式（侧栏/消息/权限/工具/空态/Composer/上下文/主页框架）
  - `apps/desktop/src/renderer/sessions/ChatHeader.tsx`（删除）— 无引用组件清理（T020 决策）
  - `apps/desktop/src/renderer/sessions/__tests__/chat-header.test.tsx`（删除）— 随组件删除
  - `apps/desktop/src/renderer/sessions/__tests__/visual.test.tsx`（修改）— 移除 ChatHeader 分组；+运行脉冲/仅停止断言
  - `apps/desktop/src/renderer/sessions/__tests__/composer.test.tsx`（修改）— busy 仅 stop 断言（非削弱：新增隐藏发送断言）
  - `apps/desktop/src/renderer/context-panel/__tests__/context-panel.test.tsx`（修改）— scratch 来源 PII 测试（+1 用例）
  - `apps/desktop/e2e/neutral-ui.spec.ts`（修改）— 新增 US2 段（新建会话→工具/权限→流式 Composer）；chat-1280 截图
  - `apps/desktop/e2e/us7-ui-ux.spec.ts`（修改）— T041 Tab 顺序/对比度选择器（非削弱声明）
  - `.sdd/features/005-neutral-minimal-ui/acceptance/screenshots/home-1280.png`（修改，1280×800）
  - `.sdd/features/005-neutral-minimal-ui/acceptance/screenshots/chat-1280.png`（新增，1280×800）
  - `specs/005-neutral-minimal-ui/tasks.md`（修改）— 仅勾选 T016–T020/T041

## 验证（档位必须标注）

- 档位：**L0 全量 + L1 全量 + E2E 定向（neutral-ui US1|US2 + us7）**；未跑全套 E2E
- L0：`npm run typecheck` PASS（desktop×3 + shared）；`npm run lint` PASS（0 error）
- L1：`npm run test:unit` → **895/895**（desktop 808/808，88 files；shared 87/87，6 files）。baseline 900 → 净 −5（ChatHeader 组件/测试清理 −5、ChatHeader 视觉分组 −3；新增仅停止 +1、T041 结构 +1、上下文 scratch +1）
- E2E（真实 Electron + 真实引擎、隔离 userData/XDG；运行前 `npm run build -w @riccon/desktop`）：
  - `e2e/neutral-ui.spec.ts --grep "US1|US2"` → **2/2 ×2 连续通过**（9.6s / 9.3s；US2 4.0/3.8s，US1 5.1/5.0s）
  - `e2e/us7-ui-ux.spec.ts` → **1/1**（21.9s；T041 后 Tab/焦点/对比度通过）
  - 截图：home-1280 / chat-1280 IHDR **1280×800**、`scale:'css'`；目视无用户名/home 路径/邮箱/绝对路径（chat 截图前收起上下文面板；工作空间名截断显示）→ PII PASS
  - us7 写入的 002 acceptance 截图已 `git restore` → **0 diff**
- E2E 失败与修复（确定性，非 flake；修复后连续 2 次绿）：
  1. US2 第一次：Enter 被静默忽略——模型目录 `models:invalidate` 重拉期间 `modelsLoading=true` 致 canSend 瞬时 false。修复：canSend 仅依赖「引擎就绪 && 有启用模型」。
  2. US2 第二次：引擎自动命名请求消费 mock 脚本队列（无工具调用）。修复：先显式新建会话（带标题）再发送，避开标题生成竞态。
  3. US2 第三次：工具活动折叠后 `[data-part=tool]` 内容在 Playwright 判定为 hidden。修复：断言折叠摘要「已处理 · 1 个工具活动」+ 工具卡 count。
  4. us7 第一次：T041 DOM 顺序（侧栏在先）后 Tab 顺序变化 → 更新为「收起侧栏 → 新建会话 → 循环至面板开关」。
  5. us7 第二次：分组标题 tertiary 对比度 2.82:1（<AA）→ 改为 secondary（≈5.9:1），同步会话角标。
- 残留清理：E2E 临时 workspace/XDG/userData、mock server 由 fixtures teardown；002 截图已恢复；无容器/卷 → 是

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement（每批重新调用）
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 00:47｜args 摘要：`feature=specs/005-neutral-minimal-ui; scope=T016–T020+T041（受限：T021–T040 不做）；checklists 53/53 + 16/16；L1 全量 + E2E {neutral-ui US1|US2, us7}；禁止全套 E2E`
- 通道：`Skill工具`；降级：无（Skill 工具正常，无宿主故障）
- skill-runs 记录：`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 第 16 行（builder B4 行）
- hook 检查：`.specify/extensions.yml` `hooks: {}` → hooks no-op
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks` → FEATURE_DIR=specs/005-neutral-minimal-ui；checklist：ui-refactor 53/53、requirements 16/16

## Deviations（均记录、均非削弱）

- **D1（T020 ChatHeader 清理）**：组件自 T008 起无引用 → 删除 `ChatHeader.tsx` 与 `chat-header.test.tsx`，移除 visual.test 中对应分组；面包屑/状态由 `WorkbenchTopbar` 承载。`formatElapsed`/`workspaceLabel` 无其他引用随组件删除；**运行计时展示暂缺**（WorkbenchTopbar 预留 `elapsedLabel` 属性），需在后续视觉/可访问性任务补回。属死代码清理，非削弱（E2E 覆盖可见状态）。
- **D2（T016 侧栏结构调整）**：移除旧「会话」标题行，改为原型布局（新会话行 → 搜索 → 分组标签）；us7 对比度探针由 `.ric-sidebar__title` 改为 `.ric-sessions__group-title`（语义相同，AA 已验证）。
- **D3（T016 对比度提升）**：分组标题/会话角标由原型 tertiary 提升为 secondary（tertiary 在侧栏底 2.82:1 不满足 NFR-013/SC-019）；与原型存在轻微色阶偏差，理由为 AA。
- **D4（T018 停止按钮）**：停止按钮改为深色主操作（原 danger 红），与原型一致；发送禁用/隐藏逻辑与 queue/steer 保留不变。
- **D5（T017 权限三决策顺序）**：按原型调整为「拒绝（text danger）/总是允许（outline）/允许一次（primary）」；aria-label 与业务值（reject/always/once）不变。
- **D6（US2 E2E 口径）**：显式新建会话（带标题）规避引擎自动命名请求消费 mock 脚本；工具完成断言使用折叠摘要（details 折叠态内容 Playwright 视为 hidden）。
- **D7（T013 回归修正）**：HomeView `canSend` 不再受 `modelsLoading` 门控（仅影响加载态可用性判断，不含模型时仍禁用并显示引导）。
- **D8（us7 更新）**：Tab 顺序/对比度选择器按 T041 更新；焦点环断言维持「非 none 且 ≥2px」（非削弱）。
- **D9（主页面包屑）**：无工作空间时顶栏面包屑显示「工作空间」占位（原型为 workspace/新会话；属 T042+ 视觉细节，未超范围）。

## 问题与风险

- 未决问题：无
- 规格疑点：无
- 风险：① 顶栏会话运行计时暂缺（ChatHeader 删除；`elapsedLabel` 待接线，T036/US2 验收前需补）；② 上下文面板对真实工作空间仍显示绝对路径（仅 scratch 已按 FR-040(f) 去 PII；真实路径属用户主动打开的目录，按现有 002 语义保留，T039 截图需排除）；③ 工具卡在截图时为「运行中」态（权限刚批准前的预期）；④ scratch 切换器分组（T026）与设置模态（T031）未涉及

## 边界自检

- 事实源（.sdd）未修改：是（仅 skill-runs 追加、本报告新增、acceptance 截图按 T020 入库）｜ spec/plan/research/data-model/contracts 未修改：是 ｜ constitution 未修改：是
- 聊天/权限/文件/模型契约未变：是（仅渲染层样式/DOM 呈现）
- 本批外任务未触碰：是（tasks.md 仅 T016–T020/T041 勾选）
- 发现他人未提交改动：无；E2E 对 002 截图的副作用已恢复（0 diff）
- 禁止动作：未 push、未跑全套 E2E、未建分支、未改 `.specify`/`.qoder/skills`

## 上下文状态

- 是否紧张/曾被压缩：否（单会话完成，无压缩）
- 建议：B5（T021–T025 US3 四栏/预览）可继续派发；本批无交接遗留
