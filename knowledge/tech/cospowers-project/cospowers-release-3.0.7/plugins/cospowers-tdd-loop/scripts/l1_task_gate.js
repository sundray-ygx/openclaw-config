#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { canonical, digest, validateTasks } = require('./validate_tasks');
const { atomicWrite, fileDigest } = require('./level_manager');
const { sourceIdentity } = require('../skills/cos-code-review/scripts/source_identity');
const CHECKS = ['outputsPresent', 'writeScopeRespected', 'l1RequirementsCovered', 'taskIntentPreserved'];
const PHASES = ['baseline', 'green', 'verify'];
const ROOT = path.resolve(__dirname, '..');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function ensure(ok, message) { if (!ok) throw new Error(message); }
function inside(root, file) {
  const relative = path.relative(root, file);
  return relative && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`);
}
function local(action, file) {
  ensure(typeof file === 'string' && path.isAbsolute(file) && inside(action.artifactRoot, file), 'evidence path must stay inside task artifactRoot');
  return file;
}
function bind(action, source) {
  return { workflowRunId: action.workflowRunId, runId: action.runId, round: action.round,
    taskId: action.taskId, taskDigest: action.taskDigest, ...action.identity, sourceIdentity: source };
}
const MODES = ['development', 'revalidation'];
// 本轮模式以 manager 发的 action 为准（loadAction 已核对 action 与 state 一致，agent 改不了）；
// action 没带时退回冻结 task 的声明；冻结为 revalidation 的 task 不允许 action 改成 development。
function resolveMode(action, task) {
  const frozen = task.verificationMode || 'development';
  if (action.verificationMode === undefined) return frozen;
  ensure(MODES.includes(action.verificationMode), 'action verificationMode is invalid');
  ensure(frozen !== 'revalidation' || action.verificationMode === 'revalidation', 'action cannot turn a frozen revalidation task into development');
  return action.verificationMode;
}
function loadAction(actionPath) {
  const action = read(actionPath);
  ensure(action.action === 'run_task' && action.envelopePath === actionPath, 'expected the issued run_task envelope');
  ensure(path.isAbsolute(action.artifactRoot) && actionPath === path.join(action.artifactRoot, 'action-envelope.json'), 'task action path is not canonical');
  const state = read(action.l1StatePath);
  ensure(state.sourcePath === action.inputs.source && state.tasksPath === action.inputs.tasks
    && state.tasks[action.taskId] && canonical(state.tasks[action.taskId].action) === canonical(action)
    && Boolean(state.noRun) === Boolean(action.noRun), 'task action differs from the manager-issued action');
  for (const key of ['resultPath', 'pevStatePath', 'fragmentsPath', 'verdictProofPath']) local(action, action[key]);
  const document = read(action.inputs.tasks);
  const checked = validateTasks(document, { projectRoot: action.inputs.source });
  ensure(checked.valid && checked.digest === action.tasksDigest, 'frozen tasks identity mismatch');
  const task = document.tasks.find(item => item.id === action.taskId);
  ensure(task && digest(task) === action.taskDigest, 'frozen task identity mismatch');
  const scopes = document.testScopes;
  const frozenScope = scopes?.tasks?.[action.taskId];
  ensure(frozenScope && ['scoped', 'project', 'none'].includes(frozenScope.kind)
    && action.testScope?.checker === scopes.checker
    && canonical(Object.fromEntries(Object.entries(action.testScope).filter(([key]) => !['checker', 'command'].includes(key)))) === canonical(frozenScope),
  'task testScope differs from frozen tasks');
  if (frozenScope.kind === 'scoped') ensure(Array.isArray(frozenScope.argv) && frozenScope.argv.length
    && frozenScope.argv.every(arg => typeof arg === 'string' && arg), 'frozen scoped argv is required');
  if (frozenScope.kind === 'none') ensure(typeof frozenScope.reason === 'string' && frozenScope.reason, 'frozen none scope reason is required');
  const identity = { tasksDigest: checked.digest, gateDigest: fileDigest(action.gatePath, true), checkerDigest: digest(action.checkers) };
  ensure(canonical(identity) === canonical(action.identity), 'frozen gate/checker identity mismatch');
  const gate = read(action.gatePath);
  ensure(Array.isArray(gate.required) && gate.required.length && Number.isInteger(gate.max_rounds), 'invalid task gate');
  // 本 Level 的单测 checker：单个时就是 testScopes.checker，多个（C++ + Go）时是 testScopes.checkers；RED 看它们任一
  const unitCheckers = scopes.checkers ?? [scopes.checker];
  ensure(Array.isArray(unitCheckers) && unitCheckers[0] === scopes.checker
    && unitCheckers.every(name => gate.required.includes(name)), 'frozen testScope checker is not required by gate');
  for (const name of gate.required) {
    const entries = action.checkers.filter(entry => entry.checker === name);
    ensure(entries.length === 1 && entries[0].kind === 'verifier', 'L1 task requires one frozen verifier per required checker');
    ensure(entries[0].digest === fileDigest(entries[0].path), 'frozen checker asset changed');
  }
  return { action, task, gate, unitCheckers, mode: resolveMode(action, task) };
}
// task 级证据绑定的源码身份：只算本 task 的 writeScope / outputs / testScope.testPaths。
// 同批并行的兄弟 task 改自己的文件不会让本 task 的 baseline/green/verify 对不上。
// 报给 manager 的 task-result.sourceIdentity 仍是整棵树（manager 据此判 stale）。
function taskScope(action, task) {
  const testPaths = (action.testScope && action.testScope.testPaths) || [];
  return [...new Set([...(task.writeScope || []), ...(task.outputs || []), ...testPaths])].sort();
}
function taskIdentity(action, task) {
  return sourceIdentity(action.inputs.source, { scope: taskScope(action, task) }).sourceIdentity;
}
function phaseRoot(action, phase) { return path.join(action.artifactRoot, 'evidence', phase); }
function receiptPath(action, phase) { return path.join(phaseRoot(action, phase), 'receipt.json'); }
function frozenTask(action) { return read(action.inputs.tasks).tasks.find(task => task.id === action.taskId); }
function predecessor(action, phase) {
  if (phase === 'baseline') return null;
  const mode = resolveMode(action, frozenTask(action));
  const baseline = readEvidence(action, 'baseline');
  const previousPhase = phase === 'green' || (mode === 'revalidation' && baseline.entries.every(entry => read(entry.rawPath).pass)) ? 'baseline' : 'green';
  const file = receiptPath(action, previousPhase);
  ensure(fs.existsSync(file), 'baseline -> green -> verify execution order is required');
  return { path: file, digest: fileDigest(file, true) };
}
function validateRaw(raw, action, name) {
  ensure(raw && raw.checker === name && typeof raw.pass === 'boolean' && Array.isArray(raw.findings), 'checker stdout is not a valid checker result');
  for (const key of ['runId', 'round']) if (raw[key] !== undefined) ensure(raw[key] === action[key], 'checker stdout supplied a conflicting run/round');
}
function expectedFragment(raw, action) { return { ...raw, runId: action.runId, round: action.round }; }
function readEvidence(action, phase, expectedSource) {
  const receipt = read(receiptPath(action, phase));
  ensure(receipt.phase === phase && canonical(receipt.binding) === canonical(bind(action, expectedSource || receipt.binding.sourceIdentity)), 'evidence binding mismatch');
  ensure(canonical(receipt.predecessor) === canonical(predecessor(action, phase)), 'evidence execution order binding mismatch');
  ensure(receipt.noRun === Boolean(action.noRun) && receipt.executed === !action.noRun, 'evidence execution mode mismatch');
  const names = read(action.gatePath).required;
  ensure(receipt.entries.length === names.length, 'missing checker evidence');
  for (const name of names) {
    const entries = receipt.entries.filter(entry => entry.checker === name);
    ensure(entries.length === 1, 'missing or duplicated checker evidence');
    const entry = entries[0];
    ensure(entry.rawPath === path.join(phaseRoot(action, phase), `${name}.stdout.json`), 'raw evidence path is not canonical');
    ensure(fileDigest(entry.rawPath) === entry.rawDigest, 'raw checker evidence changed');
    const raw = read(entry.rawPath);
    ensure(Array.isArray(entry.artifacts), 'archived evidence manifest missing');
    const expectedArtifacts = [path.join(phaseRoot(action, phase), `${name}.stderr.log`),
      ...(typeof raw.logPath === 'string' ? [path.join(phaseRoot(action, phase), `${name}.log`)] : [])];
    ensure(canonical(entry.artifacts.map(artifact => artifact.path).sort()) === canonical(expectedArtifacts.sort()), 'archived evidence manifest has missing or duplicate entries');
    for (const artifact of entry.artifacts) {
      ensure([path.join(phaseRoot(action, phase), `${name}.stderr.log`), path.join(phaseRoot(action, phase), `${name}.log`)].includes(artifact.path)
        && fileDigest(artifact.path) === artifact.digest, 'archived checker log changed');
    }
    validateRaw(raw, action, name);
    if (phase === 'verify') {
      const fragmentPath = path.join(action.fragmentsPath, `round-${action.round}`, `${name}.json`);
      ensure(canonical(read(fragmentPath)) === canonical(expectedFragment(raw, action)), 'unit checker fragment differs from archived stdout');
    }
  }
  return receipt;
}
function runEvidence(actionPath, phase) {
  ensure(PHASES.includes(phase), 'phase must be baseline, green or verify');
  const { action, task, gate, mode } = loadAction(actionPath);
  const source = taskIdentity(action, task);
  // green 在独立 verify 之前允许重跑覆盖：executor 第一次 green 没过、改完再跑是 TDD 的正常迭代，
  // 最终判据只看 verify 与最后一份 green 的一致性。baseline 与 verify 仍然只能跑一次。
  if (phase === 'green' && fs.existsSync(receiptPath(action, 'green')) && !fs.existsSync(receiptPath(action, 'verify'))) {
    fs.rmSync(phaseRoot(action, 'green'), { recursive: true, force: true });
  }
  if (fs.existsSync(receiptPath(action, phase))) {
    readEvidence(action, phase, source);
    return { receiptPath: receiptPath(action, phase), reused: true };
  }
  if (phase === 'baseline') ensure(!fs.existsSync(receiptPath(action, 'green')) && !fs.existsSync(receiptPath(action, 'verify')), 'baseline must precede green and verify');
  if (phase === 'green') ensure(!fs.existsSync(receiptPath(action, 'verify')), 'green must precede independent verify');
  const previous = predecessor(action, phase);
  const root = phaseRoot(action, phase);
  fs.mkdirSync(root, { recursive: true });
  const entries = [];
  for (const name of gate.required) {
    ensure(/^[a-zA-Z0-9_-]+$/.test(name), 'unsafe checker name');
    const entry = action.checkers.find(item => item.checker === name);
    const scope = name === action.testScope.checker ? action.testScope : null;
    let raw, stdout, stderr = '', command;
    if (action.noRun || scope?.kind === 'none') {
      raw = { checker: name, pass: true, findings: [action.noRun
        ? 'skipped: frozen L1 noRun; tests not executed' : `skipped: no unit-test scope (${scope.reason})`] };
      stdout = JSON.stringify(raw) + '\n';
    } else {
      command = scope?.kind === 'scoped' ? scope.argv : ['sh', entry.path, action.inputs.source];
      const run = spawnSync(command[0], command.slice(1), { cwd: action.inputs.source, encoding: 'utf8', timeout: 30 * 60 * 1000,
        maxBuffer: 256 * 1024 * 1024, env: { ...process.env, ...((action.resourceLimits || {}).go || {}).env } });
      ensure(!run.error && run.status !== null, 'checker command did not complete');
      stderr = run.stderr || '';
      if (scope?.kind === 'scoped') {
        fs.writeFileSync(path.join(root, `${name}.log`), (run.stdout || '') + stderr);
        raw = { checker: name, pass: run.status === 0, findings: run.status === 0 ? [] : ['frozen scoped test failed'],
          command, logPath: path.join(root, `${name}.log`) };
        stdout = JSON.stringify(raw) + '\n';
      } else {
        stdout = run.stdout;
        try { raw = JSON.parse(stdout); } catch (_) { throw new Error('checker stdout is not JSON'); }
      }
    }
    validateRaw(raw, action, name);
    const rawPath = path.join(root, `${name}.stdout.json`);
    fs.writeFileSync(rawPath, stdout);
    fs.writeFileSync(path.join(root, `${name}.stderr.log`), stderr);
    if (typeof raw.logPath === 'string') {
      ensure(fs.existsSync(raw.logPath), 'checker declared logPath is unavailable');
      if (path.resolve(raw.logPath) !== path.join(root, `${name}.log`)) fs.copyFileSync(raw.logPath, path.join(root, `${name}.log`));
    }
    if (phase === 'verify') atomicWrite(path.join(action.fragmentsPath, `round-${action.round}`, `${name}.json`), expectedFragment(raw, action));
    const artifacts = [path.join(root, `${name}.stderr.log`), path.join(root, `${name}.log`)]
      .filter(file => fs.existsSync(file)).map(file => ({ path: file, digest: fileDigest(file) }));
    entries.push({ checker: name, rawPath, rawDigest: fileDigest(rawPath), artifacts });
  }
  ensure(taskIdentity(action, task) === source, 'source changed while checker ran');
  const receipt = { phase, predecessor: previous, binding: bind(action, source), mode, noRun: Boolean(action.noRun), executed: !action.noRun, entries };
  atomicWrite(receiptPath(action, phase), receipt);
  return { receiptPath: receiptPath(action, phase), allPassed: entries.every(entry => read(entry.rawPath).pass), sourceIdentity: source };
}
function prepare(actionPath) {
  const { action, task, mode } = loadAction(actionPath);
  const source = taskIdentity(action, task);
  const envelopePath = path.join(action.artifactRoot, 'verify-envelope.json');
  atomicWrite(envelopePath, { protocolVersion: '3.0', action: 'verify_task', ...bind(action, source),
    taskActionPath: actionPath, artifactRoot: action.artifactRoot, inputs: action.inputs,
    verificationMode: mode, resultPath: path.join(action.artifactRoot, 'semantic-review.json') });
  return { verifyEnvelopePath: envelopePath };
}
function reviewTemplate(actionPath) {
  const { action, mode } = loadAction(actionPath);
  const receipt = readEvidence(action, 'verify');
  const file = path.join(action.artifactRoot, 'semantic-review.json');
  ensure(!fs.existsSync(file), 'semantic review already exists; do not overwrite');
  atomicWrite(file, { ...receipt.binding, verificationMode: mode,
    checks: Object.fromEntries(CHECKS.map(key => [key, null])), findings: [], deferredL2: [],
    redFailureAttributedToTask: false, redEvidence: [] });
  return { semanticReviewPath: file };
}
function evaluate(actionPath, expectedSource) {
  const { action, task, unitCheckers, mode } = loadAction(actionPath);
  const verified = readEvidence(action, 'verify', expectedSource);
  const source = verified.binding.sourceIdentity;
  const review = read(path.join(action.artifactRoot, 'semantic-review.json'));
  ensure(canonical(Object.fromEntries(Object.keys(verified.binding).map(key => [key, review[key]]))) === canonical(verified.binding), 'semantic review identity mismatch');
  ensure(review.verificationMode === mode, 'semantic review cannot select verificationMode');
  ensure(review.checks && Object.keys(review.checks).length === CHECKS.length && CHECKS.every(key => typeof review.checks[key] === 'boolean'), 'semantic review checks are incomplete');
  ensure(Array.isArray(review.findings) && Array.isArray(review.deferredL2) && typeof review.redFailureAttributedToTask === 'boolean' && Array.isArray(review.redEvidence), 'semantic review malformed');
  for (const ref of review.deferredL2) {
    ensure((task.l2Requirements || []).includes(ref), 'only explicitly L2-scoped frozen requirements may be deferred');
  }
  for (const finding of review.findings) {
    const ref = typeof finding.requirement === 'string' && /^(acceptance|testRequirements|outputs|writeScope)\[(\d+)\]$/.exec(finding.requirement);
    const known = ['objective', 'verificationMode'].includes(finding.requirement) || (ref && Array.isArray(task[ref[1]]) && Number(ref[2]) < task[ref[1]].length);
    ensure(finding.level === 'L1' && CHECKS.includes(finding.check) && known && !(task.l2Requirements || []).includes(finding.requirement)
      && typeof finding.location === 'string' && finding.location && typeof finding.message === 'string' && finding.message, 'semantic failure must cite a frozen L1 requirement and evidence');
  }
  for (const key of CHECKS) if (!review.checks[key]) ensure(review.findings.some(finding => finding.check === key), 'failed semantic check lacks an L1 finding');
  const baseline = readEvidence(action, 'baseline');
  const baselinePassed = baseline.entries.every(entry => read(entry.rawPath).pass);
  const green = mode === 'revalidation' && baselinePassed ? baseline : readEvidence(action, 'green', source);
  ensure(green.binding.sourceIdentity === source, 'GREEN/source identity mismatch');
  const issues = review.findings.map(finding => finding.message);
  const unitBaseline = baseline.entries.filter(entry => unitCheckers.includes(entry.checker));
  const unitFailed = unitBaseline.some(entry => !read(entry.rawPath).pass);
  const redFiles = unitBaseline.flatMap(entry => [entry.rawPath, ...entry.artifacts.map(artifact => artifact.path)]);
  const attributedRed = !action.noRun && action.testScope.kind === 'scoped' && unitFailed
    && review.redFailureAttributedToTask && review.redEvidence.length > 0;
  for (const file of review.redEvidence) ensure(redFiles.includes(file), 'RED evidence must reference bound current baseline artifacts');
  if (mode === 'revalidation' && baseline.binding.sourceIdentity !== source) issues.push('revalidation changed source; a development contract with real RED is required');
  if (!action.noRun && mode === 'development') {
    if (action.testScope.kind === 'scoped' && !attributedRed) issues.push('development requires a real task-attributed RED before GREEN');
    if (action.testScope.kind === 'project' && !unitFailed) issues.push('development requires a real project-level RED before GREEN');
  }
  for (const output of task.outputs) if (!fs.existsSync(path.resolve(action.inputs.source, output))) issues.push(`declared output missing: ${output}`);
  const semanticPass = CHECKS.every(key => review.checks[key]) && issues.length === 0;
  const objectivePass = verified.entries.every(entry => read(entry.rawPath).pass) && green.entries.every(entry => read(entry.rawPath).pass);
  return { sourceIdentity: source, verificationMode: mode, formalRedReproduced: attributedRed,
    verifyReceiptDigest: fileDigest(receiptPath(action, 'verify'), true), reviewDigest: fileDigest(path.join(action.artifactRoot, 'semantic-review.json'), true),
    objectivePass, semanticPass, pass: objectivePass && semanticPass, findings: issues,
    deferredL2: review.deferredL2, binding: verified.binding };
}
function finalize(actionPath) {
  const { action, task, gate } = loadAction(actionPath);
  const result = evaluate(actionPath, taskIdentity(action, task));
  // 报给 manager 的是整棵树的身份：manager 用它判别的 task 是否 stale
  const source = sourceIdentity(action.inputs.source).sourceIdentity;
  atomicWrite(path.join(action.artifactRoot, 'semantic-result.json'), result);
  atomicWrite(action.pevStatePath, { protocolVersion: '3.0', runId: action.runId, stage: 'tdd-L1-task',
    round: action.round, max_rounds: gate.max_rounds });
  if (fs.existsSync(action.verdictProofPath)) fs.unlinkSync(action.verdictProofPath);
  const args = [path.join(ROOT, 'framework/bin/pev'), 'verdict', '--gate', action.gatePath,
    '--fragments-dir', action.fragmentsPath, '--state', action.pevStatePath];
  if (action.inputs.previousFragments) args.push('--prev-fragments-dir', action.inputs.previousFragments);
  if (result.pass) args.push('--proof-out', action.verdictProofPath);
  const run = spawnSync(process.execPath, args, { encoding: 'utf8' });
  ensure(!run.error && [0, 1, 2, 3, 10].includes(run.status), 'PEV command failed');
  fs.writeFileSync(path.join(action.artifactRoot, 'verdict.stdout.log'), run.stdout || '');
  fs.writeFileSync(path.join(action.artifactRoot, 'verdict.stderr.log'), run.stderr || '');
  const code = run.status === 0 && !result.pass ? (action.round < gate.max_rounds ? 1 : 2) : run.status;
  const output = { workflowRunId: action.workflowRunId, taskId: action.taskId, runId: action.runId,
    round: action.round, verdictExitCode: code, sourceIdentity: source, gateDigest: action.identity.gateDigest,
    fragmentsPath: action.fragmentsPath };
  if (code === 0) output.verdictProofPath = action.verdictProofPath;
  atomicWrite(action.resultPath, output);
  return { resultPath: action.resultPath, verdictExitCode: code, semanticResultPath: path.join(action.artifactRoot, 'semantic-result.json') };
}
function validatePromotion(action, result) {
  const { task } = loadAction(action.envelopePath);
  const scoped = taskIdentity(action, task);
  ensure(read(receiptPath(action, 'verify')).binding.sourceIdentity === scoped, 'source changed after independent verification');
  const evaluation = evaluate(action.envelopePath, scoped);
  ensure(evaluation.pass, 'L1 promotion requires both original checker PASS and semantic PASS');
  const saved = read(path.join(action.artifactRoot, 'semantic-result.json'));
  ensure(canonical(saved) === canonical(evaluation), 'semantic result differs from current bound evidence');
}
function main(argv) {
  try {
    const [command, actionPath, phase] = argv;
    ensure(actionPath && path.isAbsolute(actionPath), 'usage: l1_task_gate.js prepare|run|review-template|finalize <action-envelope.json> [baseline|green|verify]');
    const functions = { prepare, run: p => runEvidence(p, phase), 'review-template': reviewTemplate, finalize };
    ensure(functions[command], 'unknown L1 task gate command');
    process.stdout.write(JSON.stringify(functions[command](actionPath)) + '\n');
    return 0;
  } catch (error) { process.stderr.write(error.message + '\n'); return 3; }
}
if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { loadAction, bind, taskScope, taskIdentity, runEvidence, prepare, reviewTemplate, readEvidence, evaluate, finalize, validatePromotion };
