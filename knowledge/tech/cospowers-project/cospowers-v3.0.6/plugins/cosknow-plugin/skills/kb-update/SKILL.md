---
name: kb-update
description: 增量更新知识库 — stale 检测、重新生成、提示发布
args: []
---

# 增量更新知识库

你负责在代码变更后增量更新知识文档。流程如下：

## 阶段 1：前置检查

1. 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" detect-stale `` 检测需要更新的 KB 节点
2. 如果有 stale 节点 → 展示列表，继续阶段 2
3. 如果没有 stale 节点 → 检查代码仓是否有未提交的变更：

   ```bash
   git status --porcelain 2>&1
   ```

   - 如果代码仓干净 → 提示"知识库已是最新"，结束
   - 如果有未提交变更 → 提示用户：
     > 代码仓存在未提交的改动，detect-stale 无法检测到未提交的变更。请先提交代码后再执行 /kb-update。

## 阶段 2：同步远端

1. 调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" sync `` 确保本地知识仓与远端同步
2. 如果本地有未提交变更 → 提示用户先处理

## 阶段 3：增量更新

对每个 stale 节点，参考 `references/update.md` 命令模板进行增量更新：
- `--kb-path` 指向知识仓 working tree 中的对应路径
- `--src-path` 指向代码仓模块路径
- `--base-commit` 为 `.kb-meta.json` 中记录的 source_commit
- `--current-commit` 为当前代码仓 HEAD

详细更新规则见 `references/update.md`。

## 阶段 4：刷新知识树

调用 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" scan-tree `` 刷新 `kb-tree.yaml`

## 阶段 5：重建知识图谱

文档更新后，知识图谱需要同步更新以反映最新内容。先 `cd .cosknow/repos`，然后执行 `/kb-graph . --update` 增量重建图谱。

## 阶段 6：下一步

更新完成后，提示用户：

> 知识文档已更新。请 review 变更后执行 `/kb-publish` 将更新推送到云端。
