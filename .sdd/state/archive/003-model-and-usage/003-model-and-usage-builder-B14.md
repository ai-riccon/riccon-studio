# 批次报告：003-model-and-usage / builder / B14

- 批次幂等号：003-model-and-usage-B14-d78ab16d（任务描述 sha256 前 8 位）
- 执行会话：接续会话（B13 后经上下文压缩恢复；恢复时按落盘证据盘点：fixture 已改、无提交、tasks T048 未勾）
- 分支：003-model-and-usage ｜ 起始 HEAD：39f4c92 ｜ 结束 HEAD：63b10ce
- 本批任务子集：T048（与 tasks.md 勾选一一对应：是，48/48）
- [X] 跳过语义确认：是（本批外任务未触碰：是）

## 变更与提交
- commit 哈希：63b10ce
- 变更文件清单：
  - `apps/desktop/e2e/fixtures/app.ts`（修改）：新增 `ensureModelsSeed()`（系统临时目录共享 seed 缓存：首次抓取 `https://models.dev/api.json`，≥1MB 校验、7 天 TTL、原子写 meta；失败时回退旧 seed 或网络并告警）；`launchElectronApp` 每用例把 seed 复制到 `<userDataDir>/models-seed.json` 并注入 `OPENCODE_MODELS_PATH` + `OPENCODE_DISABLE_MODELS_FETCH=1`（`extraEnv` 仍可覆盖）；保留 B13 全部 XDG 隔离与清理逻辑。
  - `specs/003-model-and-usage/tasks.md`（修改）：T048 → [X]。
  - `.sdd/state/skill-runs/003-model-and-usage.md`（追加 1 行）。
- 变更统计：+115/-2（fixture+tasks），状态文件另计。

## 验证（档位必须标注）
- 档位：全量 E2E（L5，29 用例，workers=1/retries=0）＋ L0＋冷启动专项（定向 us4/us5）
- L0：`npm run typecheck` → PASS（desktop 3 个 tsconfig + shared）；`npm run lint` → PASS（0 告警/错误）
- 全量 E2E 第 1 轮：`npx playwright test --config e2e/playwright.config.ts` → **29/29 passed（2.8m）**
- 全量 E2E 第 2 轮：同上连续第二轮 → **29/29 passed（2.8m）**（SC-001 冷启动 934ms；us4 10.3s；us5 16.9s；us8 全 8 场景通过）
- 冷启动专项（定向）：us4-permissions 2/2（11.7s、10.3s）；us5-connection 2/2（16.9s、16.9s）
- 新增测试明细：无新增产品测试（本批为 E2E 基座稳定性加固；测试资产即 fixture 自身逻辑，覆盖经全量两轮验证）
- 环境调查（证据）：
  - 引擎二进制含 `models:{url:process.env.OPENCODE_MODELS_URL,file:process.env.OPENCODE_MODELS_PATH,fetch:!y(process.env.OPENCODE_DISABLE_MODELS_FETCH)}`（离线/禁用抓取开关真实存在）。
  - 隔离探测：空 XDG + `OPENCODE_MODELS_PATH=<models.dev api.json>` + `DISABLE_MODELS_FETCH=1` 启动 `serve --service`，SDK `provider.list/integration.list` 在 ~10s 后返回 1 provider + 330 integrations ⇒ seed 格式被引擎接受、全离线可用（此前 4s 为空是注册表解析期）。
  - 首次系统盘排查未发现独立 models JSON 缓存文件；注册表疑似存于 `opencode.db`（含开发者数据，PII 不可作 seed）→ 采用官方源 JSON seed，不入库、不复制用户数据。
- flake 复跑：连续 2 轮全量均 29/29 无波动（B13 的 us4 1419ms/us5 20s 波动未复现）；专项各自额外 2 次通过。
- 残留清理：探针脚本/临时根已删除；共享 seed 缓存 `%TEMP%/riccon-e2e-models-seed/`（6.7MB，7 天 TTL）按设计保留供复跑；引擎进程经既有 teardown 清理（资源清理用例 2/2 通过）。

## skill 执行证据
- 派发路径（简报给定）：MCP（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-02 16:49｜args 摘要：feature=specs/003-model-and-usage；scope=T048；范围/写入禁令与「截图不得提交」显式声明
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（不得以“已加载/已读 SKILL.md”替代真实调用）。说明：压缩前本批曾调用并意图补记，但 skill-runs 无落盘行；恢复后按 R-SKL-01「无记录=未执行」重新真实调用本 Skill 并补记，批次结果以本次调用为准。
- 降级（如有）：无
- skill-runs 记录：`.sdd/state/skill-runs/003-model-and-usage.md` 第 28 行
- hook 检查：`.specify/extensions.yml` 存在，`hooks: {}` → hooks no-op

## 问题与风险
- 未决问题：无
- 规格疑点：无
- 风险：① seed 为 models.dev 抓取时点快照（meta 记录 size/fetchedAt，7 天 TTL）；过期且断网时回退旧快照并告警，属可接受。② 引擎解析 6.7MB 注册表约 10s（服务注册早于注册表加载，既有 waitForModels 语义不受影响）。③ 运行 E2E 重写 002/003 验收截图与 `performance.json`（副作用）：均未暂存/未提交；受自动模式保护未做 `git checkout` 还原，工作区保持 modified 原样，请 lead 后续批次勿误提交。

## 边界自检
- 事实源（.sdd）未修改：是（仅 state 台账） ｜ spec.md 未修改：是 ｜ plan.md 未修改：是 ｜ assessment.md 未修改：不适用 ｜ constitution 未修改：是
- 本批外任务未触碰：是（T001–T047 均保持已完成状态未重做）
- 发现他人在工作区的未提交改动：验收截图 modified 为 E2E 副作用（本批产生）、auditor 未跟踪 `FR-*.png`/`converge-probe.json` 未触碰、未代提交。

## 上下文状态
- 是否紧张/曾被压缩：是（本批执行中发生一次上下文压缩）
- 若是：建议 lead 下一批新开会话并交接（R-SES-04）；本批已完成收尾，无未落盘工作。
