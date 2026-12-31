# cospowers → Hermes 迁移路线图

> **版本**：2026-05-18 | 3 期迁移，总预估 ~10 人天

---

## 迁移策略

**核心原则**：先路由后质量，先简单后复杂。

- 第一期建立核心工作流骨架（路由 + 计划 + 执行）
- 第二期补齐质量保障（评估器 + TDD + 合规检查）
- 第三期完善知识库和扩展机制

---

## 第一期：核心路由 + 基础执行（~2 周 / 40h）

### 目标

在 Hermes 中实现 cospowers 的核心工作流：从用户意图到代码提交的最短路径。

### 交付物

| # | 交付物 | 工作量 | 说明 |
|---|--------|--------|------|
| 1.1 | `brainstorming` Skill | 2h | 中央路由器，11步流程直接迁移 |
| 1.2 | AGENTS.md 集成 | 2h | 将 using-spec-developer 的行为规则合并到 AGENTS.md |
| 1.3 | `writing-plans` Skill | 3h | 计划编写，Skill Discovery 改为 skills_list() |
| 1.4 | `executing-plans` Skill | 3h | 内联执行，TodoWrite → todo 工具 |
| 1.5 | `spec-commit` Skill | 8h | 最复杂：git 操作终端化 + 保护分支脚本 + 14段message |
| 1.6 | `systematic-debugging` Skill | 1h | 直接迁移 |
| 1.7 | `verification-before-completion` Skill | 1h | 直接迁移 |
| 1.8 | 集成测试 | 8h | 端到端：创新路线 + 排障路线 |
| 1.9 | 文档 | 4h | 迁移后的使用指南 |
| | **合计** | **32h** | |

### 依赖关系

```
1.2 (AGENTS.md) → 1.1 (brainstorming)
1.1 (brainstorming) → 1.3 (writing-plans)
1.3 (writing-plans) → 1.4 (executing-plans)
1.4 (executing-plans) → 1.5 (spec-commit)
1.4 → 1.7 (verification)
1.1 → 1.6 (debugging)
全部 → 1.8 (测试)
```

### 验收标准

- [ ] 在 Hermes 中说出需求，brainstorming 自动路由到正确路线
- [ ] 创新路线：brainstorming → writing-plans → executing-plans → spec-commit 全链路通过
- [ ] 排障路线：brainstorming → systematic-debugging → TDD → commit 全链路通过
- [ ] spec-commit 正确执行保护分支检测和14段 message

---

## 第二期：质量门控 + 执行引擎（~3 周 / 60h）

### 目标

补齐增量路线所需的质量评估器和高级执行模式。

### 交付物

| # | 交付物 | 工作量 | 说明 |
|---|--------|--------|------|
| 2.1 | `requirement-analysis` Skill | 2h | 直接迁移 |
| 2.2 | `system-requirement-analysis` Skill | 2h | 直接迁移 |
| 2.3 | `design-spec` Skill | 2h | 直接迁移 |
| 2.4 | `subsystem-design-spec` Skill | 2h | 直接迁移 |
| 2.5 | `aireq-evaluator` Skill | 4h | delegate_task 派发，评分逻辑内嵌 |
| 2.6 | `sysreq-evaluator` Skill | 4h | 同上（75条规则，最大） |
| 2.7 | `sysdesign-evaluator` Skill | 3h | M1-M6 + 12 SYS- 内置项 |
| 2.8 | `subsystem-evaluator` Skill | 3h | M1/M4/M5/M6 + 9 SUB- + FMEA |
| 2.9 | `doc-quality-evaluator` Skill | 2h | 5类跨文档一致性 |
| 2.10 | `subagent-driven-development` Skill | 6h | delegate_task 替代 Agent 工具 |
| 2.11 | `test-driven-development` Skill | 1h | 直接迁移 |
| 2.12 | `test-code-generator` Skill | 1h | 直接迁移 |
| 2.13 | `code-compliance-check` Skill | 4h | lint + 缓存链 |
| 2.14 | `requesting-code-review` Skill | 2h | delegate_task 派 code-reviewer |
| 2.15 | 集成测试 | 12h | 增量路线A/B 全链路 + 子Agent执行 |
| 2.16 | 文档 | 4h | 质量门控使用指南 |
| | **合计** | **54h** | |

### 依赖关系

```
第一期完成 → 第二期全部
2.1 → 2.2 → 2.3 → 2.4 → 2.10
2.5 → 2.6（上游依赖）
2.3 → 2.7, 2.4 → 2.8, 2.4 → 2.9
2.10 → 2.11, 2.12, 2.13, 2.14
全部 → 2.15
```

### 验收标准

- [ ] 增量路线A全链路：brainstorming → requirement-analysis → sysreq → design → subsystem → plans → execute → commit
- [ ] 增量路线B全链路：跳过 requirement-analysis，其余同上
- [ ] 5 个 evaluator 正确执行评分和红线判定
- [ ] subagent-driven-development 正确派发和门控
- [ ] code-compliance-check 缓存链正常工作

---

## 第三期：知识库 + 扩展机制（~2 周 / 40h）

### 目标

补齐知识库集成、会话管理、扩展点机制。

### 交付物

| # | 交付物 | 工作量 | 说明 |
|---|--------|--------|------|
| 3.1 | `session-context` 替代方案 | 8h | AGENTS.md 行为规则 + memory 工具 + cronjob |
| 3.2 | `evo-knowledge-wheel` Skill | 4h | web/terminal 调 API + 本地降级 |
| 3.3 | `daedalus-knowledge` Skill | 3h | terminal(curl) 调 API |
| 3.4 | `env-conflict-checker` Skill | 3h | skills_list() 替代 system prompt 扫描 |
| 3.5 | `cospowers-configure` 替代 | 4h | config.json → config.yaml 适配 |
| 3.6 | 扩展点简化方案 | 6h | 为 Hermes 设计简化版扩展机制 |
| 3.7 | 辅助 Skill（mcp-builder/writing-skills/generate-ipd-story） | 2h | 直接迁移 |
| 3.8 | 集成测试 | 4h | 知识库降级 + 扩展点切换 |
| 3.9 | 文档 | 2h | 扩展机制 + 迁移完成报告 |
| | **合计** | **36h** | |

### 依赖关系

```
第一期 + 第二期完成 → 第三期全部
3.1 独立（会话管理改造）
3.2 + 3.3 独立（知识库）
3.4 + 3.5 + 3.6 独立（扩展机制）
3.7 独立（辅助工具）
全部 → 3.8
```

### 验收标准

- [ ] 知识库可达时远程搜索正常
- [ ] 知识库不可达时自动降级到本地
- [ ] 会话恢复：新会话启动时 AI 主动读取 memory 恢复上下文
- [ ] 扩展点：替换规范目录后 code-compliance-check 使用新规范

---

## 风险与缓解

| 风险 | 概率 | 影响 | 缓解措施 |
|------|------|------|---------|
| evaluator 评分不准确 | 高 | 中 | 编写基准测试用例，对比 Claude Code 原版评分 |
| 无 Hook 导致流程断裂 | 中 | 高 | AGENTS.md 强约束 + 示范会话训练 |
| spec-commit 复杂度 | 中 | 高 | 分阶段实现：先基本 commit → 再保护分支 → 再 MR |
| 子Agent 上下文丢失 | 低 | 中 | delegate_task 的 goal/context 写完整 |
| 配置体系不兼容 | 中 | 低 | 放弃 config.json，用 Hermes 原生方式 |

---

## 总投入预估

| 期数 | 工时 | 日历时间 | 依赖 |
|------|------|---------|------|
| 第一期 | 32h | ~2 周 | 无 |
| 第二期 | 54h | ~3 周 | 第一期完成 |
| 第三期 | 36h | ~2 周 | 第一二期完成 |
| **合计** | **122h** | **~7 周** | |

122h ≈ **15 人天**（按 8h/天计），比初始预估的 77h 多出 ~45h，主要因为：
- 集成测试时间（24h）
- 文档编写（10h）
- session-context 和扩展机制的重新设计（14h）

---

## 迁移优先级建议

如果资源有限，建议只做第一期：

**第一期完成后即可获得**：
- ✅ 创新路线全链路（快速开发）
- ✅ 排障路线全链路（Bug 修复）
- ✅ 规范化提交（spec-commit）
- ❌ 增量路线（需第二期）
- ❌ 质量门控（需第二期）
- ❌ 知识库（需第三期）

对于个人开发者和小团队，第一期已覆盖 80% 的日常使用场景。
