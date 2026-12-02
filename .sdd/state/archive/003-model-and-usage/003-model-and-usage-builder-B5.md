# 批次报告：003-model-and-usage / builder / B5

- 批次幂等号：003-B5-1c73e2ee（简报规范化串 `feature=003-model-and-usage;batch=B5;scope=T020-T023;dispatch=MCP;role=builder` 的 sha256 前 8 位；lead 派发号 003-B5）
- 执行会话：sessionId d65dde53-a3bd-5b83-a38b-40fe114c727b（接续：B4 核验通过后 lead 派发 B5）
- 分支：003-model-and-usage ｜ 起始 HEAD：06a17b6（期间 lead 派发提交 a3c52c1 落地，仅 .sdd/state）｜ 代码提交 HEAD：b661262f1cd54ac08d131500fa06b855c9515efd
- 本批任务子集：T020, T021, T022, T023（与 tasks.md 勾选一一对应：是；[X] 共 23）
- [X] 跳过语义确认：是（T001–T019 已完成未重做；T024–T036 未触碰）

## 变更与提交

- commit 哈希：`b661262`（`feat(003): B5 US2 …（T020–T023）`）；本报告 + skill-runs 随紧随其后的状态提交
- 变更文件清单（17 files：13 修改 + 4 新增；+598/−26 于已跟踪文件）：
  - `packages/shared/src/ipc-contract.ts`（修改）— `CreateSessionResult = SessionView & {defaultModelFallback?}`；`chat:createSession` 请求增加可选 `model`（临时选择）与响应类型收紧
  - `apps/desktop/src/main/ipc/chat.ts`（修改）— createSession：request.model 优先（enabled 校验/MODEL_NOT_AVAILABLE）否则 settings 默认注入/失效回退标记；返回 CreateSessionResult
  - `apps/desktop/src/main/index.ts`（修改，最小必要）— `sanitizeSettingsPatch` 白名单透传 `models`（T021 持久化断点，E2E 定位）
  - `apps/desktop/src/renderer/models/ModelList.tsx`（新增）— 分组/能力/上下文/价格（USD/1M 不换算）/状态标签/置灰原因/设为默认
  - `apps/desktop/src/renderer/models/ModelsSection.tsx`（修改）— 追加 ModelList；settings:get 读默认、settings:update 持久化并刷新
  - `apps/desktop/src/renderer/models/bridge.ts`（修改）— settings 桥表面（get/update）
  - `apps/desktop/src/renderer/sessions/Composer.tsx`（修改）— `NoSessionModelPicker`（扁平可搜索选项、临时选择提示）+ 纯 helpers
  - `apps/desktop/src/renderer/sessions/session-actions.ts`（修改）— createSession 接受可选 model 并透传，返回 CreateSessionResult
  - `apps/desktop/src/renderer/App.tsx`（修改，最小必要）— 新建会话弹窗模型选择、临时 model 参数、`defaultModelFallback` 一次性 warning、失效默认不在列表时占位
  - `apps/desktop/e2e/us8-models-usage.spec.ts`（修改）— 新增 US2 三场景（持久化+重启/临时选择不写回/失效回退提示）
  - 测试：`main/ipc/__tests__/chat-default-model.test.ts`（新增 6）、`renderer/models/__tests__/model-list.test.tsx`（新增 6）、`renderer/sessions/__tests__/composer-model.test.tsx`（新增 4）、`session-actions.test.tsx`（+1）、`settings-drawer.test.tsx`（闭包更新：settings fake）、`shared/__tests__/ipc-contract.test.ts`（+1 用例、类型断言更新）
  - `specs/003-model-and-usage/tasks.md`（修改）— 仅勾选 T020–T023

## 验证（档位：L1 全量 + L2 闭包 + us8 E2E）

- **L0**：`npm run typecheck` → PASS（exit 0）｜`npm run lint` → PASS（exit 0）
- **L1**：`npm run test:unit` → **desktop 522/522（60 files）**；**shared 76/76（5 files）**
- **L2**：`npm run test:integration` → **21 passed / 1 skipped（22；7 files）**
- **L4（E2E 前置）**：`npm run build -w @riccon/desktop` → PASS（renderer 2966.33kB + CSS 38.93kB）
- **L5（仅 us8）**：`npm run test:e2e -w @riccon/desktop -- us8` → **4 passed（29.5s）**
  - 分场景耗时（最终复跑）：US1 凭证 CRUD 7.9s；US2 持久化+重启 14.3s；US2 临时选择 3.9s；US2 失效回退 2.7s
  - 首轮全绿为 24.7s（修 E2E 定位/时序后）；最终源码复跑 29.5s → 两次全绿，无 flake
  - **重启方式**：同一测试内 `stopElectronApp(app, stateDir)` → `launchElectronApp({userDataDir, stateDir, enginePort, extraEnv:{XDG_CONFIG_HOME}})` 复用同 userData/state/端口；重启后 `settings.get` 与模型页默认徽标均保持
  - **临时选择不写回**：选下拉首个可用且非默认项 → createSession 回读 `SessionView.model` 等于该临时模型；`settings.get().models.defaultModel` 保持默认 A
  - **失效回退**：settings 写入不存在 `{ghost-provider, missing-model}` → 新建 → 提示「默认模型不可用，已使用引擎默认模型」出现且 count=1；默认设置未被覆盖
- **E2E 环境**：app fixture 隔离 userData/XDG_STATE_HOME/随机端口；本 spec 额外 `XDG_CONFIG_HOME` 临时目录（riccon-mock / riccon-mock-b 免认证 + openai 集成）；真实内置引擎；afterAll 删除配置目录与临时工作空间，引擎由 fixture 清理。
- **新增测试明细**：desktop +17（model-list 6、composer-model 4、chat-default-model 6、session-actions +1）＝505→522；shared +1＝75→76；L2 不变。
- **flake 复跑**：无 flake。过程性 E2E 失败均为定位器/时序问题（同名 provider 严格模式、workspace 注入需 reload、ModelInfo.id 实为 `echo`、Drawer 关闭控件、虚拟列表搜索、引擎预热期 models 为空），逐一定位修复后两轮全绿。单测过程性失败（SSR Select 值/标签、默认模型 id 语义）同样为夹具断言修正，未削弱产品断言。

原始结果摘要：

```text
typecheck_exit=0 ; lint_exit=0 ; build_exit=0
L1:  desktop Test Files 60 passed (60) | Tests 522 passed (522)
     shared  Test Files 5 passed (5)  | Tests 76 passed (76)
L2:  Test Files 7 passed (7) | Tests 21 passed | 1 skipped (22)
E2E: 4 passed (24.7s 首轮复跑 / 29.5s 最终)
```

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜时间：2026-12-02 13:43｜args 摘要：`feature=specs/003-model-and-usage; scope=T020,T021,T022,T023`；显式收窄「仅 T020–T023，T024–T036 禁止；checklist 未勾选即停并报告；只跑 us8」
- 通道：`Skill工具`（真实调用，无降级）
- 每批重新调用确认：是（本批首个执行动作）
- hook 检查：`.specify/extensions.yml` → `hooks: {}` → **hooks no-op**
- 协议脚本：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（钉住 SPECIFY_FEATURE_DIRECTORY + NO_PERSIST=1）→ ok
- checklist 门禁（只读）：requirements 16/16、model-usage 47/47（0 unchecked）→ PASS
- skill-runs 记录：`.sdd/state/skill-runs/003-model-and-usage.md` 第 16 行（builder B5 行）

## 偏差与规格疑点（需 lead 裁决/回源）

1. **契约冲突（规格疑点）**：`contracts/ipc-contract.md §会话创建` 写「请求不变」，但 spec FR-015 / quickstart §5 / tasks T022 要求「无会话临时选择仅用于本次创建」。实现按 spec 在 `chat:createSession` 请求增加可选 `model`（enabled 校验；不可用 → MODEL_NOT_AVAILABLE），响应扩为 `CreateSessionResult`。建议 lead 回源修订契约句。
2. **D1 main/index.ts**（最小必要）：`sanitizeSettingsPatch` 原先丢弃 `models`，导致「设为默认」不持久化（L1 无法发现，E2E 定位）；补白名单透传（结构归一/非法回退仍由 SettingsStore）。
3. **D2 renderer/App.tsx**（创建会话调用点）：新建会话弹窗模型选择、临时 model 参数、回退一次性提示只能落在 App（session-actions 之上唯一调用点）；未改 002 行为（无 선택时语义不变）。
4. **D3 settings-drawer.test.tsx**：为 ModelsSection 新增 `settings` 注入补 fake（闭包编译/测试需要），断言未削弱。
5. **D4 选择器实现取舍**：无会话选择器以扁平选项（label 含 provider 名）实现——rc-select 分组选项 + optionFilterProp 搜索过滤在实测中返回空，扁平化后 E2E 稳定；分组视觉保留在 T024 ModelSelect。

## 既有测试修改声明（宪法 VI：理由 + 非削弱）

1. `shared/ipc-contract.test.ts`：`chat:createSession` 响应断言由 `SessionView` 改为 `CreateSessionResult`（T021b 契约收紧；更强类型断言），并新增请求 model/回退标志用例。
2. `session-actions.test.tsx`：新增「临时 model 透传」用例（只增）。
3. `settings-drawer.test.tsx`：ModelsSection 渲染补 `settings` fake（闭包所需；只增）。

## 问题与风险

- **R1 交接 T024**：Composer 工具栏模型/Agent 下拉（分组、生成中禁用）将复用本批 helpers；届时可统一 `NoSessionModelPicker` 与 `ModelSelect` 样式。
- **R2 交接 T032/T033**：us8 仍无截图（T032）；文案内联，T033 集中抽取 i18n。
- **R3**：`CreateSessionResult` 已导出 → preload 桥类型自动同步（未改 preload 文件）；`session-actions` API 类型已兼容。
- **规格疑点**：见 §偏差-1（contract「请求不变」）。
- **风险**：无阻塞项；E2E 依赖 models.dev 预热（已用 `waitForModels` 与刷新轮询吸收）。

## 边界自检

- 事实源（.sdd 除台账/报告）未修改：是 ｜ spec/plan/checklists/constitution 未修改：是
- 写入边界：批内允许文件 + D1/D2/D3 最小必要（已申报）；preload/context-panel/其余 e2e 未改：是
- tasks.md 仅勾选 T020–T023：是
- 他人在工作区的未提交改动：无（lead 派发提交 a3c52c1 已含 current.json）
- E2E 残留：临时 config/workspace 删除；引擎/userData 由 fixture 清理；test-results/playwright-report 为既有 gitignore 产物

## 上下文状态

- 是否紧张/曾被压缩：否
- B6（T024–T028，US3）可同会话续跑；若 lead 偏好隔离亦可新开。
