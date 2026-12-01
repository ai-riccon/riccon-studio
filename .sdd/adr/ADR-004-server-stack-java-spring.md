# ADR-004 · 企业服务端：Java 21 + Spring Boot 模块化单体

- **状态**：接受
- **日期**：2026-12-01
- **决策者**：用户（grilling Q3 确认）

## 背景

P2 企业服务端需实现：认证与 Token 生命周期、RBAC、模型网关（OpenAI 兼容、流式、限流、用量）、审计、云实例管理、P3 知识库适配。备选：Java/Spring Boot vs Node/TS。

## 决策

采用 **Java 21 + Spring Boot 4.1 模块化单体**（模块：identity/rbac/modelgateway/admin/workspace/audit/knowledge/shared），MySQL 8.4 + Flyway，Redis 限流计数，ArchUnit 强制模块边界，Docker Compose 交付。

理由：团队已交付 riccon-projects（同栈 7 特性，含认证、权限矩阵、审计、AES-GCM 凭据加密、Testcontainers 测试与 Compose 部署），可直接复用工程模式与测试资产；企业安全/限流/审计在 Spring 生态成熟；与客户端不必同语言，契约由 OpenAPI 保证。

## 后果

- 需要维护 OpenAPI 生成与 TS 类型同步流程。
- 模块边界由 ArchUnit 测试强制（批次与终局必跑）。
- 网关流式代理用 WebFlux/WebClient，需专项集成测试（流式 + usage 解析 + 限流时序）。
