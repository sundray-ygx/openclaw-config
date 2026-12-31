---
name: code-lint-fix
description: 修复代码规范问题。用于修复 lint、格式、类型或静态规范错误，或由 cos-code-review 调用以消费 code-lint-check 报告、修复其中全部可复现 findings，并执行针对性复查和结构化报告。
user-invocable: false
---

# code-lint-fix

只修复可复现的代码规范 finding，保持功能行为和公共契约不变。

## 输入与新鲜度

接受项目根、冻结 scope、`code-lint-check` JSON 报告路径以及可选输出路径。没有报告或报告的 `sourceIdentity` 已过期时，先 spawn 独立 agent 并加载 skill:`code-lint-check`，传入同一 scope 生成当前源码报告；不得盲用过期行号、扩大范围或依赖口头摘要。

本 Skill 派发检查或复查子 agent 时，必须使用 `Agent(subagent_type="general-purpose", run_in_background=false)`；`run_in_background=false` 为必填参数，不得省略。阻塞等待子 agent 完成并校验报告后再继续。

## 修复流程

1. 读取项目指令和调用前工作树，区分用户已有改动与本次修复；绝不回滚、覆盖或顺手整理无关代码。
2. 逐条复现 finding。先使用项目已配置的安全 autofix，再以最小补丁修复剩余项。不得安装工具、降低规则、添加 blanket ignore、扩大排除范围、删除测试或用类型逃逸掩盖问题。
3. 把同一根因产生的重复 finding 合并处理，但为每个原始 ID 保留对应关系。可能改变行为、公共 API、数据格式或依赖版本的“规范修复”必须停止并返回 `waiting_user`。
4. 运行受影响模块测试和原检查命令。随后按原 scope 执行只读规范复查；只有该 scope 的报告 findings 为空才能标记完成。
5. 若修复产生新 finding，继续最小修复；若 finding 集合不再减少，停止并报告剩余项，不得声称全部修复。

## 报告契约

指定输出路径时原子写入：

```json
{
  "schemaVersion": "1",
  "kind": "lint-fix",
  "status": "completed",
  "sourceRoot": "/absolute/project",
  "sourceIdentityBefore": "sha256:...",
  "sourceIdentityAfter": "sha256:...",
  "inputReportPath": "/absolute/lint-check.json",
  "inputReportDigest": "sha256:...",
  "changedFiles": ["src/a.ts"],
  "fixedFindingIds": ["lint:rule:path:line"],
  "remainingFindings": [],
  "verification": [{"command": "...", "status": "passed", "evidencePath": "..."}],
  "limitations": []
}
```

- `completed` 要求所有输入 finding 已解决、全量复查为空且验证命令已完成。
- 需要语义决策时使用 `waiting_user`；工具或环境故障使用 `technical_failed`。两者都必须列出 remaining findings。
- 未修改源码时保持原 identity；修改后按调用方既有内容摘要规则重新计算，并排除报告、缓存和构建产物。

最后只返回报告路径、变更文件与剩余数量摘要。
