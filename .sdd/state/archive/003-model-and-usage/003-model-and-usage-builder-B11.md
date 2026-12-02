# 批次报告：003-model-and-usage / builder / B11（T039–T042 converge R1 差距）

- 批次幂等号：003-B11-e09b87b3（简报规范化串 `feature=003-model-and-usage;batch=B11;scope=T039-T042;dispatch=MCP;role=builder` 的 sha256 前 8 位；lead 派发号 003-B11）
- 执行会话：sessionId d65dde53-a3bd-5b83-a38b-40fe114c727b（接续：converge R1 未 Converged、lead 派发 B11）
- 分支：003-model-and-usage ｜ 起始 HEAD：f00ff70（期间 lead 派发提交 c463a3f 落地，仅 .sdd/state）｜ 代码提交 HEAD：f601d14c7c705ca35f642b98cd8708f87c9e91b0
- 本批任务子集：T039, T040, T041, T042（与 tasks.md 勾选一一对应：是；**[X] 42/46**，T043–T046 未触碰）
- [X] 跳过语义确认：是（仅 T039–T042）

## F1–F4 修复说明

| 发现 | 修复（文件） | 测试 |
|---|---|---|
| **F1/HIGH** 模型列表未展示输入/输出模态 | `renderer/models/ModelList.tsx`：新增 `formatModalities`（中文映射 文本/图像/音频/视频/文档/文件，未知原值直出；空数组→null 不显示）；在模型行紧凑元信息中追加 `输入 … · 输出 …`（`data-testid="model-modalities"`） | `model-list.test.tsx` +2（映射/渲染；空模态不渲染） |
| **F2/MEDIUM** 快照校正仅比较 cost（零成本模型丢事件不收敛） | `renderer/context-panel/UsageCard.tsx`：新增 `totalTokens`；`resolveUsage` 在 `cost` 相等时比较 tokens 总量（快照更高→采快照；事件更高→采事件；相等→事件），覆盖 cost=0 mock 基线 | `usage-card.test.tsx` +2（零成本 tokens 校正/渲染；事件更全时采事件） |
| **F3/MEDIUM** 默认模型不可用时无保留标记 | `renderer/models/ModelList.tsx`：新增 `defaultModelAvailability`（不在列表→deleted；enabled=false→disabled）；列表顶部 Alert `default-model-unavailable`（data-reason + 文案「已从列表删除」/「未认证或已禁用」，引导重设）；**不改写设置、保留原选择**（ModelsSection 透传的 defaultModel 未动） | `model-list.test.tsx` +2（deleted/disabled/正常三态） |
| **F4/MEDIUM** 无可用模型/凭证失效无可操作提示 | ① `main/chat/gateway.ts#normalizeChatError`：引擎 `No model is available…` → `MODEL_NOT_AVAILABLE` + action `openSettings` + 中文引导；② 新增 `renderer/models/model-guidance.ts`；③ `App.tsx#handleChatError` 与 `ChatPane.tsx#handleError` 对 MODEL_NOT_AVAILABLE 改用 warning 引导文案「没有可用模型，请先在『设置 → 模型』中配置…」；composer 发送失败错误透传不变（main 映射文案已含引导） | `gateway.test.ts` +1（normalizeChatError）；`model-guidance.test.ts` 新增 1 文件/1 用例；`composer-state.test.ts` 增补断言（MODEL_NOT_AVAILABLE 原样透传） |

- i18n：`renderer/i18n/zh-CN.ts` 增补 modality 映射、默认不可用文案、无模型引导。
- 视觉：沿用暖纸 tokens；告警用 AntD warning Alert；未新增色值。

## 变更与提交

- commit 哈希：`f601d14`（`fix(003): B11 converge R1 差距修复（T039–T042）`）；本报告 + skill-runs 随紧随其后的状态提交
- 变更文件：`main/chat/gateway.ts`(+test)、`renderer/models/{ModelList,model-guidance}.tsx/ts`(+tests)、`renderer/context-panel/UsageCard.tsx`(+test)、`renderer/sessions/{ChatPane.tsx, __tests__/composer-state.test.ts}`、`renderer/App.tsx`（T042 最小接线）、`renderer/i18n/zh-CN.ts`、`specs/003 tasks.md`
- **未提交（运行副作用）**：002/003 `acceptance` 截图与 `performance.json` 被 E2E 重写（按约束不提交）。

## 验证（原始结果）

- **L0**：`npm run typecheck` → PASS（exit 0）｜`npm run lint` → PASS（exit 0）
- **L1**：`npm run test:unit` → **desktop 561/561（68 files）**；**shared 77/77（5 files）**
- **L2**：`npm run test:integration` → **21 passed / 1 skipped（22；7 files）**
- **L4**：`npm run build -w @riccon/desktop` → PASS
- **us8 全场景 ×1**：`npm run test:e2e -w @riccon/desktop -- us8` → **8 passed（1.0m）**（US1 6.2s / US2 11.3+6.1+2.6s / US3 11.6+4.7s / US4 6.7s / Polish 10.3s）
- **新增测试**：desktop +8（model-list +4、usage-card +2、gateway +1、composer-state 断言增补；model-guidance 新文件 +1）＝553→561；shared 不变。
- **flake 复跑**：无失败；无 flake。

原始结果摘要：

```text
typecheck_exit=0 ; lint_exit=0 ; build_exit=0
L1:  desktop Test Files 68 passed (68) | Tests 561 passed (561)
     shared  Test Files 5 passed (5)  | Tests 77 passed (77)
L2:  Test Files 7 passed (7) | Tests 21 passed | 1 skipped (22)
E2E us8: 8 passed (1.0m)
```

## skill 执行证据

- 派发路径：**MCP**（`dispatch_path=MCP`）
- 执行 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜时间：2026-12-02 15:47｜args 摘要：`feature=specs/003-model-and-usage; scope=T039,T040,T041,T042`；显式收窄「仅 T039–T042，不执行 T043–T046」
- 通道：`Skill工具`（真实调用，无降级）
- 每批重新调用确认：是（本批首个执行动作）
- hook：`.specify/extensions.yml` → `hooks: {}` → **hooks no-op**
- 协议脚本：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（钉住 + NO_PERSIST=1）→ ok；checklist 16/16、47/47 → PASS
- skill-runs 记录：`.sdd/state/skill-runs/003-model-and-usage.md` 第 22 行（builder B11 行）

## 既有测试修改声明

- `composer-state.test.ts`：在既有错误用例内**增补** MODEL_NOT_AVAILABLE 透传断言（只增，无削弱）。
- `model-list.test.tsx` / `usage-card.test.tsx` / `gateway.test.ts`：新增用例（只增）。

## 问题与风险

- **R1 交接 T043–T046**：OAuth 默认 label、切换提示展示名、文案集中残留（OAuthWizard/ModelList 状态标签/App fallback/凭证类型中文）、超长名称截断+tooltip 仍在 converge 差距清单（本批未触碰）。
- **R2 F4 覆盖口径**：401/403 仍映射 `CHAT_ENGINE_UNAVAILABLE`（002 既有语义，未改）；「凭证失效」主要经模型不可用/连接错误路径体现，若 auditor 要求更细映射可在后续任务扩展。
- **R3**：验收截图运行副作用未提交（002/003）。
- **风险**：无阻塞项。

## 边界自检

- 事实源（.sdd 除台账/报告）未修改：是 ｜ spec/plan/checklists/constitution/shared 契约语义未改：是
- 写入边界：批内 renderer/models、context-panel、sessions（T042 提示）、App（T042 最小接线）、main/chat/gateway.ts（T042 映射）、对应测试、tasks：是
- acceptance 截图/performance.json 运行副作用未提交：是
- tasks.md：42/46 勾选（仅 T039–T042 新增）

## 上下文状态

- 是否紧张/曾被压缩：否
- 建议：lead 复验后，按 converge R1 差距清单继续 T043–T046，再交 auditor converge R2。
