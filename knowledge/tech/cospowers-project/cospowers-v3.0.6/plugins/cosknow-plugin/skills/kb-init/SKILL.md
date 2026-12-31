---
name: kb-init
description: 初始化项目知识库 — 模块识别、知识文档生成、提示发布
args: []
---

# 初始化项目知识库

你负责为当前代码仓完成知识库的本地初始化。远程操作（获取 KB repo、注册映射、推送）由 `/kb-publish` 负责。

## 阶段 1：环境检查

1. 确认当前代码仓路径和 git remote URL
2. 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" sync `` 尝试从远程拉取（团队其他成员可能已经发布过知识库）
3. 检查本地是否已有知识仓内容：
   - 检查 `.cosknow/repos/kb.yaml` 是否存在（知识仓身份文件）
   - 检查 `.cosknow/repos/doc/` 或 `.cosknow/repos/**/doc/kb/` 下是否已有 `.md` 文件（已生成的知识文档）
   - 如果 kb.yaml 存在且已有知识文档 → 说明已初始化过或 sync 已从远程同步到，提示用户改用 `/kb-update`
   - 如果只有 kb.yaml 但没有文档 → 说明之前只执行了 init-working-tree，从阶段 3 继续
   - 如果都没有 → 继续阶段 2

## 阶段 2：创建本地 Working Tree

1. 获取代码仓 remote URL
2. 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" init-working-tree <code-remote> `` 创建本地 working tree
   - 会在 `.cosknow/repos/` 下执行 `git init`、写入 `.gitignore` 和 `kb.yaml`
   - `kb.yaml` 中的 `knowledge_repo.remote` 暂时为空，由 `/kb-publish` 填充

## 阶段 3：迁移已有知识文档

如果代码仓中已有旧版 `doc/kb/` 目录（之前生成在代码仓根目录下），直接复制到 `.cosknow/repos/`，无需重新生成。

1. 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" migrate-docs `` 自动搜索并迁移
2. **如果迁移成功（migrated > 0）**：
   - 执行增量更新将知识文档同步到最新代码状态，规则见 `skills/kb-update/references/update.md`
   - 更新完成后 → **跳过阶段 4 和阶段 5**，直接进入阶段 6
3. **如果 migrated = 0** → 继续阶段 4

## 阶段 4：模块识别

仅在阶段 3 未迁移到任何文档时执行。

1. 询问用户：哪些模块不需要构建知识库？
2. 将用户选择排除的模块路径写入 `.cosknow/repos/.kbignore`

## 阶段 5：生成知识文档

对每个确认的模块，参考 `references/init.md` 命令模板进行多 Agent 知识文档生成：
- `--input` 指向代码仓模块路径
- `--output` 指向 `.cosknow/repos/<source-relative-path>/doc/kb`

详细文档生成规则见 `references/init.md`，14 个生成模板在 `prompts/` 目录中。

## 阶段 6：生成知识树

调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" scan-tree `` 扫描生成的 `.kb-meta.json` → 生成 `kb-tree.yaml`

## 阶段 7：构建知识图谱

先 `cd .cosknow/repos`，然后执行 `/kb-graph .` 对知识仓文档构建知识图谱。

## 阶段 8：下一步

知识库生成完毕后，提示用户：

> 知识文档已在本地生成完毕。请 review 后执行 `/kb-publish` 将知识库发布到云端。

## 注意事项

- 需要向用户确认信息时，**必须使用 AskUserQuestion 工具**询问用户，不得跳过或自行判断
- 远程仓库操作（获取 KB repo 地址、注册映射、推送）全部由 `/kb-publish` 处理
