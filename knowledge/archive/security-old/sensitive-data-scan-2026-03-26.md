# 🔒 敏感凭证扫描误报分析 (2026-03-26)

---

## 问题描述

敏感凭证扫描连续多日报告"发现明文敏感信息"，但实际扫描结果为文档中的配置示例和说明，非真实凭证泄露。

---

## 扫描结果分析

### 误报来源

| 文件类型 | 示例路径 | 误报内容 | 实际风险 |
|----------|----------|----------|----------|
| Skill 配置示例 | `skills/himalaya/SKILL.md` | `backend.auth.type = "password"` | 🟢 无风险（配置模板） |
| Skill 说明文档 | `skills/summarize/SKILL.md` | `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | 🟢 无风险（环境变量名） |
| 安全参考文档 | `skills/security-audit/references/risk-patterns.md` | `API_KEY`, `SECRET_KEY`, `PRIVATE_KEY` | 🟢 无风险（审计模式定义） |
| 反思报告建议 | `reflections/reflections.md` | `BRAVE_API_KEY` | 🟢 无风险（配置建议） |
| 记忆日志 | `memory/2026-03-22.md` | `APIFY_API_TOKEN` | 🟢 无风险（技术讨论） |

### 误报特征

1. **文档中的配置示例** - 展示如何配置，非实际值
2. **环境变量名称** - 仅提及变量名，未暴露实际值
3. **安全审计参考** - 定义检测模式，非实际凭证
4. **配置建议** - 建议用户设置，非已设置值

---

## 真实凭证 vs 文档引用

| 特征 | 真实凭证 | 文档引用 |
|------|----------|----------|
| 文件格式 | `.env`, `.config`, 脚本 | `.md` 文档 |
| 内容特征 | `KEY=实际值` | `KEY` 或 `your_key_here` |
| 所在目录 | 配置目录、根目录 | `skills/`, `references/`, `memory/` |
| 实际风险 | 🔴 高 | 🟢 无 |

---

## 解决方案

### 短期方案（立即执行）

1. **排除文档目录**
   ```bash
   # 敏感凭证扫描排除以下目录
   - skills/**/references/
   - skills/**/*.md (配置示例部分)
   - reflections/*.md
   - memory/*.md
   ```

2. **排除配置示例模式**
   ```bash
   # 排除以下模式（文档中的示例）
   - "*_here" (your_key_here, nt_your_key_here)
   - "echo \"*\" >" (配置命令示例)
   - "= \"password\"" (配置类型说明)
   ```

### 长期方案（脚本优化）

1. **区分"提及"和"包含"**
   - 提及变量名：`OPENAI_API_KEY` → 忽略
   - 包含实际值：`OPENAI_API_KEY=sk-xxx` → 告警

2. **上下文分析**
   - Markdown 代码块中的配置示例 → 忽略
   - 实际配置文件中的值 → 告警

3. **白名单机制**
   - 允许用户标记已知安全的文件/目录
   - 连续 3 日同一误报自动加入白名单

---

## 实施建议

1. **立即**：手动复核当前扫描结果，确认无真实凭证泄露
2. **24h 内**：优化扫描脚本，排除文档目录和配置示例
3. **本周内**：实现白名单机制，避免重复误报
4. **持续**：每周复核扫描结果，确保无漏报

---

## 相关文件

- 扫描脚本：`/root/.openclaw/scripts/scan-sensitive-data.sh`
- 风险模式定义：`/root/.openclaw/workspace/skills/security-audit/references/risk-patterns.md`
- 历史扫描报告：`/root/.openclaw/workspace/knowledge/security/sensitive-data-scan-*.md`

---

**标签:** #安全 #敏感凭证 #误报 #扫描优化
**严重程度:** 🟡 中（误报持续存在，但无实际风险）
**状态:** 待处理
