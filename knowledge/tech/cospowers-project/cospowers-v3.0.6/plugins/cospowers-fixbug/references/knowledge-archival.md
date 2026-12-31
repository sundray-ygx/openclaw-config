# Knowledge Archival（排障完成后的知识归档）

**执行顺序**：修复阶段 Commit → 闭环阶段 Closure Summary（生成 bug-closure.md + 对话输出）→ 用户确认"已复制" → Knowledge Archival。

修复 commit 完成后（且非 `--no-commit` 模式），扫描本次排障的可复用知识并向用户确认是否归档到团队知识 Hub（`daedalus-knowledge`）。

## 归档前查重（贡献前检索）

`knowledgeArchive.url` 非空时，归档前先做**贡献前查重**——确认团队 Hub 是否已有相同经验可复用或合并，避免重复归档：

- 委派命名 Agent **`cospowers-fixbug:knowledge-search`**（fixbug 专属，非其他插件），传入绝对 `projectRoot` 与 `stageRoot`，只发送"执行一次贡献前查重检索。"，不夹带本次修复正文。
- 返回 `completed` 时读取 `<stageRoot>/internal/team-knowledge-context.md` 作为去重参考，命中的同类经验在归档时合并或标注差异。
- 返回 `unavailable`（`url` 为空或检索失败）时跳过查重，直接进入归档扫描。
- `url` 为空或缺失时**不调用**该 Agent，也不复用旧文件。

> **禁止借用其他插件的知识检索 Agent**（如 `cospowers-overall-design:knowledge-search`、`cospowers-micro-design:knowledge-search`、`cospowers-system-requirements:knowledge-search`）：它们的 stage 目录各自写死（如 `3-overall-design`），在 fixbug SOP 下会把 `team-knowledge-context.md` 写进与本次无关的 `docs/<其他阶段>/internal/` 目录，凭空污染产物树。fixbug 的知识检索只允许 `cospowers-fixbug:knowledge-search`——它把目标目录作为显式参数接收，不自行拼路径。

## 归档候选扫描规则

扫描本次排障过程中产生的可复用知识，识别以下类型：

| 类型 | 触发条件 | 示例 |
|------|---------|------|
| **根因模式** | 根因属于通用模式（非项目特异性），下次类似 bug 可复用 | "跨 CRT 堆 new/delete 冲突导致 Debug Assertion" |
| **修复方案** | 修复思路具有通用性，约束条件清晰 | "用 target_compile_options 4 配置覆盖，利用 MSVC 取最后一个 /M* 标志生效" |
| **验证方法** | 验证手段有复用价值 | "Debug 包构建 + cl 命令行 grep /MDd 确认 + 稳定性混合压力 24h" |
| **环境约束** | 环境依赖或限制条件值得记录 | "本机无 Qt5 依赖，构建验证降级为静态语法验证" |

**不归档**：项目特异性的临时问题（如某次配置笔误）、纯业务逻辑 bug（无通用技术模式）、敏感信息（token/密钥/IP 等）。

## 用户确认流程

扫描完成后，向用户输出候选项：

```
📦 知识归档候选项（排障完成）

扫描到以下内容值得归档：
1. [根因] xxx 导致 yyy（触发条件：zzz）
2. [方案] 通过修改 xxx 解决，约束：yyy 不可用此方案
3. [验证] 通过 xxx 测试确认

请选择要归档的序号（如 1 2 3），或输入"跳过"不归档。
```

若未扫描到复用价值内容，仍需告知用户：

```
📦 知识归档候选项（排障完成）

此次修复为项目特异性问题，未发现对团队有通用复用价值的内容。

如有需要补充归档的内容，请现在告知；否则输入"继续"完成排障。
```

## 归档执行

用户确认后，对选中条目调用 `daedalus-knowledge` 执行归档，使用 `[根因]`/`[方案]`/`[约束]`/`[验证]` 结构化格式：

```markdown
[根因] xxx 在 yyy 条件下触发 zzz 故障
[方案] 通过 aaa 修改消除根因，核心思路是 bbb
[约束] 适用条件：ccc；不适用条件：ddd
[验证] 通过 eee 测试确认修复有效
```

归档后由 `daedalus-knowledge` 后台 Analyzer 自动提炼为 Gene + Capsule 对，下次类似 bug 排障可在 Triage Step 3 知识 Hub 预检索命中。
