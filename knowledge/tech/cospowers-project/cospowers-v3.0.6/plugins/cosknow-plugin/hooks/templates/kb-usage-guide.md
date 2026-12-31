# CosKnow 知识库插件用户手册

> 此文件由 CosKnow 在 CSC 会话启动时自动生成；本地修改会在下次启动时被覆盖。

CosKnow 用于从代码仓生成知识文档和知识图谱，并在团队成员之间同步。日常使用只需要记住三条主流程：

```text
首次构建：/cosknow:kb-init → 审阅文档 → /cosknow:kb-publish
日常更新：提交代码 → /cosknow:kb-update → 审阅文档 → /cosknow:kb-publish
已有知识库：启动 CSC 自动同步 → 直接提问或使用 /cosknow:kb-search
```

## 1. 使用前准备

- 在代码仓根目录启动 CSC。
- 代码仓需要是 Git 仓库，并已配置可访问的远程地址（`git remote -v` 可查看）。
- 使用 `/login` 登录 CoStrict；CSC 与 CoStrict Cloud 应使用同一账号。
- 确认 CosKnow 已安装：输入 `/plugin`，在 `Installed` 中应能看到 `cosknow`。

### 安装插件

推荐在 CoStrict Cloud （地址：https://zgsm.sangfor.com/cloud/store ）中找到 CosKnow 并订阅，然后重启 CSC。
若插件没有自动出现：

1. 输入 `/plugin`，进入 `Marketplaces`。
2. 确认 `costrict-plugins` 已存在并启用自动更新；缺失时添加：

   ```text
   https://gitea.costrict.ai/costrict-plugins-repo/marketplace.git
   ```

3. 若仍无法发现 CosKnow，可通过 `Add Marketplace` 添加：

   ```text
   https://gitea.costrict.ai/costrict-plugins-repo/cosknow.git
   ```

4. 安装 CosKnow 后重启 CSC。

## 2. 首次构建知识库

在代码仓根目录执行：

```text
/cosknow:kb-init
```

该命令会自动：

- 尝试同步团队已经发布的知识库，避免重复生成。
- 迁移仓库中已有的 `**/doc/kb/` 旧版知识文档。
- 在没有可迁移内容时，询问需要排除的模块并从源码生成知识文档。
- 生成知识树和知识图谱。

生成结果位于 `.cosknow/repos/`。请先审阅其中的知识文档，再执行：

```text
/cosknow:kb-publish
```

发布时按提示选择个人空间或团队空间即可。插件会自动创建或获取远程知识仓、执行质量检查并推送内容，不需要手工填写知识仓地址、用户名或密码。

## 3. 使用团队已有的知识库

如果其他成员已经发布过当前代码仓的知识库，启动 CSC 时 CosKnow 会根据代码仓远程地址自动查找并同步，内容保存在 `.cosknow/repos/`。

自动同步没有得到预期内容时，依次执行：

```text
/cosknow:kb-status
/cosknow:kb-pull
```

`/cosknow:kb-status` 用于查看代码仓映射、本地同步和图谱状态；`/cosknow:kb-pull` 用于手动拉取最新知识库。

## 4. 代码变更后更新知识库

先提交代码变更，再执行：

```text
/cosknow:kb-update
```

CosKnow 根据 Git 提交检测受影响的知识节点，增量更新文档、知识树和知识图谱。更新完成并审阅无误后，执行 `/cosknow:kb-publish` 发布。

> 未提交的代码变更无法参与增量检测；请先提交代码，再运行 `/cosknow:kb-update`。

## 5. 查询知识库

知识图谱可用时，直接用自然语言询问代码结构、业务流程、模块关系等问题，CSC 会优先检索知识库后回答。

需要显式查询时，可执行：

```text
/cosknow:kb-search 认证流程是如何工作的？
```

如果提示图谱缺失或已过期，可执行 `/cosknow:kb-graph .cosknow/repos` 重新构建；一般情况下 `/cosknow:kb-init` 和 `/cosknow:kb-update` 已经自动处理图谱。

### 外部查询源

如果有部门自建的知识库和对应的查询 skill，可以将其配置为 kb-search 的外部查询源。查询时会并发检索本项目已有的知识图谱和已配置的外部源，结果融合后统一作答；没有图谱时查询已配置的外部源，不启动图谱查询 agent。若图谱和外部源都没有，CosKnow 会简短提示可选配置，然后直接检索项目源码回答问题，无需先构建知识库；同一会话、同一项目不重复配置提醒：

```text
/cosknow:kb-source add <skill-name>     # 添加外部查询 skill（如 wiki-search 或 plugin-name:skill-name）
/cosknow:kb-source delete <skill-name>  # 移除外部查询 skill
/cosknow:kb-source list                 # 查看默认 kb-search 及外部源（无参数也可）
```

默认包含内置 `kb-search`，代表本地查询能力，不可删除。外部源配置保存在项目根目录的 `.cosknow/cosknow_config.json`，仅对当前项目生效。新项目没有外部源，查看列表不会创建配置；不读取或迁移旧用户级查询源配置。`add` 时会扫描本机 skill，对可能的拼写错误给出警告。

SessionStart 会自动追加可发现的 `kb-query`，插件源以 `plugin-name:kb-query` 区分；只根据启用配置和安装登记表发现插件，不扫描残留缓存来自动注册。`delete` 会记录禁用，避免下次启动重新添加；手动 `add` 可恢复。自动发现存在歧义或无法确认的源，可使用完整调用名手动添加。

## 6. 常用命令

| 命令 | 用途 |
| --- | --- |
| `/cosknow:kb-init` | 首次初始化；自动同步、迁移旧文档或从源码生成知识库 |
| `/cosknow:kb-publish` | 选择个人/团队空间，质量检查并发布知识库 |
| `/cosknow:kb-pull` | 手动拉取远程知识库 |
| `/cosknow:kb-update` | 代码提交后增量更新知识文档和图谱 |
| `/cosknow:kb-status` | 查看代码仓映射、本地同步和图谱状态 |
| `/cosknow:kb-search` | 先读取源列表，再查询图谱和外部源；两者均无时直接检索源码 |
| `/cosknow:kb-source` | 查看默认 kb-search 及外部源；add/delete 管理外部源 |
| `/cosknow:kb-graph` | 手动构建或重建知识图谱 |
| `/cosknow:kb-pre` | 可选：在大型仓库初始化前生成项目预分析报告 |
| `/cosknow:kb-eval` | 可选：评估知识文档的完整性和准确性 |
| `/cosknow:kb-optimize` | 可选：根据评估报告修复知识文档 |

## 7. `.cosknow/` 目录说明

旧项目在 SessionStart 阶段自动将 `.csc/kb/` 移到 `.cosknow/`，成功后不保留旧目录副本。
Windows 拒绝整体移动时会尝试逐项移动；若仍失败，会提示错误并停止知识同步。
请保留两边目录和 `.csc/cosknow-migration.json` 进度记录，解除占用后在项目根目录执行
`node "$HOME/.costrict/cosknow/dist/kb-cli.js" migrate-storage` 继续迁移，或重新启动会话。
普通路径读取、状态栏和用量记录不会触发搬迁。

| 路径 | 内容 |
| --- | --- |
| `.cosknow/repos/` | 当前项目的知识文档和知识仓工作区 |
| `.cosknow/repos/graphify-out/` | 知识图谱及查询产物 |
| `$HOME/.costrict/cosknow/projects/<project-key>/state.json` | 最近同步和图谱状态 |
| `$HOME/.costrict/cosknow/dist/kb-cli.js` | Skill 共用的用户级 CosKnow CLI |
| `.cosknow/cosknow_config.json` | 本项目的外部查询源及禁止自动加回的源 |
| `$HOME/.costrict/cosknow/projects/<project-key>/usage/`、`locks/` | 使用记录和运行锁 |

`project-key` 由项目完整绝对路径中的非字母数字字符逐个替换为 `-` 得到。`.cosknow/` 是插件管理的本地知识目录，通常不需要提交到代码仓；可以审阅和修正 `repos/` 中的知识文档，但不要手工修改用户目录中的运行状态、锁文件或 Git 元数据。

## 8. 常见问题

- **提示未登录或登录过期**：执行 `/login` 后重试。
- **找不到代码仓远程地址**：确认当前目录是 Git 仓库，并配置 `origin`。
- **没有发现远程知识库**：首次使用请运行 `/cosknow:kb-init`，审阅后再运行 `/cosknow:kb-publish` 建立远程映射。
- **同步失败或出现 Git 冲突**：先运行 `/cosknow:kb-status` 查看状态，再处理 `.cosknow/repos/` 中的冲突后重试；不要直接删除整个 `.cosknow/`。
- **图谱缺失或过期**：运行 `/cosknow:kb-graph .cosknow/repos`，或在代码提交后运行 `/cosknow:kb-update`。
- **需要查看日志**：日志位于 `~/.costrict/logs/cosknow-YYYY-MM-DD.log`。
