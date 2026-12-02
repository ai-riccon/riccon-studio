# Data Model — 004-workspace-file-panel

> 无新增持久化。以下为 IPC 契约与 renderer 内存模型；字段为共享类型（`packages/shared/src/files.ts`）与视图状态的事实定义。
> 约定：路径一律为工作空间内相对路径（POSIX 分隔符），main 负责规范化与边界校验。

## 1. 只读视图实体

### FileEntryView

| 字段 | 类型 | 必填 | 说明/校验 |
|---|---|---|---|
| `path` | `string` | 是 | 工作空间内相对路径；非空；不得为绝对路径 |
| `name` | `string` | 是 | 展示名（路径末段） |
| `type` | `'file' \| 'directory'` | 是 | 条目类型 |

- 排序规则：`type=directory` 优先；同类按 `name` 的 `localeCompare`（不区分大小写）。
- 过滤规则：`path` 任一段为 `.git` 或 `node_modules` 时不返回。

### FileListResult

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `directory` | `string` | 是 | 请求的目录相对路径（根为 `''`） |
| `entries` | `FileEntryView[]` | 是 | 单层条目；已排序/过滤 |

### FileFindResult

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `query` | `string` | 是 | 原始查询（≥1 字符） |
| `entries` | `FileEntryView[]` | 是 | 文件名匹配；≤50；已过滤 `.git`/`node_modules` |
| `truncated` | `boolean` | 是 | 是否超过 50 被截断（true 时 UI 显示提示） |

### FilePreviewView（判别联合）

公共字段：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `path` | `string` | 是 | 文件相对路径 |
| `name` | `string` | 是 | 文件名 |
| `kind` | `'text' \| 'image' \| 'binary' \| 'too-large'` | 是 | 预览类型判别 |
| `size` | `number \| null` | 是 | 字节数；外部模式为 `null` |
| `modifiedAt` | `number \| null` | 是 | epoch ms；外部模式为 `null` |

`kind='text'` 追加：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `text` | `string` | 是 | 已解码文本（至多 256KB） |
| `truncated` | `boolean` | 是 | 是否截断 |
| `encoding` | `'utf-8'` | 是 | 编码口径 |

`kind='image'` 追加：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `mime` | `'image/png' \| 'image/jpeg' \| 'image/gif' \| 'image/webp'` | 是 | magic bytes 识别 |
| `bytes` | `Uint8Array` | 是 | 原始字节（≤10MB） |

`kind='binary'` / `kind='too-large'` 追加：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `reason` | `string` | 是 | 用户可读说明（如「二进制文件」「图片超过 10MB」） |
| `mimeHint` | `string \| null` | 是 | 由扩展名推断的提示（可选） |

- 校验：`kind='text'` 时 `text` 字节数 ≤256KB；`kind='image'` 时 `bytes.byteLength` ≤10MB；否则必须为 `too-large`。
- 断言：`size !== null && size > 上限` 时不得返回 `text`/`image`（本地模式）。

### FileTarget

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `directory` | `string` | 是 | 活动工作空间绝对路径（main 复核等于 active canonical） |
| `path` | `string` | 是 | 工作空间内相对路径 |

### FileActionInput

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `directory` | `string` | 是 | 同上 |
| `path` | `string` | 是 | 同上 |
| `action` | `'reveal' \| 'open'` | 是 | 资源管理器显示 / 系统应用打开（仅本地模式） |

- 复制语义（renderer，无 IPC）：复制路径 = `join(directory, path)` 的绝对形式；复制相对路径 = `path`；内容不写入日志/遥测。

## 2. 错误模型（RError.code）

| 错误码 | 触发 | UI 表现 |
|---|---|---|
| `FILE_INVALID_INPUT` | 参数缺失/非法 | 错误提示（不重试） |
| `FILE_PATH_DENIED` | 绝对路径/`..`/符号链接逃逸/非活动工作空间 | 拒绝访问提示 |
| `FILE_NOT_FOUND` | 文件/目录不存在 | 提示并刷新当前目录 |
| `FILE_UNSUPPORTED` | 仅本地动作在外部模式/读取目录/不支持的预览 | 说明（隐藏不可用动作） |
| `FILE_ENGINE_UNAVAILABLE` | 外部模式引擎不可用 | 错误 + 重试 |

## 3. Renderer 内存状态

### FilePanelState

| 字段 | 类型 | 说明 |
|---|---|---|
| `mode` | `'tree' \| 'search'` | 搜索时替换树 |
| `expandedPaths` | `string[]` | 已展开目录（会话内） |
| `childrenByPath` | `Record<string, FileEntryView[]>` | 已加载目录缓存 |
| `loadingPaths` | `string[]` | 加载中目录 |
| `query` | `string` | 搜索词（≥1 触发） |
| `searchResults` | `FileEntryView[]` | 最近一次结果 |
| `searchTruncated` | `boolean` | 是否超过 50 |
| `searching` | `boolean` | 搜索请求进行中（细 spinner；B5 D10 批准） |
| `selectedPath` | `string \| null` | 选中文件 |
| `error` | `RError \| null` | 当前错误 |

- 不持久化；工作空间切换时重置为初始态。
- 状态转移：`tree --query≥1--> search --clear--> tree`；`search --query 变化--> 防抖请求`；`任意 --workspace change--> 重置`。

### FilePreviewState

| 字段 | 类型 | 说明 |
|---|---|---|
| `status` | `'idle' \| 'loading' \| 'ready' \| 'error'` | 预览生命周期 |
| `target` | `FileTarget \| null` | 当前预览目标 |
| `preview` | `FilePreviewView \| null` | 成功载荷 |
| `error` | `RError \| null` | 失败载荷 |
| `requestSeq` | `number` | 递增序号（丢弃过期响应） |
| `imageUrl` | `string \| null` | 派生 Blob URL（图片预览）；关闭/切换/刷新时回收（B4 D7 批准） |

- 状态转移：`idle --open file--> loading --ok--> ready`；`loading --fail--> error`；`ready --back--> idle`；`任意 --workspace change--> idle`。
- `ready --refresh--> loading`；图片 Blob URL 在 `idle`/新 `ready`/组件卸载时回收。

## 4. 关系与边界

- `FileEntryView` 由 `FileListResult`/`FileFindResult` 承载；`selectedPath` 指向 `FileTarget.path`；点击后派生 `FilePreviewState.target`。
- `FilePreviewView.path` 必须与 `FileTarget.path` 一致；不一致视为过期响应丢弃。
- 无本地文件/数据库写入；无新增 settings schema；无跨重启状态。
