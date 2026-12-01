# 002 quickstart 实跑与证据（T047 / B11）

- 生成时间：2026-12-02（B11，起始 HEAD 6a92897；本批提交见 batch-report 002-B11）
- 环境：Windows 10/11 x64；Node v24；Electron 45；真实 opencode 引擎 v2.4.3（仓库二进制）；mock OpenAI 兼容 provider
- 隔离：每用例临时 `--user-data-dir` + `XDG_STATE_HOME` + 随机 `RICCON_ENGINE_PORT` + 临时工作空间；不触碰用户既有 opencode（基线 6）
- 证据预算：**10 张 PNG / 1,016 KB（≤100 张、≤20 MB）**

## 1. 场景 × 证据矩阵（E2E 等价实跑）

| quickstart 场景 | E2E 用例（真实 Electron + 真实引擎） | 两轮结果（run1 / run2） | 截图证据（acceptance/） |
|---|---|---|---|
| US1 工作空间/会话生命周期/重启恢复/无效目录 | `us1-workspace-sessions`（2 用例） | PASS（8.1s + 6.6s） / PASS（7.6s + 6.4s） | `1280-empty.png`、`1280-main.png` |
| US2 流式/工具卡/中断/历史/切换/分页 | `us2-chat-streaming` | PASS 19.7s / PASS 19.1s | `1280-main.png`、`1280-tool-running.png` |
| US2 1000 条长会话（打开/分页/输入） | `us6-long-session` | PASS 4.9s / PASS 4.8s | `1280-long-session.png` |
| US3 Composer 键盘/IME/附件/queue·steer/停止 | `us3-composer` | PASS 18.0s / PASS 17.8s | `1280-main.png`（Composer 主态） |
| US4 权限卡/三决策/跨空间角标/撤销重问 | `us4-permissions` | PASS 15.2s / PASS 15.3s | `1280-permission.png` |
| US5 断线/自动重连/快照补齐/错误恢复 | `us5-connection` | PASS 17.2s / PASS 17.4s | `1280-error.png` |
| US6 视觉/响应式/键盘/对比度/关键状态 | `us7-ui-ux` | PASS 21.9s / PASS 27.0s | 1280/1024/960 主态 + 权限/工具运行/错误/窄轨展开 |
| 边界：附件超限/越界 | `us3-composer`（超限拦截断言） | PASS / PASS | — |
| 边界：删除引擎端不存在会话 | `us1-workspace-sessions`（删除确认/刷新） | PASS / PASS | — |
| 边界：未知事件/非法载荷 | L1 `packages/shared/src/__tests__/chat-events.test.ts` + `main/chat/__tests__/event-bridge.test.ts`（E2E 不注入） | PASS | — |

完整 002 chat E2E 两轮：**8/8（1.9m）/ 8/8（2.0m）**，命令：

```bash
cd apps/desktop && npx playwright test --config e2e/playwright.config.ts \
  "us1-workspace-sessions|us2-chat-streaming|us3-composer|us4-permissions|us5-connection|us6-long-session|us7-ui-ux"
```

## 2. 关键时延/性能实测（SC-005/009/013/014 相关）

| 指标 | 实测（run1 / run2） | 预算 |
|---|---|---|
| 1000 条种子 import（persisted=1000） | 860ms / 859ms | 分钟级 fixture；打开 ≤2s 为验收门槛 |
| 1000 条会话打开（点击 → 最新消息可见） | 59ms / 54ms | ≤2s（SC-013） |
| 长会话输入响应（fill + 值断言） | 25ms / 57ms | 不阻塞 |
| 长会话滚动赋值 | 0ms / 0.2ms | 不阻塞 |
| US1 首次交互/启动（E2E 引擎就绪门槛内） | 8.1s / 7.6s（含用例全流程） | 启动探针单独 737ms（见 §3） |
| US5 断线状态 ≤1s / 恢复 ≤10s | PASS / PASS | SC-009 |
| US4 权限卡 ≤1s | PASS / PASS | SC-014 |

## 3. L0–L4 收口证据（T045）

| 档位 | 命令 | 结果 |
|---|---|---|
| L0 | `npm run typecheck`；`npm run lint` | PASS |
| L1 desktop | `npm run test:unit -w @riccon/desktop` | 420/420（49 files） |
| L1 shared/fixtures | `npx vitest run packages/shared/src/__tests__ apps/desktop/e2e/fixtures/__tests__` | 69/69（6 files：shared 50 + fixtures 19） |
| L2 全量集成 | `npm run test:integration -w @riccon/desktop` | 20 passed + 1 skipped / 21（7 files） |
| L4 build | `npm run build -w @riccon/desktop` | PASS（main 163.35 kB；preload 3.44 kB；renderer 2,788.95 kB + CSS 37.75 kB） |
| L4 Electron 启动探针 | Playwright `_electron.launch` 隔离实例（临时 userData/XDG/随机端口）→ 首窗 + `.ric-status` | PASS：title=Riccon Studio；status=引擎就绪（v2.4.3）；737ms；关闭后引擎注册清理、临时目录删除 |

## 4. T045 确定性缺陷修复（status locator）

- 现象：us1–us4 使用 `getByRole('status')` 等待引擎状态；ConnectionBanner 同为 `role=status`，出现 `strict mode violation: resolved to 2 elements`。
- 修复：统一收窄为顶栏 `.ric-status`（us1/us2/us3/us4），并在 quickstart 记录约定。
- 验证：修复后连续两轮全套 002 E2E **8/8 + 8/8**，无 strict-mode、无 EBUSY。
- US1 EBUSY 加固：清理前关闭应用/引擎；`retryCleanup` 18s（工作空间）/12s（fixture 临时目录）；两轮均无残留。

## 5. 残留清理（两轮 E2E 后）

- 仓库引擎进程：**0**；用户既有 opencode 进程：**6（基线不变）**
- `%TEMP%/riccon-e2e-*` 与探针临时目录：**0**
- `test-results/`、`playwright-report/`：已删除
- 1000 条种子会话：`deleteSeedSession` 收尾删除

## 6. 截图清单（acceptance/，10 张）

- `1280-empty.png`（真实空态：无 Modal、无矛盾横幅）
- `1280-main.png`、`1280-permission.png`、`1280-tool-running.png`、`1280-error.png`
- `1024-main.png`、`960-main.png`（右栏窄轨）
- `1024-context-open.png`、`960-context-open.png`（手动展开 + aria-expanded）
- `1280-long-session.png`（1000 条种子会话）

> 最终验收截图由 auditor converge 阶段在最终 HEAD 复核/重拍（本文件为 B11 预备证据，不使用 Qoder 素材）。
