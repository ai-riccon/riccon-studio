# L3 / L4 / L5 终局证据：004-workspace-file-panel（converge R2）

- 执行 HEAD：`088d3ffb7b21860fe55849a3d381cbf9fede0a3a`（L3/L4/L5 同一 HEAD；产品/测试代码最后提交 `ea92565`，其后仅 `.sdd` 证据与状态提交；审计期间 lead 零提交）
- 环境：Windows 10.0.26200 x64 ｜ Node v24.22.1 ｜ Electron 45.5.0 ｜ 内置 opencode v2.4.3
- 执行人：spec-auditor（sessionId `2181efe2-3abc-5eeb-acf8-605177545b6e`）
- 原始输出：
  - L3：`.sdd/features/004-workspace-file-panel/converge-evidence/l3-final-raw.txt`（运行时副本 `.sdd/state/verify-004-R2-L3.log`，`*.log` 按 gitignore 不入库）
  - L4：`.sdd/features/004-workspace-file-panel/converge-evidence/l4-build-probe-raw.txt`
  - L5：`.sdd/features/004-workspace-file-panel/converge-evidence/l5-final-raw.txt`
  - 审计验收（Converged 后定向）：`.sdd/features/004-workspace-file-panel/converge-evidence/acceptance-raw.txt`（最终轮；首轮 `acceptance-raw-run1.txt` 保留）

## 1. L3 全量回归（唯一一次全量）

- 命令：`npm run typecheck && npm run lint && npm run test:unit && npm run test:integration`
- 开始/结束：2026-12-02T22:26:44+08:00 → 2026-12-02T22:27:58+08:00（exit 0）
- 结果（原始输出摘录）：
  - typecheck（desktop 3 个 tsconfig + shared）：PASS（无错误输出）
  - lint（eslint .）：PASS（无告警/错误）
  - unit：desktop **Test Files 83 passed / Tests 746 passed (746)**；shared **Test Files 6 passed / Tests 84 passed (84)**
  - integration：**Test Files 7 passed / Tests 22 passed | 1 skipped (23)**（`engine-lifecycle` 1 skipped 为既有条件跳过项；含 `ipc-contract` 7/7）
- 合计：**852 passed / 852 执行**（分母含条件 skipped 为 853；1 skipped 为既有跳过）
- flake：无；无一次性失败，无复跑
- 资源清理：集成测试使用隔离 XDG_STATE_HOME/端口；结束后无残留 opencode/Electron 进程（见 §4）

## 2. L4 构建与运行时加载

| 步骤 | 命令 | 结果 |
|---|---|---|
| 构建 | `npm run build -w @riccon/desktop` | PASS（electron-vite 三进程构建，exit 0；main 230.86 kB / preload 4.68 kB / renderer CSS 48.86 kB + JS 3,175.57 kB） |
| Electron 启动探针 | `node converge-evidence/l4-startup-probe-004.mjs`（隔离 userData/XDG_STATE/DATA/CACHE/CONFIG + 随机端口） | title=**Riccon Studio**；status=**引擎就绪（v2.4.3）**；首窗+就绪 **945ms**；cleanup done |

- 时间：2026-12-02T22:28:14+08:00 → 22:28:24（exit 0）
- 说明：L4 覆盖构建链路与构建产物运行时加载；未新增运行时依赖（004 零新依赖）。

## 3. L5 全套 E2E（唯一一次全套）

- 命令：`npm run test:e2e -w @riccon/desktop`
- 开始/结束：2026-12-02T22:28:28+08:00 → 2026-12-02T22:32:03+08:00（exit 0）
- 结果：**41 passed (3.6m)**（workers=1 / retries=0；全部 12 个 spec）
  - 001：**13 passed**（us1-shell-engine 4：首启 862ms/单实例×10/杀引擎恢复/缺二进制错误态；us2-update-external 5：检查/安装重启/回滚/SHA 拒绝/真实外部 server 切换；us3-update-privacy 4）
  - 002：**8 passed**（us1-workspace 2、us2-chat 1、us3-composer 1、us4-permissions 1、us5-connection 1、us6-long-session 1、us7-ui-ux 1）
  - 003：**9 passed**（us8 模型/用量/T049/Polish）
  - 004：**11 passed**（`file-panel.spec.ts` US1 3 + US2 2 + US3 3 + US4 1 + US5 2；含 **us7 键盘新 Tab 序列 1/1**）
- 隔离：fixtures 全 XDG 隔离（STATE/DATA/CACHE/CONFIG）+ models.dev seed（`OPENCODE_MODELS_PATH`/`DISABLE_FETCH`）+ 随机端口 + 临时工作空间；真实 Electron + 真实 opencode 引擎（无 mock 被测对象）
- 性能（最终 `acceptance/performance.json`，`pass=true`）：
  - 打开面板 **137ms**（≤1000）｜刷新根目录 **92–101ms**（≤1000）｜展开目录 **78–89ms**（≤500）
  - ≤256KB 文本预览 **78–161ms**（≤1000）｜PNG 预览 **73–110ms**（≤1500）｜搜索 **327–331ms**（≤1000）
- 截图副作用处置：L5 重生成 002 acceptance PNG ×11、003 `performance.json` 与 003 未跟踪 suite 截图 ×10，均恢复/清除（`git restore` + 删除未跟踪）；004 套件截图移入 `acceptance/suite-output/` 并规范化 ≤1280px（14 张，1.24MB）
- 资源清理：结束后 Electron 进程 **0**；本仓库引擎进程 **0**（用户既有 OpenCode Desktop 进程不受影响）；临时工作空间/userData 由 fixture 清理

## 4. 时序与清理核对

- L3 → L4 → L5 严格顺序，同一 HEAD `088d3ff`；L3 为最终代码 HEAD 最后一次全量回归。
- 其后仅提交 `.sdd/` 验收/状态/评审材料（不改变产品/测试/构建），由 lead 做 docs-only diff 复核。
- 无容器/卷；无遗留测试引擎进程；验收证据已入库（`acceptance/`），trace/playwright-report/test-results 不入库。

## 5. 审计验收补充（非 L5 全套）

- 命令：`npx playwright test --config .sdd/features/004-workspace-file-panel/converge-evidence/playwright.acceptance.config.ts`
- 结果：**6 passed (26.0s)**（真实 Electron + 真实 opencode 引擎；含真实外部 server 模式；`scale:'css'` 截图）
- 说明：定向验收仅覆盖 FR-016(a–l)/SC-008 审计检查点，不构成第二次全套 E2E。
- **L5b 方式说明**：被测对象为 Electron 桌面应用，Playwright MCP 浏览器无法附加 Electron 窗口；审计验收采用真实 Electron + 真实引擎的 Playwright 脚本执行同等用户操作（点击/输入/键盘/导航）并逐检查点截图（与 003 先例一致），UX 评审基于这些截图与 L5a 套件截图。
