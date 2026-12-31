# 模块设计知识发现

按 `<projectRoot>/.cospowers/cospowers.config.json` 的配置 Skill → `cosknow:kb-search` → `kb.localPath` → `.cosknow/repos/` → `doc/kb/` → 跳过选择知识库入口；当kb.localPath为空，则代表知识库路径内联在查询skill中，无需检查知识库路径。Skill 模式使用短生命周期隔离 subagent。

按模块名查询业务领域、上下游、现有 API、数据模型、故障模式、技术债、冻结代码和领域术语。随后探索实际仓库的入口、handler/service/router、schema/migration、错误码和配置。

知识库和历史设计用于解释和定位，代码定义当前实现。`input_mode=overall_design` 时，同一次绑定的 TR3 与存在的 OpenAPI 定义上游目标和约束；`input_mode=evidence` 时，当前 `module-design-scope.md` 的 `source_refs` 定义目标来源，权威顺序为用户本次明确确认、用户目标文档、系统需求正式输出。用户批准的模块方案定义唯一模块设计语义。发现冲突时写入具体设计决策，不得把知识库、历史设计或当前实现自动升级为目标。
