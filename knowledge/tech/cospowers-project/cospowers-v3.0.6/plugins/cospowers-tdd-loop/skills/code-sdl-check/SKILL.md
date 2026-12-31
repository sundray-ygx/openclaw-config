---
name: code-sdl-check
description: SDL 安全只读检查。默认检查当前修改的代码，也支持显式全仓扫描；输出脱敏的结构化报告，绝不修改代码或外部系统。
user-invocable: false
---

# code-sdl-check

只发现和验证安全风险，不修复代码。默认 `scope.mode=incremental`；只有调用方明确指定 `scope.mode=full` 时扫描整个仓库。增量模式不得自行扩大范围。

## 输入

接受项目根目录以及可选的 `sourceIdentity`、冻结 scope、威胁模型和 JSON 输出路径。scope 的 mode 为 `incremental` 或 `full`，增量模式携带 `included` 文件列表，全量模式的 `included` 为空；两种模式均保留传入的 `excludedRoots`。编排调用只消费路径和标量。

## 检查流程

scope 可携带 `excludedRoots` 绝对目录列表；增量与全量模式均不得扫描这些目录及其子文件，向检查命令传递对应的排除或源码范围参数。

1. 读取项目指令、工作树状态、语言与框架、信任边界、认证授权入口、数据流、依赖清单、部署配置和现有安全策略。不得覆盖用户已有改动。
2. 优先运行项目已配置且已安装的 SAST、依赖审计和 secret scanner。不得静默安装工具、访问未授权服务、更新依赖或 lockfile；需要网络、凭据或外部扫描时先取得调用方授权，否则记录限制。
3. 增量模式只审查 `scope.included` 及其直接安全上下文；全量模式覆盖全仓源码。至少检查输入验证与注入、路径/文件处理、认证与授权、会话与令牌、密码学与随机数、敏感数据、反序列化、SSRF、命令执行、竞态、资源耗尽、错误泄露和不安全默认值。按实际语言与威胁模型裁剪，不制造无关清单项。
4. 检查直接与传递依赖风险，记录 advisory 来源、受影响版本、可达性和锁定版本。数据库不可用或离线数据过期时明确写入 `limitations`。
5. 检查凭据和敏感信息时只记录指纹、类型与位置；任何报告、日志或会话输出都不得复制完整 secret。
6. 对候选项做可达性和误报复核。只有能给出代码路径、规则、CWE/advisory 或扫描证据的项才进入 findings；推测写入 `limitations`。

## 报告契约

指定输出路径时，以临时文件加原子重命名写入 JSON：

```json
{
  "schemaVersion": "1",
  "kind": "sdl-check",
  "status": "completed",
  "sourceRoot": "/absolute/project",
  "sourceIdentity": "sha256:...",
  "scope": {"mode": "incremental", "included": ["src/a.ts"], "excluded": []},
  "tools": [{"name": "scanner", "command": "...", "status": "completed", "exitCode": 1, "evidencePath": "..."}],
  "findings": [{"id": "sdl:cwe-89:path:line", "severity": "high", "confidence": "high", "cwe": "CWE-89", "path": "src/a.ts", "line": 1, "message": "...", "reachability": "reachable", "evidence": "...", "remediation": "..."}],
  "limitations": []
}
```

- `status=completed` 允许 findings 非空；扫描器用非零码表示发现风险时不得误判为技术故障。
- 关键源码、依赖或 secret 检查无法执行时使用 `technical_failed`，并保留已取得的证据；不得以空 findings 伪装成功。
- `sourceIdentity` 必须代表实际受检源码，且排除 `.git`、`.cospowers`、扫描缓存和报告产物。

最后只返回报告路径和按严重度统计的摘要，不泄露敏感值，不修改任何文件或外部状态。
