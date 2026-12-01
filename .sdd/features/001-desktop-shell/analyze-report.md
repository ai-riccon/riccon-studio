# G3 分析报告 — 001-desktop-shell（/speckit-analyze）

- **执行**：2026-12-01 23:15（spec-lead）；只读分析，两轮（Round 1 发现 → 回源修复 → Round 2 复验）
- **输入**：spec.md / plan.md / research.md / data-model.md / contracts/ipc-contract.md / tasks.md / checklists / constitution v1.0.0
- **脚本前置**：`check-prerequisites.ps1 -Json -RequireSpec -RequireTasks -IncludeTasks` → ok

## Round 1 发现

| ID | 类别 | 严重度 | 位置 | 摘要 | 处置 |
|---|---|---|---|---|---|
| C1 | Inconsistency | **HIGH** | data-model.md §UpdateManifest ↔ research.md R4 | UpdateManifest.app 字段与「客户端更新由 electron-updater 通道文件承载」的决定矛盾（该字段无消费方） | 已修复：移除 app 字段并注明分流（data-model 变更） |
| C2 | Coverage（约束字段引用） | **HIGH** | tasks.md T006/T007/T012/T013/T021/T022/T027/T028/T029 | 多个受约束字段缺少显式 `Entity.field` 引用：autoCheck、crashReportingOptIn、engine.mode/activeVersion/previousVersion、externalServer.enabled/url/username/headerName、EngineInstallation.*、EngineRuntimeState.url/version/error/restarts | 已修复：在对应实现任务中逐一显式引用 |
| C3 | Coverage | MEDIUM | tasks.md ↔ contracts `workspaces:list` / WorkspaceRef | WorkspaceRef 存储与 IPC 通道无实现任务 | 已修复：T007 增加 workspaces.json 存储；T023 增加 `workspaces:list` 空实现 |
| N1 | Terminology | LOW | contracts vs data-model | `AppSettingsView/Patch`（脱敏投影）与 `AppSettings`（存储模型）命名差异 | 保留：契约已注明视图语义，非漂移 |

**Round 1 结论：2 HIGH → 阻断，回源修复（R-GAT-04：需求问题→specify/clarify；设计问题→plan；任务问题→tasks）。**

## 修复记录

| 归属 | 文件 | 变更 |
|---|---|---|
| 设计 | data-model.md | UpdateManifest 移除 `app` 字段；注明客户端更新走 electron-updater 通道文件、企业镜像双产物（与 research R4 对齐） |
| 任务 | tasks.md | T006：补 autoCheck/crashReportingOptIn/engine.mode/activeVersion/previousVersion/externalServer.*/EngineRuntimeState.url·version·error·restarts/WorkspaceRef.*；T007：workspaces.json 存储；T012：EngineInstallation.platform/bundledVersion；T013：EngineRuntimeState 字段状态机；T021：EngineInstallation.installed[]/activeVersion/rollbackVersion + AppSettings.engine.*；T022：externalServer.* + engine.mode；T023：workspaces:list；T027/T029：update.*；T028/T029：privacy.* |

## Round 2 复验

| 检查域 | 结果 |
|---|---|
| CRITICAL | **0** |
| HIGH | **0**（C1/C2 已消解） |
| MEDIUM | 0（C3 已消解） |
| LOW | 1（N1 保留，说明性） |
| FR 覆盖 | 8/8 spec FR 均有 ≥1 任务（100%） |
| SC 覆盖 | 6/6 SC 均映射至验证任务（E2E 场景 T018/T026/T031 与单元项） |
| 约束字段覆盖 | data-model 全部受约束字段均有显式 `Entity.field` 任务引用（T006–T029） |
| 宪法对齐 | IX 上游绑定 PASS（无 fork/薄封装）；安全基线 PASS（safeStorage/IPC 白名单/CSP 在 T007/T008）；无 CRITICAL |
| 任务总览 | 35 任务 / 8 批次建议 / 依赖序无环 |

## 结论

**G3 PASS：0 CRITICAL + 0 HIGH，可进入 implement。**

报告路径：`.sdd/features/001-desktop-shell/analyze-report.md`（本文件）
