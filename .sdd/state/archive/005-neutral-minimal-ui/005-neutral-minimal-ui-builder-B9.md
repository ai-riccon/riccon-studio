# 批次报告：005-neutral-minimal-ui / builder / B9（converge-fix）

- 批次幂等号：005-B9（lead 派发号；简报明确以此为准）
- 执行会话：builder 子代理会话（lead 经 MCP 派发；本报告为唯一证据）
- 分支：005-neutral-minimal-ui ｜ 起始 HEAD：`b858a1e`（简报给定；会话期间 lead 追加派发状态提交 `a86261d`，仅 `.sdd/state` 2 文件，本批在其之上提交）｜ 代码提交 HEAD：`9a643b9`
- 本批任务子集：T044, T045, T046, T047（与 tasks.md 勾选一一对应：是；勾选自检 47/47、0 未勾选）
- [X] 跳过语义确认：是（仅修复 converge R1 追加 4 项；未进入 R2/审计；未跑全套 E2E；本批外任务未触碰：是）

## 变更与提交

- commit 哈希：`9a643b9`（代码/测试/tasks 勾选，16 files +597/−24）；本报告与 skill-runs 追加行随紧随其后的状态提交入库
- 变更文件清单：
  - `apps/desktop/src/renderer/settings/focus.ts`（新增）— T044 焦点编排纯函数（打开→导航首项/容器；关闭→打开前元素，`isConnected=false` 跳过）
  - `apps/desktop/src/renderer/settings/SettingsModal.tsx`（修改）— 打开后 `setTimeout(0)` 焦点入对话框（`data-settings-nav-item` 首项）、关闭恢复焦点；容器 `ref + tabIndex={-1}`；仍为外层唯一 `role=dialog`
  - `apps/desktop/src/renderer/settings/__tests__/settings-modal.test.tsx`（修改，+5 用例）— 焦点计划单测 4 例 + 源级接线断言；单一 dialog role 断言保留
  - `apps/desktop/src/renderer/sessions/session-actions.ts`（修改）— 新增 `resolveNewSessionDirectory`：真实目录原样；scratch/未选真实目录 → `workspaces:createScratch` 新目录（T045）
  - `apps/desktop/src/renderer/App.tsx`（修改）— 新建会话提交走新编排（setWorkspaceState/新目录 createSession/updateActiveSelection/merge+reload）；T047 新增 `createSessionDisabledReason` 传参
  - `apps/desktop/src/renderer/sessions/SessionSidebar.tsx`（修改）— T047 新建按钮 `disabled`/`aria-disabled`/`title` 可读原因；有工作空间/scratch 时可用
  - `apps/desktop/src/renderer/sessions/__tests__/sidebar.test.tsx`（修改，+1 用例）— 禁用/启用结构断言
  - `apps/desktop/src/renderer/sessions/__tests__/scratch-lifecycle.test.tsx`（修改，+4 用例）— `resolveNewSessionDirectory` 真实/scratch/null/失败四态
  - `apps/desktop/src/renderer/app-shell/layout.ts`（修改）— T046 预览态手动展开护栏 `resolveSidebarMode`（不得比断点推导更展开）+ 导出 `canExpandSidebar`（264+640+560=1464）
  - `apps/desktop/src/renderer/app-shell/AppShell.tsx`（修改）— rail 展开按钮 `disabled + title`；`toggleSidebar` 逻辑护栏；顶栏透传禁用态
  - `apps/desktop/src/renderer/app-shell/WorkbenchTopbar.tsx`（修改）— `sidebarExpandDisabled/…Reason` 可选 props（hidden 态展开入口禁用）
  - `apps/desktop/src/renderer/app-shell/__tests__/layout.test.ts`（修改，+4 用例）— 1248/1280/1024 manual full 回退、≥1464 保持 full、`canExpandSidebar`；既有「1248 preview manual full=full」期望改为 `rail`（见 Deviations D1）
  - `apps/desktop/src/renderer/app-shell/__tests__/app-shell.test.ts`（修改，+2 断言）— 预览态禁用/原因、画布态可展开
  - `apps/desktop/src/renderer/styles.css`（修改）— `.ric-icon-button:disabled`、`.ric-sidebar__new:disabled`、`.ric-settings-modal:focus` 样式
  - `apps/desktop/e2e/neutral-ui.spec.ts`（修改）— US1（T047 首启禁用/scratch 后恢复）、US3（T046 1280/1024 尝试展开无溢出 + 会话≥640）、US4（T045 6b 步：索引+1/新旧目录各 1 会话/重启 3 会话）、US5（T044 两入口直接 Esc + 焦点在对话框内 + 关闭回齿轮）、T037（960 画布展开无溢出）
  - `specs/005-neutral-minimal-ui/tasks.md`（修改）— 仅勾选 T044–T047（47/47）

## 验证（档位必须标注）

- 档位：**L0 全量 + L1 全量 + L2 定向（`workspaces:*` 闭包）+ E2E 定向（neutral-ui 8 例 + us7；闭包补选 us8 + us1）+ L4 构建**；未跑全套 E2E、未跑 L3
- L0：`npm run typecheck` PASS（desktop 3 tsconfig + shared）；`npm run lint` PASS（0 error）
- L1：`npm run test:unit` → **939/939**（desktop 852/852，92 files；shared 87/87，6 files）。baseline 925 → **+14**（settings-modal +5、scratch-lifecycle +4、layout +4、sidebar +1）
- L2（定向，选择集来源：简报指定 + `.sdd/testing-standards.md` `main/workspace/**`/`workspaces:*` 闭包）：
  - `cd apps/desktop && npx vitest run --config vitest.integration.config.ts tests/integration/ipc-contract.test.ts tests/integration/workspace-session.test.ts` → **13/13 PASS**
- L4（构建）：`npm run build -w @riccon/desktop` PASS（electron-vite 三进程产物；E2E 前构建，真实 Electron 启动即运时验证）
- E2E（真实 Electron + 真实 opencode 引擎 v2.4.3 + 隔离 userData/XDG + mock 仅作模型后端）：
  - `npx playwright test --config e2e/playwright.config.ts neutral-ui.spec.ts us7-ui-ux.spec.ts` → **9/9 PASS**（neutral 8/8 + us7 1/1；43.0s+22.8s，首跑即绿）
  - 复跑稳定性：`neutral-ui.spec.ts` 第二轮 → **8/8 PASS**（43.0s；连续两轮绿，无 flake）
  - 闭包补选（依据：testing-standards v1.6.0 `renderer/settings/** → us8 定向`；新建按钮影响 US1 流程）：`us8-models-usage.spec.ts us1-workspace-sessions.spec.ts` → **11/11 PASS**（59.7s）
  - T044 真实按键证据：齿轮/菜单打开后轮询焦点位于 `[data-testid="settings-nav"]` 内 → 直接 `Escape` → 模态隐藏；齿轮路径关闭后 `activeElement` aria-label=「设置」；小窗 1024/960 循环仍绿
  - T045 真实数据证据：scratch 会话内新建 → `getState().scratchWorkspaces` +1、`activeWorkspacePath` 切换为新目录且旧目录引擎会话仍 1、新目录 1；重启后侧栏 3 条聚合（乙/丙/重建），切真实目录后临时会话 0 混入
  - T046 真实布局证据：1248 rail / 1024 hidden 展开入口 `toBeDisabled` + `force` 点击尝试后 `documentElement.scrollWidth ≤ innerWidth+1`、会话列 ≥640；1920/1560/1464 既有断言保持绿
  - T047 证据：首启无工作空间按钮 disabled + title 含「工作空间」；主页发送建 scratch 后 `toBeEnabled`
- 新增测试明细：`settings-modal.test.tsx` 5、`scratch-lifecycle.test.tsx` 4、`layout.test.ts` 4、`sidebar.test.tsx` 1（合计 +14）；E2E 新增/强化断言见上（US1/US3/US4/US5/T037）
- flake 复跑：无失败；neutral-ui 连续两轮 8/8、9/9 均绿 → 判定确定性；us8/us1 单轮全绿（未改动其语义）
- 残留清理：
  - us7 写 002 acceptance 截图 → `git restore` 已恢复；neutral-ui 重写 005 截图/`performance.json` → `git restore` 恢复 HEAD（manifest 未变；最终验收由 auditor 重拍）
  - us8 生成 003 acceptance 截图 10 张 + `performance.json` → 截图移至仓库外 `%TEMP%/riccon-b9-003-evidence`、performance.json 已恢复 → 入库工作树 0 side-effect
  - 未遗留测试引擎进程（当前 OpenCode.exe 均为用户自装桌面端 12-01/12-02 启动，非本批产物）；T039 临时目录测试内自清
- 反测试作弊自检（R-SEC-01）：无削弱/删除/跳过既有用例；无空断言；新增断言均验证真实行为（R-TST-05：无硬编码易腐化事实，会话数按索引/目录动态读取）

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement（每批重新调用）
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 02:53｜args 摘要：`feature=specs/005-neutral-minimal-ui; scope=T044–T047（受限：仅执行本批，[X] 视为已完成；不得执行本批外任务；checklists 未勾选即停止）；inputs=spec/plan/data-model/contracts/ui-contract + converge-report R1; batch=005-B9`
- 通道：`Skill工具`；降级：无（Skill 工具正常，无宿主故障）
- 每批重新调用确认：是（本批开工即真实调用 Skill 工具，未以「已加载/已读 SKILL.md」替代）
- skill-runs 记录：`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 末尾 builder B9 行
- hook 检查：`.specify/extensions.yml` `hooks: {}` → before/after implement 均 hooks no-op
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireSpec -RequireTasks -IncludeTasks` → `FEATURE_DIR=D:\Development\riccon-studio\specs\005-neutral-minimal-ui`，AVAILABLE_DOCS 完整；checklist：ui-refactor **53/53**、requirements **16/16**（全勾选，未触发停止门）

## Deviations（均记录、均非削弱）

- **D1（既有测试期望更新，非削弱）**：`layout.test.ts` 原断言「1248 预览态 manual full → full」正是 T046 缺陷行为，改为 `rail`（并在 1024 断言 full/rail → hidden、≥1464 → full、canExpandSidebar 真值表）——断言更严格。
- **D2（E2E US5 关闭路径重构）**：菜单入口由「先点击导航再 Esc」改为「焦点轮询在对话框内 + 直接 Esc」；齿轮入口同样先直接 Esc 再重开做六项/Provider/截图断言；小窗循环保留点击导航后 Esc。均为按 T044 增强，无删除既有断言。
- **D3（E2E US4 计数调整）**：新增「scratch 内新建」步骤后会话数 2→3（含重启断言），并新增索引/目录隔离/重启可见断言；原断言语义保留。
- **D4（实现形态）**：`canExpandSidebar` 为 `layout.ts` 新增导出纯函数（未改 `WorkbenchLayout` 字段，data-model §4.1 不变）；设置焦点逻辑抽至 `settings/focus.ts` 纯函数便于 node 单测（E2E 覆盖真实 DOM 行为）。
- **D5（L2/E2E 闭包补选）**：简报 E2E 选择集为 neutral-ui + us7；按 testing-standards v1.6.0 映射补选 `us8-models-usage`（`renderer/settings/**`）与 `us1-workspace-sessions`（新建按钮流程），均为受影响旧特性定向 spec，结果全绿。
- **D6（测试残留恢复）**：E2E 重写的 002/005 验收基线与 us8 生成的 003 截图/performance 已恢复/移出仓库（见「残留清理」）。

## 问题与风险

- 未决问题：无
- 规格疑点：无（4 项修复与 converge-report R1 发现、FR-037(b)/038(a)/039(f)/040(a)/041(c)、NFR-014 一致；未改事实源/契约）
- 风险：
  1. rc-dialog 关闭动画结束可能把焦点移至 sentinelStart（仍位于对话框内，Esc 语义不受影响）；E2E 两入口直接 Esc 已实测通过。
  2. 焦点恢复依赖打开前 `activeElement` 仍挂载；元素已卸载时 helper 跳过恢复（不抛错）。
  3. 预览态 `<1464` 展开入口禁用 + 布局层双护栏；若后续产品要求覆盖层展开侧栏，需另行规格（本次按 T046 允许选项①）。
  4. `.qoder/repowiki` 主机临时目录仍未跟踪（非本批产物，未代提交）。

## 边界自检

- 事实源（`.sdd/requirements.md`/`architecture.md`/`adr/`/`testing-standards.md`/`lessons.md`）未修改：是 ｜ spec.md 未修改：是 ｜ plan.md/research.md/data-model.md/contracts 未修改：是 ｜ assessment.md：不适用 ｜ constitution 未修改：是
- 仅写允许范围：T044–T047 源/测试、tasks.md 勾选、`.sdd/state/batches/…/B9` 报告、`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 追加行；验收基线（005 screenshots/manifest/performance、002/003 证据）未入库改动
- 本批外任务未触碰：是
- 发现他人在工作区的未提交改动：无（仅 `.qoder/repowiki` 主机临时目录，未代提交）
- 禁止动作：未 push、未建分支、未跑全套 E2E、未执行 converge/审计、未改 `.specify`/`.qoder/skills`

## 上下文状态

- 是否紧张/曾被压缩：否（单会话完成，无压缩记录）
- 建议：lead 核验通过后按 converge R2 接续（同 HEAD 重跑 `/speckit-converge` 复核 4 项修复）
