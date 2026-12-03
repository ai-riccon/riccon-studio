# 批次报告：005-neutral-minimal-ui / builder / B5

- 批次幂等号：005-B5（lead 派发号；简报明确以此为准）
- 执行会话：builder 子代理会话（lead 经 MCP 派发；本报告为唯一证据）
- 分支：005-neutral-minimal-ui ｜ 起始 HEAD：2fd8eff（B5 派发提交；工作树干净）｜ 代码提交 HEAD：499bc98 ｜ 本报告 + skill-runs 随紧随其后的状态提交入库
- 本批任务子集：T021, T022, T023, T024, T025, T042（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外任务 T026–T040 未触碰：是）

## 变更与提交

- commit 哈希：`499bc98`（代码/测试/截图/tasks 勾选）；报告与 skill-runs 见后续状态提交
- 变更文件清单（23 files，+1220/−304）：
  - `apps/desktop/src/renderer/files/format.ts`（修改）— `detectLanguage`/`detectEol`/`previewStatusMeta`（data-model §4.4）
  - `apps/desktop/src/renderer/files/FilePreview.tsx`（修改）— 编辑器式头部（关闭/路径/体积+时间/刷新/复制绝对路径/外部打开）+ 状态栏（语言/编码/换行/只读；非文本类型+只读）；移除返回/复制相对路径
  - `apps/desktop/src/renderer/files/useFiles.ts`（修改）— openFile 前置 `canPreview`（<1000 拒绝）+ `onPreviewBlocked`（App toast）
  - `apps/desktop/src/renderer/files/__tests__/preview-status.test.tsx`（新增，5 用例）
  - `apps/desktop/src/renderer/files/__tests__/{file-preview,use-files}.test.tsx`（修改）— 新头部/状态栏与 canPreview（+2 用例）
  - `apps/desktop/src/renderer/app-shell/AppShell.tsx`（重写布局）— computeWorkbenchLayout（full/rail/hidden、四栏、预览中栏、覆盖树、<1000 回调、data-*）；会话列恒挂载可见
  - `apps/desktop/src/renderer/app-shell/WorkbenchTopbar.tsx`（修改）— T042 运行计时 `0m00s`（1s 刷新）+ 面板开关自定义文案/按下态/ref
  - `apps/desktop/src/renderer/app-shell/__tests__/{app-shell,responsive}.test.ts*`（修改）— 四栏/覆盖树/计时 + 320 文件树（+2 用例；responsive 迁移 380 band 断言）
  - `apps/desktop/src/renderer/App.tsx`（修改）— useFiles canPreview/toast、覆盖树关闭令牌、busyStartedAt、预览 onClose
  - `apps/desktop/src/renderer/styles.css`（修改）— 四栏/预览列/覆盖树/文件树 320 行高 29/720 列居中/侧栏模式/顶栏计时适配；border-box 断点数学；hidden 无过渡
  - `apps/desktop/src/renderer/theme/tokens.css`（修改）— 移除 004 `--ric-context-files-width` band（迁移 `--ric-file-tree-width: 320`）
  - `apps/desktop/src/renderer/i18n/zh-CN.ts`（修改）— `files.closePreview`
  - `apps/desktop/e2e/neutral-ui.spec.ts`（修改）— 新增 US3 段（1920 四栏宽度实测、1560/1464/1248/1024、1280 降级、覆盖树 Esc/焦点返回/选文件刷新、960 拦截）+ 4 张截图
  - `apps/desktop/e2e/file-panel.spec.ts`（修改）— 预览中栏/会话可见/关闭按钮/状态栏/320 面板/1024 预览态语义（非削弱声明）
  - `.sdd/features/005-neutral-minimal-ui/acceptance/screenshots/`（6 张：home-1280 更新、chat-1280 更新、files-1920/files-1280/files-overlay-1280/preview-blocked-960 新增）
  - `specs/005-neutral-minimal-ui/tasks.md`（修改）— 仅勾选 T021–T025/T042

## 验证（档位必须标注）

- 档位：**L0 全量 + L1 全量 + E2E 定向（neutral-ui US1|US2|US3、us7、file-panel）**；未跑全套 E2E
- L0：`npm run typecheck` PASS；`npm run lint` PASS（0 error）
- L1：`npm run test:unit` → **904/904**（desktop 817/817，89 files；shared 87/87，6 files）。baseline 895 → +9（preview-status +5、use-files +2、app-shell +2）
- E2E（真实 Electron + 真实引擎、隔离 XDG；运行前 `npm run build -w @riccon/desktop`）：
  - `neutral-ui.spec.ts --grep "US1|US2|US3"` → **3/3 ×2 连续通过**（15.0s / 14.2s）；US3 截图时机修正后 **1/1 ×3**（8.2–8.7s）
  - `us7-ui-ux.spec.ts` → **1/1 ×2**（16.9s / 16.9s）
  - `file-panel.spec.ts` → **11/11 ×2**（39.0s / 37.1s）
  - 1920 窗口达成（`setContentSize(1920,1080)` 无宿主限制，未启用 1600×1000 回退）
- 截图（IHDR 实测）：home-1280 1280×800、chat-1280 1280×800、files-1920 **1920×1080**、files-1280 1280×800、files-overlay-1280 1280×800、preview-blocked-960 **960×640**；全部 `scale:'css'`；目视无用户名/home/邮箱/绝对路径（预览面包屑为相对路径；960 左侧栏隐藏、无路径；文件选择/覆盖树均在 workspace 内）
- flake / 缺陷结论（均确定性，修复后连续绿）：
  1. US3 第一次：预览列宽 560.67（缩放小数）→ 断岩改 ±1px（SC-020 口径）。
  2. US3 第二次：1560 档会话 734.67 <736 —— 侧栏/预览 border 未计入宽度；修复：`.ric-sidebar/.ric-context/.ric-chat__preview` `box-sizing: border-box`。
  3. US3 第三次：覆盖树点击无反应 —— `toggleTreeOverlay` 条件写反（仅在已 overlay 才切换）；修复为「预览态且非 column 时切换」。
  4. US3 第四次：覆盖树宽 320.67 → 同 ±1px。
  5. file-panel US5：1024 预览态文档 scrollWidth 1288（侧栏 264 过渡中）→ `.ric-sidebar[data-mode='hidden']` 取消过渡，立即收拢；溢出 0。
  6. file-panel 既有用例在 1280 预览态树收起后无法切文件 → US2/US3搜索/US5 键盘对比度用例切到 1920 四栏执行（非削弱：覆盖同一流程且额外验证四栏常驻树）；US1 选中检查改为「点击打开预览→关闭预览→选中保留」。
  7. preview-blocked-960 截图首版捕捉到自动关闭 toast/入场透明期 → 等待自动关闭提示消失 + 350ms 入场后再截图，最终截图显示「窗口过窄，请扩大窗口后再打开预览」。
- 残留清理：002 acceptance 与 004 acceptance（performance.json + 本次生成的 us*.png）已恢复/清理 → 0 diff；E2E 临时 workspace/XDG/mock 由 fixtures teardown；无容器/卷 → 是
- 其他：工作树出现 `.qoder/repowiki/knowledge/.zh.tmp-*` 主机临时目录（非本批产物，未入库）

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement（每批重新调用）
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 01:00｜args 摘要：`feature=specs/005-neutral-minimal-ui; scope=T021–T025+T042（受限：T026–T040 不做）；checklists 53/53 + 16/16；L1 全量 + E2E {neutral-ui US1|US2|US3, us7, file-panel}；禁止全套 E2E`
- 通道：`Skill工具`；降级：无（Skill 工具正常，无宿主故障）
- skill-runs 记录：`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 第 17 行（builder B5 行）
- hook 检查：`.specify/extensions.yml` `hooks: {}` → hooks no-op
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks` → FEATURE_DIR=specs/005-neutral-minimal-ui；checklist：ui-refactor 53/53、requirements 16/16

## Deviations（均记录、均非削弱）

- **D1（T021 头部取舍）**：按 FR-037(d) 移除「返回对话」与「复制相对路径」按钮，改为「关闭预览」+「复制绝对路径」；相对路径复制保留在树/搜索右键菜单。file-preview 既有测试随之更新（断言目标随任务规格变化，非削弱）。
- **D2（T022 布局实现）**：视口宽由 AppShell `resize` 监听驱动；侧栏 `full/rail/hidden` 三态（rail/hidden 仅保留顶栏「展开侧栏」入口）；预览态隐藏上下文面板（FR-037(f)），四栏右列为文件树；覆盖树以绝对定位叠于预览右侧、无全屏遮罩（点击会话可交互并触发外部关闭）；Esc 后焦点返回触发按钮。
- **D3（T022 <1000 守门分工）**：打开拒绝在 `useFiles.openFile`（提示 toast 由 App 注入）；已打开缩窗由 AppShell 检测并回调 App 关闭 + 提示（「窗口过窄，预览已关闭」）。
- **D4（T023 320 迁移）**：移除 tokens 的 `--ric-context-files-width` 380/360/400 band；`.ric-context--files` 改用 `--ric-file-tree-width` 320；responsive 测试断言同步（非削弱）。
- **D5（T042 计时）**：顶栏胶囊显示「运行中 · XmYYs」，起点由 App busy 状态记录（1s 刷新）；ChatHeader 删除后的计时能力由 WorkbenchTopbar 承接。
- **D6（T025 既有 E2E 更新）**：file-panel 的预览态文件切换用例改在 1920 四栏下执行（1280 预览态树收起为规格行为）；`us7` 无需结构改动即通过（Tab/对比度已在 B4 按新 DOM 更新）。截图文件名保留 004 既有命名（如 us5-keyboard-preview-1280.png 实际为 1920，仅测试临时证据，运行后已清理）。
- **D7（视觉细节）**：1280 预览态左栏为 48 rail 空白轨（原型无 rail 图标），属 T037 响应式收尾项；覆盖树打开时预览滚动条可能被遮挡（覆盖语义预期）。

## 问题与风险

- 未决问题：无
- 规格疑点：无
- 风险：① 1280 预览态侧栏 rail 无内容/入口图标（仅顶栏展开侧栏），T037 可细化；② 真实工作空间上下文「来源」仍显示绝对路径（T019 仅处理 scratch；T039 截图需排除真实路径）；③ file-panel 部分用例窗口从 1280 调整为 1920，converge 全套 E2E 时确认无跨用例状态耦合；④ `.qoder/repowiki` 临时目录为主机进程产物，不应入库

## 边界自检

- 事实源（.sdd）未修改：是（仅 skill-runs 追加、本报告新增、005 acceptance 截图按 T024 入库）｜ spec/plan/research/data-model/contracts 未修改：是 ｜ constitution 未修改：是
- 聊天/权限/文件/模型契约未变：是（仅渲染层/测试；useFiles 为 renderer 内部编排）
- 本批外任务未触碰：是（tasks.md 仅 T021–T025/T042 勾选）
- 发现他人未提交改动：仅 `.qoder/repowiki/knowledge/.zh.tmp-*` 主机临时目录（未代提交）；002/004 acceptance 已恢复 0 diff
- 禁止动作：未 push、未跑全套 E2E、未建分支、未改 `.specify`/`.qoder/skills`

## 上下文状态

- 是否紧张/曾被压缩：否（单会话完成，无压缩）
- 建议：B6（T026–T030 US4 scratch UI + US5 起步）可继续派发；本批无交接遗留
