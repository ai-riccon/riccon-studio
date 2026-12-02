# L3 / L4 / L5 终局证据：003-model-and-usage

- 执行 HEAD：`805396b9460ddb494974635b514b0c93583c0218`（L3/L4/L5 同一 HEAD；执行期间 lead 未提交，工作区产品/测试/构建无改动）
- 环境：Windows 10.0.26200 x64 ｜ Node v24.22.1 ｜ Electron 45.5.0 ｜ 内置 opencode v2.4.3
- 执行人：spec-auditor（sessionId f3efd7d9-291b-5297-ac92-09ea4b91395a）
- 原始输出：`converge-evidence/l3-final-raw.txt`、`converge-evidence/l4-build-probe-raw.txt`、`converge-evidence/l4-pack-smoke-raw.txt`、`converge-evidence/l5-final-raw.txt`

## 1. L3 全量回归（唯一一次全量）

- 命令：`npm run typecheck && npm run lint && npm run test:unit && npm run test:integration`
- 开始/结束：2026-12-02T17:25:03+08:00 → 2026-12-02T17:26:06+08:00（exit 0）
- 结果（原始输出摘录）：
  - typecheck（desktop 3 个 tsconfig + shared）：PASS（无错误输出）
  - lint（eslint .）：PASS（无告警/错误）
  - unit：desktop **Test Files 68 passed / Tests 574 passed**；shared **Test Files 5 passed / Tests 77 passed**
  - integration：**Test Files 7 passed / Tests 21 passed | 1 skipped (22)**（engine-lifecycle 1 skipped 为既有跳过项）
- 合计：**672 passed / 1 skipped（673）**
- flake：无；一次性失败无
- 资源清理：集成测试使用隔离 XDG_STATE_HOME/端口；结束后无残留 opencode/Electron 进程（见下 §4）

## 2. L4 构建与运行时加载

| 步骤 | 命令 | 结果 |
|---|---|---|
| 构建 | `npm run build -w @riccon/desktop` | PASS（electron-vite 三进程构建，exit 0） |
| Electron 启动探针 | `node converge-evidence/l4-startup-probe-003.mjs`（隔离 userData/XDG_STATE/DATA/CACHE/CONFIG + 随机端口） | title=Riccon Studio；status=引擎就绪（v2.4.3）；首窗+就绪 **805ms** |
| 打包 smoke | `npx electron-builder --dir` | PASS（electron-builder 26.18.0；`dist/win-unpacked` 产出；exit 0） |
| 产物运行探针 | `node converge-evidence/l4-packaged-probe-003.mjs`（启动 `dist/win-unpacked/riccon-studio.exe`，隔离 XDG） | title=Riccon Studio；status=引擎就绪（v2.4.3）；首窗+就绪 **7840ms**（冷解包首启） |

- 时间：build/startup probe 2026-12-02T17:26:29 → 17:26:30；pack smoke 17:26:37 → 17:27:45（packed probe 17:27:37 → 17:27:45）
- 说明：003 未新增运行时依赖；L4 覆盖构建链路与打包产物运行（001/002 既有 L4 能力）。

## 3. L5 全套 E2E（唯一一次全套）

- 命令：`npm run test:e2e -w @riccon/desktop`
- 开始/结束：2026-12-02T17:27:50+08:00 → 2026-12-02T17:30:45+08:00（exit 0）
- 结果：**30 passed（2.9m）**（001/002/003 全部 spec；workers=1/retries=0）
  - 001：5 passed（SC-001 冷启动 882ms；单实例/杀引擎恢复/缺二进制错误态）
  - 002：16 passed（工作空间/流式/更新/外部 server/权限/断线/长会话/UI UX）
  - 003 us8：**9 passed**（US1 凭证 CRUD 4.6s；US2 默认/临时/未设默认 T049/失效回退；US3 切换/生成中禁用；US4 用量；Polish 11.0s）
- 隔离：fixtures 全 XDG 隔离（STATE/DATA/CACHE/CONFIG）+ models.dev seed（OPENCODE_MODELS_PATH / DISABLE_FETCH）+ 随机端口 + 临时工作空间
- 真实 opencode.db：主文件 mtime 17:18:59（L5 前）；`-wal` 17:28:42（本机并行 OpenCode Desktop 写入，B13 受控对照已证本 E2E 不写；系统存在其长期进程 25744 等）
- 性能（Polish 原始值，`acceptance/performance.json`）：模型页签首载 **667ms**（≤2000）、切换往返 **578ms**（≤1000）、usage 事件→右栏 **26ms**（≤500）
- 资源清理：结束后 Electron 进程 0；引擎进程经 fixture teardown 清理；临时目录按 retry 清理

## 4. 时序与清理核对

- L3 → L4 → L5 严格顺序，同一 HEAD `805396b`；L3 为最终代码 HEAD 最后一次全量回归。
- 之后仅提交 `.sdd/` 验收/状态/评审材料（不改变产品/测试/构建），由 lead 做 docs-only diff 复核。
- 无遗留容器/卷；无遗留测试引擎进程；E2E 截图副作用（002 acceptance PNG）未提交。

## 更正（2026-12-02 交付后）

- L5 30/30 的分特性计数原文有误：**001 5 / 002 16 / 003 9 应为 001 13 / 002 8 / 003 9**（总数 30 不变）。
- 依据：`converge-evidence/l5-final-raw.txt` 第 1–30 行；001 = us1-shell-engine 4 + us2-update-external 5 + us3-update-privacy 4；002 = us1-workspace 2 + us2-chat 1 + us3-composer 1 + us4 1 + us5 1 + us6 1 + us7 1；003 = us8 9。
- 本更正不改变 L5 30/30 与终局结论。
