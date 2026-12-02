# 批次报告：004-workspace-file-panel / builder / B5

- 批次幂等号：004-B5（以委派简报声明为准）
- 执行会话：由 lead 会话 `85541337-bc22-44b3-af1c-68a84e22e7b7` 委派（子代理会话；B4 后按 R-SES-04 新开会话，无前序对话记忆，全量磁盘重读；**本会话未发生压缩**）
- 分支：004-workspace-file-panel ｜ 开工 HEAD：`df52a4c`（lead 派发提交）｜ 产品提交 HEAD：**`aa158cf`** ｜ 证据提交（本报告 + skill-runs 回填）紧随其后（仅 `.sdd/` 状态/证据）
- 本批任务子集：T019, T020, T021（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外 T022–T028 未触碰：是，均保持 `[ ]` 未实现）

## 变更与提交

- 产品 commit：`aa158cf`（feat(004): B5 文件名搜索与超限提示（T019–T021）），11 文件，+706/-24
- 变更文件清单：
  - `apps/desktop/src/renderer/files/useFiles.ts`（修改：新增 `searching` 字段、`FilesFindApi`；300ms 防抖 / 去空白 ≥1 字符 / 请求版本号丢弃过期响应；`files:find` 带 `limit=50`；结果过滤隐藏路径并替换树；清空恢复树并作废在途请求；工作空间切换重置；搜索模式下 `refresh()` 立即重跑当前搜索（失败重试复用））
  - `apps/desktop/src/renderer/files/FilePanel.tsx`（修改：搜索视图——平铺相对路径结果、选中态、超 50 提示、空结果引导、搜索中细 spinner（输入后缀 + 空态，不遮罩）、搜索错误文案 + 重试；树视图保持原行为）
  - `apps/desktop/src/renderer/files/__tests__/use-files.test.ts`（修改：新增 8 用例；替换 1 个 B3 过渡用例，见 Deviations）
  - `apps/desktop/src/renderer/files/__tests__/file-panel.test.tsx`（修改：新增 6 用例；既有 6 用例零改动）
  - `apps/desktop/src/renderer/i18n/zh-CN.ts`（修改：+6 搜索文案键；既有 `searchTruncated` 未改）
  - `apps/desktop/src/renderer/styles.css`（修改：+65 行 `.ric-file-search*` / `.ric-files__search-spinner`，复用既有 tokens，无新色值）
  - `apps/desktop/e2e/file-panel.spec.ts`（修改：+82 行，US3 三用例：唯一文件名 + 打开预览 + 清空恢复 / 空结果 / 超限）
  - `specs/004-workspace-file-panel/tasks.md`（勾选 T019–T021）
  - `.sdd/features/004-workspace-file-panel/acceptance/screenshots/us3-search-unique-1280.png`（新增）
  - `.sdd/features/004-workspace-file-panel/acceptance/screenshots/us3-search-empty-1280.png`（新增）
  - `.sdd/features/004-workspace-file-panel/acceptance/screenshots/us3-search-truncated-1280.png`（新增）
- 未改 `App.tsx`：B4 已接 `onQueryChange={filesView.setQuery}`、`onSelect={filesView.openFile}`，T019–T021 无需额外装配。

## 验证（档位必须标注）

- 档位：**L0 静态 + L1 全量 + 单元定向闭包（renderer/files + renderer/app-shell）+ 定向 E2E（仅 file-panel.spec.ts US3）**；未跑 L2 集成、L3、L5 全套（简报：B5 不要求 L2/build；build 仅作 E2E 前置）
- L0：`npm run typecheck` → PASS（desktop main/web/tests 三 tsconfig + shared，无报错）；`npm run lint` → PASS（0 error/0 warning）
- L1 全量：`npm run test:unit` → **792/792 通过**（desktop **708/708** + shared **84/84**）
  - 基线 779（desktop 695 + shared 84）→ 本批 **+13**（desktop 708；shared 不变）
- 单元定向闭包：`npx vitest run --config vitest.config.ts src/renderer/files src/renderer/app-shell` → **85/85 通过**
  - files 67 = format 6 + tree 7 + panel 12 + preview 13 + controller 29；app-shell 18 = app-shell 12 + responsive 6
  - 选择集来源：简报 B5 档位 + testing-standards v1.5.0 映射（`renderer/files/**` → 组件/store 单测 + `app-shell` 测试）；本批未改 main/shared/preload，无补选
- 新增测试明细（desktop +13）：
  - `renderer/files/__tests__/use-files.test.ts`：新增 8（300ms 防抖 + 空格不触发 + trim + limit 50；快速输入仅最新查询；结果替换 + truncated + 隐藏路径过滤；过期响应丢弃（查询被取代）；RError + refresh 立即重试；异常归一 INTERNAL；清空取消防抖并恢复树；工作空间切换重置并丢弃迟到响应）；净 +7（替换 1 个 B3 过渡用例）
  - `renderer/files/__tests__/file-panel.test.tsx`：新增 6（结果平铺相对路径且树未渲染；超限提示「仅显示前 50 条，请细化关键词」；空结果引导；初始搜索细 spinner + aria-busy；在途新查询保留旧结果；搜索错误 + 重试）
- E2E（真实 Electron + 真实 opencode 2.4.3；隔离 userData/XDG/models seed/随机端口；临时工作空间）：
  - 命令：`npx playwright test --config e2e/playwright.config.ts e2e/file-panel.spec.ts --grep "US3"` → **3/3 通过**（7.2s）
  - 用例：唯一文件名搜索返回结果、可打开预览并清空恢复树；无匹配空结果引导；超过 50 条显示前 50 条与细化提示
  - 截图入库：`us3-search-unique-1280.png`、`us3-search-empty-1280.png`、`us3-search-truncated-1280.png`（已人工查看：结果替换树、超限提示 + 50 行、右侧面板布局正常）
  - flake 复跑：无（首轮全通过，无需复跑）
- build（E2E 前置，非 L4 档位，产物 `out/` 不入库）：`npm run build -w @riccon/desktop` → PASS（main 229.92 kB / preload 4.68 kB / renderer 3,169.61 kB）
- 残留清理：临时工作空间/XDG 目录由 E2E fixture teardown 清理；OpenCode 进程检查均为用户自身实例（12/1 19:43 桌面应用与 12/2 19:07/20:15 启动的 serve --service），本批 20:54 E2E 未遗留新进程/端口/临时目录。

## skill 执行证据

- 派发路径（简报给定）：MCP（`dispatch_path=MCP`）
- 执行的 skill：`speckit-implement`
- Skill 工具调用：**是（`skill_invoked=yes`）** ｜ 调用时间：2026-12-02 20:49 ｜ args 摘要：`feature=specs/004-workspace-file-panel；scope=T019,T020,T021；受限：T022–T028 禁止；[X] 视为已完成；check-prerequisites -RequireTasks`
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（本会话重新真实调用 Skill 工具，未以“已加载/已读 SKILL.md”替代）
- 降级（如有）：无
- skill-runs 记录：`.sdd/state/skill-runs/004-workspace-file-panel.md` 第 19 行（2026-12-02 20:49）
- hook 检查：hooks no-op（`.specify/extensions.yml` 的 `hooks: {}`）
- Skill 协议产物：check-prerequisites `-Json -RequireTasks -IncludeTasks` → `FEATURE_DIR=specs/004-workspace-file-panel`；checklists `file-panel.md` 47/47、`requirements.md` 16/16 全勾选（PASS）；按受限范围收窄执行（R-SKL-06：仅 T019–T021，skill 结束时未声称全部任务完成）

## 问题与风险

- 未决问题：无
- 规格疑点：无阻塞。观察：外部引擎 `file.find` 可能返回目录条目（`FileEntryView.type='directory'`；本地后端仅返回文件），结果行点击目录不打开预览（`openFile` 既有语义仅文件）——数据模型允许该形态，属引擎匹配语义差异，留 converge/US4 观察，不影响 T019–T021。
- 风险：E2E 截图沿用既有 screenshot helper；右侧面板顶部「切换到上下文面板」tooltip 因悬停时机出现在 US3 截图中（既有 helper 行为，非本批改动），不影响断言；如 UX 评审要求可后续在 helper 增加 tooltip 等待（会改动既有截图，本批未动）。

## 边界自检

- 事实源（.sdd）未修改：是（requirements/architecture/adr/testing-standards/lessons 均未写）｜ spec.md 未修改：是 ｜ plan.md 未修改：是 ｜ assessment.md 未修改：不适用 ｜ constitution 未修改：是
- 本批外任务未触碰：是（T022–T028 保持 `[ ]`）
- 写入范围：本批源码/测试/E2E/截图 + tasks 勾选 + 本报告 + skill-runs 追加/回填；最小接线（i18n 键、搜索样式）见 Deviations
- 发现他人在工作区的未提交改动：无（提交前工作区仅本批变更与状态文件；未代提交他人内容）
- 既有 acceptance 截图未被改写：是（git status 仅新增 3 个 us3 文件）

## Deviations

1. `FilePanelState` 新增 `searching: boolean`（data-model §3 字段表之外；简报「搜索中细 spinner 不遮罩」所需；不持久化，初始 false，工作空间切换重置）。
2. `i18n/zh-CN.ts` 新增 6 键（searching/searchEmpty/searchEmptyHint/searchError/searchResultsAria/searchTruncatedHint）——T020 最小接线；既有 `searchTruncated` 键保持不变（format.test 断言未受影响）。
3. `styles.css` 新增 `.ric-file-search*` / `.ric-files__search-spinner` 样式——T020 最小接线；复用暖纸 tokens，无新色值。
4. 修改既有测试：`use-files.test.ts` 的 B3 过渡用例「keeps the query controlled while staying in tree mode for B3」被 T019 搜索行为用例替换（预期随任务推进而变化，非削弱；新增 8 用例覆盖防抖/竞态/错误/恢复，断言更严格）。其余既有用例零改动。
5. E2E 前置执行 `npm run build -w @riccon/desktop`（非 L4 档位；仅生成运行产物，不入库）。
6. 刷新重试复用 `onRefresh`：搜索模式下 `refresh()` 立即重跑当前搜索，不新增 IPC/控制器公开方法。

## 上下文状态

- 是否紧张/曾被压缩：否（新会话，B4 后按 R-SES-04 例行轮换；全程未压缩）
- 建议：lead 按例行轮换策略安排 B6（本会话可继续收尾，但按 R-SES-04 建议下一批新开会话）。
