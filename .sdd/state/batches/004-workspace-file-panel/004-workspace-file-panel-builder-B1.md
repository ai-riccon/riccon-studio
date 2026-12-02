# 批次报告：004-workspace-file-panel / builder / B1

- 批次幂等号：004-B1（会话内委派简报，未提供独立简报文件哈希，以简报声明幂等号为准）
- 执行会话：由 lead 会话 `85541337-bc22-44b3-af1c-68a84e22e7b7` 委派（子代理会话；本会话未发生压缩）
- 分支：004-workspace-file-panel ｜ 起始 HEAD：6dcd78e（开工时）｜实际父提交：94f1b7b（lead 派发台账，施工期间落库，仅 .sdd/state）｜产品提交 HEAD：6d4dda3
- 本批任务子集：T001, T002, T003, T004（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外任务 T005–T028 未触碰：是，均保持 `[ ]` 未改动）

## 变更与提交

- commit 哈希：`6d4dda3`（feat(004): B1 shared 文件类型、IPC 契约与 preload 桥（T001–T004））；证据提交紧随其后（仅本报告 + skill-runs，不改产品/测试）
- 变更文件清单（16 文件，+901/-14）：
  - `packages/shared/src/files.ts`（新增：视图类型判别联合 + FILE_ERROR_CODES + 上限常量 + 编译期断言）
  - `packages/shared/src/__tests__/files.test.ts`（新增：5 用例）
  - `packages/shared/src/ipc-contract.ts`（修改：5 个 files:* invoke 通道 + app:navigateFiles 事件 + 常量清单）
  - `packages/shared/src/__tests__/ipc-contract.test.ts`（修改：必需通道清单 + 004 载荷类型用例 2 个）
  - `packages/shared/src/engine.ts`（修改：RErrorCode 追加 5 个 FILE_* 码，002/003 同风格增量注记）
  - `packages/shared/src/index.ts`（修改：导出 ./files）
  - `apps/desktop/src/main/files/path.ts`（新增：路径守卫/根内校验/realpath 逃逸拒绝）
  - `apps/desktop/src/main/files/mime.ts`（新增：magic bytes/NUL+UTF-8 探测/256KB 截断元数据）
  - `apps/desktop/src/main/files/__tests__/path.test.ts`（新增：14 用例，含 Windows junction 逃逸）
  - `apps/desktop/src/main/files/__tests__/mime.test.ts`（新增：11 用例）
  - `apps/desktop/src/preload/bridge.ts`（修改：files 命名空间 + onNavigateFiles）
  - `apps/desktop/src/preload/global.d.ts`（修改：注释同步 004 表面）
  - `apps/desktop/src/preload/__tests__/bridge.test.ts`（修改：全通道映射/订阅用例纳入 files:* 与 app:navigateFiles）
  - `apps/desktop/src/main/ipc/__tests__/contract.test.ts`（修改：事件通道全量期望追加 app:navigateFiles）
  - `apps/desktop/tests/integration/ipc-contract.test.ts`（修改：bridge 表面用例增加 5 个 files 调用 + onNavigateFiles 订阅）
  - `specs/004-workspace-file-panel/tasks.md`（勾选 T001–T004）

### 既有测试修改声明（非削弱性质）

- `bridge.test.ts` / `tests/integration/ipc-contract.test.ts`：仅在全通道用例中**增加**新通道调用/订阅，原“与 IPC_INVOKE_CHANNELS 集合相等”断言保留且强度不变。
- `src/main/ipc/__tests__/contract.test.ts`：事件通道期望清单**追加** `app:navigateFiles`，仍为全量相等断言。
- `packages/shared/src/__tests__/ipc-contract.test.ts`：必需通道清单追加 004 通道，原断言保留。
- 无删除/跳过/弱化任何既有断言。

## 验证（档位必须标注）

- 档位：L0 静态 + **L1 全量** + **L2 闭包定向**（简报 B1 档位；不要求 build/E2E）
- L0：`npm run typecheck` → PASS（desktop 三 tsconfig + shared）；`npm run lint` → PASS（0 error）
- L1：`npm run test:unit` → **683/683 通过**（desktop 599/599 + shared 84/84）
  - 基线 651（desktop 574 + shared 77）→ 本批 +32（shared +7、desktop +25）
- L2：`npx vitest run --config vitest.integration.config.ts tests/integration/ipc-contract.test.ts` → **6/6 通过**
  - 选择集来源：简报指定 + `.sdd/testing-standards.md` 闭包映射（`apps/desktop/src/preload/**` → IPC 契约测试；`packages/shared/**` → shared 单测（L1 已含）+ 引用方测试）
  - 说明：未跑其余 6 个集成文件（engine/chat 域，未被本批 shared/preload 变更触达）；无全量 L2/L3/E2E（合规）
- L4：不适用（简报明确 B1 仅 shared/preload，无构建配置/全局壳变更）
- 新增测试明细：
  - `packages/shared/src/__tests__/files.test.ts`：5（视图类型 2 / 错误码 2 / 上限常量 1）
  - `packages/shared/src/__tests__/ipc-contract.test.ts`：+2（004 files 载荷类型；app:navigateFiles 事件守卫）
  - `apps/desktop/src/main/files/__tests__/path.test.ts`：14（规范化 6 / 解析 3 / 包含关系 1 / realpath 4）
  - `apps/desktop/src/main/files/__tests__/mime.test.ts`：11（magic 2 / 二进制 4 / 截断 5）
  - 修改型：preload bridge.test.ts（4 it 不变，扩展调用面）；integration ipc-contract.test.ts（6 it 不变，扩展 bridge 表面）
- flake 复跑：无（全部一次通过，0 失败、0 skip；无重跑需求）
- 残留清理：`path.test.ts` 使用 mkdtemp + junction，afterAll 已 unlink junction 并递归删除临时根（测试通过即清理成功）；无容器/卷/后台进程；无遗留测试产物

## skill 执行证据

- 派发路径（简报给定）：MCP（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-02 19:54（批次开工首步）｜args 摘要：`feature=specs/004-workspace-file-panel; scope=T001,T002,T003,T004；受限：T005–T028 禁止、[X] 视为已完成、checklist 未勾选即停；输入 plan/data-model/contracts；check-prerequisites -RequireTasks`
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（本批为独立真实调用，未以“已加载/已读 SKILL.md”替代）
- 降级（如有）：无（宿主 Skill 工具正常可用）
- skill-runs 记录：`.sdd/state/skill-runs/004-workspace-file-panel.md`（2026-12-02 19:58 行）
- hook 检查：`.specify/extensions.yml` 的 `hooks` 为空 → **hooks no-op**（已记录 skill-runs）
- 关键脚本输出摘要：
  - `check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（钉住 `SPECIFY_FEATURE_DIRECTORY=specs/004-workspace-file-panel`、`NO_PERSIST=1`）→ `FEATURE_DIR=D:\Development\riccon-studio\specs\004-workspace-file-panel`；`AVAILABLE_DOCS=[research.md, data-model.md, contracts/, quickstart.md, tasks.md]`
  - checklist 门：`file-panel.md` 47/47、`requirements.md` 16/16 全勾选 → PASS，自动继续（未修改 checklist）

## 问题与风险

- 未决问题：无
- 规格疑点（观察，非阻塞）：`research.md` R9 列举了 `FILE_TOO_LARGE`，但 `data-model.md` §2 与 `contracts/ipc-contract.md`（“超限预览为成功载荷 kind='too-large'，不是错误”）未包含该码；本批按 data-model + 任务简报实现 5 码，**未引入 FILE_TOO_LARGE**。后续如需独立超限错误码，需 lead 回写事实源后另行派发。
- 风险/衔接说明：
  - T005/T006 服务层需将本地/引擎读取结果映射到本批类型；`mime.ts` 二进制判定采用首 8KB 探测（research R3 口径），8KB 之后的非法 UTF-8 字节会显示替换字符而非判二进制——与 research 一致，实现时可复核。
  - 为完成 T002，`engine.ts` 的 `RErrorCode` 追加 5 个 FILE_* 码；为保持“全通道清单相等”契约断言，同步扩展了 `main/ipc/__tests__/contract.test.ts` 与 integration 的 bridge 表面用例——均为任务直接必需的最小改动，已按“非削弱”声明。

## 边界自检

- 事实源未修改：是（`.sdd/requirements.md`、`.sdd/architecture.md`、`.sdd/adr/`、`.sdd/testing-standards.md`、`.sdd/lessons.md` 均未改；本报告与 skill-runs 属允许台账）
- spec.md 未修改：是 ｜ plan.md 未修改：是 ｜ assessment.md：不适用 ｜ constitution 未修改：是 ｜ checklists 未修改：是
- 本批外任务未触碰：是（T005–T028 均未实现、未勾选）
- 分派范围偏差：skill 协议默认“执行全部任务”，本批按简报显式收窄为 T001–T004（R-SKL-06 记档）；skill 完成报告仅覆盖本批
- 发现他人在工作区的未提交改动：无（lead 的 94f1b7b 仅 .sdd/state，已由 lead 提交；本批工作树提交前无其它遗留）

## 上下文状态

- 是否紧张/曾被压缩：否
- 建议：B2（T005–T010，Foundational）可在新会话开局；若 lead 判定本会话上下文充足亦可接续，开工前仍需重新真实调用 Skill 并重读磁盘产物。
