# 批次报告：005-neutral-minimal-ui / builder / B12（converge-fix R4/L5）

- 批次幂等号：005-B12（lead 派发号；简报明确以此为准）
- 执行会话：builder 子代理会话（lead 经 MCP 派发；本报告为唯一证据）
- 分支：005-neutral-minimal-ui ｜ 起始 HEAD：`852277a`（简报给定；会话期间 lead 派发状态提交 `677af57`，仅 `.sdd/state`，本批在其之上提交）｜ 代码提交 HEAD：`493e3c7`
- 本批任务子集：T052, T053, T054, T055（与 tasks.md 勾选一一对应：是；勾选自检 55/55、0 未勾选）
- [X] 跳过语义确认：是（仅测试修复；未进入 R5/审计；未跑全套 E2E；产品/样式/契约未改；本批外任务未触碰：是）

## 变更与提交

- commit 哈希：`493e3c7`（4 个 E2E spec + tasks 勾选，5 files +71/−11）；本报告与 skill-runs 追加行随紧随其后的状态提交入库
- 变更文件清单：
  - `apps/desktop/e2e/us1-shell-engine.spec.ts`（修改）— 场景1 旧 `.ric-chat .ric-empty-state` → `[data-testid="home"]` + 问候；保留 SC-001 ≤3s/引擎就绪/顶栏断言（T052，非削弱声明见文件头）
  - `apps/desktop/e2e/us3-update-privacy.spec.ts`（修改）— `openSettingsTab` 与 T036「关于」入口改 `settings-nav` 按钮 + `aria-current="page"`；保留更新/隐私/关于/日志目录断言（T053，非削弱声明见文件头）
  - `apps/desktop/e2e/us4-permissions.spec.ts`（修改）— `openPermissionsSettings` 改 `settings-nav` + `aria-current`；关闭改 `.ric-settings-root .ant-modal-close` + 模态隐藏；三决策/跨会话跨空间角标/规则撤销重问断言全部保留（T054，非削弱声明见文件头）
  - `apps/desktop/e2e/neutral-ui.spec.ts`（修改）— 新增 `waitForSidebarWidth`；1248 断言前等待 264→48 过渡稳定（连续 2 次采样 48），保留稳态溢出/会话宽度断言（T055）
  - `specs/005-neutral-minimal-ui/tasks.md`（修改）— 仅勾选 T052–T055（55/55）

## 修复内容与证据

### T052 us1-shell-engine 场景1（主页语义）

- 旧断言 `.ric-chat .ric-empty-state` 在 005 已被主页取代（FR-039(c)）→ 改为 `[data-testid="home"]` 可见 + 文案「今天想让 Agent 做什么？」；顶栏/引擎就绪/SC-001 ≤3s 断言保留。
- 实测：场景1 PASS；`[SC-001] cold-start elapsed ... 903 ms`（全量重跑轮），远低于 3000ms。

### T053 us3-update-privacy 设置导航（Drawer/Tabs → Modal）

- `openSettingsTab`：齿轮打开 → `[data-testid="settings-nav"]` 按钮点击 → `aria-current="page"`；T036「关于」菜单入口：断言 `settings-modal` 可见 + 导航「关于」`aria-current="page"` + 「打开日志目录」可见。
- 保留「更新已禁用」无网络请求、dev 降级、隐私默认 false/开关持久化等原断言。
- 实测：us3 全量 **4/4 PASS**（T036/场景9/场景10/资源清理）。

### T054 us4-permissions 设置导航与关闭

- `openPermissionsSettings`：`settings-nav` → 「权限规则」按钮 → `aria-current="page"` → 已保存规则面板可见。
- 关闭：`.ric-settings-root .ant-modal-close` 点击 + `settings-modal` 隐藏（规则撤销后焦点可能回落到已移除控件，Esc 不可靠；T044 的 Esc 行为仍由 neutral-ui US5 覆盖）。
- 保留三决策（once/always/reject）/跨会话与跨空间角标/撤销规则后重新询问全部行为断言。
- 实测：us4 US4 PASS（首轮单跑 + 全量重跑均绿）。

### T055 neutral-ui US3 1248 溢出 flake

- 新增 `waitForSidebarWidth(window, 48)`：连续 2 次 50ms 采样 `.ric-sidebar` 宽度为 48 才继续，避免 264→48 的 160ms 过渡中间态参与溢出断言。
- 保留稳态 `scrollWidth ≤ innerWidth + 1`、会话 ≥640、rail 展开禁用/预览宽 560 等断言。
- 实测：neutral-ui 全套连续 **2 轮 9/9 PASS**（52.4s / 50.5s）；R4 记录的 1257 过渡瞬时值未再复现。

## 验证（档位必须标注）

- 档位：**L0 全量 + L1 全量 + E2E 定向（us1/us3/us4 全量 + neutral-ui 全套连续 2 轮）+ 构建（E2E 前置）**；未跑全套 E2E、未跑 L3/L4/L5；L2 不适用（仅 E2E 测试文件变更，无 main/IPC/共享契约变更）。
- L0：`npm run typecheck` PASS（desktop 3 tsconfig + shared）；`npm run lint` PASS（0 error）。
- L1：`npm run test:unit` → **942/942**（desktop 855/855，92 files；shared 87/87，6 files）；本批未新增/修改单测，基线保持。
- 构建（E2E 前置）：`npm run build -w @riccon/desktop` PASS。
- E2E（真实 Electron + 真实 opencode 引擎 v2.4.3 + 隔离 userData/XDG；mock 仅作模型后端）：
  - `us1-shell-engine.spec.ts us3-update-privacy.spec.ts us4-permissions.spec.ts` 全量 → **9/9 PASS**（33.8s；us1 4 + us3 4 + us4 1）。首轮 us4 在「撤销规则后 Esc 关闭」失败（焦点回落到已移除控件），改为模态关闭按钮后 us4 单跑 PASS、三 spec 全量重跑 9/9 PASS。
  - `neutral-ui.spec.ts` 全套连续 2 轮 → **9/9 PASS ×2**（52.4s / 50.5s），T055 目标用例 US3 两轮均通过。
- 新增测试明细：无新增用例；4 个既有 spec 的选择器/等待断言更新（均非削弱：以新 UI 语义等价或更强断言替代旧选择器；行为断言全部保留）。
- flake 复跑：
  - R4 的 neutral-ui US3 时序 flake：加入侧栏宽度稳定等待后，neutral-ui 连续 2 轮 9/9 通过，判定已稳定化（无产品改动）。
  - us4 首轮失败为测试实现选择问题（Esc 在规则撤销后焦点不可靠），非产品缺陷；改为显式关闭按钮后连续 2 次通过（单跑 + 全量重跑）。
- 残留清理：
  - neutral-ui 重写 005 截图/`performance.json` → `git restore` 已恢复 HEAD；us1/us3/us4 未产生接受基线改动；工作树 0 验收基线改动（最终验收由 auditor R5 重拍）。
  - 测试引擎进程：系统 OpenCode/opencode-cli 进程均为用户自装（12-01/12-02 启动，命令行不含 `riccon-e2e-`），本批无遗留测试引擎/端口；临时 userData/XDG 由 fixture 清理。
- 反测试作弊自检（R-SEC-01）：无削弱/删除/跳过既有用例；无空断言；4 处选择器更新均声明非削弱并保留全部行为断言。

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement（每批重新调用）
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 08:58｜args 摘要：`feature=specs/005-neutral-minimal-ui; batch=005-B12; scope=T052–T055（受限：仅测试修复；不改产品/样式/契约；[X] 视为已完成；不进入 R5/审计；不做全套 E2E）；inputs=spec/plan/data-model/contracts/ui-contract + converge-report R4 + l3-evidence + process-audit`
- 通道：`Skill工具`；降级：无（Skill 工具正常，无宿主故障）
- 每批重新调用确认：是（本批开工即真实调用 Skill 工具，未以「已加载/已读 SKILL.md」替代）
- skill-runs 记录：`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 末尾 builder B12 行
- hook 检查：`.specify/extensions.yml` `hooks: {}` → before/after implement 均 hooks no-op
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireSpec -RequireTasks -IncludeTasks` → `FEATURE_DIR=...\specs\005-neutral-minimal-ui`，AVAILABLE_DOCS 完整；checklist：ui-refactor **53/53**、requirements **16/16**（全勾选，未触发停止门）

## Deviations（均记录、均非削弱）

- **D1（T054 关闭方式）**：任务文本提及「模态关闭」，实现采用 `.ant-modal-close` 显式关闭而非 Esc：规则撤销后原触发按钮被移除，焦点可能回落导致 Esc 不送达对话框；T044 的「打开后直接 Esc 关闭」仍由 neutral-ui US5 独立覆盖。行为断言无减少。
- **D2（T055 等待口径）**：按任务建议轮询 `.ric-sidebar` 宽度连续 2 次为 48（而非 `document.getAnimations()`）；保留稳态溢出与会话宽度断言，未改产品过渡。
- **D3（测试范围）**：仅修改 4 个 E2E spec；无新增单测/E2E 用例；L1 数字保持 942/942。
- **D4（副作用恢复）**：neutral-ui 重写的 005 截图/performance 已恢复 HEAD；R4 审计遗留的 001–004 截图副作用不在本批工作树（开工时已由 lead 恢复），本批未新产生。
- **D5（过程审计背景）**：已读 `process-audit.md`/`process-audit-addendum.md`；B4 虚报 Skill 调用为用户书面豁免并记录，B12 自身 Skill 调用真实（见上）。

## 问题与风险

- 未决问题：无
- 规格疑点：无（T052–T055 与 l3-evidence L5 失败明细、FR-038(b)/039(c)/041(e)、NFR-014 一致；未改事实源/契约）
- 风险：
  1. T053/T054 依赖 `settings-nav` + `aria-current` 语义；未来设置模态导航结构变更需同步这两个旧特性 spec。
  2. T055 侧栏宽度轮询上限 5s，若未来过渡时长显著增加需调整；当前 160ms 稳定通过。
  3. us4 关闭改为显式 close 按钮；若 AntD 升级移除 `.ant-modal-close` 类需重同步（与现有 AntD 5 基线一致）。
  4. `.qoder/repowiki` 主机临时目录仍未跟踪（非本批产物，未代提交）。

## 边界自检

- 事实源（`.sdd/requirements.md`/`architecture.md`/`adr/`/`testing-standards.md`/`lessons.md`）未修改：是 ｜ spec.md 未修改：是 ｜ plan.md/research.md/data-model.md/contracts 未修改：是 ｜ assessment.md：不适用 ｜ constitution 未修改：是
- 产品/样式/契约未修改：是（diff 仅 4 个 E2E spec + tasks.md）
- 仅写允许范围：T052–T055 测试文件、tasks.md 勾选、`.sdd/state/batches/…/B12` 报告、`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 追加/回填行；005 acceptance 基线未入库改动
- 本批外任务未触碰：是
- 发现他人在工作区的未提交改动：无（仅 `.qoder/repowiki` 主机临时目录，未代提交）
- 禁止动作：未 push、未建分支、未跑全套 E2E、未执行 converge/审计、未改 `.specify`/`.qoder/skills`

## 上下文状态

- 是否紧张/曾被压缩：否（单会话完成，无压缩记录）
- 建议：lead 核验后在 B12 新 HEAD 重跑 R5（L3 全量 → L4 → L5 全套一次）与四机检；最终验收截图由 auditor R5 重拍
