# converge 审计报告：002-workspace-chat-core（R1）

- 审计会话：sessionId 57ec7257-da5a-5e8c-ab0e-a11e2e20a2ef（轮次 R1，首轮新开：current.json 派发记录）
- 执行 HEAD：dda2cb1f2a27d3380a702cc1039d7b512503558d（开工时记录；结束时复核一致：是）
- 分支：002-workspace-chat-core
- 任务范围：converge（行为审计 + 定向检查/E2E；终局 L3/E2E 验收/打包 smoke 未执行——本轮未收敛，按协议停止等待修复批）

## 1. converge 结果

- skill 真实执行：是（Skill 工具 `speckit-converge`；通道 `Skill工具`；check-prerequisites 钉住 feature 成功；`.specify/extensions.yml` hooks `{}` → no-op）
- skill-runs 记录：`.sdd/state/skill-runs/002-workspace-chat-core.md` 第 26 行（本轮追加）
- 终态：**Tasks appended（3 项：T050–T052，Phase 10: Convergence）**；tasks.md 追加前 49/49 勾选逐字节保留（append-only）
- 行为复核摘要（按域）：
  - IPC 白名单/秘密隔离：满足。preload 仅类型化桥；IPC 通道常量与 `IpcInvokeMap` 编译期断言一致；CSP 保持 `connect-src 'self'`；引擎 url/口令仅 main（connection.ts/gateway.ts）；事件日志仅 type/reason/sessionID。
  - 执行终态 execution.*：满足。shared 映射 started/succeeded/failed/interrupted；store 终态触发 `chat:refresh` 快照收敛；E2E us2 中断后「已中断」终态、无悬挂。
  - tool name 空串补齐：满足。映射 name 允许空串 → ToolCard「工具」占位；`session.message.content.updated` 触发 120ms 防抖快照补齐；E2E us2 工具卡展示 `shell` 名称。
  - 权限作用域/撤销：满足。project.list canonical 解析 projectID；saved.list/remove；跨会话/跨空间角标；E2E us4 三决策 + 撤销重问通过。
  - 重连双路径：满足。`reconnected=true` 与 disconnected→connected 迁移均触发刷新；`activeSession` 非首屏按 id 回退；E2E us5 断线 ≤1s、恢复 ≤10s、无重复通过。
  - 附件边界：满足。realpath 工作空间前缀、普通文件、≤10 个、≤20,000,000B；E2E us3 超数量/超大小拦截通过。
  - 1000 条分页/虚拟滚动：满足。首屏 desc 50 + cursor 上翻 + TanStack Virtual；E2E us6 导入 1000 条（import 810ms）、打开 39ms、输入 20ms。
  - UI/UX Qoder 参照与响应式/可访问性：主体满足（三栏/暖纸 tokens/右栏 5 分区/1024 右栏折叠 + 窄轨展开/960 侧栏收起/键盘首焦点 2px/对比度 ≥4.5）；**FR-008 消息级时间与角色标识、FR-009 step 状态可见未见落地**（见发现明细）。
  - 边界场景：删除引擎端不存在会话仅提示未刷新列表（见发现明细）；其余边界（无效目录/搜索空态/归档筛选/归档当前回退/未知事件日志/长标题截断/reduced-motion）在代码或定向测试中有对应实现。

### 发现明细

| # | severity | 发现 | 证据（文件:行 / 命令输出） | 追加任务 |
|---|---|---|---|---|
| 1 | HIGH | FR-008「显示角色与时间」部分未满足：消息历史无任何消息级时间戳；user 消息无角色标识、system 非折叠态无「系统」标注（assistant 有「助手」）。.sdd FR-008 原文「时间戳与角色标识」 | `apps/desktop/src/renderer/sessions/MessageItem.tsx`（全文无 createdAt/时间渲染，仅 assistant meta「助手」）；`grep createdAt renderer/sessions` 仅用于排序（useMessageWindow.ts:54）；截图 `.sdd/features/002-workspace-chat-core/acceptance/1280-main.png`（用户气泡「你好」与助手回复均无时间） | T050 |
| 2 | MEDIUM | FR-009「step 状态可见」未满足：shared 映射了 step 事件（started/streamed/ended/failed），但 renderer 显式忽略，界面无 step 状态载体（运行态仅由 session.status/execution 驱动） | `packages/shared/src/chat-events.ts`（step 映射）；`apps/desktop/src/renderer/events/apply.ts:266-268`（`case 'step': return state` 注释「不改变展示状态」）；全 renderer 无 step 展示组件 | T051 |
| 3 | MEDIUM | FR-007 边界「删除他人正在使用的会话（引擎端不存在）→ 刷新列表并提示已不存在」部分满足：仅提示错误，未在 CHAT_SESSION_NOT_FOUND 后刷新列表（正常路径靠事件/重连兜底，事件缺失时列表残留幽灵会话） | `renderer/sessions/session-actions.ts:313-320`（deleteSessionFlow unwrap 抛错）；`renderer/App.tsx:445-473`（handleDelete catch 仅 handleChatError，无 reloadSessions/loadWorkspaceSelection）；checklists/chat-core CHK031 | T052 |

### 本轮实际执行的定向检查（非仅读代码）

- L0：`npm run typecheck`（desktop 三 tsconfig + shared）PASS；`npm run lint` PASS（原始输出：`converge-evidence/l0-r1.txt`）
- L1 定向 A（事件归并/重连/流式/事件桥/附件/权限）**58/58 passed**（7 files）：`converge-evidence/l1-targeted-a-r1.txt`
- L1 定向 B（会话组件/动作/消息列表/parts/Composer/附件选择/IPC chat+workspace/工作空间服务）**102/102 passed**（11 files）：`converge-evidence/l1-targeted-b-r1.txt`
- E2E 定向（002 chat 全套 8 用例，真实 Electron + 真实 opencode 2.4.3 + mock provider）：
  - 结果：6 passed / 1 failed（us1 用例1，失败点为清理 `rmdir ws-b` **EBUSY**，断言阶段已通过）/ 1 did not run（同文件 serial 跳过）；耗时 2.1m
  - flake 判定（R-TST-04）：us1 单独复跑两轮均 **2/2 passed**（14.1s/14.1s）→ 环境清理 flake（testing-standards flake 登记表首行同型，18s 重试未覆盖本次实例）；非产品缺陷，非断言失败
  - 原始输出：`converge-evidence/e2e-002-suite-r1.txt`、`converge-evidence/us1-rerun-r1.txt`、`us1-rerun-r2.txt`
  - 观察值：us6 导入 1000 条 810ms、打开 39ms、输入 20ms、滚动赋值 0.1ms；us7 三档截图/键盘/对比度/Esc 通过
- 残留清理：本仓库引擎进程 **0**；用户既有 opencode **6（基线不变）**；`%TEMP%/riccon-e2e-*` 清理后 **0**；`test-results/`、`playwright-report/` 已删除
- 说明：因未收敛，未执行终局 L3（test:all）、L4 打包 smoke、L5 全量（001+002）与 E2E 验收矩阵/UX 评审——按协议等待 lead 派发修复批后接续 re-converge。

## 2. 终局全量回归（l3-evidence.md 摘要）

- 未执行（本轮未收敛；留待 Converged 后按顺序执行）。

## 3. E2E 验收（acceptance/ 摘要）

- 未执行（本轮未收敛）。既有 acceptance 截图已由本轮 us7/us6 E2E 在最终 HEAD 重新生成（10 张，命中 FR-008 证据）。

## 4. 证据路径

- `.sdd/features/002-workspace-chat-core/converge-report.md`（本文件）
- `.sdd/features/002-workspace-chat-core/converge-evidence/`（l0/l1/e2e 原始输出 6 件）
- `specs/002-workspace-chat-core/tasks.md` Phase 10（T050–T052 追加）
- `.sdd/state/skill-runs/002-workspace-chat-core.md`（第 26 行）

## 5. 自检

- 未修改产品/测试/事实源/spec/plan：是（仅 tasks.md append + 证据文件；acceptance PNG 为 E2E 运行再生成）
- 未执行修复：是
- 结论均区分实测/推断：是（E2E/单测为实测；现象在截图/grep 可见）
- 未夸大：是（flake 与失败点如实记录；未执行的档位明确标注）

## 6. 下一步（等待 lead）

1. 派发修复批完成 T050（HIGH）、T051、T052；批次按 L1 全量 + L2 闭包（renderer/sessions、renderer/events、App 接线）收口。
2. 修复后接续本会话 re-converge（R2）：复核三项行为 + 定向回归，Converged 后进入 E2E 验收与终局 L3/L4/L5。
3. flake 登记建议（由 lead 决定是否写入 testing-standards）：US1 cleanup EBUSY 于 002 converge R1 复发一次（18s 重试未覆盖，复跑 2/2×2 通过），建议 builder 评估延长/加固清理重试或先终止引擎再删目录。
