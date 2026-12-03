# L3 / L4 / L5 终局证据：005-neutral-minimal-ui（converge R4）

- 执行 HEAD：`5e0a992373af9f1973f8eea0cf713a5034c5a73e`（L3/L4/L5 同一 HEAD；产品/测试代码最后提交 `e376d22`，其后仅 `.sdd`/状态提交；审计期间 lead 零提交）
- 顺序：L3 → L4 → L5（L5 失败后按 flake 政策复跑失败用例；本轮未修改产品/测试/构建）
- 原始日志：`acceptance/audit/final/l3-raw.log`、`l4-raw.log`、`l5-raw.log`、`l5-rerun-raw.log`
- **结论：L3 PASS、L4 PASS；L5 FAIL（34 passed / 4 failed / 12 did not run）→ gate③ 阻断，追加 T052–T055；修复后须重跑 L3/L4/L5（测试变更使本轮 L3 证据失效）**

## 1. L3 全量回归（唯一一次全量）

- 命令：`npm run typecheck && npm run lint && npm run test:unit && npm run test:integration`（根无 `test:all` 脚本；采用项目既定 L3 口径，同 004 l3-evidence；覆盖 desktop+shared 的 L0+L1+L2 全量）
- 开始/结束：2026-12-03T08:23:34+08:00 → 08:24:45（exit 0，71s）
- 结果（原始输出摘录）：
  - typecheck（desktop 3 tsconfig + shared）：PASS（无错误输出）
  - lint（eslint .）：PASS（无告警/错误）
  - unit：desktop **Test Files 92 passed / Tests 855 passed (855)**；shared **Test Files 6 passed / Tests 87 passed (87)**
  - integration：**Test Files 7 passed / Tests 26 passed | 1 skipped (27)**（1 skipped 为 `engine-lifecycle` 既有条件跳过；含 `ipc-contract` 7/7、`workspace-session` 6/6、`messages-prompt` 4/4、`engine-update` 3/3、`update-restart` 1/1、`external-server` 4/4、`engine-lifecycle` 1 passed+1 skipped）
  - 合计：**968 passed / 969 执行**（分母含条件 skipped 为 969；1 skipped 既有）
- flake：无；单次通过，无复跑
- 资源清理：集成测试使用隔离 XDG_STATE_HOME/随机端口；结束无残留测试引擎/端口（`us2-update-external` 自带“本仓库引擎进程为 0”清理断言）
- 备注：在正确命令前有一次 `npm run test:all`（根）**命令解析失败**（根无该脚本，未执行任何测试）；不计为全量运行，日志保留于同文件（START 08:23:08 段）

## 2. L4 构建与运行时加载

| 步骤 | 命令 | 结果 |
|---|---|---|
| 构建 | `npm run build -w @riccon/desktop` | PASS（exit 0；electron-vite 三进程产物；renderer CSS 76.25 kB / JS 3,105.27 kB） |
| Electron 启动探针 | `node .audit-tmp/l4-probe.mjs`（隔离临时 userData/XDG_STATE/DATA/CACHE/CONFIG + 随机端口；models.dev seed 复用） | title=**Riccon Studio**；status=**引擎就绪（v2.4.3）**；首窗 **396ms**；引擎就绪 **829ms**；cleanup done（`acceptance/audit/final/l4-startup.json`） |

- 时间：2026-12-03T08:25:0x → 08:25:26（exit 0）
- 说明：单实例与安全基线由既有 E2E/单测覆盖；本轮 L4 覆盖构建链路与构建产物运行时加载（启动→首窗→引擎就绪）。

## 3. L5 全套 E2E（唯一一次全套）

- 命令：`npm run test:e2e -w @riccon/desktop`（12 个 spec；workers=1 / retries=0）
- 开始/结束：2026-12-03T08:25:30+08:00 → 08:30:05（exit 1，4.6m）
- 结果：**34 passed / 4 failed / 12 did not run**
  - 失败 1：`neutral-ui.spec.ts US3 四栏预览/断点矩阵/覆盖树/<1000 拦截` — 1248 断言 `scrollWidth=1257 > 1249`（侧栏 264→48 的 160ms 宽度过渡未结束；稳态实测 1248=视口）
  - 失败 2：`us1-shell-engine.spec.ts 场景1 首启 ≤3s` — 等待 `.ric-chat .ric-empty-state`（005 起主页取代空态，FR-039(c)）
  - 失败 3：`us3-update-privacy.spec.ts T036 应用菜单「关于」` — `getByRole('tab', {name:'关于'})`/`aria-selected` 已不存在（SettingsDrawer→Modal 左导航按钮）
  - 失败 4：`us4-permissions.spec.ts US4 …规则撤销重问` — `getByRole('tab', {name:'权限规则'})` 已不存在（同上）
  - 12 did not run：上述 4 个 serial spec 内后续用例（neutral-ui US4/US5/T048/T037/T038/T039 等）因该文件失败中止；其余 spec 全部执行
- **失败复跑分类（R-TST-04）**：`l5-rerun-raw.log`（每用例 `--repeat-each=2`）
  - neutral-ui US3：**2/2 passed**（18.2s）→ **flake（过渡时序）**；登记建议见 T055（lead 写入 `.sdd/testing-standards.md`）
  - us1-shell-engine 场景1：**2/2 failed**（同一断言缺失）→ **确定性旧 spec 未更新**（T052）
  - us3-update-privacy T036：**2/2 failed**（tab 角色不存在）→ 确定性旧 spec 未更新（T053）
  - us4-permissions US4：**2/2 failed**（tab 角色不存在）→ 确定性旧 spec 未更新（T054）
- 结论：3 个确定性失败为 005 全局 UI 语义变更后受影响旧特性 E2E 未同步（FR-041(e)「既有 001–004 不回归」验证缺口）；1 个为时序 flake。修复后将变更测试文件 → **本轮 L3 证据失效，须在修复批后重跑 L3/L4/L5**。
- 资源清理：全套含“本仓库引擎进程为 0”清理用例（passed）；各 spec 使用隔离 userData/XDG/随机端口；无残留测试引擎（用户自装 OpenCode 除外）。
- **测试副作用披露（未提交）**：全套 E2E 重写了受跟踪的 002/003/004/005 acceptance 截图与 003/004 `performance.json`（工作树 modified；`git restore` 被宿主安全策略阻止，HEAD 基线未变）；另产生 003/004 新截图（untracked）。需 lead 在用户授权下恢复/移出；本审计未将这些副作用纳入提交。

## 4. 复跑/Flake 汇总

| 用例 | 首跑 | 复跑 | 判定 | 处置 |
|---|---|---|---|---|
| neutral-ui US3（1248 溢出断言） | FAIL（1257） | 2/2 PASS | 时序 flake（过渡 160ms） | T055 稳定化断言；lead 登记 flake |
| us1-shell-engine 场景1 | FAIL | 2/2 FAIL | 确定性（旧 spec 依赖空态） | T052 |
| us3-update-privacy T036 | FAIL | 2/2 FAIL | 确定性（Tabs→Modal 导航） | T053 |
| us4-permissions US4 | FAIL | 2/2 FAIL | 确定性（Tabs→Modal 导航） | T054 |

## 5. 门禁结论

- L3/L4 达标；**L5 未达标** → gate③ 阻断。追加任务：T052–T055（`specs/005-neutral-minimal-ui/tasks.md` Phase 12）。
- 修复批完成后：重跑 L3（全量一次）→ L4 → L5（全套一次）于新最终 HEAD；验收截图与矩阵无需重拍（产品视觉未变；如测试修复涉及产品则重拍）。

---

# R5 终局证据（converge-R5，HEAD `4cfbaf8`；取代 R4 终局结果作为 gate③ 复用依据）

- 执行 HEAD：`4cfbaf8`（L3/L4/L5 同一 HEAD；产品代码与 R4 相同（`5e0a992`），B12 仅测试修复）
- 原始日志：运行副本 `acceptance/audit/final/r5-l3-raw.log`、`r5-l4-raw.log`、`r5-l5-raw.log`、`r5-targeted-raw.log`（`*.log` 按 gitignore 不入库）；**入库副本为同名 `.txt`**（含 `r5-l3-attempt1-lint-harness-fail.txt`）；L4 探针 `r5-l4-startup.json` / `l4-startup-probe.mjs`
- **结论：L3 PASS、L4 PASS、L5 PASS（50/50）→ 终局达标**

## 1. L3 全量回归（唯一一次全量）

- 命令：`npm run typecheck && npm run lint && npm run test:unit && npm run test:integration`（根无 `test:all`；沿用 004 L3 口径）
- 开始/结束：2026-12-03T09:13:31+08:00 → 09:14:43（exit 0，72s）
- 结果（原始输出摘录）：
  - typecheck PASS；lint PASS（0 error/0 warning）
  - unit：desktop **92 files / 855 passed (855)**；shared **6 files / 87 passed (87)**
  - integration：**7 files / 26 passed + 1 skipped (27)**（既有条件跳过）
  - 合计：**968 passed / 969 执行**
- 说明：首次尝试（09:12）因审计临时文件 `apps/desktop/.audit-tmp/l4-probe.mjs` 未清理触发 lint 1 error（审计工装噪声，非产品/测试），该次作废并重跑；原始失败证据保留于 `r5-l3-attempt1-lint-harness-fail.log`。
- flake：无；资源清理：隔离 XDG/随机端口，无残留测试引擎。

## 2. L4 构建与运行时加载

| 步骤 | 命令 | 结果 |
|---|---|---|
| 构建 | `npm run build -w @riccon/desktop` | PASS（exit 0；electron-vite 三进程） |
| 启动探针 | `node .audit-tmp/l4-probe.mjs`（隔离 XDG/随机端口；seed 复用） | title=Riccon Studio；引擎就绪 v2.4.3；首窗 **455ms**；就绪 **894ms**；cleanup done |

## 3. L5 全套 E2E（唯一一次全套，成功）

- 命令：`npm run test:e2e -w @riccon/desktop`（12 spec；workers=1 / retries=0）
- 开始/结束：2026-12-03T09:15:5x → 09:20:32（exit 0，4.6m）
- 结果：**50 passed（0 failed / 0 skipped / 0 did not run）**；含 005 neutral-ui 9 例（US1–US5/T048 AA 扫描/T037/T038/T039）与 001–004 全部既有 spec（us1-shell-engine/us1-workspace/us2-chat/us2-update/us3-composer/us3-privacy/us4-permissions/us5/us6/us7/us8/file-panel）。
- T052–T055 验证：us1 场景1（主页语义/SC-001 900ms）、us3 4/4、us4 US4、neutral-ui US3 1248 稳态断言全部通过；无 1257 过渡复现。
- 资源清理：套件内「本仓库引擎进程为 0」用例通过；无残留测试引擎。
- **副作用披露**：全套重写受跟踪 002/003/004/005 acceptance 截图与 003/004/005 performance.json（未提交；`git restore` 受宿主策略限制），003/004 亦产生 untracked 截图；HEAD 基线未变，需用户授权后由 lead 恢复。

## 4. 门禁结论

- L3/L4/L5 达标；结合 `process-audit.md` R5（skill-audit FAIL 已由 B4 用户书面豁免 + 更正行处置；state/doc/repo PASS）→ **审计侧 gate③ 材料齐备**。
- 由 lead 回写 FR-036~041/SC-019~022/NFR-013/014 状态后重跑 doc-lint/state-lint 并提交门③材料。

---

# 迭代终局证据（converge-iteration-R2，2026-12-03 UX backlog；HEAD `7ad720e`）

- 执行 HEAD：**`7ad720e`**（L3/L4/L5 同一 HEAD）；**产品/测试/构建最终 HEAD = `1135a2d`**——`git diff --stat 1135a2d..7ad720e` 仅 `.sdd/state/current.json` 与 `state-log.md`（无产品/测试/构建变更）。
- 顺序：L3 → L4 → L5（各一次；L5 无失败、无复跑）；原始日志：`acceptance/audit/iteration-final/{l3-raw.txt,l4-startup.json,l5-raw.txt}`（L4 探针源码 `l4-startup-probe.mjs`）。
- **结论：L3 PASS、L4 PASS、L5 PASS（51/51）→ 终局达标。**

## 1. L3 全量回归（唯一一次全量）

- 命令：`npm run typecheck && npm run lint && npm run test:unit && npm run test:integration`（项目无根 `test:all`，沿用 004/005 口径）
- 开始/结束：2026-12-03T05:21:50Z → 05:23:02Z（exit 0，72s）
- 结果（原始输出摘录）：
  - typecheck：desktop 3 tsconfig + shared → PASS（无错误）；lint（eslint .）→ PASS（无错误/告警）
  - unit：desktop **92 files / 864 passed (864)**；shared **6 files / 87 passed (87)**
  - integration：**7 files / 26 passed + 1 skipped (27)**（1 skipped 为 `engine-lifecycle` 既有条件跳过）
  - 合计：**977 passed / 978 执行**（分母含 1 既有 skipped）
- flake：无；单次通过，无复跑；资源清理：集成测试隔离 XDG/随机端口，结束无残留测试引擎。

## 2. L4 构建与运行时加载

| 步骤 | 命令 | 结果 |
|---|---|---|
| 构建 | `npm run build -w @riccon/desktop` | PASS（exit 0；electron-vite 三进程；built in 6.58s；renderer CSS 78.00 kB / JS 3,113.38 kB） |
| 启动探针 | `node l4-probe.mjs`（隔离临时 userData/XDG + 随机空闲端口；models.dev seed） | title=**Riccon Studio**；status=**引擎就绪（v2.4.3）**；首窗 **393ms**；引擎就绪 **816ms**；cleanup done |

- 时间：2026-12-03T05:23:31Z → 05:23:32Z（exit 0）；证据 `acceptance/audit/iteration-final/l4-startup.json`。

## 3. L5 全套 E2E（唯一一次全套；成功）

- 命令：`npm run test:e2e -w @riccon/desktop`（13 个 spec；workers=1 / retries=0）
- 开始/结束：2026-12-03T05:23:39Z → 05:28:27Z（exit 0，4.8m）
- 结果：**51 passed（0 failed / 0 skipped / 0 did not run）**
  - per spec：file-panel 11、neutral-ui 10（含 US6 迭代断言与 T065 hint↔card/card≤wrap+1）、us1-shell-engine 4、us1-workspace-sessions 2、us2-chat-streaming 1、us2-update-external 5、us3-composer 1、us3-update-privacy 4、us4-permissions 1、us5-connection 1、us6-long-session 1、us7-ui-ux 1、us8-models-usage 9
- flake：无一次性失败，未复跑；资源清理：套件内「本仓库引擎进程为 0」用例通过，无残留测试引擎。
- **测试副作用披露（未提交）**：全套重写受跟踪的 002/003/004/005 acceptance 截图、003/004/005 `performance.json` 与 005 `acceptance/iteration/` 7 图+manifest（工作树 modified=34）；另 003/004 untracked 截图 24 张。均为 E2E 产物，本审计未提交；committed iteration 证据在 L5 前已独立校验（sha256/尺寸 7/7）。恢复由 lead 按用户授权处理。

## 4. 门禁结论

- L3/L4/L5 达标（同一 HEAD）；结合 `process-audit.md` 迭代段 → 审计侧门③材料齐备。
- 此后未修改产品/测试/构建；仅 `.sdd` 证据/报告提交。
