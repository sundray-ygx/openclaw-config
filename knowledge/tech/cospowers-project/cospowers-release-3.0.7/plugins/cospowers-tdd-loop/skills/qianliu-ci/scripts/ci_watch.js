'use strict';

/**
 * 千流CI 流水线监控脚本（独立运行，脱离 Claude 会话）
 *
 * 用法:
 *   node ci_watch.js <pipelineId> [intervalSeconds] [--once] [--watch] [--auto] [--history HISTORY_ID]
 *
 * 模式:
 *   默认        定期轮询，检测到终态(success/fail/canceled...)后打印汇总并退出
 *   --once      只查一次打印结果后退出
 *   --watch     即使到达终态也继续，直到用户 Ctrl+C
 *   --auto      接力触发：每轮扫描阶段/任务，把"前序阶段已 success 且自身为 manual+unexecuted"
 *               的任务自动触发掉（先提示后触发），再继续监控直到终态
 *   --history   用固定的 history_id 轮询监控（不自动触发 manual 任务），到终态汇总退出。
 *               配合 --once 可只查一次指定历史。适合后台写日志，由对话内 cron 读日志汇报。
 *
 * 退出码:
 *   0  正常结束 / 终态为 success 或未触发终态
 *   1  终态为 fail（便于接入告警链路）
 *   2  参数错误 / 认证失败
 *
 * 示例:
 *   node ci_watch.js 348288 60           # 每 60s 轮询，到终态自动停
 *   node ci_watch.js 348288 30 --once    # 只查一次
 *   node ci_watch.js 348288 60 --watch   # 一直轮询直到 Ctrl+C
 *   nohup node ci_watch.js 348288 60 > watch.log 2>&1 &   # 后台跑
 */

const path = require('path');
const ci   = require(path.join(__dirname, 'ci_api'));

// ── 参数解析 ─────────────────────────────────────────────────
function parseArgs(argv) {
  const positional = [];
  const flags = { once: false, watch: false, auto: false, history: false, help: false };
  let historyId = null;
  const args = argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--once' || a === '-1') flags.once = true;
    else if (a === '--watch') flags.watch = true;
    else if (a === '--auto') flags.auto = true;
    else if (a === '-h' || a === '--help') flags.help = true;
    else if (a === '--history') {
      if (i + 1 >= args.length) {
        console.error('[error] --history 后需要跟一个 history_id');
        process.exit(2);
      }
      historyId = Number(args[++i]);
      if (!Number.isInteger(historyId) || historyId <= 0) {
        console.error(`[error] history_id 必须是正整数，收到: ${args[i]}`);
        process.exit(2);
      }
      flags.history = true;  // 标记为固定 history_id 模式
    } else if (a.charAt(0) === '-') {
      // 未知 flag，忽略但记录
      console.error(`[warn] 忽略未知参数: ${a}`);
    } else {
      positional.push(a);
    }
  }
  return { positional, flags, historyId };
}

function usage() {
  console.log(`用法: node ci_watch.js <pipelineId> [intervalSeconds] [--once] [--watch] [--auto]

  pipelineId        流水线 ID（必填）
  intervalSeconds   轮询间隔秒数，默认 60
  --once            只查一次后退出
  --watch           到达终态也继续，直到 Ctrl+C
  --auto            接力触发：自动触发流水线中"前序阶段已 success 且自身为 manual+unexecuted"
                    的任务（先提示后触发），适合"帮我触发流水线 X 并持续监控"场景

示例:
  node ci_watch.js 348288 60
  node ci_watch.js 348288 30 --once
  node ci_watch.js 348288 30 --auto
  nohup node ci_watch.js 348288 60 > watch.log 2>&1 &`);
}

// ── 时间戳前缀 ───────────────────────────────────────────────
function ts() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// ── 单次查询并打印 ───────────────────────────────────────────
// 返回 { history, changed, prevStatus }
async function pollOnce(pipelineId, prevStatus) {
  const h = await ci.getLatestHistory(pipelineId);
  if (!h) {
    console.log(`[${ts()}] 流水线 ${pipelineId} 无执行历史`);
    return { history: null, changed: false, prevStatus: null };
  }
  const changed = prevStatus !== null && prevStatus !== h.status;
  const arrow = changed ? `  (变化: ${prevStatus} → ${h.status})` : '';
  console.log(`[${ts()}] ${h.status_icon} ${h.status}  #${h.index}  执行人:${h.executor}  触发:${h.time}  耗时:${h.cost}${arrow}`);
  return { history: h, changed, prevStatus: h.status };
}

// ── --history 模式：固定 history_id 单次查询并打印阶段/任务进展 ──
// 返回 { history, changed, prevStatus }
// 与 pollOnce 区别：用 getHistoryById 精确查指定构建，并额外打印每个 stage/task 状态，
// 标注 manual 待触发任务。不触发任何任务（触发留给对话内询问用户）。
async function pollHistoryOnce(pipelineId, historyId, prevStatus, prevStageFingerprint) {
  const h = await ci.getHistoryById(pipelineId, historyId);
  const changed = prevStatus !== null && prevStatus !== h.status;
  const arrow = changed ? `  (变化: ${prevStatus} → ${h.status})` : '';
  console.log(`[${ts()}] ${h.status_icon} ${h.status}  #${h.index}  history_id:${h.history_id}  耗时:${h.cost || '进行中'}${arrow}`);

  // 打印阶段/任务进展（仅当指纹变化时打印，避免重复刷屏）
  let detail;
  try {
    detail = await ci.getPipelineDetail(h.history_id, h.pipeline_id);
  } catch (e) {
    console.error(`[${ts()}] [warn] 获取详情失败 — ${e.message}`);
    return { history: h, changed, prevStatus: h.status, stageFingerprint: prevStageFingerprint };
  }
  const stages = ci.formatDetail(detail);
  const lines = [];
  stages.forEach((s) => {
    (s.tasks || []).forEach((t) => {
      const manual = t.is_manual ? '[manual]' : '[auto]';
      lines.push(`  阶段${s.index} ${s.name} | ${s.status_icon} ${s.status} > 任务 ${t.name} ${t.status_icon} ${t.status} ${manual} id=${t.id}`);
    });
  });
  const fingerprint = lines.join('\n');
  if (fingerprint !== prevStageFingerprint) {
    console.log(fingerprint);
  }
  return { history: h, changed, prevStatus: h.status, stageFingerprint: fingerprint };
}

// ── 终态汇总 ─────────────────────────────────────────────────
function printSummary(h) {
  console.log('─'.repeat(60));
  console.log(`[${ts()}] 流水线 ${h.pipeline_id} 已到达终态`);
  console.log(`  状态:   ${h.status_icon} ${h.status}`);
  console.log(`  执行序号: #${h.index}`);
  console.log(`  执行人: ${h.executor}`);
  console.log(`  触发时间: ${h.time}`);
  console.log(`  耗时:   ${h.cost}`);
  console.log(`  history_id: ${h.history_id}`);
  console.log(`  链接:   ${h.url}`);
  console.log('─'.repeat(60));
}

// ── 接力触发：自动触发流水线中等待手动触发的任务 ─────────────
// 在 --auto 模式下每轮调用。找出"前序阶段已 success 且自身为 manual+unexecuted"的任务，
// 逐个提示并 startTask 触发。用 fired Set 去重，避免对同一任务重复触发。
async function autoFireManualTasks(history, fired) {
  if (!history || !history.history_id) return;
  let stages;
  try {
    const detail = await ci.getPipelineDetail(history.history_id, history.pipeline_id);
    stages = ci.formatDetail(detail);
  } catch (e) {
    console.error(`[${ts()}] [warn] 获取流水线详情失败，跳过本轮接力判断 — ${e.message}`);
    return;
  }

  const manuals = ci.getManualTasks(stages);
  for (const m of manuals) {
    if (fired.has(m.task_id)) continue;  // 幂等：已触发过的不再触发
    console.log(`[${ts()}] [接力] 阶段"${m.stage_name}"的任务"${m.task_name}"（task_id=${m.task_id}）需要手动触发，即将为你触发...`);
    try {
      const res = await ci.startTask(m.task_id);
      if (res && res.success) {
        fired.add(m.task_id);
        console.log(`[${ts()}] [接力] ✓ 已触发 task_id=${m.task_id}`);
      } else {
        const msg = (res && (res.message || res.msg)) || '未知原因';
        console.log(`[${ts()}] [接力] ✗ 触发失败 task_id=${m.task_id} — ${msg}`);
        // 失败不加 fired，下轮可重试
      }
    } catch (e) {
      console.error(`[${ts()}] [接力] ✗ 触发异常 task_id=${m.task_id} — ${e.message}`);
    }
  }
}

// ── 失败时拉取错误日志并打印 ─────────────────────────────────
// 流水线到达 fail 终态时调用：找出失败任务，拉取日志末尾 1000 行，提取关键错误行打印。
// 只取末尾 1000 行（失败根因几乎总在末尾），避免超大日志拖慢/撑爆。
// 这样监控退出时不仅告知"失败了"，还直接给出失败原因。
async function printFailureLogs(history) {
  if (!history || !history.history_id || !/fail/i.test(history.status || '')) return;
  console.log(`[${ts()}] [失败日志] 正在拉取失败任务错误日志（末尾1000行）...`);
  let logs;
  try {
    logs = await ci.getFailedTaskLogs(history.pipeline_id, history.history_id);
  } catch (e) {
    console.error(`[${ts()}] [失败日志] 拉取失败任务日志异常 — ${e.message}`);
    return;
  }
  if (!logs.length) {
    console.log(`[${ts()}] [失败日志] 未找到失败任务（可能失败标记在阶段级，无 task 日志可取）`);
    return;
  }
  for (const l of logs) {
    console.log('─'.repeat(60));
    console.log(`[失败日志] 阶段"${l.stage_name}" > 任务"${l.task_name}"（task_id=${l.task_id}, status=${l.status}）`);
    const lines = (l.log || '').split('\n');
    console.log(`[失败日志] 取日志末尾 ${lines.length} 行，关键错误行如下：`);
    const keyLines = lines
      .filter(x => /error|ERROR|fail|FAIL|exception|Exception|fatal|FATAL|panic|exit status|timeout|refused|denied|cannot|No such/i.test(x))
      .slice(-12);
    if (keyLines.length) {
      keyLines.forEach(x => console.log(`  ${x.slice(0, 200)}`));
    } else {
      // 没匹配到关键词，打印末尾若干行兜底
      console.log('  (未匹配到明显错误关键词，末尾日志：)');
      lines.slice(-15).forEach(x => console.log(`  ${x.slice(0, 200)}`));
    }
  }
  console.log('─'.repeat(60));
}

// ── 主流程 ───────────────────────────────────────────────────
async function main() {
  const { positional, flags, historyId } = parseArgs(process.argv);

  if (flags.help || positional.length === 0) {
    usage();
    process.exit(flags.help ? 0 : 2);
  }

  const pipelineId = Number(positional[0]);
  if (!Number.isInteger(pipelineId) || pipelineId <= 0) {
    console.error(`[error] pipelineId 必须是正整数，收到: ${positional[0]}`);
    process.exit(2);
  }

  const intervalSec = positional[1] ? Number(positional[1]) : 60;
  if (!Number.isFinite(intervalSec) || intervalSec < 1) {
    console.error(`[error] intervalSeconds 必须是 >=1 的数字，收到: ${positional[1]}`);
    process.exit(2);
  }

  if (flags.once && flags.watch) {
    console.error('[error] --once 与 --watch 不能同时使用');
    process.exit(2);
  }
  if (flags.auto && (flags.once || flags.watch)) {
    console.error('[error] --auto 与 --once/--watch 不能同时使用');
    process.exit(2);
  }

  const mode = flags.auto ? 'auto' : flags.once ? 'once' : flags.watch ? 'watch' : 'auto-stop';
  const intervalMs = intervalSec * 1000;
  console.log(`[info] 监控流水线 ${pipelineId}，间隔 ${intervalSec}s，模式: ${mode}`);
  if (flags.auto) {
    console.log('[info] --auto 模式：自动触发"前序阶段已 success 且自身为 manual+unexecuted"的任务');
  }

  let prevStatus = null;
  let pollCount = 0;
  const fired = new Set();  // --auto 模式下已接力触发过的 task_id，幂等去重

  // --once: 查一次即退
  if (flags.once) {
    try {
      const { history } = await pollOnce(pipelineId, null);
      if (history && ci.isTerminalStatus(history.status)) {
        printSummary(history);
        if (/fail/i.test(history.status || '')) {
          await printFailureLogs(history);
        }
        process.exit(history.status === 'fail' || history.status === 'failed' ? 1 : 0);
      }
    } catch (e) {
      handleError(e);
      process.exit(2);
    }
    process.exit(0);
  }

  // --history：固定 history_id 轮询，不触发 manual 任务，到终态汇总退出
  if (flags.history) {
    console.log(`[info] --history 模式：监控固定 history_id=${historyId}，不触发 manual 任务（留给对话内询问）`);
    let prevStatus = null;
    let prevFingerprint = null;
    let pollCount = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      pollCount++;
      try {
        const { history, stageFingerprint } = await pollHistoryOnce(pipelineId, historyId, prevStatus, prevFingerprint);
        if (history) {
          prevStatus = history.status;
          prevFingerprint = stageFingerprint;
          if (ci.isTerminalStatus(history.status)) {
            printSummary(history);
            // 失败时拉取失败日志
            if (/fail/i.test(history.status || '')) {
              await printFailureLogs(history);
            }
            process.exit(history.status === 'fail' || history.status === 'failed' ? 1 : 0);
          }
        }
      } catch (e) {
        handleError(e);
        if (/认证失败|401/.test(e.message)) process.exit(2);
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
      if (pollCount % 5 === 0) {
        console.log(`[${ts()}] ...仍在监控 history_id=${historyId}（已轮询 ${pollCount} 次）`);
      }
    }
  }

  // 周期轮询
  // eslint-disable-next-line no-constant-condition
  while (true) {
    pollCount++;
    try {
      const { history } = await pollOnce(pipelineId, prevStatus);
      if (history) {
        // --auto：每轮接力触发等待手动触发的任务（仅在前序阶段已 success 时触发）
        if (flags.auto) {
          await autoFireManualTasks(history, fired);
        }
        prevStatus = history.status;
        if (ci.isTerminalStatus(history.status) && !flags.watch) {
          printSummary(history);
          // 失败时拉取并打印失败任务的错误日志
          if (/fail/i.test(history.status || '')) {
            await printFailureLogs(history);
          }
          process.exit(history.status === 'fail' || history.status === 'failed' ? 1 : 0);
        }
      }
    } catch (e) {
      handleError(e);
      // 网络错时不立即退出，等下一轮重试（除非是认证错误）
      if (/认证失败|401/.test(e.message)) process.exit(2);
    }

    // 等待下一轮
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
    // 友好提示（每 5 轮打一次心跳，避免长时间静默）
    if (pollCount % 5 === 0) {
      console.log(`[${ts()}] ...仍在监控（已轮询 ${pollCount} 次）`);
    }
  }
}

function handleError(e) {
  const msg = e.message || String(e);
  if (/认证失败|401/.test(msg)) {
    console.error(`[${ts()}] [error] 认证失败：请检查 ~/.qianliu/config.json 里的 ipd.token 是否有效 — ${msg}`);
  } else if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|Network Error|timeout/i.test(msg)) {
    console.error(`[${ts()}] [warn] 网络错误，将在下个周期重试 — ${msg}`);
  } else {
    console.error(`[${ts()}] [error] ${msg}`);
  }
}

main().catch((e) => {
  handleError(e);
  process.exit(2);
});
