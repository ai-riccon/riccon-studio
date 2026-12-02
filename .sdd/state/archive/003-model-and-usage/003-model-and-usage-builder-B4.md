# 批次报告：003-model-and-usage / builder / B4

- 批次幂等号：003-B4-b3f5b487（简报规范化串 `feature=003-model-and-usage;batch=B4;scope=T015-T019;dispatch=MCP;role=builder` 的 sha256 前 8 位；lead 派发号 003-B4）
- 执行会话：sessionId d65dde53-a3bd-5b83-a38b-40fe114c727b（接续：B3 核验通过后 lead 派发 B4）
- 分支：003-model-and-usage ｜ 起始 HEAD：d0462b8（期间 lead 派发提交 daf5b46 落地，仅 .sdd/state）｜ 代码提交 HEAD：0eb828a64d2d9af38997427587dd03e203e2d31f
- 本批任务子集：T015, T016, T017, T018, T019（与 tasks.md 勾选一一对应：是；[X] 共 19）
- [X] 跳过语义确认：是（T001–T014 已完成未重做；T020–T036 未触碰）

## 变更与提交

- commit 哈希：`0eb828a`（`feat(003): B4 US1 …（T015–T019）`）；本报告 + skill-runs 随紧随其后的状态提交
- 变更文件清单（12 files：1 修改 + 11 新增；不含 tasks/台账）：
  - `apps/desktop/src/renderer/models/ProviderRow.tsx`（新增）— 四态徽标（图标+文案）、认证方式、脱敏凭证列表、禁用只读、列表空/加载/错误态
  - `apps/desktop/src/renderer/models/CredentialCreateModal.tsx`（新增）— FormFieldView 表单（text/password/select、required）、external method 选择、校验/错误态、CreateCredentialInput 构造
  - `apps/desktop/src/renderer/models/OAuthWizard.tsx`（新增）— 无框架控制器（connect/轮询 500→2000ms 退避/complete/code/cancel/本地超时/重试、MODEL_OAUTH_FAILED 保留 attempt）+ 受控展示体
  - `apps/desktop/src/renderer/models/ModelsSection.tsx`（新增）— 设置「模型」区块：modelsStore（ensureLoaded/invalidate 订阅）+ 凭证/OAuth 交互接线
  - `apps/desktop/src/renderer/models/bridge.ts`（新增）— preload 桥最小结构化访问器（globalThis.riccon.models/onModelsInvalidate + openExternalUrl）；测试 tsconfig 无 DOM lib 的兼容访问
  - `apps/desktop/src/renderer/settings/SettingsDrawer.tsx`（修改）— 新增「模型」页签（排序 引擎/更新/模型/隐私/权限规则/关于）
  - 测试：`renderer/models/__tests__/{provider-row,credential-modal,oauth-wizard}.test.tsx`、`renderer/settings/__tests__/settings-drawer.test.tsx`（新增）
  - `apps/desktop/e2e/us8-models-usage.spec.ts`（新增）— US1 E2E（真实引擎 + 隔离 XDG）
  - `specs/003-model-and-usage/tasks.md`（修改）— 仅勾选 T015–T019
- 未新增依赖；复用 AntD 5 / icons / 002 tokens 变量（无新色）。

## 验证（档位：L1 全量 + L2 闭包定向 + us8 E2E 首跑）

- **L0**：`npm run typecheck` → PASS（exit 0）｜`npm run lint` → PASS（exit 0）
- **L1**：`npm run test:unit` → **desktop 505/505（57 files）**；**shared 75/75（5 files）**
- **L2**：`npm run test:integration` → **21 passed / 1 skipped（22；7 files）**
- **L4（E2E 前置）**：`npm run build -w @riccon/desktop` → PASS（renderer 2953.15kB + CSS 38.93kB，7.05s 复建）
- **L5（仅 us8）**：`npm run test:e2e -w @riccon/desktop -- us8` → **1 passed**
  - 首跑（首轮构建后）：**6.2s**（suite 6.8s）
  - 最终源码复建后复跑：**5.0s**（suite 5.6s）→ 两次全绿，无 flake
  - 环境：app fixture 隔离临时 userData + XDG_STATE_HOME + 随机端口；本 spec 以 `extraEnv.XDG_CONFIG_HOME` 指向临时配置目录（预置 `riccon-mock`（免认证）与 `openai`（集成 key/oauth，needs-auth））；真实内置引擎；afterAll 删除配置目录，引擎由 fixture 兜底清理。
  - 断言：Provider 行可见；状态徽标 `data-status ∈ {no-auth, connected, needs-auth, disabled}`；Riccon Mock=免认证、OpenAI=需认证（图标+文案含「需认证」）；添加 Key（无害值 `sk-test-riccon-0000`+标签）→ 凭证出现且默认激活、**页面全文不含密钥串**、状态迁移 needs-auth→connected；删除（确认）→ 凭证消失、状态回 needs-auth、仍无密钥回显。
  - **四态口径**：隔离环境实际覆盖 no-auth/needs-auth/connected（真实迁移）；disabled 无可用 provider，由组件单测覆盖（`provider-row.test.tsx` 四态断言）。**未触发降级**（key 方法可用，CRUD 全链路成功）。
- **新增测试明细**：provider-row 7、credential-modal 7、oauth-wizard 12（控制器 fake timers 全状态 + 展示体）、settings-drawer 4 → desktop +30（475 → 505）；shared/ L2 无变化。
- **flake 复跑**：无 flake。过程性失败均为测试自身问题（AntD CJK 自动空格断言、React JSX runtime、OAuth 测试缺省 Date.now 导致立即过期），修复后定向 38/38、全量 505+75 稳定。

原始结果摘要：

```text
typecheck_exit=0 ; lint_exit=0 ; build_exit=0
L1:  desktop Test Files 57 passed (57) | Tests 505 passed (505)
     shared  Test Files 5 passed (5)  | Tests 75 passed (75)
L2:  Test Files 7 passed (7) | Tests 21 passed | 1 skipped (22)
E2E: us8 1 passed (6.2s 首跑；5.0s 最终 HEAD 复跑)
```

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜时间：2026-12-02 13:29｜args 摘要：`feature=specs/003-model-and-usage; scope=T015,T016,T017,T018,T019`；显式收窄「仅 T015–T019，T020–T036 禁止；checklist 未勾选即停并报告；仅跑 us8」
- 通道：`Skill工具`（真实调用，无降级）
- 每批重新调用确认：是（本批首个执行动作）
- hook 检查：`.specify/extensions.yml` → `hooks: {}` → **hooks no-op**
- 协议脚本：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（钉住 SPECIFY_FEATURE_DIRECTORY + NO_PERSIST=1）→ ok
- checklist 门禁（只读）：requirements 16/16、model-usage 47/47（0 unchecked）→ PASS
- skill-runs 记录：`.sdd/state/skill-runs/003-model-and-usage.md` 第 15 行（builder B4 行）

## 实现说明与交接

- **桥访问器**：T018 简报的 `createModelsStore({subscribeInvalidate: (cb) => window.riccon.onModelsInvalidate(cb)})` 以 `renderer/models/bridge.ts#getModelsBridge()`（`globalThis.riccon`）等价实现——原因：测试 tsconfig（tsconfig.tests.json）不含 DOM lib，组件被单测导入时 `window` 字面量无法编译；运行时语义与 preload 桥一致（`window.riccon === globalThis.riccon`）。`ModelsSection` 单测注入 store/api，无桥依赖。
- **R1 交接 T020/US2**：本批不含模型列表/默认模型；`ModelsSection` 仅 Provider 区块，T020 将在同页签追加模型列表。
- **R2 交接 T032/T033**：us8 当前为 US1 片段（无截图）；T032 需补三档窗口截图与全 US 串联；文案已内联中文，T033 集中到 i18n 时统一抽取。
- **R3 OAuth 打开浏览器**：renderer 经 `globalThis.open(url,'_blank','noopener,noreferrer')`（preload 未暴露 shell.openExternal；如后续需要系统默认浏览器语义，可在 preload 增补通道——属后续批次）。
- **R4 视觉**：使用 002 暖纸 tokens 变量与既有 AntD 设置样式（`.settings-section`/`.ric-settings`）；未引入新色；无独立 CSS 文件（避免 styles.css 越界改动）。
- **规格疑点**：无（字段/通道/错误码对照 data-model/contracts）。
- **风险**：无阻塞项；E2E 依赖 models.dev 首载（刷新轮询已吸收，观察 60s 上限内稳定）。

## 边界自检

- 事实源（.sdd 除台账/报告）未修改：是 ｜ spec/plan/checklists/constitution 未修改：是
- 写入边界：仅 renderer/models/**、SettingsDrawer 与其 __tests__、e2e/us8 + 必要 fixture（本批未改 fixtures）；main/preload/shared/sessions/context-panel/其余 e2e 未改：是
- tasks.md 仅勾选 T015–T019：是
- 他人在工作区的未提交改动：无（lead 派发提交 daf5b46 已含 current.json）
- E2E 残留：临时配置目录已删除；引擎/用户数据由 fixture 清理；playwright-report/test-results 为既有 gitignore 产物

## 上下文状态

- 是否紧张/曾被压缩：否
- B5（T020–T023，US2）可同会话续跑；若 lead 偏好隔离亦可新开。
