# 批次报告：004-workspace-file-panel / builder / B7

- 批次幂等号：004-B7（以委派简报声明为准）
- 执行会话：由 lead 会话 `85541337-bc22-44b3-af1c-68a84e22e7b7` 委派（子代理会话；B6 后按 R-SES-04 新开会话，无前序对话记忆，全量磁盘重读；**本会话未发生压缩**，但会话较长/上下文使用偏紧）
- 分支：004-workspace-file-panel ｜ 开工 HEAD：`a7cbfe6`（B6 核验提交；会话开始观测）｜ 派发提交：`f500f88`（lead「builder 轮换并派发 B7」，会话期间出现）｜ 产品 HEAD：**`8004241`** ｜ 证据提交（本报告 + skill-runs 回填）紧随其后（仅 `.sdd/` 状态/证据）
- 本批任务子集：T025, T026, T027, T028（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外 T001–T024 未重做且保持 `[X]`；本批外无其他任务被触碰）

## 变更与提交

- 产品 commit：`8004241`（feat(004): B7 Polish 边界/响应式/性能/L4（T025–T028）），20 文件，+1341/-22
- 变更文件清单：
  - `apps/desktop/src/main/ipc/files.ts`（修改 T025：`files:open` 目录拦截——注入 `statPath`（缺省 fs.stat），目录 → `FILE_UNSUPPORTED`，缺失 → `FILE_NOT_FOUND`，拒绝 → `FILE_PATH_DENIED`；`files:reveal` 对目录仍可用）
  - `apps/desktop/src/main/ipc/__tests__/files.test.ts`（修改 T025：全部既有用例注入文件型 `statPath`；新增目录拒开/目录 reveal 仍可用、stat 失败映射 2 例）
  - `apps/desktop/src/main/files/__tests__/boundary.test.ts`（新增 T025：大目录 300 文件+8 子目录不截断/排序、24 层深目录列表/读取/搜索、列表后文件消失 → `FILE_NOT_FOUND`）
  - `apps/desktop/src/main/files/__tests__/read-only.test.ts`（新增 T025：网关/服务仅 list/read/find（+resolveLocalTarget）；list/read/find 执行期间零写 API 调用（fs spy）；`open` 仅以 `'r'` 打开）
  - `apps/desktop/src/main/files/__tests__/engine-backend.test.ts`（修改 T025：新增外部模式浏览/预览/搜索一体化（size/modifiedAt=null、location 固定）、引擎不可用→恢复重试、列表后消失→NOT_FOUND 3 例）
  - `apps/desktop/src/renderer/files/__tests__/use-files.test.ts`（修改 T025：过期失败不覆盖新结果、引擎不可用+重试恢复、文件消失后刷新移除条目 3 例）
  - `apps/desktop/src/renderer/files/__tests__/file-tree.test.tsx`（修改 T025：400 条目大目录映射、24 层深链遍历 2 例）
  - `apps/desktop/src/renderer/files/__tests__/file-panel.test.tsx`（修改 T025：`FILE_ENGINE_UNAVAILABLE` + 重试 1 例）
  - `apps/desktop/src/renderer/files/__tests__/file-preview.test.tsx`（修改 T025：引擎不可用错误 + 重试 1 例）
  - `apps/desktop/src/renderer/files/a11y.ts`（新增 T026：Esc 关闭判定 + AntD 浮层检测纯函数）
  - `apps/desktop/src/renderer/files/__tests__/a11y.test.ts`（新增 T026：Esc/修饰键/输入法/浮层让位 7 例）
  - `apps/desktop/src/renderer/App.tsx`（修改 T026：预览打开时窗口级 Esc 监听 → 关闭预览并恢复对话）
  - `apps/desktop/src/renderer/files/FileTree.tsx`（修改 T026：文件打开从 onClick 改为 onSelect，鼠标点击与键盘 Enter 共用同一路径；目录仍由 onClick 展开）
  - `apps/desktop/src/renderer/styles.css`（修改 T026：`:focus-within` 树活动行 2px accent 焦点环；预览画布容器查询 ≤560px 隐藏次要元信息以保留 1024 面包屑）
  - `apps/desktop/e2e/file-panel.spec.ts`（修改 T026/T027：键盘 Tab/方向键/Enter/Esc/焦点环/对比度/1024×768 不破版；性能基线测量并落盘 performance.json）
  - `apps/desktop/tests/integration/ipc-contract.test.ts`（修改 T025：004 files IPC 冒烟注入文件型 `statPath`，断言不变）
  - `specs/004-workspace-file-panel/tasks.md`（勾选 T025–T028）
  - `.sdd/features/004-workspace-file-panel/acceptance/performance.json`（新增 T027 证据）
  - `.sdd/features/004-workspace-file-panel/acceptance/screenshots/us5-keyboard-preview-1280.png`（新增 T026；键盘打开预览 + 树行焦点环）
  - `.sdd/features/004-workspace-file-panel/acceptance/screenshots/us5-responsive-1024.png`（新增 T026；1024×768 面板 380px + 预览不破版）

## 验证（档位必须标注）

- 档位：**L0 静态 + L1 全量 + 单元定向闭包（renderer/files + renderer/app-shell + main/files + main/ipc/files.test）+ L2 定向（IPC 契约）+ 定向 E2E（仅本特性 file-panel.spec.ts 全套 US1–US5）+ L4（build + 启动探针）**；未跑 L3、未跑全套 E2E 套件（全量属 converge 终局）
- L0（最终 HEAD）：`npm run typecheck` → PASS（desktop main/web/tests 三 tsconfig + shared）；`npm run lint` → PASS（0 error/0 warning）
- L1 全量（最终 HEAD）：`npm run test:unit` → **827/827 通过**（desktop **743/743**（83 文件）+ shared **84/84**（6 文件））
  - 基线 803（desktop 719 + shared 84）→ 本批 **+24**（desktop 743；shared 不变）
- 单元定向闭包：`npx vitest run --config vitest.config.ts src/renderer/files src/renderer/app-shell src/main/files src/main/ipc/__tests__/files.test.ts` → **176/176 通过**（17 文件）
  - 明细：renderer/files 91（format 6 + a11y 7 + context-menu 10 + tree 9 + panel 13 + preview 14 + use-files 32）；app-shell 18；main/files 58（mime 11 + path 14 + service 6 + local 9 + boundary 3 + read-only 2 + engine 13）；main/ipc files 9
  - 选择集来源：简报 B7 档位 + testing-standards v1.5.0 映射（`main/files/**` → 文件服务/IPC 契约 + renderer/files；`renderer/files/**` → 组件/store 单测 + app-shell）；本批改 `main/ipc/files.ts`（IPC 行为，非契约常量）与 `App.tsx`（容器 Esc 接线），沿简报选择集执行，无补选
- L2：`npx vitest run --config vitest.integration.config.ts tests/integration/ipc-contract.test.ts` → **7/7 通过**（首次运行因 files:open 新 stat 依赖未注入而失败 → 修正测试注入后通过；属真实签名变化，非削弱断言）
- L5（定向，仅本特性完整 spec）：`npx playwright test --config e2e/playwright.config.ts e2e/file-panel.spec.ts` → **11/11 通过，连续三轮**（28.8s / 29.2s / 28.8s；真实 Electron 45.5.0 + 真实 opencode 2.4.3；隔离 userData/XDG/models seed/随机端口；临时工作空间）
  - 覆盖：US1 3 例 + US2 2 例 + US3 3 例 + US4 1 例 + T026 键盘/焦点/对比度/1024 1 例 + T027 性能 1 例
  - 首轮全套曾 1 失败（T026 焦点断言；见「实现期修复」），修复后三轮全绿；新增 T026 用例最终单跑 1/1（截图位置调整后）
  - 截图入库（新文件）：`us5-keyboard-preview-1280.png`、`us5-responsive-1024.png`；已人工查看：焦点环可见、1024 面包屑完整、无破版
- 实现期修复（真实缺陷/测试同步，非重跑变绿）：
  1. rc-tree 键盘焦点落在树内隐藏 screen-reader input 而非 `.ant-tree` 元素 → 焦点断言改为「活动元素位于 `.ric-file-tree` 内」；并补充产品 CSS `:focus-within` 将 2px accent 焦点环落到活动树行（此前键盘焦点无可见指示，属 T026 目标缺陷）
  2. 活动行 outline 受 AntD 160ms transition 影响 → 断言前轮询至终值（测试同步点，非削弱）
  3. 1024×768 展开文件面板时 preview 头部元信息挤压面包屑（路径不可见）→ 容器查询 ≤560px 隐藏次要 meta，保留面包屑
- L4（T028）：
  - `npm run build -w @riccon/desktop` → **PASS**（exit 0，耗时约 10s；原始输出摘要：`out/main/index.js 230.80 kB`、`out/preload/index.js 4.68 kB`、`out/renderer/assets/index-*.css 47.91 kB`、`✓ built in 8.36s`）
  - 启动探针（临时 Playwright spec，复用隔离 fixtures，跑后删除）：`L4_PROBE {"platform":"win32","app":{"name":"@riccon/desktop","version":"0.1.0"},"firstWindowMs":449,"engineReadyMs":823}` → PASS（首窗 449ms、引擎就绪 823ms；断言 `.ric-brand`=Riccon Studio 且 `.ric-status` 含「引擎就绪」）
- T027 性能证据：`.sdd/features/004-workspace-file-panel/acceptance/performance.json`（method/环境/原始样本/阈值对照齐全；`pass: true`）
  - 阈值：openPanel ≤1000ms、refreshRoot ≤1000ms、expand ≤500ms、text ≤1000ms、image ≤1500ms、search ≤1000ms
  - 实测（ms，首轮写入样本）：openPanel [123]；refreshRoot [87,84]；expand [72,63,69]；text [90,67,90]；image [192,63,76]；search [330,316,326]
- 新增测试明细（desktop +24）：
  - `main/files/__tests__/boundary.test.ts` +3；`read-only.test.ts` +2；`engine-backend.test.ts` +3；`main/ipc/__tests__/files.test.ts` +2
  - `renderer/files/__tests__/use-files.test.ts` +3；`file-tree.test.tsx` +2；`file-panel.test.tsx` +1；`file-preview.test.tsx` +1；`a11y.test.ts` +7
- flake 复跑：全套 E2E 连续三轮 11/11（修复后），无 flake。首轮失败均为真实断言/实现缺口并已修复（见上），非一次失败重跑放行
- 残留清理：临时 E2E/L0/L1/构建/探针日志与 `apps/desktop/test-results/` 已删除；临时 L4 探针 spec 已删除；无 electron.exe 残留；系统内 OpenCode/opencode-cli 进程均创建于本批开工前（19:43/19:07/20:15，早于本批 ~21:19）；E2E 临时工作空间/XDG 由 fixture teardown 清理

## skill 执行证据

- 派发路径（简报给定）：MCP（`dispatch_path=MCP`）
- 执行的 skill：`speckit-implement`
- Skill 工具调用：**是（`skill_invoked=yes`）** ｜ 调用时间：2026-12-02 21:19（会话开局）｜ args 摘要：`feature=specs/004-workspace-file-panel；scope=T025,T026,T027,T028；受限：仅本批、T001–T024 [X] 视为已完成、checklist 未勾选即停；check-prerequisites -Json -RequireTasks -IncludeTasks；env 钉住 SPECIFY_FEATURE_DIRECTORY`
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（本会话重新真实调用 Skill 工具，未以“已加载/已读 SKILL.md”替代）
- 降级（如有）：无
- skill-runs 记录：`.sdd/state/skill-runs/004-workspace-file-panel.md` 第 21 行（2026-12-02 21:19）
- hook 检查：hooks no-op（`.specify/extensions.yml` 的 `hooks: {}`）
- Skill 协议产物：check-prerequisites `-Json -RequireTasks -IncludeTasks` → `FEATURE_DIR=D:\Development\riccon-studio\specs\004-workspace-file-panel`、AVAILABLE_DOCS 含 research/data-model/contracts/quickstart/tasks；checklists `file-panel.md` 47/47、`requirements.md` 16/16 全勾选（PASS）；按受限范围收窄执行（R-SKL-06：仅 T025–T028，skill 结束时未声称全部任务完成）

## 问题与风险

- 未决问题：无
- 规格疑点：无阻塞。观察：`files:open` 目录拦截采用「stat 类型探测」而非 `shell.openPath` 后置判定，行为在 IPC 单测覆盖；E2E 按既有口径不实际触发系统打开。
- 风险：
  - 外部 server 模式仅由 fake engine 单测覆盖（无外部 E2E 环境）；建议 converge 时复核外部模式检查点（size/modifiedAt=null、引擎不可用+重试、仅本地动作隐藏）。与 B6 风险一致。
  - 对比度断言覆盖「预览正文/树行名称 vs 面板底色（≥4.5）」；`--ric-text-tertiary` 元信息（非正文）未纳入 AA 断言，属全局 token 既有口径，建议 UX 评审时关注。
  - 1024 窄画布隐藏 preview 元信息（容器查询 ≤560px）为 T026 响应式取舍；1280 下 meta 仍完整（US2 E2E 已断言）。
- 建议：converge 终局在最终代码 HEAD 由 spec-auditor 执行 L3 + 全套 E2E；本会话较长，按 R-SES-04 下一批/终局新开会话。

## 边界自检

- 事实源（.sdd）未修改：是（requirements/architecture/adr/testing-standards/lessons 均未写；本批仅写 state 报告与 skill-runs + 004 acceptance 证据）｜ spec.md 未修改：是 ｜ plan.md 未修改：是 ｜ checklists 未修改：是 ｜ assessment.md 未修改：不适用 ｜ constitution 未修改：是
- 本批外任务未触碰：是（T001–T024 保持 `[X]` 未重做；T025–T028 勾选与完成一一对应）
- 写入范围：T025–T028 源码/测试/E2E/截图/性能与 L4 证据 + tasks 勾选 + 本报告 + skill-runs 追加；最小接线/测试设置调整见 Deviations
- 发现他人在工作区的未提交改动：无（提交前工作区仅本批变更；lead 派发提交 `f500f88` 已在会话期间由 lead 提交，未代提交）
- 既有 acceptance 截图未被改写：是（E2E 副作用再生成后使用 `git show HEAD:<path>` 恢复；未使用 `git checkout --`；仅新增 2 个 us5 文件入库）

## Deviations

1. T025 carry-over（B6 观察）落地：`files:open` 在 `main/ipc/files.ts` 增加 `statPath` 依赖（缺省 `node:fs/promises.stat`）与目录/缺失/拒绝映射；既有 IPC 单测与集成冒烟测试仅在构造依赖时注入文件型 `statPath`（新增断言，未删除/未弱化原断言）。
2. T026 键盘路径：`FileTree` 文件打开由 `onClick` 迁移到 `onSelect`（目录仍 `onClick` 展开），使鼠标点击与键盘 Enter 共用同一打开路径；US1–US4 E2E 全量回归通过，外显行为不变。
3. T026 Esc 接线位于 `App.tsx`（容器层）而非 `renderer/files/` 组件：焦点常在树/搜索框，窗口级监听为 FR-016(k) 必要实现；判定逻辑抽为 `renderer/files/a11y.ts` 纯函数并单测。
4. T026 样式：新增 `.ric-file-tree .ant-tree:focus-within ...` 焦点环与 `@container (max-width: 560px)` 隐藏 preview 次要元信息；不改变 1280 外显（US2 断言通过）。
5. 修改既有测试：`main/ipc/__tests__/files.test.ts`、`tests/integration/ipc-contract.test.ts` 注入 `statPath`（签名适配）；`engine-backend.test.ts` 仅新增用例；其余为新增文件/新增用例。修改均属非削弱，E2E 已回归。
6. 验收截图副作用：三轮全套 E2E 会重写既有 US1–US4 截图；每次用 `git show HEAD:<path> > <path>` 恢复，仅提交新增 us5 两张。
7. `performance.json` 由 T027 E2E 用例在真实环境测量后写入（验收证据随代码提交）；L4 启动探针为批次临时 Playwright spec，执行后删除，未入库。
8. E2E 前置执行 `npm run build -w @riccon/desktop`（L4 同一次构建产物；`out/` 不入库）。

## 上下文状态

- 是否紧张/曾被压缩：否（新会话，B6 后按 R-SES-04 例行轮换；全程未发生压缩；但本批较长，上下文使用偏紧）
- 建议：lead 按例行轮换策略在终局/converge 新开会话（R-SES-04）。
