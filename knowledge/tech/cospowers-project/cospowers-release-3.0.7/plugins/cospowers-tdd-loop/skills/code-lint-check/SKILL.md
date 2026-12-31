---
name: code-lint-check
description: 代码规范只读检查。默认检查当前修改的代码，也支持显式全仓扫描；自动识别项目语言与现有配置，运行只读检查并输出结构化报告，绝不修改代码。
user-invocable: false
---

# code-lint-check

只检查代码规范，不修复代码。默认 `scope.mode=incremental`；只有调用方明确指定 `scope.mode=full` 时扫描整个仓库。增量模式不得自行扩大范围。

## 输入

接受项目根目录以及可选的 `sourceIdentity`、冻结 scope 和 JSON 输出路径。scope 的 mode 为 `incremental` 或 `full`，增量模式携带 `included` 文件列表，全量模式的 `included` 为空；两种模式均保留传入的 `excludedRoots`。编排调用必须只接收路径和标量，不接收上游整理后的 findings 正文。

## 检查流程

scope 可携带 `excludedRoots` 绝对目录列表；增量与全量模式均不得扫描这些目录及其子文件，向检查命令传递对应的排除或源码范围参数。

1. 读取项目级指令、当前工作树状态、语言清单、包管理器、构建文件、lint/format/type-check 配置和 CI 命令。保留并报告调用前已有的改动。
2. 以项目已有命令和配置为最高优先级。仅使用已安装工具；不得安装依赖、生成配置、更新 lockfile、启用 `--fix`，也不得改写源码、测试或规则。
3. 增量模式只对 `scope.included` 及其所属模块运行支持路径过滤的只读检查；全量模式对每个一等源码模块执行完整检查。典型工具包括 ESLint/Biome/Prettier/TypeScript、Ruff/Flake8/Pylint/Black/Mypy、gofmt/go vet/staticcheck、rustfmt/Clippy、Checkstyle/SpotBugs/PMD、clang-format/clang-tidy/cppcheck、dotnet analyzers、RuboCop、PHP_CodeSniffer/PHPStan 和 SwiftLint；只选择项目实际采用且可用的工具。
4. 使用工具的 no-cache 或临时输出选项，避免在源码树留下缓存。退出码表示“发现问题”时记录 findings，不把它误报为技术故障。
5. 补充人工静态审查，覆盖项目规范中未由工具实现的命名、错误处理、边界、重复代码和可维护性约束。不得把个人偏好当成规则。
6. 规范化、去重并排序所有 finding。每条必须能由文件位置、规则或命令证据复现；无法复现的猜测只写入 `limitations`。

## 报告契约

指定输出路径时，以临时文件加原子重命名写入 JSON：

```json
{
  "schemaVersion": "1",
  "kind": "lint-check",
  "status": "completed",
  "sourceRoot": "/absolute/project",
  "sourceIdentity": "sha256:...",
  "scope": {"mode": "incremental", "included": ["src/a.ts"], "excluded": []},
  "tools": [{"name": "eslint", "command": "...", "status": "completed", "exitCode": 1, "evidencePath": "..."}],
  "findings": [{"id": "lint:rule:path:line", "rule": "rule", "severity": "error", "path": "src/a.ts", "line": 1, "column": 1, "message": "...", "evidence": "...", "autofixable": false}],
  "limitations": []
}
```

- `status=completed` 表示检查完整执行，允许 `findings` 非空。
- 工具缺失但仍能完整覆盖的情况写入 `limitations`；关键语言无法检查、命令损坏或报告无法生成时使用 `technical_failed`，不得伪造空 findings。
- `sourceIdentity` 必须代表实际受检源码；若调用方提供 identity，先验证当前源码未偏离。报告和缓存目录不得参与 identity。

最后只返回报告路径和数量摘要，不修改任何文件。
