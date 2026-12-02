# 批次报告：004-workspace-file-panel / builder / B8

- 批次幂等号：004-B8（以委派简报声明为准）
- 执行会话：由 lead 会话 `85541337-bc22-44b3-af1c-68a84e22e7b7` 委派（子代理会话；B7 后按 R-SES-04 新开会话，无前序对话记忆，全量磁盘重读；**本会话未发生压缩**）
- 分支：004-workspace-file-panel ｜ 开工 HEAD：`4b893f0`（converge R1 后 lead 状态提交；开工工作树干净）｜ 派发提交：`b55f4d8`（lead「主编排交接状态落盘（B8 已派发）」，会话期间出现，仅 `.sdd/state/current.json` + `state-log.md`，未触碰本批文件）｜ 产品 commit：**`ea92565`** ｜ 证据提交（本报告 + skill-runs 回填）紧随其后
- 本批任务子集：T029, T030, T031, T032（与 tasks.md 勾选一一对应：**是**；tasks.md 32/32 全勾选、0 未勾选）
- [X] 跳过语义确认：是（本批外 T001–T028 未重做且保持 `[X]`；未新增任务、未触碰本批外任务）

## 变更与提交

- 产品 commit：`ea92565`（fix(004): B8 converge 修复（us7 Tab/外部搜索/对比度/消失刷新）；23 文件，+315/−61，含产品/测试/验收产物与 tasks 勾选）
- 变更文件清单（23 个）：
  - `apps/desktop/e2e/us7-ui-ux.spec.ts`（修改 T029：Tab 序列改为「收起侧栏（精确 2px）→ 打开工作区文件（aria-label + 焦点环）→ 设置」；保留 Esc 关闭设置抽屉与对比度断言）
  - `apps/desktop/src/main/files/engine-backend.ts`（修改 T030：`client.file.find` 传 `type:'file'`；返回条目防御性过滤 `type!=='file'`；`truncated` 以过滤后条目计算）
  - `apps/desktop/src/main/files/__tests__/engine-backend.test.ts`（修改 T030：既有 truncation 断言补 `type:'file'`；新增目录条目防御过滤 + 过滤后 truncated 语义 1 例）
  - `apps/desktop/src/renderer/theme/tokens.css`（修改 T031：新增局部 token `--ric-text-muted: #646b78`、`--ric-warning-text: #8f5d12`；`--ric-text-tertiary` 语义不变）
  - `apps/desktop/src/renderer/styles.css`（修改 T031：`__meta`/`__crumb-root`/`__line-number`/`__details`/`__path` → muted；`__notice`/`.ric-file-search__notice` → warning-text）
  - `apps/desktop/e2e/file-panel.spec.ts`（修改 T031：新增有效背景对比度探针 `measureContrasts`；US5 覆盖 7 个元素断言 ≥4.5）
  - `apps/desktop/src/renderer/files/useFiles.ts`（修改 T032：预览 `FILE_NOT_FOUND` → 保留错误/重试并自动重载文件所在目录；根层为根目录）
  - `apps/desktop/src/renderer/files/__tests__/use-files.test.ts`（修改 T032：自动刷新移除条目 + 无循环、嵌套目录、工作空间切换竞态 3 例；既有 1 例重写为自动刷新语义）
  - `specs/004-workspace-file-panel/tasks.md`（勾选 T029–T032）
  - `.sdd/features/004-workspace-file-panel/acceptance/screenshots/`（重拍 13 张：us1-browse-expanded、us1-empty-workspace、us2-binary-preview、us2-image-preview、us2-text-preview、us2-truncated、us3-search-empty、us3-search-truncated、us3-search-unique、us4-context-menu-directory、us4-context-menu-file、us5-keyboard-preview、us5-responsive）
  - `.sdd/features/004-workspace-file-panel/acceptance/performance.json`（全套重生成；`pass=true`，2026-12-02 22:14 新样本）
- 变更统计：`git diff --stat` 源码/测试 8 文件 +267/−13（另 tasks 勾选 4 行与验收产物重拍；见 Deviations D-B8-4）

## 验证（档位必须标注）

- 档位：**L0 静态 + L1 全量 + 单元定向闭包（renderer/files + renderer/app-shell + main/files + main/ipc/files.test）+ L2 定向（IPC 契约）+ 定向 E2E（002 us7 + 本特性 file-panel 全套 US1–US5）**；未跑 L3、未跑全套 E2E 套件（属 converge 终局）；build 仅作 E2E 前置
- L0：`npm run typecheck` → PASS（desktop main/web/tests 三 tsconfig + shared）；`npm run lint` → PASS（0 error/0 warning）
- L1 全量：`npm run test:unit` → **830/830 通过**（desktop **746/746**（83 文件）+ shared **84/84**（6 文件））
  - 基线 827（desktop 743 + shared 84）→ 本批 **+3**（engine-backend +1、use-files +2；shared 不变）
- 单元定向闭包：`npx vitest run --config vitest.config.ts src/renderer/files src/renderer/app-shell src/main/files src/main/ipc/__tests__/files.test.ts`（apps/desktop）→ **179/179 通过**（17 文件）
- L2 定向：`npx vitest run --config vitest.integration.config.ts tests/integration/ipc-contract.test.ts`（apps/desktop）→ **7/7 通过**
- 定向 E2E（真实 Electron + 真实 opencode 引擎 2.4.3，隔离 userData/XDG/临时工作空间）：
  - T029：`npx playwright test --config e2e/playwright.config.ts us7-ui-ux.spec.ts` → **1/1 通过，连续两轮**（22.4s / 17.0s）
    - 首轮失败为**新增断言作者口径**：AntD Button 使用自身 focus-visible 环（实测 outlineWidth 2.66667px），初始断言写死 `2px`；修正为「outlineStyle ≠ none 且宽度 ≥2px」后连续两轮通过。**非产品缺陷、非测试 flake、未弱化任何既有断言**（首 Tab 精确 2px、Esc、对比度断言原样保留）
  - T031/T032：`npx playwright test --config e2e/playwright.config.ts file-panel.spec.ts` → **11/11 通过**（31.1s，含 US5 新增对比度断言与性能用例）；无失败、无 flake、未复跑
- build（E2E 前置）：`npm run build -w @riccon/desktop` → PASS（main/preload/renderer；CSS 48.86 kB；`out/` 为 gitignore 产物）
- 新增测试明细：
  - `apps/desktop/src/main/files/__tests__/engine-backend.test.ts`：13 → 14（+1「requests files only and defensively drops directory entries…」；既有 truncation 用例补 `type:'file'`，属契约收紧非削弱）
  - `apps/desktop/src/renderer/files/__tests__/use-files.test.ts`：32 → 34（净 +2：自动刷新移除条目+无循环、嵌套目录定位；另 1 例由「手动 refresh 移除条目」重写为「自动刷新移除条目」，见 D-B8-3）
  - E2E 断言新增：us7 第二/第三 Tab 焦点与 aria-label；file-panel US5 覆盖 7 个元素的对比度断言
- T030 真实引擎探针（隔离 XDG + models.dev seed + 临时工作空间；`Service.ensure` 产品同款拉起，`Service.stop` 停止；脚本运行后删除）：
  - 原始输出（节选，逐字）：
    ```json
    "src": {
      "noType": ["directory:src\\", "file:src/needle-inner.ts"],
      "filesOnly": ["file:src/needle-inner.ts"],
      "dirsOnly": ["directory:src\\"]
    },
    "needle": {
      "noType": ["file:needle-file.txt", "file:src/needle-inner.ts", "file:unique-needle-target.txt"],
      "filesOnly": ["file:needle-file.txt", "file:src/needle-inner.ts", "file:unique-needle-target.txt"],
      "dirsOnly": []
    }
    ```
  - 结论：`type:'file'` 被引擎尊重且必要——**无 `type` 时 `query='src'` 返回 `directory:src\`**（F2 成立，点击目录搜索行无动作）；`type:'directory'` 仅返回目录；客户端 `type:'file'` + 防御过滤与本地后端语义对齐。空目录（`needle-dir`）不出现在 find 结果（引擎以文件/路径匹配驱动）；`query='dir'` 走引擎模糊匹配（客户端不二次改写，符合 R2）
- T031 对比度实测（WCAG 相对亮度公式；修正前=converge-report F3 计算值，修正后=当前 token 色值计算值；E2E US5 在真实 Electron 中各元素断言 ≥4.5 通过）：

  | 元素 | 底色 | 修正前 | 修正后 |
  |---|---|---|---|
  | `.ric-file-preview__meta` | #ffffff | 2.54:1（#9ca3af） | **5.36:1**（#646b78） |
  | `.ric-file-preview__crumb-root` | #ffffff | 2.54:1（#9ca3af） | **5.36:1**（#646b78） |
  | `.ric-file-preview__line-number` | #ffffff | 2.54:1（#9ca3af） | **5.36:1**（#646b78） |
  | `.ric-file-preview__details` / `__path` | #f5f6f2 | 2.34:1（#9ca3af） | **4.94:1**（#646b78） |
  | `.ric-file-preview__notice` | #ffffff | 3.64:1（#b7791f） | **5.61:1**（#8f5d12） |
  | `.ric-file-search__notice` | #f5f6f2 | 4.45:1（#6b7280） | **5.17:1**（#8f5d12） |

- 截图：13 张受影响检查点按当前 HEAD 重拍（见清单）；抽查 us2-text-preview（meta/面包屑/行号）、us2-binary-preview（details/path）、us3-search-truncated（搜索提示）确认新色生效、无破版；`us3-search-truncated` 的 tooltip 入镜为 HEAD 旧图既存现象（已对比确认非回归）
- flake 复跑：us7 见上（断言口径修正后连续两轮）；file-panel 全套一次通过（无失败）；L1/L2/闭包均首跑通过
- 残留清理：引擎进程（本仓库二进制）计数 **0**；本批 E2E 临时目录新增 **0**（`$TEMP/riccon-e2e-*` 中 105 个均为 22:00 前历史遗留，非本批产生、未代清理）；探针脚本已删除、探针临时目录 0；`apps/desktop/test-results`（失败轮产物）已删除；无容器/卷

## skill 执行证据

- 派发路径（简报给定）：MCP（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-02 22:07（批次开工首步；本会话无系统时钟留痕，为工序顺序近似值，随后首个命令即 check-prerequisites）｜args 摘要：`feature=specs/004-workspace-file-panel; scope=T029,T030,T031,T032（受限：仅本批、[X] 视为已完成、不得新增任务、checklists 未勾选即停）；输入 plan/spec/research/data-model/contracts/quickstart + converge-report/design-decisions/sdk-facts + testing-standards v1.5.0 + 宪法；check-prerequisites -Json -RequireTasks -IncludeTasks`
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（本批为新会话独立真实调用，未以“已加载/已读 SKILL.md”替代）
- 降级（如有）：无（宿主 Skill 工具正常可用）；SKILL.md 路径（只读参照）：`C:\Users\<user>\.qoder-cn\skills\speckit-implement\SKILL.md`
- skill-runs 记录：`.sdd/state/skill-runs/004-workspace-file-panel.md` 第 23 行（2026-12-02 22:07 追加）
- hook 检查：`.specify/extensions.yml` `hooks: {}` → **hooks no-op**
- 关键脚本输出摘要：
  - `check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（钉住 `SPECIFY_FEATURE_DIRECTORY=specs/004-workspace-file-panel`、`NO_PERSIST=1`）→ `FEATURE_DIR=D:\Development\riccon-studio\specs\004-workspace-file-panel`；`AVAILABLE_DOCS=[research.md, data-model.md, contracts/, quickstart.md, tasks.md]`
  - checklist 门：`file-panel.md` 47/47、`requirements.md` 16/16 → PASS 自动继续（未修改 checklist）
  - 范围偏差说明：skill 默认语义为「执行全部任务」，本批按简报以 User Input 显式收窄至 T029–T032；skill 结束未误执行/未触碰本批外任务（符合 R-SKL-06 记档偏差）

## Deviations

- D-B8-1（T031 最小接线）：新增局部 token `--ric-text-muted`（#646b78）与 `--ric-warning-text`（#8f5d12）于 `apps/desktop/src/renderer/theme/tokens.css`——T031 原文允许“必要时新增局部 token”；`--ric-text-tertiary`（占位/禁用）与 `--ric-warning`（边框/图标）语义保持不变。
- D-B8-2（T029 新增断言口径）：us7 第二 Tab 焦点环断言采用「`outlineStyle ≠ none` 且宽度 ≥2px」而非写死 `2px`——AntD Button 使用自身 focus-visible 环（真实 Electron 实测 2.66667px）；首 Tab 精确 `2px`、Esc 关闭、对比度断言均原样保留。属新增断言的口径选择，**不构成对任何既有断言的削弱**。
- D-B8-3（T032 既有用例重写）：`use-files.test.ts` 既有用例「reloads the current directory after a file disappeared (refresh drops the entry)」按 T032 行为重写为「自动刷新移除条目」并新增无循环断言；**非削弱**（由手动 refresh 改为自动触发，且断言更强：自动刷新 + 读取/列表无额外循环 + 竞态丢弃）。
- D-B8-4（T031 E2E 副作用）：`file-panel.spec.ts` 全套运行重生成 `performance.json`（T027 证据）与 13 张 004 验收截图；performance 阈值/断言未改且 `pass=true`；截图按 T031 要求重拍（含未直接受色值影响的检查点，属全套运行的正常重拍）。
- D-B8-5（002 截图恢复）：us7 运行改写 9 个 002 acceptance PNG（既有截图副作用），已用 `git show HEAD:<path>` 全部恢复（`git status` 0 变更），未纳入提交。

## 问题与风险

- 未决问题：无
- 规格疑点：无
- 风险/观察：
  1. `--ric-warning` 保持原值仅用于边框/图标（非文字）；`--ric-text-tertiary` 未改（占位/禁用语义保留）。**T031 清单外**的 `.ric-file-preview__crumb-sep`（`aria-hidden` 装饰分隔符，白底 2.54:1）与 `.ric-file-preview__placeholder`（secondary on subtle ≈4.45:1，空预览占位）未改动——如 auditor 认为需覆盖，建议由 lead 追加任务，不在本批扩围。
  2. 外部模式 `find` 语义已由真实引擎探针确认（`type:'file'` 必要）；空目录不被 find 命中属引擎行为，不影响 US3（结果行均为文件、可打开预览）。
  3. 验收截图设备像素 1920×1200/1536×1152（DPR 1.5）为 converge 观察 #5 既存事实，待验收阶段规范化，非本批改动。
  4. `performance.json` 由全套 E2E 重新生成（含 US1–US5 全流程），样本与 B7 不同属正常；`pass=true`、阈值未改。
  5. us7 首轮失败仅为新增断言口径（见上），修正后连续两轮通过；无产品代码变更为修复该失败。

## 边界自检

- 事实源（.sdd requirements/architecture/adr/testing-standards/lessons）未修改：是 ｜ spec.md 未修改：是 ｜ plan.md 未修改：是 ｜ assessment.md：不适用 ｜ constitution 未修改：是
- `.qoder/skills/*` 与 `.specify/*` 未修改：是（本批无写入）
- checklists 未修改：是（只读扫描）
- 本批外任务未触碰：是（T001–T028 保持 `[X]`，未重做/未改写）
- 002/003 验收截图未提交变更：是（us7 副作用的 9 个 002 PNG 已用 `git show HEAD:<path>` 恢复，`git status` 0 变更）
- 发现他人在工作区的未提交改动：无（开工工作树干净；E2E/构建产物均为 gitignore）

## 上下文状态

- 是否紧张/曾被压缩：**否**（本会话未触发压缩；上下文使用中等）
- 建议：本批为 converge 修复收尾，下一轮 converge/终局可继续同会话或新开（按 lead 轮换策略）；无需强制轮换
