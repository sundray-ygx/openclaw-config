# Hermes 模型配置（方案 A）

**更新时间：** 2026-06-17
**方案类型：** 纯 Coding Plan（稳定优先）

---

## 配置概览

### 默认模型
```
模型：doubao-seed-2-0-pro-260215
Provider：volcengine
计费：Coding Plan（季度套餐）
```

### Fallback 链
```
1. volcengine/deepseek-v4-flash-260425  (快速响应)
2. volcengine/deepseek-v4-pro-260425    (复杂推理)
3. volcengine/kimi-k2-250905           (国产替代)
4. zai/glm-5                            (紧急兜底，有429风险)
```

**特点：** 前3个为 Volcengine Coding Plan，稳定无欠费风险；glm-5 为最后兜底，不推荐作为默认。

---

## 业务场景映射

| 场景 | 推荐模型 | 替代模型 | 计费 |
|------|---------|---------|------|
| **日常对话** | doubao-pro | ds-flash | Coding Plan |
| **代码生成** | doubao-code-preview | ds-flash | Coding Plan |
| **复杂推理** | ds-pro | kimi-thinking | Coding Plan |
| **国产替代** | kimi-k2 | glm-4-7 | Coding Plan |
| **紧急兜底** | glm-5 | - | Coding Plan（有429风险） |

---

## Volcengine Coding Plan 可用模型（11个）

### Doubao Seed 2.0 系列
- doubao-seed-2-0-pro-260215（旗舰）
- doubao-seed-2-0-lite-260428（轻量）
- doubao-seed-2-0-mini-260428（精简）
- doubao-seed-2-0-code-preview-260215（代码推理）

### DeepSeek 系列
- deepseek-v4-pro-260425（主力）
- deepseek-v4-flash-260425（快速）
- deepseek-v3-2-251201（稳定）

### GLM 系列
- glm-4-7-251222

### Kimi 系列
- kimi-k2-250905
- kimi-k2-thinking-251104
- kimi-k2-250711

---

## 模型特性对比

| 模型 | 延迟 | 适用场景 | 稳定性 |
|------|------|---------|--------|
| doubao-pro | ~3000ms | 日常主力 | ✅ 稳定 |
| ds-flash | ~3000ms | 快速响应 | ✅ 稳定 |
| ds-pro | ~3000ms | 复杂推理 | ✅ 稳定 |
| kimi-k2 | ~3000ms | 国产替代 | ✅ 稳定 |
| glm-5 | 440ms（但429） | 紧急兜底 | ⚠️ 不稳定 |

---

## ZAI glm-5 诊断结果

**升级至 Pro 版本后仍然不稳定：**
- 状态：429 Too Many Requests
- 错误：该模型当前访问量过大，请您稍后再试
- 延迟：440ms（但不可用）

**结论：** glm-5 的速率限制是平台级别，不是套餐级别，不适合作为默认模型。

---

## 配置变更历史

| 时间 | 变更内容 |
|------|---------|
| 2026-06-17 | 默认模型从 glm-5 改为 doubao-pro；fallback 链改为纯 Coding Plan；glm-5 保留为兜底 |

---

## 注意事项

1. **GlM-5 429 风险：** 高并发时会触发速率限制，不建议作为默认模型
2. **Coding Plan 优势：** 季度套餐，无欠费风险，费用固定
3. **Fallback 链：** 全程 Coding Plan，稳定性最高
4. **模型切换：** 日常无需手动切换，fallback 链自动处理

---

## 故障排查

### 如果遇到模型不可用：
1. 检查 Coding Plan 套餐是否到期
2. 查看 fallback 链是否正常触发
3. 紧急情况下可临时切换至按量计费（需修改配置）

### 如果 glm-5 频繁 429：
1. 降低调用频率
2. 使用 Volcengine Coding Plan 模型替代
3. 联系 ZAI 官方确认套餐配额