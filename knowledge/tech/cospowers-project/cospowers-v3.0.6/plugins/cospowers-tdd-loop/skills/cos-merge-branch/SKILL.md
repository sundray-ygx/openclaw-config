---
name: cos-merge-branch
description: Pull the current Git branch and resolve branch integration conflicts. Use when the user asks to run git pull, sync with an upstream branch, merge branch changes, or resolve merge/rebase conflicts. Preserve working-tree changes, accept clean and non-overlapping merges automatically, analyze real conflicts from commit messages and code changes, repeatedly question the user until every disputed behavior is explicit, then apply, verify, and summarize the resolution.
---

# Merge Branch

安全地拉取当前分支。让 Git 直接处理无冲突和同文件不同位置的改动；只有真实冲突或语义分歧需要用户决策。

## 核心约束

- 第一个会改变仓库的命令必须是 `git pull`。此前只执行只读检查。
- 保留用户已有的未提交、已暂存和未跟踪改动。不得擅自 stash、commit、reset、checkout、clean 或丢弃改动。
- 不把 `git pull` 的所有失败都称为冲突。网络、鉴权、无 upstream、配置错误和工作区阻止更新属于拉取失败。
- 以 `git diff --name-only --diff-filter=U` 和 `git ls-files -u` 判断是否存在真实未合并路径，不能仅凭“两边都改了同一个文件”判断。
- 不存在未合并路径时直接完成，不要求用户确认。Git 已自动合并的同文件不同位置改动也属于此情况。
- 存在未合并路径时，先完成全部分析和 `grill-me` 决策，再修改任何冲突文件。
- 不得使用全局 `ours` 或 `theirs` 覆盖冲突。merge 与 rebase 中这两个词的含义不同，且会掩盖逐处决策。
- 仅处理本次 pull 引入的冲突。发现 pull 前已存在 merge、rebase、cherry-pick 或未合并路径时，不启动新的 pull；明确当前状态并继续已有操作，或者在无法判断用户意图时停止询问。
- 不执行 push。除非用户明确要求，否则不创建额外 commit；完成当前 merge/rebase 所必需的 continuation 除外。

## 步骤 1：记录拉取前状态

在仓库根目录执行只读检查，并在会话中记录结果：

```bash
git status --short
git branch --show-current
git rev-parse HEAD
git rev-parse --abbrev-ref --symbolic-full-name "@{upstream}"
git diff --stat
git diff --cached --stat
git diff --no-ext-diff
git diff --cached --no-ext-diff
git diff --name-only --diff-filter=U
git rev-parse -q --verify MERGE_HEAD
git rev-parse -q --verify REBASE_HEAD
```

记录以下快照，后续分析不得用 pull 后的状态冒充：

- `branch_before`：当前分支。
- `head_before`：pull 前的 HEAD。
- `upstream`：跟踪分支。
- `worktree_before`：未暂存和已暂存 diff，以及未跟踪文件名。
- `operation_before`：是否已经处于 merge/rebase 等操作中。

若当前不是 Git 仓库、处于 detached HEAD、没有 upstream，仍应准确报告前置条件；不要猜测要拉取哪个远端或分支。

## 步骤 2：执行 pull 并分类结果

执行并保留完整 stdout、stderr 和退出码：

```bash
git pull
```

随后再次执行：

```bash
git status --short
git diff --name-only --diff-filter=U
git ls-files -u
```

按以下顺序分类：

1. `git pull` 成功且没有未合并路径：完成。包括 fast-forward、already up to date、普通 merge，以及同一文件不同位置被 Git 自动合并的情况。
2. `git pull` 失败且没有未合并路径：这是拉取失败，不是代码冲突。原样摘录关键错误，说明未修改冲突内容并停止。不要用其他 Git 操作绕过失败。
3. 存在未合并路径：进入冲突分析。即使 pull 的错误文本不含 `CONFLICT`，也以 index 的未合并 stages 为准。
4. pull 返回后操作仍在进行但未合并路径已经为空：检查状态和 staged diff，验证无误后执行对应 continuation，不重新 pull。

## 步骤 3：重建双方意图

确定当前操作类型：

```bash
git rev-parse -q --verify MERGE_HEAD
git rev-parse -q --verify REBASE_HEAD
git rev-parse "@{upstream}"
```

使用 `head_before` 和 pull 后的 upstream tip 计算共同基线，然后分别读取双方 commit message 和代码差异：

```bash
git merge-base <head_before> <upstream-tip>
git log --reverse --format="commit %H%nsubject: %s%nbody:%n%b" <base>..<head_before>
git log --reverse --format="commit %H%nsubject: %s%nbody:%n%b" <base>..<upstream-tip>
git diff <base> <head_before>
git diff <base> <upstream-tip>
```

对每个冲突文件补充路径限定的日志和 diff。必须结合以下证据，不得只看冲突标记：

1. 本地提交的 subject/body 和实际 diff。
2. 上游提交的 subject/body 和实际 diff。
3. `worktree_before` 中用户未提交改动的意图。
4. 冲突代码的调用方、测试、接口、数据模型和相邻约束。
5. 当前 index 中的 base、stage 2、stage 3 内容。

使用以下命令检查每个未合并路径：

```bash
git status --short
git ls-files -u -- <path>
git diff --cc -- <path>
git show :1:<path>
git show :2:<path>
git show :3:<path>
```

stage 可能因 add/add、modify/delete、rename、二进制文件或子模块冲突而缺失。不要把缺失 stage 当作空文件。

解释 stage 时先确认操作类型：

| 操作 | stage 2 | stage 3 |
|---|---|---|
| merge | pull 前当前分支 | 拉取到的上游分支 |
| rebase | 新基线/上游侧 | 当前正在重放的本地提交 |

始终使用“本地提交”“上游提交”“未提交工作区改动”等语义名称，不单独说 `ours`/`theirs`。

## 步骤 4：区分自动合并和真实分歧

建立冲突清单，为每个独立行为分配 `C-01`、`C-02` 等编号。按行为聚类，而不是机械地按 marker 或文件聚类；同一业务决策涉及多个文件时合并为一项。

以下情况不需要 grill：

- 两边修改同一文件的不同位置，且 Git 已自动合并，路径不在 unmerged 列表中。
- 两边结果等价且 Git 已完成合并，index 中没有未合并 stage。
- 仅因格式化产生 changed-both 提示，但 pull 已成功且没有未合并路径。

以下情况都视为真实分歧，必须 grill：

- 同一行或同一逻辑块存在内容冲突。
- 两边代码可机械拼接，但组合后行为、顺序、异常处理或契约不明确。
- modify/delete、rename/rename、add/add、file/directory、二进制、子模块冲突。
- 生成文件或 lockfile 的来源改动互相冲突；需要明确保留哪组源变更及如何重新生成。
- commit message、代码 diff 和未提交工作区改动表达的意图互相矛盾。

## 步骤 5：执行 grill-me

在所有分歧明确前保持仓库冲突文件不变。采用多轮追问，而不是一次笼统询问“保留哪边”。

### 第一轮：逐项选择行为

每次询问一个冲突项；高度相关且使用同一规则的项目可小批量询问。使用以下格式：

```text
[C-01] <path>:<位置或符号>
本地意图：<commit message + diff 证据>
上游意图：<commit message + diff 证据>
工作区意图：<pull 前未提交改动；没有则写“无”>
真正分歧：<具体到运行时行为、接口或数据结果>
影响：<调用方、兼容性、测试或风险>

A. <可观察行为 A>
B. <可观察行为 B>
C. <可组合方案及代价，如适用>
建议：<有充分证据时给出建议和理由；证据不足时明确不建议猜测>
问题：最终需要哪一种行为？
```

选项描述结果，不用“保留 ours/theirs”代替语义。用户说“都行”“你看着办”或只表达大方向时，继续追问具体行为；若用户明确授权代理决策，则给出拟采用方案和理由，并要求确认决策清单。

### 第二轮：压力测试决定

用户初选后，用相关边界条件追问，而不是重复同一问题：

- 两种改动是否都必须保留，执行顺序是什么？
- API、数据格式、兼容性、错误处理和并发语义如何表现？
- 用户未提交改动是否覆盖已提交双方，还是应在合并结果上叠加？
- 删除/重命名后调用方和测试如何迁移？
- 生成文件应由哪个源重新生成，使用什么项目命令？

发现答案间矛盾时指出具体矛盾并继续追问。不得自行选择一个解释。

### 第三轮：确认决策清单

所有冲突项都有明确答案后，展示最终清单：

```text
C-01：<最终行为>；涉及 <files>；验证方式 <test/check>
C-02：<最终行为>；涉及 <files>；验证方式 <test/check>
```

询问用户确认该清单。收到明确确认前不得开始编辑。用户一次性提供了完整解决规则时，也要复述为清单并确认是否覆盖全部冲突项。

## 步骤 6：按清单执行合并

仅按已确认清单修改文件。对每项执行：

1. 实现目标行为，不盲目拼接冲突两侧。
2. 保留不相关的 pull 前工作区改动。
3. 删除所有冲突 marker。
4. 对选择删除的路径使用 `git rm -- <path>`；其余已解决路径逐个 `git add -- <path>`。
5. 生成文件和 lockfile 优先通过项目已有生成命令重建，不手工猜测内容。

每完成一个冲突项，对照决策清单复核 diff。若实现时发现新的行为分歧，立即停止编辑，把新分歧加入清单并返回 grill-me；不得静默扩大决定。

## 步骤 7：验证并继续 Git 操作

先验证 index 已无未合并项和残留 marker：

```bash
git diff --name-only --diff-filter=U
git ls-files -u
git diff --check
git diff --cached --check
git status --short
```

然后：

1. 查看 resolved diff，逐项匹配确认过的 `C-*` 决策。
2. 运行冲突区域的最小相关测试。
3. 运行仓库可用的完整相关测试、lint 或 build；无法运行时说明原因。
4. merge 状态使用 `git commit --no-edit` 完成当前 merge commit。
5. rebase 状态使用 `git rebase --continue`，每次出现新冲突都重新执行分析与 grill-me，直到 rebase 完成。
6. 若测试失败与冲突决定有关，展示证据并返回 grill-me；不得擅自改变已确认行为。

不得在 merge/rebase 未完成或测试失败时声称合并完成。不得为了得到绿色测试而修改清单外的代码。

## 步骤 8：输出摘要

无冲突时输出简洁摘要：

```text
分支同步完成
- 分支/上游：<branch> <- <upstream>
- pull 结果：<already up to date / fast-forward / auto-merge>
- 冲突：无；<如适用：同文件不同位置由 Git 自动合并>
- 工作区改动：<保持不变或具体状态>
- 验证：<命令和结果>
```

解决过冲突时输出：

```text
分支合并完成
- 分支/上游：<branch> <- <upstream>
- 操作：<merge/rebase>，<resulting commit 或最终 HEAD>
- pull 前工作区改动：<如何保留>

冲突与处理
| ID | 文件/位置 | 冲突内容 | 依据 | 处理方式 |
|---|---|---|---|---|
| C-01 | ... | 本地行为 vs 上游行为 | 双方 commit、diff、用户决定 | 最终行为 |

验证
- 未合并路径：0
- 冲突 marker：0
- <测试命令>：<结果>

剩余风险
- <无，或无法验证的具体事项>
```

“冲突内容”必须说明双方行为差异，“处理方式”必须说明最终语义；不要只写“采用本地版本”“手工解决”或“已合并”。

## 禁止事项

- 不得通过 `git reset --hard`、`git checkout .`、`git clean` 或重新克隆来消除冲突。
- 不得未经用户明确要求执行 `git merge --abort` 或 `git rebase --abort`。
- 不得自动 stash、pop、commit 用户 pull 前的独立工作区改动。
- 不得因 commit message 写得像“正确方案”就忽略实际代码、测试和用户决定。
- 不得跳过 structural/binary/submodule 冲突，或把它们误称为“没有行级冲突所以直接合并”。
- 不得在摘要中遗漏任何 `C-*` 决策、失败验证或残余风险。
