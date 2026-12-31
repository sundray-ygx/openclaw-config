---
name: kb-source
description: 管理项目查询源：查看默认 kb-search 和外部源，添加或删除外部查询 skill，登记/发布知识源数据目录。知识问答使用 kb-search。
argument-hint: list | add <skill-name> [--dir <path>] | delete <skill-name> | auto-sync <skill-name> on|off | sync <skill-name> | publish <skill-name>
---

# 项目查询源管理

先确定项目根目录（`CLAUDE_PROJECT_DIR`，未设置时使用当前工作目录），切到该目录执行命令。

| 参数 | 命令 |
| --- | --- |
| 无参数或 `list` | `node "$HOME/.costrict/cosknow/dist/kb-cli.js" query-sources list` |
| `add <skill-name>` | `node "$HOME/.costrict/cosknow/dist/kb-cli.js" query-sources add <skill-name>` |
| `add <skill-name> --dir <path>` | 询问是否发布后：`node "$HOME/.costrict/cosknow/dist/kb-cli.js" query-sources add <skill-name> --dir <path>` 或追加 ` --publish` |
| `delete <skill-name>` | 询问范围后：`node "$HOME/.costrict/cosknow/dist/kb-cli.js" query-sources delete <skill-name>` 或 `delete <skill-name> --remote`（带目录登记时） |
| `auto-sync <skill-name> on\|off` | `node "$HOME/.costrict/cosknow/dist/kb-cli.js" query-sources auto-sync <skill-name> on`（或 `off`） |
| `sync <skill-name>` | `node "$HOME/.costrict/cosknow/dist/kb-cli.js" query-sources sync <skill-name>` |
| `publish <skill-name>` | `node "$HOME/.costrict/cosknow/dist/kb-cli.js" query-sources publish <skill-name>` |

将 `<skill-name>` 作为单个参数传入，使用完整名称，例如 `wiki-search`、`plugin-name:kb-query`。
缺少名称时询问用户；不猜测要添加或删除的源。无效参数说明用法，不执行写操作。

读取 JSON 结果，以可读列表展示 `sources`，回显添加/删除结果与名称扫描警告。
失败时说明原因，不手工覆盖配置。管理结束即返回，不运行知识查询。

`kb-search` 是默认内置源，代表本地图谱查询及源码检索能力，始终可用且不能删除；
`cosknow:kb-search` 是同一内置源的别名，重复添加不会写入外部源配置。
其余条目为可增删的外部查询 skill。

配置在 `.cosknow/cosknow_config.json`，仅对本项目生效。
查看列表是只读操作，新项目默认显示 `kb-search`，不创建配置。
SessionStart 自动发现已启用插件及普通 skill 中的 `kb-query`。
删除外部源同时阻止自动加回；手动添加可恢复。项目不导入旧用户级配置。

## 知识源数据目录（--dir）

`add <skill-name> --dir <path>` 额外登记该源的知识数据目录，用于云端团队共享。
执行前**必须先用 AskUserQuestion 询问是否立即发布**，选项：

1. **仅登记**：只执行 `add --dir <path>`，数据留在本地，之后可用 `/kb-source publish <skill-name>` 或 `/kb-publish` 上传；
2. **登记并发布**（推荐）：追加 ` --publish`，立即上传云端源仓并登记 register，同事下次 sync 即可收到。

发布需要网络且要求知识库已初始化（`/kb-init` 或一次成功的 `/kb-pull`，源仓空间信息来自 KB 缓存）；
失败时登记保留、提示用户稍后用 `/kb-source publish <skill-name>` 重试，不自动重试。
不带 `--dir` 的 add 不询问、不涉及云端。

登记本身的校验规则：

- `path` 必须是**项目内**的相对路径（如 `docs`），sync 会在同事机器上还原到同一位置；
  项目外路径会被拒绝，提示先把数据拷入项目。
- 目录被代码仓 git 跟踪时命令会警告（同步后 git status 会持续变脏、易误提交），
  但仍允许登记；建议先加入 `.gitignore`。
- 登记后本地在 `.cosknow/sources/<name>.git` 建立分离 git-dir，文件仍只有原位目录一份。
- `path` 目录必须已存在，否则报错。
- 数据目录的发布走 `/kb-publish`（连同 CosKnow 知识一起），也可用
  `publish <skill-name>` 单独发布。首次 publish 前需已完成知识库初始化
  （`/kb-init` 或至少一次成功的 `/kb-pull`），因为源仓空间信息来自 KB 缓存。

`auto-sync off` 只挡 SessionStart 的自动同步；手动拉取（本表的 `sync` 或 `/kb-pull`
确认后）与发布不受影响。`list` 会展示每个已登记目录的 `git` 状态：
`clean`（已同步）、`never-published`（已登记从未发布）、`unpublished-changes`
（有未发布修改）、`uninitialized`（未初始化）。

删除带目录登记的源时**必须先用 AskUserQuestion 询问删除范围**，选项：

1. **仅本地**：执行 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" query-sources delete <skill-name> ``。
   本地登记与查询源移除并记录 tombstone，下次 `/kb-publish` 时才从 register 移除；
2. **本地 + 云端**（推荐）：执行 `` node "$HOME/.costrict/cosknow/dist/kb-cli.js" query-sources delete <skill-name> --remote ``。
   立即从 register 移除条目，同事下次 sync 时传播移除该源。

两种范围下**原位目录的文件都不会被删除**，云端源仓也保留（重新 `add` 可复活）；
`--remote` 需要网络，失败时 tombstone 保留、下次 publish 自动重试，属安全降级，无需人工介入。
不带目录登记的源直接执行本地删除，无需询问。

需要回答知识问题时，使用 `/cosknow:kb-search <问题>`。
