# 批次报告：005-neutral-minimal-ui / builder / B8（Polish）

- 批次幂等号：005-B8（lead 派发号；简报明确以此为准）
- 执行会话：builder 子代理会话（lead 经 MCP 派发；本报告为唯一证据）
- 分支：005-neutral-minimal-ui ｜ 起始 HEAD：5d6bf3e（B8 派发提交；工作树干净，除 `.qoder/repowiki` 主机临时目录）｜ 代码提交 HEAD：23264d4 ｜ 本报告 + skill-runs + L4 日志随紧随其后的状态提交入库
- 本批任务子集：T036, T037, T038, T039, T040, T043（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（未进入 converge/审计；未跑全套 E2E；本批外任务未触碰：是）

## 变更与提交

- commit 哈希：`23264d4`（代码/测试/验收证据/tasks 勾选）；报告、skill-runs 与 L4 日志见后续状态提交
- 变更文件清单（24 files，+545/−35）：
  - `apps/desktop/src/main/menu/app-menu.ts`（修改）— T043 顶层「设置」菜单（子项「打开设置…」，无快捷键，`onSettings`）
  - `apps/desktop/src/main/menu/__tests__/app-menu.test.ts`（修改）— 菜单顺序含设置 + 点击回调（+1 用例）
  - `apps/desktop/src/main/index.ts`（修改）— onSettings → `app:navigateSettings {tab:'engine'}`
  - `apps/desktop/src/renderer/settings/SettingsModal.tsx`（修改）— T036 去嵌套 dialog（外层唯一 dialog；标题视觉隐藏提供可访问名；内层普通容器）
  - `apps/desktop/src/renderer/settings/__tests__/settings-modal.test.tsx`（修改）— 单一 dialog/视觉隐藏标题断言
  - `apps/desktop/src/renderer/app-shell/AppShell.tsx`（修改）— T037 预览态 rail 展开入口；顶栏展开仅 hidden 模式（避免重复入口）
  - `apps/desktop/src/renderer/styles.css`（修改）— rail 样式；AA 颜色（占位/提示/上下文标题/消息时间等 → secondary）；breadcrumb flex 收缩修复；设置标题头视觉隐藏
  - `apps/desktop/src/renderer/theme/theme.ts`（修改）— `colorTextPlaceholder` → secondary（AA）
  - `apps/desktop/e2e/us7-ui-ux.spec.ts`（修改）— T036 占位/提示/上下文标题对比度探针、reduced-motion、无 Qoder 素材断言
  - `apps/desktop/e2e/neutral-ui.spec.ts`（修改）— T037（1024/960 截图与省略/无溢出）、T038（性能证据写盘）、T039（chat 上下文截图，非用户目录）、US5 菜单入口改「设置」、rail 展开断言
  - `.sdd/features/005-neutral-minimal-ui/acceptance/performance.json`（新增）— T038 证据
  - `.sdd/features/005-neutral-minimal-ui/acceptance/manifest.json`（新增）— T039 截图清单（宽高/sha256/场景）
  - `.sdd/features/005-neutral-minimal-ui/acceptance/screenshots/`（11 张：原 8 张按最终基线更新 + 新增 chat-context-1280 / files-1024 / files-960）
  - `specs/005-neutral-minimal-ui/tasks.md`（修改）— 仅勾选 T036–T040/T043
  - `.sdd/state/verify-005-B8-L4.log`（新增，索引外强制入库）— T040 启动探针原始输出

## 验证（档位必须标注）

- 档位：**L0 全量 + L1 全量 + E2E 定向（neutral-ui US1–US5+T037/T038/T039、us7、us8、file-panel）+ L4 构建/启动探针**；未跑全套 E2E
- L0：`npm run typecheck` PASS；`npm run lint` PASS（0 error）
- L1：`npm run test:unit` → **925/925**（desktop 838/838，92 files；shared 87/87，6 files）。baseline 924 → +1（菜单设置用例）
- E2E（真实 Electron + 真实引擎、隔离 XDG；运行前 `npm run build -w @riccon/desktop`）：
  - `neutral-ui.spec.ts`（US1–US5 + T037/T038/T039，共 8 用例）→ **8/8 ×3 连续通过**（43.0s / 41.7s / 43.5s；T037 修复后单独复跑 1/1）
  - `us7-ui-ux.spec.ts` → **1/1 ×3 连续通过**（16.9s / 17.6s / 22.4s；含 T036 新增探针）
  - `us8-models-usage.spec.ts` → **9/9**（48.6s）
  - `file-panel.spec.ts` → **11/11**（38.6s）
- L4：
  - `npm run build -w @riccon/desktop` PASS（electron-vite 三进程产物）
  - Electron 启动探针（隔离 userData/XDG、随机端口；脚本临时生成运行后删除）：`{"windowMs":268,"engineReadyMs":833,"readyText":"引擎就绪（v2.4.3）","pass":true,"node":"v24.21.0","platform":"win32"}` → 原始输出已落盘 `.sdd/state/verify-005-B8-L4.log`
- 性能证据（T038，`.sdd/features/005-neutral-minimal-ui/acceptance/performance.json`）：
  - 布局重算 `computeWorkbenchLayout`：1000 次（跨 1000/1248/1464/1560/1784/1920）total 0.4192ms，avg **0.0004ms** ≤16ms → PASS
  - scratch 聚合：20 条并行 `chat.listSessions`（真实本地引擎）**724.3ms** ≤2000ms → PASS
- 验收截图（T039）：11 张，IHDR 实测 —— home/chat/chat-context/settings/files-1280/overlay/scratch 1280×800；files-1920 1920×1080；preview-blocked-960 960×640；files-1024 1024×768；files-960 960×640；全部 `scale:'css'`；manifest 含宽高与 sha256；PII 目视校验通过（无用户名/home/邮箱；chat-context 使用非用户目录 `D:\riccon-acceptance-tmp`，测试后清理）
- flake / 缺陷结论（均确定性，修复后连续绿）：
  1. us7 新增探针 `.ric-session__meta` 在空闲会话无该元素 → ratio 0；替换为 `.ric-context__row--empty`（语义：空态提示文字）。
  2. files-960 目视发现长会话标题未真正省略（flex 子项 min-width:auto）→ breadcrumb `flex:1/min-width:0` 修复 + 截图前移开鼠标隐藏 tooltip；T037 复跑通过并被后续全量 neutral ×2 覆盖。
  3. 其余无失败。
- 残留清理：us7/us8/file-panel 产生的 002 截图已 `git restore`；003/004 acceptance 生成截图移至仓库外（`%TEMP%/riccon-b8-evidence`）并恢复 performance.json → 入库工作树 0 side-effect；L4/临时工作空间目录已清理

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement（每批重新调用）
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 02:22｜args 摘要：`feature=specs/005-neutral-minimal-ui; scope=T036–T040+T043（受限：不进入 converge/审计；不做全套 E2E）；checklists 53/53 + 16/16；L0 + L1 + E2E 定向 + L4`
- 通道：`Skill工具`；降级：无（Skill 工具正常，无宿主故障）
- skill-runs 记录：`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 第 20 行（builder B8 行）
- hook 检查：`.specify/extensions.yml` `hooks: {}` → hooks no-op
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks` → FEATURE_DIR=specs/005-neutral-minimal-ui；checklist：ui-refactor 53/53、requirements 16/16

## Deviations（均记录、均非削弱）

- **D1（T036 单一 dialog）**：设置模态内层改为普通容器（`data-testid=settings-modal` 保留），dialog role 仅保留 AntD 外层；外层可访问名由视觉隐藏标题（`ric-visually-hidden`）经 aria-labelledby 提供。E2E 断言 `getByRole('dialog', {name:'设置'})` 数量 =1；settings-modal 组件测试同步（源级：无内层 role）。
- **D2（T036 AA 色阶调整）**：承载可读信息的 tertiary 文本提升为 secondary（AntD `colorTextPlaceholder`、Composer 提示、上下文分区标题/空态、消息时间/生成中文案、搜索占位）；`--ric-text-tertiary` 仅剩装饰/图标（aria-hidden）用途。属与原型轻微微差，依据 NFR-013/SC-019 AA。
- **D3（T037 rail 入口）**：预览态侧栏 rail 内置「展开侧栏」按钮；顶栏展开按钮仅在 sidebarMode=hidden 时显示（避免两个同名入口）。
- **D4（T037 截图命名）**：按简报允许的契约命名补 `files-1024.png`（1024×768）与 `files-960.png`（960×640）。
- **D5（T038 测量口径）**：布局重算在 Playwright Node 进程直接调用纯函数（1000 次，含预热）；scratch 聚合在 renderer 内经 preload 对真实本地引擎执行 20×`chat.listSessions` Promise.all。performance.json 由测试每次生成（generatedAt 为 UTC）。
- **D6（T039 非用户目录）**：chat 上下文截图使用 `D:\riccon-acceptance-tmp\run-<ts>` 临时工作空间（非用户目录），截图可见该非用户绝对路径（PII 规则允许）；测试 finally 删除目录。
- **D7（T043 菜单）**：顶层「设置」下子项「打开设置…」（无快捷键）触发 `app:navigateSettings {tab:'engine'}`；保留「关于」（about 页签）。US5 菜单入口改为「设置」并断言定位引擎页。
- **D8（T040 README）**：仓库不存在 README（根/模块均无）→「README 特性范围/旅程数同步」不适用，未创建新文档。
- **D9（T039 manifest 边界）**：manifest 仅列截图/尺寸/sha256/场景；acceptance-matrix 按简报由 auditor 终审生成，未由 builder 编写。
- **D10（证据副作用）**：003/004 既有验收截图基线未改动；本次运行产物移至仓库外临时目录，`performance.json` 恢复；002 已 restore。

## 问题与风险

- 未决问题：无
- 规格疑点：无
- 风险：① 设置模态可访问名依赖视觉隐藏标题 CSS（converge 建议 axe/焦点陷阱复核）；② `performance.json` 布局均值极小（纯函数 ~0.4µs/次），数值真实但精度有限（4 位小数）；③ chat-context 截图含非用户绝对路径（按 T039 指定，属允许）；④ `.qoder/repowiki` 主机临时目录仍未入库

## 边界自检

- 事实源（.sdd）未修改：是（仅 skill-runs 追加、本报告新增、verify 日志与 005 acceptance 证据按 T038/T039/T040 入库）｜ spec/plan/research/data-model/contracts 未修改：是 ｜ constitution 未修改：是
- 设置 IPC 未变；未进入 converge/审计；未跑全套 E2E；未 push/未建分支
- 本批外任务未触碰：是（tasks.md 仅 T036–T040/T043 勾选）
- 发现他人未提交改动：仅 `.qoder/repowiki` 主机临时目录（未代提交）；002/003/004 acceptance 已恢复/清理 0 diff
- 禁止动作：未改 `.specify`/`.qoder/skills`、未写 acceptance-matrix

## 上下文状态

- 是否紧张/曾被压缩：否（单会话完成，无压缩）
- 建议：B1–B8 实现全部完成；建议 lead 核验后交 spec-auditor 进入 converge（L3 全量一次 + 全套 E2E 一次 + E2E 验收矩阵/截图评审）
