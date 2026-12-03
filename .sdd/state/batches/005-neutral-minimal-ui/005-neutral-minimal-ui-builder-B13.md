# 批次报告：005-neutral-minimal-ui / builder / B13

- 批次幂等号：005-ux-backlog-B13-20261203
- 执行会话：sessionId cbee29af-872b-5297-aace-e903b9c84e38（新开：MCP 委派会话，接续 005 迭代 B13）
- 分支：iterate/005-ux-backlog ｜ 起始 HEAD：eb8a7bf（开工核对；开工后 lead 并行推进 0fb088b/a3b9430 两个纯 `.sdd` 提交）｜ 结束 HEAD：3efaa18（实现提交；本报告与 skill-runs 提交随后）
- 本批任务子集：T056, T057, T058, T059, T060（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外任务未触碰：是；T061–T064 保持未勾选）

## 变更与提交
- commit 哈希：3efaa18（实现 + 测试 + tasks 勾选）；本报告与 skill-runs 记录单独提交
- 变更文件清单：
  - apps/desktop/src/renderer/styles.css（修改）
  - apps/desktop/src/renderer/home/HomeView.tsx（修改）
  - apps/desktop/src/renderer/home/__tests__/home-view.test.tsx（修改）
  - apps/desktop/src/renderer/app-shell/WorkbenchTopbar.tsx（修改）
  - apps/desktop/src/renderer/app-shell/__tests__/app-shell.test.ts（修改）
  - apps/desktop/src/renderer/sessions/Composer.tsx（修改）
  - apps/desktop/src/renderer/sessions/__tests__/composer.test.tsx（修改）
  - apps/desktop/src/renderer/settings/SettingsModal.tsx（修改）
  - apps/desktop/src/renderer/settings/__tests__/settings-modal.test.tsx（修改）
  - apps/desktop/src/renderer/settings/__tests__/settings-visual.test.tsx（修改）
  - apps/desktop/src/renderer/models/__tests__/model-list.test.tsx（修改）
  - apps/desktop/src/renderer/i18n/zh-CN.ts（修改）
  - specs/005-neutral-minimal-ui/tasks.md（仅 T056–T060 勾选 [X]）
- 变更统计：+440/-208，文件 13 个（Composer.tsx 含整块缩进调整；`git diff --ignore-all-space` 语义变更仅 6+/3-：wrapper 包裹 + 提示移出工具栏）

## 实现要点（对照 plan §迭代变更落点）
- T056（M1/LOCAL-UI-001）：`.ric-home__suggestion` 两列 grid（`30px minmax(0,1fr)`、column-gap 11、row-gap 2、padding 14×15）；icon 30×30 `grid-row: 1 / span 2`；title/description 右列；标题 13px/500、描述 11.5px/1.5（对齐原型 `shared/base.css .suggestion`）；DOM 顺序与点击行为不变。
- T057（L1/LOCAL-UI-002）：`session-status-pill` 移入 `ric-topbar__left`（面包屑 `</nav>` 之后）；`ric-topbar__actions` 仅面板开关；`.ric-topbar__left` 改 `flex: 0 1 auto`、面包屑改 `flex: 0 1 auto`、胶囊 `flex: none`，保证「胶囊紧跟面包屑」且长标题仍省略。
- T058（L2/LOCAL-UI-003）：Composer 新增 `.ric-composer-wrap` 包裹输入卡，提示 `<div class="ric-composer__hint">` 移到卡外、wrap 内（`margin: 7px auto 0; text-align: center; font-size: 11px`），流式态不显示（原型对齐）；`.ric-composer-wrap` 承载原 T042 的 `width: calc(100% - 48px); max-width: 720; margin: 8px auto 16px`，主页 wrap 归零；主页 chip 固定 `zhCN.home.modelChip`「Riccon Agent · 默认」，删除 `describeHomeModel` 与仅其使用的 i18n 键（`modelDefaultFallback`/`noModel`）；`HomeViewProps.defaultModel` 保留（App 装配兼容，注释声明不再参与 chip）。
- T059（L3/LOCAL-UI-004）：NAV_ITEMS 增六项 AntD 线性图标（Control/Sync/Thunderbolt/SafetyCertificate/Key/InfoCircle），渲染于 `aria-hidden` 的 `.ric-settings__nav-icon` 容器；nav 底部 `.ric-settings__nav-foot` 显示 `Riccon Studio v<appVersion>`（`window.riccon.app.getInfo()`，空值/异常返回 null 隐藏）；纯函数 `settingsVersionLabel` 承载格式与隐藏语义。
- T060（L3/LOCAL-UI-004）：`zhCN.models.sectionTitle` = 「模型」、`zhCN.models.listTitle` = 「可用模型」；不新增「查看模型」入口（断言 not.toContain）。

## 验证（档位必须标注）
- 档位：L0 + L1 全量；L2 定向为空；E2E 本批未跑
- L0：`npm run typecheck` → PASS（tsc 三个 project：main/web/tests 均 0 错误）；`npm run lint` → PASS（0 错误）
- L1：`npm run test:unit` → **948/948**（desktop 92 文件 861/861 + shared 6 文件 87/87）；基线 942/942（855+87）→ 净增 6 个用例
- L2：**定向选择集为空**，理由：本批仅 renderer 组件结构/CSS/i18n/测试断言，未触及 IPC、main、preload、shared 契约、引擎/文件服务；按 `.sdd/testing-standards.md` 闭包映射无 L2 映射项（`renderer/**` 行映射为 `vitest related`，已由 L1 全量覆盖）。未跑 L3（属 auditor converge）。
- E2E：**本批未跑**（简报要求；断言同步属 T062/B14，避免旧断言噪声）。风险见下节。
- 新增测试明细：
  - home-view.test.tsx：+2（固定 chip 文案三态；建议卡 DOM 顺序 icon→title→description）+ 新增 grid CSS 契约 1 个 describe；删除 `describeHomeModel` 辅助函数用例 1 个（函数按任务删除，见非削弱声明）
  - composer.test.tsx：+3（提示在卡外 wrap 内且在 footer 之后；流式态隐藏提示；wrap/hint CSS 契约）
  - settings-modal.test.tsx：+2（导航图标映射 + aria-hidden；版本 footer 源级契约与隐藏语义）
  - app-shell.test.ts：既有用例内新增顺序/样式断言（无新增用例）
  - settings-visual.test.tsx / model-list.test.tsx：既有用例内新增图标/footer/list 标题断言
- flake 复跑：无产品/测试 flake；L1 最终连续 2 次全绿（948/948）。本批开发中曾出现一次自引入失败：settings 测试直接 import SettingsModal 使 node 型 `tsconfig.tests.json`（无 DOM lib）报错，已改为源级契约断言，修复后 L0 连续 2 次 PASS（非产品缺陷）
- 残留清理：是（无容器/卷；仅 /tmp 下测试日志，仓库工作区仅本批变更）

## 非削弱声明（修改既有测试/断言，逐条）
1. `home-view.test.tsx`：原「默认模型 chip 显示 Echo（Riccon Mock）/引擎默认」断言按 FR-039(e) 迭代要求改为三态均断言固定文案「Riccon Agent · 默认」（更强的新行为断言）；删除 `describeHomeModel` 用例因该函数按任务删除（死代码清理，行为由 chip 三态用例覆盖）；保留 `hasEnabledModel` 及其用例。
2. `home-view.test.tsx` 无模型用例：原断言 chip 文案「无可用模型」改为断言 chip 文案不变 + 发送禁用 +「设置 → 模型」引导（Clarifications 2026-12-03 明确要求）。
3. `composer.test.tsx`：既有提示文案断言保留；新增卡外位置/流式隐藏/CSS 断言，纯增强。
4. `app-shell.test.ts`：既有顶栏断言全保留，新增 DOM 顺序（pill > 面包屑结束、pill < actions、actions 不含 pill）与 CSS 断言，纯增强。
5. `settings-modal.test.tsx`：ModelsSection 标题断言由「Provider 与凭证」更新为「模型」+「可用模型」+ `<h5>` 结构 + 不新增「查看模型」（T060 需求变更）；不直接 import SettingsModal（其依赖 window/document，node 型 `tsconfig.tests.json` 无 DOM lib，直接 import 会破坏基线 L0——已实测并在测试内注释说明），沿用该文件既有「源级契约」惯例并新增图标/footer 断言。
6. `settings-visual.test.tsx` / `model-list.test.tsx`：仅新增断言，无删减。

## skill 执行证据
- 派发路径（简报给定）：MCP（`dispatch_path`）
- 执行的 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 12:25（证据：builder 会话 JSONL `cbee29af-...jsonl@2026-12-03T04:25:55.277Z`）｜args 摘要：`feature=specs/005-neutral-minimal-ui; batch=005-B13; scope=T056-T060` + 受限说明（[X] 视为已完成/不执行批外任务/不跑 L3/E2E/纯 renderer）+ checklist 前置（20/20 等三份全勾选）
- 记录更正：lead 核验更正 2026-12-03（原 sessionId 误写为 lead 会话；调用时间由「约 12:18」更正为 12:25，依据 JSONL 时间戳）
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（真实调用 Skill 工具，未以“已加载/已读 SKILL.md”替代）
- 降级（如有）：无（宿主正常，无故障）
- skill-runs 记录：`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 第 37 行（8 列，args/结果内无未转义 `|`）
- hook 检查：`.specify/extensions.yml` hooks 为空 → hooks no-op；check-prerequisites `-Json -RequireTasks -IncludeTasks` ok（FEATURE_DIR 钉住 specs/005-neutral-minimal-ui，NO_PERSIST=1）
- skill 协议偏差（记档）：skill 默认语义为「执行 tasks.md 全部任务」，本批按 R-SKL-06 在 User Input 显式收窄为 T056–T060；skill 结束时声称的完成范围以本报告为准。

## 问题与风险
- 未决问题：无
- 规格疑点：无（`zhCN.models.sectionHint` 仍为 003 时期「模型列表与默认模型在后续提供」的旧文案；T060 范围仅标题，未改，建议 lead 评估是否另立任务清理）
- 风险：
  1. E2E 未跑：`us7-ui-ux.spec.ts` 对照扫描仍以 `.ric-composer__hint` 选择器全局定位（位置变化不影响存在性）；`neutral-ui.spec.ts` 主页 chip 仅断言不含「无可用模型」（固定文案后恒真）；设置导航新增版本 footer 文本可能影响未用到的 `settings-nav` 文本断言。均需 T062/B14 定向校验 + converge 全套把关。
  2. 版本 footer 依赖 `app:getInfo` 运行时返回；失败路径经源级契约断言，真实 Electron 下的显示需 T062 截图复验。
  3. M1 计算样式（icon 30×30/column-gap 11/padding 14×15）本批以 CSS 契约断言覆盖；≤1px 真机实测归 T062。

## 边界自检
- 事实源（.sdd）未修改：是（仅 `.sdd/state/skill-runs/` 追加 1 行与本报告落盘）｜ spec.md 未修改：是 ｜ plan.md 未修改：是 ｜ assessment.md 未修改：不适用 ｜ constitution 未修改：是
- 本批外任务未触碰：是（T061–T064 未改；E2E spec、AppShell、main/preload/shared 未改）
- 发现他人在工作区的未提交改动：无（开工 `git status --porcelain` 为空；期间 lead 的 0fb088b/a3b9430 为已提交状态文件）

## 上下文状态
- 是否紧张/曾被压缩：否（未触发压缩）
- 建议：B14 可继续；E2E 断言同步（T061–T062）需按本批新 DOM/文案更新后定向执行。
