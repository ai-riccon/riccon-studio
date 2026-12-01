# ADR-007 · RAGFlow 集成：HTTP API 服务端适配 + MCP 检索

- **状态**：接受
- **日期**：2026-12-01
- **决策者**：用户（grilling Q14 修正确认）

## 背景

P3 需集成开源版 RAGFlow 作为企业知识库。可选：MCP 直连 RAGFlow / 服务端代理 RAGFlow API / 自定义插件。

## 决策

组合方案（用户口径）：

1. **RAGFlow HTTP API 集成在企业服务端**：服务端 knowledge 模块封装 RAGFlow HTTP API（知识库创建、文档上传、解析触发、删除、检索），RAGFlow 为唯一知识库引擎，不重复造轮子。
2. **检索经 MCP 暴露**：企业服务端提供 MCP server（本地/远程类型依 opencode MCP 能力）向 opencode 暴露知识库检索工具；客户端不实现检索逻辑。
3. **客户端提供知识库入口**：知识库管理入口在管理后台，客户端展示知识库状态与检索来源引用。

## 后果

- P3 启动时需核查 RAGFlow 官方 HTTP API 版本兼容与 MCP 形态（服务端自建 MCP 网关或官方 MCP）。
- 企业服务端新增 knowledge 模块与 MCP 端点；鉴权复用身份层。
- 客户端 P3 改动面小（入口 + 引用展示），符合薄业务层定位。
