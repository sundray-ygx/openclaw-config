---
name: kb-status
description: 查看知识库当前状态
args: []
---

# 查看知识库状态

调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" status `` 获取知识库当前状态，并以可读方式展示给用户。

展示信息包括：
- 代码仓与知识仓的映射关系
- 知识仓同步状态（远端是否有更新）
- KB 节点树（节点数、synced/stale/error 分布）
- Graphify 图谱状态（ready/building/stale/missing/failed）
- 本地缓存位置
