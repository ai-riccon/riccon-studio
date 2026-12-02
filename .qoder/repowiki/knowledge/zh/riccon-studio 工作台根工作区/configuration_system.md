## 架构概览

riccon-studio 的配置系统集中在 `apps/desktop/src/main/settings/`，由 Electron main 进程统一管理。配置通过一个强类型的 `SettingsStore` 类进行加载、校验、迁移与持久化，并以 Electron `safeStorage` 实现凭证实例的安全加密存储。渲染层仅能访问经脱敏的 `AppSettingsView`。

- **框架/工具**: Node.js `fs/promises` 文件 I/O；Electron `safeStorage` 加解密；无第三方配置文件解析库（JSON 手工 parse）。
- **核心流程**: `normalizeSettings` → `migrateSettings` → JSON 写入 + atomic rename，凭证实文字段 `secret` 由 `SecureStorage` 加密后以 base64 `secretRef` 落盘。
- **数据契约** 全部由 `@riccon/shared` 包中的 `AppSettings` / `AppSettingsPatch` / `AppSettingsView` / `APP_SETTINGS_SCHEMA_VERSION` 类型与默认值生成器定义，保证主进程/预加载/渲染三方一致。

## 关键文件

| 文件 | 职责 |
|---|---|
| `apps/desktop/src/main/settings/store.ts` | `SettingsStore` 类：设置文件的读写、字段白名单合并、枚举/HTTPS 校验、schemaVersion 迁移骨架、工作空间列表持久化 |
| `apps/desktop/src/main/settings/secure.ts` | `SecureStorage` 抽象与基于 `Electron.safeStorage` 的实现 `createSecureStorage`；`settingsInvalid(RError)` 不变式错误工厂 |
| `apps/desktop/src/main/settings/privacy.ts` | `evaluatePrivacyPolicy` / `canCollectTelemetry` / `canCollectCrashReports` 同意门控；崩溃日志滚动（100MB / 7 天）|
| `packages/shared/src/index.ts` (及 shared types) | `createDefaultAppSettings()`、`isHttpUrl`/`isHttpsUrl`、`UpdateChannel`、`ExternalAuthType` 等类型与默认值 |
| `apps/desktop/src/main/index.ts` | 启动时装配 `SettingsStore` 并注入到 IPC registry；是设置的唯一入口 |

## 设计与约定

### 1. 持久化位置与原子写
- 用户设置位于 `userData/settings.json`，工作空间缓存位于 `userData/workspaces.json`（路径在 store 构造时拼接 `userDataDir`）。
- 写入采用“先写临时文件再 `rename` 覆盖”的原子写模式；读失败回退为默认设置，避免损坏配置不可恢复。

### 2. 配置规范化与默认值
- `normalizeSettings(raw)` 将所有未知字段丢弃，按 `update` / `privacy` / `engine` / `externalServer` 四个 section 提取并应用 `pickEnum` / `pickString` / `pickBoolean` 回退默认值。
- 默认值由 `@riccon/shared.createDefaultAppSettings()` 提供，包括 `schemaVersion`、`update.channel='official'`、`engine.mode='bundled'`、`externalServer.authType='bearer'` 等。

### 3. Schema 版本迁移
- 所有设置对象携带 `schemaVersion: APP_SETTINGS_SCHEMA_VERSION`。
- `migrateSettings` 在读取时执行 `SETTINGS_MIGRATIONS` 迁移链，版本号高于当前则抛 `SETTINGS_INVALID`（禁止降级覆盖用户数据）；已预留扩展点供未来新增迁移。

### 4. 白名单 Patch 校验
- `applySettingsPatch(current, patch)` 只合并 patch 中存在的字段；`secret` 字段被显式删除，不会进入持久化对象。
- 校验规则（来自 code comments 引用 data-model.md）:
  - `update.channel ∈ ['official','mirror','disabled']`
  - `update.sourceUrl` 不为 null 时必须为 HTTPS URL
  - `engine.mode ∈ ['bundled','external']`
  - `externalServer.authType ∈ ['basic','bearer','header']`
  - `externalServer.enabled` 必须为布尔值；`enabled=true` 时 `url` 必填且为合法 http(s)://URL
  - `authType='header'` 时 `headerName` 必填
  - 隐私字段均为布尔值

### 5. 凭证实体安全模型
- 凭证实字（`externalServer.secret`）只存在于调用方内存中，由 `SettingsStore` 在保存前调用 `SecureStorage.encrypt` 转为 base64 `secretRef` 落盘。
- `toSettingsView` 永远不暴露 `secretRef` 本身给渲染层，仅暴露 `hasSecret: boolean`，形成明文 → base64 密文 → 脱敏视图三阶段脱敏。
- `SecureStorage` 封装对 `safeStorage.isEncryptionAvailable() / encryptString / decryptString` 的调用；当安全存储不可用或加解密失败时抛 `SETTINGS_INVALID` RError，绝不回退到明文。

### 6. 隐私策略门控
- 遥测与崩溃报告均以 `telemetryOptIn` / `crashReportingOptIn` 双开关控制，默认 `false`。
- `privacy.evaluatePrivacyPolicy` / `canCollectTelemetry` / `canCollectCrashReports` 是唯一决策点；崩溃上传恒为 `false`。
- 崩溃日志保留在 `userData/logs/`，由 `rotateCrashLogs` 按最大总量（默认 100MB）与最大保留期（默认 7 天）做滚动清理。

### 7. 可测试性
- `SecureStorage` 是纯接口 `SecureStorageLike`，通过 `createSecureStorage` 适配；测试通过 fake safeStorage 注入验证加密/解密与错误分支（见 `__tests__/secure.test.ts`）。
- `SettingsStore` 构造函数接受可选 `secureStorage` 参数，测试使用 `availableStorage()` / `unavailableStorage()` fake 覆盖正常与不安全场景（见 `__tests__/store.test.ts`）。

## 约束与规则（来源于代码注释与契约引用 data-model.md）
1. settings.json schemaVersion 若高于 `APP_SETTINGS_SCHEMA_VERSION` → 抛出 `SETTINGS_INVALID`，禁止降级覆盖。
2. 凭证实文字段永不写入磁盘，只能通过 safeStorage 转换为 base64 `secretRef` 存储；safeStorage 不可用时禁止回退明文。
3. 远程服务地址若启用必须为合法 http(s)://URL；更新源地址必须为 HTTPS。
4. 遥测/崩溃采集在未 opt-in 时一律拒绝。
5. crash 日志遵循 100MB / 7 天的容量与年龄限制自动轮换。

## 不在本仓库内的内容
- 应用菜单、更新通道分发等仍可能依赖环境变量或构建期注入（如 `electron-builder.yml`、`.specify/init-options.json`），但这些并非运行时 SettingsStore 管理的用户配置范畴，因此未纳入本卡。