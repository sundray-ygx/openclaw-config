# API 参考

## 模块路径

```javascript
const path = require('path');
const os   = require('os');
const fs   = require('fs');
const homeDir = os.homedir();
const skillsDir = fs.existsSync(path.join(homeDir, '.claude')) ? '.claude' : '.costrict';
const ci = require(path.join(homeDir, skillsDir, 'skills/qianliu-ci/scripts/ci_api'));
```

## 查询流水线

```javascript
// 通过 ID 获取流水线信息（不受 product 隔离限制）
const p = await ci.getPipelineById(323277);
const fp = ci.formatPipeline(p);
// fp.last_status, fp.last_execution_time, fp.last_executor, fp.last_cost
// fp.last_history_id, fp.version_id, fp.url

// 获取历史执行记录列表
const list = await ci.getPipelineHistoryList(323277, { page: 1, per: 20 });
// list[0].id (history_id), list[0].index, list[0].last_status, list[0].default_branch, ...

// 获取最近一次执行（直查历史接口，不受 product 隔离限制，监控场景优先用）
const h = await ci.getLatestHistory(323277);
// h.history_id, h.index, h.status, h.status_icon, h.executor, h.time, h.cost, h.repo_url, h.default_branch, h.url
// h 为 null 表示无执行历史

// 通过 history_id 精确定位某一次构建（监控本次触发不受新触发干扰）
const h2 = await ci.getHistoryById(323277, 123456);
// 同上字段；找不到会抛错

// 终态判断（监控轮询用）
ci.isTerminalStatus(h.status);  // true 表示已结束（success/fail/canceled/skipped/unexecuted）

// 获取阶段/任务详情
if (fp.last_history_id) {
  const detail  = await ci.getPipelineDetail(fp.last_history_id, fp.id);
  const stages  = ci.formatDetail(detail);
  // stages[i].name, stages[i].status, stages[i].status_icon
  // stages[i].tasks[j].id, stages[i].tasks[j].name, stages[i].tasks[j].status
  // stages[i].tasks[j].trigger_mode, stages[i].tasks[j].is_manual, stages[i].tasks[j].stage_id
}
```

## 按 pipelineIndex 查询特定历史

```javascript
// 当 URL 带 ?versionId=6605&pipelineIndex=2 时
const list = await ci.getPipelineHistoryList(350192);
const found = list.find(h => h.index === 2);
// found.id 就是 history_id

const detail = await ci.getPipelineDetail(found.id, 350192, {
  queryPart: 'versionId=6605&pipelineIndex=2'
});
const stages = ci.formatDetail(detail);
```

## 获取任务日志

```javascript
// 从 formatDetail 拿到 task.id
const taskId = stages[0].tasks[0].id;

// 全量模式（推荐分析失败原因）
const fullResult = await ci.getTaskLogs(taskId, { full: true });
// fullResult.log — 完整纯文本日志

// 普通模式（支持分页，适合实时查看）
const result = await ci.getTaskLogs(taskId, {
  lastStatus: 'ongoing',  // ongoing / success / fail
  script: 'main',         // main / before / after
  pipelineId: 323277,
});
// result.log, result.isCompleted, result.isCut, result.nextStart

// 运行时变量
const runVars = await ci.getTaskRunVariables(taskId);
// runVars[i].key, runVars[i].value
```

## 触发构建（五步流程）

### 第一步：获取仓库列表

```javascript
const fp = ci.formatPipeline(await ci.getPipelineById(342229));
const repos = await ci.getRepos(fp.version_id);
const list = ci.formatRepos(repos);
// list[i].index, list[i].name, list[i].git_url
```

### 第二步：询问用户用分支还是标签

### 第三步：获取分支/标签列表

```javascript
// 分支
const branches = await ci.getBranches('https://git.sangfor.com/vs/VSAI-playground.git', '');
// 标签
const tags = await ci.getTags('https://git.sangfor.com/vs/VSAI-playground.git');
```

### 第四步：获取流水线变量

```javascript
const vars = await ci.getPipelineVariables(342229);
const fvars = ci.formatVariables(vars);
// fvars[i].key, fvars[i].value, fvars[i].description, fvars[i].is_ask
```

### 第五步：触发构建

```javascript
// 分支构建
const res = await ci.startPipeline(342229, {
  gitUrl: 'https://git.sangfor.com/vs/VSAI-playground.git',
  gitBranch: 'feature-newapi-45597',
  gitTag: '',
  variables: [{ key: 'FOO', value: 'bar' }],
});

// 标签构建
const res = await ci.startPipeline(342229, {
  gitUrl: 'https://git.sangfor.com/vs/VSAI-playground.git',
  gitBranch: '',
  gitTag: 'v1.2.3',
});

if (res.success) console.log('构建已触发, history_id:', res.data?.pipeline_history_id);
```

## 操作任务

```javascript
// 触发单个任务
await ci.startTask(123456);                // 首次触发
await ci.startTask(123456, { isRetry: true }); // 重试

// 获取任务配置
const config = await ci.getTaskConfig(21185033);

// 修改任务配置
const res = await ci.updateTask(21185033, {
  content: {
    shell: 'npm run build',
    before_shell: '',
    after_shell: '',
    variables: [],
    cache: { policy: 'pull-push', cache_paths: [] },
  },
  name: '运行脚本',
  stage_id: 6026145,
  task_type: 'script',
  image: 'cicd_2708/sdl/llm_sast:v0.1',
  pipeline_id: 330573,
});
```

## 监控 / 接力触发 / 事后批量触发

```javascript
// 1. 找出可接力触发的 manual 任务（is_manual + 状态 unexecuted + 前序阶段全部 success）
const stages = ci.formatDetail(await ci.getPipelineDetail(historyId, pipelineId));
const manuals = ci.getManualTasks(stages);
// manuals[i].stage_index, stage_name, task_id, task_name

// 2. 找出失败任务（status 命中 /fail/i）
const failed = ci.getFailedTasks(stages);
// failed[i].stage_index, stage_name, task_id, task_name, status

// 3. 一次性拉所有失败任务的日志（末尾 1000 行，失败根因几乎总在末尾）
const logs = await ci.getFailedTaskLogs(pipelineId, historyId);
// logs[i].stage_name, task_name, status, log
// 传 { tailLines: 0 } 拿全量

// 4. 事后批量触发所有"未成功"的 manual 任务（流水线跑完后补触发）
const results = await ci.startAllManualTasks(pipelineId);
// results[i].stage_name, task_name, task_id, status, triggered, message
```

## 通过 MR 查流水线

```javascript
const pipelines = await ci.getMergeRequestPipelines(26932, 790);
// pipelines[i].name, pipelines[i].pipeline_url
// pipelines[i].stages[j].name, pipelines[i].stages[j].status

// 非默认 GitLab 实例
const pipelines = await ci.getMergeRequestPipelines(26932, 790, 'code.sangfor.org');
```

## CLI 入口

所有操作可通过统一 CLI 调用，避免 `node -e` 转义问题：

```bash
# 查询
node ~/.claude/skills/qianliu-ci/scripts/cli.js query <pipelineId>
node ~/.claude/skills/qianliu-ci/scripts/cli.js query <pipelineId> --index <idx> --version-id <vid>
node ~/.claude/skills/qianliu-ci/scripts/cli.js detail <historyId> <pipelineId>
node ~/.claude/skills/qianliu-ci/scripts/cli.js history <pipelineId>
node ~/.claude/skills/qianliu-ci/scripts/cli.js latest <pipelineId>     # 最近一次执行

# 日志
node ~/.claude/skills/qianliu-ci/scripts/cli.js logs <taskId> --full

# 触发构建（交互式五步仍通过 AI 引导）
node ~/.claude/skills/qianliu-ci/scripts/cli.js start <pipelineId> --git-url <url> --git-branch <branch>

# 任务
node ~/.claude/skills/qianliu-ci/scripts/cli.js start-task <taskId> --retry
node ~/.claude/skills/qianliu-ci/scripts/cli.js get-task-config <taskId>
node ~/.claude/skills/qianliu-ci/scripts/cli.js start-all-manual <pipelineId>   # 事后批量触发

# 监控（独立进程，到终态自动停；--auto 接力触发 manual 任务）
node ~/.claude/skills/qianliu-ci/scripts/cli.js watch <pipelineId> [intervalSec] [--once] [--watch] [--auto] [--history <historyId>]

# 仓库
node ~/.claude/skills/qianliu-ci/scripts/cli.js repos <versionId>
node ~/.claude/skills/qianliu-ci/scripts/cli.js branches <gitUrl>
node ~/.claude/skills/qianliu-ci/scripts/cli.js tags <gitUrl>

# 变量
node ~/.claude/skills/qianliu-ci/scripts/cli.js variables <pipelineId>
node ~/.claude/skills/qianliu-ci/scripts/cli.js run-vars <taskId>

# MR
node ~/.claude/skills/qianliu-ci/scripts/cli.js mr-pipelines <projectId> <mergeIid>

# 帮助
node ~/.claude/skills/qianliu-ci/scripts/cli.js help
```

## 独立监控脚本（脱离会话）

```bash
# 默认模式：定期轮询，到终态打印汇总后退出
node ~/.claude/skills/qianliu-ci/scripts/ci_watch.js <pipelineId> [intervalSec]

# 模式选项：
#   --once            只查一次后退出
#   --watch           到达终态也继续，直到 Ctrl+C
#   --auto            接力触发：自动触发流水线中"前序阶段已 success 且自身为 manual+unexecuted"的任务
#   --history <id>    固定盯着某次构建（不自动触发 manual 任务），适合后台写日志由对话 cron 读

# 退出码：终态 success → 0；终态 fail → 1；参数/认证错误 → 2

# 后台跑，输出写日志
nohup node ~/.claude/skills/qianliu-ci/scripts/ci_watch.js 348288 60 > watch.log 2>&1 &
```