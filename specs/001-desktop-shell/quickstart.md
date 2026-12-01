# Quickstart：桌面应用壳与引擎管理（001）

> 可运行验证指南（Phase 1 输出）。实现细节见 tasks.md 与源码；本文件只含验证场景与预期结果。

## 前置条件

- Windows 10/11 x64；Node.js 20+ 与 npm
- 仓库根 `D:\Development\riccon-studio`；依赖安装一次：`npm ci`
- 构建时引擎二进制已注入 `apps/desktop/resources/engine/win32-x64/`（开发模式若无内置二进制，可用 `OPENCODE_BIN` 指向本机 opencode 可执行文件做开发联调）

## 开发与检查命令

```bash
npm run typecheck -w apps/desktop        # L0 类型
npm run lint -w apps/desktop             # L0 静态
npm run test:unit -w apps/desktop        # L1 全部单元
npm run dev -w apps/desktop              # 开发运行（Electron + Vite）
npm run test:e2e -w apps/desktop         # L5（Playwright，独立 userData + XDG 状态目录）
```

## 验证场景（对应 SC）

| # | 场景 | 步骤 | 预期 | 证据 |
|---|---|---|---|---|
| 1 | 首次启动（SC-001） | 干净 userData 运行应用 | ≤3s 进入可交互界面；引擎状态"就绪"；空态工作空间入口可见。**计时口径**：E2E 从应用进程 spawn 起，至主窗口工作空间入口渲染且引擎状态非 `starting` 止 | E2E 时长断言 + 截图 |
| 2 | 单实例（SC-004） | 重复启动应用 10 次 | 10/10 聚焦已有窗口，无第二实例 | E2E 循环断言 |
| 3 | 引擎恢复（SC-002） | 杀引擎进程 → 界面点"重启引擎" | 一次操作恢复"就绪"，界面无数据损坏 | E2E 故障注入 |
| 4 | 引擎缺失（Edge） | 移走内置二进制启动 | 明确错误 + 修复建议 + 重试按钮，无白屏 | E2E + 截图 |
| 5 | 更新检查（SC-003） | 指向本地静态 mock 清单（HTTPS 例外：E2E 允许 localhost） | 展示可用版本/说明；不兼容版本标记不可装 | E2E |
| 6 | 安装与回滚（SC-003） | 安装 mock 新版 → 触发回滚 | 版本切换正确、引擎就绪；失败路径保留旧版本 | E2E |
| 7 | 哈希不符（Edge） | mock 清单 SHA256 错误 | 拒绝安装、保留旧版本并提示 | E2E |
| 8 | 外部 server（SC-006） | 用另一实例（内置引擎扮演外部 server）+ Basic 凭证 | 连通成功并切换使用；错误凭证给出可读原因 | E2E |
| 9 | 隐私默认（SC-005） | 全新设置读取 | telemetry/crash 均 false；开关可见可改 | 单元 + E2E |
| 10 | 更新源禁用 | 设置 update.channel=disabled 后检查 | 提示"已禁用"，无网络请求 | 单元 + IPC 契约 |

## E2E 隔离要求（testing-standards §4）

- 每个用例独立 `userData`（临时目录）与 `XDG_STATE_HOME`（opencode service 注册隔离），随机端口。
- 结束后清理临时目录与子进程，确认无残留 opencode 进程（报告声明）。
