# Data Model: 桌面应用壳与引擎管理（001）

> 本特性全部数据在客户端本地；无服务端数据库。凭证经 Electron safeStorage 加密，明文不落盘。

## 实体

### AppSettings（userData/settings.json，原子写）

| 字段 | 类型 | 默认 | 说明 |
|---|---|---|---|
| schemaVersion | number | 1 | 配置结构版本（迁移用） |
| update.channel | `official` \| `mirror` \| `disabled` | `official` | 更新源类型（FR-019） |
| update.sourceUrl | string? | null | mirror 源基础 URL（HTTPS 强制） |
| update.autoCheck | boolean | true | 启动静默检查开关 |
| privacy.telemetryOptIn | boolean | **false** | 遥测同意（NFR-009） |
| privacy.crashReportingOptIn | boolean | **false** | 崩溃上报同意 |
| engine.mode | `bundled` \| `external` | `bundled` | 引擎模式（FR-002/004） |
| engine.activeVersion | string? | null | 当前激活引擎版本 |
| engine.previousVersion | string? | null | 回滚目标（N-1） |
| externalServer.enabled | boolean | false | 外部 server 开关 |
| externalServer.url | string? | null | `http(s)://host:port` |
| externalServer.authType | `basic` \| `bearer` \| `header` | `basic` | 凭证类型（Clarifications） |
| externalServer.username | string? | `opencode` | Basic 用户名（默认 opencode） |
| externalServer.headerName | string? | null | authType=header 时的自定义头名 |
| externalServer.secretRef | string? | null | safeStorage 加密的密文（base64），永不出主进程明文 |

校验规则：sourceUrl 必须 HTTPS；url 合法且连通测试通过才可启用；切换 external 时若有未完成更新任务须拒绝。

### EngineInstallation（userData/engine/ 目录 + 元数据）

| 字段 | 类型 | 说明 |
|---|---|---|
| platform | `win32-x64` \| `darwin-x64` \| `darwin-arm64` \| `linux-x64` | 当前平台标识 |
| bundledVersion | string | 安装包内置版本（只读） |
| installed[].version | string | 已安装版本（≤2：当前 + 回滚） |
| installed[].path | string | 该版本二进制路径 |
| installed[].sha256 | string | 完整性记录 |
| installed[].installedAt | ISO string | 安装时间 |
| activeVersion | string | 当前使用版本 |
| rollbackVersion | string? | 上一可用版本（N-1 保留策略） |

状态机（安装/更新）：
```text
idle → checking → (no-update → idle) | (available → downloading → verifying
  → installing → active) 
失败路径：downloading/verifying/installing 任一失败 → rollback-check
  → 有旧版本 → active(旧) + 保留证据；无旧版本 → failed(引导重装)
```

### EngineRuntimeState（主进程内存态，IPC 推送）

| 字段 | 类型 | 说明 |
|---|---|---|
| status | `stopped` \| `starting` \| `ready` \| `failed` | 运行状态 |
| mode | `bundled` \| `external` | 当前模式 |
| url | string? | 引擎 HTTP 地址（ready 时） |
| version | string? | 引擎报告版本 |
| error | `{code, message, action?}`? | 失败原因与建议动作 |
| restarts | number | 自动/手动重启计数（诊断） |

状态转换：`stopped → starting → ready`；`starting → failed`（启动超时 20s 或连续失败 2 次重试后）；`ready → stopped`（退出/切换）；`failed → starting`（用户手动重试）；异常退出（ready/starting 外因）→ 自动重启一次 → 若再失败则 `failed` 等待手动。

### 更新原子性与失败模式

- 下载写入 `userData/updates/tmp/`，SHA256 校验通过后才原子替换目标；应用启动时清理未完成的 tmp 产物并恢复既有可用版本。
- safeStorage 不可用或加密失败 → **拒绝保存凭证**并返回 `SETTINGS_INVALID` 错误（禁止明文降级）。
- 崩溃日志：`userData/logs/` 本地留存（默认上限 100MB/保留 7 天，滚动清理），默认不上传。

### UpdateManifest（远程静态清单，引擎与客户端共用）

```json
{
  "channel": "stable",
  "engine": {
    "versions": [
      { "version": "x.y.z", "platform": "win32-x64", "url": "https://…/opencode-win32-x64.zip",
        "sha256": "…", "compatMin": "…", "compatMax": "…", "notes": "…" }
    ]
  },
  "app": { "latest": "a.b.c", "url": "https://…/riccon-studio-setup.exe", "sha256": "…", "notes": "…" }
}
```

校验规则：清单与包均强制 HTTPS；SHA256 不符 → 拒绝安装（Clarifications Q1）；engine 版本须满足 SDK 兼容谓词才可安装（FR-003）。

### WorkspaceRef（userData/workspaces.json，为 002 特性预留）

| 字段 | 类型 | 说明 |
|---|---|---|
| path | string | 绝对目录路径 |
| name | string | 展示名（目录名） |
| lastOpenedAt | ISO string | 最近打开时间 |

本特性仅建立存储模块与读取 IPC（空列表），不含工作空间 UI 逻辑。

## 关系

- AppSettings 1—1 EngineInstallation（版本选择与回滚目标）
- EngineRuntimeState 依附于 EngineInstallation（activeVersion 对应运行实例）
- UpdateManifest 是外部资源，驱动 AppSettings.update 与 EngineInstallation.installed 的变化
