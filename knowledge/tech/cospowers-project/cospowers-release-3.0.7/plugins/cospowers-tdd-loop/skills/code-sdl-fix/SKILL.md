---
name: code-sdl-fix
description: 修复 SDL 安全风险。用于修复代码、依赖或敏感信息风险，或由 cos-code-review 调用以消费 code-sdl-check 报告、在当前源码上复现并修复全部风险，然后执行安全复查、回归验证和结构化报告。
user-invocable: false
---

# code-sdl-fix

只修复已验证的安全 finding，以最小、可测试的补丁消除根因。

## 输入与新鲜度

接受项目根、冻结 scope、`code-sdl-check` JSON 报告路径以及可选输出路径。没有报告或其 `sourceIdentity` 与当前源码不一致时，先 spawn 独立 agent并加载 skill:`code-sdl-check`，传入同一 scope 生成当前报告。即使 identity 一致，也要在修改前逐条复现可达性，不得扩大扫描范围。

本 Skill 派发检查或复查子 agent 时，必须使用 `Agent(subagent_type="general-purpose", run_in_background=false)`；`run_in_background=false` 为必填参数，不得省略。阻塞等待子 agent 完成并校验报告后再继续。

## 修复流程

1. 读取项目安全策略、测试与工作树，保护用户已有改动。按严重度、可达性和依赖关系排序，但必须处理报告中的全部可复现风险。
2. 修复根因并增加最小安全回归测试。不得通过关闭扫描器、添加 blanket suppression、放宽认证授权、弱化密码学、吞掉错误或仅删除证据来“解决”风险。
3. 依赖修复优先采用当前兼容范围内的最小安全版本，并保留 lockfile 一致性。需要联网、重大版本升级或外部 advisory 数据时遵守调用方授权边界。
4. 对泄露凭据只在代码中删除并阻止再次提交；撤销、轮换或修改外部系统需要额外授权，未完成时返回 `waiting_user`，不得宣称风险已完全消除。
5. 认证、授权、加密、协议、数据库迁移或公共 API 的语义选择不明确时停止请求决定。可安全修复的其他 finding 继续完成。
6. 运行安全回归、受影响测试和对应 scanner，再按原 scope 做 SDL 复查。只有该 scope 的 findings 为空才可标记完成；无进展时停止并保留证据。

## 报告契约

指定输出路径时原子写入：

```json
{
  "schemaVersion": "1",
  "kind": "sdl-fix",
  "status": "completed",
  "sourceRoot": "/absolute/project",
  "sourceIdentityBefore": "sha256:...",
  "sourceIdentityAfter": "sha256:...",
  "inputReportPath": "/absolute/sdl-check.json",
  "inputReportDigest": "sha256:...",
  "changedFiles": ["src/a.ts"],
  "fixedFindingIds": ["sdl:cwe-89:path:line"],
  "remainingFindings": [],
  "verification": [{"command": "...", "status": "passed", "evidencePath": "..."}],
  "limitations": []
}
```

- `completed` 要求报告中的风险已解决、全量复查为空且验证完成。
- 需要业务决定、凭据轮换或额外授权时使用 `waiting_user`；工具/环境故障使用 `technical_failed`。
- 不得把“未发现”表述为绝对安全；保留工具、数据源、排除目录和扫描盲区。

最后只返回报告路径、变更文件、风险等级与剩余数量摘要，不输出 secret。
