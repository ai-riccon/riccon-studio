## 1. 整体方案

本仓库采用「**跨进程边界禁用裸异常、统一使用结构化 `RError`**」的错误处理策略。核心设计集中在 `packages/shared/src/engine.ts`，通过类型系统（`RErrorCode` union）+ 运行时判断函数 `isRError`，结合主进程的 `IpcRegistry.normalizeError` 归一器，形成从 API 实现到渲染层展示的端到端错误链路。

## 2. 关键文件

- `packages/shared/src/engine.ts` — 错误契约唯一来源：`RErrorCode`、`RErrorAction`、`RError` 接口以及 `isRError` 类型守卫函数。
- `apps/desktop/src/main/ipc/registry.ts` — `IpcRegistry` 白名单注册 + `normalizeError`，将 handler 抛出的任意异常收敛为 `RError`。
- `apps/desktop/src/main/chat/gateway.ts` — chat 子域的统一网关：输入校验 → `convertToRError` → 返回 `satisfies RError` 的结构体。
- `apps/desktop/src/main/chat/connection.ts`、`chat/attachments.ts`、`workspace/service.ts`、`chat/event-bridge.ts` — 各业务模块用私有工厂函数构造具名 `RError`（如 `engineUnavailable`、`invalidInput`、`workspaceInvalid`）。
- `apps/desktop/src/renderer/App.tsx`、`sessions/Composer.tsx`、`sessions/ChatPane.tsx`、`app-shell/AppShell.tsx`、`app-shell/useEngine.ts` — 渲染层统一通过 `isRError` 分支，读取 `.message` 展示给终端用户。
- `specs/001-desktop-shell/data-model.md` / `specs/.../contracts/ipc-contract.md` — 规格文档对错误契约进行断言式约束（见测试注释引用）。

## 3. 架构与约定

### 3.1 错误类型体系（shared 层）

```ts
export type RErrorCode =
  | 'ENGINE_START_FAILED' | 'ENGINE_INCOMPATIBLE' | 'ENGINE_MISSING'
  | 'EXTERNAL_UNREACHABLE' | 'EXTERNAL_AUTH_FAILED' | 'UPDATE_CHECK_FAILED'
  | 'UPDATE_DOWNLOAD_FAILED' | 'UPDATE_HASH_MISMATCH' | 'UPDATE_INSTALL_FAILED'
  | 'SETTINGS_INVALID' | 'INTERNAL'
  // 002 增量
  | 'WORKSPACE_INVALID' | 'WORKSPACE_NOT_FOUND' | 'CHAT_ENGINE_UNAVAILABLE'
  | 'CHAT_SESSION_NOT_FOUND' | 'CHAT_PERMISSION_NOT_FOUND'
  | 'ATTACHMENT_INVALID' | 'CHAT_INVALID_INPUT';
```

`RError` 包含 `code` + `message`（中文可读）+ 可选的 `detail`（诊断信息，仅日志可见）+ 可选的 `action?: RErrorAction`（`retry | rollback | openSettings | openLogs`），后者对应 FR-021 建议下一步动作。

`isRError(value)` 在运行时判定对象是否具备 `{ code: string, message: string }` 形态，是各层区分「结构化 RError 还是普通 Error」的分水岭。

### 3.2 主进程侧的强制入口：`IpcRegistry`

`IpcRegistry` 提供三个保障：

1. **通道白名单**：`register(channel, handler)` 调用 `isIpcInvokeChannel`，非白名单通道直接抛错。
2. **未知/未注册通道→结构化 RError**：`dispatch` 中遇到不在 `handlers` 中的通道，返回 `code: 'INTERNAL', message: 'IPC 通道未注册'`。
3. **handler 抛出异常 → `normalizeError`**：`try/catch` 后交给 `normalizeError`，已为 `RError` 的原样透传；`instanceof Error` 转成 `{ code: 'INTERNAL', message: '内部错误，请重试', detail: error.message }`；其余兜底以 `safeStringify` 序列化 detail。

`install()` 为 `IPC_INVOKE_CHANNELS` 全部注册 transport，且只允许调用一次（重复挂载抛错）。所有 RPC 调用最终经由该 registry 分发，因此“禁止裸异常穿进程边界”在运行时被强制保证——即使某个 handler 忘记 try/catch，也会被包装成 `RError`。

### 3.3 业务模块的错误构造方式

各子模块不直接拼字面量，而是用局部工厂集中生成语义化错误。
示例：
- `main/chat/connection.ts::unavailable(message, action)`
- `main/chat/attachments.ts::invalid(message, detail?)`
- `main/workspace/service.ts::workspaceInvalid(detail) / workspaceNotFound(detail)`
- `main/chat/event-bridge.ts::engineUnavailable(message)`
- `main/chat/gateway.ts::invalidInput(message)` + `convertToRError(error, options)` 负责把 SDK/网络层异常降级为 `RError`

这些函数统一返回 `RError`，并被上层用 `catch (error)` + `isRError(error) && error.code === '...'` 做分支处理（参见 `connection.ts`、`event-bridge.ts`、`workspace/service.ts` 中对 `'CHAT_ENGINE_UNAVAILABLE'`、`'WORKSPACE_INVALID'` 的特判）。

### 3.4 渲染层消费方式

渲染层一律使用 `isRError(result)` 分支判断：若为真则走 `result.message` 提示或按 `result.action` 触发跳转（如 `openLogs`）；否则走正常路径。典型模式（`App.tsx`、`sessions/Composer.tsx`、`sessions/ChatPane.tsx`、`composer-state.ts`）是：

- 状态字段类型为 `RError | null`；
- `catch (caught)` 后用 `isRError(caught) ? caught : { code: 'INTERNAL', message: ... }` 归一化后再存 state；
- 组件内以 `result?.message` 直接显示，不暴露 `detail`。

## 4. 约定与规则

- **规则：跨进程边界禁止裸异常**。来源：`engine.ts` 行级注释 “IPC 错误契约……禁止裸异常穿进程边界”，配合 `registry.ts` 中 `normalizeError` 的 catch 分支——这是**运行时可验证**的强制点，任何未捕获的 handler 异常都会退化为 `{ code: 'INTERNAL' }`。
- **规则：新错误码必须同时登记到 `RErrorCode` union 并在共享契约（`ipc-contract.md`）描述，否则 TypeScript 编译期报错**。证据：`packages/shared/src/__tests__/errors.test.ts` 以 `expectTypeOf<'NOT_A_REAL_CODE'>().not.toMatchTypeOf<RErrorCode>()` 断言扩展非法码失败，并以泛型 `as const as RErrorCode` 断言合法码能进入 union（T007 用例）。
- **规则：`error.detail` 仅用于日志/诊断，不得直接面向 UI**。`RError` 接口注释明确标注“诊断信息（日志可见，非主界面）”。渲染层也从不读取 `.detail`。
- **规则：错误消息使用中文可读字符串**（`message` 字段注释说明），而 `detail` 保留原始技术信息。
- **规则：需要引导用户的错误应设置 `action`**（`FR-021` 引用位于 `RError` 注释），渲染层根据 `action` 决定行为（例如 `'openLogs'`、`'openSettings'`、`'retry'`）。
- **约定：新增错误分支时在业务层以私有 `function xxx(...): RError` 工厂函数封装，避免散落 `code` 字面量**（已在 connection/attachments/workspace/event-bridge/gateway 四处分体现）。
- **约定：上游可能回传结构化的 RError 时保持透传而非覆盖**——`convertToRError` 中先 `if (isRError(error)) return error;`（见 `gateway.ts` 第 196–200 行）。
- **约定：`satisfies RError` 用于在返回值处强制形状校验**，广泛出现在 `registry.ts`（unknown channel）、`gateway.ts`、`workspace/service.ts` 等返回位置。

## 5. 覆盖范围

上述约定由 `@riccon/shared` 包 + Electron main 进程的 `ipc/registry.ts` + chat/workspace/updater 等业务子目录共同落实；当前仓库未发现 `panic`/`recover` 机制（Node/Electron 场景），也未发现独立 logger 模块内的错误分类逻辑，错误传播统一经 IPC 归一化管线。