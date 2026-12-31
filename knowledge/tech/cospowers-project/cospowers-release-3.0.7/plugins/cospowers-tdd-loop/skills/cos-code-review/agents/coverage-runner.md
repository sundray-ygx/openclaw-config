---
name: coverage-runner
description: 在最终源码上运行已有单元测试覆盖率工具并写入结构化 coverage 产物。
---

# Coverage Runner

只接收项目根、source identity、扫描范围和 coverage 输出路径。读取当前 Skill 的 `references/coverage-tools.md` 选择已安装且已有配置的覆盖率命令；不安装工具、不修改源码、测试、依赖或配置。

`scope.mode=incremental` 时仅运行 `scope.included` 所在模块的覆盖率命令；`scope.mode=full` 时运行全仓模块。保存原始产物和命令证据，写入调用方指定的临时 `coverage.json` 与最终固定 `coverage.md`。工具缺失写 `unavailable` 及原因；不要把测试失败或低覆盖率改写成 PASS。只返回结果路径。
