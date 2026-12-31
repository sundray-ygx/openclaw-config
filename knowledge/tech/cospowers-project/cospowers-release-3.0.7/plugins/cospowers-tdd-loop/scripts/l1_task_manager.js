#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { canonical, digest, validateTasks } = require('./validate_tasks');
const { ContractError, atomicWrite, fileDigest, treeDigest } = require('./level_manager');

const CHECKER_TIMEOUT_MS = 30 * 60 * 1000;

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new ContractError(`cannot read JSON ${file}: ${error.message}`); }
}

function taskRunId(levelRunId, taskId, attempt) {
  return `${levelRunId}:task:${taskId}:attempt-${attempt}`;
}

function absolutePath(value, label) {
  if (typeof value !== 'string' || value.trim() === '' || !path.isAbsolute(value)) throw new ContractError(`${label} must be an absolute path`, 2);
  return path.resolve(value);
}

function artifactPath(artifactRoot, value, label) {
  const root = absolutePath(artifactRoot, 'artifactRoot');
  const resolved = absolutePath(value, label);
  if (resolved === root || !resolved.startsWith(`${root}${path.sep}`)) {
    throw new ContractError(`${label} must stay inside artifactRoot`);
  }
  return resolved;
}

function validateEnvelopeLocation(state, envelope, label) {
  const outerRoot = absolutePath(state.artifactRoot, 'artifactRoot');
  const actionRoot = absolutePath(envelope.artifactRoot, `${label} artifactRoot`);
  if (actionRoot !== outerRoot) artifactPath(outerRoot, actionRoot, `${label} artifactRoot`);
  for (const key of ['envelopePath', 'resultPath', 'pevStatePath', 'fragmentsPath', 'verdictProofPath']) {
    artifactPath(actionRoot, envelope[key], `${label} ${key}`);
  }
  for (const [key, value] of Object.entries(envelope.inputs || {})) {
    if (key === 'tasks') {
      if (path.resolve(value) !== state.tasksPath) throw new ContractError(`${label} inputs.tasks does not match frozen tasks`);
    } else if (key === 'source') {
      if (path.resolve(value) !== state.sourcePath) throw new ContractError(`${label} inputs.source does not match project source`);
    } else artifactPath(outerRoot, value, `${label} inputs.${key}`);
  }
}

function taskArtifactRoot(state, task) {
  return path.join(state.artifactRoot, 'tasks', task.id, `attempt-${task.attempt}`, `round-${task.round}`);
}

function validateStateLocation(statePath, state) {
  const resolvedStatePath = artifactPath(state.artifactRoot, statePath, 'statePath');
  if (resolvedStatePath !== state.statePath) throw new ContractError('statePath does not match L1 state');
  artifactPath(state.artifactRoot, state.resultPath, 'resultPath');
  artifactPath(state.artifactRoot, state.taskResultsPath, 'taskResultsPath');
  artifactPath(state.artifactRoot, state.fragmentsPath, 'fragmentsPath');
  artifactPath(state.artifactRoot, state.verdictProofPath, 'verdictProofPath');
  for (const task of Object.values(state.tasks || {})) {
    if (task.action) {
      validateEnvelopeLocation(state, task.action, `task ${task.id} action`);
      if (task.action.artifactRoot !== taskArtifactRoot(state, task)) throw new ContractError(`task ${task.id} action artifactRoot is not canonical`);
      if (task.action.taskId !== task.id || task.action.taskDigest !== task.taskDigest || task.action.tasksDigest !== state.tasksDigest) {
        throw new ContractError(`task ${task.id} action does not match the frozen task definition`);
      }
    }
    if (task.promotion && task.promotion.proof) artifactPath(state.artifactRoot, task.promotion.proof.path, `task ${task.id} proof`);
    if (task.promotion && task.promotion.evidence) artifactPath(state.artifactRoot, task.promotion.evidence.path, `task ${task.id} fragments`);
    if (task.lastEvidence) artifactPath(state.artifactRoot, task.lastEvidence.path, `task ${task.id} last fragments`);
    if (task.lastResultPath) artifactPath(state.artifactRoot, task.lastResultPath, `task ${task.id} last result`);
  }
}

function validateProof(proofPath, expectedRunId, expectedRound, gateDigest, artifactRoot, expectedProofPath) {
  const resolvedProofPath = artifactPath(artifactRoot, proofPath, 'verdictProofPath');
  if (resolvedProofPath !== expectedProofPath) throw new ContractError('verdictProofPath does not match the active action');
  const proof = readJson(resolvedProofPath);
  if (proof.stage !== 'tdd-L1-task') throw new ContractError('task proof stage mismatch');
  if (proof.runId !== expectedRunId || proof.round !== expectedRound) throw new ContractError('proof runId/round mismatch');
  if (`sha256:${proof.gateHash}` !== gateDigest) throw new ContractError('proof gateHash mismatch');
  const token = crypto.createHash('sha256').update(`${proof.runId}|${proof.stage}|${proof.round}|${proof.gateHash}`, 'utf8').digest('hex');
  if (proof.proof !== token) throw new ContractError('proof token is invalid');
  return { path: resolvedProofPath, digest: fileDigest(resolvedProofPath, true) };
}

function readResourceLimits(resourceLimitsPath) {
  const limits = { maxParallelTasks: 3 };
  if (!resourceLimitsPath) return limits;
  const parsed = readJson(resourceLimitsPath);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new ContractError('resourceLimits must be an object');
  if (!Number.isInteger(parsed.maxParallelTasks) || parsed.maxParallelTasks < 1) throw new ContractError('resourceLimits.maxParallelTasks must be a positive integer');
  limits.maxParallelTasks = parsed.maxParallelTasks;
  const go = parsed.go;
  if (go !== undefined) {
    if (typeof go !== 'object' || Array.isArray(go) || !Number.isInteger(go.concurrency) || go.concurrency < 1) {
      throw new ContractError('resourceLimits.go must be an object with a positive integer concurrency');
    }
    limits.go = { concurrency: go.concurrency, env: go.env && typeof go.env === 'object' ? go.env : {} };
  }
  return limits;
}

function readCheckersManifest(manifestPath) {
  if (!manifestPath) return null;
  const manifest = readJson(manifestPath);
  if (!Array.isArray(manifest)) throw new ContractError('checkers manifest must be an array');
  for (const entry of manifest) {
    if (!entry || typeof entry !== 'object' || typeof entry.checker !== 'string' || entry.checker === ''
      || !['verifier', 'checklist', 'rubric'].includes(entry.kind)
      || typeof entry.path !== 'string' || !path.isAbsolute(entry.path)
      || (entry.digest !== undefined && (typeof entry.digest !== 'string' || entry.digest === ''))) {
      throw new ContractError('checkers manifest entry is malformed');
    }
    let stat;
    try { stat = fs.statSync(entry.path); } catch (error) {
      throw new ContractError(`checker asset unavailable ${entry.path}: ${error.message}`);
    }
    if (!stat.isFile()) throw new ContractError(`checker asset is not a file: ${entry.path}`);
  }
  return manifest;
}

const TEST_SCOPE_KINDS = ['scoped', 'project', 'none'];
const TEST_SCOPES_ERROR = 'frozen tasks lack a valid testScopes block; rerun cos-tdd-init (plugin >= 3.3.5), then resume or start a new workflowRunId';

// 冻结副本顶层 testScopes 由 cos-tdd-init 派生（design §2）：每个 task 的单测命令是数据，
// executor / verifier 只消费。这里只校验形状与一致性，任何缺失/损坏都用同一条文案 fail-fast，
// 因为唯一的修复路径就是带 --tasks 重跑 init。
function readTestScopes(taskDocument, gate, checkers) {
  const scopes = taskDocument.testScopes;
  if (!scopes || typeof scopes !== 'object' || Array.isArray(scopes)) throw new ContractError(TEST_SCOPES_ERROR);
  if (typeof scopes.checker !== 'string' || scopes.checker === '') throw new ContractError(TEST_SCOPES_ERROR);
  // 同 Level 多个单测 checker（C++ + Go 混合工程）时 init 另写 checkers 列表，checker 恒为第一个；单 checker 副本没有该键
  const names = scopes.checkers === undefined ? [scopes.checker] : scopes.checkers;
  if (!Array.isArray(names) || names[0] !== scopes.checker || new Set(names).size !== names.length
    || names.some((name) => typeof name !== 'string' || name === '')) throw new ContractError(TEST_SCOPES_ERROR);
  for (const name of names) {
    // checker 名对不上 gate / 清单时重跑 init 也没用（init 恒写同一组名字），多半是 gate.json 或清单被手改过，单独报。
    if (!gate.required.includes(name)) {
      throw new ContractError(`testScopes.checker "${name}" is not in gate.required [${gate.required.join(', ')}]; restore the frozen gate.json written by cos-tdd-init (or rerun cos-tdd-init with --force)`);
    }
    if (!Array.isArray(checkers)) throw new ContractError(`--checkers manifest is required to resolve testScopes.checker "${name}" to a frozen kind=verifier script`);
    if (!checkers.some((entry) => entry.kind === 'verifier' && entry.checker === name)) {
      throw new ContractError(`--checkers manifest has no kind=verifier entry for testScopes.checker "${name}"; restore the frozen checker manifest written by cos-tdd-init`);
    }
  }
  const entries = scopes.tasks;
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw new ContractError(TEST_SCOPES_ERROR);
  const expected = taskDocument.tasks.map((task) => task.id).sort();
  if (canonical(Object.keys(entries).sort()) !== canonical(expected)) throw new ContractError(TEST_SCOPES_ERROR);
  for (const entry of Object.values(entries)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || !TEST_SCOPE_KINDS.includes(entry.kind)) throw new ContractError(TEST_SCOPES_ERROR);
    if (entry.kind === 'scoped' && (!Array.isArray(entry.argv) || entry.argv.length === 0
      || entry.argv.some((item) => typeof item !== 'string' || item === ''))) throw new ContractError(TEST_SCOPES_ERROR);
    if (entry.kind === 'none' && (typeof entry.reason !== 'string' || entry.reason === '')) throw new ContractError(TEST_SCOPES_ERROR);
  }
  return { checker: scopes.checker, checkers: names, tasks: entries };
}

// state 里的 testScope 由 init 写入；next()/result() 读到缺失说明是旧版 state 绕过了 init，报同一条迁移文案。
function scopeKind(task) {
  if (!task.testScope || !TEST_SCOPE_KINDS.includes(task.testScope.kind)) throw new ContractError(TEST_SCOPES_ERROR);
  return task.testScope.kind;
}

// argv 是执行真值（逐项进 spawn，不经 shell）；这里只渲染给人看的展示串。
function renderCommand(argv) {
  return argv.map((item) => (/^[A-Za-z0-9_./:=@%+,-]+$/.test(item) ? item : `'${item.replace(/'/g, "'\\''")}'`)).join(' ');
}

// L1 收口的聚合 gate：逐条执行冻结的 verifier checker（确定性进程），解析 stdout JSON
// 写 round 目录同名 fragment。infrastructure 故障（清单缺失/脚本不可跑/stdout 非 JSON/
// 资产摘要漂移）抛 ContractError，由 result() 收口为 technical_failed；checker 判 pass=false
// 则返回 ok=false（RETRY），不抛。
function runAggregateGate(state, outerRound) {
  const verifiers = (state.checkers || []).filter((entry) => entry.kind === 'verifier');
  if (verifiers.length === 0) {
    throw new ContractError('L1 PASS requires a frozen verifier checker manifest (--checkers); refusing to synthesize a proof without executing the frozen checker');
  }
  const roundDir = path.join(state.fragmentsPath, `round-${outerRound}`);
  fs.mkdirSync(roundDir, { recursive: true });
  const fragments = [];
  for (const entry of verifiers) {
    if (entry.digest !== undefined) {
      const currentDigest = fileDigest(entry.path, entry.kind === 'rubric');
      if (currentDigest !== entry.digest) {
        throw new ContractError(`checker asset changed during the active round: ${entry.path}`);
      }
    }
    const run = spawnSync('sh', [entry.path, state.sourcePath], { encoding: 'utf8', timeout: CHECKER_TIMEOUT_MS, maxBuffer: 256 * 1024 * 1024 });
    if (run.error || run.stdout === undefined || run.stdout === null) {
      throw new ContractError(`aggregate checker did not run: ${entry.path}${run.error ? ': ' + run.error.message : ''}`);
    }
    let parsed;
    try { parsed = JSON.parse(run.stdout.trim()); }
    catch (error) { throw new ContractError(`aggregate checker stdout is not JSON: ${entry.path}`); }
    if (!parsed || parsed.checker !== entry.checker || typeof parsed.pass !== 'boolean') {
      throw new ContractError(`aggregate checker stdout is malformed: ${entry.path}`);
    }
    if ((parsed.runId !== undefined && parsed.runId !== state.levelRunId) || (parsed.round !== undefined && parsed.round !== outerRound)) {
      throw new ContractError('aggregate checker supplied conflicting runId/round');
    }
    const fragment = { ...parsed, runId: state.levelRunId, round: outerRound };
    atomicWrite(path.join(roundDir, `${entry.checker}.json`), fragment);
    fragments.push({ checker: entry.checker, pass: parsed.pass, command: parsed.command, logPath: parsed.logPath, fragment: path.join(roundDir, `${entry.checker}.json`) });
  }
  return { ok: fragments.every((fragment) => fragment.pass === true), fragments };
}

function init({ statePath, artifactRoot, resultPath, fragmentsPath, verdictProofPath, tasksPath, sourcePath, gatePath, workflowRunId, levelRunId, outerRound, sourceIdentity, resourceLimitsPath = null, noRun = false, checkersManifestPath = null }) {
  const resolvedArtifactRoot = absolutePath(artifactRoot, 'artifactRoot');
  const resolvedSourcePath = absolutePath(sourcePath, 'sourcePath');
  const resolvedStatePath = artifactPath(resolvedArtifactRoot, statePath, 'statePath');
  const resolvedResultPath = artifactPath(resolvedArtifactRoot, resultPath, 'resultPath');
  const resolvedFragmentsPath = artifactPath(resolvedArtifactRoot, fragmentsPath, 'fragmentsPath');
  const resolvedVerdictProofPath = artifactPath(resolvedArtifactRoot, verdictProofPath, 'verdictProofPath');
  const taskResultsPath = path.join(resolvedArtifactRoot, 'task-results.json');
  const outputFiles = [resolvedStatePath, resolvedResultPath, resolvedVerdictProofPath, taskResultsPath];
  if (new Set(outputFiles).size !== outputFiles.length) {
    throw new ContractError('statePath, resultPath, verdictProofPath and taskResultsPath must be different files');
  }
  const checkers = readCheckersManifest(checkersManifestPath);
  if (fs.existsSync(resolvedStatePath)) {
    const state = readJson(resolvedStatePath);
    validateStateLocation(resolvedStatePath, state);
    if (state.artifactRoot !== resolvedArtifactRoot || state.resultPath !== resolvedResultPath
      || state.fragmentsPath !== resolvedFragmentsPath || state.verdictProofPath !== resolvedVerdictProofPath
      || state.sourcePath !== resolvedSourcePath || state.workflowRunId !== workflowRunId
      || state.levelRunId !== levelRunId || state.outerRound !== outerRound
      || (state.noRun || false) !== noRun) {
      throw new ContractError('existing L1 state belongs to another artifact root, result, run or round');
    }
    // 3.3.4 及更早冻结的 state 没有 testScope，只能带 --tasks 重跑 init 后 resume 或换 workflowRunId
    if (!state.testScopesChecker || state.order.some((id) => !state.tasks[id] || !state.tasks[id].testScope)) throw new ContractError(TEST_SCOPES_ERROR);
    if (checkers && canonical(checkers) !== canonical(state.checkers || [])) {
      state.checkers = checkers;
      atomicWrite(resolvedStatePath, state);
    }
    return state;
  }
  const taskDocument = readJson(tasksPath);
  const check = validateTasks(taskDocument, { projectRoot: resolvedSourcePath });
  if (!check.valid) throw new ContractError(`tasks contract failed: ${check.errors.join('; ')}`);
  const gate = readJson(gatePath);
  if (!Array.isArray(gate.required) || gate.required.length === 0) throw new ContractError('L1 gate.required must be non-empty');
  if (!Number.isInteger(gate.max_rounds) || gate.max_rounds < 1) throw new ContractError('L1 gate.max_rounds must be a positive integer');
  if (!Number.isInteger(outerRound) || outerRound < 1) throw new ContractError('outerRound must be a positive integer');
  const testScopes = readTestScopes(taskDocument, gate, checkers);
  const tasks = Object.create(null);
  for (const task of taskDocument.tasks) {
    if (task.id === '.' || task.id === '..' || task.id.includes('/') || task.id.includes('\\')) {
      throw new ContractError(`task id cannot contain path separators: ${task.id}`);
    }
    tasks[task.id] = {
      id: task.id, dependencies: task.dependencies || [], status: 'pending', attempt: 1, round: 0,
      taskDigest: digest(task), testScope: testScopes.tasks[task.id],
      frozenVerificationMode: task.verificationMode || 'development',
      runId: taskRunId(levelRunId, task.id, 1), action: null, promotion: null,
      lastResultDigest: null, lastResultPath: null, lastEvidence: null,
      // 该 task 曾以哪一轮的证据通过。stale 重跑时据此发 revalidation，不再要求重新拿 RED
      redProof: null,
    };
  }
  const state = {
    protocolVersion: '3.0', workflowRunId, levelRunId, outerRound, status: 'running', sourceIdentity,
    artifactRoot: resolvedArtifactRoot, statePath: resolvedStatePath, resultPath: resolvedResultPath,
    fragmentsPath: resolvedFragmentsPath, verdictProofPath: resolvedVerdictProofPath, taskResultsPath,
    tasksPath: path.resolve(tasksPath), tasksDigest: check.digest, sourcePath: resolvedSourcePath, gatePath: path.resolve(gatePath),
    gateDigest: fileDigest(gatePath, true), maxRounds: gate.max_rounds, order: check.order, layers: check.layers,
    resourceLimits: readResourceLimits(resourceLimitsPath),
    checkers,
    noRun: Boolean(noRun),
    testScopesChecker: testScopes.checker,
    tasks, interruption: null,
  };
  atomicWrite(resolvedStatePath, state);
  return state;
}

// 本轮的 verificationMode 由 manager 决定、冻结在 action 里，agent 改不了（gate 会核对 action 与 state 一致）：
// - 冻结 task 明确 revalidation → 一直 revalidation；
// - 该 task 曾通过（redProof 在）且本 attempt 第 1 轮 → revalidation：stale 重跑不要求重新拿 RED；
// - 其余 → development。revalidation 轮失败后的 round≥2 回到 development，此时 baseline 就是真实 RED。
function effectiveVerificationMode(task) {
  if ((task.frozenVerificationMode || 'development') === 'revalidation') return 'revalidation';
  if (task.redProof && task.round === 1) return 'revalidation';
  return 'development';
}

function taskEnvelope(state, task) {
  if (task.action && task.action.runId === task.runId && task.action.round === task.round) {
    validateEnvelopeLocation(state, task.action, `task ${task.id} action`);
    return task.action;
  }
  const actionRoot = artifactPath(state.artifactRoot, taskArtifactRoot(state, task), `task ${task.id} artifactRoot`);
  const envelopePath = path.join(actionRoot, 'action-envelope.json');
  const inputs = { tasks: state.tasksPath, source: state.sourcePath };
  if (task.lastEvidence) inputs.previousFragments = task.lastEvidence.path;
  if (task.lastResultPath) inputs.previousResult = task.lastResultPath;
  const envelope = {
    protocolVersion: '3.0', action: 'run_task', taskId: task.id,
    taskDigest: task.taskDigest, tasksDigest: state.tasksDigest,
    identity: { tasksDigest: state.tasksDigest, gateDigest: state.gateDigest, checkerDigest: digest(state.checkers || []) },
    workflowRunId: state.workflowRunId, runId: task.runId, round: task.round,
    sourceIdentity: state.sourceIdentity, gatePath: state.gatePath,
    noRun: state.noRun,
    verificationMode: effectiveVerificationMode(task),
    testScope: {
      ...task.testScope, checker: state.testScopesChecker,
      ...(task.testScope.argv ? { command: renderCommand(task.testScope.argv) } : {}),
    },
    dependencies: task.dependencies.map((id) => state.tasks[id].promotion), inputs,
    resourceLimits: state.resourceLimits,
    checkers: state.checkers || [],
    artifactRoot: actionRoot, envelopePath, resultPath: path.join(actionRoot, 'task-result.json'),
    l1StatePath: state.statePath,
    pevStatePath: path.join(actionRoot, 'pev-state.json'), fragmentsPath: path.join(actionRoot, 'verify'),
    verdictProofPath: path.join(actionRoot, 'verdict-pass.json'),
  };
  validateEnvelopeLocation(state, envelope, `task ${task.id} action`);
  atomicWrite(envelopePath, envelope);
  task.action = envelope;
  return envelope;
}

// 按拓扑顺序切下一批：kind=project 的 task 跑的是项目级全量命令，不可归属到单个 task，
// 必须独占批次——批里已有内容就留到下一批，批为空就只放它。
function nextBatch(state, ready) {
  const batch = [];
  for (const id of ready) {
    if (batch.length >= state.resourceLimits.maxParallelTasks) break;
    if (scopeKind(state.tasks[id]) === 'project') {
      if (batch.length === 0) batch.push(id);
      break;
    }
    batch.push(id);
  }
  return batch;
}

function next(statePath) {
  const state = readJson(statePath);
  validateStateLocation(statePath, state);
  if (state.status !== 'running') return { action: 'stop', status: state.status, interruption: state.interruption };
  const active = state.order.filter((id) => state.tasks[id].status === 'running');
  if (active.length) {
    if (active.length > 1 && active.some((id) => scopeKind(state.tasks[id]) === 'project')) {
      throw new ContractError('L1 state is corrupted: a kind=project task is running alongside other tasks');
    }
    const tasks = active.map((id) => taskEnvelope(state, state.tasks[id]));
    atomicWrite(state.statePath, state);
    return { action: 'run_tasks', tasks };
  }
  const ready = state.order.filter((id) => {
    const task = state.tasks[id];
    return ['pending', 'stale'].includes(task.status) && task.dependencies.every((dependency) => state.tasks[dependency].status === 'passed');
  });
  if (ready.length) {
    const batch = nextBatch(state, ready);
    for (const id of batch) {
      const task = state.tasks[id];
      task.status = 'running';
      task.round = 1;
    }
    const tasks = batch.map((id) => taskEnvelope(state, state.tasks[id]));
    atomicWrite(state.statePath, state);
    return { action: 'run_tasks', tasks };
  }
  if (state.order.every((id) => state.tasks[id].status === 'passed')) {
    state.status = 'completed';
    atomicWrite(state.statePath, state);
    return { action: 'complete', status: 'completed' };
  }
  throw new ContractError('no runnable task while tasks remain incomplete');
}

function invalidatePassedTasks(state, exceptTaskId, sourceIdentity) {
  state.sourceIdentity = sourceIdentity;
  for (const id of state.order) {
    const task = state.tasks[id];
    if (id !== exceptTaskId && task.status === 'passed' && task.promotion.sourceIdentity !== sourceIdentity) {
      task.status = 'stale';
      task.action = null;
      task.promotion = null;
      task.round = 0;
      task.attempt += 1;
      task.runId = taskRunId(state.levelRunId, id, task.attempt);
      task.lastResultDigest = null;
      task.lastResultPath = null;
      task.lastEvidence = null;
    }
  }
}

function actionOutputPath(state, action, value, key, label) {
  const resolved = artifactPath(state.artifactRoot, value, label);
  if (resolved !== action[key]) throw new ContractError(`${label} does not match the active action`);
  return resolved;
}

function recordTask(statePath, resultPath) {
  const state = readJson(statePath);
  validateStateLocation(statePath, state);
  const resolvedResultPath = artifactPath(state.artifactRoot, resultPath, 'task resultPath');
  let task = state.order.map((id) => state.tasks[id]).find((candidate) => candidate.action && candidate.action.resultPath === resolvedResultPath);
  if (!task) {
    task = state.order.map((id) => state.tasks[id]).find((candidate) => candidate.lastResultPath === resolvedResultPath);
    if (task && task.lastResultDigest === fileDigest(resolvedResultPath, true)) return state;
  }
  if (!task) throw new ContractError('task resultPath does not match an issued action');
  const result = readJson(resolvedResultPath);
  if (result.taskId !== task.id) throw new ContractError('task result does not match the issued task');
  const resultDigest = fileDigest(resolvedResultPath, true);
  if (task.lastResultPath === resolvedResultPath && task.lastResultDigest === resultDigest) return state;
  if (state.status !== 'running') throw new ContractError(`L1 is ${state.status}`);
  if (task.status !== 'running') throw new ContractError(`task ${task.id} is not running`);
  if (result.workflowRunId !== state.workflowRunId || result.runId !== task.runId || result.round !== task.round) throw new ContractError('stale task result');
  if (![0, 1, 2, 3, 10].includes(result.verdictExitCode)) throw new ContractError('unsupported verdictExitCode');
  if (result.gateDigest !== state.gateDigest) throw new ContractError('task gate digest mismatch');
  if (typeof result.sourceIdentity !== 'string' || result.sourceIdentity === '') throw new ContractError('task sourceIdentity is required');
  if (result.fragmentsPath !== undefined) actionOutputPath(state, task.action, result.fragmentsPath, 'fragmentsPath', 'task fragmentsPath');
  if (result.verdictProofPath !== undefined) actionOutputPath(state, task.action, result.verdictProofPath, 'verdictProofPath', 'task verdictProofPath');
  task.lastResultDigest = resultDigest;
  task.lastResultPath = resolvedResultPath;
  if (result.sourceIdentity !== state.sourceIdentity) invalidatePassedTasks(state, task.id, result.sourceIdentity);
  const evidence = [0, 1, 2].includes(result.verdictExitCode) ? (() => {
    if (typeof result.fragmentsPath !== 'string' || result.fragmentsPath === '') throw new ContractError('task verdict requires fragmentsPath');
    const evidencePath = actionOutputPath(state, task.action, result.fragmentsPath, 'fragmentsPath', 'task fragmentsPath');
    return { path: evidencePath, digest: treeDigest(evidencePath), runId: task.runId, round: task.round };
  })() : null;
  if (evidence) task.lastEvidence = evidence;
  if (result.verdictExitCode === 0) {
    const proof = validateProof(
      result.verdictProofPath, task.runId, task.round, state.gateDigest,
      state.artifactRoot, task.action.verdictProofPath,
    );
    require('./l1_task_gate').validatePromotion(task.action, result);
    task.status = 'passed';
    task.promotion = { runId: task.runId, round: task.round, sourceIdentity: result.sourceIdentity, proof, evidence };
    if (!task.redProof) {
      const semantic = readJson(path.join(task.action.artifactRoot, 'semantic-result.json'));
      task.redProof = {
        runId: task.runId, round: task.round, verificationMode: semantic.verificationMode,
        formalRedReproduced: Boolean(semantic.formalRedReproduced),
      };
    }
  } else if (result.verdictExitCode === 1 && task.round < state.maxRounds) {
    task.round += 1;
    task.action = null;
  } else {
    const reason = result.verdictExitCode === 2 || result.verdictExitCode === 1 ? 'exhausted' : result.verdictExitCode === 3 ? 'no_verdict' : 'technical_failed';
    task.status = reason === 'exhausted' ? 'exhausted' : 'waiting_user';
    state.status = result.verdictExitCode === 10 ? 'technical_failed' : 'waiting_user';
    state.interruption = { taskId: task.id, runId: task.runId, round: task.round, reason, verdictExitCode: result.verdictExitCode };
  }
  atomicWrite(state.statePath, state);
  return state;
}

function result(statePath, identity) {
  const state = readJson(statePath);
  validateStateLocation(statePath, state);
  const taskResults = Object.fromEntries(state.order.map((id) => [id, state.tasks[id]]));
  let verdictExitCode;
  if (state.status === 'completed') verdictExitCode = 0;
  else if (state.status === 'retry') verdictExitCode = 1;
  else if (state.status === 'technical_failed') verdictExitCode = 10;
  else if (state.status === 'waiting_user') verdictExitCode = state.interruption && state.interruption.verdictExitCode === 3 ? 3 : 2;
  else throw new ContractError('L1 has no terminal result');
  if (!identity || typeof identity !== 'object' || Array.isArray(identity)) throw new ContractError('L1 identity is required');
  if (identity.tasksDigest !== state.tasksDigest || identity.gateDigest !== state.gateDigest) {
    throw new ContractError('L1 tasks/gate identity mismatch');
  }
  // checkerDigest 不收口信任调用方推导，由 init 冻结的 state.checkers 聚合派生为权威值；
  // 真实 checker 资产漂移由 runAggregateGate 按 entry.digest 逐条复查兜底。
  identity = { tasksDigest: state.tasksDigest, gateDigest: state.gateDigest, checkerDigest: digest(state.checkers || []) };
  atomicWrite(state.taskResultsPath, { protocolVersion: '3.0', workflowRunId: state.workflowRunId, sourceIdentity: state.sourceIdentity, tasks: taskResults });

  // L1 聚合 gate：全部 task scoped-PASS 后，执行一次冻结的 verifier checker 作为收口证据。
  // noRun 只写声明式 fragment；非 noRun 时运行失败（RETRY）或 checker 基础设施故障（10）都
  // 不得合成 PASS proof —— 否则证据就绕开了冻结的"确定性 Checker"。
  const gate = [];
  if (verdictExitCode === 0 && !state.noRun) {
    try {
      const aggregate = runAggregateGate(state, state.outerRound);
      gate.push(...aggregate.fragments);
      if (!aggregate.ok) verdictExitCode = 1;
    } catch (error) {
      const roundDir = path.join(state.fragmentsPath, `round-${state.outerRound}`);
      fs.mkdirSync(roundDir, { recursive: true });
      atomicWrite(path.join(roundDir, 'gate-technical-failure.json'), {
        runId: state.levelRunId, round: state.outerRound, error: error.message,
      });
      verdictExitCode = 10;
    }
  } else if (verdictExitCode === 0 && state.noRun) {
    const roundDir = path.join(state.fragmentsPath, `round-${state.outerRound}`);
    fs.mkdirSync(roundDir, { recursive: true });
    for (const entry of (state.checkers || []).filter((candidate) => candidate.kind === 'verifier')) {
      const fragment = {
        checker: entry.checker, pass: true, runId: state.levelRunId, round: state.outerRound,
        findings: ['skipped: L1 noRun (frozen checker not executed)'],
      };
      atomicWrite(path.join(roundDir, `${entry.checker}.json`), fragment);
      gate.push({ checker: entry.checker, pass: true, command: null, logPath: null, fragment: path.join(roundDir, `${entry.checker}.json`) });
    }
  }

  const output = {
    workflowRunId: state.workflowRunId, level: 'L1', runId: state.levelRunId, round: state.outerRound,
    verdictExitCode, sourceIdentity: state.sourceIdentity, identity,
    progressDigest: `sha256:${crypto.createHash('sha256').update(canonical(taskResults), 'utf8').digest('hex')}`,
  };
  if ([0, 1, 2].includes(verdictExitCode)) {
    if (verdictExitCode === 2) {
      const task = state.interruption && state.interruption.taskId ? state.tasks[state.interruption.taskId] : null;
      if (!task || !task.lastEvidence) throw new ContractError('L1 interruption is missing task evidence');
      atomicWrite(path.join(state.fragmentsPath, 'interruption-evidence.json'), {
        protocolVersion: '3.0', workflowRunId: state.workflowRunId, runId: state.levelRunId,
        round: state.outerRound, taskId: task.id, taskResultPath: task.lastResultPath, evidence: task.lastEvidence,
      });
    }
    output.fragmentsPath = state.fragmentsPath;
  }
  if (verdictExitCode === 0) {
    const gateHash = state.gateDigest.slice('sha256:'.length);
    const stage = 'tdd-L1';
    const proof = crypto.createHash('sha256').update(`${state.levelRunId}|${stage}|${state.outerRound}|${gateHash}`, 'utf8').digest('hex');
    atomicWrite(state.verdictProofPath, { runId: state.levelRunId, stage, round: state.outerRound, gateHash, proof });
    atomicWrite(path.join(state.fragmentsPath, `round-${state.outerRound}`, 'l1-completion.json'), {
      protocolVersion: '3.0', workflowRunId: state.workflowRunId, runId: state.levelRunId,
      round: state.outerRound, summary: completionSummary(state),
      gate,
      tasks: state.order.map((id) => {
        const task = state.tasks[id];
        return { taskId: id, runId: task.runId, round: task.round, status: task.status, proof: task.promotion.proof.path };
      }),
    });
    output.verdictProofPath = state.verdictProofPath;
  }
  atomicWrite(state.resultPath, output);
  return output;
}

function completionSummary(state) {
  const count = { scoped: 0, project: 0, none: 0 };
  for (const id of state.order) count[scopeKind(state.tasks[id])] += 1;
  return `per-task gates: scoped=${count.scoped} project=${count.project} none=${count.none}; aggregate gate: ${state.noRun ? 'skipped-noRun' : 'executed-pass'}`;
}

function countRoundFragments(fragmentsPath, round) {
  const dir = path.join(fragmentsPath, `round-${round}`);
  let names;
  try { names = fs.readdirSync(dir); } catch (_) { return 0; }
  return names.filter((name) => name.endsWith('.json')).length;
}

// Deterministically unstick a running task whose agent ended without writing a
// task-result (e.g. degraded into a text-only final turn). If a valid result
// already exists, record it; otherwise synthesize one from on-disk evidence via
// write_task_result.js, then record it. Fails closed (leaves the task running
// and reports) when no evidence exists.
function recoverTask(statePath, taskId) {
  const state = readJson(statePath);
  validateStateLocation(statePath, state);
  const task = state.tasks[taskId];
  if (!task) throw new ContractError(`unknown task ${taskId}`);
  if (task.status !== 'running') throw new ContractError(`task ${taskId} is ${task.status}; only running tasks can be recovered`);
  if (!task.action) throw new ContractError(`task ${taskId} has no active action`);
  const resultPath = task.action.resultPath;
  let existing = null;
  try { existing = readJson(resultPath); } catch (_) { /* missing or unparseable */ }
  if (existing && Number.isInteger(existing.verdictExitCode)) return recordTask(statePath, resultPath);
  const write = spawnSync(process.execPath, [path.join(__dirname, 'write_task_result.js'), task.action.envelopePath], { encoding: 'utf8' });
  let parsed = null;
  try { parsed = JSON.parse(write.stdout.trim().split('\n').filter(Boolean).pop()); } catch (_) { /* non-JSON output */ }
  if (write.status !== 0 || !parsed || parsed.ok !== true) {
    throw new ContractError(`cannot synthesize task-result for ${taskId}: ${(write.stderr || write.stdout || '').trim()}`);
  }
  return recordTask(statePath, parsed.resultPath || resultPath);
}

function health(statePath) {
  const state = readJson(statePath);
  validateStateLocation(statePath, state);
  const report = {
    protocolVersion: '3.0', workflowRunId: state.workflowRunId, status: state.status,
    interruption: state.interruption, tasks: [],
  };
  for (const id of state.order) {
    const task = state.tasks[id];
    const entry = { taskId: id, status: task.status, attempt: task.attempt, round: task.round };
    if (task.action) {
      entry.hasEnvelope = fs.existsSync(task.action.envelopePath);
      entry.hasResult = fs.existsSync(task.action.resultPath);
      entry.hasProof = fs.existsSync(task.action.verdictProofPath);
      entry.fragments = countRoundFragments(task.action.fragmentsPath, task.action.round);
    }
    report.tasks.push(entry);
  }
  return report;
}

function parse(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) args._.push(argv[i]);
    else {
      const key = argv[i].slice(2);
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new ContractError(`missing value for --${key}`, 2);
      args[key] = argv[++i];
    }
  }
  return args;
}
function need(args, key) { if (!args[key]) throw new ContractError(`--${key} is required`, 2); return args[key]; }

function main(argv) {
  try {
    const args = parse(argv);
    let output;
    if (args._[0] === 'init') output = init({
      statePath: need(args, 'state'), artifactRoot: need(args, 'artifact-root'), resultPath: need(args, 'result-path'),
      fragmentsPath: need(args, 'fragments-path'), verdictProofPath: need(args, 'verdict-proof-path'),
      tasksPath: need(args, 'tasks'), sourcePath: need(args, 'source'), gatePath: need(args, 'gate'),
      workflowRunId: need(args, 'workflow-run-id'), levelRunId: need(args, 'run-id'),
      outerRound: Number(need(args, 'round')), sourceIdentity: need(args, 'source-identity'),
      resourceLimitsPath: args['resource-limits'] || null,
      noRun: args['no-run'] === 'true',
      checkersManifestPath: need(args, 'checkers'),
    });
    else if (args._[0] === 'next') output = next(need(args, 'state'));
    else if (args._[0] === 'record-task') output = recordTask(need(args, 'state'), need(args, 'result'));
    else if (args._[0] === 'recover-task') output = recoverTask(need(args, 'state'), need(args, 'task'));
    else if (args._[0] === 'health') output = health(need(args, 'state'));
    else if (args._[0] === 'result') output = result(need(args, 'state'), readJson(need(args, 'identity')));
    else throw new ContractError(
      'usage: l1_task_manager.js init --state <path> --artifact-root <path> --result-path <path> --fragments-path <path> --verdict-proof-path <path> --tasks <path> --source <project-root> --gate <gate.json> --workflow-run-id <id> --run-id <id> --round <n> --source-identity <digest> [--resource-limits <path>] --checkers <manifest.json> [--no-run true] | next --state <path> | record-task --state <path> --result <path> | recover-task --state <path> --task <taskId> | health --state <path> | result --state <path> --identity <path>',
      2,
    );
    process.stdout.write(`${JSON.stringify(output)}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return error.code || 3;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { init, next, recordTask, recoverTask, health, result, validateProof, runAggregateGate, readCheckersManifest, renderCommand };
