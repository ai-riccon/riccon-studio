# 批次报告：004-workspace-file-panel / builder / B6

- 批次幂等号：004-B6（以委派简报声明为准）
- 执行会话：由 lead 会话 `85541337-bc22-44b3-af1c-68a84e22e7b7` 委派（子代理会话；B5 后按 R-SES-04 新开会话，无前序对话记忆，全量磁盘重读；**本会话未发生压缩**）
- 分支：004-workspace-file-panel ｜ 开工 HEAD：`97c1eab`（B5 核验提交；会话开始观测）｜ 派发提交：`8c88e38`（lead「builder 轮换并派发 B6」，会话期间出现）｜ 产品 HEAD：**`9db5597`** ｜ 证据提交（本报告 + skill-runs 回填）紧随其后（仅 `.sdd/` 状态/证据）
- 本批任务子集：T022, T023, T024（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外 T025–T028 未触碰：是，均保持 `[ ]`；T001–T021 未重做：是）

## 变更与提交

- 产品 commit：`9db5597`（feat(004): B6 文件操作菜单与本地动作（T022–T024）），10 文件，+539/-41
- 变更文件清单：
  - `apps/desktop/src/renderer/files/FileContextMenu.tsx`（新增 T022：菜单项纯函数 `fileContextMenuActions`/`buildFileContextMenuItems`/`fileContextCopyText`/`toFileActionInput`；Dropdown contextMenu 受控开关；菜单项阻止 Portal 事件冒泡；模式/类型可见性规则）
  - `apps/desktop/src/renderer/files/__tests__/file-context-menu.test.tsx`（新增 T022 单测 10 例）
  - `apps/desktop/src/renderer/files/FileTree.tsx`（修改 T022 最小接线：`BuildFileTreeOptions.contextMenu`；树行用 DOM `<span>` 锚点包裹后挂 Dropdown）
  - `apps/desktop/src/renderer/files/FilePanel.tsx`（修改 T022 最小接线：`localActions`/`onFileAction` 可选 props；树与搜索结果行共用同一菜单配置）
  - `apps/desktop/src/renderer/App.tsx`（修改 T022 接线：`handleFileAction`（复制走 Clipboard、reveal/open 经 `window.riccon.files.*`）；预览复制路径复用 `copyTextToClipboard`/`fileContextCopyText`，行为不变）
  - `apps/desktop/src/main/ipc/__tests__/files.test.ts`（修改 T023：+1 用例并扩展现有外部模式用例；`files.ts` 源码零改动）
  - `apps/desktop/e2e/file-panel.spec.ts`（修改 T024：+76 行 US4 用例；菜单关闭过渡同步）
  - `specs/004-workspace-file-panel/tasks.md`（勾选 T022–T024）
  - `.sdd/features/004-workspace-file-panel/acceptance/screenshots/us4-context-menu-file-1280.png`（新增）
  - `.sdd/features/004-workspace-file-panel/acceptance/screenshots/us4-context-menu-directory-1280.png`（新增）

## 验证（档位必须标注）

- 档位：**L0 静态 + L1 全量 + 单元定向闭包（renderer/files + renderer/app-shell + main/ipc/files.test）+ L2 定向（IPC 契约）+ 定向 E2E（仅 file-panel.spec.ts US4）**；未跑 L3、L5 全套（简报 B6 档位；全量属 converge 终局）
- L0：`npm run typecheck` → PASS（desktop main/web/tests 三 tsconfig + shared，无报错）；`npm run lint` → PASS（0 error/0 warning）
- L1 全量：`npm run test:unit` → **803/803 通过**（desktop **719/719**（80 文件）+ shared **84/84**（6 文件））
  - 基线 792（desktop 708 + shared 84）→ 本批 **+11**（desktop 719；shared 不变）
- 单元定向闭包：`npx vitest run --config vitest.config.ts src/renderer/files src/renderer/app-shell src/main/ipc/__tests__/files.test.ts` → **102/102 通过**（9 文件）
  - 明细：files 77 = format 6 + tree 7 + context-menu 10 + panel 12 + preview 13 + use-files 29；app-shell 18 = app-shell 12 + responsive 6；main/ipc files 7
  - 选择集来源：简报 B6 档位 + testing-standards v1.5.0 映射（`renderer/files/**` → 组件/store 单测 + app-shell 测试；`main/files/**`/`main/ipc` → files 测试 + IPC 契约）；本批未改 shared/preload，无补选
- L2：`npx vitest run --config vitest.integration.config.ts tests/integration/ipc-contract.test.ts` → **7/7 通过**（main/ipc 变更命中闭包）
- L5（定向）：`npx playwright test --config e2e/playwright.config.ts e2e/file-panel.spec.ts --grep "US4"` → **1/1 通过，连续两轮**（3.9s / 4.0s；真实 Electron + 真实 opencode 2.4.3；隔离 userData/XDG/models seed/随机端口；临时工作空间）
  - 用例覆盖：文件菜单 4 项（复制路径/复制相对路径/资源管理器显示/系统打开）且无编辑/新建/删除/重命名；复制路径 = 工作空间绝对路径 + 相对路径（Electron main `clipboard.readText()` 断言）；目录菜单 3 项（无系统打开）；复制相对路径 = `src`；搜索行菜单复制绝对路径；资源管理器/系统打开仅断言可见、不实际触发
  - 截图入库：`us4-context-menu-file-1280.png`、`us4-context-menu-directory-1280.png`（已人工查看：菜单项/分隔线/仅本地动作可见，无写入口）
- 新增测试明细（desktop +11）：
  - `renderer/files/__tests__/file-context-menu.test.tsx`：10 例（本地文件 4 动作 / 外部模式隐藏本地动作 / 目录无系统打开；菜单项顺序与分隔线、外部模式无分隔线、无写入口、动作派发 + 阻止 Portal 冒泡；复制绝对/相对口径、`FileActionInput.action` reveal/open、Dropdown 包裹子行 SSR 渲染）
  - `main/ipc/__tests__/files.test.ts`：净 +1（新增「完整 FileTarget(directory/path) 透传 resolveLocalTarget」；既有外部模式用例扩展覆盖 `files:open` 的 `FILE_UNSUPPORTED` 且不触达 shell；既有断言零删除/零弱化）
- build（E2E 前置，非 L4 档位，产物 `out/` 不入库）：`npm run build -w @riccon/desktop` → PASS
- flake 复跑：最终实现连续两轮 US4 通过（3.9s/4.0s），**无 flake**。开发期 3 次失败均为真实实现缺陷并已修复（非重跑变绿）：① Dropdown 子元素为函数组件（无 DOM 锚点）→ 右键无菜单；② 菜单经 React Portal 冒泡触发行点击（误开预览）且 contextMenu 菜单项点击不自关 → 双菜单；③ 测试侧关闭动画期间 `role=menu` 重叠 → 增加关闭同步等待（测试同步点，非削弱断言）
- 残留清理：临时工作空间/XDG 由 E2E fixture teardown 清理；本批结束无 electron.exe 残留；系统内 OpenCode.exe 均为用户自身实例（创建于 2026-12-01 19:43 与 2026-12-02 19:07，早于本批）；`/tmp` E2E 日志与 `test-results/` 已删除；`playwright-report/` 为既有 gitignored 产物

## skill 执行证据

- 派发路径（简报给定）：MCP（`dispatch_path=MCP`）
- 执行的 skill：`speckit-implement`
- Skill 工具调用：**是（`skill_invoked=yes`）** ｜ 调用时间：2026-12-02 20:58（会话开局）｜ args 摘要：`feature=specs/004-workspace-file-panel；scope=T022,T023,T024；受限：T025–T028 禁止、[X] 视为已完成、checklist 未勾选即停；check-prerequisites -RequireTasks；env 钉住 SPECIFY_FEATURE_DIRECTORY`
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（本会话重新真实调用 Skill 工具，未以“已加载/已读 SKILL.md”替代）
- 降级（如有）：无
- skill-runs 记录：`.sdd/state/skill-runs/004-workspace-file-panel.md` 第 20 行（2026-12-02 20:58）
- hook 检查：hooks no-op（`.specify/extensions.yml` 的 `hooks: {}`；`installed: [bug]` 无 before/after_implement 条目）
- Skill 协议产物：check-prerequisites `-Json -RequireTasks -IncludeTasks` → `FEATURE_DIR=specs/004-workspace-file-panel`、AVAILABLE_DOCS 含 research/data-model/contracts/quickstart/tasks；checklists `file-panel.md` 47/47、`requirements.md` 16/16 全勾选（PASS）；按受限范围收窄执行（R-SKL-06：仅 T022–T024，skill 结束时未声称全部任务完成）

## 问题与风险

- 未决问题：无
- 规格疑点：无阻塞。观察：设计决策 Q11b「用系统应用打开（仅文件、本地）」在数据模型 `FileActionInput` 未区分条目类型，实现按入口 `FileEntryView.type` 隐藏目录菜单项；IPC 层对目录 `files:open` 不做类型拦截（Electron `shell.openPath` 对目录行为由 OS 决定），如需硬约束可在 converge 评估。
- 风险：外部模式仅由单测覆盖「本地动作隐藏」（`localActions=false`），本批无外部 server E2E 环境；建议 converge 外部模式检查点复核菜单仅剩复制项。AntD contextMenu 菜单项点击不自关，已用受控 open 关闭；后续维护勿移除该控制。

## 边界自检

- 事实源（.sdd）未修改：是（requirements/architecture/adr/testing-standards/lessons 均未写；仅写 state 报告与 skill-runs）｜ spec.md 未修改：是 ｜ plan.md 未修改：是 ｜ assessment.md 未修改：不适用 ｜ constitution 未修改：是
- 本批外任务未触碰：是（T025–T028 保持 `[ ]`）
- 写入范围：T022–T024 源码/测试/E2E/截图 + tasks 勾选 + 本报告 + skill-runs 追加；最小接线见 Deviations
- 发现他人在工作区的未提交改动：无（提交前工作区仅本批变更；未代提交他人内容）
- 既有 acceptance 截图未被改写：是（git status 仅新增 2 个 us4 文件）

## Deviations

1. T022 最小接线涉及 `FileTree.tsx`/`FilePanel.tsx`/`App.tsx`（简报允许「接入 FileTree/FilePanel 搜索行」；菜单配置由 FilePanel 统一构造并同时传给树与搜索结果行，动作在 App 容器执行；预览复制路径改为复用同一复制口径 helper，外显行为不变）。
2. T023 源码零改动：`files:reveal/open` 已于 B2 按已批准偏差 D3 实现，本批复核无缺口（本地模式判定 → 活动工作空间复核 → 路径规范化/realpath → shell），仅补强测试。
3. 修改既有测试：`files.test.ts` 外部模式用例扩展 `files:open` 断言（新增，不删除/不弱化原 reveal 断言）；另新增 FileTarget 透传用例。
4. 新增测试文件为 `.tsx`（任务指定路径），因 Vitest 使用经典 JSX 转换，SSR 用例以 `React.createElement` 编写（不影响行为断言）。
5. 实现期发现并修复 2 处真实交互缺陷（DOM 锚点、Portal 冒泡/菜单自关）——属 T022 实现正确性修复，非范围扩张。
6. E2E 增加「等待菜单关闭过渡」同步点（测试侧），避免 AntD 关闭动画期间 `role=menu` 重叠；未降低断言强度。
7. E2E 前置执行 `npm run build -w @riccon/desktop`（非 L4 档位；产物不入库）。

## 上下文状态

- 是否紧张/曾被压缩：否（新会话，B5 后按 R-SES-04 例行轮换；全程未压缩）
- 建议：lead 按例行轮换策略安排 B7（本会话可继续收尾，但按 R-SES-04 建议下一批新开会话）。
