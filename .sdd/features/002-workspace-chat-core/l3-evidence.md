# 终局全量回归证据（L3 + L4 + L5）：002-workspace-chat-core

- 执行 HEAD：`bcee4bba49f106ef303173f7742c05ecafacf494`（分支 002-workspace-chat-core；执行前后无产品/测试/构建变更）
- 审计会话：spec-auditor 57ec7257-da5a-5e8c-ab0e-a11e2e20a2ef（R2 re-converge）
- 执行顺序（硬规则）：E2E 验收（见 acceptance/）→ **L3 → L4 → L5**（本文件）；L3/L5 各全量执行一次，均在最终 HEAD。
- 原始输出：`converge-evidence/l3-final-raw.txt`、`l4-build-probe-raw.txt`、`l4-pack-smoke-raw.txt`、`l5-final-raw.txt`（本文件数字与原始输出一致）。

## L3 全量回归（L1 + L2）

- 开始/结束：2026-12-02T06:10:42+08:00 → 06:11:19+08:00 ｜ HEAD `bcee4bb`
- 命令与结果（原始输出见 l3-final-raw.txt）：
  - `npm run test:all -w @riccon/desktop`
    - L1 单元（Vitest）：**427 passed / 427**（49 files，9.23s）
    - L2 集成：**20 passed + 1 skipped / 21**（7 files，24.22s）；skip 为 engine-lifecycle 既有条件跳过（与 B11/L2 基线 20+1 一致）
  - `npx vitest run packages/shared/src/__tests__ apps/desktop/e2e/fixtures/__tests__`（shared + E2E 基座）
    - **69 passed / 69**（6 files，457ms）
- 合计：**516 passed / 1 skipped（517）**；首次执行即全绿，无 flake、无需复跑
- 备注：桌面 workspace 单元含 renderer stores/组件、main/chat、workspace、IPC、preload、shared 映射；L2 含 IPC 契约全集与真实引擎桥接（隔离 XDG）。

## L4 构建与运行时加载

- 开始/结束：build+probe 06:11:25 → 06:11:34；pack smoke 06:11:38 → 06:12:35 ｜ HEAD `bcee4bb`
- `npm run build -w @riccon/desktop` → PASS：main `163.35 kB`；preload `3.44 kB`；renderer `2,792.79 kB` + CSS `38.93 kB`（l4-build-probe-raw.txt）
- Electron 无头启动探针（隔离 userData/XDG/随机端口，Playwright `_electron`）→ PASS：
  - title=`Riccon Studio`；status=`引擎就绪（v2.4.3）`；首窗+引擎就绪 **813ms**；关闭后清理（引擎/临时目录）
- `npx electron-builder --dir` 打包 smoke → PASS（l4-pack-smoke-raw.txt）：
  - 产物 `apps/desktop/dist/win-unpacked/`（总计 **674 MB**）：`riccon-studio.exe`；`resources/app.asar` 51,897,310 B；`resources/app.asar.unpacked/node_modules/@opencode/client`（ESM 解包）存在；`resources/engine/win32-x64/opencode.exe` 278,918,024 B（v2.4.3）
  - **打包产物运行时探针**：启动 `dist/win-unpacked/riccon-studio.exe`（隔离环境）→ title=`Riccon Studio`、`引擎就绪（v2.4.3）`、**1952ms**；关闭后清理
- NSIS 安装包：未构建（简报「NSIS 可选/如时间允许」；--dir 打包 + 产物运行已覆盖运行时加载风险）

## L5 E2E 全量（001 + 002，一次）

- 开始/结束：2026-12-02T06:12:53+08:00 → 06:15:27+08:00（2.5m）｜ HEAD `bcee4bb`
- 命令：`cd apps/desktop && npx playwright test --config e2e/playwright.config.ts`
- 结果：**21 passed / 21（0 failed / 0 flaky / 0 skipped）**（原始输出 l5-final-raw.txt）
  - 001：us1-shell-engine 4 例（首启 1.2s / 单实例 2.6s / 杀引擎自动重启 11.4s / 缺二进制错误 987ms）+ us2-update-external 5 例 + us3-update-privacy 4 例（含资源清理：仓库引擎 0）
  - 002：us1×2（8.5s/6.3s）、us2（19.2s）、us3（17.6s）、us4（16.0s）、us5（17.2s）、us6-long（5.2s）、us7（27.3s）
  - us6 实测：1000 条 import 792ms（persisted=1000）、打开 38ms、输入 13ms、滚动赋值 0.1ms
- flake：无（本 HEAD 三轮 002 定向 + 验收全套 + 终局全套中，R1 已登记的 US1 清理 EBUSY 未再失败；B13 清理加固生效）

## 资源清理与残留

- 本仓库引擎进程：**0**；用户既有 opencode：**6（基线不变）**
- `test-results/`、`playwright-report/`：已删除（不入库）
- `%TEMP%/riccon-e2e-*`：审计收尾复核 **0**（L5 us1 收尾曾出现 1 个空目录被外部扫描器短暂锁定，fixture 的 detached 清理在审计结束前完成）
- 临时 userData/state/工作空间（审计脚本）：已删除
- 审计脚本/探针（仅证据，不入产品）：`converge-evidence/{acceptance-r2,l4-startup-probe,l4-packaged-probe,shot-rename-modal,probe-*}.mjs`

## 结论

- L3 **PASS**（516/517，1 skipped 为已知条件跳过）；L4 **PASS**（build + 探针 813ms + pack + 打包产物运行 1952ms）；L5 **PASS**（21/21）
- 无缺陷/flake 阻断；证据与原始输出一致，执行后 HEAD 未变（此后仅提交 .sdd 证据）。
