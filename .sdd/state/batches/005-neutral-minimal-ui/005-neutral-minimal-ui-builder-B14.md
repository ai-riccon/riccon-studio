# 批次报告：005-neutral-minimal-ui / builder / B14

- 批次幂等号：005-ux-backlog-B14-20261203
- 执行会话：sessionId cbee29af-872b-5297-aace-e903b9c84e38（接续：同一 builder 会话，B13 → B14；B13 报告两处记录按 lead 核验已更正）
- 分支：iterate/005-ux-backlog ｜ 起始 HEAD：b47b23e（lead 派发提交）｜ 结束 HEAD：8489474（实现提交；本报告与 skill-runs 提交随后）
- 本批任务子集：T061, T062, T063, T064（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外任务未触碰：是；T001–T060 保持 [X]；未进入 converge）

## B13 报告更正（按 lead 指令）
- 执行会话 sessionId：`e0c85f4c-…`（lead 会话，误写）→ `cbee29af-872b-5297-aace-e903b9c84e38`（builder 会话）
- skill 调用时间：「约 12:18」→ `2026-12-03 12:25`（JSONL `cbee29af-...jsonl@2026-12-03T04:25:55.277Z`），并注明「lead 核验更正 2026-12-03」
- skill-runs 未改动（lead 已按 JSONL 更正 lead/builder 行）

## 变更与提交
- commit 哈希：
  - `43dc2ce` chore(005)：B13 报告更正
  - `8489474` feat(005)：B14 实现 + 测试 + 迭代证据 + tasks 勾选
  - 本报告与 skill-runs 记录单独提交
- 变更文件清单：
  - apps/desktop/src/renderer/app-shell/AppShell.tsx（修改：L5 覆盖层/常驻列标题与 aria-label 统一 `zhCN.layout.fileTree`；toggle 动作文案引用 `zhCN.layout.toggleFileTree`）
  - apps/desktop/src/renderer/i18n/zh-CN.ts（修改：`layout.fileTree` = 「工作区文件」）
  - apps/desktop/src/renderer/app-shell/__tests__/app-shell.test.ts（修改：L5 结构与源级契约断言，非削弱）
  - apps/desktop/src/renderer/home/__tests__/suggestions.test.ts（修改：fileTree 期望更新 + toggleFileTree 保持断言）
  - apps/desktop/e2e/neutral-ui.spec.ts（修改：T062/T063/T064 —— waitModelsLoaded 真实信号、新 US6 断言/截图/PII/尺寸校验；既有无删改）
  - apps/desktop/e2e/us8-models-usage.spec.ts（修改：+T060 模型页标题断言）
  - apps/desktop/e2e/file-panel.spec.ts（修改：+L5 预览列标题断言）
  - specs/005-neutral-minimal-ui/tasks.md（仅 T061–T064 勾选 [X]）
  - .sdd/features/005-neutral-minimal-ui/acceptance/iteration/（新增：7 张 PNG + manifest.json）
- 变更统计：代码/测试 +627/-17（16 文件）；迭代截图 7 张（≤1280 默认，1920 沿用既有例外）

## 实现要点（对照 plan §迭代变更落点 / ui-contract §6）
- T061：`file-tree-overlay` header span 与 role=dialog aria-label、`file-tree-column` title 与 aside aria-label 全部引用 `zhCN.layout.fileTree`（「工作区文件」）；关闭动作「关闭文件树」、顶栏开关「切换文件树」、FileTree 内部「工作区文件树」保持不变；`fileTreeOverlayAria` 保留未用（无行为影响）。
- T062：neutral-ui 新增 `US6：迭代视觉断言与证据截图`（1 用例覆盖）——M1 computed style（display grid / column-gap 11 / padding 14×15 / icon 30×30，均 ≤1px；icon 居左、title/description 同列、grid-row span 2）、L1 胶囊在 `ric-topbar__left` 且位于面包屑后/actions 不含胶囊、L2 chip 固定文案与提示卡外下方居中（gap ≥6、中心偏差 ≤2px）、L3 六项图标（`.ric-settings__nav-icon` aria-hidden + svg）与版本 footer（`Riccon Studio v<semver>`）及模型页/列表标题、L5 两类文件面板标题；`waitModelsLoaded` 因 B13 固定 chip 后旧信号失效，改为「填入探针文本 → 发送按钮可用」真实就绪判定；us8 与 file-panel 增必要标题断言；us1/us3/us4 经核对无受影响选择器/文案，未改动。
- T063（LOCAL-UI-006，无行为变更）：US6 断言 1024 非预览（文件面板打开）聊天列 440±1px（测量前等待侧栏 48→264 过渡稳定，T055 同类）、Composer selectors/actions 无叠压且无横向溢出、会话行文本严格等于标题（无时间/「空闲」等新增文案，`.ric-session__time/.ric-session__status` 数量 0）。
- T064：截图 7 张（home/chat/settings 1280×800；files 1920×1080；files 1280 降级态；files overlay 1280；preview-blocked 960×640）→ `acceptance/iteration/`；用例内校验 PNG IHDR 宽高、DOM PII（`homedir()`/`C:\Users\`/邮箱正则）并生成 `manifest.json`（sha256）；1920 例外沿用 `current.json.evidence.screenshot_width_exceptions`。

## 验证（档位必须标注）
- 档位：L0 + L1 全量；L2 定向为空；E2E 定向（7 spec）
- L0：`npm run typecheck` → PASS（main/web/tests 三 project 0 错误）；`npm run lint` → PASS
- L1：`npm run test:unit` → **949/949**（desktop 862/862 + shared 87/87；较 B13 942 基线净增 7、较 B13 收尾 948 净增 1：app-shell L5 源级契约用例）
- L2：**定向选择集为空**（本批仍为 renderer + E2E 测试与证据；无 IPC/main/preload/shared 映射项）；未跑 L3。
- E2E（定向，真实 Electron + 真实 opencode 引擎；`npm run build -w @riccon/desktop` 作为 E2E 前置，产物 out/ 不入库）：
  - 命令：`npm run test:e2e -w @riccon/desktop -- e2e/neutral-ui.spec.ts e2e/us7-ui-ux.spec.ts e2e/us8-models-usage.spec.ts e2e/file-panel.spec.ts e2e/us1-shell-engine.spec.ts e2e/us3-update-privacy.spec.ts e2e/us4-permissions.spec.ts`
  - 结果：**40/40 passed（3.4m）**；分 spec：neutral-ui 10/10、us7 1/1、us8 9/9、file-panel 11/11、us1-shell-engine 4/4、us3-update-privacy 4/4、us4-permissions 1/1
  - 迭代用例稳定性：US6 单跑通过（11.0s）→ 全量运行再次通过（11.0s），连续 2 次通过
  - 本批内自引入失败与修复（测试缺陷，非产品/非 flake）：①US1 因固定 chip 使 `waitModelsLoaded` 恒真 → 改为发送可用探针；②US6 overlay header 选择器 strict-mode（含关闭图标 span）→ `> span:first-child`；③1024 测宽遇侧栏 160ms 过渡 → 等待宽度稳定 264。修复后全绿。
- 新增测试明细：neutral-ui +1 用例（US6，内含约 40 组断言）；app-shell.test +1 用例（L5 源级契约）；另在既有用例内新增断言（suggestions/us8/file-panel）。
- flake 复跑：无 flake；一次性失败均为测试缺陷并已修复（见上），修复后 US6 连续 2 次通过、定向全套 40/40。
- 残留清理：E2E 用例 teardown 清理临时 userData/state/workspace（含 D:\riccon-acceptance-tmp\iteration-*）；**已跟踪验收基线副作用已恢复**（002/005 截图、003/004/005 performance.json 以 HEAD 内容还原）；**未跟踪副作用残留**：003/004 acceptance/screenshots 下 E2E 自动生成的新 PNG（写边界禁止删除 .sdd 其他文件，未提交；请 lead 决定清理），工作树其余仅本批变更。
- 截图清单（iteration/，manifest 记录宽高+sha256）：home-1280、chat-1280、settings-1280、files-1920、files-1280、files-overlay-1280、preview-blocked-960（共 7，均 ≤20MB 预算）。

## 非削弱声明（修改既有测试/断言，逐条）
1. `neutral-ui.spec.ts` `waitModelsLoaded`：旧断言「chip 不再含『无可用模型』」在 B13 固定 chip 后恒真、失去判定力；改为「输入探针后发送按钮可用」——与 `canSend = engineReady && modelReady` 的产品语义一致，覆盖范围不缩小且更强（原用例后续发送路径由该信号保护）。
2. `suggestions.test.ts`：`zhCN.layout.fileTree` 期望由「文件树」更新为「工作区文件」（T061/FR-037(h) 需求变更），并新增 `toggleFileTree === '切换文件树'` 保持断言（增强）。
3. `app-shell.test.ts`：既有断言全部保留；新增常驻列 aria-label/title 断言与 AppShell 源级契约（覆盖层与列同源 i18n、无硬编码 `<span>文件树</span>`、关闭动作保留）。纯增强。
4. `file-panel.spec.ts` / `us8-models-usage.spec.ts`：仅新增 L5/T060 断言，无删改。
5. `us1-shell-engine` / `us3-update-privacy` / `us4-permissions` / `us7-ui-ux`：经核对无受 B13/B14 影响的选择器/文案，**未修改**；定向执行全部通过。
6. `neutral-ui.spec.ts` 既有 9 用例断言未删改（仅 `waitModelsLoaded` 内部信号如上更新）。

## skill 执行证据
- 派发路径（简报给定）：MCP（`dispatch_path`）
- 执行的 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 12:40:04（+08；builder JSONL `cbee29af-...jsonl@2026-12-03T04:40:04.113Z`，tool call `call_00_fNSiEED3MkybllGUwX8Z0993`）｜args 摘要：`feature=specs/005-neutral-minimal-ui; batch=005-B14; scope=T061-T064` + 受限说明（[X] 视为已完成/不进入 converge/不改 main/preload/shared/不跑 L3 与全套 E2E）+ checklist 前置（三份全勾选）
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（B14 重新真实调用 Skill 工具，未以“已加载/已读 SKILL.md”替代）
- 降级（如有）：无（宿主正常）
- skill-runs 记录：`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 第 39 行（8 列，无未转义 `|`）
- hook 检查：`.specify/extensions.yml` hooks 为空 → hooks no-op；check-prerequisites `-Json -RequireTasks -IncludeTasks` ok（FEATURE_DIR 钉住，NO_PERSIST=1）
- skill 协议偏差（记档）：skill 默认「执行全部任务」语义按 R-SKL-06 显式收窄为 T061–T064。

## 问题与风险
- 未决问题：无
- 规格疑点：无（`zhCN.models.sectionHint` 003 旧文案仍待 lead 评估，B13 已记录）
- 风险：
  1. 003/004 acceptance/screenshots 的未跟踪副作用 PNG 留在工作树（未提交）；建议 lead 在核验后清理或加入忽略规则。
  2. US6 为长流程单用例（引擎启动 + 设置 Provider 拉取 + 多档位），依赖真实引擎；已加过渡稳定等待，converge 全套时若环境慢可观察超时（当前 11s，预算 300s）。
  3. E2E 使用 `out/` 构建产物（已随本批源码重建）；converge 终局须在最终 HEAD 重建后再跑 L4/L5。

## 边界自检
- 事实源（.sdd）未修改：是（仅 skill-runs 追加 1 行与本报告；B13 报告按 lead 指令更正）｜ spec.md 未修改：是 ｜ plan.md 未修改：是 ｜ assessment.md 未修改：不适用 ｜ constitution 未修改：是
- 本批外任务未触碰：是（T001–T060 未改；converge 未进入）
- 发现他人在工作区的未提交改动：无（开工工作区干净；E2E 副作用处理见风险 1）

## 上下文状态
- 是否紧张/曾被压缩：否（未触发压缩）
- 建议：可直接进入 converge 终局（L3 全量一次 + L4 构建 + L5 全套一次；最终 HEAD 以本批报告/skill-runs 提交后为准）。
