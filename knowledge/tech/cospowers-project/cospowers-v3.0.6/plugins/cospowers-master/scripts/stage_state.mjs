#!/usr/bin/env node
/**
 * 阶段状态 CLI —— 状态文件的运行期写入通道。master 立项时按所选 SOP 生成
 * `.cospowers/stage-state.json`（见 stage_lib.createState），本脚本直接读取该固定路径
 * 判断状态流转，SOP 从状态文件读取，无需任何标识参数。
 * 所有校验与原子写入在 stage_lib.transition 内完成。
 *
 *
 *   node stage_state.mjs next
 *   node stage_state.mjs start <stageId>
 *   node stage_state.mjs done  <stageId>
 *   node stage_state.mjs fail  <stageId> "<原因>"
 *   node stage_state.mjs reset <stageId>
 *   node stage_state.mjs resume <stageId>
 *   node stage_state.mjs reopen <stageId>   # done → running，修订已发布产物
 *   node stage_state.mjs list
 *
 * 成功 exit 0；参数或约束错误 exit 1 并在 stderr 给出中文原因。
 */

import {
  StageError, findSop, listState, loadConfig, loadState, nextStage,
  progressLine, resolveProjectDir, transition, validateState,
} from './stage_lib.mjs';

const projectDir = resolveProjectDir();
const argv = process.argv.slice(2);
const SUBCOMMANDS = new Set(['next', 'start', 'done', 'fail', 'reset', 'resume', 'reopen', 'list']);

function fail(message) {
  console.error(`**⛔ 阶段状态操作失败** —— ${message}`);
  process.exit(1);
}

const [cmd, ...rest] = argv;
if (!SUBCOMMANDS.has(cmd)) {
  fail('用法：stage_state.mjs next|start|done|fail|reset|resume|reopen|list …（见文件头注释）。');
}

try {
  switch (cmd) {
    case 'next': {
      const { config } = loadConfig(projectDir);
      const { state, statePath } = loadState(projectDir);
      const sop = findSop(config, state.sopId);
      const errors = validateState(state, sop);
      if (errors.length) fail(`状态文件不满足约束 —— \`${statePath}\`：\n${errors.map((e) => `- ${e}`).join('\n')}`);
      const n = nextStage(state, sop);
      console.log(JSON.stringify({ sopId: sop.id, ...n, progress: progressLine(state, sop) }));
      break;
    }
    case 'start':
    case 'done':
    case 'fail':
    case 'reset':
    case 'resume':
    case 'reopen': {
      const [stageId, error] = rest;
      if (!stageId) fail(`用法：stage_state.mjs ${cmd} <stageId>${cmd === 'fail' ? ' "<原因>"' : ''}`);
      const r = transition({ projectDir, stageId, action: cmd, error });
      console.log(`**✅ 阶段 \`${stageId}\` 已更新为 \`${r.state.stages[stageId].status}\`** —— \`${r.statePath}\`。当前进度：${progressLine(r.state, r.sop)}。`);
      break;
    }
    case 'list': {
      const items = listState(projectDir);
      if (items.length === 0) console.log('（未发现状态文件 .cospowers/stage-state.json）');
      for (const it of items) console.log(`- SOP \`${it.sopId}\`，进度 ${it.progress}`);
      break;
    }
    default:
      fail(`未知子命令 \`${cmd}\`。`);
  }
} catch (e) {
  if (e instanceof StageError) fail(e.message);
  throw e;
}
