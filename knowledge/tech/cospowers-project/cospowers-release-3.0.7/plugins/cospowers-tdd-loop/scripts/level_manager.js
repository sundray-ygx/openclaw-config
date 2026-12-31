#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { canonical, digest, validateTasks } = require('./validate_tasks');
const { HOOKS, getExtensions } = require('./get_ext_skill');
const { projectLayout } = require('./tdd_paths');

const LEVELS = ['L1', 'L2'];
const EXIT_NAMES = { 0: 'PASS', 1: 'RETRY', 2: 'EXHAUSTED', 3: 'NO_VERDICT', 10: 'TECHNICAL_FAILED' };
const TASK_TYPES = new Set(['coding', 'testing']);
const TEST_FRAMEWORKS = new Set(['auto', 'mcp', 'rf', 'claw']);

class ContractError extends Error {
  constructor(message, code = 3) { super(message); this.code = code; }
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new ContractError(`cannot read JSON ${file}: ${error.message}`); }
}

function shaText(text) {
  return `sha256:${crypto.createHash('sha256').update(text, 'utf8').digest('hex')}`;
}

function fileDigest(file, json = false) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return json ? digest(JSON.parse(text)) : shaText(text);
  } catch (error) {
    throw new ContractError(`identity input unavailable ${file}: ${error.message}`);
  }
}

function treeDigest(directory) {
  const root = path.resolve(directory);
  let stat;
  try { stat = fs.statSync(root); }
  catch (error) { throw new ContractError(`evidence directory unavailable ${root}: ${error.message}`); }
  if (!stat.isDirectory()) throw new ContractError(`evidence path is not a directory: ${root}`);
  const entries = [];
  function visit(current) {
    for (const name of fs.readdirSync(current).sort()) {
      const file = path.join(current, name);
      const item = fs.lstatSync(file);
      if (item.isSymbolicLink()) throw new ContractError(`evidence directory contains a symbolic link: ${file}`);
      if (item.isDirectory()) visit(file);
      else if (item.isFile()) entries.push({ path: path.relative(root, file), digest: fileDigest(file) });
    }
  }
  visit(root);
  return digest(entries);
}

function atomicWrite(file, value) {
  const target = path.resolve(file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = path.join(path.dirname(target), `.tdd-state-${process.pid}-${Date.now()}.tmp`);
  try {
    const fd = fs.openSync(temp, 'wx');
    try {
      fs.writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, target);
  } catch (error) {
    try { fs.unlinkSync(temp); } catch (_) { /* best effort */ }
    throw error;
  }
}

function isInside(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function requireProjectPath(cospowersRoot, candidate, label) {
  if (typeof candidate !== 'string' || candidate.trim() === '' || !path.isAbsolute(candidate)) {
    throw new ContractError(`${label} must be an absolute project-level path`);
  }
  const resolved = path.resolve(candidate);
  if (!isInside(cospowersRoot, resolved)) throw new ContractError(`${label} must stay inside ${cospowersRoot}`);
  return resolved;
}

function resolveProjectInputs({ projectRoot, workflowRunId, configPath, tasksPath }) {
  if (typeof workflowRunId !== 'string' || workflowRunId.trim() === '') {
    throw new ContractError('workflowRunId is required to resolve the per-run init receipt');
  }
  const layout = projectLayout(projectRoot, workflowRunId);
  const receipt = readJson(layout.initReceiptPath);
  if (receipt.status !== 'initialized') throw new ContractError('project init receipt must have status=initialized');
  if (path.resolve(receipt.projectRoot || '') !== layout.projectRoot) throw new ContractError('project init receipt projectRoot mismatch');
  if (path.resolve(receipt.config || '') !== layout.configPath) throw new ContractError('project init receipt config mismatch');
  if (path.resolve(receipt.tasks || '') !== layout.tasksPath) throw new ContractError('project init receipt tasks mismatch');
  if (receipt.requiresTasks !== false) throw new ContractError('project tasks are not frozen by cos-tdd-init; rerun project initialization');
  if (configPath && path.resolve(configPath) !== layout.configPath) throw new ContractError('workflow config must come from cos-tdd-init project receipt');
  if (tasksPath && path.resolve(tasksPath) !== layout.tasksPath) throw new ContractError('frozen tasks must come from cos-tdd-init project receipt');
  if (receipt.testConfig !== null && receipt.testConfig !== undefined) {
    receipt.testConfig = requireProjectPath(layout.rulesRoot, receipt.testConfig, 'receipt.testConfig');
    if (receipt.testConfig !== layout.autoTestConfigPath) throw new ContractError('project init receipt testConfig mismatch');
  }
  return { ...layout, receipt };
}

function validateProjectConfigAssets(config, projectInputs) {
  const resolveProjectPath = (value, label) => resolveConfigPath('', projectInputs.projectRoot, value, label);
  const requireAssetPath = (value, label) => {
    const resolved = resolveProjectPath(value, label);
    if (!isInside(projectInputs.rulesRoot, resolved) && !isInside(projectInputs.stageRoot, resolved)) {
      throw new ContractError(`${label} must stay inside ${projectInputs.rulesRoot} or ${projectInputs.stageRoot}`);
    }
    return resolved;
  };
  for (const root of config.checkerRoots) requireAssetPath(root, 'checkerRoots entry');
  for (const level of config.levels) {
    const input = config.levelInputs[level];
    requireAssetPath(input.gate, `${level}.gate`);
    if (input.execute.testConfig !== undefined) {
      const testConfig = requireProjectPath(projectInputs.rulesRoot, resolveProjectPath(input.execute.testConfig, `${level}.execute.testConfig`), `${level}.execute.testConfig`);
      if (!projectInputs.receipt.testConfig || testConfig !== projectInputs.receipt.testConfig) {
        throw new ContractError(`${level}.execute.testConfig must match the cos-tdd-init receipt`);
      }
    }
  }
}

function readState(statePath) {
  const state = readJson(statePath);
  if (!state.projectRoot || !state.workflowRunId) throw new ContractError('workflow state is missing project identity');
  const layout = projectLayout(state.projectRoot, state.workflowRunId);
  requireProjectPath(layout.outputRoot, statePath, 'workflow state');
  if (path.resolve(statePath) !== layout.statePath || state.runRoot !== layout.runRoot) {
    throw new ContractError('workflow state path does not match the resolved stageRoot/output/<workflowRunId>');
  }
  validateActiveAction(state);
  return state;
}

function readProjectConfig(state, allowChanged = false) {
  const projectInputs = resolveProjectInputs({
    projectRoot: state.projectRoot,
    workflowRunId: state.workflowRunId,
    configPath: state.configPath,
    tasksPath: state.tasksPath,
  });
  const currentDigest = fileDigest(projectInputs.configPath, true);
  if (!allowChanged && state.configDigest && currentDigest !== state.configDigest) {
    throw new ContractError('project config changed during the active workflow; resume or start a new workflowRunId');
  }
  const config = readJson(projectInputs.configPath);
  validateConfig(config);
  validateProjectConfigAssets(config, projectInputs);
  return config;
}

function canonicalArtifactRoot(state, level, attempt, round) {
  if (!LEVELS.includes(level)) throw new ContractError(`invalid artifact level ${level}`);
  if (!Number.isInteger(attempt) || attempt < 1 || !Number.isInteger(round) || round < 1) {
    throw new ContractError('artifact path requires positive attempt and round');
  }
  return path.join(state.runRoot, level, `attempt-${attempt}`, `round-${round}`);
}

function expectedActionPaths(state, action) {
  const item = selectedLevel(state, action.level);
  const artifactRoot = canonicalArtifactRoot(state, action.level, item.attempt, action.round);
  const paths = { artifactRoot };
  let envelopeName;
  const seq = Number.isInteger(action.extSeq) && action.extSeq > 1 ? `-${action.extSeq}` : '';
  if (action.action === 'run_level') {
    paths.resultPath = path.join(artifactRoot, 'level-result.json');
    paths.pevStatePath = path.join(artifactRoot, 'level-state.json');
    paths.fragmentsPath = path.join(artifactRoot, 'verify');
    paths.verdictProofPath = path.join(artifactRoot, 'verdict-pass.json');
    envelopeName = 'run-level-action.json';
  } else if (action.action === 'invoke_extension' && HOOKS.has(action.hook)) {
    if (action.hook.startsWith('post-')) {
      paths.analysisOutputPath = path.join(artifactRoot, `post-analysis${seq}.md`);
      paths.resultPath = path.join(artifactRoot, `post-result${seq}.json`);
    } else if (action.hook.startsWith('finally-')) {
      paths.resultPath = path.join(artifactRoot, `finally-result${seq}.json`);
    }
    envelopeName = `${action.hook}-action${seq}.json`;
  } else {
    throw new ContractError('active action has an unsupported type or hook');
  }
  paths.envelopePath = path.join(artifactRoot, envelopeName);
  for (const [key, value] of Object.entries(paths)) requireProjectPath(state.runRoot, value, `active action ${key}`);
  return paths;
}

function validateActiveAction(state) {
  if (!state.activeAction) return;
  const action = state.activeAction;
  const item = selectedLevel(state, action.level);
  if (action.workflowRunId !== state.workflowRunId || action.runId !== item.runId
    || action.round !== item.round || action.attempt !== item.attempt) {
    throw new ContractError('active action identity does not match workflow Level state');
  }
  if (!action.inputs || action.inputs.tasks !== state.tasksPath || action.inputs.source !== state.projectRoot) {
    throw new ContractError('active action inputs do not match the frozen project inputs');
  }
  if (action.action === 'run_level'
    && (canonical(action.paths) !== canonical(item.paths) || canonical(action.identity) !== canonical(item.expectedIdentity))) {
    throw new ContractError('active run_level action does not match the frozen Level identity');
  }
  for (const [key, expected] of Object.entries(expectedActionPaths(state, action))) {
    if (typeof action[key] !== 'string' || path.resolve(action[key]) !== expected) {
      throw new ContractError(`active action ${key} does not match the canonical run path`);
    }
  }
  if (canonical(readJson(action.envelopePath)) !== canonical(action)) {
    throw new ContractError('persisted action envelope does not match workflow state');
  }
}

function requireActionPath(action, candidate, label) {
  if (typeof candidate !== 'string' || !path.isAbsolute(candidate) || !isInside(action.artifactRoot, candidate)) {
    throw new ContractError(`${label} must stay inside the active artifactRoot`);
  }
  return path.resolve(candidate);
}

function resolveConfigPath(pluginRoot, projectRoot, value, label) {
  if (typeof value !== 'string' || value.trim() === '') throw new ContractError(`${label} must be a path`);
  if (path.isAbsolute(value)) return value;
  const normalized = value.replace(/\\/g, '/');
  if (normalized === '.cospowers' || normalized.startsWith('.cospowers/')) {
    return path.resolve(projectRoot, value);
  }
  return path.resolve(pluginRoot, value);
}

function validateConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new ContractError('config must be an object');
  const topLevelAllowed = new Set(['protocolVersion', 'levels', 'maxTotalRounds', 'stagnationLimit', 'checkerRoots', 'extensions', 'levelInputs', 'resourceLimits']);
  const topLevelUnknown = Object.keys(config).filter((key) => !topLevelAllowed.has(key));
  if (topLevelUnknown.length) throw new ContractError(`config contains unknown keys: ${topLevelUnknown.join(',')}`);
  if (config.protocolVersion !== '3.0') throw new ContractError('config.protocolVersion must equal "3.0"');
  if (!Array.isArray(config.levels) || config.levels.length === 0) throw new ContractError('config.levels must be non-empty');
  const unique = [...new Set(config.levels)];
  if (unique.length !== config.levels.length || unique.some((level) => !LEVELS.includes(level))) throw new ContractError('config.levels must contain unique L1-L2 values');
  if (!Number.isInteger(config.maxTotalRounds) || config.maxTotalRounds < 1) throw new ContractError('maxTotalRounds must be a positive integer');
  if (!Number.isInteger(config.stagnationLimit) || config.stagnationLimit < 1) throw new ContractError('stagnationLimit must be a positive integer');
  if (!Array.isArray(config.checkerRoots) || config.checkerRoots.length === 0 || config.checkerRoots.some((root) => typeof root !== 'string' || root.trim() === '')) throw new ContractError('checkerRoots must be a non-empty array of paths');
  if (new Set(config.checkerRoots).size !== config.checkerRoots.length) throw new ContractError('checkerRoots must not contain duplicates');
  if (config.extensions !== undefined && (!config.extensions || typeof config.extensions !== 'object' || Array.isArray(config.extensions))) throw new ContractError('extensions must be an object');
  if (config.resourceLimits !== undefined) {
    const limits = config.resourceLimits;
    if (!limits || typeof limits !== 'object' || Array.isArray(limits)) throw new ContractError('resourceLimits must be an object');
    if (!Number.isInteger(limits.maxParallelTasks) || limits.maxParallelTasks < 1) throw new ContractError('resourceLimits.maxParallelTasks must be a positive integer');
    if (limits.go !== undefined) {
      if (!limits.go || typeof limits.go !== 'object' || Array.isArray(limits.go)) throw new ContractError('resourceLimits.go must be an object');
      if (!Number.isInteger(limits.go.concurrency) || limits.go.concurrency < 1) throw new ContractError('resourceLimits.go.concurrency must be a positive integer');
      if (limits.go.env !== undefined && (!limits.go.env || typeof limits.go.env !== 'object' || Array.isArray(limits.go.env))) throw new ContractError('resourceLimits.go.env must be an object');
    }
  }
  if (!config.levelInputs || typeof config.levelInputs !== 'object' || Array.isArray(config.levelInputs)) throw new ContractError('levelInputs must be an object');
  for (const level of unique) {
    const input = config.levelInputs[level];
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ContractError(`levelInputs.${level} is required`);
    if (typeof input.gate !== 'string' || input.gate.trim() === '') throw new ContractError(`levelInputs.${level}.gate is required`);
    if (!input.execute || typeof input.execute !== 'object' || Array.isArray(input.execute)) throw new ContractError(`levelInputs.${level}.execute is required`);
    const executeUnknown = Object.keys(input.execute).filter((key) => !['initialTaskType', 'retryTaskType', 'framework', 'testConfig', 'noRun'].includes(key));
    if (executeUnknown.length) throw new ContractError(`levelInputs.${level}.execute contains unknown keys: ${executeUnknown.join(',')}`);
    if (input.execute.noRun !== undefined && typeof input.execute.noRun !== 'boolean') throw new ContractError(`levelInputs.${level}.execute.noRun must be a boolean`);
    for (const key of ['initialTaskType', 'retryTaskType']) {
      if (!TASK_TYPES.has(input.execute[key])) throw new ContractError(`levelInputs.${level}.execute.${key} must be coding or testing`);
    }
    if (input.execute.framework !== undefined && !TEST_FRAMEWORKS.has(input.execute.framework)) {
      throw new ContractError(`levelInputs.${level}.execute.framework must be auto, mcp, rf or claw`);
    }
    if (input.execute.testConfig !== undefined && (typeof input.execute.testConfig !== 'string' || input.execute.testConfig.trim() === '')) {
      throw new ContractError(`levelInputs.${level}.execute.testConfig must be a path`);
    }
    const unknown = Object.keys(input).filter((key) => !['gate', 'execute'].includes(key));
    if (unknown.length) throw new ContractError(`levelInputs.${level} contains unknown keys: ${unknown.join(',')}`);
  }
  if (unique.includes('L2') && config.levelInputs.L2.execute.initialTaskType !== 'testing') {
    throw new ContractError('L2 execute.initialTaskType must be testing: the first L2 round always runs a real functional test before any fix');
  }
  for (const hook of Object.keys(config.extensions || {})) if (!HOOKS.has(hook)) throw new ContractError(`unknown extension hook: ${hook}`);
  for (const hook of HOOKS) getExtensions(config, hook);
  if (unique.includes('L2') && getExtensions(config, 'finally-L1').length !== 0) {
    throw new ContractError('extensions.finally-L1 must be empty when L2 is selected');
  }
  return unique.sort((a, b) => LEVELS.indexOf(a) - LEVELS.indexOf(b));
}

function checkerManifest(pluginRoot, projectRoot, gate, checkerRoots = ['stages']) {
  const roots = checkerRoots.map((root) => resolveConfigPath(pluginRoot, projectRoot, root, 'checkerRoots entry'));
  const checkerNames = [...new Set([
    ...gate.required,
    ...(Array.isArray(gate.rules) ? gate.rules.map((rule) => rule && rule.checker).filter(Boolean) : []),
  ])].sort();
  return checkerNames.map((checker) => {
    let selected = null;
    for (const root of roots) {
      const candidates = [
        { kind: 'verifier', file: path.join(root, 'verifiers', `${checker}.sh`) },
        { kind: 'checklist', file: path.join(root, 'checklists', `${checker}.md`) },
        { kind: 'rubric', file: path.join(root, 'rubrics', `${checker}.json`) },
      ];
      selected = candidates.find((candidate) => fs.existsSync(candidate.file));
      if (selected) break;
    }
    if (!selected) throw new ContractError(`required checker unresolved: ${checker}; searched ${roots.join(', ')}`);
    return {
      checker,
      kind: selected.kind,
      path: path.resolve(selected.file),
      digest: fileDigest(selected.file, selected.kind === 'rubric'),
    };
  });
}

function snapshotLevel(pluginRoot, projectRoot, tasksDigest, level, input, checkerRoots) {
  const gatePath = resolveConfigPath(pluginRoot, projectRoot, input.gate, `${level}.gate`);
  const gate = readJson(gatePath);
  if (!Array.isArray(gate.required) || gate.required.length === 0 || gate.required.some((checker) => typeof checker !== 'string' || checker === '')) throw new ContractError(`${level} gate.required must contain checker names`);
  if (!Number.isInteger(gate.max_rounds) || gate.max_rounds < 1) throw new ContractError(`${level} gate.max_rounds must be a positive integer`);
  const checkers = checkerManifest(pluginRoot, projectRoot, gate, checkerRoots);
  const executePolicy = { initialTaskType: input.execute.initialTaskType, retryTaskType: input.execute.retryTaskType };
  if (input.execute.noRun !== undefined) executePolicy.noRun = input.execute.noRun;
  if (input.execute.framework !== undefined) executePolicy.framework = input.execute.framework;
  if (input.execute.testConfig !== undefined) {
    executePolicy.testConfig = resolveConfigPath(pluginRoot, projectRoot, input.execute.testConfig, `${level}.execute.testConfig`);
    executePolicy.testConfigDigest = fileDigest(executePolicy.testConfig);
  }
  return {
    paths: { gate: gatePath, checkers },
    executePolicy,
    identity: {
      tasksDigest,
      gateDigest: fileDigest(gatePath, true),
      checkerDigest: digest(checkers),
    },
    maxRounds: gate.max_rounds,
  };
}

function runId(workflowRunId, level, attempt) {
  return `${workflowRunId}:${level}:attempt-${attempt}`;
}

// L2 的 round 是 gate 单元：每个 attempt 第一轮恒为纯 testing 首测（validateConfig 强制 initial=testing）；
// RETRY 后的轮次若是修复轮（retryTaskType===coding），在 execute.plan 前置一个 coding 步（buildRoundExecute），
// coding+testing 合为同一 round、round 只 +1，不再产生独立 coding-only round。交替收敛的 postTaskType 因此删除：
// L2 的 currentExecuteTaskType 恒为 terminal 类型 testing，L1 恒为 coding（resetLevel/initState 已设为 initial）。
function terminalTaskType(level) {
  return level === 'L1' ? 'coding' : 'testing';
}

function acceptedSourceIdentity(item) {
  return item.acceptedSourceIdentity || (item.promotion && item.promotion.sourceIdentity) || null;
}

function resetLevel(config, level, item, status = 'stale') {
  item.status = status;
  item.promotion = null;
  item.finalization = null;
  item.extQueue = null;
  item.acceptedSourceIdentity = null;
  item.round = 0;
  item.phase = 'idle';
  item.progressDigest = null;
  item.stagnantRounds = 0;
  item.lastResultDigest = null;
  item.lastResultPath = null;
  item.previousFragments = null;
  item.previousAnalysis = null;
  item.currentExecuteTaskType = item.executePolicy.initialTaskType;
  item.attempt += 1;
  item.runId = runId(config.workflowRunId, level, item.attempt);
}

function initState({ statePath, configPath, tasksPath, projectRoot, pluginRoot, workflowRunId, sourceIdentity }) {
  if (typeof workflowRunId !== 'string' || workflowRunId.trim() === '') throw new ContractError('workflowRunId is required', 2);
  if (typeof sourceIdentity !== 'string' || sourceIdentity.trim() === '') throw new ContractError('sourceIdentity is required', 2);
  if (typeof projectRoot !== 'string' || projectRoot.trim() === '') throw new ContractError('projectRoot is required', 2);
  const projectInputs = resolveProjectInputs({ projectRoot, workflowRunId, configPath, tasksPath });
  if (path.resolve(statePath) !== projectLayout(projectInputs.projectRoot, workflowRunId).statePath) {
    throw new ContractError('state must be <docsRoot>/6-tdd-loop/output/<workflowRunId>/state.json', 2);
  }
  if (fs.existsSync(statePath)) {
    const existing = readState(statePath);
    if (existing.workflowRunId !== workflowRunId) throw new ContractError('state already belongs to a different workflowRunId', 2);
    if (existing.sourceIdentity !== sourceIdentity) {
      throw new ContractError('existing workflow sourceIdentity differs; use resume or a new workflowRunId', 2);
    }
    const existingTasks = validateTasks(readJson(existing.tasksPath), { projectRoot: existing.projectRoot });
    if (!existingTasks.valid || existingTasks.digest !== existing.tasksDigest) {
      throw new ContractError('frozen tasks changed; use resume or a new workflowRunId', 2);
    }
    readProjectConfig(existing);
    for (const level of existing.selectedLevels || []) {
      const item = existing.levels && existing.levels[level];
      if (!item || !item.executePolicy || !TASK_TYPES.has(item.currentExecuteTaskType)) throw new ContractError('state predates the explicit Execute policy; start a new workflowRunId', 2);
    }
    return existing;
  }
  const configPathResolved = projectInputs.configPath;
  const tasksPathResolved = projectInputs.tasksPath;
  const config = readJson(configPathResolved);
  const selectedLevels = validateConfig(config);
  validateProjectConfigAssets(config, projectInputs);
  const tasks = readJson(tasksPathResolved);
  const taskCheck = validateTasks(tasks, { projectRoot: projectInputs.projectRoot });
  if (!taskCheck.valid) throw new ContractError(`tasks contract failed: ${taskCheck.errors.join('; ')}`);

  const levels = {};
  for (const level of LEVELS) {
    if (!selectedLevels.includes(level)) {
      levels[level] = { status: 'skipped' };
      continue;
    }
    const snapshot = snapshotLevel(pluginRoot, projectInputs.projectRoot, taskCheck.digest, level, config.levelInputs[level], config.checkerRoots);
    levels[level] = {
      status: 'pending', attempt: 1, runId: runId(workflowRunId, level, 1), round: 0,
      phase: 'idle', maxRounds: snapshot.maxRounds, paths: snapshot.paths, expectedIdentity: snapshot.identity,
      previousFragments: null, previousAnalysis: null, progressDigest: null, stagnantRounds: 0,
      executePolicy: snapshot.executePolicy, currentExecuteTaskType: snapshot.executePolicy.initialTaskType,
      promotion: null, finalization: null, extQueue: null, acceptedSourceIdentity: null, lastResultDigest: null, lastResultPath: null,
    };
  }
  const state = {
    protocolVersion: '3.0', workflowRunId, status: 'running', selectedLevels,
    currentLevel: selectedLevels[0], totalRounds: 0, maxTotalRounds: config.maxTotalRounds,
    stagnationLimit: config.stagnationLimit, sourceIdentity, projectRoot: projectInputs.projectRoot,
    runRoot: projectLayout(projectInputs.projectRoot, workflowRunId).runRoot, tasksPath: tasksPathResolved,
    tasksDigest: taskCheck.digest, configDigest: fileDigest(configPathResolved, true), configPath: configPathResolved,
    pluginRoot: path.resolve(pluginRoot), levels, identityTransitions: [], activeAction: null, interruption: null,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
  atomicWrite(statePath, state);
  return state;
}

function selectedLevel(state, level) {
  if (!state.selectedLevels.includes(level) || !state.levels[level]) throw new ContractError(`level ${level} is not selected`);
  return state.levels[level];
}

function issueAction(statePath, state, action) {
  const item = selectedLevel(state, action.level);
  action.attempt = item.attempt;
  Object.assign(action, expectedActionPaths(state, action));
  const seq = Number.isInteger(action.extSeq) && action.extSeq > 1 ? `:${action.extSeq}` : '';
  action.actionId = `${action.runId || state.workflowRunId}:round-${action.round || 0}:${action.action}:${action.hook || action.level || ''}${seq}`;
  atomicWrite(action.envelopePath, action);
  state.activeAction = action;
  state.updatedAt = new Date().toISOString();
  atomicWrite(statePath, state);
  return action;
}

function roundInputs(state, item) {
  const inputs = { tasks: state.tasksPath, source: state.projectRoot };
  if (item.previousFragments) inputs.previousFragments = item.previousFragments.path;
  if (item.previousAnalysis) inputs.previousAnalysis = item.previousAnalysis.path;
  return inputs;
}

function finallyInputs(state, item) {
  if (!item.promotion || !item.finalization) throw new ContractError('finally requires a completed Level promotion');
  return {
    tasks: state.tasksPath,
    source: state.projectRoot,
    passFragments: item.promotion.evidence.path,
    verdictProof: item.promotion.verdictProof.path,
    sourceIdentity: item.finalization.sourceIdentityCurrent || item.finalization.sourceIdentityBefore,
  };
}

function interrupt(state, item, reason, verdictExitCode, details = {}) {
  item.status = reason === 'technical_failed' ? 'technical_failed' : reason === 'exhausted' ? 'exhausted' : 'waiting_user';
  state.status = reason === 'technical_failed' ? 'technical_failed' : 'waiting_user';
  state.activeAction = null;
  state.interruption = {
    workflowRunId: state.workflowRunId, level: state.currentLevel, runId: item.runId,
    round: item.round, reason, verdictExitCode, ...details, at: new Date().toISOString(),
  };
}

// L2 的 round 是 gate 单元：taskType 恒为 terminal 类型（L2=testing）。testing 配置（skills/framework/testConfig）
// 来自 test-<level> 扩展与 executePolicy。修复轮（round>1 且 retryTaskType===coding）在 execute.plan 前置
// [{type:'coding'}]，由 Execute dispatcher 先跑 cos-tdd-coding、再对 terminal testing 步做 brief gate。
function buildRoundExecute(level, item, config) {
  const execute = { taskType: terminalTaskType(level) };
  if (item.executePolicy.noRun === true) execute.noRun = true;
  if (level === 'L1') return execute;
  const skills = getExtensions(config, `test-${level}`);
  execute.skills = skills.length ? skills : ['cospowers-tdd-loop:auto-test'];
  if (item.executePolicy.framework) execute.framework = item.executePolicy.framework;
  if (item.executePolicy.testConfig) execute.testConfig = item.executePolicy.testConfig;
  if (item.round > 1 && item.executePolicy.retryTaskType === 'coding') execute.plan = [{ type: 'coding' }];
  return execute;
}

// gate-first 兄弟仲裁：passed 兄弟的 acceptedSourceIdentity 落后于 state.sourceIdentity 时，先跑其自己的
// 冻结聚合 gate（run_sibling_gate.js）在新源码上判定；gate 通过则接受（保留 promotion、不重跑），否则保守
// reset stale。unrunnable/技术失败一律视为不接受（fail-closed，宁重跑不放行）。
function arbitratePassedSibling(statePath, state, level) {
  const runner = path.join(state.pluginRoot, 'scripts', 'run_sibling_gate.js');
  const result = spawnSync(process.execPath,
    [runner, '--state', statePath, '--source', state.projectRoot, '--level', level,
      '--source-identity', state.sourceIdentity],
    { encoding: 'utf8', timeout: 30 * 60 * 1000 });
  if (result.status === 0 && result.stdout) {
    try {
      const parsed = JSON.parse(result.stdout);
      if (parsed && parsed.ok === true && parsed.pass === true) return { accept: true };
      return { accept: false, reason: (parsed && parsed.reason) || 'sibling_gate_failed' };
    } catch (_) { /* fallthrough to technical */ }
  }
  return { accept: false, reason: 'sibling_gate_technical' };
}

function nextAction(statePath) {
  const state = readState(statePath);
  if (state.status !== 'running') return { action: 'stop', workflowRunId: state.workflowRunId, status: state.status, interruption: state.interruption };
  const tasks = validateTasks(readJson(state.tasksPath), { projectRoot: state.projectRoot });
  if (!tasks.valid || tasks.digest !== state.tasksDigest) throw new ContractError('frozen tasks changed during the active workflow');
  const config = readProjectConfig(state);
  if (state.activeAction) return state.activeAction;

  // 是否存在待/在跑 Level（含尚未收口完成的 finally）：若有，passed 兄弟的 source 差异先不仲裁，
  // 等活跃 Level / finally 收敛后再 gate-first 判定（避免修复红轮或评审中间态反复把兄弟拉 stale）。
  // 只在收口边界（无活跃 Level）才跑兄弟自己的冻结聚合 gate。
  const hasActiveLevel = state.selectedLevels.some((lvl) => {
    const active = state.levels[lvl];
    return ['pending', 'stale', 'running'].includes(active.status)
      || (active.status === 'passed' && active.phase === 'finally');
  });

  for (const level of state.selectedLevels) {
    const item = state.levels[level];
    if (item.status === 'passed' && item.phase === 'finally') {
      state.currentLevel = level;
      const finalization = item.finalization;
      if (!finalization || !Array.isArray(finalization.skills) || finalization.skills.length === 0
        || finalization.index >= finalization.skills.length) {
        throw new ContractError(`${level} finally phase is missing its frozen Skill`);
      }
      if (finalization.status !== 'pending') throw new ContractError(`${level} finally is not ready to run`);
      const skill = finalization.skills[finalization.index];
      finalization.skill = skill;
      return issueAction(statePath, state, {
        action: 'invoke_extension', hook: `finally-${level}`, extSeq: finalization.index + 1, skill, level,
        workflowRunId: state.workflowRunId, runId: item.runId, round: item.round,
        inputs: finallyInputs(state, item),
      });
    }
    if (item.status === 'passed') {
      if (!item.promotion || canonical(item.promotion.identity) !== canonical(item.expectedIdentity)) {
        resetLevel({ workflowRunId: state.workflowRunId }, level, item, 'stale');
      } else if (acceptedSourceIdentity(item) !== state.sourceIdentity) {
        // gate-first 仲裁（惰性、仅在收口边界）：先跑兄弟自己的冻结聚合 gate，通过才保留 promotion，否则 reset 重跑。
        if (!hasActiveLevel) {
          const gate = arbitratePassedSibling(statePath, state, level);
          if (gate.accept) {
            item.acceptedSourceIdentity = state.sourceIdentity;
          } else {
            resetLevel({ workflowRunId: state.workflowRunId }, level, item, 'stale');
            item.staleReason = gate.reason || 'sibling_gate_failed';
          }
        }
      }
    }
    if (item.status === 'passed') continue;
    state.currentLevel = level;
    if (state.totalRounds >= state.maxTotalRounds) {
      interrupt(state, item, 'exhausted', 2, { trigger: 'workflow_max_total_rounds' });
      state.updatedAt = new Date().toISOString();
      atomicWrite(statePath, state);
      return { action: 'stop', workflowRunId: state.workflowRunId, status: state.status, interruption: state.interruption };
    }
    if (item.status === 'pending' || item.status === 'stale') {
      item.status = 'running';
      item.round = 1;
      item.phase = 'pre';
    }
    while (item.status === 'running') {
      if (item.phase === 'pre') {
        let queue = item.extQueue;
        if (!queue || queue.hook !== `pre-${level}`) {
          const skills = getExtensions(config, `pre-${level}`);
          queue = skills.length ? { hook: `pre-${level}`, skills, index: 0 } : null;
          item.extQueue = queue;
        }
        if (queue && queue.index < queue.skills.length) {
          return issueAction(statePath, state, {
            action: 'invoke_extension', hook: `pre-${level}`, extSeq: queue.index + 1,
            skill: queue.skills[queue.index], level,
            workflowRunId: state.workflowRunId, runId: item.runId, round: item.round,
            inputs: roundInputs(state, item),
          });
        }
        item.extQueue = null;
        item.phase = 'execute';
        continue;
      }
      if (item.phase === 'execute') {
        const execute = buildRoundExecute(level, item, config);
        return issueAction(statePath, state, {
          action: 'run_level', level, controller: level === 'L1' ? 'cos-tdd-coding' : 'tdd-loop',
          workflowRunId: state.workflowRunId, runId: item.runId, round: item.round,
          paths: item.paths, identity: item.expectedIdentity, inputs: roundInputs(state, item),
          sourceIdentity: state.sourceIdentity, execute,
        });
      }
      if (item.phase === 'post') {
        let queue = item.extQueue;
        if (!queue || queue.hook !== `post-${level}`) {
          const skills = getExtensions(config, `post-${level}`);
          queue = skills.length ? { hook: `post-${level}`, skills, index: 0 } : null;
          item.extQueue = queue;
        }
        if (queue && queue.index < queue.skills.length) {
          return issueAction(statePath, state, {
            action: 'invoke_extension', hook: `post-${level}`, extSeq: queue.index + 1,
            skill: queue.skills[queue.index], level,
            workflowRunId: state.workflowRunId, runId: item.runId, round: item.round,
            inputs: roundInputs(state, item),
          });
        }
        item.extQueue = null;
        item.previousAnalysis = null;
        item.currentExecuteTaskType = terminalTaskType(level);
        item.round += 1;
        item.phase = 'pre';
        continue;
      }
      throw new ContractError(`invalid phase ${item.phase} for ${level}`);
    }
  }
  state.status = 'completed';
  state.currentLevel = null;
  state.completedAt = new Date().toISOString();
  state.updatedAt = state.completedAt;
  atomicWrite(statePath, state);
  return { action: 'complete', workflowRunId: state.workflowRunId, status: state.status };
}

function extensionComplete(statePath, hook, actionId, analysisPath = null, postResultPath = null) {
  if (!HOOKS.has(hook)) throw new ContractError(`unknown extension hook: ${hook}`, 2);
  if (hook.startsWith('finally-')) throw new ContractError('finally extension must be completed with extension-record', 2);
  const state = readState(statePath);
  const action = state.activeAction;
  if (!action || action.action !== 'invoke_extension' || action.hook !== hook || action.actionId !== actionId) throw new ContractError(`${hook} is not the active action`);
  const item = selectedLevel(state, action.level);
  if (state.status !== 'running' || item.status !== 'running' || item.round !== action.round) throw new ContractError(`${hook} completion is stale`);
  if (hook.startsWith('pre-')) {
    if (analysisPath || postResultPath) throw new ContractError('pre extension cannot publish a post result');
    const queue = item.extQueue;
    if (!queue || queue.hook !== hook) throw new ContractError('pre extension queue is not active');
    queue.index += 1;
    if (queue.index >= queue.skills.length) {
      item.extQueue = null;
      item.phase = 'execute';
    }
  } else {
    let resolvedAnalysis = analysisPath ? path.resolve(analysisPath) : null;
    if (postResultPath) {
      if (analysisPath) throw new ContractError('post completion must use either legacy analysis or a structured result, not both');
      const resolvedResult = path.resolve(postResultPath);
      if (resolvedResult !== path.resolve(action.resultPath)) throw new ContractError('post result path does not match the active action');
      const result = readJson(resolvedResult);
      const allowed = new Set(['workflowRunId', 'level', 'runId', 'round', 'actionId', 'outcome', 'analysisPath', 'nextExecute']);
      const unknown = Object.keys(result).filter((key) => !allowed.has(key));
      if (unknown.length) throw new ContractError(`post result contains unknown keys: ${unknown.join(',')}`);
      if (result.workflowRunId !== state.workflowRunId || result.level !== action.level || result.runId !== item.runId || result.round !== item.round || result.actionId !== action.actionId) throw new ContractError('stale post result: workflowRunId/level/runId/round/actionId mismatch');
      if (!['completed', 'waiting_user', 'technical_failed'].includes(result.outcome)) throw new ContractError('post result has an unsupported outcome');
      if (result.outcome !== 'completed') {
        interrupt(state, item, result.outcome, result.outcome === 'technical_failed' ? 10 : 3, { trigger: 'post_extension', phase: 'post' });
        state.updatedAt = new Date().toISOString();
        atomicWrite(statePath, state);
        return state;
      }
      // 决策④：Post 只做分析，不再决定下一轮 Execute 类型。nextExecute 保留为 legacy 字段——若出现，
      // 类型必须合法，且 testing-gated 级别（L2）不得指向非 terminal 类型（不能要求独立 coding-only round）。
      if (result.nextExecute !== undefined) {
        if (!result.nextExecute || typeof result.nextExecute !== 'object' || Array.isArray(result.nextExecute)
          || !TASK_TYPES.has(result.nextExecute.taskType) || Object.keys(result.nextExecute).some((key) => key !== 'taskType')) {
          throw new ContractError('post result nextExecute.taskType must be coding or testing when present');
        }
        if (terminalTaskType(action.level) !== result.nextExecute.taskType) {
          throw new ContractError(`Post cannot override the next round plan on level ${action.level}; the round type is policy-derived (${terminalTaskType(action.level)})`);
        }
      }
      if (result.analysisPath !== undefined && (typeof result.analysisPath !== 'string' || result.analysisPath.trim() === '')) throw new ContractError('post result analysisPath must be a non-empty path');
      resolvedAnalysis = result.analysisPath ? path.resolve(result.analysisPath) : null;
    }
    if (resolvedAnalysis) {
      const resolved = resolvedAnalysis;
      if (resolved !== path.resolve(action.analysisOutputPath)) throw new ContractError('post analysis path does not match the active action');
      let stat;
      try { stat = fs.statSync(resolved); }
      catch (error) { throw new ContractError(`post analysis unavailable ${resolved}: ${error.message}`); }
      if (!stat.isFile() || stat.size === 0) throw new ContractError('post analysis must be a non-empty file');
      item.previousAnalysis = { path: resolved, digest: fileDigest(resolved), runId: item.runId, round: item.round };
    } else {
      item.previousAnalysis = null;
    }
    const queue = item.extQueue;
    if (!queue || queue.hook !== hook) throw new ContractError('post extension queue is not active');
    queue.index += 1;
    if (queue.index >= queue.skills.length) {
      item.extQueue = null;
      item.currentExecuteTaskType = terminalTaskType(action.level);
      item.round += 1;
      item.phase = 'pre';
    }
  }
  state.activeAction = null;
  state.updatedAt = new Date().toISOString();
  atomicWrite(statePath, state);
  return state;
}

function recordExtensionResult(statePath, resultPath) {
  const state = readState(statePath);
  const resolved = path.resolve(resultPath);
  const action = state.activeAction;
  // Idempotency: once a finalization has consumed this exact result, treat any
  // later call as a replay and return early — regardless of whether the
  // workflow has since advanced to another active action.
  for (const level of state.selectedLevels) {
    const finalization = state.levels[level].finalization;
    if (!finalization) continue;
    const receipts = Array.isArray(finalization.receipts) && finalization.receipts.length
      ? finalization.receipts
      : (finalization.result ? [finalization.result] : []);
    const replay = receipts.find((r) => r && path.resolve(r.path) === resolved && r.digest === fileDigest(resolved, true));
    if (replay) return state;
  }
  if (!action || action.action !== 'invoke_extension' || !action.hook || !action.hook.startsWith('finally-')) {
    throw new ContractError('result does not complete the active finally action');
  }
  if (path.resolve(resultPath) !== path.resolve(action.resultPath)) throw new ContractError('finally result path does not match the active action');
  const result = readJson(action.resultPath);
  const item = selectedLevel(state, result.level);
  const resultDigest = fileDigest(action.resultPath, true);
  if (state.status !== 'running') throw new ContractError(`cannot record extension result while workflow is ${state.status}`);
  if (!action || action.action !== 'invoke_extension' || action.hook !== `finally-${result.level}`) throw new ContractError('result does not complete the active finally action');
  if (item.status !== 'passed' || item.phase !== 'finally' || !item.finalization || item.finalization.status !== 'pending') throw new ContractError('finally result is not valid for the current Level phase');
  if (result.workflowRunId !== state.workflowRunId || result.runId !== item.runId || result.round !== item.round || result.actionId !== action.actionId) throw new ContractError('stale finally result: workflowRunId/runId/round/actionId mismatch');
  if (!['completed', 'waiting_user', 'technical_failed'].includes(result.outcome)) throw new ContractError('unsupported or missing finally outcome');
  if (typeof result.sourceIdentity !== 'string' || result.sourceIdentity === '') throw new ContractError('finally sourceIdentity is required');
  if (typeof result.checksPassed !== 'boolean') throw new ContractError('finally checksPassed must be boolean');
  if ((result.outcome === 'completed') !== result.checksPassed) throw new ContractError('completed finally requires checksPassed=true and interrupted finally requires false');
  const taskCheck = validateTasks(readJson(state.tasksPath), { projectRoot: state.projectRoot });
  if (!taskCheck.valid || taskCheck.digest !== state.tasksDigest) throw new ContractError('frozen tasks changed during finally');

  const receipt = { path: path.resolve(action.resultPath), digest: resultDigest };
  state.activeAction = null;
  const finalization = item.finalization;
  if (result.outcome === 'completed') {
    finalization.receipts = finalization.receipts || [];
    finalization.receipts.push({ actionId: action.actionId, ...receipt });
    finalization.result = receipt;
    finalization.index += 1;
    if (finalization.index >= finalization.skills.length) {
      const before = finalization.sourceIdentityBefore;
      finalization.status = 'completed';
      finalization.sourceIdentityAfter = result.sourceIdentity;
      finalization.checksPassed = true;
      finalization.completedAt = new Date().toISOString();
      item.phase = 'complete';
      state.sourceIdentity = result.sourceIdentity;
      // A-8：仅把“本级”acceptedSource 刷新为 finally 后的最终 source（本级已收口）；
      // 不再盲刷兄弟（早期 passed Level）的 acceptedSource——兄弟若落后于新 source，由 nextAction 收口边界
      // 做 gate-first 惰性仲裁（其冻结聚合 gate 通过才接受、失败才 reset 重跑），避免评审改码盲目放行。
      item.acceptedSourceIdentity = result.sourceIdentity;
      state.identityTransitions = state.identityTransitions || [];
      state.identityTransitions.push({
        type: 'finally', level: result.level, runId: item.runId, round: item.round,
        actionId: result.actionId, sourceIdentityBefore: before, sourceIdentityAfter: result.sourceIdentity,
        result: receipt, at: finalization.completedAt,
      });
      state.interruption = null;
    }
  } else {
    finalization.receipts = finalization.receipts || [];
    finalization.receipts.push({ actionId: action.actionId, ...receipt });
    item.finalization = {
      ...finalization, status: result.outcome, sourceIdentityCurrent: result.sourceIdentity,
      checksPassed: false, result: receipt, interruptedAt: new Date().toISOString(),
    };
    state.status = result.outcome;
    state.interruption = {
      workflowRunId: state.workflowRunId, level: result.level, runId: item.runId, round: item.round,
      phase: 'finally', reason: `finally_${result.outcome}`, verdictExitCode: 0,
      extensionOutcome: result.outcome, sourceIdentity: result.sourceIdentity, at: item.finalization.interruptedAt,
    };
  }
  state.updatedAt = new Date().toISOString();
  atomicWrite(statePath, state);
  return state;
}

function validatePassProof(action, item, result) {
  if (typeof result.verdictProofPath !== 'string') throw new ContractError('PASS requires verdictProofPath');
  const proofPath = requireActionPath(action, result.verdictProofPath, 'verdictProofPath');
  if (proofPath !== action.verdictProofPath) throw new ContractError('verdictProofPath does not match the active action');
  const proof = readJson(proofPath);
  if (proof.runId !== item.runId || proof.round !== item.round) throw new ContractError('verdict proof runId/round mismatch');
  if (`sha256:${proof.gateHash}` !== item.expectedIdentity.gateDigest) throw new ContractError('verdict proof gateHash mismatch');
  if (typeof proof.stage !== 'string' || proof.stage === '') throw new ContractError('verdict proof stage is malformed');
  const expectedToken = crypto.createHash('sha256').update(`${proof.runId}|${proof.stage}|${proof.round}|${proof.gateHash}`, 'utf8').digest('hex');
  if (proof.proof !== expectedToken) throw new ContractError('verdict proof token is invalid');
  return { path: proofPath, digest: fileDigest(proofPath, true) };
}

function evidenceSnapshot(action, result) {
  if (typeof result.fragmentsPath !== 'string' || result.fragmentsPath === '') throw new ContractError('verdict requires fragmentsPath');
  const evidencePath = requireActionPath(action, result.fragmentsPath, 'fragmentsPath');
  if (evidencePath !== action.fragmentsPath) throw new ContractError('fragmentsPath does not match the active action');
  return { path: evidencePath, digest: treeDigest(evidencePath) };
}

function recordResult(statePath, resultPath) {
  const state = readState(statePath);
  const action = state.activeAction;
  const resolvedResultPath = path.resolve(resultPath);
  if (!action) {
    const completed = state.selectedLevels.map((level) => state.levels[level])
      .find((item) => item.lastResultPath === resolvedResultPath);
    if (completed && completed.lastResultDigest === fileDigest(resolvedResultPath, true)) return state;
  }
  if (!action || action.action !== 'run_level') throw new ContractError('result does not complete the active run_level action');
  if (resolvedResultPath !== path.resolve(action.resultPath)) throw new ContractError('level result path does not match the active action');
  const result = readJson(action.resultPath);
  const item = selectedLevel(state, result.level);
  const resultDigest = fileDigest(action.resultPath, true);
  if (item.lastResultDigest === resultDigest) return state;
  if (state.status !== 'running') throw new ContractError(`cannot record result while workflow is ${state.status}`);
  if (!action || action.action !== 'run_level' || action.level !== result.level) throw new ContractError('result does not complete the active run_level action');
  if (item.status !== 'running' || item.phase !== 'execute' || state.currentLevel !== result.level) throw new ContractError('result is not valid for the current level phase');
  if (result.workflowRunId !== state.workflowRunId || result.runId !== item.runId || result.round !== item.round || action.round !== item.round) throw new ContractError('stale result: workflowRunId/runId/round mismatch');
  if (!Object.prototype.hasOwnProperty.call(EXIT_NAMES, result.verdictExitCode)) throw new ContractError('unsupported or missing verdictExitCode');
  if (typeof result.sourceIdentity !== 'string' || result.sourceIdentity === '') throw new ContractError('sourceIdentity is required');
  const taskCheck = validateTasks(readJson(state.tasksPath), { projectRoot: state.projectRoot });
  if (!taskCheck.valid || taskCheck.digest !== state.tasksDigest) throw new ContractError('frozen tasks changed during the active action');
  const config = readProjectConfig(state);
  const fresh = snapshotLevel(state.pluginRoot, state.projectRoot, taskCheck.digest, result.level, config.levelInputs[result.level], config.checkerRoots);
  if (canonical(fresh.identity) !== canonical(item.expectedIdentity)) throw new ContractError('gate or checker assets changed during the active action');
  if (canonical(fresh.executePolicy) !== canonical(item.executePolicy)) throw new ContractError('execute policy changed during the active action');
  if (!result.identity || canonical(result.identity) !== canonical(item.expectedIdentity)) throw new ContractError('tasks/gate/checker identity mismatch');
  if (typeof result.progressDigest !== 'string' || result.progressDigest === '') throw new ContractError('progressDigest is required');
  const evidence = [0, 1, 2].includes(result.verdictExitCode) ? evidenceSnapshot(action, result) : null;

  state.activeAction = null;
  state.totalRounds += 1;
  if (item.progressDigest === result.progressDigest) item.stagnantRounds += 1;
  else item.stagnantRounds = 0;
  item.progressDigest = result.progressDigest;
  item.lastResultDigest = resultDigest;
  item.lastResultPath = resolvedResultPath;
  if (evidence) item.previousFragments = { ...evidence, runId: item.runId, round: item.round };

  if (result.sourceIdentity !== state.sourceIdentity) {
    // state.sourceIdentity = 当前工作树 identity：每轮都跟踪（红修复轮改码同样必须跟上，
    // 供下一轮 execute-context 的 source 基线保持一致）。兄弟 passed Level 是否失效不在此 eager reset，
    // 改由 nextAction 在无活跃 Level 的收口边界做 gate-first 惰性仲裁（见 nextAction passed 分支）。
    state.sourceIdentity = result.sourceIdentity;
  }

  if (result.verdictExitCode === 0) {
    const proof = validatePassProof(action, item, result);
    const finallySkills = getExtensions(config, `finally-${result.level}`);
    item.status = 'passed';
    item.phase = finallySkills.length ? 'finally' : 'complete';
    item.promotion = {
      workflowRunId: state.workflowRunId, level: result.level, runId: item.runId, round: item.round,
      sourceIdentity: result.sourceIdentity, identity: item.expectedIdentity, evidence, verdictProof: proof,
      promotedAt: new Date().toISOString(),
    };
    item.acceptedSourceIdentity = result.sourceIdentity;
    item.finalization = finallySkills.length ? {
      status: 'pending', skills: finallySkills, index: 0, skill: finallySkills[0],
      sourceIdentityBefore: result.sourceIdentity, sourceIdentityCurrent: result.sourceIdentity,
      receipts: [], createdAt: new Date().toISOString(),
    } : {
      status: 'skipped', skill: null, sourceIdentityBefore: result.sourceIdentity,
      sourceIdentityAfter: result.sourceIdentity, completedAt: new Date().toISOString(),
    };
  } else if (result.verdictExitCode === 1) {
    if (item.round >= item.maxRounds || state.totalRounds >= state.maxTotalRounds) {
      interrupt(state, item, 'exhausted', 2, { trigger: item.round >= item.maxRounds ? 'level_max_rounds' : 'workflow_max_total_rounds' });
    } else if (item.stagnantRounds >= state.stagnationLimit) {
      interrupt(state, item, 'stalled', 2, { trigger: 'stagnation_limit' });
    } else {
      item.phase = 'post';
    }
  } else if (result.verdictExitCode === 2) {
    interrupt(state, item, 'exhausted', 2, { trigger: 'verdict' });
  } else if (result.verdictExitCode === 3) {
    interrupt(state, item, 'no_verdict', 3, { trigger: 'malformed_or_insufficient_evidence' });
  } else {
    interrupt(state, item, 'technical_failed', 10, { trigger: 'tool_or_environment' });
  }
  state.updatedAt = new Date().toISOString();
  atomicWrite(statePath, state);
  return state;
}

function refreshSnapshots(state) {
  const config = readProjectConfig(state, true);
  const selected = validateConfig(config);
  if (canonical(selected) !== canonical(state.selectedLevels)) throw new ContractError('selected levels changed; start a new workflowRunId');
  const taskCheck = validateTasks(readJson(state.tasksPath), { projectRoot: state.projectRoot });
  if (!taskCheck.valid) throw new ContractError(`tasks contract failed on resume: ${taskCheck.errors.join('; ')}`);
  const changed = [];
  for (const level of state.selectedLevels) {
    const fresh = snapshotLevel(state.pluginRoot, state.projectRoot, taskCheck.digest, level, config.levelInputs[level], config.checkerRoots);
    const item = state.levels[level];
    if (canonical(fresh.identity) !== canonical(item.expectedIdentity) || canonical(fresh.executePolicy) !== canonical(item.executePolicy)) changed.push(level);
    item.paths = fresh.paths;
    item.expectedIdentity = fresh.identity;
    item.maxRounds = fresh.maxRounds;
    item.executePolicy = fresh.executePolicy;
  }
  return { changed, tasksDigest: taskCheck.digest };
}

function resume(statePath, sourceIdentity, environmentProofPath) {
  const state = readState(statePath);
  if (!['waiting_user', 'technical_failed'].includes(state.status)) throw new ContractError(`resume requires waiting_user or technical_failed, got ${state.status}`);
  if (typeof sourceIdentity !== 'string' || sourceIdentity === '') throw new ContractError('resume requires sourceIdentity', 2);
  const expectedEnvironmentPath = path.join(state.runRoot, 'environment-proof.json');
  if (path.resolve(environmentProofPath) !== expectedEnvironmentPath) {
    throw new ContractError('environment proof must be <run-root>/environment-proof.json', 2);
  }
  const environment = readJson(expectedEnvironmentPath);
  if (environment.ok !== true || typeof environment.digest !== 'string' || environment.digest === '') throw new ContractError('environment proof must contain ok:true and a digest');
  const refreshed = refreshSnapshots(state);
  const changed = refreshed.changed;
  const interruptedLevel = state.interruption && state.interruption.level;
  if (state.interruption && state.interruption.phase === 'finally') {
    if (changed.length) throw new ContractError(`cannot resume finally after Level identity changed: ${changed.join(',')}`);
    const item = selectedLevel(state, interruptedLevel);
    if (item.status !== 'passed' || item.phase !== 'finally' || !item.finalization) throw new ContractError('finally interruption state is malformed');
    const finalization = item.finalization;
    if (!Array.isArray(finalization.skills) || finalization.skills.length === 0) finalization.skills = finalization.skill ? [finalization.skill] : [];
    if (!Number.isInteger(finalization.index) || finalization.index < 0) finalization.index = 0;
    if (!Array.isArray(finalization.receipts)) finalization.receipts = finalization.result ? [finalization.result] : [];
    finalization.status = 'pending';
    finalization.sourceIdentityCurrent = sourceIdentity;
    state.tasksDigest = refreshed.tasksDigest;
    state.configDigest = fileDigest(state.configPath, true);
    state.status = 'running';
    state.currentLevel = interruptedLevel;
    state.activeAction = null;
    state.interruption = null;
    state.lastEnvironmentProof = { path: path.resolve(environmentProofPath), digest: fileDigest(environmentProofPath, true) };
    state.updatedAt = new Date().toISOString();
    atomicWrite(statePath, state);
    return state;
  }
  if (sourceIdentity !== state.sourceIdentity && !changed.includes(state.selectedLevels[0])) changed.push(state.selectedLevels[0]);

  const candidates = [...new Set([...changed, interruptedLevel].filter(Boolean))];
  const earliest = candidates.sort((a, b) => LEVELS.indexOf(a) - LEVELS.indexOf(b))[0];
  if (!earliest) throw new ContractError('resume has no interrupted or stale scope');
  const start = state.selectedLevels.indexOf(earliest);
  for (let index = start; index < state.selectedLevels.length; index += 1) {
    const level = state.selectedLevels[index];
    resetLevel({ workflowRunId: state.workflowRunId }, level, state.levels[level], index === start ? 'pending' : 'stale');
  }
  state.sourceIdentity = sourceIdentity;
  state.tasksDigest = refreshed.tasksDigest;
  state.configDigest = fileDigest(state.configPath, true);
  state.status = 'running';
  state.currentLevel = earliest;
  state.activeAction = null;
  state.interruption = null;
  state.lastEnvironmentProof = { path: path.resolve(environmentProofPath), digest: fileDigest(environmentProofPath, true) };
  state.updatedAt = new Date().toISOString();
  atomicWrite(statePath, state);
  return state;
}

function abort(statePath) {
  const state = readState(statePath);
  if (state.status === 'aborted') return state;
  if (state.status === 'completed') throw new ContractError('completed workflow cannot be aborted');
  state.status = 'aborted';
  state.currentLevel = null;
  state.activeAction = null;
  state.abortedAt = new Date().toISOString();
  state.updatedAt = state.abortedAt;
  atomicWrite(statePath, state);
  return state;
}

function report(statePath, outputPath) {
  const state = readState(statePath);
  const result = {
    protocolVersion: '3.0', workflowRunId: state.workflowRunId, status: state.status,
    sourceIdentity: state.sourceIdentity, selectedLevels: state.selectedLevels,
    levels: Object.fromEntries(state.selectedLevels.map((level) => [level, {
      status: state.levels[level].status, attempt: state.levels[level].attempt,
      round: state.levels[level].round, phase: state.levels[level].phase,
      executePolicy: state.levels[level].executePolicy,
      currentExecuteTaskType: state.levels[level].currentExecuteTaskType,
      promotion: state.levels[level].promotion, finalization: state.levels[level].finalization,
      acceptedSourceIdentity: acceptedSourceIdentity(state.levels[level]),
    }])),
    identityTransitions: state.identityTransitions || [], interruption: state.interruption,
  };
  if (outputPath) {
    const expectedOutput = path.join(state.runRoot, 'final-result.json');
    if (path.resolve(outputPath) !== expectedOutput) throw new ContractError('final result must be <run-root>/final-result.json', 2);
    atomicWrite(expectedOutput, result);
  }
  return result;
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) args._.push(argv[i]);
    else {
      const key = argv[i].slice(2);
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new ContractError(`missing value for --${key}`, 2);
      args[key] = argv[++i];
    }
  }
  return args;
}

function required(args, name) {
  if (!args[name]) throw new ContractError(`--${name} is required`, 2);
  return args[name];
}

function main(argv) {
  try {
    const args = parseArgs(argv);
    const command = args._[0];
    let value;
    if (command === 'init') value = initState({
      statePath: required(args, 'state'), configPath: required(args, 'config'), tasksPath: required(args, 'tasks'),
      projectRoot: required(args, 'project-root'), pluginRoot: required(args, 'plugin-root'),
      workflowRunId: required(args, 'workflow-run-id'), sourceIdentity: required(args, 'source-identity'),
    });
    else if (command === 'next') value = nextAction(required(args, 'state'));
    else if (command === 'extension-complete') value = extensionComplete(required(args, 'state'), required(args, 'hook'), required(args, 'action-id'), args.analysis, args.result);
    else if (command === 'record') value = recordResult(required(args, 'state'), required(args, 'result'));
    else if (command === 'extension-record') value = recordExtensionResult(required(args, 'state'), required(args, 'result'));
    else if (command === 'resume') value = resume(required(args, 'state'), required(args, 'source-identity'), required(args, 'environment-proof'));
    else if (command === 'abort') value = abort(required(args, 'state'));
    else if (command === 'report') value = report(required(args, 'state'), args.out);
    else throw new ContractError('usage: level_manager.js init|next|extension-complete|extension-record|record|resume|abort|report ...', 2);
    process.stdout.write(`${JSON.stringify(value)}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return error.code || 3;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = {
  ContractError, LEVELS, EXIT_NAMES, TASK_TYPES, TEST_FRAMEWORKS, atomicWrite, validateConfig, initState, nextAction,
  extensionComplete, recordExtensionResult, recordResult, resume, abort, report, fileDigest, treeDigest, checkerManifest,
  projectLayout, resolveProjectInputs, validateProjectConfigAssets, readState, terminalTaskType, buildRoundExecute,
};
