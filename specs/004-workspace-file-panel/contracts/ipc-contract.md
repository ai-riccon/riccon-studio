# IPC 契约：renderer ↔ main（004 增量）

> 在 001/002/003 契约基础上增量扩展。所有通道必须同步 `packages/shared/src/ipc-contract.ts` 常量与编译期断言、契约测试（横切清单命中）。
> **安全边界（硬约束）**：文件访问仅限活动工作空间内相对路径；main 复核 `directory` 等于活动工作空间 canonical path；拒绝绝对路径/盘符/UNC/`..`/符号链接逃逸；只读，不提供写通道；文件内容不进入日志/遥测。

## 调用通道（invoke/handle）

### 文件浏览与预览（`files:*`）

| 通道 | 请求 | 响应 | 说明 |
|---|---|---|---|
| `files:list` | `{directory: string, path?: string}` | `FileListResult` | 单层目录条目；`path` 省略=根；隐藏 `.git`/`node_modules`；目录优先排序 |
| `files:read` | `{directory: string, path: string}` | `FilePreviewView` | 文本 ≤256KB 截断；图片 png/jpeg/gif/webp ≤10MB；二进制/超限返回对应 kind；外部模式 size/modifiedAt=null |
| `files:find` | `{directory: string, query: string, limit?: number}` | `FileFindResult` | 文件名搜索；`query` 非空；`limit` 默认/上限 50；`truncated` 标记超限 |
| `files:reveal` | `FileTarget` | `{ok: boolean}` | 在文件资源管理器中显示；**仅本地模式**；外部模式返回 `FILE_UNSUPPORTED` |
| `files:open` | `FileTarget` | `{ok: boolean}` | 用系统应用打开；**仅本地模式**；外部模式返回 `FILE_UNSUPPORTED` |

输入校验（main）：
- `directory` 必须为非空字符串且等于当前活动工作空间 canonical path，否则 `FILE_PATH_DENIED`。
- `path` 必须为非空相对路径；拒绝绝对路径/盘符/UNC/`..` 段；本地后端 `realpath` 复核仍在根内，否则 `FILE_PATH_DENIED`。
- `query` 去空白后 ≥1 字符；`limit` 取 `min(请求值, 50)`，缺省 50。
- `files:read` 的目录路径/不存在分别返回 `FILE_UNSUPPORTED`/`FILE_NOT_FOUND`。
- 外部模式引擎不可用 → `FILE_ENGINE_UNAVAILABLE`。

### 复制路径（无 IPC）

- 「复制路径」「复制相对路径」由 renderer 使用 Clipboard API 实现；复制内容为展示路径与相对路径，不经过 main。
- 目录/文件右键菜单中的「在文件资源管理器中显示」「用系统应用打开」走 `files:reveal`/`files:open`。

## 事件通道（main → renderer）

| 事件 | 载荷 | 触发 |
|---|---|---|
| `app:navigateFiles` | `Record<string, never>`（无载荷） | 应用菜单「打开工作区文件」/`CmdOrCtrl+Shift+E`；renderer 切换到「工作区文件」视图 |

## 类型（`packages/shared/src/files.ts` 摘要）

```ts
type FileEntryType = 'file' | 'directory'

interface FileEntryView { path: string; name: string; type: FileEntryType }

interface FileListResult { directory: string; entries: FileEntryView[] }

interface FileFindResult { query: string; entries: FileEntryView[]; truncated: boolean }

interface FileTarget { directory: string; path: string }

type FilePreviewView =
  | { path: string; name: string; kind: 'text'; size: number | null; modifiedAt: number | null
      text: string; truncated: boolean; encoding: 'utf-8' }
  | { path: string; name: string; kind: 'image'; size: number | null; modifiedAt: number | null
      mime: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'; bytes: Uint8Array }
  | { path: string; name: string; kind: 'binary'; size: number | null; modifiedAt: number | null
      reason: string; mimeHint: string | null }
  | { path: string; name: string; kind: 'too-large'; size: number | null; modifiedAt: number | null
      reason: string; mimeHint: string | null }
```

错误码：`FILE_INVALID_INPUT`、`FILE_PATH_DENIED`、`FILE_NOT_FOUND`、`FILE_UNSUPPORTED`、`FILE_ENGINE_UNAVAILABLE`（定义见 `data-model.md` §2；超限预览为成功载荷 `kind='too-large'`，不是错误）。

## 契约测试要求（L2）

1. `IPC_INVOKE_CHANNELS` 包含 5 个 `files:*` 通道且 `IpcInvokeMap` 编译期断言通过。
2. `IPC_EVENT_CHANNELS` 包含 `app:navigateFiles`。
3. 未知通道/未注册通道返回结构化 `RError`（沿用 `IpcRegistry` 口径）。
4. `files:list/read/find` 在目录非活动工作空间/绝对路径/`..` 时返回 `FILE_PATH_DENIED`，且不泄露根外内容。
5. 外部模式（fake engine client）下 `size/modifiedAt` 为 null；`files:reveal/open` 返回 `FILE_UNSUPPORTED`。
6. 文本 >256KB 返回 `truncated=true` 且 `text` 字节数 ≤256KB；图片 >10MB 返回 `kind='too-large'`。
