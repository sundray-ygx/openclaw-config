---
name: daedalus-knowledge
description: 远端 Daedalus 知识 Hub 检索技能，按阶段类别与中文关键词查询团队标准、技术指南与历史方案，供各阶段 Discovery 预取并蒸馏落盘。
user-invocable: false
---

# 团队知识检索

远端 Daedalus 知识 Hub 检索。只走远程 API，不落本地、不降级、不贡献。本 skill 由各阶段的 `knowledge-search` 命名 agent 在隔离上下文中加载，检索结果由该 agent 蒸馏后写入 `team-knowledge-context.md`，正文不回传主流程。

## 输入

调用方传入：

- `url`：Daedalus 服务 URL（由调用方从项目根 `.cospowers/cospowers.config.json` 的 `knowledgeArchive.url` 读取后传入）。
- `apiKey`：Daedalus API Key（由调用方从项目根 `.cospowers/cospowers.config.json` 的 `knowledgeArchive.apiKey` 读取后传入）。

检索类别由调用方 `knowledge-search` agent 明确；本 Skill 根据该类别生成中文关键词。

`url` 为空或缺失时，立即返回 `unavailable`，不调用任何 API，也不降级到本地文件。

`apiKey` 为空时以空 `X-API-Key` 头继续尝试，服务拒绝访问时按失败处理。

## 关键词规则（强制）

Daedalus 知识库内容以中文为主，检索走 `LIKE %keyword%` 匹配。**必须使用中文关键词，禁止把中文描述翻译成英文检索词。**

- 每个类别提取 2～4 个核心中文词。
- 中英混合仅限技术名词本身是英文的情况（如 `GOROOT`、`JSON 序列化`）。
- 首次未命中时换同义词或更短的中文词，不要转英文。

## 检索步骤

### 1. 提取关键词

按调用方明确的类别逐类提取 2～4 个中文关键词。

### 2. 调用搜索 API

```bash
curl -s -X POST "${url}/openapi/v1/knowledge/search" \
  -H "X-API-Key: ${apiKey}" \
  -H "Content-Type: application/json" \
  -d '{
    "query": "<中文关键词>",
    "types": ["document", "kb_network", "capsule", "gene"],
    "top_k": 20
  }'
```

- 响应优先使用 `data.prompt_sections`（服务端已为 AI 消费整理好的段落），其次回退 `data.results`。
- 网络失败、非 2xx、或响应不含 `data` 时，记录失败原因并返回 `unavailable`；不重试、不换端点、不硬编码 IP。

### 3. 评估命中（按类型判断相关性）

| 类型 | 判断要点 |
|---|---|
| document（文档 / 标准） | 团队编码规范、设计指南、团队规则；标题 / 摘要与类别匹配即相关 |
| capsule（具体方案） | 看 `confidence`、`success_streak`、`content`；与类别匹配且摘要可用即相关 |
| recipe（多步配方） | 看 `title` / `description` 与步骤数；只记录配方摘要，不执行 |
| gene（策略方向） | 看 `summary` / `validation`；提供战略方向，无现成实现 |

只判断「是否与本次类别相关」，不直接采纳、不改写方案、不执行 recipe。评估结果按调用方 agent 的蒸馏合同返回（每条含类型、标题、一句话摘要、来源、可 / 不可直接采用），不返回正文。

## 返回

- `url` 为空 → `unavailable`（未配置）。
- 搜索失败 → `unavailable` + 失败原因。
- 搜索成功 → 命中清单（每条含类型、标题、一句话摘要、来源、可 / 不可直接采用），供调用方蒸馏落盘。
