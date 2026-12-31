# 文档索引

本目录放**流程标准与设计文档**；各插件的使用手册在插件目录里，不在这儿。

| 目录 | 内容 | 什么时候看 |
| --- | --- | --- |
| [`standards/`](standards) | 各阶段流程标准：用户需求 / 系统需求 / 总体设计 / 模块设计 / 特性设计。阶段怎么跑、产物是什么、质量门怎么判，以这里为准 | 改阶段插件、或想搞清楚某阶段实际行为时 |
| [`overall-design/`](overall-design) | Cospowers v3 的总体设计与详细设计 | 新加入、想先看懂整体架构 |
| [`decompose/`](decompose) | 计划阶段的开发计划（Execute / Evaluate / Repair 优化） | 参与计划阶段改造时 |
| [`superpowers/`](superpowers) | 协作相关设计 spec（如产物根目录自定义） | 涉及产物落盘位置、目录约定时 |
| [`release/`](release/README.md) | 发版手册（节奏、检查清单、CHANGELOG 怎么生成与校对）与公告 / Release Notes 模板 | 发版时 |

## 插件使用文档（在各插件目录里）

- [`plugins/cospowers-master/USER_MANUAL.md`](../plugins/cospowers-master/USER_MANUAL.md) —— 主控流水线：概念、SOP、状态机、失败恢复、配置
- [`plugins/cospowers-tdd-loop/README.md`](../plugins/cospowers-tdd-loop/README.md) —— 编码阶段的 TDD 工作流
- [`plugins/cospowers-tdd-slim/README.md`](../plugins/cospowers-tdd-slim/README.md) —— 轻量编码（tdd-slim）
- [`plugins/cospowers-decompose/README.md`](../plugins/cospowers-decompose/README.md) —— 计划阶段
- [`plugins/cospowers-qianliu-ipd/README.md`](../plugins/cospowers-qianliu-ipd/README.md) —— 千流 IPD 工作项与交付物

## 仓库级文档

- [`../README.md`](../README.md) —— 项目总览、插件清单、快速开始、共建流程
- [`../CHANGELOG.md`](../CHANGELOG.md) —— 各版本面向使用者的变更
- [`../.gitlab/`](../.gitlab) —— MR 模板与议题模板
