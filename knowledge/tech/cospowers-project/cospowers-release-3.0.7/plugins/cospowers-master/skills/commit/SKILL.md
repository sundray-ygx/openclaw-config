---
name: commit
description: 统一执行 AI 原生 Git 提交、推送和 GitLab 合并请求。用于用户要求 commit、push、创建提交分支、提交评审或创建 MR 时；强制执行保护分支、原子暂存、结构化提交消息和逐项外部写授权。
---

特性绑定：入口参数含「特性」时，下列路径命令追加 `--feature "<id>"`；独立调用首次不传，按环境变量/指针解析。保存返回的 `feature`（null 保存为 `none`），后续每次 shell 调用均设置 `COSPOWERS_FEATURE="<绑定值>"`，并把同一值传给子 Skill/Agent；单次 export 不会跨独立 shell 自动延续。恢复时用原绑定值显式重绑，不能重新跟随已变化的指针。


# Git 提交规范与执行

## Outcome

在不混入无关变更、不提交敏感或运行期文件的前提下，生成安全、清晰且可追溯的原子提交；仅在用户逐项确认后继续 Push 和可选 GitLab MR。

## 提交规范

### 保护分支

禁止直接提交或推送到：

- `main`
- `master`
- `develop`
- `release/*`
- `m-feature-*`

位于保护分支时，提交前创建新分支：

| 当前分支 | 新分支格式 |
|---|---|
| `m-feature-xxx` | `feature-xxx-<custom-name>` |
| `develop` | `develop-<custom-name>` |
| `master` | `master-<custom-name>` |
| `release/*` | `release-<custom-name>` |
| `main` | `main-<custom-name>` |

`custom-name` 根据本次变更的核心目的生成英文 kebab-case 短名称。分支名总长度不得超过 50 个字符；超长时只保留核心动词和关键名词，使用常见缩写，并将自定义部分压缩到 2～3 个片段。

### 提交类型与 AI 标签

| 类型 | 含义 |
|---|---|
| `[ADD]` | 新功能 |
| `[OPT]` | 优化或改进 |
| `[UPDATE]` | 调整、适配或依赖升级 |
| `[TAG]` | 目录结构或注释调整 |
| `[FIX]` | Bug 修复 |
| `[REFACTOR]` | 代码重构 |
| `[DOCS]` | 文档变更 |

所有由 AI 对话执行的提交默认使用：

```text
[AI-COMMIT][<TYPE>] <简要描述>
```

`TYPE` 只能填写不带方括号的 `ADD | OPT | UPDATE | TAG | FIX | REFACTOR | DOCS`；最终格式只能包含一层类型方括号，例如 `[AI-COMMIT][ADD]`。

每条提交只使用 `[AI-COMMIT]`，不得附加其他 AI 标签。

## Process

按顺序完成以下步骤。

### 1. 收集提交上下文

在仓库根目录并行执行只读命令：

```sh
git status --short
git diff --name-status HEAD
git branch --show-current
git log --oneline -10
```

<HARD-GATE>
`git branch --show-current` 返回空字符串时，当前仓库处于 detached HEAD。不得确定提交范围、暂存或执行 commit；告知用户当前状态并请其指定要创建或切换到的分支。用户明确选择后完成分支切换，重新执行本步骤并确认分支名非空，才能继续。
</HARD-GATE>

根据结果确定：

- 已暂存、未暂存和未跟踪文件及候选路径；
- 当前分支是否受保护；
- 最近提交使用的语言风格；

同时记录 CoSpowers 使用信息：从本 Skill 的目录向上两级定位 `cospowers-master` 插件根，依次读取 `.claude-plugin/plugin.json` 和 `.codex-plugin/plugin.json` 中的 `version`。两份清单同时存在时版本必须一致，不一致则停止提交并报告；均不可读或均无有效版本时记录 `N/A`。不得依赖 `${CLAUDE_PLUGIN_ROOT}`、当前工作目录或全局安装状态推断版本。

### 2. 初步确定候选范围

根据用户明确的提交目标以及 `status`、`name-status` 中的路径组织候选文件组。本步骤只做路径级筛选；内容审查、原子性和提交类型在暂存后的完整 diff 中确定。

使用步骤 1 已定位的本插件根运行 `node "<pluginRoot>/scripts/paths.mjs" --project-root "<仓库根绝对路径>"`，绑定返回的 `projectRoot` 和 `docsRoot`，本次提交全程复用。解析器按当前特性或遗留模式返回固定目录；命令执行失败时报告实际错误，不猜测排除目录。

按路径检查并排除：

- `.env`、`credentials.json`、私钥、token 或其他敏感文件；
- `.cospowers/` 与 `docs/agent-rules/` 下的运行输入、输出、规则和知识文件；
- 解析后的 `docsRoot` 及其全部子文件，不论是否已跟踪或已暂存；
- 构建缓存、临时文件和本次任务无关的用户改动。

候选或现有暂存路径命中上述规则时，告知用户并从本次提交范围排除；已经进入暂存区时逐文件移出暂存区，只保留工作区内容。无法安全移出，或用户明确要求提交敏感文件时，停止提交并说明原因。

将 Git 返回的路径相对于 `projectRoot` 转为绝对路径，再按目录包含关系判断；不得使用字符串前缀匹配。例如 `docsRoot=<projectRoot>/.cospowers/docs` 时，该目录包含性判断命中 `.cospowers/docs/report.md`，不将 `.cospowers/docs-old/code.js` 误认为其子文件（后者仍由 `.cospowers/` 总体规则排除）。删除项即使已不存在也按路径判断；重命名同时检查旧路径和新路径，任一命中就排除整个重命名。取消暂存不得删除或还原工作区文件；不得为此修改任何 `.gitignore`。

仅凭用户目标和路径无法确定文件归属时，展示建议候选分组并向用户确认；不得擅自丢弃、回滚、stash 或改写用户变更。

### 3. 处理保护分支

读取当前分支并严格匹配保护分支列表。命中时按上文格式生成新分支名，并在创建前实际计算字符数：

- 长度不超过 50 个字符时，记录最终分支名及其长度并继续；
- 长度超过 50 个字符时，缩写 `custom-name` 后重新计算；仍然超长时不得创建分支；
- 只有长度校验通过后才能执行：

```sh
git checkout -b <new-branch>
```

不得为了切换分支执行 reset、clean、强制 checkout 或丢弃工作区内容。

### 4. 一次显式路径暂存

对当前原子提交的全部文件，在一次命令中逐项列出明确路径并执行：

```sh
git add -- file1 file2 file3
```

禁止使用 `git add .`、`git add -A` 或会扩大暂存范围的通配符。暂存后重新读取：

```sh
git diff --cached --name-status
git diff --cached
git diff --cached --check
```

`git diff --cached` 是每轮候选暂存后唯一一次读取完整 diff；暂存前只读取 `status` 和 `name-status`。

根据完整暂存 diff 完成最终审查：确定每项变更的目的和候选提交类型，确认全部文件共同完成一个可说明、可验证的目的，并检查敏感内容、运行期内容、无关变更和不完整变更。

按步骤 2 已绑定的 `docsRoot` 再检查暂存路径；存在产物时先取消其暂存并重新核对，暂存区为空则报告没有可提交的代码改动，不创建空提交。

发现多个独立目的或文件归属仍无法唯一判断时，逐文件移出本轮候选暂存，展示建议提交分组并向用户确认，然后按新分组重新执行本步骤。发现敏感、运行期、无关或不完整内容时，逐文件移出暂存区并重新核对；不修改工作区文件。无法安全移出或用户要求提交敏感文件时停止。

### 4.5 追溯 IPD Feature

按 [IPD Feature 追溯](references/ipd-trace.md) 完整执行，并保留其 trailer 结果供步骤 5 使用。

### 5. 组装 Commit Message

读取 [Commit Message 模板](templates/commit-message-template.md)，根据暂存 diff 填写全部章节：

- 首行聚焦“为什么”，使用正确的 AI 标签和提交类型；
- 提交消息的语言、中英文习惯和表述风格与 `git log --oneline -10` 中的近期人工提交保持一致；
- 问题描述写清背景、原因、影响和真实场景；
- 改动思路写明方案与关键步骤；
- Checklist 只确认提交格式与原子提交范围；两项检查完成后分别标记为 `[x]`，任一项无法标记时不得执行 commit；
- `[FIX]` 必须说明 Bug 现象、复现条件和影响范围；无 TD 编号时 BUG ID 写 `NA`；
- 使用步骤 4.5 的结果替换模板中的 `{IPD_TRAILER}`；
- 提交消息不附加任何 AI 署名、`Co-Authored-By` 或会话链接尾行；`[AI-COMMIT]` 标签已经标明由 AI 执行。

<HARD-GATE>
Commit Message 仍含任何 `{...}` 占位符、存在未勾选的 `- [ ]`，或 Checklist 声称了未完成的检查已经完成时，不得执行 commit。
</HARD-GATE>

### 6. 执行 Commit

将完整 Commit Message 写入安全的临时文件，并执行：

```sh
git commit -F <message-file>
```

提交失败时保留原始错误并停止，不使用 `--no-verify`、`--amend` 或其他绕过方式。提交成功后读取并展示：

```sh
git rev-parse HEAD
git show --stat --oneline --decorate --no-renames HEAD
git branch --show-current
```

### 7. 经确认后 Push

提交完成后询问用户是否推送。只有取得明确确认后才重新检查当前分支，并执行：

```sh
git push -u origin HEAD
```

当前仍是保护分支时禁止推送；先按步骤 3 创建新分支。禁止 `git push --force`、`git push -f`，以及直接推送 `main`、`master`、`develop`、`release/*` 或 `m-feature-*`。

### 8. 经确认后创建 MR

Push 成功后询问用户是否创建 GitLab MR。用户确认后读取 [GitLab MR 流程](references/gitlab-mr.md)，动态解析 remote、token、目标分支和 MR 模板；不得硬编码域名或在输出中暴露 token。

## Completion

本次调用必须以以下一种状态结束：

- commit 成功，并返回 hash、分支和提交文件；
- 用户确认 Push 后推送成功，并返回远端分支；
- 用户确认 MR 后创建或定位已有 MR，并返回链接；
- 无法安全排除敏感文件、保护分支违规、无法拆分的范围歧义或 Git 技术错误时，报告具体阻塞且不扩大外部写操作。

## 禁止事项

- 不得提交或直接推送保护分支。
- 不得自动 Push 或创建 MR。
- 不得使用 `git add .`、`git add -A`、force push 或未经授权的 amend。
- 不得提交敏感文件、运行期文件或与本次目的无关的改动。
- 不得通过 reset、clean、checkout、stash 或重新克隆丢弃用户改动。
- 不得伪造影响分析、CoSpowers 版本或 IPD Feature ID。
- 不得把不同目的的变更合并为一次提交。
