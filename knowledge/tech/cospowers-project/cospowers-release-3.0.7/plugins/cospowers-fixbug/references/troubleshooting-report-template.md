# 排障报告模板（非 TD 驱动模式）

> 由 cospowers-fixbug v{X.Y.Z} 生成于 {YYYY-MM-DD HH:mm:ss}

> 当用户直接描述 bug（无 TD 编号、无 TD 触发词）时使用本模板。TD 驱动模式用 `td-analysis-template.md`。

保存路径：`{fixbugRoot}/_reports/output/YYYY-MM-DD-<issue>-troubleshooting.md`（首行须带插件版本戳，`{X.Y.Z}` 取插件根 `.claude-plugin/plugin.json` 的 `version`）

## 模板内容

```markdown
# 排障报告（Troubleshooting Report）

## 问题摘要
- 故障现象：[一句话总结]
- 影响范围：[哪些操作/用户/功能受影响]
- 持续时间：[从何时起，持续或间歇]
- 故障分类：[Crash/Functional/Performance/Intermittent/Data/Configuration/Integration-E2E/Stability]
- 环境：[哪个环境，运行时版本，拓扑，实例数]

## 5W1H
- What：[现象 vs 预期]
- When：[时间线]
- Where：[环境/服务/模块]
- Who：[受影响用户/范围]
- Why：[近期变更]
- How：[复现步骤]

## 调查过程
- [时间线上的关键调查步骤]
- [已验证假设与结果]
- [已排除方向]

## 根因分析（5-Why）
- Why1：...
- Why2：...
- ...
- Root cause：...

## 关键证据
[必须原样引用 log 文本/API 响应/DB 结果。不要改写。]

## 置信度评估
- 当前置信度：[High/Medium/Low]（[percentage]%）
- 证据项：[列出每项及类型和权重]
- 未验证项：[仍需验证什么]

## 修复建议
1. [具体可执行步骤]
2. ...

## 预防建议
- [未来如何避免类似问题]
```

## Read 后建议 Snip

读完本文件后可对本次 Read 工具调用做 Snip（保留模板路径 + 保存路径），把模板内容移出主上下文。
