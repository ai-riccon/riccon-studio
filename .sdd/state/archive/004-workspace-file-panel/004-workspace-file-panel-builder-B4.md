# 批次报告：004-workspace-file-panel / builder / B4

- 批次幂等号：004-B4（以委派简报声明为准）
- 执行会话：由 lead 会话 `85541337-bc22-44b3-af1c-68a84e22e7b7` 委派（子代理会话；B3 后按 R-SES-04 新开会话，无前序对话记忆，全量磁盘重读；**本会话未发生压缩**）
- 分支：004-workspace-file-panel ｜ 开工 HEAD：`d947b6d`（B3 核验后）｜ 提交时分支已含 lead 派发 `cb332cd`（仅 `.sdd/state/current.json`/`state-log.md`，非本批产品变更）｜ 产品提交 HEAD：**`4fc87ba`**
- 本批任务子集：T015, T016, T017, T018（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外 T019–T028 未触碰：是，均保持 `[ ]` 未实现）

## 变更与提交

- 产品 commit：`4fc87ba`（feat(004): B4 文本/图片预览与截断（T015–T018））
- 证据提交（本报告 + skill-runs 追加行）：紧随 `4fc87ba` 之后（仅 `.sdd/` 状态/证据）
- 变更清单（15 文件，+1513/-52）：
  - `apps/desktop/src/renderer/files/FilePreview.tsx`（新增：面包屑「工作空间 › 相对路径」、大小/修改时间/UTF-8/MIME、返回/刷新/复制路径/复制相对路径/系统打开（仅本地）；text 行号+等宽不折行；image Blob `<img>`；binary/too-large 类型/大小/说明；loading/error/idle 生命周期）
  - `apps/desktop/src/renderer/files/useFiles.ts`（修改：新增 `FilePreviewState`（status/target/preview/error/requestSeq + 派生 imageUrl）与 `createInitialFilePreviewState`；`openFile/closePreview/refreshPreview`；预览请求序号+代际丢弃过期响应；图片 Blob URL 创建/回收（关闭/切换/刷新/工作空间变化）；`refresh()` 按 Q18 同步重载已打开预览）
  - `apps/desktop/src/renderer/files/__tests__/file-preview.test.tsx`（新增 13）
  - `apps/desktop/src/renderer/files/__tests__/use-files.test.ts`（修改：+12，既有 10 用例零改动）
  - `apps/desktop/src/renderer/app-shell/AppShell.tsx`（修改：预览容器移除重复通用头部（标题/返回），改由 FilePreview 承载；对话画布保持挂载并 `hidden` → 返回恢复滚动位置；`onCloseFilePreview` 移除）
  - `apps/desktop/src/renderer/app-shell/__tests__/app-shell.test.ts`（修改：+1 集成用例（AppShell 内渲染 FilePreview 头部/动作/内容）；原预览用例断言「容器返回按钮」随责任迁移移除，改由集成用例断言——非削弱，理由见 Deviations）
  - `apps/desktop/src/renderer/App.tsx`（修改：预览状态驱动 `previewActive/filePreview`；文件点击 → `openFile`；返回 → `closePreview`；复制路径/相对路径（Clipboard，`joinAbsolutePath`）；系统打开经 `files:open`；`localActions=engineState.mode==='bundled'`）
  - `apps/desktop/src/renderer/i18n/zh-CN.ts`（修改：预览文案——加载/失败/引导/面包屑/UTF-8/修改时间/截断本地与外部两种提示）
  - `apps/desktop/src/renderer/styles.css`（修改：移除不再使用的 `.ric-chat__preview-header/__title`；新增 `.ric-file-preview*` 样式，复用暖纸 tokens，无新色值）
  - `apps/desktop/e2e/file-panel.spec.ts`（修改：+US2 两用例；screenshot helper 增加失焦（清除 focus tooltip），仅证据质量）
  - `specs/004-workspace-file-panel/tasks.md`（勾选 T015–T018）
  - `.sdd/features/004-workspace-file-panel/acceptance/screenshots/`：`us2-text-preview-1280.png`、`us2-truncated-1280.png`、`us2-image-preview-1280.png`、`us2-binary-preview-1280.png`（新增证据）

## 验证（档位必须标注）

- 档位：**L0 静态 + L1 全量 + 单元定向闭包（renderer/files + renderer/app-shell）+ 定向 E2E（仅 file-panel.spec.ts US2）**；未跑 L2 集成、L3、L5 全套、L4 门禁（简报：B4 不要求 L2/build；build 仅作 E2E 前置）
- L0：`npm run typecheck` → PASS（desktop main/web/tests 三 tsconfig + shared）；`npm run lint` → PASS（0 error/0 warning；共执行 2 次，覆盖 E2E helper 修改后）
- L1 全量：`npm run test:unit` → **779/779 通过**（desktop **695/695** + shared **84/84**）
  - 基线 753（desktop 669 + shared 84）→ 本批 **+26**（desktop 695；shared 不变）
- 单元定向闭包：`npx vitest run --config vitest.config.ts src/renderer/files src/renderer/app-shell` → **72/72 通过**
  - files 54 = tree 7 + panel 6 + preview 13 + controller 22 + format 6；app-shell 18 = app-shell 12 + responsive 6
  - 选择集来源：简报 B4 档位 + testing-standards v1.5.0 映射（`renderer/files/**` → 组件/store 单测 + `app-shell` 测试）；本批未改 main/shared/preload，无补选
- 新增测试明细（desktop +26）：
  - `renderer/files/__tests__/file-preview.test.tsx`：13（文本面包屑/行号/元信息；本地截断含总量；外部 null 元数据仅前缀；空文本/尾随空行行号；图片 Blob/mime；图片 URL 未就绪加载态；二进制 reason/mimeHint/size；超限外部隐藏本地动作保留复制；动作可见性与本地系统打开；loading；error+重试；idle 引导；formatModifiedAt 边界）
  - `renderer/files/__tests__/use-files.test.ts`：22（既有 10 + 新增 12：初始预览态；文本打开与选中；目录/无工作空间忽略；快速连续打开仅最后一次；RError + refreshPreview 恢复；异常归一 INTERNAL；refreshPreview 保持目标；无目标 no-op；图片 Blob 创建/关闭回收；切换文件与工作空间回收；关闭后迟到响应不创建 URL；面板刷新重载预览）
  - `renderer/app-shell/__tests__/app-shell.test.ts`：12（既有 11 中预览用例按责任迁移调整 + 新增 1 集成用例）
- E2E（真实 Electron + 真实 opencode 2.4.3；隔离 userData/XDG/models seed/随机端口；临时工作空间）：
  - 命令：`npx playwright test --config e2e/playwright.config.ts e2e/file-panel.spec.ts --grep "US2"`（cwd=apps/desktop）
  - 首轮 **2/2 passed（5.5s）**；复跑 **2/2 passed（5.3s）**；screenshot helper 失焦修正后第三轮 **2/2 passed（5.3s）**；结论「无 flake」
  - 用例：① 文本预览（面包屑 `工作空间 › src › nested › deep › deep.txt`、行号 1、内容、UTF-8；对话画布隐藏 → 返回后可见；树展开状态保留）；② 大文本截断（`已截断：仅显示前 256KB / 共 300 KB`）、PNG Blob 内嵌（`src=blob:`、naturalWidth>0、`image/png`）、二进制说明（`二进制文件，暂不支持预览`、`application/octet-stream`、本地「用系统应用打开」可见且未实际触发）
  - 截图入库（每检查点，已人工查看；无 Qoder 素材）：`us2-text-preview-1280.png`、`us2-truncated-1280.png`、`us2-image-preview-1280.png`、`us2-binary-preview-1280.png`
- build（E2E 前置，非 L4 门禁）：`npm run build -w @riccon/desktop` → PASS（main/preload/renderer 全 built；`out/` 为 gitignore 产物）
- flake 复跑：无失败（E2E 连续三轮全绿）；结论「无 flake」
- 残留清理：本批 E2E 启动时点（20:43–20:46）后无新建 `%TEMP%/riccon-e2e-*` 目录（现存目录时间戳 ≤19:50，属前序批次/核验）；本批 state 注册引擎由 fixtures teardown 终止；机器上既有 opencode 进程启动于 12/1 19:43（非本批，未触碰）；截图仅写 004 目录，002/003 acceptance 未触碰；工作树仅剩开工前已存在的 2 张 004 US1 截图修改（见下）

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行的 skill：`speckit-implement`
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-02 20:38（本会话首次、唯一一次；未复用 B1/B2/B3 调用）｜args 摘要：`feature=specs/004-workspace-file-panel；scope=T015,T016,T017,T018（受限：T019–T028 禁止；[X] 视为已完成；checklist 未勾选即停止）；check-prerequisites -RequireTasks；输入 plan/research/data-model/contracts/quickstart/tasks + testing-standards v1.5.0`
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（新会话经 Skill 工具真实加载 `C:\Users\<user>\.qoder-cn\skills\speckit-implement\SKILL.md` 并执行协议）
- 降级（如有）：无（宿主正常，未发生降级）
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks` → `FEATURE_DIR=D:\Development\riccon-studio\specs\004-workspace-file-panel`，`AVAILABLE_DOCS=[research.md, data-model.md, contracts/, quickstart.md, tasks.md]`；checklist 只读扫描：`file-panel.md 47/47`、`requirements.md 16/16` → PASS（未修改 checklist）
- skill-runs 记录：`.sdd/state/skill-runs/004-workspace-file-panel.md` 追加 B4 行
- hook 检查：**hooks no-op**（`.specify/extensions.yml` 存在，`hooks: {}`，无 before/after_implement 钩子）
- skill 语义偏差（记档）：skill 默认「执行全部任务」语义被 args 显式收窄为 T015–T018（依据 R-SKL-06 / 官方 complex-features 指引）；tasks.md 中 T019–T028 保持未勾选；skill 完成语义以简报范围为准（本批仅 US2）

## 问题与风险

- 未决问题：无
- 规格疑点：无（实现与 data-model §1/§3、contracts `files:read`、design-decisions Q4/Q8/Q9/Q10/Q11/Q17/Q18/Q19 一致；外部模式 size/modifiedAt=null 与本地动作隐藏均按契约消费载荷）
- 风险与 converge 建议：
  1. **AppShell 全局壳变更**（预览容器头部移除 + App.tsx 装配）→ 命中 testing-standards §2 全局壳闭包；建议 converge 必查 002 定向 E2E（`us7-ui-ux.spec.ts`/`us1-shell-engine.spec.ts` 用例级）
  2. 文本渲染为逐行 DOM（256KB 单行 = 单行节点，无虚拟化）；横向滚动性能按 T027 性能证据复核；超长行/超大行数由 converge 观察
  3. 外部模式预览（size/modifiedAt=null、本地动作隐藏）仅 fake/单测覆盖；真实外部 server 文件预览未在本批验证（B2 真实引擎探针覆盖 API 行为）
  4. 头部元信息长 MIME（如 `application/octet-stream`）在 40% 宽度下 CSS 省略（截图中 `applicatio…`）；完整信息仍可访问（正文说明/复制路径），T026 响应式复核可调整
  5. 图片 Blob URL 生命周期单测覆盖创建/回收；真实 Electron 内 Blob 由 E2E naturalWidth 验证

## 边界自检

- 事实源（.sdd/requirements、architecture、adr、testing-standards、lessons）未修改：是
- spec.md / plan.md / assessment.md（不适用）/ constitution 未修改：是
- checklists 未修改（只读门禁）：是
- 本批外任务未触碰（T019–T028 未勾选、未实现）：是
- 已批准偏差 D3（files:reveal/open 提前实现）与 D6（本地 list/find 跳过符号链接）未触碰、未回退：是
- 002/003 验收截图未触碰：是（本批 E2E 仅写 004 `us2-*`；开工时已存在的 2 张 004 `us1-*` 截图修改（20:36，前序核验遗留）未纳入本批提交）
- 新偏差/最小接线声明：
  1. `App.tsx` 预览装配（简报允许的必要接线）：previewActive/filePreview 注入、openFile/closePreview/复制/系统打开回调
  2. `AppShell.tsx` 移除容器内重复的预览通用头部（返回/标题）→ 由 FilePreview 承载（T015 要求返回动作、T017 集成）；对应既有测试断言责任迁移（新增集成用例保留「返回对话」断言）
  3. `FilePreviewState` 在 data-model §3 字段（status/target/preview/error/requestSeq）之外新增派生字段 `imageUrl`（Blob URL 生命周期可测试且唯一持有者）；字段契约未减少
  4. `refresh()` 按 design-decisions Q18 同步重载已打开预览（非本批新增行为要求，但与刷新语义一致）
  5. E2E screenshot helper 失焦（仅证据质量，非产品行为）
- 无新增运行时依赖；未改构建/打包配置；未 push；未跑全套 E2E；未跑 L2/L3/L4

## 上下文状态

- 是否紧张/曾被压缩：**否**（本会话未发生压缩；上下文使用中等）
- 建议：按 R-SES-04 例行轮换，下一批（B5 US3 搜索 T019–T021）由 lead 新开会话并交接；本报告与 tasks 勾选已落盘

## 交付清单（与 tasks.md 勾选一一对应）

- [X] T015 FilePreview.tsx（四态/面包屑/行号/动作）+ 单测 13
- [X] T016 useFiles 预览编排（生命周期/过期丢弃/刷新/Blob 回收）+ 单测 +12
- [X] T017 AppShell/App 预览集成（返回恢复对话、树状态保留）+ app-shell 集成测试 +1
- [X] T018 E2E US2 文本/截断/图片/二进制（2/2 三轮）+ 4 张截图入库
