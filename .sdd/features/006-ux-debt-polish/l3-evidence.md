# L3 / L4 / L5 终局证据：006-ux-debt-polish（converge R1）

- 执行 HEAD：`a93b8db466ab1d3cd7c7ebe817a5ab86e1e94787`（L3/L4 已在该 HEAD 执行；产品/测试最终 HEAD `eed719b`，其后仅 `.sdd` state-only 提交；审计期间 lead 零提交）
- 顺序：L3 → L4 → L5（同一 HEAD；L5 全套一次；失败按 flake 政策定向复跑分类）
- 原始日志（入库）：`acceptance/audit/final/l3-raw.txt`、`l4-raw.txt`、`l5-raw.txt`（Playwright 原始输出；如复跑另有 `l5-rerun-raw.txt`）
- 结论：见 §5。

## 1. L3 全量回归（唯一一次全量）

- 命令：`npm run typecheck && npm run lint && npm run test:unit && npm run test:integration`（根无 `test:all` 脚本；采用 004/005 既定 L3 口径）
- 开始/结束：2026-12-03T17:34:22+08:00 → 17:35:35（exit 0，73s）
- 结果（原始输出摘录，`l3-raw.txt`）：
  - typecheck：desktop（tsconfig.json + tsconfig.web.json + tsconfig.tests.json）与 shared → PASS（无错误输出）
  - lint：`eslint .` → PASS（无错误/告警）
  - unit：desktop **Test Files 93 passed (93) / Tests 873 passed (873)**；shared **6 passed / 87 passed (87)** → 合计 **960/960**
  - integration：**Test Files 7 passed (7) / Tests 26 passed | 1 skipped (27)**（1 skipped 为 `engine-lifecycle` 既有条件跳过；含 ipc-contract 7/7、messages-prompt 4/4、engine-update 3/3、update-restart 1/1、workspace-session/external-server/engine-lifecycle 余项）
  - 合计：**986 passed / 987 执行**（分母含 1 个既有 skipped）
- flake：无；单次通过，无复跑
- 资源清理：集成测试隔离 XDG_STATE_HOME/随机端口；`engine-lifecycle` 自带「无残留引擎进程」断言通过；无容器/卷/临时目录残留（审计临时目录由 fixture retryCleanup 清理）

## 2. L4 构建与运行时加载

| 步骤 | 命令 | 结果 |
|---|---|---|
| 构建 | `npm run build`（root workspaces） | PASS（exit 0；electron-vite：main 237.73 kB / preload 4.74 kB / renderer 3,114.35 kB + CSS 78.48 kB；renderer build 7.13s） |
| Electron 启动探针 | `node .sdd/features/006-ux-debt-polish/acceptance/audit/final/l4-startup-probe.mjs`（隔离 userData/XDG_STATE/DATA/CACHE/CONFIG + 随机端口；models.dev seed 复用） | title=**Riccon Studio**；status=**引擎就绪（v2.4.3）**；首窗 **447ms**；引擎就绪 **898ms**；cleanup done（`acceptance/audit/final/l4-startup.json`） |

- 时间：2026-12-03T17:35:5x → 17:36:02（exit 0）
- 说明：单实例与安全基线由既有 E2E/单测覆盖；L4 覆盖构建链路与构建产物运行时加载（启动→首窗→引擎就绪）。

## 3. L5 全套 E2E（唯一一次全套）

- 命令：`npm run test:e2e -w @riccon/desktop`（13 spec；workers=1 / retries=0）
- 开始/结束：2026-12-03T17:36:06+08:00 → 17:41:09（exit 0，5.0m）
- 结果：**53 passed / 53**（0 failed / 0 did not run）
  - 006 相关用例全绿：`file-panel.spec.ts 006：1024 预览头 title 与 32×32 图片可辨识`（passed 3.4s）、`us8-models-usage.spec.ts 006 T009：验收截图与 AA 证据`（passed 6.0s）、`us8 US3：会话内切换模型/Agent 生效、系统提示与重启持久`（passed 7.7s）
  - 其余 13 spec 全部通过（file-panel 12、neutral-ui 10、us1-shell-engine 4、us1-workspace-sessions 2、us2-chat-streaming 1、us2-update-external 5、us3-composer 1、us3-update-privacy 4、us4-permissions 1、us5-connection 1、us6-long-session 1、us7-ui-ux 1、us8 10；原始输出逐行统计合计 53）
- 原始输出：`acceptance/audit/final/l5-raw.txt`（Playwright list reporter 全文）
- flake：无失败、无复跑
- 资源清理：套件内「本仓库引擎进程为 0（用户既有 opencode 基线不受影响）」断言两次通过（us2-update-external、us3-update-privacy）；各 spec 隔离 userData/XDG/随机端口；无残留测试引擎/端口/容器（用户自装 OpenCode 进程未触碰）
- **测试副作用与恢复（R-E2E-03/06，LOCAL-DEBT-SC-005）**：全套重写了受跟踪历史截图/JSON——002 acceptance 12 张、003 `performance.json`、004 `performance.json`、005 `iteration/*` 8 张 + `iteration/manifest.json` + `performance.json` + `screenshots/*` 11 张，以及 006 builder 证据 5 张截图 + `aa-contrast.json`/`preview-title.json`（共 41 文件）；并新增未跟踪 003/004 截图 24 张。审计已用 `git show HEAD:<path>` 逐文件恢复 41 个受跟踪文件、删除 24 个未跟踪文件；恢复后 `git diff HEAD -- 002/003/004/005/006-builder-evidence` = **0**（见 §5 与 `acceptance/audit/SC-005-history-diff.txt`）。006 builder 证据恢复至 HEAD 以保持 `manifest.json` sha256/尺寸一致；审计 L5b 证据独立存于 `acceptance/audit/`。

## 4. 复跑/Flake 汇总

| 用例 | 首跑 | 复跑 | 判定 | 处置 |
|---|---|---|---|---|
| — | 无失败 | 无需复跑 | — | L3/L4/L5 均单次通过 |

## 5. 门禁结论

- 执行 HEAD `a93b8db`（产品/测试/构建最终 HEAD `eed719b`，其后仅 `.sdd` state-only；L3/L4/L5 同一产品/测试树）：**L3 PASS、L4 PASS、L5 PASS（53/53）→ 终局达标**。
- 历史证据：003/004/005/002 + 006 builder 证据恢复后 0 改动（SC-005）；无容器/卷/临时目录残留。
- 残余：O1（LOW，规格措辞；`LOCAL-DEBT-005 ≥560px` 边界，待 spec-lead 裁决，不改代码则不影响本 L3/L4/L5 证据）；process-audit 见 `process-audit.md`。
