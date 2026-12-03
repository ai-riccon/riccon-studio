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
