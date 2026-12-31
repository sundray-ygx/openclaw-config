# Hermes 模型配置清单

> 最后更新：2026-09-02
> 维护者：小群
> 说明：Coding Plan 套餐内可用的精选模型列表，移除了旧版/重复版本

---

## 默认模型

- **doubao-seed-2-0-pro-260215**（Volcengine / 火山引擎）
- Provider: `custom:volcengine`
- 切换命令：`/model doubao-seed-2-0-pro-260215`

---

## Volcengine（火山引擎）— 8 个精选模型

计费方式：Coding Plan 季度套餐，无速率限制，稳定。

### Tier 1 · 主力模型（5 个）

| 模型 ID | 系列 | 定位 | 特点 | 典型场景 |
|---------|------|------|------|----------|
| **doubao-seed-2-0-pro-260215** | 豆包 Seed 2.0 | ⭐ 默认主力 | 综合能力均衡，中文好，稳定 | 日常对话、代码、分析、通用任务 |
| **doubao-seed-2-1-turbo-260628** | 豆包 Seed 2.1 | 高速主力 | 最新版，速度更快 | 追求速度的日常任务 |
| **deepseek-v4-pro-ga-260813** | DeepSeek V4 | 强推理 | 推理能力强，数学/逻辑好 | 复杂推理、数学题、逻辑分析 |
| **deepseek-v4-flash-ga-260731** | DeepSeek V4 | 高速推理 | 快且性价比高，英文输出偏多 | 快速任务、大吞吐量、摘要分类 |
| **glm-5-2-260617** | GLM 5.2 | GLM 旗舰 | 智谱最新旗舰能力 | 体验智谱最新能力、对比测试 |

### Tier 2 · 特色模型（3 个）

| 模型 ID | 系列 | 定位 | 特点 | 典型场景 |
|---------|------|------|------|----------|
| **kimi-k2-thinking-251104** | Kimi K2 | 长文本推理 | 超长上下文 + 深度推理 | 长文档分析、研报解读、复杂推演 |
| **doubao-seed-2-0-code-preview-260215** | 豆包 Seed 2.0 | 代码专用 | 代码优化版 | 代码生成、Review、重构 |
| **doubao-seed-2-0-lite-260428** | 豆包 Seed 2.0 | 轻量快速 | 小模型，响应快 | 简单问答、分类、摘要、格式化 |

---

## ZAI / GLM（智谱）— 自动发现 10 个，推荐 Top 3

计费方式：Coding Plan 套餐。

> 模型名带小数点（`glm-5.3`），切换时用 `zai/glm-5.3` 格式。

| 模型 ID | 定位 | 特点 | 典型场景 |
|---------|------|------|----------|
| **glm-5.3** | 🆕 ZAI 旗舰 | 智谱最新旗舰，推理强 | 复杂任务、深度分析 |
| **glm-5.3-flash** | 🆕 ZAI 高速 | 5.3 flash 版，更快 | 快速任务、高吞吐 |
| **glm-5.2** | ZAI 次旗舰 | GLM 5.2，稳定 | 次选旗舰 |

其他 7 个（glm-5.1 / glm-5-turbo / glm-5 / glm-4.7 / glm-4.6 / glm-4.5 / glm-4.5-air）保留在自动发现列表中，按需选用。

---

## Fallback 链（当前配置）

主模型不可用时自动按顺序降级：

1. `volcengine/deepseek-v4-flash-260425`
2. `volcengine/deepseek-v4-pro-260425`
3. `volcengine/kimi-k2-250905`
4. `zai/glm-5`

> ⚠️ TODO：fallback 里的 v4-flash-260425 / v4-pro-260425 / kimi-k2-250905 已从主力列表移除（有 GA 新版替代），后续可考虑更新为 GA 版。

---

## 快速切换速查

```bash
# 切换模型（会话内）
/model doubao-seed-2-1-turbo-260628
/model deepseek-v4-pro-ga-260813
/model zai/glm-5.3

# 查看当前模型
/model
```

---

## 注意事项

1. **DeepSeek V4 Flash 默认英文输出** — cron 或需要中文输出的场景，prompt 顶部必须加「全部中文输出」指令
2. **doubao-seed-2-1-pro 不在 Coding Plan** — 404 错误，只有 turbo 版在套餐内
3. **Volcengine 130 个全量模型** — 我们只选了聊天模型，embedding/图像/视频/3D 模型未加入
4. **配置备份** — 精简前备份在 `~/.hermes/backups/config.yaml.before-model-cleanup.*`
