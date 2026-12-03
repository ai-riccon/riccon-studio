# 批次报告：005-neutral-minimal-ui / builder / B10（converge-fix R2）

- 批次幂等号：005-B10（lead 派发号；简报明确以此为准）
- 执行会话：builder 子代理会话（lead 经 MCP 派发；本报告为唯一证据）
- 分支：005-neutral-minimal-ui ｜ 起始 HEAD：`a78430d`（简报给定；会话期间 lead 追加派发状态提交 `4f4f246`，仅 `.sdd/state` 2 文件，本批在其之上提交）｜ 代码提交 HEAD：`e6a193d`
- 本批任务子集：T048, T049, T050（与 tasks.md 勾选一一对应：是；勾选自检 50/50、0 未勾选）
- [X] 跳过语义确认：是（仅修复 converge R2 追加 3 项；未进入 R3/审计；未跑全套 E2E；本批外任务未触碰：是）

## 变更与提交

- commit 哈希：`e6a193d`（代码/测试/tasks 勾选，11 files +673/−13）；本报告与 skill-runs 追加行随紧随其后的状态提交入库
- 变更文件清单：
  - `apps/desktop/e2e/fixtures/contrast.ts`（新增）— T048 全量可见文本 AA 扫描助手（文本节点遍历、aria-hidden/禁用控件排除、alpha/opacity/背景合成、大字阈值；序列化排除选择器避免闭包丢失）
  - `apps/desktop/e2e/neutral-ui.spec.ts`（修改）— 新增 T048 扫描用例（主页/会话+上下文/设置/文件面板/预览）；T049 US4 真实目录激活后切换器标题断言；T050 T037/1024 工具栏无交叠 + `scrollWidth ≤ clientWidth` 断言；新增 `waitForUiSettle`
  - `apps/desktop/e2e/us7-ui-ux.spec.ts`（修改）— 同步全量 AA 扫描（新增断言，无削弱）
  - `apps/desktop/src/renderer/App.tsx`（修改）— T049 标题聚合与切换器会话源
  - `apps/desktop/src/renderer/sessions/scratch-mode.ts`（修改）— 新增 `mergeScratchSessionSources`（T049）
  - `apps/desktop/src/renderer/sessions/__tests__/scratch-lifecycle.test.tsx`（修改，+2 用例）— T049 混合来源/合并覆盖
  - `apps/desktop/src/renderer/sessions/MessageItem.tsx`（修改）— 消息用量文本 tertiary→secondary（T048）
  - `apps/desktop/src/renderer/models/ModelList.tsx`（修改）— 模型禁用原因提示 tertiary→secondary（T048，全量扫描口径）
  - `apps/desktop/src/renderer/theme/theme.ts`（修改）— `colorTextDescription`→secondary；Descriptions `labelColor`→secondary（T048）
  - `apps/desktop/src/renderer/styles.css`（修改）— 可读文本 tertiary→secondary 清单；状态文字 accent→accent-ink；warning 文字→warning-text；绿色 Tag/选中单选文字→accent-ink；T050 容器查询（≤560px 隐藏 hint + 工具栏换行）
  - `specs/005-neutral-minimal-ui/tasks.md`（修改）— 仅勾选 T048–T050（50/50）

## 修复内容与证据

### T048 全量可读文本 AA（SC-019/NFR-013）

- 可读文本统一 ≥4.5:1（小字）：`.ric-message__meta`/用户作者「你」/`--system`、`.ric-message__usage`、`.ric-message-status__role`、`.ric-reasoning__summary`、`.ric-tool__ellipsis`、`.ric-system-note__label`、`.ric-composer__queue-tag`、`.ric-attach__size`、`.ric-saved-permissions__time`、`.ric-permission__message`、`.ric-context__section-count`、`.ric-context__chip--muted`、`.ric-context__rail-label`、`.ric-workspaces__empty`、`.ric-chat-pane__idle`、`.ric-messages__older`、`.ric-chat-header__separator`、`.ric-file-preview__crumb-sep`、文件树/搜索 spinner；AntD `Typography.Text type="secondary"`（`colorTextDescription`）与 Descriptions label。
- 状态文字不靠低对比 accent/warning：`accent` 仅保留圆点/底色/焦点，文字用 `accent-ink`（白底 5.86:1）；warning 文字用 `--ric-warning-text`（白底 5.61:1）；AntD 预设绿 Tag（3.24:1）与选中单选文字（3.26:1）覆盖为 accent-ink。
- 新增 E2E「全量可见文本 AA 扫描」：home（无工作空间空态）/ chat+context（消息 meta、用量、工具省略号、上下文计数与空闲 chip）/ settings（Descriptions label、引擎状态 Tag、单选）/ files（树、预览头/状态栏/行号）；排除 aria-hidden 子树、禁用控件、sr-only；小字 <4.5 / 大字 <3.0 即失败。us7 同步执行同一扫描（真实 Electron 聊天态）。
- 结果：扫描 0 违规；真实 Electron 截图目视确认（本轮截图仅测试临时证据，已按简报恢复，最终由 auditor R3 重拍）。

### T049 scratch 切换器标题（FR-040(c)）

- `scratchTitleState` 改为「只要存在 scratch 索引且引擎就绪」即后台聚合（≤20 目录并行 `chat.listSessions`，归档视图单独聚合），与当前是否处于 scratch 模式无关；真实工作空间激活时同样取标题。
- 切换器会话源 = 后台聚合 ∪ renderer 当前已知 scratch 目录会话（同 id 以 store 覆盖）：新建/重命名后立即显示，无需等待下一次聚合；时间戳仅在目录无会话标题时兜底；不渲染路径。
- E2E US4 新增：切到真实工作空间后，切换器仍显示「临时会话乙/丙」标题且不含 userData 路径；新增/重命名后切换器标题同步。
- 单测 +2：混合真实目录会话不污染 scratch 标题；聚合与 store 合并（重命名覆盖、新建目录补入、真实目录会话排除）。

### T050 1024 文件面板 Composer 工具栏（NFR-014/FR-041(c)）

- `.ric-composer` 设为容器查询容器；`@container (max-width: 560px)`：工具栏允许换行、隐藏 `Enter 发送 · Shift+Enter 换行` 提示（T050 允许项），把空间留给模型/Agent 选择器与发送按钮；≥561px 维持原单行。
- T037/1024 新增断言：`.ric-composer__selectors` 的 `scrollWidth ≤ clientWidth + 1`，selectors/hint/actions 可见矩形无交叠；文件面板打开（聊天 440）通过。
- 1280/1920 无回归（neutral-ui 全量含 US2/US3/T039 通过）。

## 验证（档位必须标注）

- 档位：**L0 全量 + L1 全量 + L2 定向（`workspaces:*` 闭包）+ E2E 定向（neutral-ui 9 例 + us7 + us8；闭包补选 us1）+ 构建（E2E 前置）**；未跑全套 E2E、未跑 L3。
- L0：`npm run typecheck` PASS（desktop 3 tsconfig + shared）；`npm run lint` PASS（0 error）。
- L1：`npm run test:unit` → **941/941**（desktop 854/854，92 files；shared 87/87，6 files）。baseline 939 → **+2**（`scratch-lifecycle` +2，T049）。
- L2（定向，选择集来源：简报指定 + `.sdd/testing-standards.md` v1.6.0 `main/workspace/**`/`workspaces:*` 闭包）：
  - `cd apps/desktop && npx vitest run --config vitest.integration.config.ts tests/integration/ipc-contract.test.ts tests/integration/workspace-session.test.ts` → **13/13 PASS**。
- 构建（E2E 前置）：`npm run build -w @riccon/desktop` PASS（electron-vite 三进程产物）。
- E2E（真实 Electron + 真实 opencode 引擎 v2.4.3 + 隔离 userData/XDG；mock 仅作模型后端）：
  - `npx playwright test --config e2e/playwright.config.ts neutral-ui.spec.ts` → **9/9 PASS**（50.3s；US2/US1/US3/US4/US5/T048/T037/T038/T039）。
  - 闭包补选（依据：`App.tsx` 会话/工作空间编排影响 us1 重启；testing-standards `renderer/settings/** → us8`）：`us7-ui-ux.spec.ts us8-models-usage.spec.ts us1-workspace-sessions.spec.ts` → **12/12 PASS**（1.4m；us1 2 + us7 1 + us8 9）。
  - T048 稳定性：修复测试等待后连续 **3/3 PASS**（6.4s/5.9s/5.8s）；全量 neutral-ui 与 us7 扫描均 0 违规。
- 新增测试明细：
  - L1：`sessions/__tests__/scratch-lifecycle.test.tsx` +2（14 total）。
  - E2E：`neutral-ui.spec.ts` 新增 T048 用例（+1，neutral-ui 8→9）；T037 增加 T050 工具栏断言；US4 增加 T049 真实目录标题断言；`us7-ui-ux.spec.ts` 增加全量 AA 扫描断言。均为新增/强化，无既有断言削弱或删除。
- flake 复跑：
  - T048 初次运行暴露测试时序 flake：AntD Select 重新启用时 `.ant-select-selection-item` 颜色处于过渡中（`rgba(...,0.525)`，比例 3.98），非静态设计违规。新增 `waitForUiSettle`（连续 3 次 50ms 无 running 动画后再扫描）+ 模态透明度稳定采样；修复后 T048 连续 3/3 绿、全量 neutral-ui 绿。判定：测试时序问题，无产品缺陷。
  - US4 首轮失败为 T049 实现缺口（聚合先于新会话创建，乙标题暂缺），已用 store 合并修复；修复后 US4 及全量 neutral-ui 均通过（非 flake）。
  - 其余用例首跑即绿，无重试放行。
- 残留清理：
  - us7 写入 002 acceptance 截图 → `git restore` 已恢复；neutral-ui 重写 005 截图/`performance.json` → `git restore` 已恢复 HEAD；us8 生成 003 新截图/`performance.json` → 新截图移至仓库外 `%TEMP%/riccon-b10-003-evidence`、`performance.json` 已恢复；工作树 0 验收基线改动。
  - 测试引擎进程：当前系统 OpenCode 进程均为用户自装（12-01/12-02 启动，命令行不含 `riccon-e2e-`），本批无遗留测试引擎/端口；临时 userData/XDG 由 fixture 清理。
- 反测试作弊自检（R-SEC-01）：无削弱/删除/跳过既有用例；无空断言；新增断言验证真实行为（扫描遍历可见文本、布局矩形、引擎标题动态读取）；无硬编码易腐化事实。

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement（每批重新调用）
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 03:24｜args 摘要：`feature=specs/005-neutral-minimal-ui; batch=005-B10; scope=T048–T050（受限：仅执行本批 3 项未勾选任务；[X] 视为已完成；不得执行本批外任务；checklist 未勾选即停止）；inputs=spec/plan/data-model/contracts/ui-contract + converge-report R2 + probe4/probe5`
- 通道：`Skill工具`；降级：无（Skill 工具正常，无宿主故障）
- 每批重新调用确认：是（本批开工即真实调用 Skill 工具，未以「已加载/已读 SKILL.md」替代）
- skill-runs 记录：`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 末尾 builder B10 行
- hook 检查：`.specify/extensions.yml` `hooks: {}` → before/after implement 均 hooks no-op
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireSpec -RequireTasks -IncludeTasks` → `FEATURE_DIR=...\specs\005-neutral-minimal-ui`，AVAILABLE_DOCS 完整；checklist：ui-refactor **53/53**、requirements **16/16**（全勾选，未触发停止门）

## Deviations（均记录、均非削弱）

- **D1（截图重拍延后，按简报）**：T048/T050 任务文本提及重拍 `chat-1280`/`chat-context-1280`/`settings-1280`/`files-*`；lead 简报明确「不要求本轮重拍最终截图（auditor R3 重拍）」。E2E 运行产生的 005/002/003 验收副作用已全部恢复/移出仓库。
- **D2（T048 测试稳定性）**：新增 `waitForUiSettle`（等待动画/过渡结束）与 Modal 透明度稳定采样；仅测试等待逻辑，不改变扫描阈值与产品样式；修复后 3 连绿。
- **D3（T049 实现形态）**：除后台聚合外，切换器会话源额外合并 renderer 已知 scratch 会话（`mergeScratchSessionSources`），保证新建/重命名即时可见；未新增 IPC/契约，仍 ≤20 目录并行且不展示路径。
- **D4（AA 修复范围扩大）**：全量扫描发现并在报告清单之外修复：AntD Descriptions label（2.9:1）、预设绿 Tag（3.24:1）、选中 Radio.Button 文字（3.26:1）、状态 accent 文字（3.39:1）、warning 文字（4.49:1）、模型禁用原因提示；均属 T048「所有承载可读信息文本」范围。
- **D5（E2E 规模）**：T048 要求新增扫描用例，neutral-ui 由 8 例增至 9 例；闭包补选 us1（2 例）用于 App 编排回归；均为受影响定向 spec，未跑全套。
- **D6（测试副作用恢复）**：见「残留清理」；002/005 acceptance 恢复 HEAD，003 新截图移至仓库外。

## 问题与风险

- 未决问题：无
- 规格疑点：无（3 项修复与 converge-report R2、FR-040(c)、SC-019/NFR-013/014、FR-041(c) 一致；未改事实源/契约）
- 风险：
  1. 存在 scratch 索引时（即使真实工作空间激活）会后台发起 ≤20 个 `listSessions`（T049 允许的标题来源）；单条失败在 scratch 模式按原逻辑提示，真实模式静默跳过。
  2. 绿色 AntD Tag/选中单选文字改为 accent-ink，与 AntD 预设色略有视觉差异（为 AA 合规）；auditor R3 视觉评审时请知悉。
  3. T050 依赖 Chromium 容器查询（Electron 45 实测通过）；<560px 隐藏按键提示属 T050 允许的取舍。
  4. `.qoder/repowiki` 主机临时目录仍未跟踪（非本批产物，未代提交）。

## 边界自检

- 事实源（`.sdd/requirements.md`/`architecture.md`/`adr/`/`testing-standards.md`/`lessons.md`）未修改：是 ｜ spec.md 未修改：是 ｜ plan.md/research.md/data-model.md/contracts 未修改：是 ｜ assessment.md：不适用 ｜ constitution 未修改：是
- 仅写允许范围：T048–T050 源/测试、tasks.md 勾选、`.sdd/state/batches/…/B10` 报告、`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 追加/回填行；005/002/003 验收基线未入库改动
- 本批外任务未触碰：是
- 发现他人在工作区的未提交改动：无（仅 `.qoder/repowiki` 主机临时目录，未代提交）
- 禁止动作：未 push、未建分支、未跑全套 E2E、未执行 converge/审计、未改 `.specify`/`.qoder/skills`

## 上下文状态

- 是否紧张/曾被压缩：否（单会话完成，无压缩记录）
- 建议：lead 核验后接续 auditor converge R3（复核 T048–T050 并重拍最终验收截图）
