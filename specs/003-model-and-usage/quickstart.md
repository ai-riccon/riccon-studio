# Quickstart — 003 模型配置与用量

> 验证本特性的可运行场景。详细契约见 [contracts/ipc-contract.md](./contracts/ipc-contract.md)，实体见 [data-model.md](./data-model.md)。

## 前置条件

- Node ≥22、npm；仓库根 `npm install` 已完成；内置引擎 2.4.3 已就位（001 机制）。
- 隔离环境变量（E2E/手工并行时）：`XDG_STATE_HOME`/`XDG_CONFIG_HOME` 指向临时目录；`RICCON_ENGINE_PORT` 指定独立端口。
- 网络：手工验证 OAuth 需第三方账号；E2E 不依赖网络（mock provider）。

## 命令验证

```bash
# L0 静态
npm run typecheck && npm run lint

# L1 单元（shared/desktop）
npm run test:unit

# L2 集成（IPC 契约 / models gateway / oauth 状态机 / 真实引擎桥接）
npm run test:integration

# L4 构建 + 打包 smoke + 启动探针（真实 Electron 启动由 L5 E2E 覆盖）
npm run build -w @riccon/desktop && npx electron-builder --dir

# L5 E2E（真实 Electron + 真实引擎；含 003 场景与 001/002 回归）
npm run test:e2e
```

## 手工验证路径（约 10 分钟）

1. **Provider 四态**：启动应用 → 设置 → 模型。期望：mock/本地 provider 显示「免认证」；需要认证的 provider 显示「需认证」；已禁用的显示「已禁用」且不可操作。
2. **Key 凭证**：对需认证 provider 输入测试 Key → 保存。期望：状态变为「已连接」，其模型变为可选；凭证行出现（label 脱敏，无密钥值）；删除后回到「需认证」。
3. **默认模型**：在模型列表选择默认模型 → 重启应用 → 设置中仍为默认。期望：重启保持。
4. **新会话默认模型**：新建会话。期望：Composer 与头部显示默认模型；发送消息成功（mock provider 下可见流式回复）。
5. **无会话临时选择**：在无会话状态下于 Composer 改选另一模型 → 新建会话。期望：新会话使用临时选择；默认设置未变。
6. **会话内切换**：会话中切换模型/Agent。期望：头部与 Composer 同步；消息流出现「已切换模型至 X」细线提示；后续消息按新选择执行；生成中切换被禁用并提示。
7. **用量**：发送消息后观察右栏用量卡与消息底部小字。期望：cost（$0.0000 精度）与 tokens 分项随生成更新；重开会话后数值与累计一致。
8. **快照兜底**：断网/杀引擎再恢复（002 场景复用）。期望：用量、模型/Agent 徽标、切换提示与引擎状态一致，无回退。

## E2E 场景（`e2e/us8-models-usage.spec.ts`）

- 设置页签四态与禁用只读（截图）
- credential 新增/激活/删除（真实引擎 + 隔离 XDG + 无害 Key；断言脱敏）
- 默认模型持久化（重启）
- 无会话临时选择 → 创建参数生效
- 会话切换（头部/Composer/系统提示/后续消息；生成中禁用）
- 用量卡与消息级用量（mock provider 流式后数值增长；快照一致）
- 三档窗口截图（1280/1024/960）与 UX 状态覆盖

## 证据落点

- 批次报告：`.sdd/state/batches/003-model-and-usage/`
- 验收证据：`.sdd/features/003-model-and-usage/acceptance/`（矩阵/截图/UX 评审）
- 终局：`converge-report.md`、`l3-evidence.md`、`process-audit.md`
