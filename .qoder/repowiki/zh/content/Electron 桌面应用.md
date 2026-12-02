# Electron 桌面应用

<cite>
**本文引用的文件**   
- [apps/desktop/package.json](file://apps/desktop/package.json)
- [apps/desktop/electron.vite.config.ts](file://apps/desktop/electron.vite.config.ts)
- [apps/desktop/electron-builder.yml](file://apps/desktop/electron-builder.yml)
- [apps/desktop/src/main/index.ts](file://apps/desktop/src/main/index.ts)
- [apps/desktop/src/preload/index.ts](file://apps/desktop/src/preload/index.ts)
- [apps/desktop/src/preload/bridge.ts](file://apps/desktop/src/preload/bridge.ts)
- [apps/desktop/src/preload/global.d.ts](file://apps/desktop/src/preload/global.d.ts)
- [apps/desktop/src/renderer/main.tsx](file://apps/desktop/src/renderer/main.tsx)
</cite>

## 目录
1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心入口与构建产物](#核心入口与构建产物)
4. [架构总览](#架构总览)
5. [主进程启动链路详解](#主进程启动链路详解)
6. [预加载桥与安全边界](#预加载桥与安全边界)
7. [依赖关系分析](#依赖关系分析)
8. [性能与资源特征](#性能与资源特征)
9. [常见构建与打包问题](#常见构建与打包问题)
10. [调试指南](#调试指南)
11. [故障排查](#故障排查)
12. [结论](#结论)

## 简介
本文聚焦 `apps/desktop` 这个 Electron 桌面应用，按“顶层入口 → 构建配置 → 主进程启动 → 预加载桥 → 渲染器”的顺序说明其结构与启动流程。重点解释：

- `package.json` 的 `main`、脚本与开发/测试命令如何定义桌面应用的根入口。
- `electron.vite.config.ts` 如何将 `main`、`preload`、`renderer` 分别构建为 Electron 可运行产物。
- `electron-builder.yml` 负责的跨平台安装包、asar 解包、额外资源注入与签名策略。
- `src/main/index.ts` 的主进程初始化序列：CSP、崩溃日志、IPC 注册、广播初始状态、单实例、窗口聚焦、引擎生命周期。
- `src/preload` 如何通过白名单暴露最小类型化 API，并避免向渲染进程泄露 `ipcRenderer` 或 Node 能力。
- `src/preload/global.d.ts` 对 `window.riccon` 的 TypeScript 声明方式。

文档不展开聊天、工作空间、权限等业务实现细节，仅围绕“如何启动和隔离通信”进行分析。

## 项目结构
`apps/desktop` 是一个典型的 Electron + Vite 三段式应用：

| 层次 | 代码位置 | 职责 |
| --- | --- | --- |
| 主进程 | `src/main/**/*.ts` | Electron 应用控制、引擎管理、IPC 服务端、菜单、设置、更新等系统级逻辑 |
| 预加载 | `src/preload/index.ts` 与 `bridge.ts` | 通过 `contextBridge` 暴露安全最小接口到渲染进程 |
| 渲染器 | `src/renderer/**` | React 渲染层，只访问 `window.riccon` |
| 构建配置 | `electron.vite.config.ts` | 使用 electron-vite 同时输出 main、preload、renderer 三套产物 |
| 打包配置 | `electron-builder.yml` | 生成 nsis/dmg/AppImage/deb 等安装包 |
| 包元数据 | `package.json` | 声明主入口、脚本与依赖 |

```mermaid
graph TB
  A["package.json"] --> B["electron.vite.config.ts"]
  B --> C["主进程产物<br/>out/main/index.js"]
  B --> D["预加载产物<br/>out/preload/index.js"]
  B --> E["渲染器产物<br/>src/renderer/index.html 及 JS/CSS"]
  F["electron-builder.yml"] --> G["dist 安装程序<br/>win/mac/linux"]
  C --> H["Electron 主进程"]
  D --> I["BrowserWindow preload"]
  E --> J["浏览器上下文渲染页"]
  H -. IPC .-> J
```

图示来源
- [apps/desktop/package.json:1-42](file://apps/desktop/package.json#L1-L42)
- [apps/desktop/electron.vite.config.ts:1-59](file://apps/desktop/electron.vite.config.ts#L1-L59)
- [apps/desktop/electron-builder.yml:1-69](file://apps/desktop/electron-builder.yml#L1-L69)

章节来源
- [apps/desktop/package.json:1-42](file://apps/desktop/package.json#L1-L42)
- [apps/desktop/electron.vite.config.ts:1-59](file://apps/desktop/electron.vite.config.ts#L1-L59)
- [apps/desktop/electron-builder.yml:1-69](file://apps/desktop/electron-builder.yml#L1-L69)

## 核心入口与构建产物

### `package.json` 中定义的入口
- `main` 字段指向 `./out/main/index.js`，这是 Electron 实际启动的主进程文件。该路径是构建产物，不是源码 `src/main/index.ts`。
- scripts 暴露 `dev`、`build`、`start` 三类命令，分别对应 `electron-vite dev`、`electron-vite build` 与 `electron-vite preview`。
- 运行时依赖包括 `@opencode/client` 与 `electron-updater`；开发依赖包括 `electron`、`electron-vite`、`electron-builder`、React、Vite、Vitest 等。

这表示工程采用“构建出 `out/main` 与 renderer 产物后，由 Electron 从产物目录启动”的工作流，而不是直接用 ts-node 运行主进程。

**章节来源**
- [apps/desktop/package.json:1-42](file://apps/desktop/package.json#L1-L42)

### `electron.vite.config.ts` 的三段构建
配置文件通过 `defineConfig` 提供三个构建目标：

| 目标 | 输入 | 主要作用 |
| --- | --- | --- |
| `main` | `src/main/index.ts` | 输出 CJS 风格主进程；externalize 大部分依赖；显式将 `@opencode/client` 外部化以兼容 ESM-only SDK |
| `preload` | `src/preload/index.ts` | 输出 CJS 预加载模块；externalize 通用依赖 |
| `renderer` | `src/renderer/index.html` | 输出 Web 资产；启用 React 插件，走常规前端构建 |

关键设计点：

- **主进程 externalize 机制：** 使用 `externalizeDepsPlugin({ exclude: ['@riccon/shared'] })`，保留业务共享类型依赖被打包进主进程产物；同时对 `@opencode/client` 使用自定义 Rollup plugin 和 SSR external，确保不将其内联到主进程 bundle 中。
- **ESM-only SDK 兼容：** `@opencode/client` 只在 `resolveId` 命中时设为 external，并在 `ssr.external` 与 `rollupOptions.external` 双重保护。注释指出主进程走 Vite SSR，因此必须用 `ssr.external` 才可靠。
- **Renderer 根目录：** renderer 配置的 `root` 直接指向 `src/renderer`，HTML 入口是 `index.html`。
- **preload 产物相对路径：** 主进程创建窗口时使用 `join(__dirname, '../preload/index.js')` 引用构建后的 preload 文件，与 electron-vite 输出的目录对齐。

```mermaid
flowchart TD
  DevBuild["执行 electron-vite build"] --> Main["构建 main<br/>src/main/index.ts"]
  DevBuild --> Preload["构建 preload<br/>src/preload/index.ts"]
  DevBuild --> Renderer["构建 renderer<br/>src/renderer/index.html"]
  Main --> ExternalNodeModules["Externalize 依赖"]
  Main --> ExternalClient["Externalize @opencode/client"]
  Preload --> ExternalNodeModules2["Externalize 依赖"]
  Renderer --> ReactPlugin["React/Vite 构建"]
```

图示来源
- [apps/desktop/electron.vite.config.ts:9-58](file://apps/desktop/electron.vite.config.ts#L9-L58)

**章节来源**
- [apps/desktop/electron.vite.config.ts:1-59](file://apps/desktop/electron.vite.config.ts#L1-L59)

### `electron-builder.yml` 的打包职责
该文件负责最终产物产出，不关心编译过程，但关注“要打包哪些文件和二进制”。

关键字段含义：

| 字段 | 含义 |
| --- | --- |
| `appId`、`productName`、`electronVersion` | 应用标识、展示名称、打包使用的 Electron 精确版本 |
| `directories.buildResources`、`output` | 构建资源目录与输出目录 `dist` |
| `files` 排除规则 | 排除源码、测试、构建配置、README、编辑器缓存等开发期文件 |
| `asarsectools` 忽略引擎 | 引擎不在 asar 中以普通文件重复打包 |
| `asarUnpack.node_modules/@opencode/client/**` | 因为 `@opencode/client` 是 ESM-only，主进程动态 import，需要放在非 asar 环境解析 |
| `extraResources.engine` | 将 `resources/engine` 以 `engine` 子目录注入到安装包 |
| `publish: null` | 默认禁用自动化发布通道 |
| `win.nsIScript` | NSIS 安装包选项：多行界面、可更改安装目录、固定 artifactName |
| `mac.target` | 打包 dmg（多架构）和 zip（供 electron-updater 增量通道） |
| `linux.target` | AppImage 和 deb |

它承担的是“把编译后的 `out/main`、`out/preload`、renderer 资产以及引擎 extra resource 打成可分发安装包”的职责。

**章节来源**
- [apps/desktop/electron-builder.yml:1-69](file://apps/desktop/electron-builder.yml#L1-L69)

## 架构总览

```mermaid
sequenceDiagram
    participant Loader as "Electron 应用加载器"
    participant PackageJson as "package.json"
    participant Main as "主进程<br/>out/main/index.js"
    participant Window as "BrowserWindow"
    participant Preload as "preload<br/>out/preload/index.js"
    participant Renderer as "渲染进程"
    participant Shared as "@riccon/shared"
    participant Client as "@opencode/client"

    Loader->>PackageJson: "读取 main 字段"
    PackageJson-->>Loader: "./out/main/index.js"
    Loader->>Main: "加载主进程"
    Main->>Main: "应用 CSP / 安装崩溃日志"
    Main->>Preload: "BrowserWindow.webPreferences.preload"
    Preload->>Renderer: "contextBridge.exposeInMainWorld(window.riccon)"
    Renderer->>Shared: "使用 TypeScript 契约类型"
    Renderer->>Preload: "调用 window.riccon.*"
    Preload->>Main: "ipcRenderer.invoke / on"
    Note over Main,Client: "主进程按需处理引擎与 ESM SDK"
    Main-->>Renderer: "广播事件：引擎状态、聊天事件、错误"
```

图示来源
- [apps/desktop/package.json:1-20](file://apps/desktop/package.json#L1-L20)
- [apps/desktop/src/main/index.ts:1-120](file://apps/desktop/src/main/index.ts#L1-L120)
- [apps/desktop/src/main/index.ts:350-441](file://apps/desktop/src/main/index.ts#L350-L441)
- [apps/desktop/src/preload/index.ts:1-24](file://apps/desktop/src/preload/index.ts#L1-L24)
- [apps/desktop/src/preload/bridge.ts:1-193](file://apps/desktop/src/preload/bridge.ts#L1-L193)

## 主进程启动链路详解

### 最小启动流程
下面是不包含业务实现的精简主进程流程：

```mermaid
flowchart TD
  Start["Electron 启动 package.json.main"] --> CheckPackaged{"是否生产构建?"}
  CheckPackaged -->|是| ApplyCsp["应用生产 CSP"]
  CheckPackaged -->|否| SkipCsp["跳过 CSP 覆盖"]
  ApplyCsp --> UserData["获取 userData 目录"]
  SkipCsp --> UserData
  UserData --> CrashLog["安装 uncaughtException/unhandledRejection 处理器"]
  CrashLog --> Settings["初始化设置存储"]
  Settings --> Lifecycle["初始化 EngineLifecycle"]
  Lifecycle --> ModeController["初始化 EngineModeController"]
  ModeController --> Registry["创建 IPC 注册中心"]
  Registry --> RegisterIpc["注册应用/设置/隐私/工作区/聊天/引擎/更新 IPC"]
  RegisterIpc --> BroadcastInit["广播初始引擎状态"]
  BroadcastInit --> Menu["建立应用菜单"]
  Menu --> MainWindow["创建 BrowserWindow"]
  MainWindow --> SingleInstance["申请单实例锁"]
  SingleInstance --> SecondInstance{"收到 second-instance?"}
  SecondInstance -->|是| Focus["聚焦已有窗口"]
  SecondInstance -->|否| Ready["等待 app.whenReady()"]
  Ready --> Bootstrap["执行 bootstrap"]
  Activate["activate 事件"] --> NoWindow{"是否有窗口?"}
  NoWindow -->|否| CreateAgain["创建新窗口"]
  NoWindow -->|是| FocusAgain["聚焦已有窗口"]
```

图示来源
- [apps/desktop/src/main/index.ts:121-200](file://apps/desktop/src/main/index.ts#L121-L200)
- [apps/desktop/src/main/index.ts:201-349](file://apps/desktop/src/main/index.ts#L201-L349)
- [apps/desktop/src/main/index.ts:350-441](file://apps/desktop/src/main/index.ts#L350-L441)

### 关键阶段拆解

#### CSP 与渲染安全
主进程在生产模式下会拦截默认 session 的响应头，写入严格 Content-Security-Policy：限制默认源、脚本、样式、图片、字体与连接来源。这一逻辑由 `applyProductionCsp()` 驱动，条件为 `!isDev`。

窗口创建时显式启用：

- `contextIsolation: true`
- `sandbox: true`
- `nodeIntegration: false`
- `preload: join(__dirname, '../preload/index.js')`

这些设置意味着渲染进程不能直接访问 Node API、`window.require` 或直接操作 Chromium native 对象；唯一受控出口是 preload 暴露的 `window.riccon`。

此外还设置了 `webContents.setWindowOpenHandler`，将所有外链打开交给系统 shell，而不是在应用内导航。

**章节来源**
- [apps/desktop/src/main/index.ts:66-120](file://apps/desktop/src/main/index.ts#L66-L120)

#### 崩溃日志本地落盘
`installCrashLogHandlers(userDataDir)` 仅在首次安装时注册两类全局处理器：

- `uncaughtException`
- `unhandledRejection`

它们通过共享工具写入 `userDataDir/logs` 下的日志文件，并按文件名区分异常来源，例如 `main-uncaught` 和 `main-unhandled`。写失败会通过 `.catch(() => undefined)` 静默忽略，避免日志写入本身导致二次崩溃。

该逻辑在主进程 `bootstrap` 早期执行，位于设置、更新管理器与引擎生命周期初始化之前。

**章节来源**
- [apps/desktop/src/main/index.ts:121-170](file://apps/desktop/src/main/index.ts#L121-L170)
- [apps/desktop/src/main/index.ts:201-210](file://apps/desktop/src/main/index.ts#L201-L210)

#### IPC 注册
主进程创建一个传输层适配器，并通过 `IpcRegistry` 统一注册所有 IPC 通道：

| 模块 | 职责 |
| --- | --- |
| `registerAppIpc` | 应用信息、日志目录开放 |
| `settings`、`privacy` | 设置视图、设置补丁、隐私授权 |
| `workspaces` | 工作空间列表与对话框交互 |
| `chat` | 聊天会话、消息、附件、权限与连接 |
| `registerEngineIpc` | 引擎状态、重启、模式切换 |
| `registerEngineModeIpc` | 引擎基础信息与内置版本查询 |
| `registerUpdateIpc` | 应用与引擎更新检查、安装、回滚、持久化 |

注册后调用 `registry.install()` 完成绑定，之后主进程可通过通道监听并返回数据。所有调用经过 `sanitizeSettingsPatch` 等校验后再写入设置，避免把主进程内部字段暴露给渲染进程。

**章节来源**
- [apps/desktop/src/main/index.ts:230-349](file://apps/desktop/src/main/index.ts#L230-L349)

#### 广播初始引擎状态
`broadcast(channel, payload)` 遍历所有非销毁的 `BrowserWindow`，向其 webContents 发送频道消息。这在初始化完成后用于让所有渲染窗口接收初始引擎状态和后续事件。

具体场景中：

1. 先订阅引擎状态控制器。
2. 立刻同步当前引擎状态到事件桥。
3. 引擎就绪时订阅事件桥准备处理聊天事件。
4. 关闭时取消订阅并停止事件桥。

这一步保证了 UI 能拿到最新的引擎状态，而不必重新请求一遍 IPC。

```mermaid
flowchart TD
  Controller["EngineModeController"] --> Subscribe["subscribe(状态回调)"]
  Subscribe --> Bridge["ChatEventBridge.handleEngineState()"]
  Controller --> Broadcast["broadcast('engine:stateChanged', state)"]
  Broadcast --> AllWindows["所有未销毁窗口"]
  AllWindows --> Renderer["渲染进程 onEngineStateChanged"]
```

图示来源
- [apps/desktop/src/main/index.ts:170-190](file://apps/desktop/src/main/index.ts#L170-L190)
- [apps/desktop/src/main/index.ts:310-349](file://apps/desktop/src/main/index.ts#L310-L349)

#### 单实例与窗口聚焦
启动尾部代码使用 `app.requestSingleInstanceLock()` 取得单实例锁：

- 如果获取失败，应用直接退出。
- 第二次实例触发 `second-instance` 时，调用 `focusMainWindow()`。
- `activate` 事件中若无窗口则创建窗口，否则复用并聚焦已有窗口。
- 非 macOS 上关闭所有窗口后调用 `app.quit()`。

`focusMainWindow()` 会判断最小化、隐藏窗口，然后依次 restore → show → focus。

**章节来源**
- [apps/desktop/src/main/index.ts:350-441](file://apps/desktop/src/main/index.ts#L350-L441)

## 预加载桥与安全边界

### preload 入口做了什么
`src/preload/index.ts` 只做三件事：

1. 从 `@riccon/shared` 引入类型定义。
2. 调用 `createRicconBridge`，注入 `invoke` 与 `subscribe` 两个函数。
3. 使用 `contextBridge.exposeInMainWorld('riccon', bridge)` 暴露类型化的 API。

关键点：preload 没有直接向渲染进程导出任何 Electron API；实际的 `ipcRenderer` 调用被封装成闭包参数，仅在 preload 内使用。

**章节来源**
- [apps/desktop/src/preload/index.ts:1-24](file://apps/desktop/src/preload/index.ts#L1-L24)

### 白名单与类型边界
`bridge.ts` 导出的 `RicconBridge` 定义了白名单 API，包括：

- `settings.get` / `settings.update`
- `privacy.setConsent`
- `engine.getState` / `restart` / `setMode` / `testConnection` / `checkCompat`
- `update.check` / `install` / `rollback` / `apply`
- `app.getInfo` / `openLogs`
- `workspaces.list` / `getState` / `openDialog` / `add` / `remove` / `setActive` / `setActiveSession`
- `chat.*` 一系列会话、消息、附件、权限、连接相关方法
- 一组事件订阅：引擎状态变更、更新进度、应用错误、设置导航、聊天事件与连接状态

它的调用方式基于一个 `IpcInvokeMap` 映射，将每个 channel 的请求与响应类型关联起来。`createRicconBridge` 内部通过泛型 `call<C>(channel, payload)` 把 `ipcRenderer.invoke` 封装成类型安全的调用，并把原始返回值规范化为 `IRError | T`。

这意味着渲染进程不能随意发起任意 IPC 调用，也不能监听任意主进程通道；只有被显式加入 `RicconBridge` 的方法才会成为安全接口。

```mermaid
classDiagram
  class RicconBridge {
    +settings
    +privacy
    +engine
    +update
    +app
    +workspaces
    +chat
    +onEngineStateChanged(listener)
    +onUpdateProgress(listener)
    +onAppError(listener)
    +onNavigateSettings(listener)
    +onChatEvents(listener)
    +onChatConnection(listener)
  }

  class CreateRicconBridge {
    +call(channel, payload) Promise
    +createRicconBridge(invoke, subscribe) RicconBridge
  }

  class IpcInvoke {
    <<type>>
  }

  class IpcSubscribe {
    <<type>>
  }

  CreateRicconBridge ..> IpcInvoke : "注入 invoke"
  CreateRicconBridge ..> IpcSubscribe : "注入 subscribe"
  CreateRicconBridge --> RicconBridge : "返回白名单接口"
```

图示来源
- [apps/desktop/src/preload/bridge.ts:1-193](file://apps/desktop/src/preload/bridge.ts#L1-L193)

### 事件订阅的生命周期
事件订阅包装了 `ipcRenderer.on` 和 `ipcRenderer.removeListener`，返回值是清理函数。这样渲染进程可以像调用其他函数一样获得 unsubscribe 回调，防止内存泄漏。

对于异步响应，所有结果类型统一为 `IRError | T`，主进程不应抛出裸异常穿越进程边界，而是返回结构化错误。

**章节来源**
- [apps/desktop/src/preload/bridge.ts:1-193](file://apps/desktop/src/preload/bridge.ts#L1-L193)

### `window.riccon` 的类型声明
`global.d.ts` 扩展全局 `Window` 接口，新增 `riccon: RicconBridge`。TypeScript 通过此声明知道 `window.riccon` 存在且具备白名单方法的完整类型，包括参数和返回类型推导。

注意这里的导出为空命名导出 `export {}`，使其成为模块而非全局 script，从而符合 TypeScript 模块规范。

**章节来源**
- [apps/desktop/src/preload/global.d.ts:1-13](file://apps/desktop/src/preload/global.d.ts#L1-L13)

### 渲染器入口
渲染器入口 `src/renderer/main.tsx` 主要做：

- 引入 Ant Design 5 针对 React 19 的过渡补丁。
- 初始化 AntD ConfigProvider、中文语言和主题。
- 挂载 React DOM root 到 `#root`。
- 启动应用组件 `<App />`。

这里不包含 IPC 调用逻辑；渲染器页面通常通过导入 `bridge.ts` 类型并使用 `window.riccon` 进行交互。

**章节来源**
- [apps/desktop/src/renderer/main.tsx:1-24](file://apps/desktop/src/renderer/main.tsx#L1-L24)

## 依赖关系分析

### 构建产物依赖图
```mermaid
graph LR
  A["@riccon/shared"] --> B["主进程 main"]
  A --> C["预加载 preload"]
  D["@opencode/client"] --> B
  E["electron-updater"] --> B
  F["react / antd / vite"] --> G["渲染器 renderer"]
```

图示来源
- [apps/desktop/electron.vite.config.ts:1-59](file://apps/desktop/electron.vite.config.ts#L1-L59)
- [apps/desktop/package.json:16-42](file://apps/desktop/package.json#L16-L42)

### 进程间依赖与耦合
- 渲染进程对主进程的依赖完全通过 `window.riccon` 白名单。
- 主进程对渲染进程无 direct object reference，只通过 IPC 事件频道广播。
- 共享类型位于 `@riccon/shared`；`electron.vite.config.ts` 明确将 `@riccon/shared` 排除在 externalize 之外，以便主进程拥有其类型和数据。
- `@opencode/client` 是主进程的运行时依赖，但因 ESM-only 被 externalize 和 `asarUnpack` 特殊处理。

**章节来源**
- [apps/desktop/electron.vite.config.ts:9-58](file://apps/desktop/electron.vite.config.ts#L9-L58)
- [apps/desktop/electron-builder.yml:15-32](file://apps/desktop/electron-builder.yml#L15-L32)

## 性能与资源特征

### 构建阶段
- main 和 preload 尽量 externalize Node 依赖，减少 bundle 体积。
- renderer 走常规前端构建，可受益于 React 插件、CSS 与静态资源优化。
- `@opencode/client` 不被内联进主进程，避免 ESM 兼容问题和过大的主进程包。

### 运行阶段
- CSP 在生产环境生效；development 模式不会注入生产 CSP，便于开发工具和本地调试。
- 预加载层保持轻量，只做类型化桥接。
- 主进程负责引擎、更新、设置、聊天网关等系统级任务，渲染进程专注于 UI。

[本节为一般性指导，不分析具体源码片段]

## 常见构建与打包问题

### ESM SDK 引入失败
**现象：** 主进程试图引入或运行 `@opencode/client` 时报错，通常与 ESM-only 模块或 asar 中 ES module 解析失败有关。

**原因：** electron-vite 主进程走 Vite SSR，且 preset 设定了严格的 external 行为。若未在 `ssr.external` 或自定义 Rollup plugin 中将 `@opencode/client` 标记为 external，Rollup 可能把它内联到 bundle 中，从而导致运行时 ESM 解析异常。

**解决方案：**
1. 保证 `electron.vite.config.ts` 中：
   - 自定义 resolveId 插件匹配 `@opencode/client` 及其子路径；
   - 设置 `ssr.external: ['@opencode/client']`；
   - 保留 `rollupOptions.external` 作为兜底。
2. 保证 `electron-builder.yml` 中 `asarUnpack` 包含 `node_modules/@opencode/client/**`，使该模块不在 asar 压缩包中被限制解析。

**章节来源**
- [apps/desktop/electron.vite.config.ts:9-58](file://apps/desktop/electron.vite.config.ts#L9-L58)
- [apps/desktop/electron-builder.yml:26-32](file://apps/desktop/electron-builder.yml#L26-L32)

### dev-server 端口冲突
**现象：** 运行 `npm run dev` 时报端口占用；或在不同终端同时启动多个开发实例出现冲突。

**原因：** `electron-vite dev` 会启动 development server，如果同一机器上已经存在相同端口的服务，就会报错。

**解决方案：**
- 关闭已占用的开发服务器。
- 如果使用环境变量指定渲染器 URL，确保其端口没有被其它进程占用。
- 每次开发前先确认没有残留的 `electron-vite` 或 `vite dev` 进程。
- 如果需要并行实验，修改端口或使用不同终端工作目录。

**章节来源**
- [apps/desktop/package.json:6-15](file://apps/desktop/package.json#L6-L15)

### electron-builder 签名参数
**现象：** Windows 安装程序弹出 SmartScreen 警告；macOS dmg 提示应用来自未识别开发者；Linux 未出现预期软件中心签名信息。

**原因：** 
- Windows 未配置代码签名证书；注释说明应通过 CI 注入 `CSC_LINK`、`CSC_KEY_PASSWORD`。
- macOS 需要 Developer ID 证书签名与公证；CI 需注入 `CSC_LINK`、`CSC_KEY_PASSWORD`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID`。
- Linux 发行包通常由仓库或组织渠道进行签名。

**解决方案：**
- Windows：在 CI 中设置签名证书环境变量，并在本地测试时考虑使用自签或忽略 SmartScreen。
- macOS：配置 hardened runtime，并在分发前完成签名和 notarization；未公证的 dmg 仅限内测。
- Linux：通过发行版渠道或企业私有源进行签名；包元数据和 maintainer 可在 `electron-builder.yml` 中调整。

**章节来源**
- [apps/desktop/electron-builder.yml:33-69](file://apps/desktop/electron-builder.yml#L33-L69)

### 主进程找不到预加载或渲染器文件
**现象：** 启动时报找不到 preload 或 renderer HTML。

**原因：** 部署路径与构建产物不一致。`BrowserWindow` 使用 `../preload/index.js` 和 `../renderer/index.html` 相对于 `__dirname` 定位文件；生产环境 `__dirname` 指向被打包后的输出目录，而开发环境可能指向不同的临时目录。

**解决方案：**
- 不要直接手动改动相对路径。
- 使用构建工具生成的输出目录；production 构建应通过 `electron-vite build`，而非复制源码目录。
- 如果需要自定义输出位置，同步更新 electron-vite 配置和主进程路径。

**章节来源**
- [apps/desktop/src/main/index.ts:90-120](file://apps/desktop/src/main/index.ts#L90-L120)
- [apps/desktop/electron.vite.config.ts:28-58](file://apps/desktop/electron.vite.config.ts#L28-L58)

## 调试指南

### 调试主进程
主进程是 Node 进程，适合断点调试系统级逻辑：

- 建议在 VS Code 或 IDE 中使用 Electron 调试配置，断点位置可选：
  - 主进程入口附近：CSP、崩溃日志、设置初始化。
  - IPC 注册区域：观察通道是否与预设契约一致。
  - 引擎生命周期与更新模块。
  - 单实例、activate、before-quit。

需要关注：

- 是否成功加载 `out/main/index.js`；
- 是否在开发环境使用 `ELECTRON_RENDERER_URL`；
- CSP 是否意外阻断脚本；
- crash log 是否正确写入 `userDataDir/logs`；
- 单实例锁是否如预期阻止第二实例。

### 调试渲染器页
渲染器是浏览器上下文，适合用 Chrome DevTools 调试点：

- 在开发环境下，渲染器通过 `ELECTRON_RENDERER_URL` 加载 dev server 页面，可直接使用浏览器调试功能。
- 在 production 下，建议使用 Electron 自带的远程调试端口或通过开发者工具切换到渲染器面板。
- 关注 `window.riccon` 是否为空；如果是空，检查 preload 是否正常注入。
- 当遇到无法调用的方法时，优先判断是否是白名单缺失或类型不匹配。

### 区分主进程与渲染器的责任
| 维度 | 主进程 | 渲染器 |
| --- | --- | --- |
| 进程类型 | Node 进程 | 浏览器 sandbox |
| 可访问能力 | Node API、Electron 系统 API | 标准 Web API 与 `window.riccon` |
| 典型任务 | 窗口、菜单、引擎、设置、更新、日志 | UI 组件、用户交互、状态展示 |
| 调试方式 | Node 断点、日志文件、崩溃 dump | Chrome DevTools |
| 安全风险 | 高，需最小化对外暴露 | 高，禁止直接访问系统 API |

**章节来源**
- [apps/desktop/src/main/index.ts:90-120](file://apps/desktop/src/main/index.ts#L90-L120)
- [apps/desktop/src/preload/index.ts:1-24](file://apps/desktop/src/preload/index.ts#L1-L24)

## 故障排查

### 渲染进程无法找到 `window.riccon`
可能原因：

- preload 入口未被设置为 `BrowserWindow.webPreferences.preload`。
- preload 构建产物路径不正确。
- context isolation 被关闭或被覆盖。
- 渲染器使用了非 sandbox 环境，导致预加载行为变化。

建议检查：

1. 主进程创建窗口时 `preload` 路径指向构建后的 `../preload/index.js`。
2. 构建产物目录是否存在该 JS。
3. `contextIsolation`、`sandbox`、`nodeIntegration` 是否符合安全基线。

**章节来源**
- [apps/desktop/src/main/index.ts:90-120](file://apps/desktop/src/main/index.ts#L90-L120)
- [apps/desktop/src/preload/index.ts:1-24](file://apps/desktop/src/preload/index.ts#L1-L24)

### 调用 `window.riccon` 报错或返回错误对象
可能原因：

- 主进程返回了规范化错误，而不是 JavaScript 异常。
- 渲染进程调用了一个尚未暴露的 IPC 通道。
- 传入参数不符合契约类型。

建议检查：

- 返回值可能是 `IRerror` 形式，渲染层应区分成功数据与错误对象。
- 确认 `bridge.ts` 中对应 `RicconBridge` 方法确实存在。
- 对照 `@riccon/shared` 中的 IPC 契约类型，确保请求字段正确。

**章节来源**
- [apps/desktop/src/preload/bridge.ts:1-193](file://apps/desktop/src/preload/bridge.ts#L1-L193)

### 崩溃日志未产生
可能原因：

- 应用正常退出，未触发全局异常或拒绝。
- 日志写入被权限限制。
- `userDataDir` 不存在或不可写。

建议检查：

- 使用 `app.getPath('userData')` 确认日志目录。
- 查看 `logs` 下是否有主进程异常文件。
- 模拟 `uncaughtException` 或 `unhandledRejection` 验证写入逻辑。

**章节来源**
- [apps/desktop/src/main/index.ts:121-170](file://apps/desktop/src/main/index.ts#L121-L170)

### 单实例行为异常
可能原因：

- `requestSingleInstanceLock` 返回失败，应用提前退出。
- `second-instance` 中没有聚焦主窗口。
- 窗口已被销毁但未清理引用。

建议检查：

- 第一次实例是否正常进入 `whenReady().then(bootstrap)`。
- 第二个实例是否触发 `focusMainWindow()`。
- 关闭窗口后 `mainWindow` 引用是否正确清空。

**章节来源**
- [apps/desktop/src/main/index.ts:350-441](file://apps/desktop/src/main/index.ts#L350-L441)

## 结论
`apps/desktop` 采用清晰的 Electron 三段式结构：主进程负责系统控制和业务内核协调，预加载层暴露最小白名单类型接口，渲染器专注 UI 并仅消费 `window.riccon`。构建阶段由 `electron-vite` 区分 main、preload、renderer，打包阶段由 `electron-builder` 处理安装包、asar、extra resources 与签名。主进程的启动链路从 CSP、崩溃日志、设置与引擎控制开始，逐步注册 IPC、广播初始状态、创建窗口并维护单实例语义。安全边界的关键在于 preload 不暴露底层 IPC，而只在 bridge 白名单内转发请求和事件。遇到构建问题时，应优先检查 ESM SDK externalize、asarUnpack、dev-server 端口以及签名环境变量是否与实际分发场景一致。