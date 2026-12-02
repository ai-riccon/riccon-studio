# 批次报告：004-workspace-file-panel / builder / B3

- 批次幂等号：004-B3（以委派简报声明为准）
- 执行会话：由 lead 会话 `85541337-bc22-44b3-af1c-68a84e22e7b7` 委派（子代理会话；B2 后按 R-SES-04 新开会话，无前序对话记忆，全量磁盘重读；**本会话未发生压缩**）
- 分支：004-workspace-file-panel ｜ 开工 HEAD：`ef9c202`（chore(004): builder 轮换并派发 B3；工作树干净）｜ 产品提交 HEAD：**`86742bd`**
- 本批任务子集：T011, T012, T013, T014（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外 T015–T028 未触碰：是，均保持 `[ ]`）

## 变更与提交

- 产品 commit：`86742bd`（feat(004): B3 工作区文件树与面板入口（T011–T014））
- 证据提交（本报告 + skill-runs 追加行）：紧随 `86742bd` 之后（仅 `.sdd/` 证据）
- 变更清单（17 文件，+1634/-5）：
  - `apps/desktop/src/renderer/files/FileTree.tsx`（新增：AntD Tree virtual、懒加载、目录优先/不区分大小写排序、隐藏 .git/node_modules、5 类图标、选中态、键盘原生；纯函数导出 buildFileTreeData/sortFileEntries/filterVisibleEntries/fileIconKind）
  - `apps/desktop/src/renderer/files/FilePanel.tsx`（新增：标题（可访问性 h2 + AppShell 视觉头）/筛选输入/刷新/无工作空间/加载/空目录/错误+重试；工作空间切换重置由 useFiles 编排）
  - `apps/desktop/src/renderer/files/useFiles.ts`（新增：createFilesController + useFiles；懒加载缓存、代际+每目录请求序号丢弃过期响应、工作空间重置、刷新重载、selectedPath；B3 搜索仅受控）
  - `apps/desktop/src/renderer/files/__tests__/file-tree.test.tsx`（新增 7）
  - `apps/desktop/src/renderer/files/__tests__/file-panel.test.tsx`（新增 6）
  - `apps/desktop/src/renderer/files/__tests__/use-files.test.ts`（新增 10）
  - `apps/desktop/src/renderer/app-shell/AppShell.tsx`（修改：头部「工作区文件」图标入口 onToggleFiles（aria-pressed）；外部切换到 files 视图时自动展开右栏）
  - `apps/desktop/src/renderer/app-shell/__tests__/app-shell.test.ts`（修改：+2 用例；既有断言未改动）
  - `apps/desktop/src/renderer/App.tsx`（修改：sidePanelView 状态、onNavigateFiles 订阅、useFiles 装配、FilePanel 注入——简报允许的最小接线）
  - `apps/desktop/src/renderer/i18n/zh-CN.ts`（修改：files.loading 文案）
  - `apps/desktop/src/renderer/styles.css`（修改：.ric-files/.ric-file-tree/.ric-visually-hidden 样式，复用暖纸 tokens）
  - `apps/desktop/e2e/fixtures/files.ts`（新增：深层目录/300KB 文本/1×1 PNG/二进制/唯一文件名/55 个匹配样本/.git 与 node_modules）
  - `apps/desktop/e2e/file-panel.spec.ts`（新增：US1 三用例；`--grep "US1"`）
  - `specs/004-workspace-file-panel/tasks.md`（勾选 T011–T014）
  - `.sdd/features/004-workspace-file-panel/acceptance/screenshots/us1-browse-expanded-1280.png` / `us1-empty-workspace-1280.png` / `us1-no-workspace-1280.png`（新增证据）

## 验证（档位必须标注）

- 档位：**L0 静态 + L1 全量 + 定向闭包（renderer/files + renderer/app-shell）+ 定向 E2E（仅 file-panel.spec.ts US1）**；未跑 L2 集成、未跑 L3、未跑全套 E2E（简报要求）
- L0：`npm run typecheck` → PASS（desktop main/web/tests 三 tsconfig + shared）；`npm run lint` → PASS（0 error/0 warning）
- L1 全量：`npm run test:unit` → **753/753 通过**（desktop **669/669** + shared **84/84**）
  - 基线 728（desktop 644 + shared 84）→ 本批 **+25**（desktop 669；shared 不变）
- 单元定向闭包：`npx vitest run --config vitest.config.ts src/renderer/files src/renderer/app-shell` → **46/46 通过**（files 29 = tree 7 + panel 6 + controller 10 + format 6；app-shell 17 = app-shell 11 + responsive 6）
  - 选择集来源：简报 B3 档位 + testing-standards v1.5.0 映射（`renderer/files/**` → 组件/store 单测 + `app-shell` 测试）；本批未改 main/shared/preload，无补选
- 新增测试明细（desktop +25）：
  - `renderer/files/__tests__/file-tree.test.tsx`：7（排序/隐藏/图标分类/懒加载数据/选中与加载标题/静态结构）
  - `renderer/files/__tests__/file-panel.test.tsx`：6（工具栏/无工作空间/加载/空目录/错误+重试/刷新时保留树）
  - `renderer/files/__tests__/use-files.test.ts`：10（初始态/懒加载缓存/工作空间重置/跨空间过期响应丢弃/刷新代际/RError/异常归一/query 受控）
  - `renderer/app-shell/__tests__/app-shell.test.ts`：9→11（+2：头部入口 aria 状态、无 handler 不渲染；既有断言零改动）
- E2E（真实 Electron + 真实 opencode 2.4.3；隔离 userData/XDG/随机端口；临时工作空间）：
  - 命令：`npx playwright test --config e2e/playwright.config.ts e2e/file-panel.spec.ts --grep "US1"`（cwd=apps/desktop）
  - 首轮 **3/3 passed（6.0s）**；截图 helper 移开鼠标（避免 tooltip 入镜）后复跑 **3/3 passed（6.2s）**
  - 用例：① 无工作空间引导+切回上下文；② 根层/隐藏规则/目录优先排序/逐层懒加载（src→nested→deep→deep.txt）/选中/折叠；③ 空工作空间空态
  - 截图入库（每检查点）：`.sdd/features/004-workspace-file-panel/acceptance/screenshots/us1-no-workspace-1280.png`、`us1-browse-expanded-1280.png`、`us1-empty-workspace-1280.png`（已人工查看：树/图标/选中态/隐藏条目与空态符合预期；无 Qoder 素材）
- build（E2E 前置，非 L4 门禁）：`npm run build -w @riccon/desktop` → PASS（main/preload/renderer 全 built；out/ 为 gitignore 产物）
- flake 复跑：无失败；E2E 连续两轮全绿（首轮 + helper 修正后复跑），结论「无 flake」
- 残留清理：本批启动时点（20:20）后无新建 `%TEMP%/riccon-e2e-*` 目录（现存旧目录时间戳 13:57–19:50，属前序 002/003 批次）；E2E fixture teardown 关闭应用并杀本临时 state 注册引擎；截图仅写 004 目录，002/003 acceptance 未触碰；工作树仅本批变更

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行的 skill：`speckit-implement`
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-02 20:26（本会话首次、唯一一次；未复用 B1/B2 调用）｜args 摘要：`feature=specs/004-workspace-file-panel；scope=T011,T012,T013,T014（受限：T015–T028 禁止；[X] 视为已完成）；check-prerequisites -RequireTasks`
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（新会话经 Skill 工具真实加载 SKILL.md 并执行协议）
- 降级（如有）：无（宿主正常，未发生降级）
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks` → `FEATURE_DIR=D:\Development\riccon-studio\specs\004-workspace-file-panel`，`AVAILABLE_DOCS=[research.md, data-model.md, contracts/, quickstart.md, tasks.md]`；checklist 只读扫描：`file-panel.md 47/47`、`requirements.md 16/16` → PASS（未修改 checklist）
- skill-runs 记录：`.sdd/state/skill-runs/004-workspace-file-panel.md` 追加 B3 行
- hook 检查：**hooks no-op**（`.specify/extensions.yml` 存在，`hooks: {}`，无 before/after_implement 钩子）
- skill 语义偏差（记档）：skill 默认「执行全部任务」语义被 args 显式收窄为 T011–T014（依据 R-SKL-06 / 官方 complex-features 指引）；tasks.md 中 T015–T028 保持未勾选；若 skill 完成报告表述「全部任务完成」以简报范围为准（本批仅 US1）

## 问题与风险

- 未决问题：无
- 规格疑点：无（实现与 data-model §1/§3、contracts `files:list`、design-decisions Q1/Q2/Q5/Q6/Q13/Q19 一致）
- 风险与 converge 建议：
  1. **AppShell 全局壳新增头部图标**（顶栏按钮 Tab 序变化）→ 命中 testing-standards §2 全局壳闭包；建议 converge 必查 002 定向 E2E（`us7-ui-ux.spec.ts` 键盘/焦点用例）
  2. FileTree 虚拟列表高度按视口估算（innerHeight−280，含 resize 监听）；1280×800 下显示正常；1024×768/960 折叠态由 T026 复核
  3. 筛选输入 B3 仅受控（`mode` 恒 tree），T019 接通搜索时需补 mode/searchResults/防抖；当前无「假搜索」误导（输入不产生结果替换）
  4. 外部模式（引擎 fs API）浏览只在 fake client 单测覆盖（B2），真实外部 server 行为属 converge/后续验证范围

## 边界自检

- 事实源（.sdd/requirements、architecture、adr、testing-standards、lessons）未修改：是
- spec.md / plan.md / assessment.md（不适用）/ constitution 未修改：是
- checklists 未修改（只读门禁）：是
- 本批外任务未触碰（T015–T028 未勾选、未实现）：是
- 发现他人在工作区的未提交改动：无（开工 `git status` 干净；HEAD ef9c202）
- 已批准偏差 D3（files:reveal/open 提前实现）与 D6（本地 list/find 跳过符号链接）未触碰、未回退：是
- 新偏差声明（任务直接必需的最小接线，均已在简报允许范围或需 lead 知悉）：
  1. `App.tsx` 装配（简报明确允许，须声明）：sidePanelView 状态 + onNavigateFiles 订阅 + useFiles/FilePanel 注入
  2. `AppShell.tsx` 新增 `onToggleFiles` 头部图标 + 外部切换自动展开右栏（T013 标题即要求「头部图标」）
  3. `styles.css` 新增文件面板/树样式与 `.ric-visually-hidden`（T011/T012 组件渲染所需，无新色值/token）
  4. `i18n/zh-CN.ts` 新增 `files.loading`（加载态文案，集中管理口径）
  5. E2E `screenshot()` 移开鼠标避免 tooltip 入镜（仅证据质量，非产品行为）
- 无新增运行时依赖；未改构建/打包配置；未 push；未跑全套 E2E

## 上下文状态

- 是否紧张/曾被压缩：**否**（本会话未发生压缩；上下文使用中等）
- 建议：按 R-SES-04 例行轮换，下一批（B4 US2 预览）由 lead 新开会话并交接；本报告与 tasks 勾选已落盘

## 交付清单（与 tasks.md 勾选一一对应）

- [X] T011 FileTree + 单测（7）
- [X] T012 FilePanel + 单测（6）
- [X] T013 AppShell 入口/useFiles 编排 + app-shell/use-files 测试（+2/+10）
- [X] T014 E2E fixtures/files.ts + file-panel.spec.ts US1（3/3 两轮）+ 3 张截图入库
