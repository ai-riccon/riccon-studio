# IPC Contract — 005-neutral-minimal-ui（workspace scratch 增补）

> 唯一契约变更域：`main/workspace` 的 scratch 能力。聊天/权限/文件/模型通道**不变**。所有通道仍经 `IpcRegistry` 白名单；renderer 不直连 fs。

## 1. shared 类型（`packages/shared/src/chat.ts`）

```ts
export const MAX_SCRATCH_WORKSPACES = 20

export interface ScratchWorkspaceRef {
  path: string
  scratchId: string
  createdAt: string
  lastOpenedAt: string
}

export interface WorkspaceStateView {
  workspaces: WorkspaceRef[]
  scratchWorkspaces: ScratchWorkspaceRef[] // 新增；旧数据缺失按 []
  activeWorkspacePath: string | null
  activeSessionByWorkspace: Record<string, string | null>
}

export interface CreateScratchWorkspaceResult {
  state: WorkspaceStateView
  workspace: ScratchWorkspaceRef
}
```

## 2. 通道表（`packages/shared/src/ipc-contract.ts`）

| 通道 | 请求 | 响应 | 说明 |
|---|---|---|---|
| `workspaces:createScratch` | `undefined` | `CreateScratchWorkspaceResult` | 新增；main 创建 `<userData>/scratch/<YYYY-MM-DD>/<uuid>`，注册索引并设为活动 |
| `workspaces:getState` | `undefined` | `WorkspaceStateView` | 响应新增 `scratchWorkspaces` |
| `workspaces:remove` | `{ path: string }` | `WorkspaceStateView` | path 可为 real/scratch；移除索引与 activeSession；**不删除目录** |
| `workspaces:setActive` | `{ path: string }` | `WorkspaceStateView` | path 可为 real/scratch；scratch 更新 lastOpenedAt |
| `workspaces:setActiveSession` | `{ workspacePath: string; sessionID: string \| null }` | `{ ok: boolean }` | workspacePath 可为 real/scratch |
| `workspaces:list` | `undefined` | `WorkspaceRef[]` | 不变（仅真实） |
| `workspaces:add` / `workspaces:openDialog` | 不变 | 不变 | 仅真实目录 |

- 白名单常量 `IPC_INVOKE_CHANNELS` 增补 `workspaces:createScratch`；编译期断言与契约测试同步。
- preload `RicconBridge.workspaces.createScratch()` 增补；其余签名不变。

## 3. 错误码

| 码 | 场景 | 处理 |
|---|---|---|
| `WORKSPACE_SCRATCH_FAILED` | mkdir/写索引失败 | UI 提示「无法创建临时空间」，保留草稿 |
| `WORKSPACE_INVALID` | 索引路径越界/非法 | 丢弃条目；getState 不阻断 |
| `WORKSPACE_NOT_FOUND` | setActive/remove 目标不存在 | 返回可读错误；UI 回主页 |

- 错误仍经统一 `normalizeError` 转为 RError；禁止裸异常跨进程。

## 4. 安全与边界

- 仅 main 可 `mkdir`；目录根固定 `<userData>/scratch`；路径 resolve 后必须 `startsWith` 该根（Windows 大小写不敏感）。
- 索引中的 `path`/`scratchId` 不合规 → 丢弃并记录诊断；不抛到 renderer。
- remove 不删除文件系统内容；不提供清理 API。
- 不记录 scratch 绝对路径到日志/遥测以外的地方；UI 不展示（PII）。

## 5. 契约测试清单

- shared：`WorkspaceStateView`/`ScratchWorkspaceRef` 类型与常量；通道白名单含新通道。
- main：createScratch 创建目录/索引/激活；上限 20 淘汰；remove/setActive scratch；路径越界丢弃；损坏文件回退。
- IPC：`workspaces:createScratch` 注册/错误规范化；`getState` 含 scratch；旧通道兼容。
- preload：桥签名与调用路由；无新增事件。
