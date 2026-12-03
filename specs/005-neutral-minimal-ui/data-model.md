# Data Model — 005-neutral-minimal-ui

> Phase 1。范围：scratch 工作空间持久化、WorkspaceStateView 扩展、布局/主页/设置 UI 状态、文件预览状态栏派生字段。不新增数据库；本地 JSON 原子写。

## 1. 常量

| 常量 | 值 | 位置 | 说明 |
|---|---|---|---|
| `MAX_SCRATCH_WORKSPACES` | `20` | `packages/shared/src/chat.ts` | scratch 独立配额；超限按 lastOpenedAt 淘汰最旧索引（不删目录） |
| `SCRATCH_ROOT_DIR` | `'scratch'` | `apps/desktop/src/main/workspace/service.ts` | `<userData>/scratch` 安全根 |
| `SCRATCH_SCHEMA_VERSION` | `1` | 同上 | scratch 文件 schema |
| `PREVIEW_MIN_WIDTH` | `360` | `renderer/app-shell/layout.ts` | 预览最小宽 |
| `PREVIEW_WIDTH` | `560` | 同上 | 完整预览宽 |
| `FILE_TREE_WIDTH` | `320` | 同上 | 文件树/覆盖树宽 |
| `SIDEBAR_WIDTH` | `264` / `48` | 同上 | 完整/窄轨 |
| `CHAT_MIN_WIDTH` | `640` | 同上 | 会话底线 |
| `CONTEXT_WIDTH` | `320` / `40` | 同上 | 上下文/收起轨 |
| `PREVIEW_BLOCK_WIDTH` | `1000` | 同上 | 低于此禁止打开预览 |

## 2. 持久化实体

### 2.1 ScratchWorkspaceRef（shared）

| 字段 | 类型 | 规则 |
|---|---|---|
| `path` | `string` | 绝对路径；必须 resolve 后位于 `<userData>/scratch` 下；唯一 |
| `scratchId` | `string` | UUID（main 生成）；唯一；目录末段 |
| `createdAt` | ISO string | 创建时间 |
| `lastOpenedAt` | ISO string | 最近激活/创建，用于排序与淘汰 |

- 展示名不存于此结构（由会话标题派生，避免标题变更不同步）。
- 每个 scratch 目录预期仅一个会话；多会话时取最新并记录诊断。

### 2.2 ScratchWorkspacesFile（userData/scratch-workspaces.json）

```json
{
  "schemaVersion": 1,
  "entries": [
    { "path": "<userData>/scratch/2026-12-02/<uuid>", "scratchId": "<uuid>", "createdAt": "...", "lastOpenedAt": "..." }
  ]
}
```

- 原子写（临时文件 + rename）；损坏/缺失回退空列表；路径越界条目丢弃。
- 与 `workspaces.json` 完全分离；不计入 `MAX_WORKSPACES=10`。

### 2.3 WorkspaceStateView（shared，扩展）

| 字段 | 类型 | 规则 |
|---|---|---|
| `workspaces` | `WorkspaceRef[]` | 既有真实最近列表（≤10） |
| `scratchWorkspaces` | `ScratchWorkspaceRef[]` | 新字段；≤20；按 lastOpenedAt desc |
| `activeWorkspacePath` | `string \| null` | 可为 real 或 scratch；不存在时回退 null |
| `activeSessionByWorkspace` | `Record<string, string \| null>` | 结构不变；005 起启动不自动打开 |

### 2.4 UIState（既有，语义调整）

- `activeWorkspacePath`：恢复活动空间（real/scratch）。
- `activeSessionByWorkspace`：仍记录上次选中；**启动读取但 activeSessionID 置 null**（Q11-B）。
- 不新增字段。

## 3. IPC 契约实体

### 3.1 createScratch

- 通道：`workspaces:createScratch`
- 请求：`undefined`
- 响应：`{ state: WorkspaceStateView; workspace: ScratchWorkspaceRef }`
- 错误：`WORKSPACE_SCRATCH_FAILED`（目录创建/写入失败）、`INTERNAL`。

### 3.2 既有通道语义扩展

| 通道 | 变更 |
|---|---|
| `workspaces:getState` | 响应含 `scratchWorkspaces` |
| `workspaces:remove` | 同时支持 scratch 路径；移除索引 + activeSession 条目；不删目录 |
| `workspaces:setActive` | 同时支持 scratch；更新 lastOpenedAt/排序 |
| `workspaces:setActiveSession` | 同时支持 scratch 路径 |
| `workspaces:list` | 保持真实列表（001 兼容） |
| `workspaces:add` / `openDialog` | 仅真实目录，行为不变 |

## 4. 渲染层视图实体（不持久化）

### 4.1 WorkbenchLayout

| 字段 | 类型 | 说明 |
|---|---|---|
| `sidebarMode` | `'full' \| 'rail' \| 'hidden'` | 由宽度 + 手动覆盖决定 |
| `contextOpen` | `boolean` | 非预览态；主页默认 false（40 轨） |
| `previewWidth` | `number \| null` | 预览列宽；null=未开 |
| `fileTreeMode` | `'column' \| 'overlay' \| 'hidden'` | 预览态；≥1784 column，否则 hidden（可按需 overlay） |
| `canPreview` | `boolean` | `width >= 1000` |

- 输入：`width`、`previewActive`、`isHome`、手动覆盖（sidebar/context/tree）。纯函数 `computeWorkbenchLayout`。
- 断点断言见 contracts/ui-contract.md §2。

### 4.2 HomeSuggestion

| 字段 | 类型 | 值 |
|---|---|---|
| `id` | string | `explain-code` / `fix-build` / `release-notes` / `meeting-notes` |
| `title` | string | 解释这个代码库 / 修复失败的构建 / 生成发布说明 / 整理会议纪要 |
| `description` | string | 原型副标题 |
| `icon` | key | msg / wrench / file / sparkle |

### 4.3 SettingsModalState

| 字段 | 类型 | 说明 |
|---|---|---|
| `open` | boolean | 由 App 持有 |
| `activeTab` | `SettingsTab \| 'permissions'` | 既有类型；六项导航 |

### 4.4 PreviewStatusMeta（派生）

| 字段 | 类型 | 规则 |
|---|---|---|
| `language` | string | 扩展名映射（ts/tsx/js/jsx/json/md/css/html/py/…；未知=纯文本） |
| `encoding` | `'UTF-8'` | 文本固定；二进制显示类型 |
| `eol` | `'LF' \| 'CRLF'` | 文本首个换行；无换行=LF |
| `readOnly` | `true` | 只读预览固定 |

## 5. 状态转换

### 5.1 scratch 创建/打开/移除

```
无 scratch ──createScratch──▶ 已索引 + 激活
已索引 ──setActive──▶ lastOpenedAt 更新并置顶
已索引 ──remove──▶ 索引删除 + active=null（目录保留）
已索引(目录缺失) ──getState──▶ 丢弃索引项（诊断日志）
```

### 5.2 启动

```
读 workspaces.json + scratch-workspaces.json + ui-state.json
→ activeWorkspacePath 校验（real/scratch；缺失回退 null）
→ 返回 state + 会话列表（active 目录）
→ activeSessionID = null（主页）
```

### 5.3 预览

```
canPreview=false ──openFile──▶ 拒绝 + toast
previewActive ──resize<1000──▶ closePreview + toast
previewActive ──togglePanel(<1784)──▶ overlay tree 开/关
```

## 6. 字段覆盖（供 tasks 使用）

| 实体 | 字段 | 实现文件 | 测试 |
|---|---|---|---|
| ScratchWorkspaceRef | path/scratchId/createdAt/lastOpenedAt | shared/chat.ts；main/workspace/service.ts | shared 契约 + workspace 单测 |
| ScratchWorkspacesFile | schemaVersion/entries | main/workspace/service.ts | normalize/原子写/越界丢弃 |
| WorkspaceStateView | scratchWorkspaces | shared/chat.ts；ipc/workspace.ts | IPC 契约 + preload |
| createScratch | request/response | shared/ipc-contract.ts；main/ipc/workspace.ts；preload/bridge.ts | IPC 契约 + workspace 单测 |
| WorkbenchLayout | sidebarMode/contextOpen/previewWidth/fileTreeMode/canPreview | renderer/app-shell/layout.ts | 边界单测（6 档） |
| HomeSuggestion | id/title/description/icon | renderer/home/suggestions.ts | home 单测 |
| SettingsModalState | open/activeTab | renderer/settings/SettingsModal.tsx；App.tsx | settings 视觉/交互测试 |
| PreviewStatusMeta | language/encoding/eol/readOnly | renderer/files/format.ts；FilePreview.tsx | format/组件测试 |

## 7. 迭代（2026-12-03，UX backlog）

- 无新增/修改实体、字段或持久化结构；`HomeSuggestion`、`SettingsModalState`、`WorkbenchLayout` 定义不变。
- 新增均为派生 UI：设置导航图标映射（静态）、版本 footer 文本（来自既有 `AppInfo.appVersion`）、建议卡布局（CSS）。
- L4/L6 不修：会话行数据与 1024 布局状态不变。
