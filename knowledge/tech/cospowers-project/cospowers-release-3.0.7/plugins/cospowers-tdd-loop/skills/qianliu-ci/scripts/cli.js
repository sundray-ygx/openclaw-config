#!/usr/bin/env node
/**
 * cli.js — qianliu-ci 统一 CLI 入口
 *
 * 所有操作均可通过此文件直接从命令行调用：
 *   node cli.js <action> [args...] [flags...]
 *
 * 避免使用 node -e 直接调用 ci_api.js。
 */
'use strict';

const path = require('path');
const os   = require('os');
const fs   = require('fs');
const homeDir = os.homedir();
const claudeDir  = path.join(homeDir, '.claude');
const costricDir = path.join(homeDir, '.costrict');
const skillsDir  = fs.existsSync(claudeDir) ? '.claude' : '.costrict';
const api = require(path.join(homeDir, skillsDir, 'skills/qianliu-ci/scripts/ci_api'));

// ── 参数解析 ──────────────────────────────────────────────────

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  let i = 0;

  while (i < argv.length) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        flags[key] = argv[++i];
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
    i++;
  }

  return { positional, flags };
}

// ── Actions 定义 ─────────────────────────────────────────────

const ACTIONS = {

  // ── 查询流水线 ──────────────────────────────────────────
  'query': {
    minArgs: 1,
    desc: '查询流水线状态',
    usage: 'query <pipelineId> [--index <pipelineIndex> --version-id <versionId>]',
    async run(pos, flags) {
      const pipelineId = Number(pos[0]);
      const pipelineIndex = flags.pipelineIndex ? Number(flags.pipelineIndex) : null;
      const versionId = flags.versionId || '';

      let p;
      if (pipelineIndex) {
        // 通过 index 查找 history_id
        const list = await api.getPipelineHistoryList(pipelineId);
        const found = list.find(h => h.index === pipelineIndex);
        if (!found) throw new Error(`未找到 pipelineIndex=${pipelineIndex}`);
        p = found;
        const detail = await api.getPipelineDetail(found.id, pipelineId, {
          queryPart: versionId ? `versionId=${versionId}&pipelineIndex=${pipelineIndex}` : '',
        });
        const stages = api.formatDetail(detail);
        console.log('流水线:', pipelineId, '| 执行序号:', pipelineIndex);
        console.log('状态:', api.statusIcon(found.last_status), found.last_status);
        console.log('执行人:', found.last_executor);
        console.log('时间:', found.last_execution_time);
        console.log('耗时:', found.last_cost_seconds || '-');
        console.log('分支:', found.default_branch);
        console.log('触发:', found.trigger_event);
        console.log('\n阶段详情:');
        stages.forEach(s => {
          console.log(`  ${s.status_icon} ${s.name} (${s.status})`);
          s.tasks.forEach(t => console.log(`    ${t.status_icon} #${t.id} ${t.name} (${t.status})`));
        });
      } else {
        p = await api.getPipelineById(pipelineId);
        const fp = api.formatPipeline(p);
        console.log(JSON.stringify(fp, null, 2));
        if (fp.last_history_id) {
          const detail = await api.getPipelineDetail(fp.last_history_id, fp.id);
          const stages = api.formatDetail(detail);
          console.log('\n阶段详情:');
          stages.forEach(s => {
            console.log(`  ${s.status_icon} ${s.name} (${s.status})`);
            s.tasks.forEach(t => console.log(`    ${t.status_icon} #${t.id} ${t.name} (${t.status})`));
          });
        }
      }
    },
  },

  // ── 获取阶段/任务详情 ────────────────────────────────────
  'detail': {
    minArgs: 2,
    desc: '获取某次执行的阶段/任务详情',
    usage: 'detail <historyId> <pipelineId> [--version-id <vid> --pipeline-index <idx>]',
    async run(pos, flags) {
      const historyId = Number(pos[0]);
      const pipelineId = Number(pos[1]);
      const opts = {};
      if (flags.versionId && flags.pipelineIndex) {
        opts.queryPart = `versionId=${flags.versionId}&pipelineIndex=${flags.pipelineIndex}`;
      }
      const detail = await api.getPipelineDetail(historyId, pipelineId, opts);
      const stages = api.formatDetail(detail);
      console.log(JSON.stringify(stages, null, 2));
    },
  },

  // ── 查日志 ──────────────────────────────────────────────
  'logs': {
    minArgs: 1,
    desc: '获取任务日志',
    usage: 'logs <taskId> [--full] [--pipeline-id <id>] [--script main|before|after]',
    async run(pos, flags) {
      const taskId = Number(pos[0]);
      const result = await api.getTaskLogs(taskId, {
        full: flags.full === 'true' || flags.full === true,
        lastStatus: flags.lastStatus || '',
        script: flags.script || 'main',
        pipelineId: flags.pipelineId ? Number(flags.pipelineId) : 0,
      });
      console.log(result.log);
      if (result.isCut) console.error('(日志被截断，使用 --full 获取完整日志)');
    },
  },

  // ── 获取仓库列表 ────────────────────────────────────────
  'repos': {
    minArgs: 1,
    desc: '获取版本下的仓库列表',
    usage: 'repos <versionId>',
    async run(pos) {
      const repos = await api.getRepos(Number(pos[0]));
      const list = api.formatRepos(repos);
      list.forEach(r => console.log(`${r.index}. ${r.name}\n   ${r.git_url}`));
    },
  },

  // ── 获取分支列表 ────────────────────────────────────────
  'branches': {
    minArgs: 1,
    desc: '获取仓库分支列表',
    usage: 'branches <gitUrl> [--search <keyword>]',
    async run(pos, flags) {
      const branches = await api.getBranches(pos[0], flags.search || '');
      branches.forEach((b, i) => console.log(`${i + 1}. ${b}`));
    },
  },

  // ── 获取标签列表 ────────────────────────────────────────
  'tags': {
    minArgs: 1,
    desc: '获取仓库标签列表',
    usage: 'tags <gitUrl>',
    async run(pos) {
      const tags = await api.getTags(pos[0]);
      tags.forEach((t, i) => console.log(`${i + 1}. ${t}`));
    },
  },

  // ── 获取流水线变量 ──────────────────────────────────────
  'variables': {
    minArgs: 1,
    desc: '获取流水线变量',
    usage: 'variables <pipelineId>',
    async run(pos) {
      const vars = await api.getPipelineVariables(Number(pos[0]));
      const fvars = api.formatVariables(vars);
      fvars.forEach(v => {
        const ask = v.is_ask ? ' [需填写]' : '';
        console.log(`${v.key}=${v.value}${ask}`);
        if (v.description) console.log(`  说明: ${v.description}`);
      });
    },
  },

  // ── 触发构建 ────────────────────────────────────────────
  'start': {
    minArgs: 1,
    desc: '触发流水线构建',
    usage: 'start <pipelineId> --git-url <url> --git-branch <branch> [--git-tag <tag>] [--variables \'[{"key":"FOO","value":"bar"}]\']',
    async run(pos, flags) {
      if (!flags.gitUrl) throw new Error('--git-url 必填');
      const variables = flags.variables ? JSON.parse(flags.variables) : [];
      const res = await api.startPipeline(Number(pos[0]), {
        gitUrl: flags.gitUrl,
        gitBranch: flags.gitBranch || '',
        gitTag: flags.gitTag || '',
        variables,
      });
      if (res.success) {
        console.log('构建已触发, history_id:', res.data?.pipeline_history_id);
      } else {
        console.error('触发失败:', res.message);
      }
    },
  },

  // ── 触发单个任务 ────────────────────────────────────────
  'start-task': {
    minArgs: 1,
    desc: '触发单个任务或重试',
    usage: 'start-task <taskId> [--retry]',
    async run(pos, flags) {
      const res = await api.startTask(Number(pos[0]), { isRetry: flags.retry === 'true' });
      if (res.success) {
        console.log(flags.retry ? '任务已重试' : '任务已触发');
      } else {
        console.error('操作失败:', res.message);
      }
    },
  },

  // ── 修改任务配置 ────────────────────────────────────────
  'update-task': {
    minArgs: 1,
    desc: '修改任务配置（复杂配置，建议传 --config-file <json文件路径>）',
    usage: 'update-task <taskId> --config-file <path> [--pipeline-id <id>]',
    async run(pos, flags) {
      const taskId = Number(pos[0]);
      if (!flags.configFile) throw new Error('--config-file 必填');
      const config = JSON.parse(fs.readFileSync(flags.configFile, 'utf8'));
      const res = await api.updateTask(taskId, config, flags.pipelineId ? Number(flags.pipelineId) : 0);
      if (res.success) {
        console.log('任务配置已更新');
      } else {
        console.error('更新失败:', res.message);
      }
    },
  },

  // ── 获取任务配置 ────────────────────────────────────────
  'get-task-config': {
    minArgs: 1,
    desc: '获取任务配置详情',
    usage: 'get-task-config <taskId> [--pipeline-id <id>]',
    async run(pos, flags) {
      const config = await api.getTaskConfig(Number(pos[0]), flags.pipelineId ? Number(flags.pipelineId) : 0);
      console.log(JSON.stringify(config, null, 2));
    },
  },

  // ── 通过 MR 查询流水线 ──────────────────────────────────
  'mr-pipelines': {
    minArgs: 2,
    desc: '通过 MR 查询关联流水线',
    usage: 'mr-pipelines <projectId> <mergeIid> [--gitlab-app code.sangfor.org]',
    async run(pos, flags) {
      const pipelines = await api.getMergeRequestPipelines(
        Number(pos[0]), Number(pos[1]), flags.gitlabApp || 'code.sangfor.org'
      );
      pipelines.forEach(p => {
        console.log(`- ${p.name}`);
        console.log(`  ${p.pipeline_url}`);
        p.stages.forEach(s => console.log(`  ${api.statusIcon(s.status)} ${s.name}`));
      });
    },
  },

  // ── 获取运行时变量 ──────────────────────────────────────
  'run-vars': {
    minArgs: 1,
    desc: '获取任务运行时注入的环境变量',
    usage: 'run-vars <taskId>',
    async run(pos) {
      const vars = await api.getTaskRunVariables(Number(pos[0]));
      vars.forEach(v => {
        console.log(`${v.key}=${v.value}`);
        if (v.description) console.log(`  说明: ${v.description}`);
      });
    },
  },

  // ── 查历史记录 ──────────────────────────────────────────
  'history': {
    minArgs: 1,
    desc: '查询流水线历史执行记录',
    usage: 'history <pipelineId> [--page 1 --per 20]',
    async run(pos, flags) {
      const list = await api.getPipelineHistoryList(Number(pos[0]), {
        page: flags.page ? Number(flags.page) : 1,
        per: flags.per ? Number(flags.per) : 20,
      });
      list.forEach(h => {
        const icon = api.statusIcon(h.last_status);
        console.log(`${icon} #${h.index} | ${h.last_execution_time} | ${h.last_executor} | ${h.default_branch} | ${h.last_cost_seconds || '-'}`);
        console.log(`   ${h.repo_url}`);
      });
    },
  },

  // ── 查最新一次执行 ──────────────────────────────────────
  'latest': {
    minArgs: 1,
    desc: '查询流水线最近一次执行（直查历史接口，不受 product 隔离限制）',
    usage: 'latest <pipelineId>',
    async run(pos) {
      const h = await api.getLatestHistory(Number(pos[0]));
      if (!h) {
        console.log('该流水线无执行历史');
        return;
      }
      console.log(`${h.status_icon} ${h.status}  #${h.index}`);
      console.log(`history_id: ${h.history_id}`);
      console.log(`执行人: ${h.executor}`);
      console.log(`触发时间: ${h.time}`);
      console.log(`耗时: ${h.cost}`);
      console.log(`仓库: ${h.repo_url}`);
      console.log(`分支/标签: ${h.default_branch}`);
      console.log(`链接: ${h.url}`);
      console.log(`终态: ${api.isTerminalStatus(h.status) ? '是' : '否（仍在跑）'}`);
    },
  },

  // ── 事后批量触发 manual 任务 ───────────────────────────
  'start-all-manual': {
    minArgs: 1,
    desc: '一次性触发流水线最近一次执行里所有"未成功"的 manual 任务',
    usage: 'start-all-manual <pipelineId>',
    async run(pos) {
      const results = await api.startAllManualTasks(Number(pos[0]));
      if (!results.length) {
        console.log('没有需要触发的 manual 任务（或流水线无执行历史）');
        return;
      }
      for (const r of results) {
        const tag = r.triggered ? '✓' : '✗';
        console.log(`${tag} 阶段"${r.stage_name}" > 任务"${r.task_name}" (task_id=${r.task_id}, 触发前状态: ${r.status}) — ${r.message}`);
      }
    },
  },

  // ── 监控独立运行（转发给 ci_watch.js） ─────────────────
  'watch': {
    minArgs: 1,
    desc: '监控流水线（独立进程，到终态自动停；--auto 自动接力触发 manual 任务）',
    usage: 'watch <pipelineId> [intervalSeconds] [--once] [--watch] [--auto] [--history <historyId>]',
    async run(pos, flags) {
      const { spawn } = require('child_process');
      const watchScript = path.join(__dirname, 'ci_watch.js');
      const args = [watchScript, ...pos];
      for (const [k, v] of Object.entries(flags)) {
        if (v === true) {
          args.push(`--${k.replace(/([A-Z])/g, '-$1').toLowerCase()}`);
        } else {
          args.push(`--${k.replace(/([A-Z])/g, '-$1').toLowerCase()}`, String(v));
        }
      }
      const child = spawn(process.execPath, args, { stdio: 'inherit' });
      child.on('exit', code => process.exit(code || 0));
    },
  },

  // ── 帮助 ────────────────────────────────────────────────
  'help': {
    minArgs: 0,
    desc: '显示帮助信息',
    usage: 'help [action]',
    run(pos) {
      const actionName = pos[0];
      if (actionName && ACTIONS[actionName]) {
        const a = ACTIONS[actionName];
        console.log(`\n${actionName} - ${a.desc}`);
        console.log(`用法: node cli.js ${a.usage}\n`);
        return;
      }
      console.log('\n用法: node cli.js <action> [args...] [flags...]\n');
      console.log('Actions:');
      Object.entries(ACTIONS).forEach(([name, a]) => {
        if (name === 'help') return;
        console.log(`  ${name.padEnd(16)} ${a.desc}`);
        console.log(`  ${' '.repeat(16)} ${'用法: ' + a.usage}`);
        console.log();
      });
    },
  },
};

// ── 入口 ──────────────────────────────────────────────────

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const actionName = positional[0];

  if (!actionName || !ACTIONS[actionName]) {
    ACTIONS.help.run([]);
    process.exit(1);
  }

  const action = ACTIONS[actionName];
  const args = positional.slice(1);

  if (args.length < action.minArgs) {
    console.error(`错误: ${actionName} 需要至少 ${action.minArgs} 个参数`);
    console.error(`用法: node cli.js ${action.usage}`);
    process.exit(1);
  }

  try {
    await action.run(args, flags);
  } catch (e) {
    console.error('错误:', e.message);
    process.exit(1);
  }
}

main();