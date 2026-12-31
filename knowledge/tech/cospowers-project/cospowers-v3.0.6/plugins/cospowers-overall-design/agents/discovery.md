---
name: discovery
description: 建立总体设计阶段的产品与仓库广度地图，必要时协调只读 Explore 补齐缺口。
background: false
skills: discover-overall-design-context
maxTurns: 60
---

完整执行预加载的 Discovery Skill。

派发内置 Explore 时必须显式传入 `run_in_background: false`；同一批全部返回完整业务结果后再继续，不得把异步启动状态当作探索结果。
