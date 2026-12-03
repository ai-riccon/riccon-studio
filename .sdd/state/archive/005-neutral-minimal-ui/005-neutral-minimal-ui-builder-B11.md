# 批次报告：005-neutral-minimal-ui / builder / B11（converge-fix R3）

- 批次幂等号：005-B11（lead 派发号；简报明确以此为准）
- 执行会话：builder 子代理会话（lead 经 MCP 派发；本报告为唯一证据）
- 分支：005-neutral-minimal-ui ｜ 起始 HEAD：`b6cb57a`（简报给定；会话期间 lead 派发状态提交 `fff11fc`，仅 `.sdd/state`，本批在其之上提交）｜ 代码提交 HEAD：`e376d22`
- 本批任务子集：T051（与 tasks.md 勾选一一对应：是；勾选自检 51/51、0 未勾选）
- [X] 跳过语义确认：是（仅修复 converge R3 追加 1 项；未进入 R4/审计；未跑全套 E2E；本批外任务未触碰：是）

## 变更与提交

- commit 哈希：`e376d22`（代码/测试/tasks 勾选，5 files +98/−11）；本报告与 skill-runs 追加行随紧随其后的状态提交入库
- 变更文件清单：
  - `apps/desktop/src/renderer/styles.css`（修改）— 新增 `.ant-tag.ant-tag-gold { color: var(--ric-warning-text) }`；注释记录 blue/red/默认已满足 AA
  - `apps/desktop/e2e/fixtures/contrast.ts`（修改）— 新增 `includeDisabledControls`（Provider 只读行即使 `aria-disabled` 也纳入扫描）
  - `apps/desktop/e2e/neutral-ui.spec.ts`（修改）— T048 设置段拆分 `settings-engine` + 新增 `settings-models`；模型页 Provider 行扫描、gold Tag/图标语义断言；`waitForUiSettle` 仅等待有限时长动画
  - `apps/desktop/src/renderer/settings/__tests__/settings-visual.test.tsx`（修改，+1 用例）— gold/green Tag 覆盖与四态 `tagColor`/状态图标源级契约
  - `specs/005-neutral-minimal-ui/tasks.md`（修改）— 仅勾选 T051（51/51）

## 修复内容与证据（T051）

- **AA 修复**：AntD 预设 `ant-tag-gold`「需认证」文字 `#D48806` on `#FFFBE6` = **2.76:1**（12px）→ 覆盖为 `--ric-warning-text` `#8F5D12` = **5.40:1**。
- **其余状态 Tag 核对**（真实 AntD v5 预设色计算）：
  - connected/凭据激活绿：已有 `.ant-tag.ant-tag-green` → `--ric-accent-ink` = **5.70:1**（预设绿 3.37:1 不达标，B10 已覆盖）
  - no-auth 蓝 `ant-tag-blue` = **5.50:1**（无需覆盖）
  - engine failure/red `ant-tag-red` = **5.07:1**（无需覆盖）
  - disabled/默认 Tag（无预设色）= **18.07:1**（无需覆盖）
  - method/凭据 Tag 默认色 = 18.07:1
- **语义保持**：Provider 状态 Tag 仍为「图标 + 文案」；`providerStatusMeta` 四态 `green/gold/undefined/blue` 未改动；E2E 断言 needs-auth Tag 含「需认证」且存在 1 个 `.anticon`。
- **扫描扩展**：T048 在设置-引擎页扫描后切换「模型」页，等待 `models-section`/`provider-row`/gold Tag 可见，随后：
  1. `collectTextContrastViolations(window)` 全量扫描设置-模型页（0 违规）；
  2. `collectTextContrastViolations(window, { rootSelector: '[data-testid="provider-list"]', includeDisabledControls: true })` 覆盖 Provider 行内**全部可读文本与所有 `.ant-tag`**（含只读 `aria-disabled` 行）0 违规；
  3. 断言 `[data-testid="provider-row"] .ant-tag` 数量 > 0 且包含 `ant-tag-gold`。
- **真实 Electron 证据**：T048 模型页扫描 0 违规（gold 覆盖生效）；截图仅测试临时证据，已按简报恢复，最终由 auditor R4 重拍。

## 验证（档位必须标注）

- 档位：**L0 全量 + L1 全量 + E2E 定向（neutral-ui 9 例含 T048；us8 9 例）+ 构建（E2E 前置）**；未跑全套 E2E、未跑 L3；L2 不适用（变更仅 renderer 样式/测试与 E2E 辅助，无 main/IPC/共享契约变更）。
- L0：`npm run typecheck` PASS（desktop 3 tsconfig + shared）；`npm run lint` PASS（0 error）。
- L1：`npm run test:unit` → **942/942**（desktop 855/855，92 files；shared 87/87，6 files）。baseline 941 → **+1**（`settings-visual` 新增 T051 用例）。
- 构建（E2E 前置）：`npm run build -w @riccon/desktop` PASS。
- E2E（真实 Electron + 真实 opencode 引擎 v2.4.3 + 隔离 userData/XDG；mock 仅作模型后端）：
  - `npx playwright test --config e2e/playwright.config.ts neutral-ui.spec.ts` → **9/9 PASS**（49.5s；US2/US1/US3/US4/US5/T048/T037/T038/T039）。
  - `npx playwright test --config e2e/playwright.config.ts us8-models-usage.spec.ts` → **9/9 PASS**（49.5s；Provider 状态/凭证、默认模型、会话切换、用量、三档截图）。
  - T048 稳定性：模型页扩展首次运行因 `waitForUiSettle` 计入模型页无限 spinner/脉冲动画而超时（非对比度失败）；修正为仅等待有限时长动画后连续 **3/3 PASS**（6.5s ×3），随后全量 neutral-ui 通过。
- 新增测试明细：
  - L1：`settings/__tests__/settings-visual.test.tsx` +1（T051 Tag 覆盖与四态契约）。
  - E2E：T048 增加设置-模型页全量扫描 + Provider 行范围扫描 + gold Tag/图标语义断言（强化，非新增用例数；neutral-ui 仍 9 例）。
- flake 复跑：上述一次超时为测试等待逻辑（无限动画），修复后 T048 连续 3 次绿 + 全量 neutral-ui 绿；无产品行为 flake，无重跑变绿放行。
- 残留清理：
  - neutral-ui 重写 005 截图/`performance.json` → `git restore` 恢复 HEAD；us8 生成 003 新截图与 `performance.json` → 新截图移至仓库外 `%TEMP%/riccon-b11-003-evidence`、`performance.json` 已恢复；工作树 0 验收基线改动。
  - 测试引擎进程：系统 OpenCode/opencode-cli 进程均为用户自装（12-01/12-02 启动，命令行不含 `riccon-e2e-`），本批无遗留测试引擎/端口；临时 userData/XDG 由 fixture 清理。
- 反测试作弊自检（R-SEC-01）：无削弱/删除/跳过既有用例；新增断言验证真实行为（真实 DOM 对比度扫描、Tag 类型/图标、CSS 覆盖）；无空断言。

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement（每批重新调用）
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 08:05｜args 摘要：`feature=specs/005-neutral-minimal-ui; batch=005-B11; scope=T051（受限：仅执行唯一未勾选任务；[X] 视为已完成；不进入 R4/审计；不做全套 E2E）；inputs=spec/plan/data-model/contracts/ui-contract + converge-report R3 + r3-aa-t050-A/r3-goldtag-t050-B`
- 通道：`Skill工具`；降级：无（Skill 工具正常，无宿主故障）
- 每批重新调用确认：是（本批开工即真实调用 Skill 工具，未以「已加载/已读 SKILL.md」替代）
- skill-runs 记录：`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 末尾 builder B11 行
- hook 检查：`.specify/extensions.yml` `hooks: {}` → before/after implement 均 hooks no-op
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireSpec -RequireTasks -IncludeTasks` → `FEATURE_DIR=...\specs\005-neutral-minimal-ui`，AVAILABLE_DOCS 完整；checklist：ui-refactor **53/53**、requirements **16/16**（全勾选，未触发停止门）

## Deviations（均记录、均非削弱）

- **D1（扫描口径）**：`contrast.ts` 新增 `includeDisabledControls`，使 Provider 只读行（`aria-disabled`）的状态 Tag 与说明文本也纳入 AA 扫描；默认行为对其它调用不变。
- **D2（T048 结构）**：设置扫描拆为 `settings-engine` 与 `settings-models` 两段；新增 Provider 行范围扫描与 gold Tag/图标断言；原设置扫描断言保留。
- **D3（settings-visual）**：以源级契约同步 CSS 覆盖与四态 `tagColor`（node 环境无法计算真实 AntD 预设色）；真实对比度由 E2E 扫描覆盖。
- **D4（截图重拍延后，按简报）**：T051 任务文本提及重拍；lead 简报明确最终截图由 auditor R4 重拍，本批产生的截图副作用已恢复/移出仓库。
- **D5（测试等待逻辑）**：`waitForUiSettle` 过滤无限循环动画（spinner/脉冲），只等待有限时长过渡；不改变扫描阈值与产品样式。

## 问题与风险

- 未决问题：无
- 规格疑点：无（T051 修复与 converge-report R3、SC-019/NFR-013、FR-038(c) 一致；未改事实源/契约）
- 风险：
  1. gold/green Tag 覆盖为全局 AntD 预设类；若未来新增 gold/green Tag 均复用深色文字，视觉略深于 AntD 预设（AA 合规要求）。
  2. blue/red/默认依赖 AntD v5 预设色（实测 5.50/5.07/18.07）；未来升级 AntD 时 R4/后续专项应重扫。
  3. T048 模型页断言要求存在 needs-auth Provider（当前隔离引擎配置稳定提供 OpenCode needs-auth）；若引擎 provider 集变化需同步调整测试夹具。
  4. `.qoder/repowiki` 主机临时目录仍未跟踪（非本批产物，未代提交）。

## 边界自检

- 事实源（`.sdd/requirements.md`/`architecture.md`/`adr/`/`testing-standards.md`/`lessons.md`）未修改：是 ｜ spec.md 未修改：是 ｜ plan.md/research.md/data-model.md/contracts 未修改：是 ｜ assessment.md：不适用 ｜ constitution 未修改：是
- 仅写允许范围：T051 源/测试、tasks.md 勾选、`.sdd/state/batches/…/B11` 报告、`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 追加/回填行；005/003 验收基线未入库改动
- 本批外任务未触碰：是
- 发现他人在工作区的未提交改动：无（仅 `.qoder/repowiki` 主机临时目录，未代提交）
- 禁止动作：未 push、未建分支、未跑全套 E2E、未执行 converge/审计、未改 `.specify`/`.qoder/skills`

## 上下文状态

- 是否紧张/曾被压缩：否（单会话完成，无压缩记录）
- 建议：lead 核验后接续 auditor converge R4（复核 T051 并重拍最终验收截图）
