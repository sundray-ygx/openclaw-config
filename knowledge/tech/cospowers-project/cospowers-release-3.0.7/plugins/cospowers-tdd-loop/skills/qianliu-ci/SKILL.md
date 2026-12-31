---
name: qianliu-ci
description: 深信服千流CI持续集成平台 - 查询流水线执行状态、查看任务日志并分析、触发构建、修改任务配置、触发构建并持续监控（后台监控不阻塞对话，会话窗口每分钟汇报，终态成功询问触发手动任务/失败汇报错误日志）、事后触发流水线中所有未成功的手动任务、接力触发流水线中等待手动触发的任务并持续监控、通过 GitLab 合并请求（MR）查询关联流水线。当用户需要查询 CI 流水线状态、分析构建/测试日志、触发构建、修改任务运行环境配置、监控流水线、事后补触发手动任务，或者提供了 GitLab 项目 ID 和 MR IID 想查关联流水线时，使用此 skill。
user-invocable: false
version: 2.1.0
author: AI效能部-肖帅45597
---

# 深信服千流CI持续集成平台 (qianliu-ci)

帮你在对话中直接操作 CI 流水线，无需打开浏览器。

## 能做什么

- **查流水线状态**：通过流水线 ID 获取最近一次执行状态、各阶段/任务结果
- **查看并分析日志**：获取任务日志，自动分析错误原因并给出修复建议
- **触发构建**：引导用户选择仓库、分支/标签、填写参数，然后触发执行
- **触发构建 + 持续监控**：确认仓库/分支 → 触发 → 后台监控(不阻塞) → 会话窗口每分钟汇报 → 终态成功询问触发 manual 任务 / 失败汇报错误日志
- **触发单个任务**：按任务 ID 直接启动某个任务，或对失败任务执行重试
- **事后触发所有 manual 任务**：流水线跑完后，一次性触发所有未成功的手动任务（被自动 skip 的也能触发）
- **接力触发 + 持续监控**：把流水线中等待手动触发的阶段任务自动接力触发，并持续监控到整条流水线终态；失败时自动拉取失败任务的错误日志并汇报
- **修改任务配置**：修改流水线中某个任务的运行配置（脚本、镜像、环境变量、触发条件等）
- **通过 MR 查流水线**：输入 GitLab 项目 ID 和合并请求 IID，查出该 MR 关联触发的所有流水线

## 配置

见 `references/setup.md`

## 使用场景示例

> "帮我查一下流水线 342229 的执行情况"
> "帮我触发流水线 342229 构建"
> "帮我触发流水线 348288，并持续监控流水线构建情况"
> "流水线已经跑完了，帮我触发 348288 所有阶段中的需要手动触发的任务"
> "流水线 342229 最近跑成功了吗"
> "帮我看一下流水线 342229 的自动化测试日志，分析一下为什么失败"
> "帮我查一下项目 26932 的第 790 号 MR 触发了哪些流水线"
> "帮我把任务 21185033 的脚本改成 npm run build"

## 在对话中调用

```javascript
const path = require('path');
const os   = require('os');
const fs   = require('fs');
const homeDir = os.homedir();
const skillsDir = fs.existsSync(path.join(homeDir, '.claude')) ? '.claude' : '.costrict';
const ci   = require(path.join(homeDir, skillsDir, 'skills/qianliu-ci/scripts/ci_api'));

// ── 查询流水线状态 ──
const p  = await ci.getPipelineById(323277);
const fp = ci.formatPipeline(p);
// fp.last_status_icon, fp.last_status, fp.last_execution_time, fp.last_executor, fp.last_cost

// 查阶段/任务详情（需要 history_id 和 pipelineId）
if (fp.last_history_id) {
  const detail  = await ci.getPipelineDetail(fp.last_history_id, fp.id);
  const stages  = ci.formatDetail(detail);
  // stages[i].name, stages[i].status_icon
  // stages[i].tasks[j].id, stages[i].tasks[j].name, stages[i].tasks[j].status_icon
}
```

## 通过 MR 查询关联流水线

```javascript
const pipelines = await ci.getMergeRequestPipelines(26932, 790);
// pipelines[i].name, pipelines[i].pipeline_url
// pipelines[i].stages[j].name, pipelines[i].stages[j].status, pipelines[i].stages[j].pipeline_history_id

// 非默认 GitLab 实例
const pipelines = await ci.getMergeRequestPipelines(26932, 790, 'code.sangfor.org');
```

拿到结果后，以列表形式展示每条流水线的名称和可点击链接。

> MR IID 是合并请求 URL 中的编号，如 `http://code.sangfor.org/.../merge_requests/790` → IID 为 `790`

## 触发构建 + 持续监控（推荐流程）

当用户说「帮我触发流水线 348288」或「帮我触发流水线 348288，并持续监控流水线构建情况」时，按以下流程执行（仓库/分支在对话内确认，监控走后台不阻塞，汇报在当前会话窗口）：

### Step 1：确认仓库和分支

```javascript
// 取最近一次执行的默认仓库和分支
const h = await ci.getLatestHistory(348288);
// h.repo_url       — 默认仓库 URL
// h.default_branch — 默认分支/标签
```

- **用户提供了仓库和分支** → 直接用用户的值
- **用户没提供** → 把默认 `repo_url` / `default_branch` 展示给用户，问「是否用仓库 X / 分支 Y 触发？」→ 用户确认后用默认值

### Step 2：触发构建，记录 history_id

```javascript
const res = await ci.startPipeline(348288, {
  gitUrl:    h.repo_url,
  gitBranch: 't1',             // 或用户提供的分支；标签构建用 gitTag
  gitTag:    '',
  variables: [],
});
const historyId = res.data?.pipeline_history_id || res.data;
```

触发后告诉用户：「构建已触发，本次 history_id=XXX，后台监控已开启，每分钟汇报，不阻塞对话。」

### Step 3：后台监控 + 会话窗口汇报（双机制）

监控必须后台跑不阻塞对话，但汇报要在当前会话窗口反馈。机制是「后台写日志 + 会话 Cron 读日志汇报」：

**(a) 后台脚本**（不阻塞对话）：

```bash
nohup node ~/.claude/skills/qianliu-ci/scripts/ci_watch.js 348288 60 --history <history_id> > /tmp/qianliu_watch_348288_<id>.log 2>&1 &
```

- 用 `--history <id>` 固定盯着本次构建，每分钟写一行状态（阶段/任务进展、manual 任务标记）到日志文件
- 到终态打印汇总后退出
- **不触发任何 manual 任务**（触发留给会话内询问用户后做）

**(b) 会话内 CronCreate**（在当前窗口汇报）：

注册一个每分钟的 cron，prompt 指示：
1. 读 `/tmp/qianliu_watch_348288_<id>.log` 尾部
2. 在**当前会话窗口**向用户汇报本轮状态（阶段/任务进展，标注 manual 待触发任务）
3. 若日志已到终态（含汇总）：
   - **success** → 列出所有 manual + 未成功的任务，在会话窗口询问用户是否触发 → 用户确认后逐个 `startTask` 触发 → `CronDelete` 自身
   - **fail** → 调 `getFailedTaskLogs(348288, history_id)`（末尾1000行）在会话窗口汇报失败根因 + 列出 manual 任务询问是否触发 → `CronDelete` 自身

### Step 4：终态处理（会话内 cron 在窗口完成）

**成功时**：
```javascript
const detail = await ci.getPipelineDetail(historyId, 348288);
const stages = ci.formatDetail(detail);
// 找出所有 manual 且未成功（status 不在 success/ongoing/running/preparing）的任务
// 列给用户：阶段「X」> 任务「Y」(当前状态: skip/unexecuted)
// 询问用户是否触发 → 确认后 ci.startTask(task_id) 逐个触发
```

**失败时**：
```javascript
// 拉失败任务错误日志（末尾1000行）
const logs = await ci.getFailedTaskLogs(348288, historyId);
// logs[i].stage_name, logs[i].task_name, logs[i].log
// 汇报每个失败任务的阶段名/任务名和关键错误行（ERROR/Exception/exit status/FAILURE 等）
// 然后列出未成功的 manual 任务，询问用户是否触发
```

> **重要**：终态后必须 `CronDelete` 自身 cron，避免无限轮询刷屏。

## 事后触发流水线中所有 manual 任务

当用户说 **「流水线已经跑完了，帮我触发 348288 所有阶段中的手动任务」** 时，意图是：流水线**已经跑完/终态**后，把其中那些需要手动触发（`trigger_mode = 'manual'`）但**没有成功跑过**的任务（被自动 skip / unexecuted / breakoff / fail 的）事后补触发掉。

```javascript
// 一步触发流水线最近一次执行里所有"未成功"的 manual 任务
const results = await ci.startAllManualTasks(348288);
// results[i].stage_name, task_name, task_id, status（触发前状态）, triggered, message
for (const r of results) {
  if (r.triggered) {
    console.log(`✓ 阶段"${r.stage_name}"的任务"${r.task_name}"已触发（触发前状态: ${r.status}）`);
  } else {
    console.log(`✗ 阶段"${r.stage_name}"的任务"${r.task_name}"触发失败 — ${r.message}`);
  }
}
```

**触发范围**：
- 只触发 `trigger_mode === 'manual'` 的任务
- 只触发状态**不在** `success` / `ongoing` / `running` / `preparing` 的任务（即 `skip` / `unexecuted` / `breakoff` / `fail` / `canceled` 等未成功跑过的）
- **已 success 的 manual 任务不会重跑**，正在跑的也不会被打扰

> 触发一个已 `skip` 的 manual 任务会让流水线整体从终态变回 `ongoing`。若所有 manual 任务都已 success，函数返回空数组。

## 接力触发 + 持续监控

当用户说 **「帮我触发流水线 348288，并持续监控流水线构建情况」** 这类话时，意图是：把这条流水线本次执行里**卡住等待手动触发的阶段任务接力触发掉**，并持续监控到整条流水线到达终态。**不是重新跑一遍整条流水线**。

### 判断依据

千流的 task 对象里 **`trigger_mode`** 字段标记触发方式：
- `trigger_mode === 'auto'` —— 自动触发（编排上会自己跑）
- `trigger_mode === 'manual'` —— **需要手动触发**（编排上不会自动跑，必须人工/脚本去点）

`formatDetail` 已透出 `is_manual`（`trigger_mode === 'manual'`）和 `trigger_mode`。`getManualTasks(stages)` 直接给出"可接力触发"的任务清单（同时满足：`is_manual` + 状态 `unexecuted` + 前序所有阶段 `success`）。

### 对话内执行步骤

```javascript
// 1. 确认本次执行的 history_id 与状态
const h = await ci.getLatestHistory(348288);

// 2. 立即扫一遍，把当前已 unexecuted 的 manual 任务接力触发（先提示后自动触发）
const detail = await ci.getPipelineDetail(h.history_id, h.pipeline_id);
const stages = ci.formatDetail(detail);
const manuals = ci.getManualTasks(stages);
// manuals: [{stage_index, stage_name, task_id, task_name}]
for (const m of manuals) {
  // 告诉用户：阶段"<stage_name>"的任务"<task_name>"需要手动触发，即将为你触发
  const res = await ci.startTask(m.task_id);
}

// 3. 注册定时轮询（如每 2 分钟），prompt 内指示：
//    每轮 getLatestHistory + getPipelineDetail + getManualTasks，提示后 startTask 触发；
//    用内存或文件记录已触发的 task_id 避免重复；
//    到达终态后 CronDelete 取消自身 job 并给出汇总；
//    若终态为 fail，用 getFailedTaskLogs 拉取失败任务错误日志并汇报。
```

**要点**：
- 先提示用户「阶段X需要手动触发，即将为你触发」后再 `startTask`，不额外等待确认
- 只触发 `unexecuted` 的 manual 任务，避免重跑已执行/进行中的节点
- 记录已触发的 `task_id` 做幂等，避免同一任务重复触发
- 到达终态后必须 `CronDelete` 自身 job，避免无限轮询
- **每轮/每分钟汇报时，若检测到 fail，必须拉取失败任务错误日志一并汇报**

### 失败时汇报错误日志

```javascript
const h = await ci.getLatestHistory(348288);
if (/fail/i.test(h.status)) {
  // 一步拿到所有失败任务的日志（默认只取末尾 1000 行，失败根因几乎总在末尾）
  const logs = await ci.getFailedTaskLogs(h.pipeline_id, h.history_id);
  // logs[i].stage_name, logs[i].task_name, logs[i].status, logs[i].log（末尾 1000 行纯文本）
  // 需要全量时传 { tailLines: 0 }
  for (const l of logs) {
    // 重点提取 ERROR/Exception/timeout/refused/exit status/FAILURE 等根因
  }
}
```

### 独立脚本（脱离会话）

```bash
# 接力触发 + 持续监控：每 30s 轮询，自动触发等待手动触发的任务，到终态自动停
# 失败时会自动拉取并打印失败任务的错误日志
node ~/.claude/skills/qianliu-ci/scripts/ci_watch.js 348288 30 --auto

# 后台跑
nohup node ~/.claude/skills/qianliu-ci/scripts/ci_watch.js 348288 30 --auto > watch.log 2>&1 &
```

`--auto` 模式每轮：查历史 → 查详情 → `getManualTasks` 找出"前序阶段已 success 且自身 manual+unexecuted"的任务 → 提示后 `startTask` 触发 → 内存 `Set` 去重 → 到终态打印汇总退出（success→0，fail→1）。

> `--auto` 会自动触发 manual 节点。若流水线里有**等待人工审批**性质的 manual 节点，请改用不带 `--auto` 的普通监控（`ci_watch.js <id> 30`），让人工决定是否触发。

## 定期汇报流水线状态（监控场景一）

每隔 N 分钟汇报某条流水线的执行状态，**检测到终态（success/fail/canceled 等）后自动停止**。

### 关键 API：getLatestHistory

```javascript
const h = await ci.getLatestHistory(348288);
// h.history_id, h.index, h.status, h.status_icon, h.executor, h.time, h.cost, h.url
// 终态判断
const done = ci.isTerminalStatus(h.status);  // true 表示已结束，不会再变
```

> `getLatestHistory` 直查历史接口，**不依赖流水线列表**，可查任意 product 下的流水线。监控场景优先用它。

### 用法 A：让 Claude 在对话里每 N 分钟汇报

```javascript
// 1. 先查一次当前状态
const h = await ci.getLatestHistory(348288);
// 2. 若非终态，用 CronCreate 注册定时任务（如 */2 * * * *）
//    prompt 内写明：
//    "用 qianliu-ci 的 getLatestHistory 查 pipeline 348288 最新状态并汇报；
//     若 isTerminalStatus(status) 为 true，给出最终汇总并用 CronDelete 取消本任务（job id=XXX），
//     避免无限轮询。重复的 ongoing 状态可简短汇报，状态变化时重点标注。"
```

### 用法 B：用独立脚本后台跑（脱离会话）

```bash
# 前台跑，每 60 秒轮询，到终态自动停
node ~/.claude/skills/qianliu-ci/scripts/ci_watch.js 348288 60

# 后台跑，输出写日志
nohup node ~/.claude/skills/qianliu-ci/scripts/ci_watch.js 348288 60 > watch.log 2>&1 &

# 只查一次
node ~/.claude/skills/qianliu-ci/scripts/ci_watch.js 348288 30 --once

# 一直轮询直到 Ctrl+C（即使已到终态）
node ~/.claude/skills/qianliu-ci/scripts/ci_watch.js 348288 60 --watch
```

退出码：终态 success → 0；终态 fail → 1；参数/认证错误 → 2。

## 触发构建 - 完整交互流程（手动五步走）

**必须严格按以下五步走，不能跳步：**

### 第一步：展示仓库列表，让用户选择

```javascript
const fp    = ci.formatPipeline(await ci.getPipelineById(342229));
const repos = await ci.getRepos(fp.version_id);
const list  = ci.formatRepos(repos);
// list[i].index, list[i].name, list[i].git_url
// 展示给用户，等用户选择一个仓库
```

### 第二步：询问用户使用「分支」还是「标签」

直接问用户："你想用分支构建，还是标签构建？"

### 第三步：展示分支或标签列表，让用户选择

```javascript
// 分支模式（可传搜索词 search）
const branches = await ci.getBranches('https://git.sangfor.com/vs/VSAI-playground.git', '');
// 标签模式
const tags = await ci.getTags('https://git.sangfor.com/vs/VSAI-playground.git');
```

### 第四步：查询流水线变量，如有需填写的则问用户

```javascript
const vars  = await ci.getPipelineVariables(342229);
const fvars = ci.formatVariables(vars);
// fvars[i].key, fvars[i].value, fvars[i].description, fvars[i].is_ask
// 如有 is_ask=true 的变量，展示给用户确认/修改；如无，跳过此步
```

### 第五步：确认后触发构建

```javascript
// 分支构建
const res = await ci.startPipeline(342229, {
  gitUrl:    'https://git.sangfor.com/vs/VSAI-playground.git',
  gitBranch: 'feature-newapi-45597',
  gitTag:    '',
  variables: [{ key: 'FOO', value: 'bar' }],
});

// 标签构建
const res = await ci.startPipeline(342229, {
  gitUrl:  'https://git.sangfor.com/vs/VSAI-playground.git',
  gitBranch: '',
  gitTag:  'v1.2.3',
});

if (res.success) console.log('构建已触发, history_id:', res.data?.pipeline_history_id);
```

## 查看并分析任务日志

```javascript
// 1. 从 formatDetail 拿到 task.id
const detail = await ci.getPipelineDetail(fp.last_history_id);
const stages = ci.formatDetail(detail);
const taskId = stages[0].tasks[0].id;

// 2. 全量模式（推荐分析失败原因）
const fullResult = await ci.getTaskLogs(taskId, { full: true });

// 3. 普通模式（适合实时查看）
const result = await ci.getTaskLogs(taskId, {
  lastStatus: 'ongoing',  // ongoing / success / fail
  script: 'main',          // main（默认）/ before / after
  pipelineId: fp.id,
});

// 4. 运行时环境变量（辅助诊断）
const runVars = await ci.getTaskRunVariables(taskId);
```

### 日志获取策略

- **优先使用全量模式**（`full: true`）分析失败任务，避免关键报错被截断
- 普通模式适合任务仍在运行时实时查看
- 如普通模式返回 `isCut=true`，改用全量模式

### 日志分析要点

拿到日志后直接分析内容，重点关注：
- `ERROR`、`FAIL`、`panic`、`fatal`、`exit status` 等关键词
- 测试失败：列出失败的测试用例名称和失败原因
- 编译失败：列出具体报错文件和行号
- 超时/网络问题：如 `timeout`、`connection refused`

## 直接通过流水线地址获取详情

当用户直接提供流水线地址（如 `http://devops.sangfor.com/ci/pipeline/319339?versionId=7237&pipelineIndex=15557`）：

```javascript
// 1. 通过历史记录接口查找 pipelineIndex 对应的 history_id
const list = await ci.getPipelineHistoryList(319339);
const found = list.find(h => h.index === 15557);
// found.id 就是 history_id

// 2. 用找到的 history_id 获取详情
const detail = await ci.getPipelineDetail(found.id, 319339, {
  queryPart: 'versionId=7237&pipelineIndex=15557'
});
const stages = ci.formatDetail(detail);
```

## 操作任务

```javascript
// 触发单个任务
await ci.startTask(123456);
// 重试
await ci.startTask(123456, { isRetry: true });

// 获取任务配置
const config = await ci.getTaskConfig(taskId);

// 修改任务配置
const res = await ci.updateTask(21185033, {
  content: {
    template: 'script',
    shell: 'npm run build',
    before_shell: '',
    after_shell: '',
    variables: [],
    cache: { policy: 'pull-push', cache_paths: [] },
  },
  image: 'cicd_2708/sdl/llm_sast:v0.1',
  pipeline_id: 330573,
  // ... 其他字段见 references/api-reference.md
});
```

**常用修改场景：**

| 场景 | 修改字段 |
|------|---------|
| 改执行脚本 | `content.shell` |
| 改 Docker 镜像 | `image` |
| 加前置/后置脚本 | `content.before_shell` / `content.after_shell` |
| 改触发模式 | `trigger_mode`（`auto`/`manual`） |
| 改分支过滤 | `trigger_condition_branch` |
| 添加环境变量 | `content.variables` |
| 配置缓存 | `content.cache` |

## CLI 入口

所有操作均提供统一 CLI 入口，避免 `node -e` 导致的 shell 转义问题：

```bash
# 查询
node ~/.claude/skills/qianliu-ci/scripts/cli.js query <pipelineId>
node ~/.claude/skills/qianliu-ci/scripts/cli.js query <pipelineId> --index <idx> --version-id <vid>
node ~/.claude/skills/qianliu-ci/scripts/cli.js history <pipelineId>
node ~/.claude/skills/qianliu-ci/scripts/cli.js latest <pipelineId>     # 最近一次执行（不受 product 隔离限制）

# 日志
node ~/.claude/skills/qianliu-ci/scripts/cli.js logs <taskId> --full

# 仓库/分支
node ~/.claude/skills/qianliu-ci/scripts/cli.js repos <versionId>
node ~/.claude/skills/qianliu-ci/scripts/cli.js branches <gitUrl>

# 触发
node ~/.claude/skills/qianliu-ci/scripts/cli.js start <pipelineId> --git-url <url> --git-branch <branch>
node ~/.claude/skills/qianliu-ci/scripts/cli.js start-task <taskId> [--retry]
node ~/.claude/skills/qianliu-ci/scripts/cli.js start-all-manual <pipelineId>   # 事后批量触发所有未成功 manual 任务

# 监控（独立进程，到终态自动停）
node ~/.claude/skills/qianliu-ci/scripts/cli.js watch <pipelineId> [intervalSec] [--once] [--watch] [--auto] [--history <historyId>]

# MR
node ~/.claude/skills/qianliu-ci/scripts/cli.js mr-pipelines <projectId> <mergeIid>
```

完整命令列表见 `references/api-reference.md`

## 注意事项

- `pipelineIndex` 是流水线内部的执行序号，**不是** `history_id`，需要通过历史记录接口转换
- 当用户直接提供 URL 时，`getPipelineDetail` 的 referer 使用完整的 URL（包含查询参数）
- 触发构建时**必须走完五步**，不能直接跳到第五步
- 所有 Bash 调用优先走 `scripts/cli.js`，避免 `node -e` 转义问题
- `getPipelineById` / `getLatestHistory` 均直接通过历史记录接口查询，不受 product 权限隔离限制
- 监控到达终态后**必须 `CronDelete` 自身 cron**，避免无限轮询刷屏
