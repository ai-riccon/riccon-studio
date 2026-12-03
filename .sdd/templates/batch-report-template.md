# 批次报告模板（spec-builder → spec-lead）

> 路径：`.sdd/state/batches/<feature>/<feature>-builder-B<n>.md`（每条派发批次一份；提交入库）
> 硬规则：报告先落盘、后返回消息；返回消息只含 ≤10 行摘要 + 本文件路径。摘要不是证据，本文件是证据。
> **PII（v2.1.9）**：引用本机路径/SKILL.md/临时目录时用 `~` 或相对路径，不写用户名/home/真实邮箱；公开仓库 + PII = 阻断（repo-audit）。
> **表格（v2.1.11）**：skill-runs 与批次报告内的 `|` 必须写 `\|` 或改用 `/`；skill-runs 数据行保持 6/8 列，禁止未转义管道。
> **PII 模式（v2.1.11）**：引用 home 检测模式用 `<home>`/转义写法，不写原始 `C:\Users\` 前缀；真实路径仍须脱敏。

```
# 批次报告：<feature> / builder / B<n>

- 批次幂等号：<feature>-B<n>-<简报哈希前8位>
- 执行会话：sessionId <id>（新开/接续：<依据>）
- 分支：<branch> ｜ 起始 HEAD：<sha> ｜ 结束 HEAD：<sha>
- 本批任务子集：T0xx, T0xy, …（与 tasks.md 勾选一一对应：是/否）
- [X] 跳过语义确认：是（本批外任务未触碰：是）

## 变更与提交
- commit 哈希：<sha(s)>
- 变更文件清单：
  - <path>（新增/修改/删除）
- 变更统计：+N/-M，文件 K 个

## 验证（档位必须标注）
- 档位：定向（选择集：<列出测试类/文件>）｜全量
- L1：命令 <cmd> → <passed>/<total>
- L2：命令 <cmd> → <passed>/<total>（选择集来源：.sdd/testing-standards.md 闭包映射 / 简报指定 / 补选依据：…）
- L4（如适用）：<无头加载/启动探针> → <结果>
- 新增测试明细：<文件:用例数>
- flake 复跑：<无 / 现象 + 复跑次数 + 结论>
- 残留清理：<容器/卷/临时文件已清理：是/否（说明）>

## skill 执行证据
- 派发路径（简报给定）：MCP / AgentSubagent（`dispatch_path`）
- 执行的 skill：speckit-implement / speckit-bug-fix
- Skill 工具调用：**是/否**（`skill_invoked=yes|no`）｜调用时间：<ts>｜args 摘要：<feature/scope>
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具` / `degraded(<原因>)` / 无（未调用时不得记通道）
- 每批重新调用确认：是（不得以“已加载/已读 SKILL.md”替代真实调用）
- 降级（如有）：<宿主故障原文 + SKILL.md 路径；无故障不得降级>
- skill-runs 记录：.sdd/state/skill-runs/&lt;feature&gt;.md 第 N 行
- hook 检查：hooks no-op / 已执行 <hook>

## 问题与风险
- 未决问题：<无 / 列表>
- 规格疑点：<无 / 描述 + 文件行号>
- 风险：<无 / 描述>

## 边界自检
- 事实源（.sdd）未修改：是 ｜ spec.md 未修改：是 ｜ plan.md 未修改：是 ｜ assessment.md 未修改：是/不适用 ｜ constitution 未修改：是
- 本批外任务未触碰：是
- 发现他人在工作区的未提交改动：<无 / 说明（未代提交）>

## 上下文状态
- 是否紧张/曾被压缩：否 / 是（说明）
- 若是：建议 lead 下一批新开会话并交接（R-SES-04；state-lint 会核对轮换）
```
