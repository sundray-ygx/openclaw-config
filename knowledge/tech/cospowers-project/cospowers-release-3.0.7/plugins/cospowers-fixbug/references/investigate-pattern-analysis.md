# 模式分析（详细步骤）

> `cos-bug-investigate` 阶段「模式分析」步骤的详细内容。

## KB 模块路由（可降级）

在找同类正常代码前，先用项目知识库定位 bug 涉及的模块和上下游调用链。这是本插件体系的 KB 路由入口。

**输入**：根因调查 5W1H 中的 Where 维度（涉及模块）+ TD 描述中的模块/接口/错误码关键词（TD 驱动）或用户描述中的关键词（非 TD 驱动）。

**知识库选择与查询协议见 [`knowledge-base-discovery.md`](knowledge-base-discovery.md)**（按 `kb.skill` → 环境 `cosknow:kb-search` → `kb.localPath` → `.cosknow/repos/` → `doc/kb/` 顺序选择入口；不硬编码具体 skill 名）。

**查询动作**（接口以所选入口为准，不预设命令名）：

1. **模块文档定位**：把模块名/接口/错误码关键词作为自然语言问题查询（走 `cosknow:kb-search` 时形如 `/cosknow:kb-search <关键词> 模块职责与所属服务`），定位 bug 涉及的模块文档。
2. **模块详情查询**：对定位到的模块继续问职责、对外 API 接口、依赖关系。
3. **上下游调用链推断**：若入口提供图谱遍历/最短路径能力（`cosknow:kb-search` 的本地图谱在 `<projectRoot>/.cosknow/repos/graphify-out/graph.json`），用它推断上游调用方（谁调我）+ 下游被调方（我调谁）；否则读模块文档的依赖段落推断。
4. **跨模块 bug 扩展**：如果 bug 涉及跨模块交互，对相关模块重复上述查询。

> 不要假设存在 `search-content` / `module-detail` / `graph-calls` / `graph-flow` / `list-products` / `graph.db` 这类命令——那是旧产品知识库工具的词汇，`cosknow:kb-search` 不认这些名字。

**产物**：
- TD 驱动：写入 `{fixbugRoot}/{TD号}/internal/kb-routing.md`，记录模块定位结论、上下游调用链、相关模块文档摘要
- 非 TD 驱动：追加到 Troubleshooting Report 的"Investigation Process"章节

**可降级路径**（统一见 `knowledge-base-discovery.md` 的「降级到代码探索」）：
- 知识库 skill 不可用（Skill tool 调用失败 / 无产品知识库）→ 降级到 Grep + Glob，记录降级原因
- 无产品知识库（查询返回空、无命中）→ 同上降级
- 本地图谱文件 `.cosknow/repos/graphify-out/graph.json` 不存在 → 跳过图谱遍历，只用文档查询
- 查询调用超时或失败 → 降级到 Grep + Glob，不阻塞主流程

**降级后与「找同类正常代码」的关系**：知识库降级时，**KB 模块路由跳过**，直接进入「找同类正常代码」——该步本身就是 Grep + Glob + Read 操作，会在找同类代码时自然完成模块定位。降级记录写入 kb-routing.md（TD 驱动）或 Troubleshooting Report（非 TD 驱动）的"Investigation Process"章节。

**KB 输出消费协议**（主 agent 必做，防止上下文淹没 + 防止轻信自报）：完整 5 条见 `knowledge-base-discovery.md` 的「消费协议」，核心为：源码验证必做、超长输出先摘要、根因候选须交叉印证、结构化字段优先、复用崩溃栈帧定位表。

**关键**：KB 路由不是必须的——它是模式分析的精度增强器。即使降级到 grep，模式分析的后续步骤（找同类正常代码、对比差异）仍正常执行。

## 找同类正常代码

1. **找同类正常代码** —— 在同一代码库定位相似的正常代码（基于 KB 模块路由的模块定位，缩小搜索范围）
2. **完整读参考实现** —— 完整读参考实现，不跳过
3. **识别差异** —— 列出每个差异，再小也要列
4. **理解依赖** —— 还依赖哪些组件、设置、配置、环境？

## Read 后建议 Snip

读完本文件后，如主对话上下文已较大，可对本次 Read 工具调用做 Snip（保留模式分析关键步骤摘要 + 文件路径），把 KB 路由详细流程移出主上下文。
