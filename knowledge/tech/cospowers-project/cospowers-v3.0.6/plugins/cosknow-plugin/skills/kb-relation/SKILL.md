---
name: kb-relation
description: 管理代码仓依赖关联 — 添加/移除/列出关联仓，配置后 kb-pull 会一并同步关联仓知识库
args: []
---

# 管理仓库关联关系

关联关系是有向依赖（本仓 → 关联仓），存在云端空间 register 的 mappings.json 中。配置后 `kb-pull` 的 sync 会自动把关联仓的知识库拉到 `.cosknow/repos/refs/`，供 `/kb-query` 跨仓检索。

所有命令通过 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" `` 执行。根据用户输入的子命令分流：

## /kb-relation add <url>（有参数）

1. 直接调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" relation-add <url> ``
2. `success: true` → 汇报已添加（列出更新的空间）；有 `warnings` → 一并展示（如目标仓尚无知识库、超出软上限 10 个）
3. `success: false` → 展示 `error`（常见：本仓未注册知识库 → 先跑 /kb-init 和 /kb-publish；自关联被拒绝）

## /kb-relation add（无参数 — 推荐模式）

1. 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" relation-suggest `` 获取候选：CLI 解析本仓 go.mod / package.json / pom.xml 的依赖，与可见空间 register 中已有知识库的仓求交集
2. `candidates` 为空 → 告知用户没有可推荐的关联，引导直接运行 `/kb-relation add <仓库URL>`
3. 有候选 → 构造 AskUserQuestion 让用户多选：
   - `multiSelect: true`
   - `header`: `推荐依赖`（候选超 4 个时按每 4 个一组拆多个 question，tab 名加序号 `推荐依赖 1/2`、`推荐依赖 2/2`；总 tab 超 4 个时分多次调用）
   - 每个 `options`: `label` 用候选的 `name`，`description` 用 `来源: <source> · <url>`
4. 对每个被选中的候选调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" relation-add <url> ``（url 用候选的原始 `url` 字段）
5. 汇报添加结果

## /kb-relation remove

1. 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" relation-list `` 获取当前关联
2. `relations` 为空 → 告知当前没有配置任何关联
3. 有关联 → 构造 AskUserQuestion 让用户多选要移除的仓：
   - `multiSelect: true`
   - `header`: `已关联`（≤4 个单 tab；5 个以上按每 4 个一组拆 tab，tab 名加序号 `已关联 1/2` 等）
   - 每个 `options`: `label` 用 `name`，`description` 用 `url`（状态 `not_found` 时 description 前加 `⚠ 未找到知识库 · `）
4. 对每个被选中的仓调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" relation-remove <url> ``
5. 汇报移除结果；提示：本地缓存目录 `.cosknow/repos/refs/` 不会自动删除，如需清理可手动删除对应子目录

## /kb-relation list

1. 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" relation-list ``
2. 以表格展示：仓库名 / URL / 状态（`available` → ✅ 可同步；`not_found` → ⚠️ 尚无知识库，注册后自动生效）
3. `relations` 为空 → 告知当前没有配置任何关联，可运行 `/kb-relation add` 从依赖清单推荐

## 错误处理

- 所有命令返回 `success: false` 时展示 `error`，让用户自行解决后重试
- 报 `No access token` 类错误 → 提示用户执行 `/login`
