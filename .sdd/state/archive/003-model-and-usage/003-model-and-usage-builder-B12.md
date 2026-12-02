# 批次报告：003-model-and-usage / builder / B12（T043–T046 converge R1 LOW）

- 批次幂等号：003-B12-79b694c1（简报规范化串 `feature=003-model-and-usage;batch=B12;scope=T043-T046;dispatch=MCP;role=builder` 的 sha256 前 8 位；lead 派发号 003-B12）
- 执行会话：sessionId d65dde53-a3bd-5b83-a38b-40fe114c727b（接续：B11 核验通过后 lead 派发 B12）
- 分支：003-model-and-usage ｜ 起始 HEAD：f9d4a96（期间 lead 派发提交 788dfa8 落地，仅 .sdd/state）｜ 代码提交 HEAD：607088f8b3dd6aa6128e6dc79b620265ccc349b8
- 本批任务子集：T043, T044, T045, T046（与 tasks.md 勾选一一对应：是；**[X] 46/46，unchecked 0**）
- [X] 跳过语义确认：是（仅 T043–T046）

## F5–F8 修复说明

| 发现 | 修复（文件） | 测试 |
|---|---|---|
| **F5/LOW** OAuth 默认凭证标签缺失 | `main/models/oauth.ts#connect`：`credentialLabel = label ?? defaultCredentialLabel(provider.name)` 并传入 `integration.oauth.connect({... label})`（与 key/external 一致，含时间） | `oauth.test.ts` +1（默认标签格式 `Provider P · YYYY-MM-DD HH:mm` + 显式 label 保留） |
| **F6/LOW** 切换提示使用 id 而非展示名 | `main/chat/gateway.ts`：`listMessages` 检测切换消息时按需调用 `client.model.list()/agent.list()` 构建展示名映射（失败/缺省为空表），`toMessageView(message, names?)` 优先展示名、缺失回退 id；保留 `已切换模型至 X / 已切换 Agent 至 Y` 文本契约 | `gateway.test.ts` +2（展示名优先/目录不可用回退 id）；**us8 US3 断言改为展示名**（`chosenName`） |
| **F7/LOW** 003 文案残留硬编码 | ① `OAuthWizard.tsx` 全量引用 `zhCN.oauth/common`（阶段/说明/授权页/方式/提交/打开浏览器/完成/重试/取消/关闭/aria）；② `ModelList.tsx` 状态标签常量与「重试」引用 zhCN；③ `App.tsx` defaultModelFallback 提示 → `zhCN.models.defaultFallbackHint`；④ `ProviderRow` 凭证类型英文原值 → `zhCN.credentialTypes`（key→密钥 / oauth→OAuth 授权 / external→外部凭证）；⑤ i18n 增补 `successTitle/modeLabel/codeAria/credentialTypes/defaultFallbackHint` | 受影响组件测试全部保持通过（文案值不变；凭证类型文本无人断言旧英文；无断言削弱） |
| **F8/LOW** 极长模型名/价格无截断 | `styles.css` 新增 `.ric-truncate`（ellipsis）与 `.ric-chat-header__badge`（max-width 220px）；`ChatHeader` 徽标加 `ric-truncate` + `title` 全文；`ModelList` 名称/价格加 `ric-truncate` + `title` + maxWidth；`ModelSelect/AgentSelect/NoSessionModelPicker` 增加 maxWidth（rc-select 自带省略+title） | `chat-header.test.tsx` +1（title/class）、`model-list.test.tsx` +1（长名 title/class） |

## 变更与提交

- commit 哈希：`607088f`（`fix(003): B12 converge R1 LOW 收尾（T043–T046）`）；本报告 + skill-runs 随紧随其后的状态提交
- 变更文件：`main/models/oauth.ts`(+test)、`main/chat/gateway.ts`(+test)、`renderer/models/{OAuthWizard,ModelList,ProviderRow,ModelSelect,AgentSelect}.tsx`、`renderer/sessions/{ChatHeader,Composer}.tsx`、`renderer/App.tsx`（仅 fallback 文案）、`renderer/i18n/zh-CN.ts`、`renderer/styles.css`（仅新增类）、`e2e/us8`（展示名断言）、对应测试、tasks
- **未提交（运行副作用）**：002/003 `acceptance` 截图与 `performance.json` 被 E2E 重写（按约束不提交）。

## 验证（原始结果）

- **L0**：`npm run typecheck` → PASS（exit 0）｜`npm run lint` → PASS（exit 0）
- **L1**：`npm run test:unit` → **desktop 566/566（68 files）**；**shared 77/77（5 files）**
- **L2**：`npm run test:integration` → **21 passed / 1 skipped（22；7 files）**
- **L4**：`npm run build -w @riccon/desktop` → PASS
- **us8 全场景 ×1**：`npm run test:e2e -w @riccon/desktop -- us8` → **8 passed（59.9s）**（US1 7.7s / US2 10.8+5.1+2.7s / US3 10.9+5.1s / US4 6.9s / Polish 10.2s；US3 展示名断言通过）
- **新增测试**：desktop +5（oauth +1、gateway +2、model-list +1、chat-header +1）＝561→566；shared 不变。
- **flake 复跑**：无失败；无 flake。

原始结果摘要：

```text
typecheck_exit=0 ; lint_exit=0 ; build_exit=0
L1:  desktop Test Files 68 passed (68) | Tests 566 passed (566)
     shared  Test Files 5 passed (5)  | Tests 77 passed (77)
L2:  Test Files 7 passed (7) | Tests 21 passed | 1 skipped (22)
E2E us8: 8 passed (59.9s)
```

## skill 执行证据

- 派发路径：**MCP**（`dispatch_path=MCP`）
- 执行 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜时间：2026-12-02 16:12｜args 摘要：`feature=specs/003-model-and-usage; scope=T043,T044,T045,T046`；显式收窄「仅 LOW 收尾四项」
- 通道：`Skill工具`（真实调用，无降级）
- 每批重新调用确认：是（本批首个执行动作）
- hook：`.specify/extensions.yml` → `hooks: {}` → **hooks no-op**
- 协议脚本：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（钉住 + NO_PERSIST=1）→ ok；checklist 16/16、47/47 → PASS
- skill-runs 记录：`.sdd/state/skill-runs/003-model-and-usage.md` 第 23 行（builder B12 行）

## 既有测试修改声明

- `us8 US3`：切换提示断言由「模型 id」改为「展示名」（T044 目标行为；更强语义断言）。
- 其余均为新增用例/断言；无削弱或删除。

## 问题与风险

- **R1 F6 展示名来源**：以 main 侧目录（model.list/agent.list）按需解析，失败自动回退 id；不增加持久缓存（每次 listMessages 仅在存在切换消息时额外拉取一次）。
- **R2 F7 范围**：OAuthWizard/ModelList/App fallback/ProviderRow 已集中；settings 既有 001 文案不在 003 范围。
- **R3**：验收截图运行副作用未提交（002/003），待 lead 最终 converge 重跑后确认基线。
- **风险**：无阻塞项；tasks 46/46 全勾选。

## 边界自检

- 事实源（.sdd 除台账/报告）未修改：是 ｜ shared 契约/preload/spec/plan/checklists 未改：是
- 写入边界：main/models/oauth.ts、main/chat/gateway.ts、renderer/models/**、sessions/{ChatHeader,Composer}、App（fallback 文案）、i18n、styles.css（仅新增类）、对应测试、e2e/us8、tasks：是
- acceptance 截图/performance.json 运行副作用未提交：是
- tasks.md：46/46 全勾选（T001–T046）

## 上下文状态

- 是否紧张/曾被压缩：否
- 建议：lead 复验后交 auditor converge R2；converge 终局重跑将再生成 acceptance 截图，门③前确认提交基线。
