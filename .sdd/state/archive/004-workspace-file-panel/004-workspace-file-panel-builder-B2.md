# 批次报告：004-workspace-file-panel / builder / B2

- 批次幂等号：004-B2（会话内委派简报，以简报声明幂等号为准）
- 执行会话：由 lead 会话 `85541337-bc22-44b3-af1c-68a84e22e7b7` 委派（子代理会话；本会话未发生压缩）
- 分支：004-workspace-file-panel ｜ 开工 HEAD：a4b8e84（工作树含 lead 未提交台账；施工期间 lead 提交 0270a1f，仅 .sdd/specs 文档）｜产品提交 HEAD：**d99efd7**
- 本批任务子集：T005, T006, T007, T008, T009, T010（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外任务 T011–T028 未触碰：是，均保持 `[ ]`）

## 变更与提交

- commit 哈希：`d99efd7`（feat(004): B2 文件服务双后端与 IPC/AppShell 容器（T005–T010））；证据提交紧随其后（仅本报告 + skill-runs）
- 变更清单（22 文件，+2115/-18）：
  - `apps/desktop/src/main/files/service.ts`（新增：活动工作空间复核/路径守卫/limit 语义/后端路由/本地动作目标复核）
  - `apps/desktop/src/main/files/local-backend.ts`（新增：readdir/stat/按上限读取/realpath；过滤排序；递归搜索 truncated；text/image/binary/too-large 映射）
  - `apps/desktop/src/main/files/engine-backend.ts`（新增：client.file.list/find/read；limit+1 判 truncated；size/modifiedAt=null；目录读取 disambiguation；错误映射）
  - `apps/desktop/src/main/files/mime.ts`（修改：新增 `inferMimeHint` 扩展名提示，T005/T006 的 mimeHint 字段最小必需）
  - `apps/desktop/src/main/files/__tests__/service.test.ts` / `local-backend.test.ts` / `engine-backend.test.ts`（新增）
  - `apps/desktop/src/main/ipc/files.ts`（新增：5 通道注册 + 注入 shell 本地动作）
  - `apps/desktop/src/main/ipc/__tests__/files.test.ts`（新增：通道注册/载荷透传/shell/外部模式/错误规范化）
  - `apps/desktop/src/main/index.ts`（修改：FileService 装配（模式/连接/workspaceService）、files IPC 注册、菜单 onOpenFiles → broadcast app:navigateFiles）
  - `apps/desktop/src/main/menu/app-menu.ts` + `__tests__/app-menu.test.ts`（修改：「打开工作区文件」CmdOrCtrl+Shift+E）
  - `apps/desktop/src/renderer/app-shell/AppShell.tsx` + 两个测试（修改：sidePanelView context|files、files 槽、中央预览主视图（chat 保持挂载并 hidden）、返回按钮）
  - `apps/desktop/src/renderer/theme/tokens.css`、`styles.css`（修改：文件面板 380px（360–400 token 带）、预览主视图样式）
  - `apps/desktop/src/renderer/i18n/zh-CN.ts`（修改：files 文案段）
  - `apps/desktop/src/renderer/files/format.ts` + `__tests__/format.test.ts`（新增：formatBytes/splitPathSegments/fileNameOf/joinAbsolutePath）
  - `apps/desktop/tests/integration/ipc-contract.test.ts`（修改：新增 004 files 注册冒烟；T007“registry 测试更新”）
  - `specs/004-workspace-file-panel/tasks.md`（勾选 T005–T010）

## 验证（档位必须标注）

- 档位：L0 + **L1 全量** + **批次定向闭包**（单元 82 + L2 集成 ipc-contract 7）+ **受影响 002 壳定向 E2E**（us1 全文件 + us7 单用例）；build 作为 E2E 前置执行（非门禁）
- L0：`npm run typecheck` → PASS（desktop 三 tsconfig + shared）；`npm run lint` → PASS（0 error）
- L1 全量：`npm run test:unit` → **728/728 通过**（desktop **644/644** + shared **84/84**）
  - 基线 683（desktop 599 + shared 84）→ 本批 **+45**（desktop 599→644；shared 84 不变）
- 批次定向闭包（单元）：`npx vitest run --config vitest.config.ts src/main/files src/main/ipc/__tests__/files.test.ts src/main/menu src/renderer/app-shell src/renderer/files` → **82/82 通过**
  - 选择集来源：简报 B2 档位 + testing-standards 闭包映射（`main/files/**` → files 服务/路径/引擎后端单测 + IPC 契约；`preload/**` 无关；`renderer/app-shell/**` → app-shell/responsive；`renderer/files/**` → format）
- L2 集成（定向）：`npx vitest run --config vitest.integration.config.ts tests/integration/ipc-contract.test.ts` → **7/7 通过**（含新增 “004 files IPC registration (T007 assembly smoke)”）
- E2E（真实 Electron + 真实 opencode 2.4.3；隔离 userData/XDG/随机端口）：
  - `npx playwright test --config e2e/playwright.config.ts us1-shell-engine.spec.ts` → **4/4 passed（17.3s）**；SC-001 冷启动 1145ms（≤3000 断言通过）
  - `npx playwright test --config e2e/playwright.config.ts us7-ui-ux.spec.ts` → **1/1 passed（22.5s）**（三档截图/键盘焦点/Esc/对比度）
  - 未跑全套 E2E；us7 截图副作用已恢复 HEAD（`git show HEAD:<file>` 重写 9 个 002 acceptance PNG，工作树干净）
- build（E2E 前置，非门禁）：`npm run build -w @riccon/desktop` → PASS（main/preload/renderer 全部 built；out/ 为 gitignore 产物，未提交）
- 新增测试明细（desktop +45）：
  - `main/files/__tests__/engine-backend.test.ts`：10
  - `main/files/__tests__/local-backend.test.ts`：9
  - `main/files/__tests__/service.test.ts`：6
  - `main/ipc/__tests__/files.test.ts`：6
  - `main/menu/__tests__/app-menu.test.ts`：3→5（+2）
  - `renderer/app-shell/__tests__/app-shell.test.ts`：5→9（+4）
  - `renderer/app-shell/__tests__/responsive.test.tsx`：4→6（+2）
  - `renderer/files/__tests__/format.test.ts`：6
  - 修改型（非削弱）：`tests/integration/ipc-contract.test.ts` 6→7（+1 注册冒烟）；既有断言均保留
- flake 复跑：无（全部一次通过；0 失败、0 skip）
- 残留清理：探针脚本（`%TEMP%/riccon-b2-probe.mjs`、`riccon-b2-diag.mjs`）已删除；探针临时目录（`riccon-b2-probe-*`）已删除；探针引擎经 `Service.stop` 停止、service.json 已不存在；E2E 自身断言无残留 opencode 进程；无容器/卷；us7 截图副作用已恢复；工作树仅本批变更

## 探针 P1–P5（真实引擎 2.4.3，隔离 XDG + 临时工作空间）

启动方式（产品同款）：`@opencode/client/service` `Service.ensure({command:[binary,'serve','--service','--port',<随机>], env:{XDG_* 隔离, OPENCODE_MODELS_PATH=<seed>, OPENCODE_DISABLE_MODELS_FETCH=1}})` → `ready: true`, `hasAuth: true`, 22ms（seed 命中）。客户端 `OpenCode.make({baseUrl, headers: Basic})`。

### 原始输出（节选，逐字）

```json
"P1": {
  "ok": true,
  "rootEntries": ["directory:.git\\","directory:many\\","directory:node_modules\\","directory:src\\","file:big.txt","file:image.png","file:README.md","file:tool.exe"],
  "rootSingleLevel": true,
  "nestedEntries": ["directory:src\\nested\\","file:src\\hello.txt"],
  "includesHidden": true
},
"P2": {
  "ok": true,
  "unique": ["src/nested/unique-needle.txt"],
  "upperCaseCount": 1,
  "limitedCount": 10,
  "cappedCount": 50,
  "overCapCount": 55,
  "hiddenMatchCount": 0
},
"P3": {
  "ok": true,
  "hello": {"shape":"Uint8Array","length":12,"text":"hello probe\n"},
  "bigLength": 307200,
  "directoryError": {"name":"FileNotFoundError","message":"File not found: src"},
  "missingError": {"name":"FileNotFoundError","message":"File not found: missing.txt"},
  "listOnFile": {"name":"FileNotFoundError","message":"Directory not found: src/hello.txt"},
  "listOnDirectory": {"noError":true,"count":2},
  "listOnMissing": {"name":"FileNotFoundError","message":"Directory not found: missing-dir"},
  "readBackslashPath": {"length":12}
},
"P4": {
  "ok": true,
  "withLocationCount": 8,
  "withoutLocation": {"count":95,"sample":[".agents\\",".ai_completion\\",".android\\"]},
  "wrongLocation": {"name":"LocationNotFoundError","message":"Location not found: ...\\does-not-exist"}
},
"P5": {"ok": true, "before": 0, "after": 0}
```

### 结论与实现适配

- **P1（R1）**：`file.list` 单层 ✓；**不自带 ignore**（.git/node_modules 出现 → 客户端过滤必需，已实现）；**Windows 返回反斜杠路径且目录带尾分隔符**（`src\nested\`）→ `normalizeEntryPath` 去尾分隔符后统一 POSIX；引擎按目录优先+名称不区分大小写排序，客户端按契约再次排序（幂等）。
- **P2（R2）**：`file.find` 命中文件名（唯一样本 1 条）、**大小写不敏感**（UNIQUE-NEEDLE=1）、**limit 被尊重**（10→10、50→50、100→55）；`truncated` 判定采用请求 `limit+1` → 返回后 slice，语义正确（55>50 → true；50→false）。
- **P3（R3）**：`file.read` 返回**裸 Uint8Array**（已兼容 {data} 包装）；>256KB **全量返回**（307200 bytes）→ 客户端截断（256KB + truncated）符合 R3；**目录读取与不存在同为 FileNotFoundError**；`list(同路径)` 对目录成功、对文件/不存在失败 → 采用 list 探测区分：目录 → `FILE_UNSUPPORTED`，缺失 → `FILE_NOT_FOUND`（仅错误路径多一次请求）；反斜杠输入路径可用。
- **P4（R5/R6）**：`location.directory` 生效（仅工作空间 8 条）；**省略 location 会回退到用户主目录（95 条，越界风险）** → 实现恒定传 `location.directory`；非存在 location → LocationNotFoundError（映射 FILE_NOT_FOUND）。
- **P5（R11）**：文件 list/find/read 前后 `permission.request.list` 均为 0 → **不触发权限审批** ✓。

## skill 执行证据

- 派发路径（简报给定）：MCP（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-02 20:00（批次开工首步）｜args 摘要：`feature=specs/004-workspace-file-panel; scope=T005,T006,T007,T008,T009,T010；受限：T011–T028 禁止、[X] 视为已完成、checklist 未勾选即停；输入 plan/data-model/contracts/research；check-prerequisites -RequireTasks`
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（本批为新会话独立真实调用）
- 降级（如有）：无（宿主 Skill 工具正常可用）
- skill-runs 记录：`.sdd/state/skill-runs/004-workspace-file-panel.md`（2026-12-02 20:22 行）
- hook 检查：`.specify/extensions.yml` `hooks` 为空 → **hooks no-op**（已记录 skill-runs）
- 关键脚本输出摘要：
  - `check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（钉住 `SPECIFY_FEATURE_DIRECTORY`、`NO_PERSIST=1`）→ `FEATURE_DIR=...\specs\004-workspace-file-panel`；`AVAILABLE_DOCS=[research.md, data-model.md, contracts/, quickstart.md, tasks.md]`
  - checklist 门：`file-panel.md` 47/47、`requirements.md` 16/16（lead 已更正笔误）→ PASS 自动继续（未修改 checklist）

## 问题与风险

- 未决问题：无
- 规格疑点：无（research R9 已由 lead 移除 FILE_TOO_LARGE；本批未引入）
- 风险/观察：
  - 引擎 list 返回的 Windows 路径形态（尾分隔符）已在后端规范化并有单测；后续 renderer 不直接接触引擎原始形态。
  - 外部模式目录读取需额外一次 `file.list` 探测（仅错误路径），已单测覆盖；真实引擎行为已由 P3 探针验证。
  - 本地 `list/find` 跳过符号链接（真实目录 junction 若按 Dirent.isDirectory() 会显示为 file，误导且易碰边界）——与 realpath 守卫口径一致；如需展示符号链接指向类型，后续再议（YAGNI）。

## Deviations（D1 已批准；本批新声明）

- **D2（最小必需扩展）**：`main/files/mime.ts`（B1 文件）新增 `inferMimeHint`（binary/too-large 的 `mimeHint` 字段来源）；无行为破坏，B1 既有 11 用例保持通过。
- **D3（实现提前）**：T007 已完整实现 `files:reveal/open`（注入 shell actions：`showItemInFolder`/`openPath`、路径复核、外部模式 FILE_UNSUPPORTED）；T023 保留为 US4 的测试/复核任务，未勾选。
- **D4（E2E 前置）**：为让 E2E 运行本批代码，执行 `npm run build -w @riccon/desktop`（PASS）；简报未要求 build 作为门禁，此处仅为 E2E 产物新鲜度，`out/` 不入库。
- **D5（registry 测试更新）**：`tests/integration/ipc-contract.test.ts` 新增 004 files 注册冒烟（T007 任务文字要求），既有桥接/挂载断言保留（非削弱）。
- **D6（安全保守）**：本地 `list/find` 跳过符号链接（见风险观察），不属契约冲突。

## 边界自检

- 事实源未修改：是（`.sdd/requirements.md`/`architecture.md`/`adr/`/`testing-standards.md`/`lessons.md` 均未改；lead 的 research R9/requirements 修订于 0270a1f 由其自行提交，非本批）
- spec.md 未修改：是 ｜ plan.md 未修改：是 ｜ assessment.md：不适用 ｜ constitution 未修改：是 ｜ checklists 未修改：是
- 本批外任务未触碰：是（T011–T028 未实现、未勾选）
- 未新增运行时依赖 / 未改构建与打包配置：是
- 分派范围偏差：skill 默认“执行全部任务”按简报收窄为 T005–T010（R-SKL-06 记档）
- 他人未提交改动：无（lead 0270a1f 已提交；本批施工期未见其他遗留）

## 上下文状态

- 是否紧张/曾被压缩：否（本会话未触发压缩；但本批含实现+探针+2 组 E2E，上下文已较长）
- 建议：B3（T011–T014）新开会话并重读磁盘产物（R-SES-04）。
