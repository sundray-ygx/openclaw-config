---
name: kb-pull
description: 从云端拉取知识库到本地
args: []
---

# 拉取知识库

你负责从云端拉取最新知识库到本地。流程如下：

## 阶段 1：检查知识仓缓存

1. 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" status `` 查看当前知识库状态
2. 如果 `kb_repo` 不为 null → 缓存存在，跳至阶段 2
3. 如果 `kb_repo` 为 null → 说明尚未初始化，调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" call-ensure <code-remote> `` 获取并缓存知识仓地址：
   - sync 内部会自动搜索 team 和 personal 空间的 register 仓库来发现 KB repo
   - 如果缓存成功（sync 自动处理）→ 继续阶段 2
   - 如果 API 不可用 → 提示用户执行 `/login` 重新登录

## 阶段 2：同步

1. 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" sync --statusline-session "${CLAUDE_SESSION_ID}" `` 拉取远端知识库。CSC 会在技能执行前把 `${CLAUDE_SESSION_ID}` 替换为当前会话 ID，sync 使用该 ID 更新同一会话的 `cosknow.sync/result`，不得通过扫描 runtime 目录猜测会话。
2. 检查返回的 JSON：
   - `success: true` → 展示 steps 中的操作（clone/pull/已是最新）
   - `success: false` → 将错误详情展示给用户，特别是 git 冲突信息，让用户自行解决
3. 检查同一返回中的 `sources`（知识源数据目录同步结果；`skipped: true` 时跳过本步）：
   - `sources.unsynced[]` 非空 → 告知用户这些源因"本地有未发布修改且远端有更新"被跳过，
     可用 `/kb-source publish <name>` 发布或手动处理后重新拉取；不要替用户丢弃本地修改
   - `sources.removed[]` / `sources.dirUpdated[]` 非空 → 转述给用户（发布者删除/改目录的传播）
   - `sources.skippedAutoSync[]` 非空 → 这些源被用户配置为 `auto-sync off`，
     本次启动同步未拉取它们。**必须使用 AskUserQuestion** 询问用户是否现在拉取
     （multiSelect: true，每个源一个选项，label 用源名，description 说明其目录）；
     用户选中的每个源调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" query-sources sync <name> ``
     强制拉取，失败则展示其 error。用户全部不选时静默跳过。

> 关联仓：sync 会自动把 `/kb-relation` 配置的关联仓知识库拉到 `.cosknow/repos/refs/`（steps 中 `relation:<name>` 条目）。单个关联仓失败（未注册/无权限）是 `skipped` 状态，不阻塞主仓同步——展示提示即可，配置管理用 `/kb-relation`。

## 阶段 3：同步 Wiki（可选）

代码知识库同步完成后，尝试同步团队与个人空间的 Wiki 知识库。注意：已同步/已缓存过的 Wiki 已在阶段 2 的 sync 中自动更新，本阶段只需处理「本地从未同步过」的新 Wiki。

1. 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" wiki-list `` 获取所有可访问空间（个人空间 + 各团队空间）的 Wiki 列表及同步状态。
2. 解析返回 JSON：
   - `{ "success": true, "skipped": true }` → 无可用空间，静默结束本阶段。
   - `{ "success": false }` → 将 `error` 展示给用户，让用户自行解决；不阻塞主流程。
   - `{ "success": true, "spaces": [...] }` → 继续第 3 步。
3. 构造 AskUserQuestion 的 `questions` 数组，**每个 question 即界面上的一个 tab**。tab 严格按「空间」划分，**绝不把不同空间的 Wiki 合并到同一个 tab**：
   - **tab 命名**：个人空间的 tab 用「个人空间」；团队空间的 tab 用「团队:`<display_name>`」（如 `团队:Platform`）。一个空间若同时有多个 tab，追加序号 ` 1/2`、` 2/2`。
   - **wiki 超 4 个拆 tab**：同一空间的未同步 Wiki 超过 4 个时，按每 4 个一组拆成多个 tab，tab 名末尾加 ` 1/2`、` 2/2`……（例如某团队有 7 个新 Wiki → `团队:Platform 1/2`、`团队:Platform 2/2`）。个人空间同理。
   - **每个有未同步 Wiki 的空间都创建 tab**：即使该空间只有 1 个未同步 Wiki，也单独建一个 tab（`options` 只有这 1 个选项，不用理会选项数下限）；该空间所有 Wiki 均已同步则不创建。
   - 每个 question 的字段：
     - `header`：上面的 tab 名（≤12 字符，超长截断）。
     - `question`：`选择要同步到本地的 Wiki：<tab 名>`
     - `multiSelect: true`（该 tab 的 Wiki 可多选）
     - `options`：该 tab 对应的那组 Wiki，每个选项 `label` 用 `wiki_name`，`description` 用 `wiki_description`
   - 约束：AskUserQuestion 最多 4 个 question（tab）、每个 question 的 `options` 最多 4 个。若累计需要超过 4 个 tab，分多次调用 AskUserQuestion（先问第一批，再问下一批）。
   - 若所有空间的所有 Wiki 均已同步（没有任何 `synced: false`）→ 静默结束本阶段。
4. 根据 AskUserQuestion 返回，对每个被选中的 Wiki 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" wiki-sync <space_type> <space_id> <wiki_name> ``：
   - 用 tab 名（去掉 ` 1/2` 这类序号后）对应的 `display_name` 在 `spaces[]` 里定位空间，取它的 `space_type` 和 `space_id`；`wiki_name` 用被选中的选项 `label`。
5. 汇报：列出本次新同步的 Wiki 名称；若某个 `wiki-sync` 返回 `success: false`，把其 `error` 展示给用户，让用户自行解决。
