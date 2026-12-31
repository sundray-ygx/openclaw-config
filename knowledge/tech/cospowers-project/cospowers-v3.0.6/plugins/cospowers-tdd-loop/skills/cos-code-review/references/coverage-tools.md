# 单元测试覆盖率工具选择

只在 `cos-code-review` 的最终源码稳定后读取本文件。优先使用仓库已经声明的 coverage 脚本、配置和 CI 命令；下表仅作为已安装工具的回退路线，禁止为了生成报告而修改源码、测试、构建配置、依赖清单或 lockfile。

## 选择顺序

1. 按 monorepo workspace、模块或构建文件识别所有一等源码模块；跳过 vendored、generated、fixture 和第三方代码，并在报告中列出排除项。
2. 优先运行 `coverage`、`test:coverage` 等项目脚本及现有 CI coverage 命令。
3. 没有项目命令时，仅选择已经安装且无需改配置的语言工具。若工具缺失，标记该模块 `unavailable`，不得静默安装。
4. 每个模块只执行一次单元测试覆盖率。保存原始输出、机器报告路径、命令、退出码、测试通过/失败数，以及 line/branch/function 的 covered、total 和 percent（工具能提供什么就记录什么）。
5. 测试失败与低覆盖率分开报告。不要自动补测试，不要把覆盖率阈值改低，也不要把不兼容口径强行聚合。

## 语言映射

| 项目/语言 | 首选回退工具 | 典型命令或产物 |
|---|---|---|
| JavaScript / TypeScript | Jest、Vitest 或项目 runner | 已有 test script 加 coverage 选项；JSON/LCOV |
| Python | pytest-cov、coverage.py | `python -m pytest --cov ...`；coverage JSON/XML |
| Go | Go cover | `go test ./... -coverprofile=<artifact>`，再用 `go tool cover -func` |
| Rust | cargo-llvm-cov、tarpaulin | 使用已安装的 cargo 子命令输出 JSON/LCOV |
| Java / Kotlin | JaCoCo、Kover | 仅运行已配置的 Maven/Gradle coverage task |
| .NET | coverlet / XPlat Code Coverage | 运行已配置的 `dotnet test` coverage collector |
| C / C++ | gcov/lcov、llvm-cov | 仅使用已有 coverage build/CTest target 和编译插桩 |
| Swift | SwiftPM coverage | `swift test --enable-code-coverage` 并引用其 codecov 产物 |
| Ruby | SimpleCov | 仅在项目已配置 SimpleCov 时运行现有测试命令 |
| PHP | PHPUnit coverage | 仅在 Xdebug/PCOV 和项目配置已就绪时输出 Clover/XML |

## 输出契约

`coverage.json` 至少包含：

```json
{
  "schemaVersion": "1",
  "kind": "unit-test-coverage",
  "status": "completed",
  "sourceRoot": "/absolute/project",
  "sourceIdentity": "sha256:...",
  "modules": [{
    "name": "module-a",
    "language": "go",
    "status": "completed",
    "command": "go test ./... -coverprofile=...",
    "exitCode": 0,
    "tests": {"passed": 1, "failed": 0, "skipped": 0},
    "metrics": {"lines": {"covered": 8, "total": 10, "percent": 80}},
    "artifacts": ["/absolute/coverage.out"],
    "limitations": []
  }],
  "limitations": []
}
```

顶层 `status` 可为 `completed`、`partial` 或 `unavailable`。只在拥有相同覆盖对象和计数口径时提供 aggregate；否则在 `coverage.md` 中并列展示各模块结果。
