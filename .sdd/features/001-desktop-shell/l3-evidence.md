# 终局全量回归证据（L3 + L5 + L4）：001-desktop-shell

- 分支：`001-desktop-shell`
- **L3 执行 HEAD（交付 HEAD）**：`0c73deb86ef532e35c727f126a70f107954a89c9`（代码 HEAD `011b5ca` + 验收证据/状态提交；R2 Converged 后先提交 acceptance 证据，再在本 HEAD 执行终局）
- 执行窗口：2026-12-02T00:59:31+08:00 → 2026-12-02T01:03:46+08:00（L0 复跑至 01:04）
- 执行人：spec-auditor（sessionId 9cfd7de9-4a6d-5689-a412-0b3837973cc7）
- 原始输出：`.sdd/features/001-desktop-shell/l3-raw/{l0,unit,integration,e2e,pack-dir,pack-nsis}.txt`（全部入库）

## 1. 命令与结果

| 档位 | 命令 | 结果 | 耗时 | 原始输出 |
|---|---|---|---|---|
| L0 | `npm run typecheck` + `npm run lint` | PASS（exit 0/0） | 秒级 | l3-raw/l0.txt |
| L3（L1 全量） | `npm run test:unit` | **179 / 179 passed（19 files）** | 1.33s | l3-raw/unit.txt |
| L3（L2 全量） | `npm run test:integration` | **13 passed / 1 skipped（5 files，14 用例）** | 17.50s | l3-raw/integration.txt |
| L5（E2E 全量） | `npm run test:e2e` | **13 / 13 passed** | 34.5s | l3-raw/e2e.txt |
| L4（打包 --dir） | `node scripts/pack-smoke.mjs` | **PASS**（win-unpacked 672.1MB；引擎 2.4.3 就绪；无残留） | ~60s | l3-raw/pack-dir.txt |
| L4（打包 --nsis） | `node scripts/pack-smoke.mjs --nsis` | **PASS**（installer 225.4MB；静默安装→引擎 2.4.3 就绪→静默卸载→无残留） | ~90s | l3-raw/pack-nsis.txt |

### 原始输出摘录

unit（l3-raw/unit.txt）：
```text
Test Files  19 passed (19)
     Tests  179 passed (179)
  Duration  1.33s
```

integration（l3-raw/integration.txt）：
```text
✓ engine-update.test.ts (3)  ✓ engine-lifecycle.test.ts (2 tests | 1 skipped)
✓ update-restart.test.ts (1) ✓ external-server.test.ts (4)  ✓ ipc-contract.test.ts (4)
Test Files  5 passed (5)
     Tests  13 passed | 1 skipped (14)
  Duration  17.50s
```
> skip 说明：`engine lifecycle integration (skipped)` 是「二进制缺失时」的守护 describe（`describe.skipIf(hasEngineBinary)`）；本机二进制存在，故该守护用例 1 条被跳过，真实引擎用例正常执行并通过。非失败、非伪造。

e2e（l3-raw/e2e.txt）：
```text
Running 13 tests using 1 worker
[SC-001] cold-start elapsed ...: 859 ms
ok 1 场景1：首启 ≤3s（SC-001）        ok 2 场景2：单实例 10/10（SC-004）
ok 3 场景3：杀引擎恢复（SC-002）        ok 4 场景4：缺二进制错误卡（Edge）
ok 5 场景5：更新检查/不可装标记          ok 6 场景6：安装后自动重启+回滚（T037）
ok 7 场景7：SHA256 不符拒绝             ok 8 场景8：外部 server 连通/灰置（T038）
ok 9 资源清理：repo 引擎=0              ok 10 T036：菜单关于打开关于页签
ok 11 场景9：更新禁用 0 请求             ok 12 场景10：隐私默认 false/持久化
ok 13 资源清理：repo 引擎=0
13 passed (34.5s)
```

pack --dir（l3-raw/pack-dir.txt）：
```text
[pack-smoke] 打包产物引擎就绪：version = 2.4.3 | url = http://127.0.0.1:14315
[pack-smoke] 产物尺寸：win-unpacked = 672.1 MB | exe = 238.8 MB | engine = 266.0 MB
[pack-smoke] PASS：--dir 打包启动探针通过，临时目录已清理，无残留进程
```

pack --nsis（l3-raw/pack-nsis.txt）：
```text
[pack-smoke] 安装包 = ...\riccon-studio-0.1.0-setup.exe | size = 225.4 MB
[pack-smoke] NSIS 安装版引擎就绪：version = 2.4.3 | url = http://127.0.0.1:19336
[pack-smoke] 静默卸载： Uninstall riccon-studio.exe
[pack-smoke] 产物尺寸：NSIS installer = 225.4 MB | 引擎版本 = 2.4.3
[pack-smoke] PASS：--nsis 安装/启动/卸载探针通过，无残留进程
```

## 2. flake / 复跑结论

- 终局执行全部一次通过，无一次性失败，无需 flake 复跑判定。
- 审计过程中仅出现审计脚本/选择器与截图时机问题（非产品/非 flake），已在取证脚本内修正；不影响本证据。

## 3. 资源清理

- 本仓库引擎进程：**0**（`resources/engine` 命令行匹配）
- 打包产物进程：**0**（pack-smoke 自身断言 + CIM 复核）
- 本仓库 Electron 进程：**0**
- 系统 opencode 进程总计：**6**（= 用户既有 opencode 桌面应用基线 6，未误杀；审计期间 6→6）
- 临时 userData/XDG/NSIS 安装目录/打包临时目录：已清理；无容器/卷；`dist/`、`test-results/`、`playwright-report/` 为 gitignore 产物未入库

## 4. 证据有效性说明

- L3/L5/L4 均在 HEAD `0c73deb86ef532e35c727f126a70f107954a89c9` 执行一次；此前 acceptance 证据已提交（该 HEAD 含代码 `011b5ca`，无待提交产品/测试/构建变更）。
- 本文件与 converge-report 的后续提交仅新增 `.sdd/` 证据/报告（docs-only），不改产品/测试/构建文件，按规则不使 L3 证据失效。
- 门③复用条件：本文件数字与 `l3-raw/` 原始输出一致；其后 HEAD 仅增加证据/状态提交。
