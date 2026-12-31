#!/usr/bin/env node
'use strict';

// resolve_workflow_run.js —— autorun 下把 "上游 tasks → TDD run" 的绑定从磁盘确定性解析出来。
//
// 只读；stdout 恒为单个 JSON（成功与失败同一份 schema）；stderr 仅诊断。
// 退出码：0 成功 / 2 参数错误（blocked.code=usage）/ 3 读取或合同错误（blocked.code=unreadable；未预期异常 internal-error）/ 4 业务阻塞。
//
// 优先级固定：显式输入（由调用方校验，不经过本脚本）> 绑定键与最新上游一致的在途运行 > 最新已发布上游 > blocked。
// "对应" 只看绑定键（receipt.tasksSource 的 realpath，或冻结副本 tasks 的 canonical digest），不看目录名。
// 路径命中但冻结 digest ≠ 上游 digest（上游原地改写）→ warnings upstream-content-drift；new 意图下阻塞 receipt-upstream-drift，
// 在途分支仍 bound-inflight（不中途换 tasks）。digest 命中天然无漂移。
// 在途分支先用最新有效候选比对绑定，命中即 bound-inflight；比它新的损坏候选只进 warnings（newer-candidate-corrupt-ignored），
// newer-candidate-corrupt 阻塞只留给落到 new 路径（或在途不匹配）的情况。
// 上游 tasks.json 的 realpath 不在项目根之下（symlink 指向项目外）→ valid:false + warnings upstream-outside-project。
// new 意图命中的 receipt 若已有终态 state（waiting_user / technical_failed / aborted / completed）→ 阻塞 bound-run-terminal，
// 终态运行不经绑定复用；running 的照旧 upstream-latest-initialized（另有 inflight-present warning）。
//
// 退出码 4 的 blocked.code：no-upstream-tasks、ambiguous-inflight、inflight-upstream-mismatch、newer-candidate-corrupt、
// invalid-receipt、receipt-binding-mismatch、ambiguous-initialized、receipt-upstream-drift、bound-run-terminal。
//
// "最新上游" 的排序：tasks.json 的 fs.statSync().mtimeMs 数值降序；平局按 runId 的 codepoint 字典序降序
// （逐 codepoint 比较，不解析日期/序号语义：两位补零命名下 `…-02` > `…-01` 等价于数值序，
// 但 `a-9` > `a-10`，NN ≥ 100 时不再与数值序等价）。
// 不读 stage-state.json、不看 sopId、不自动 resume/abort，终态运行只进 terminal[] 供诊断。

const fs = require('fs');
const path = require('path');
const { validateTasks, digest } = require('./validate_tasks');
const { projectLayout, resolveStageRoot, workflowDirectoryName } = require('./tdd_paths');

const INTENTS = Object.freeze(['new', 'resume-or-new']);
const LEVELS = Object.freeze(['L1', 'L2']);
const RUNNING_STATUS = 'running';
const TERMINAL_STATUSES = new Set(['waiting_user', 'technical_failed', 'aborted', 'completed']);
const DECOMPOSE_STAGE_DIR = '5-task-decompose';
const EXIT_BY_CODE = Object.freeze({ usage: 2, unreadable: 3, 'internal-error': 3 });

class ResolveError extends Error {
  constructor(code, reason, recovery) {
    super(reason);
    this.code = code;
    this.recovery = recovery;
  }
}

function usageText() {
  return 'usage: resolve_workflow_run.js --project <abs-root> --intent new|resume-or-new';
}

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (!item.startsWith('--')) throw new ResolveError('usage', `unexpected argument: ${item}`, usageText());
    const key = item.slice(2);
    if (!['project', 'intent'].includes(key)) throw new ResolveError('usage', `unknown option: ${item}`, usageText());
    if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new ResolveError('usage', `missing value for ${item}`, usageText());
    options[key] = argv[++i];
  }
  return options;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function realpathOrResolve(value) {
  const resolved = path.resolve(value);
  try { return fs.realpathSync(resolved); } catch (_) { return resolved; }
}

function isFile(file) {
  try { return fs.statSync(file).isFile(); } catch (_) { return false; }
}

// 逐 codepoint 比较（JS 字符串 < > 按 UTF-16 code unit，astral 字符下与 codepoint 序不一致）。
function compareCodepoint(a, b) {
  const left = Array.from(a, (ch) => ch.codePointAt(0));
  const right = Array.from(b, (ch) => ch.codePointAt(0));
  const length = Math.min(left.length, right.length);
  for (let i = 0; i < length; i += 1) if (left[i] !== right[i]) return left[i] - right[i];
  return left.length - right.length;
}

// mtimeMs 数值降序，平局 runId codepoint 降序。
function compareUpstream(a, b) {
  if (a.mtimeMs !== b.mtimeMs) return b.mtimeMs - a.mtimeMs;
  return compareCodepoint(b.runId, a.runId);
}

// 列目录：不存在 → 空；不是目录 → 空并告警；其它（EACCES 等）→ 读取错误。
function listDirectory(dir, warnings, label) {
  try {
    return fs.readdirSync(dir).sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    if (error.code === 'ENOTDIR') {
      warnings.push({ code: `${label}-not-directory`, path: dir, detail: error.message });
      return [];
    }
    throw new ResolveError('unreadable', `cannot read ${label} directory ${dir}: ${error.message}`, `确认 ${dir} 存在且当前用户可读后重试`);
  }
}

function collectConfig(layout) {
  const configPath = layout.configPath;
  if (!fs.existsSync(configPath)) return { path: configPath, exists: false, valid: null };
  let parsed;
  try {
    parsed = readJson(configPath);
  } catch (error) {
    return { path: configPath, exists: true, valid: false, error: `config unparsable: ${error.message}` };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { path: configPath, exists: true, valid: false, error: 'config must be an object' };
  }
  const levels = parsed.levels;
  const unique = Array.isArray(levels) ? [...new Set(levels)] : [];
  if (!Array.isArray(levels) || levels.length === 0 || unique.length !== levels.length || unique.some((level) => !LEVELS.includes(level))) {
    return { path: configPath, exists: true, valid: false, error: 'config.levels must be a non-empty array of unique L1|L2 values' };
  }
  return { path: configPath, exists: true, valid: true };
}

function collectUpstream(projectRoot, warnings) {
  // 上游 decompose 与本阶段共用解析后的特性；产物根遵循 decompose 阶段 outdir 配置（未配回落 docs/5-task-decompose）
  const outputDir = path.join(resolveStageRoot(projectRoot, { stageKey: 'task-decompose', stageDir: DECOMPOSE_STAGE_DIR }), 'output');
  const upstream = [];
  for (const entry of listDirectory(outputDir, warnings, 'decompose-output')) {
    const entryPath = path.join(outputDir, entry);
    let entryStat;
    try {
      entryStat = fs.statSync(entryPath);
    } catch (error) {
      warnings.push({ code: 'upstream-skipped', path: entryPath, detail: `cannot stat: ${error.message}` });
      continue;
    }
    if (!entryStat.isDirectory()) {
      warnings.push({ code: 'upstream-skipped', path: entryPath, detail: 'not a directory' });
      continue;
    }
    const tasksPath = path.join(entryPath, 'tasks.json');
    let tasksStat;
    try {
      tasksStat = fs.statSync(tasksPath);
    } catch (error) {
      if (error.code === 'ENOENT') {
        warnings.push({ code: 'upstream-skipped', path: tasksPath, detail: 'tasks.json missing' });
        continue;
      }
      upstream.push({ runId: entry, tasks: tasksPath, mtimeMs: null, digest: null, valid: false, error: `cannot stat tasks.json: ${error.message}` });
      warnings.push({ code: 'upstream-invalid', path: tasksPath, detail: `cannot stat tasks.json: ${error.message}` });
      continue;
    }
    const candidate = { runId: entry, tasks: realpathOrResolve(tasksPath), mtimeMs: tasksStat.mtimeMs, digest: null, valid: false };
    let error = null;
    if (!tasksStat.isFile()) error = 'tasks.json is not a regular file';
    else if (!candidate.tasks.startsWith(`${projectRoot}${path.sep}`)) {
      error = `tasks.json resolves outside the project root: ${candidate.tasks}`;
      candidate.error = error;
      warnings.push({ code: 'upstream-outside-project', path: tasksPath, detail: error });
      upstream.push(candidate);
      continue;
    } else {
      try {
        const check = validateTasks(readJson(tasksPath), { projectRoot });
        if (check.valid) {
          candidate.valid = true;
          candidate.digest = check.digest;
        } else error = `tasks contract failed: ${check.errors.join('; ')}`;
      } catch (parseError) {
        error = `tasks.json unreadable: ${parseError.message}`;
      }
    }
    if (error !== null) {
      candidate.error = error;
      warnings.push({ code: 'upstream-invalid', path: tasksPath, detail: error });
    }
    upstream.push(candidate);
  }
  return upstream;
}

// initialized 目录名必须 canonical round-trip：decodeURIComponent(dir) 再 workflowDirectoryName 回来要相等，
// 拒绝 `%41bc`≠`Abc` 一类别名与非法 `%` 序列。
function decodeRunDirectory(entry) {
  let runId;
  try {
    runId = decodeURIComponent(entry);
  } catch (error) {
    return { runId: null, error: `directory name is not a valid encoding: ${error.message}` };
  }
  if (workflowDirectoryName(runId) !== entry) return { runId: null, error: `directory name is not canonical for run id ${JSON.stringify(runId)}` };
  return { runId, error: null };
}

function receiptError(receipt, layout, projectRoot) {
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) return 'receipt must be an object';
  if (receipt.status !== 'initialized') return `receipt status must be initialized (got ${JSON.stringify(receipt.status)})`;
  if (typeof receipt.projectRoot !== 'string' || realpathOrResolve(receipt.projectRoot) !== projectRoot) return 'receipt projectRoot mismatch';
  if (typeof receipt.config !== 'string' || path.resolve(receipt.config) !== layout.configPath) return 'receipt config path mismatch';
  if (!isFile(layout.configPath)) return `receipt config does not exist: ${layout.configPath}`;
  if (typeof receipt.tasks !== 'string' || path.resolve(receipt.tasks) !== layout.tasksPath) return 'receipt tasks path mismatch';
  if (!isFile(layout.tasksPath)) return `receipt frozen tasks do not exist: ${layout.tasksPath}`;
  return null;
}

function collectReceipt(runId, receiptPath, layout, projectRoot, warnings) {
  const item = { runId, initResult: receiptPath, valid: false, binding: null };
  let receipt;
  try {
    receipt = readJson(receiptPath);
  } catch (error) {
    item.error = `receipt unparsable: ${error.message}`;
    warnings.push({ code: 'receipt-invalid', path: receiptPath, detail: item.error });
    return item;
  }
  const error = receiptError(receipt, layout, projectRoot);
  if (error !== null) {
    item.error = error;
    warnings.push({ code: 'receipt-invalid', path: receiptPath, detail: error });
    return item;
  }
  item.valid = true;
  const tasksSource = typeof receipt.tasksSource === 'string' && receipt.tasksSource.trim() !== ''
    ? realpathOrResolve(receipt.tasksSource)
    : null;
  let frozenDigest = null;
  try {
    const frozen = readJson(layout.tasksPath);
    // 绑定键只看上游合同内容：冻结副本顶层的 testScopes 是 cos-tdd-init 派生的（3.3.5+），上游文件里没有，
    // 算进去会让每个 L1 项目都被误判成 upstream-content-drift
    const { testScopes: _derived, ...upstreamContract } = frozen;
    frozenDigest = digest(upstreamContract);
    const check = validateTasks(frozen, { projectRoot });
    if (!check.valid) warnings.push({ code: 'frozen-tasks-invalid', path: layout.tasksPath, detail: `frozen tasks contract failed: ${check.errors.join('; ')}` });
  } catch (frozenError) {
    warnings.push({ code: 'frozen-tasks-invalid', path: layout.tasksPath, detail: `frozen tasks unreadable: ${frozenError.message}` });
  }
  item.binding = { tasksSource, frozenDigest };
  return item;
}

function collectRuns(projectRoot, layout, warnings) {
  const initialized = [];
  const inflight = [];
  const terminal = [];
  const statePaths = new Map();
  const terminalStatuses = new Map();
  for (const entry of listDirectory(layout.outputRoot, warnings, 'tdd-output')) {
    const entryPath = path.join(layout.outputRoot, entry);
    let entryStat;
    try {
      entryStat = fs.statSync(entryPath);
    } catch (error) {
      warnings.push({ code: 'run-dir-skipped', path: entryPath, detail: `cannot stat: ${error.message}` });
      continue;
    }
    if (!entryStat.isDirectory()) continue;
    const receiptPath = path.join(entryPath, 'init-result.json');
    const statePath = path.join(entryPath, 'state.json');
    const hasReceipt = fs.existsSync(receiptPath);
    const hasState = fs.existsSync(statePath);
    if (!hasReceipt && !hasState) continue; // checker-logs / code-review 等非 run 目录
    const decoded = decodeRunDirectory(entry);
    if (decoded.runId === null) {
      warnings.push({ code: 'run-dir-invalid', path: entryPath, detail: decoded.error });
      continue;
    }
    const runId = decoded.runId;
    const runLayout = projectLayout(projectRoot, runId);
    const receipt = hasReceipt ? collectReceipt(runId, receiptPath, runLayout, projectRoot, warnings) : null;
    if (receipt) initialized.push(receipt);
    if (!hasState) continue;
    statePaths.set(runId, statePath);
    let state;
    try {
      state = readJson(statePath);
    } catch (error) {
      warnings.push({ code: 'state-invalid', path: statePath, detail: `state unparsable: ${error.message}` });
      continue;
    }
    if (!state || typeof state !== 'object' || Array.isArray(state)) {
      warnings.push({ code: 'state-invalid', path: statePath, detail: 'state must be an object' });
      continue;
    }
    if (state.workflowRunId !== runId) {
      warnings.push({ code: 'state-invalid', path: statePath, detail: `state workflowRunId ${JSON.stringify(state.workflowRunId)} does not match directory run id ${JSON.stringify(runId)}` });
      continue;
    }
    if (typeof state.projectRoot !== 'string' || realpathOrResolve(state.projectRoot) !== projectRoot) {
      warnings.push({ code: 'state-invalid', path: statePath, detail: 'state projectRoot mismatch' });
      continue;
    }
    if (state.status === RUNNING_STATUS) {
      const item = {
        runId, state: statePath, status: RUNNING_STATUS,
        activeAction: Boolean(state.activeAction),
        binding: receipt && receipt.valid ? receipt.binding : null,
        initResult: receipt && receipt.valid ? receipt.initResult : null,
        frozenTasks: receipt && receipt.valid ? runLayout.tasksPath : null,
      };
      if (item.binding === null) {
        warnings.push({ code: 'inflight-receipt-invalid', path: statePath, detail: receipt ? receipt.error : 'init-result.json missing for running workflow' });
      }
      inflight.push(item);
    } else if (TERMINAL_STATUSES.has(state.status)) {
      terminal.push({ runId, state: statePath, status: state.status });
      terminalStatuses.set(runId, state.status);
    } else {
      warnings.push({ code: 'state-invalid', path: statePath, detail: `unknown status ${JSON.stringify(state.status)}` });
    }
  }
  return { initialized, inflight, terminal, statePaths, terminalStatuses };
}

// 返回命中方式：'digest'（内容一致，天然无漂移）> 'path'（tasksSource realpath 命中）> null。
function bindingMatch(binding, candidate) {
  if (!binding) return null;
  if (binding.frozenDigest !== null && binding.frozenDigest === candidate.digest) return 'digest';
  if (binding.tasksSource !== null && binding.tasksSource === candidate.tasks) return 'path';
  return null;
}

function bindingMatches(binding, candidate) {
  return bindingMatch(binding, candidate) !== null;
}

// 路径命中但内容漂移：推 warning，返回 drift 描述（无漂移返回 null）。
function noteContentDrift(runId, binding, candidate, warnings) {
  if (bindingMatch(binding, candidate) !== 'path') return null;
  const drift = { runId, frozenDigest: binding.frozenDigest, upstreamDigest: candidate.digest };
  warnings.push({
    code: 'upstream-content-drift', path: candidate.tasks,
    detail: `run ${runId} is bound to ${candidate.tasks} by path, but its frozen tasks digest ${binding.frozenDigest} differs from the upstream digest ${candidate.digest}`,
  });
  return drift;
}

function blockedResult(code, reason, recovery) {
  return { code, reason, recovery };
}

// 选出最新有效上游 U；损坏候选比 U 新则阻塞（不静默选旧）。
function latestUpstream(upstream, initialized, warnings, options = {}) {
  const valid = upstream.filter((item) => item.valid).sort(compareUpstream);
  if (!valid.length) {
    const receipts = initialized.filter((item) => item.valid).map((item) => item.runId);
    if (receipts.length) {
      warnings.push({
        code: 'initialized-without-upstream', path: null,
        detail: `no valid upstream tasks.json, but initialized runs exist: ${receipts.join(', ')}`,
      });
      return {
        blocked: blockedResult('no-upstream-tasks',
          `no valid tasks.json under <上游 decompose 产物根>/output/*/；initialized runs exist: ${receipts.join(', ')}`,
          '显式传 --workflow-run-id 走既有 receipt 的复用，或补上游 decompose 产物后重试'),
      };
    }
    return { blocked: blockedResult('no-upstream-tasks', 'no valid tasks.json under <上游 decompose 产物根>/output/*/', '先完成 decompose 阶段并发布 tasks.json，或显式传 --workflow-run-id') };
  }
  const latest = valid[0];
  if (options.blockNewerCorrupt === false) return { latest };
  const corrupt = newerCorrupt(upstream, latest);
  if (corrupt.length) return { blocked: newerCorruptBlocked(latest, corrupt) };
  return { latest };
}

function newerCorrupt(upstream, latest) {
  return upstream.filter((item) => !item.valid && typeof item.mtimeMs === 'number' && item.mtimeMs > latest.mtimeMs);
}

function newerCorruptBlocked(latest, corrupt) {
  return blockedResult('newer-candidate-corrupt',
    `upstream candidate(s) newer than the latest valid one (${latest.runId}) are invalid: ${corrupt.map((item) => item.runId).join(', ')}`,
    '修复或移除损坏的上游 tasks.json 后重试，或显式传 --workflow-run-id');
}

function selectNew(context) {
  const { upstream, initialized, inflight, statePaths, terminalStatuses, warnings } = context;
  if (inflight.length) {
    warnings.push({ code: 'inflight-present', path: null, detail: `running workflow(s) ignored by intent=new: ${inflight.map((item) => item.runId).join(', ')}` });
  }
  const picked = latestUpstream(upstream, initialized, warnings);
  if (picked.blocked) return { blocked: picked.blocked };
  const latest = picked.latest;
  const matches = initialized.filter((item) => item.valid && bindingMatches(item.binding, latest));
  if (matches.length > 1) {
    return {
      blocked: blockedResult('ambiguous-initialized',
        `upstream ${latest.runId} is bound to multiple initialized runs: ${matches.map((item) => item.runId).join(', ')}`,
        '显式传 --workflow-run-id 指定要复用的运行'),
    };
  }
  if (matches.length === 1) {
    const receipt = matches[0];
    const drift = noteContentDrift(receipt.runId, receipt.binding, latest, warnings);
    if (drift) {
      return {
        blocked: blockedResult('receipt-upstream-drift',
          `run ${receipt.runId} is bound to upstream ${latest.runId} by path, but the upstream content changed in place (frozen ${drift.frozenDigest} vs upstream ${drift.upstreamDigest})`,
          '显式传新的 --workflow-run-id 为新内容冻结，或人工核对该 receipt'),
      };
    }
    const terminalStatus = terminalStatuses.get(receipt.runId);
    if (terminalStatus !== undefined) {
      return {
        blocked: blockedResult('bound-run-terminal',
          `run ${receipt.runId} bound to upstream ${latest.runId} already has a terminal state (${terminalStatus}); terminal runs are not reused automatically`,
          `resume/abort 运行 ${receipt.runId}，或显式传新的 --workflow-run-id`),
      };
    }
    return {
      recommended: {
        runId: receipt.runId, tasks: latest.tasks, initResult: receipt.initResult,
        state: statePaths.get(receipt.runId) || null, reason: 'upstream-latest-initialized',
      },
    };
  }
  const sameName = initialized.find((item) => item.runId === latest.runId);
  if (sameName) {
    if (sameName.valid) {
      return {
        blocked: blockedResult('receipt-binding-mismatch',
          `run ${latest.runId} already has a receipt but it is bound to a different tasks source (${sameName.binding.tasksSource || 'unknown'})`,
          '不复用也不覆盖：显式传 --workflow-run-id 选择另一个运行，或人工核对该 receipt'),
      };
    }
    return {
      blocked: blockedResult('invalid-receipt',
        `run ${latest.runId} has an invalid receipt: ${sameName.error}`,
        '不覆盖：人工修复或移除该 init-result.json 后重试'),
    };
  }
  return {
    recommended: {
      runId: latest.runId, tasks: latest.tasks, initResult: null,
      state: statePaths.get(latest.runId) || null, reason: 'upstream-latest',
    },
  };
}

function selectResumeOrNew(context) {
  const { upstream, initialized, inflight, warnings } = context;
  if (inflight.length >= 2) {
    return {
      blocked: blockedResult('ambiguous-inflight',
        `multiple running workflows: ${inflight.map((item) => item.runId).join(', ')}`,
        '显式传 --workflow-run-id，或 abort 不再需要的运行'),
    };
  }
  if (inflight.length === 0) return selectNew(context);
  const current = inflight[0];
  if (current.binding === null) {
    return {
      blocked: blockedResult('invalid-receipt',
        `running workflow ${current.runId} has no valid init-result.json and cannot be recovered`,
        '不覆盖：人工修复该 run 的 init-result.json，或 abort 后显式传新的 --workflow-run-id'),
    };
  }
  const recommendCurrent = (reason) => ({
    recommended: { runId: current.runId, tasks: current.frozenTasks, initResult: current.initResult, state: current.state, reason },
  });
  if (!upstream.some((item) => item.valid)) {
    warnings.push({ code: 'inflight-no-upstream', path: current.state, detail: `no valid upstream tasks.json; recovering running workflow ${current.runId} from its frozen tasks` });
    return recommendCurrent('bound-inflight-no-upstream');
  }
  const picked = latestUpstream(upstream, initialized, warnings, { blockNewerCorrupt: false });
  if (picked.blocked) return { blocked: picked.blocked };
  const latest = picked.latest;
  const corrupt = newerCorrupt(upstream, latest);
  if (bindingMatches(current.binding, latest)) {
    noteContentDrift(current.runId, current.binding, latest, warnings); // 在途不中途换 tasks，只告警
    if (corrupt.length) {
      warnings.push({
        code: 'newer-candidate-corrupt-ignored', path: null,
        detail: `running workflow ${current.runId} is bound to ${latest.runId}; newer invalid upstream candidate(s) ignored: ${corrupt.map((item) => item.runId).join(', ')}`,
      });
    }
    return recommendCurrent('bound-inflight');
  }
  if (corrupt.length) return { blocked: newerCorruptBlocked(latest, corrupt) };
  return {
    blocked: blockedResult('inflight-upstream-mismatch',
      `running workflow ${current.runId} is bound to ${current.binding.tasksSource || current.binding.frozenDigest}, not to the latest upstream ${latest.runId} (${latest.tasks})`,
      `abort 运行 ${current.runId}，或显式传 --workflow-run-id 指定要继续/新建的运行`),
  };
}

function emptyResult(projectRoot, intent) {
  return {
    projectRoot, intent, config: null, upstream: [], initialized: [], inflight: [], terminal: [],
    recommended: null, blocked: null, warnings: [],
  };
}

function resolveWorkflowRun(options = {}) {
  const intent = options.intent;
  const project = options.project;
  const result = emptyResult(typeof project === 'string' ? project : null, typeof intent === 'string' ? intent : null);
  try {
    if (typeof project !== 'string' || project.trim() === '') throw new ResolveError('usage', '--project <abs-root> is required', usageText());
    if (!path.isAbsolute(project)) throw new ResolveError('usage', `--project must be an absolute path: ${project}`, usageText());
    if (!INTENTS.includes(intent)) throw new ResolveError('usage', `--intent must be one of ${INTENTS.join('|')}`, usageText());
    let layout;
    try {
      layout = projectLayout(project);
      if (!fs.statSync(layout.projectRoot).isDirectory()) throw new Error('not a directory');
    } catch (error) {
      throw new ResolveError('unreadable', `project root unreadable: ${project} (${error.message})`, '确认 --project 指向存在且可读的项目根目录');
    }
    const projectRoot = layout.projectRoot;
    result.projectRoot = projectRoot;
    const warnings = result.warnings;
    result.config = collectConfig(layout);
    result.upstream = collectUpstream(projectRoot, warnings);
    const runs = collectRuns(projectRoot, layout, warnings);
    result.initialized = runs.initialized;
    result.inflight = runs.inflight.map(({ frozenTasks, initResult, ...item }) => item);
    result.terminal = runs.terminal;
    const context = { upstream: result.upstream, initialized: result.initialized, inflight: runs.inflight, statePaths: runs.statePaths, terminalStatuses: runs.terminalStatuses, warnings };
    const selection = intent === 'new' ? selectNew(context) : selectResumeOrNew(context);
    result.recommended = selection.recommended || null;
    result.blocked = selection.blocked || null;
  } catch (error) {
    if (error instanceof ResolveError) result.blocked = blockedResult(error.code, error.message, error.recovery);
    else {
      result.blocked = blockedResult('internal-error', `unexpected error: ${error.message}`, '这是脚本内部错误；带上 stderr 的堆栈报告给插件维护者');
      process.stderr.write(`${error.stack || error.message}\n`);
    }
    result.recommended = null;
  }
  return result;
}

function exitCodeFor(result) {
  if (!result.blocked) return 0;
  return EXIT_BY_CODE[result.blocked.code] || 4;
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    const result = emptyResult(null, null);
    result.blocked = blockedResult('usage', error.message, usageText());
    process.stdout.write(`${JSON.stringify(result)}\n`);
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
  const result = resolveWorkflowRun(options);
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (result.blocked) process.stderr.write(`${result.blocked.code}: ${result.blocked.reason}\n`);
  return exitCodeFor(result);
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { INTENTS, TERMINAL_STATUSES, resolveWorkflowRun, exitCodeFor, compareCodepoint, compareUpstream };
