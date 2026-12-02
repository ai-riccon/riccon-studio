# Quickstart 验证证据（003 模型与用量）

> 执行日期：2026-12-02 ｜ 执行者：spec-builder（B8）｜ 环境：Windows 10.0.26200 + 内置 opencode 2.4.3（真实引擎）＋隔离 userData/XDG/随机端口
> 说明：手工路径以 Playwright 驱动真实 Electron（真实用户操作语义：点击/输入/导航/重启）逐项执行，E2E 场景与截图作为证据；命令档位见 `performance.json` 与批次报告 B8。

## 命令验证（结果）

| 命令 | 结果 |
|---|---|
| `npm run typecheck && npm run lint` | PASS（exit 0） |
| `npm run test:unit` | desktop 553/553（67 files）+ shared 77/77（5 files） |
| `npm run test:integration` | 21 passed / 1 skipped（22；7 files） |
| `npm run build -w @riccon/desktop` | PASS（E2E 前置；启动探针即每个 E2E 用例的 Electron 启动+引擎就绪） |
| `npm run test:e2e -w @riccon/desktop` | **29 passed（4.1m）**（001/002/003 全部 spec 一轮） |

## 手工验证路径逐项证据

| # | 路径 | 证据（E2E / 截图 / 断言） | 结果 |
|---|---|---|---|
| 1 | Provider 四态 | us8「US1…」：Riccon Mock=免认证、OpenAI=需认证（图标+文案）；其余状态集合断言；`screenshots/models-1280.png`、`state-disabled-1280.png` | PASS |
| 2 | Key 凭证（脱敏） | us8「US1…」：添加无害 Key → 凭证行出现、自动激活、状态 needs-auth→connected；页面全文无密钥串；删除后回 needs-auth | PASS |
| 3 | 默认模型持久化 | us8「US2：默认模型设置→新建会话→重启保持」：设为默认→新建会话模型回读=默认→stop/relaunch 后 settings 与模型页默认徽标保持 | PASS |
| 4 | 新会话默认模型 | 同上：`chat.listSessions` 回读 `SessionView.model` = 默认模型；Composer/头部徽标（US3 场景） | PASS |
| 5 | 无会话临时选择 | us8「US2：无会话临时选择…」：选择另一模型→创建→会话模型=临时选择；`settings.models.defaultModel` 未变 | PASS |
| 6 | 会话内切换 | us8「US3：会话内切换模型/Agent…」：头部徽标+切换事件收敛、消息流「已切换模型至 / Agent 至」细线提示、引擎会话 model/agent 持久（重启后保持）；「US3：生成中禁止切换」：生成中下拉 disabled+「生成中，暂不可切换」、模型未变 | PASS |
| 7 | 用量 | us8「US4：…」：mock SSE usage 后用量卡 tokens>0、cost `$x.xxxx`；assistant 消息底部小字；切走再切回数值一致；新会话 `$0.0000`；`screenshots/chat-1024.png`、`chat-960.png`、`chat-restart-usage-960.png` | PASS |
| 8 | 快照兜底 | 全量 E2E 002 套件（断线/重连/快照）一轮通过；003 用量快照校正单测（`usage-card.test.tsx`）+ 重启用量一致（Polish 场景） | PASS（断网杀引擎的子场景由 002 回归覆盖） |

## 三档窗口截图清单（真实 Electron 窗口）

路径：`.sdd/features/003-model-and-usage/acceptance/screenshots/`

| 文件 | 宽度 | 内容 |
|---|---|---|
| `models-1280.png` | 1280×800 | 设置-模型页签（Provider 四态/凭证/模型列表） |
| `state-disabled-1280.png` | 1280×800 | 未认证 provider 的模型置灰 + 原因 |
| `state-empty-1280.png` | 1280×800 | 新会话空态（用量 $0.0000） |
| `state-loading-1280.png` | 1280×800 | 模型目录刷新 loading 瞬间（脉冲取证） |
| `state-error-1280.png` | 1280×800 | 凭证表单校验错误态（Key 过短） |
| `chat-1024.png` | 1024×768 | Composer 模型/Agent 选择器 + 头部徽标 + 切换提示 + 右栏用量 |
| `chat-960.png` | 960×640 | 窄屏对话 + 右栏用量卡 + 消息级用量 |
| `chat-restart-usage-960.png` | 960×640 | 重启后用量一致性 |

## 性能测量（SC-007，原始毫秒）

`performance.json`（同目录）：

| 指标 | 实测 | 阈值 | 结果 |
|---|---|---|---|
| 模型页签首载（点击设置→模型页签→Provider 行可见） | **689 ms** | ≤2000 ms | PASS |
| 切换请求往返（选择目标模型→头部徽标更新） | **608 ms** | ≤1000 ms | PASS |
| usage 事件→右栏呈现（事件到达→tokens 行非零渲染） | **37 ms** | ≤500 ms | PASS |

> 测量方法：Playwright 驱动真实 Electron；页签首载取点击至首个 Provider 行可见；切换往返取选择至 header 徽标文本更新；usage 时延在页面内以 `onChatEvents` 事件时间戳与 MutationObserver 渲染时间戳差值计算（探针原始值见 `performance.json.usageProbe`）。

## 状态覆盖说明

- 空态：新会话用量 `$0.0000`（`state-empty-1280.png`）；无 Provider/无模型空态由组件单测覆盖（`ProviderList`/`ModelList` empty）。
- loading：模型目录刷新瞬间截图（`state-loading-1280.png`）+ 组件单测 loading 态。
- error：凭证表单校验错误（`state-error-1280.png`）；目录加载失败由组件单测 error 态覆盖（真实引擎下无法稳定制造 IPC 错误而不破坏会话）。
- disabled：未认证模型置灰+原因（`state-disabled-1280.png`）；Disabled provider 只读由单测覆盖（隔离环境无 disabled provider）。
