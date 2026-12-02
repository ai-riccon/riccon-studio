# 批次报告：003-model-and-usage / builder / B2

- 批次幂等号：003-B2-17c4813e（简报规范化串 `feature=003-model-and-usage;batch=B2;scope=T005-T009;dispatch=MCP;role=builder` 的 sha256 前 8 位；lead 派发号 003-B2）
- 执行会话：sessionId d65dde53-a3bd-5b83-a38b-40fe114c727b（接续：B1 核验通过后 lead 派发 B2）
- 分支：003-model-and-usage ｜ 起始 HEAD：e56f423（期间 lead 派发提交 1183e93 落地，仅改 current.json）｜ 代码提交 HEAD：3b5741ae7fe23bd29b9b0253600de2cc4f2f6f1a
- 本批任务子集：T005, T006, T007, T008, T009（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（T001–T004 已完成未重做；T010–T036 未触碰）

## 变更与提交

- commit 哈希：`3b5741a`（`feat(003): B2 foundational 前半 …（T005–T009）`）；本报告 + skill-runs 随紧随其后的状态提交
- 变更统计：9 files changed, +2218/−8（含 4 个新增 `main/models/**` 文件）
- 变更文件清单：
  - `apps/desktop/src/main/settings/store.ts`（修改）— normalize/applyPatch/toView 读写 models.defaultModel；视图恒透出 `{defaultModel:null}`；不 bump schemaVersion
  - `apps/desktop/src/main/settings/__tests__/store.test.ts`（修改）— +5 用例（默认 null/持久化重载/清空/非法回退/旧配置归一）
  - `apps/desktop/src/main/models/gateway.ts`（新增）— `ModelsGatewayClient` SDK 子集、四态聚合、ModelView/AgentView、key/external 凭证 CRUD、MODEL_* 错误映射、MODEL_LIST_PAGE_SIZE 截断
  - `apps/desktop/src/main/models/oauth.ts`（新增）— 单并发 OAuth attempt 状态机（connect/status/complete/cancel、引擎 expires 与本地 5 分钟兜底、完成确保凭证激活）
  - `apps/desktop/src/main/models/__tests__/models-gateway.test.ts`（新增）— 11 用例（fake SDK）
  - `apps/desktop/src/main/models/__tests__/oauth.test.ts`（新增）— 10 用例（fake SDK 全状态）
  - `packages/shared/src/chat.ts`（修改）— +`MODEL_LIST_PAGE_SIZE = 500`
  - `packages/shared/src/__tests__/model-types.test.ts`（修改）— 常量断言补 1 行（用例数不变）
  - `specs/003-model-and-usage/tasks.md`（修改）— 仅勾选 T005–T009

## 验证（档位：L1 全量 + L2 闭包定向）

选择集来源：testing-standards 闭包映射（`main/models/**`、`main/settings/**`、`packages/shared/**` → 对应单测 + IPC 契约测试全集 + typecheck）+ 横切清单（共享类型/IPC 契约 → 加宽，converge 必查）。

- **L0**：`npm run typecheck` → PASS（exit 0）｜`npm run lint` → PASS（exit 0）
- **L1**：`npm run test:unit`（desktop + shared）→ **desktop 453/453 passed（51 files）**；**shared 71/71 passed（5 files）**
  - 新增 26 用例：models-gateway 11 + oauth 10 + settings store +5（427 → 453）
- **L2**：`npm run test:integration` → **20 passed / 1 skipped（21；7 files）**，与基线一致
- **新增测试明细**：
  - `models-gateway.test.ts`（11）：四态聚合（no-auth/connected/needs-auth/disabled/孤儿 integration→needs-auth）、methods/fields 映射（5 类认证、hidden 字段过滤、oauth/external methodID）、凭证脱敏（序列化不含 `sk-test-…`/`"value"`）、ModelView 全字段与 enabled 叠加（5 种 provider 状态 + 未知 provider）、MODEL_LIST_PAGE_SIZE 截断、AgentView、key 创建（trim/默认标签/默认激活/activate=false/短 key/长 label/provider 缺失）、external 创建与方法校验、activate/remove 成功与 404→MODEL_CREDENTIAL_INVALID、transport→CHAT_ENGINE_UNAVAILABLE
  - `oauth.test.ts`（10）：connect 视图无 token、单并发拒绝、provider/method 不存在、pending→complete（激活引擎落凭证）、failed/expired 丢弃、本地 `OAUTH_ATTEMPT_MAX_MS` 兜底（不调引擎）、code 模式必填 code、引擎 400 与未落凭证保留 attempt 可重试、单条既有 oauth 凭证复用、cancel、重启丢弃
  - `store.test.ts`（+5）：见上
- **flake 复跑**：无 flake。过程性 1 失败为测试假件缺陷（fake status 未模拟引擎落凭证），修复假件后定向 41/41、全量 453+71 两次运行稳定（L1 全量 1 次 + 定向复跑）。
- **残留清理**：真实引擎探针已 kill 子进程并删除临时 XDG/userData 根目录与探针脚本；无容器/卷；仓库无临时文件残留（`git status` 仅批内文件）。

原始结果摘要：

```text
typecheck_exit=0 ; lint_exit=0
L1:  desktop Test Files 51 passed (51) | Tests 453 passed (453)
     shared  Test Files 5 passed (5)  | Tests 71 passed (71)
L2:  Test Files 7 passed (7) | Tests 20 passed | 1 skipped (21)
```

## OAuth complete 真实引擎实测结论（T009 前置取证）

**结论：`integration.oauth.complete`（及 auto 尝试的 status=complete）由引擎自动落凭证，客户端无需/无法补建 oauth 凭证；main 只需在完成后校验凭证存在并激活。**

证据（三层）：

1. **真实引擎运行探针**（bundled `apps/desktop/resources/engine/win32-x64/opencode.exe`，隔离 XDG_STATE/CONFIG/DATA/CACHE + HOME/USERPROFILE 与随机端口 15072/11182，未污染用户环境）：
   - `provider.list` 初始为空，集成目录在 models.dev 加载后可见；共发现 OAuth 方法：`digitalocean/browser`（auto）、`github-copilot/device`、`gitlab/pkce`、`openai/chatgpt-token-sharing`。
   - 实测 `integration.oauth.connect`（digitalocean/browser）→ 返回 `{attemptID, url, instructions, mode:'auto', time.expires=+600s}`；`status` → `pending`；`cancel` 成功；`credential.list` 在 connect 后仍为空（未完成无凭证）。
   - **限制**：完成真实第三方授权需要真实账号，无法在无人环境走通 success 分支；success 路径结论以第 2 层证据为准。
2. **引擎 API 文档字符串（二进制内嵌，`grep -a` + 字节段取证）**：
   - `integration.oauth.complete` → “Complete a code-based OAuth attempt and **store the resulting credential**. For an automatic attempt with `paste`, `code` is the redirect URL copied from the browser, and the result arrives through the attempt status.”
   - `credential.create` → “It **becomes the integration's active credential** unless activate is false and the integration already has one.”
   - `integration.connect.key/external` → “Run a key/external authentication method and **store the resulting credential**.”
3. **SDK 签名**：`oauth.complete`/`oauth.status` 返回 `void`/status（不暴露 refresh/access/expires），`CredentialCreateInput` 的 oauth 分支需调用方自带 token —— 结构上排除了 main 自行补建 oauth 凭证的可行路径。

**实现落点**：`ensureCredential` 在 status/complete 成功后列凭证 → 取本次新增（或该 integration 唯一）oauth 凭证 → 未激活则 `credential.activate`；未发现凭证时抛 `MODEL_OAUTH_FAILED` 并**保留 attempt**（渲染层可重试轮询/提交）。与 research R2 语义一致，fallback 分支以「不可行 + 文档证据」记录而非臆造 token 来源。

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜时间：2026-12-02 13:07｜args 摘要：`feature=specs/003-model-and-usage; scope=T005,T006,T007,T008,T009`；显式收窄「仅 T005–T009，T010–T036 禁止；checklist 未勾选即停并报告」
- 通道：`Skill工具`（真实调用，无降级）
- 每批重新调用确认：是（本批首个执行动作，未复用 B1 上下文替代真实调用）
- hook 检查：`.specify/extensions.yml` → `hooks: {}` → **hooks no-op**
- 协议脚本：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（`SPECIFY_FEATURE_DIRECTORY` 钉住 + `NO_PERSIST=1`）→ FEATURE_DIR + AVAILABLE_DOCS ok
- checklist 门禁（只读）：requirements 16/16、model-usage 47/47（0 unchecked）→ PASS
- skill-runs 记录：`.sdd/state/skill-runs/003-model-and-usage.md` 第 13 行（builder B2 行）

## 问题与风险

- **R1 交接 T010**：`createModelsGateway`/`createModelsOAuth` 已在 main 层就绪，但尚未在 `main/index.ts` 装配、未注册 `models:*` IPC；T010 需注入 `resolveConnection` 并补脱敏断言（响应序列化不含测试密钥串）。`ModelsGatewayClient.credential.create` 保留于 SDK 子集（T006 要求）但当前无调用点（引擎自动落凭证）。
- **R2 `AppSettingsView.models` 运行时恒在、类型仍可选**：B1 为兼容保留 optional；T005 后 `toSettingsView` 恒返回 `{defaultModel:null}`。renderer 读取建议 `view.models?.defaultModel ?? null`；若需收紧为必选需改 shared 类型（本批写界仅 chat.ts 常量，未做）。
- **R3 OAuth 完成可见性**：若引擎凭证列表存在最终一致性延迟，`ensureCredential` 可能先抛 `MODEL_OAUTH_FAILED`（attempt 保留，轮询/重试可恢复）；T010/T017 需按「可重试」处理该码。
- **R4 本地兜底**：`OAuthAttemptView.expiresAt` 返回引擎 expires；本地 deadline 取 `min(引擎, now+5min)`，状态机内部生效（data-model 语义）。
- **规格疑点**：无（字段/通道/校验规则逐字对照 data-model 与 contracts；MODEL_LIST_PAGE_SIZE 按 B1 R3 裁决补入）。
- **风险**：无阻塞项。

## 边界自检

- 事实源（.sdd 除台账/报告）未修改：是 ｜ spec/plan/checklists/constitution 未修改：是
- 写入边界：仅 `main/models/**`、`main/settings/store.ts` 与其 `__tests__`、`shared/chat.ts`（常量）与对应测试；main/ipc、preload、renderer、e2e 未改：是
- tasks.md 仅勾选 T005–T009（当前 [X] 共 9 项）：是
- B1 D3 的 `CHAT_SWITCH_CHANNELS_PENDING_T011` allowlist 未触碰（属 T011）
- 他人在工作区未提交改动：无

## 上下文状态

- 是否紧张/曾被压缩：否
- B3（T010–T014）可同会话续跑；若 lead 偏好隔离亦可新开（无压缩交接负担）。
