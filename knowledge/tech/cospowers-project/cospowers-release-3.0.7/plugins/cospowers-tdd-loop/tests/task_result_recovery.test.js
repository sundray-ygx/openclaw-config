'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_CONFIG = path.join(ROOT, 'config', 'tdd-development.json');
const manager = require('../scripts/level_manager');
const l1 = require('../scripts/l1_task_manager');
const { freezeFixtureTasks } = require('./helpers/freeze_fixture_tasks');
const { attachTaskEvidence } = require('./helpers/l1_gate_evidence');

function tempDir() { return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-tdd-recover-'))); }
function read(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function write(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`); }
function baseConfig() {
  const config = read(DEFAULT_CONFIG);
  for (const level of manager.LEVELS) config.extensions[`finally-${level}`] = null;
  return config;
}
function token(proof) {
  return crypto.createHash('sha256').update(`${proof.runId}|${proof.stage}|${proof.round}|${proof.gateHash}`, 'utf8').digest('hex');
}
function proofFor(file, runId, round, gateDigest, stage = 'tdd-L1') {
  const proof = { runId, stage, round, gateHash: gateDigest.slice(7) };
  proof.proof = token(proof);
  write(file, proof);
  return file;
}
function materializeProject(projectRoot, config) {
  const layout = manager.projectLayout(projectRoot, 'workflow-fixture');
  const checkerRoot = layout.checkerRoot;
  fs.cpSync(path.join(ROOT, 'stages', 'verifiers'), path.join(checkerRoot, 'verifiers'), { recursive: true });
  config.checkerRoots = [checkerRoot];
  for (const level of config.levels) {
    const input = config.levelInputs[level];
    const sourceGate = path.isAbsolute(input.gate) ? input.gate : path.join(ROOT, input.gate);
    const gatePath = path.join(layout.gatesRoot, level, 'gate.json');
    write(gatePath, read(sourceGate));
    input.gate = gatePath;
  }
  write(layout.configPath, config);
  write(layout.tasksPath, freezeFixtureTasks());
  write(layout.initReceiptPath, {
    status: 'initialized', projectRoot: layout.projectRoot,
    config: layout.configPath, tasks: layout.tasksPath, testConfig: null, requiresTasks: false,
  });
  return layout;
}
function initL1(projectRoot) {
  const config = baseConfig();
  config.levels = ['L1'];
  materializeProject(projectRoot, config);
  const outerStatePath = manager.projectLayout(projectRoot, 'workflow-fixture').statePath;
  manager.initState({
    statePath: outerStatePath, configPath: manager.projectLayout(projectRoot, 'workflow-fixture').configPath,
    tasksPath: manager.projectLayout(projectRoot, 'workflow-fixture').tasksPath, projectRoot, pluginRoot: ROOT,
    workflowRunId: 'workflow-fixture', sourceIdentity: 'source:v1',
  });
  const outerAction = manager.nextAction(outerStatePath);
  const { artifactRoot, pevStatePath: statePath, resultPath, fragmentsPath, verdictProofPath } = outerAction;
  const gatePath = read(manager.projectLayout(projectRoot, 'workflow-fixture').configPath).levelInputs.L1.gate;
  const checkersManifestPath = writeL1Checkers(artifactRoot, read(gatePath).required[0]);
  l1.init({
    statePath, artifactRoot, resultPath, fragmentsPath, verdictProofPath,
    tasksPath: manager.projectLayout(projectRoot, 'workflow-fixture').tasksPath, sourcePath: projectRoot, gatePath,
    workflowRunId: 'workflow-fixture', levelRunId: 'workflow-fixture:L1:attempt-1',
    outerRound: 1, sourceIdentity: 'source:v1', checkersManifestPath,
  });
  return { statePath, outerStatePath, outerAction };
}
function writeL1Checkers(artifactRoot, checkerName) {
  const checkerPath = path.join(artifactRoot, 'verifiers', `${checkerName}.sh`);
  fs.mkdirSync(path.dirname(checkerPath), { recursive: true });
  fs.writeFileSync(checkerPath,
    `#!/bin/sh\nprintf '%s\\n' '{"checker":"${checkerName}","pass":true,"findings":[],"command":"fake unit-tests","logPath":"${checkerName}.log"}'\n`,
    { mode: 0o755 });
  const manifestPath = path.join(artifactRoot, 'checkers-manifest.json');
  write(manifestPath, [{ checker: checkerName, kind: 'verifier', path: checkerPath, digest: manager.fileDigest(checkerPath, false) }]);
  return manifestPath;
}
function recordL1Pass(statePath, taskId) {
  const state = read(statePath);
  const task = state.tasks[taskId];
  const proofPath = proofFor(task.action.verdictProofPath, task.runId, task.round, state.gateDigest, 'tdd-L1-task');
  write(path.join(task.action.fragmentsPath, `round-${task.round}`, 'unit-tests.json'), { checker: 'unit-tests', pass: true });
  const resultPath = task.action.resultPath;
  write(resultPath, {
    workflowRunId: state.workflowRunId, taskId, runId: task.runId, round: task.round,
    verdictExitCode: 0, sourceIdentity: state.sourceIdentity, gateDigest: state.gateDigest,
    verdictProofPath: proofPath, fragmentsPath: task.action.fragmentsPath,
  });
  attachTaskEvidence(task.action, state.sourceIdentity);
  l1.recordTask(statePath, resultPath);
}
// Simulate the real failure: the task executor wrote the gate fragment and ran
// pev verdict (producing verdict-pass.json) but then degraded into a text-only
// final turn, so task-result.json was never written and record never ran.
function stuckTaskVerify(statePath, taskId) {
  const state = read(statePath);
  const task = state.tasks[taskId];
  const action = task.action;
  attachTaskEvidence(action, state.sourceIdentity);
  write(action.pevStatePath, {
    protocolVersion: '3.0', stage: 'tdd-L1-task', runId: task.runId, round: task.round, max_rounds: state.maxRounds,
  });
  const verdict = spawnSync(process.execPath, [path.join(ROOT, 'framework', 'bin', 'pev'), 'verdict',
    '--gate', state.gatePath, '--fragments-dir', action.fragmentsPath,
    '--state', action.pevStatePath, '--proof-out', action.verdictProofPath], { encoding: 'utf8' });
  assert.equal(verdict.status, 0, verdict.stderr);
  assert.equal(fs.existsSync(action.verdictProofPath), true);
  assert.equal(fs.existsSync(action.resultPath), false);
}

function driveToStuck() {
  const dir = tempDir();
  const { statePath, outerAction } = initL1(dir);
  l1.next(statePath).tasks.forEach((task) => recordL1Pass(statePath, task.taskId)); // TASK-001
  const second = l1.next(statePath);
  const ids = second.tasks.map((task) => task.taskId);
  assert.deepEqual(ids.slice().sort(), ['TASK-002', 'TASK-003']);
  recordL1Pass(statePath, 'TASK-002');
  stuckTaskVerify(statePath, 'TASK-003');
  return { dir, statePath, outerAction };
}

test('health reports a stuck task with proof but no result', () => {
  const { statePath } = driveToStuck();
  const report = l1.health(statePath);
  const t003 = report.tasks.find((entry) => entry.taskId === 'TASK-003');
  assert.equal(t003.status, 'running');
  assert.equal(t003.hasProof, true);
  assert.equal(t003.hasResult, false);
  assert.equal(t003.fragments, 1);
});

test('write_task_result.js synthesizes a task-result from evidence and record accepts it', () => {
  const { statePath } = driveToStuck();
  const action = read(statePath).tasks['TASK-003'].action;
  const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'write_task_result.js'), action.envelopePath], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  const parsed = JSON.parse(run.stdout.trim().split('\n').filter(Boolean).pop());
  assert.equal(parsed.ok, true);
  assert.equal(parsed.taskId, 'TASK-003');
  assert.equal(parsed.verdictExitCode, 0);
  const result = read(parsed.resultPath);
  assert.equal(result.taskId, 'TASK-003');
  assert.equal(result.verdictExitCode, 0);
  assert.equal(result.gateDigest, read(statePath).gateDigest);
  assert.equal(result.fragmentsPath, action.fragmentsPath);
  assert.equal(result.verdictProofPath, action.verdictProofPath);
  l1.recordTask(statePath, parsed.resultPath);
  assert.equal(read(statePath).tasks['TASK-003'].status, 'passed');
});

test('write_task_result.js refuses to overwrite an existing valid task result', () => {
  const { statePath } = driveToStuck();
  const action = read(statePath).tasks['TASK-003'].action;
  write(action.resultPath, { taskId: 'TASK-003', verdictExitCode: 0 });
  const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'write_task_result.js'), action.envelopePath], { encoding: 'utf8' });
  assert.equal(run.status, 3);
  const parsed = JSON.parse(run.stdout.trim());
  assert.equal(parsed.ok, false);
  assert.match(parsed.errors[0], /valid task result already exists/);
});

test('recover-task records a stuck task and lets L1 complete', () => {
  const { statePath } = driveToStuck();
  const recovered = l1.recoverTask(statePath, 'TASK-003');
  assert.equal(recovered.tasks['TASK-003'].status, 'passed');
  const next = l1.next(statePath);
  assert.equal(next.action, 'complete');
  assert.equal(next.status, 'completed');
  const state = read(statePath);
  const identity = { tasksDigest: state.tasksDigest, gateDigest: state.gateDigest, checkerDigest: 'sha256:checker' };
  const output = l1.result(statePath, identity);
  assert.equal(output.verdictExitCode, 0);
  assert.equal(read(state.taskResultsPath).tasks['TASK-003'].status, 'passed');
});


test('recovery refuses incomplete semantic evidence despite an existing PEV proof', () => {
  const { statePath } = driveToStuck();
  const action = read(statePath).tasks['TASK-003'].action;
  fs.unlinkSync(path.join(action.artifactRoot, 'semantic-review.json'));
  assert.throws(() => l1.recoverTask(statePath, 'TASK-003'), /semantic-review/);
  assert.equal(read(statePath).tasks['TASK-003'].status, 'running');
  assert.equal(fs.existsSync(action.resultPath), false);
});

test('recovery retains semantic failure instead of promoting objective PASS', () => {
  const { statePath } = driveToStuck();
  const action = read(statePath).tasks['TASK-003'].action;
  const reviewPath = path.join(action.artifactRoot, 'semantic-review.json');
  const review = read(reviewPath);
  review.checks.taskIntentPreserved = false;
  review.findings = [{ level: 'L1', check: 'taskIntentPreserved', requirement: 'objective', location: 'fixture:1', message: 'missing task behavior' }];
  write(reviewPath, review);
  l1.recoverTask(statePath, 'TASK-003');
  assert.notEqual(read(statePath).tasks['TASK-003'].status, 'passed');
  assert.equal(read(action.resultPath).verdictExitCode, 1);
  assert.equal(fs.existsSync(action.verdictProofPath), false);
});
