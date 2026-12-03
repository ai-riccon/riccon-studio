# 批次报告：006-ux-debt-polish / builder / B2

- 批次幂等号：006-B2-20261203
- 执行会话：builder 会话（MCP 派发；委派源会话 9fb89c0d-7a37-48c3-b3f9-9b230a73210c）
- 分支：006-ux-debt-polish ｜ 起始 HEAD：802b304 ｜ 结束 HEAD：aa905e2（产品+测试+证据+tasks 提交）→ 6044f4f（本报告与 skill-runs 台账提交）
- 并发说明：批次期间 lead 提交 d3a3f60（B2 派发台账：.sdd/state/current.json、state-log.md）；builder 提交叠加其上（aa905e2^ = d3a3f60），未代提交他人改动
- 本批任务子集：T003, T006, T007, T008, T009（与 tasks.md 勾选一一对应：是；全部 9 任务已勾选）
- [X] 跳过语义确认：是（本批外任务未触碰：是）

## 变更与提交

- commit 哈希：aa905e2（代码 + 测试 + fixture + tasks 勾选 + 验收证据）
- 变更文件清单：
  - apps/desktop/src/renderer/files/FilePreview.tsx（修改：header `title={meta.join(' · ') || undefined}`）
  - apps/desktop/src/renderer/files/__tests__/file-preview.test.tsx（修改：+2 用例）
  - apps/desktop/e2e/fixtures/files.ts（修改：`PNG_1X1_BYTES` → `PNG_32X32_BYTES`，32×32 不透明双色，注释同步）
  - apps/desktop/e2e/us8-models-usage.spec.ts（修改：T003 computed style/AA 断言块 + 新增 T009 证据用例 + css-scale 截图 helper）
  - apps/desktop/e2e/file-panel.spec.ts（修改：新增 T008/T009 用例；覆盖式文件树交互；006 证据 helper/目录）
  - specs/006-ux-debt-polish/tasks.md（勾选 T003/T006/T007/T008/T009）
  - .sdd/features/006-ux-debt-polish/acceptance/（新增：manifest.json、aa-contrast.json、preview-title.json、screenshots 5 张）
- 变更统计：14 文件 +495/−12（含二进制截图 5 张，合计 318.3 KB）

## 验证（档位必须标注）

- 档位：**L1 全量 + L2 闭包定向 + 定向 E2E（us8-models-usage / file-panel 受影响用例）**；未跑 L3、未跑全套 E2E
- L0：`npm run typecheck` → PASS（tsconfig.json + tsconfig.web.json + tsconfig.tests.json；e2e/** 纳入 tests 项目）；`npm run lint` → PASS（0 error）
- 构建（E2E 运行时前置）：`npm run build --workspace apps/desktop` → PASS（electron-vite：main 237.73 kB / preload 4.74 kB / renderer 3,114.35 kB）
- L1：`npm run test:unit` → shared **87/87** + desktop **873/873**（93 文件）= **960/960**（B1 基线 958；新增 2 = file-preview title 有/无）
- L2 闭包：`npx --workspace apps/desktop vitest run --config vitest.config.ts src/renderer/models src/renderer/files src/renderer/sessions` → **298/298**（32 文件；B1 基线 296 + 新增 2）。选择集来源：quickstart §2 + tasks B2 行 + testing-standards v1.7.0 闭包映射（renderer/files/** → 树/预览组件单测 + app-shell；renderer/models、renderer/sessions 同批基线）。L2 集成选择集为空（无 IPC/main/shared 变更，沿用 plan 结论）。
- 定向 E2E（真实 Electron + 真实引擎，隔离 XDG/userData/临时工作空间）：
  - us8：`npm run test:e2e --workspace apps/desktop -- us8-models-usage.spec.ts --grep "US3：会话内切换模型|006 T009"` → **2/2 passed**（7.5s + 6.2s；次轮复跑 2/2，14.5s）。覆盖：切换提示 computed style（display:flex / justify-content:center / 两侧线 2 条 height 1px / rgb(239,239,241) / flex-grow 1 / 文本 12px rgb(95,96,102) nowrap）+ AA；另 `collectTextContrastViolations` 全扫描 0 违规
  - file-panel：`--grep "006：1024 预览头"` → **1/1 passed**（3.2s；修正后连续 2 次通过 3.2s/3.2s）。覆盖：1024×768 文本预览 header title=`60 B · 修改于 YYYY-MM-DD HH:mm`（meta 视觉隐藏 `toBeHidden`）；图片预览 naturalWidth/Height=32×32、naturalWidth>0
  - 合计 **3/3**；未执行 003/004 历史截图用例（Polish/US1/US2/US5 截图代码不在 grep 集内）
- 新增测试明细：file-preview +2（header title 有/无）、us8 T003 断言块（9 项 computed style + 对比度 + 全扫描）、us8 T009 证据用例 1、file-panel T008/T009 用例 1
- 证据（T009）：`.sdd/features/006-ux-debt-polish/acceptance/` — screenshots 5 张（switch-notice-1280/1024、settings-models-1280、preview-header-1024、image-preview-32x32-1024），全部 `scale:'css'`、宽 ≤1280、合计 318.3 KB（预算 ≤100 张/≤20MB）；`aa-contrast.json`（两视口 textRatio=**6.27:1**，pass=true）；`preview-title.json`（title 原文 + naturalWidth/Height=32）；`manifest.json`（尺寸/sha256/PII 声明）
- T009 历史证据零改动：`git diff --name-only 802b304..HEAD -- .sdd/features/003-model-and-usage .sdd/features/004-workspace-file-panel` → **0 行**；工作区同路径 `git status` 无变更
- flake/复跑记录：
  1. file-panel 目标用例首跑失败（click image.png 等待超时）→ 根因：1024 预览态文件树为覆盖层（topbar「切换文件树」+`file-tree-overlay`），测试交互路径错误（非产品缺陷）；修正后连续 2 次通过。
  2. 首次证据采集为 DPR=1.5 物理像素（1536/1920 宽，违反 ≤1280 预算）→ helper 改 `scale:'css'` 后重采，最终尺寸 1280×800 / 1024×768；首采文件被覆盖、未入库。
  3. us8 连续 2 次 2/2 通过 → 无 flake。
- 残留清理：无遗留引擎进程/端口（fixture teardown 终止临时 state 注册引擎）；临时工作空间/XDG 已清理；test-results/playwright-report 均被 .gitignore；无容器/卷残留

## 非削弱声明

- 既有断言全部保留：us8 US3 模型/Agent 切换与重启持久断言、file-panel US2 `naturalWidth>0` 及其他既有用例未改动；本批均为**追加**用例/断言块。
- 003/004 历史截图代码（us8 Polish、file-panel US1/US2/US5 的 screenshot 调用）未改动；定向 grep 执行不进入这些用例。
- fixture 1×1 → 32×32 为任务要求变更；既有 `naturalWidth>0` 断言保持，新增 `naturalWidth/Height===32` 为 fixture 尺寸契约（C6），非像素颜色断言。
- DPR 修正使用 Playwright `scale:'css'`（005 neutral-ui 已有先例），不改变产品行为。
- checklists 未触碰（requirements 16/16、ux-debt 32/32 保持）。
- Deviations：
  1. T009 证据采集落在两个既有 spec 内新增专用用例（us8 T009 / file-panel 006），未新建 spec 文件——依据 T003/T008 指定文件面，且避免全套 E2E。
  2. file-panel 目标用例在 1024 预览态改用覆盖式文件树切换图片（既有 005 布局契约），属测试内交互修正。
  3. 开工时 `.sdd/state/current.json` 曾显示 `M` 但 `git diff` 为空（stat 缓存），批次期间无内容变更、未触碰该文件。

## skill 执行证据

- 派发路径（简报给定）：MCP（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 17:05 左右（会话内记录）｜args 摘要：feature=specs/006-ux-debt-polish；scope=T003/T006/T007/T008/T009 ONLY（B2）；tasks [X] 视为已完成；禁触其它任务；inputs=plan/research/data-model/contracts/quickstart；约束=不改 IPC/main/shared、E2E 仅定向、禁 L3/全套
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（B2 开工重新经 Skill 工具真实调用，未沿用 B1）
- 降级（如有）：无（无宿主故障）
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks` → FEATURE_DIR=specs/006-ux-debt-polish；AVAILABLE_DOCS=[research.md, data-model.md, contracts/, quickstart.md, tasks.md]；SPECIFY_FEATURE_DIRECTORY 钉住 + NO_PERSIST=1
- skill-runs 记录：`.sdd/state/skill-runs/006-ux-debt-polish.md` 第 14 行
- hook 检查：hooks no-op（`.specify/extensions.yml` → `hooks: {}`）

## 问题与风险

- 未决问题：无
- 规格疑点：无
- 风险/备注：
  1. 证据截图中会话区含「没有可用模型，请先在设置→模型配置」提示（file-panel 用例未注入默认模型，属真实空态）；不影响预览 header/图片证据。
  2. `settings-models-1280.png` 中 OpenAI 行含 models.dev 集成方式（API Key/OAuth 文案），无真实凭证/邮箱（隔离环境；PII 目视校验通过）。
  3. 全量 E2E 与 L3 留待 converge 终局由 auditor 执行。

## 边界自检

- 事实源（.sdd）未修改：是（仅 006 验收证据目录与本台账）｜spec.md 未修改：是 ｜ plan.md 未修改：是 ｜ assessment.md 未修改：不适用 ｜ constitution 未修改：是
- checklists 未触碰：是
- 003/004 历史证据未触碰：是（diff 0 行 + git status 无变更）
- 本批外任务未触碰：是（9/9 任务均为本特性计划内；B1 任务未改写）
- 发现他人在工作区的未提交改动：无（HEAD 已含 lead 的 802b304 核验提交；builder 提交叠加其上）

## 上下文状态

- 是否紧张/曾被压缩：否
- 若紧张建议：不适用；converge 建议由 auditor 新会话执行（R-SES-04）
