# 批次报告：005-neutral-minimal-ui / builder / B7

- 批次幂等号：005-B7（lead 派发号；简报明确以此为准）
- 执行会话：builder 子代理会话（lead 经 MCP 派发；本报告为唯一证据）
- 分支：005-neutral-minimal-ui ｜ 起始 HEAD：5f007cb（B7 派发提交；工作树干净，除 `.qoder/repowiki` 主机临时目录）｜ 代码提交 HEAD：7319087 ｜ 本报告 + skill-runs 随紧随其后的状态提交入库
- 本批任务子集：T031, T032, T033, T034, T035（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外任务 T036–T040 未触碰：是）

## 变更与提交

- commit 哈希：`7319087`（代码/测试/截图/tasks 勾选）；报告与 skill-runs 见后续状态提交
- 变更文件清单（15 files，+859/−462）：
  - `apps/desktop/src/renderer/settings/SettingsModal.tsx`（新增）— AntD Modal centered 1024×640（max calc(…-96px)）、左导航 216px 六项、右单列内容内部滚动；权限规则加载/撤销迁移；`SettingsTab`/`app:navigateSettings` 不变
  - `apps/desktop/src/renderer/settings/SettingsDrawer.tsx`（删除）+ 旧测试删除
  - `apps/desktop/src/renderer/settings/__tests__/settings-modal.test.tsx`（新增，5 用例）
  - `apps/desktop/src/renderer/settings/__tests__/settings-visual.test.tsx`（修改）— Modal/导航/Provider 行式样式契约
  - `apps/desktop/src/renderer/models/ProviderRow.tsx`（重排）— 头部（名称/状态/操作）+「连接方式」一行（method 标签仅一次）+「凭证」一行（脱敏/激活/删除）
  - `apps/desktop/src/renderer/models/__tests__/provider-row.test.tsx`（修改）— 行式结构/标签唯一/操作位置断言
  - `apps/desktop/src/renderer/App.tsx`（修改）— SettingsDrawer→SettingsModal（同一 `settingsOpen/settingsTab`，菜单事件复用）
  - `apps/desktop/src/renderer/i18n/zh-CN.ts`（修改）— 连接方式/凭证/OAuth 授权文案
  - `apps/desktop/src/renderer/styles.css`（修改）— 设置模态/导航/内容滚动 + Provider 行式；删除 Drawer/Tabs 样式
  - `apps/desktop/e2e/neutral-ui.spec.ts`（修改）— US5 段（齿轮/菜单双入口、六项、Provider 行式、1024/960 内部滚动）+ settings-1280 截图
  - `apps/desktop/e2e/us8-models-usage.spec.ts`（修改）— 设置入口/导航/关闭/溢出探针 Modal 化；header-model/agent → model-select/agent-select（非削弱）
  - `apps/desktop/e2e/us7-ui-ux.spec.ts`（修改）— 设置 Esc 断言按模态导航更新（非削弱）
  - `.sdd/features/005-neutral-minimal-ui/acceptance/screenshots/settings-1280.png`（新增，1280×800）
  - `specs/005-neutral-minimal-ui/tasks.md`（修改）— 仅勾选 T031–T035

## 验证（档位必须标注）

- 档位：**L0 全量 + L1 全量 + E2E 定向（neutral-ui US5、us8-models-usage、us7）**；未跑全套 E2E
- L0：`npm run typecheck` PASS；`npm run lint` PASS（0 error）
- L1：`npm run test:unit` → **924/924**（desktop 837/837，92 files；shared 87/87，6 files）。baseline 923 → +1（settings-modal 5 用例 vs 旧 drawer 4 用例；provider-row 数量不变）
- E2E（真实 Electron + 真实引擎、隔离 XDG；运行前 `npm run build -w @riccon/desktop`）：
  - `neutral-ui.spec.ts --grep "US5"` → **1/1 ×3 连续通过**（4.6s / 4.5s / 4.4s）
  - `us8-models-usage.spec.ts` → **9/9 ×2 连续通过**（49.7s / 47.3s）
  - `us7-ui-ux.spec.ts` → **1/1 ×2**（17.6s / 17.3s）
  - 截图：settings-1280 **1280×800**、`scale:'css'`；内容为设置模态（左导航六项 + 模型页 Provider 行式），Provider 方法/凭证均脱敏（无 key/路径/邮箱）→ PII PASS
- flake / 缺陷结论（均确定性，修复后连续绿）：
  1. US5 首跑：`getByRole('button', { name: '设置' })` 命中 HomeView「打开设置 → 模型」引导按钮（strict）→ 齿轮改 `exact:true`。
  2. US5 菜单入口：Menu walk 对 `submenu=null` 读取崩溃 → null 判断；随后发现顶层「关于」无 click（实际可点项在子菜单）→ 先递归子菜单。
  3. US5 菜单打开后 Esc 不关闭：菜单触发后焦点不在模态内（rc-dialog 键盘监听未触发）→ 先聚焦模态导航再 Esc。
  4. us8 首跑 3 分钟超时：批量替换误把 `openSettings` 内部改成自递归（无限等待）→ 重写 helper（齿轮 exact + <1024 展开侧栏回退）。
  5. us8 US2：`header-model/header-agent` 测试 id 随 B4 ChatHeader 删除已不存在 → 迁移到 `model-select`/`agent-select`（同语义展示；非削弱）。
  6. us7：设置 Esc 断言仍用 `role=tab` 且焦点不在模态 → 改导航按钮断言 + 先聚焦后 Esc（非削弱）。
- 残留清理：us8 写入的 003 acceptance 截图（models-*/state-*/chat-*）已移至仓库外临时目录（`%TEMP%/riccon-b7-003-evidence`）并恢复 `performance.json`；002 acceptance 已 `git restore`；004 未触碰 → 入库工作树 0 side-effect
- 其他：`.qoder/repowiki` 主机临时目录仍未入库（非本批产物）

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement（每批重新调用）
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 02:05｜args 摘要：`feature=specs/005-neutral-minimal-ui; scope=T031–T035（受限：T036–T040 不做）；checklists 53/53 + 16/16；L1 全量 + E2E {neutral-ui US5, us8, us7}；设置 IPC 不变`
- 通道：`Skill工具`；降级：无（Skill 工具正常，无宿主故障）
- skill-runs 记录：`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 第 19 行（builder B7 行）
- hook 检查：`.specify/extensions.yml` `hooks: {}` → hooks no-op
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks` → FEATURE_DIR=specs/005-neutral-minimal-ui；checklist：ui-refactor 53/53、requirements 16/16

## Deviations（均记录、均非削弱）

- **D1（T031 容器）**：AntD Modal 替换 Drawer；内容自绘左右结构（导航 216 + 内容区滚动），Esc/焦点依赖 Modal；内部再包 `role="dialog"` 以满足 UI contract `data-testid=settings-modal`/`aria-label=设置`（与 AntD 外层 dialog 并存）。
- **D2（T032 认证方式唯一）**：method 标签只在「连接方式」行渲染一次；OAuth 操作按钮可见文案统一「OAuth 授权」，aria-label 仍含 method 名（可访问性不降级）。
- **D3（T033 菜单入口）**：应用菜单无独立「设置」项；使用既有「关于」项（发送 `app:navigateSettings {tab:'about'}`）作为菜单入口，打开同一模态并定位「关于」；未新增快捷键/菜单项。
- **D4（T034 <1024 入口）**：960 下侧栏收起，E2E 先点顶栏「展开侧栏」再点齿轮（helper 回退）；未新增顶部设置按钮（符合 FR-036(c)）。
- **D5（T035 us8 迁移）**：`header-model/header-agent`（ChatHeader 已删）→ `model-select/agent-select`（Composer 工具栏同名选择器）；Drawer 选择器/关闭/无横向溢出探针改为 Modal 导航/关闭/`.ric-settings__content`（断言语义保持一致）。
- **D6（us7 更新）**：设置 Esc 断言由 `role=tab` 改为导航按钮 + 先聚焦（Modal 菜单打开时焦点不在内容区）；其他 Tab/对比度断言不变。
- **D7（截图副作用）**：us8 生成的 003 验收截图移出仓库（保留于系统临时目录备查），`performance.json` 恢复；未改变 003 证据基线。

## 问题与风险

- 未决问题：无
- 规格疑点：无
- 风险：① 设置模态内层 role=dialog 与外层 AntD dialog 构成嵌套 dialog，T036 a11y 审计可复核（如需可改为在外层设置 aria-label）；② <1024 设置入口需先展开侧栏（无顶栏入口，符合顶栏仅面包屑/状态/面板开关）；③ 960×640 模态高度 544（vh−96），内容内部滚动已由 E2E 断言；④ `.qoder/repowiki` 临时目录仍为主机产物

## 边界自检

- 事实源（.sdd）未修改：是（仅 skill-runs 追加、本报告新增、005 acceptance 截图按 T034 入库）｜ spec/plan/research/data-model/contracts 未修改：是 ｜ constitution 未修改：是
- 设置 IPC 未变：是（仅渲染层容器与布局；六项调用不变）
- 本批外任务未触碰：是（tasks.md 仅 T031–T035 勾选）
- 发现他人未提交改动：仅 `.qoder/repowiki/knowledge/.zh.tmp-*` 主机临时目录（未代提交）；002/003/004 acceptance 已恢复/清理
- 禁止动作：未 push、未跑全套 E2E、未建分支、未改 `.specify`/`.qoder/skills`

## 上下文状态

- 是否紧张/曾被压缩：否（单会话完成，无压缩）
- 建议：B8（T036–T040 Polish）可继续派发；本批无交接遗留
