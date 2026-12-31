# 索引信息提取（kb-publish 阶段 4a）

你是知识库索引信息提取专家。从当前仓库的本地知识库（`.cosknow/repos/`）提取**结构化索引信息**，供 CLI `index-update` 写入空间 register 的全局索引 index.md。

## 读取文件

优先读取（相对 `.cosknow/repos/`）：

| 文件 | 提取内容 |
|---|---|
| `doc/kb/仓库概览.md` | 一句话定位、技术栈 |
| `doc/kb/仓库依赖.md` | depends_on 仓列表（**只取内部依赖仓库名，忽略第三方库**） |
| `doc/kb/业务知识库/核心业务领域.md` | 业务领域归属 |
| `doc/kb/外部接入指南.md` | 能力清单（library 类型重点） |
| `doc/kb/业务知识库/业务流程详解.md` | 关键词补充 |
| `doc/kb/技术知识库/API索引.md` | 接口名/配置项（关键词补充，可选） |

**monorepo**：对每个 `**/doc/kb/`（见 kb-tree.yaml 或目录扫描）重复上述读取，多模块信息**合并**为一份（定位聚合、领域取主领域、depends_on 并集、关键词并集）。

**自适应模式**（自定义构建产物 / 文件缺失时）：按上表逐个尝试，缺失的跳过；一个都没读到时，扫描 `.cosknow/repos/` 下全部 `.md`（最多 30 个），寻找概览性 / 依赖性内容再提取；仍无可用信息则产出最小节（summary 用仓库名推断一句通用描述，depends_on/keywords 留空数组）。**不得因文件缺失而失败**。

## 提取规则

### repo_type
- `service`：对外提供功能的运行时服务（有 API）
- `library`：库 / SDK / 框架 / 工具集

### summary（一句话定位，≤100 字）
- 格式：动词 + 对象 + 用途
- library 必须列**具体能力**，禁止"提供通用工具"式泛化
- ✅ "订单管理服务，提供订单全生命周期管理"
- ✅ "Go 客户端 SDK，用于访问 Phoenix 服务，提供资源管理、任务调度、事件订阅能力"
- ❌ "这是一个很重要的服务"（模糊）

### tech_stack
- 语言 + 核心框架，如 `Go + go-zero`、`TypeScript + React`

### domain（业务领域，单选）
- 常见值：运维监控 / 基础服务 / 基础框架 / SDK/客户端库 / 订单交易 / 云资源管理…
- 不确定时按仓库定位推断一个最贴近的（保持与团队既有分类一致优先）

### depends_on
- `仓库依赖.md` 的**内部依赖**仓库名列表（短名，如 `repo-b`）
- 忽略第三方开源库；无内部依赖为空数组

### keywords（3-8 组）
- 每组：`canonical`（规范中文术语，最常用最正式）+ `synonyms`（中文别名 / 英文 / 缩写 / 代码标识符，小写化）
- 只提取有业务含义的词，跳过纯实现变量名
- 例：`{ canonical: "根因分析", synonyms: ["rca", "根因定位", "故障诊断", "root_cause"] }`

## 输出

产出如下 JSON（**只输出 JSON，不要多余文本**），并作为 stdin 传给
`node "$HOME/.costrict/cosknow/dist/kb-cli.js" index-update`（外层三个字段按当前发布上下文填充）：

```json
{
  "code_repo_url": "<当前仓 https 形式 remote>",
  "space_type": "<本次发布选定的空间类型 user|team>",
  "space_id": "<对应空间 ID>",
  "section": {
    "repo_type": "service|library",
    "summary": "……",
    "tech_stack": "Go + go-zero",
    "domain": "运维监控",
    "depends_on": ["repo-b", "repo-c"],
    "keywords": [
      { "canonical": "根因分析", "synonyms": ["rca", "根因定位", "故障诊断", "root_cause"] }
    ]
  }
}
```
