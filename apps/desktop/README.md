# Riccon Studio Desktop（apps/desktop）

Electron 桌面壳 + opencode 引擎全生命周期管理（001-desktop-shell）。主进程负责单实例、
窗口、引擎定位/启动/恢复、设置持久化（safeStorage 凭证）、引擎更新与客户端更新；
renderer 仅通过 preload 白名单桥 `window.riccon` 通信（NFR-002）。

## 前置条件

- Node.js ≥ 22.12（Electron 45 工具链要求），npm ≥ 10
- Windows 10/11 x64 为当前交付基线；macOS/Linux 构建目标已配置（投产需签名/公证，见下）
- 引擎二进制：`resources/engine/<platform>/opencode(.exe)`（构建期注入，**不入库**）

## 常用命令（仓库根执行）

```bash
npm ci                                  # 安装 workspace 依赖
npm run dev -w apps/desktop             # 开发运行（Electron + Vite）
npm run build -w apps/desktop           # 三进程构建（out/main、out/preload、out/renderer）
npm run typecheck                       # L0（含测试 tsconfig）
npm run lint                            # L0
npm run test:unit -w apps/desktop       # L1 单元（Vitest）
npm run test:integration -w apps/desktop# L2 集成（真实引擎/mock 清单，需引擎二进制）
npm run test:e2e -w apps/desktop        # L5 E2E（Playwright + 真实 Electron/引擎）
```

## 引擎二进制获取（离线可构建）

```bash
# 从 GitHub Releases（或 --source npm 平台包）下载并校验 SHA256 后注入 resources/engine/<platform>/
node scripts/fetch-engine.mjs --version 2.4.3 --platform win32-x64 \
  --sha256 <64位hex> [--source github|npm] [--dry-run]

# 本地自检（不联网）：URL 计划/SHA256/解包/注入/NOTICE 全链路
node scripts/fetch-engine.mjs --self-test
```

- 版本须满足 SDK 兼容窗口（`@opencode/client` 2.4.x ↔ 引擎 2.4.x，ADR-003）。
- 脚本生成 `NOTICE-opencode.md`（版本/来源/SHA256/MIT 版权声明）——**NOTICE 入库**，二进制不入库。
- 离线构建：预先将对应平台二进制放入 `resources/engine/<platform>/` 并提交 NOTICE；构建过程不再联网。
- Linux 变体（baseline/musl）在投产出包时按运行时判定（research R1 deferred）。

## 打包

```bash
npm run build -w apps/desktop
cd apps/desktop
npx electron-builder --win --dir          # 免安装目录产物（dist/win-unpacked）
npx electron-builder --win                # NSIS 安装包
node ../../scripts/pack-smoke.mjs         # L4 打包 smoke（--dir 模式：构建 + 启动探针 + 残留断言）
node ../../scripts/pack-smoke.mjs --nsis  # L4 NSIS smoke：构建安装包 → 静默安装 → 启动探针 → 静默卸载
```

- 引擎经 `extraResources` 注入 `resources/engine/`（运行时 `process.resourcesPath/engine/<platform>/`）。
- `dist/` 不入库。
- **macOS 投产**：需 Apple Developer ID 签名 + 公证（CI 注入 `CSC_LINK`/`CSC_KEY_PASSWORD`、
  `APPLE_ID`/`APPLE_APP_SPECIFIC_PASSWORD`/`APPLE_TEAM_ID`）；未签名 dmg 仅内测。
- **Windows 内测**：未签名包触发 SmartScreen 提示，投产前签名。

## 官方更新源配置（RICCON_UPDATE_URL）

- 客户端更新（electron-updater）：official 通道默认使用构建期 `app-update.yml`；
  设置环境变量 `RICCON_UPDATE_URL=<基础URL>` 可覆盖为运行时 generic feed。
- 引擎更新清单（official 通道）：清单地址为 `<RICCON_UPDATE_URL>/opencode/manifest.json`。
- 未配置时检查返回可读提示「官方更新源未配置（管理员可配置 RICCON_UPDATE_URL）」，不发起网络请求。
- 例：`RICCON_UPDATE_URL=https://updates.example.com/`（HTML/清单镜像目录按上文规范布局）。

## 引擎更新磁盘空间预检

引擎更新安装前检查 userData 所在磁盘可用空间，**要求 ≥ 2GB**（更新包体积未在清单声明，
按典型包体与解包/N-1 预留取固定阈值）；不足时拒绝安装并给出「清理磁盘后重试」提示，旧版本不受影响。

## 企业镜像双产物规范（更新通道）

企业内网镜像需同时托管两类产物（research R4）：

1. **客户端更新（electron-updater generic）**：`latest.yml` 等通道文件 + 安装包/差分包。
   客户端在 `update.channel=mirror` 时以 `update.sourceUrl` 作为 generic feed。
2. **引擎更新（自建静态清单 + SHA256）**：`manifest.json` + 引擎 zip。示例：

```json
{
  "channel": "stable",
  "engine": {
    "versions": [
      {
        "version": "2.4.8",
        "platform": "win32-x64",
        "url": "https://mirror.example.com/opencode/opencode-windows-x64-2.4.8.zip",
        "sha256": "<64位hex>",
        "compatMin": "2.4.0",
        "compatMax": "2.4.9",
        "notes": "更新说明"
      }
    ]
  }
}
```

- 清单与下载均强制 HTTPS；localhost 的 http 例外仅用于测试（E2E/mock）。
- 引擎更新采用版本化目录 + activeVersion 切换（不替换运行中二进制）；N-1 保留可回滚。

## 许可与 NOTICE

- opencode 引擎为 MIT 许可（npm registry 元数据），随安装包分发时保留版权与许可声明。
- 每次引擎下载/更新生成/保留 `NOTICE-opencode.md`；企业镜像同步分发时请一并保留。

## E2E 前置

- 先执行 `npm run build -w apps/desktop`（E2E 启动 out/ 产物）。
- Electron 二进制首次运行由 npm postinstall/惰性下载（网络不可达时配置 `ELECTRON_MIRROR`）。
- 用例隔离：独立临时 userData + `XDG_STATE_HOME` + 随机 `RICCON_ENGINE_PORT`；结束后断言
  本仓库引擎进程为 0（不影响用户已安装的 opencode 实例）。
- 开发者本机若已有 opencode 服务占用默认端口，E2E 不受影响（使用随机端口）。

## 目录速览

- `src/main`：单实例/窗口、engine（locate/lifecycle/version/external）、updater、settings、ipc
- `src/preload`：contextBridge 类型化桥（仅共享契约通道）
- `src/renderer`：app-shell + settings（引擎/更新/隐私/关于）
- `e2e`：Playwright 套件与隔离 fixtures（含 mock 更新服务器）
- `tests/integration`：真实引擎/更新通道集成测试
