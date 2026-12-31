'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const l1 = require('../scripts/l1_task_manager');
const { attachTaskEvidence } = require('./helpers/l1_gate_evidence');
const { fileDigest } = require('../scripts/level_manager');

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-l1-paths-')); }
function write(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`); }
function read(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function inside(root, file) { return path.resolve(file).startsWith(`${path.resolve(root)}${path.sep}`); }
function proof(file, runId, round, gateDigest) {
  const value = { runId, stage: 'tdd-L1-task', round, gateHash: gateDigest.slice(7) };
  value.proof = crypto.createHash('sha256').update(`${value.runId}|${value.stage}|${value.round}|${value.gateHash}`, 'utf8').digest('hex');
  write(file, value);
}

function fixture(taskId = 'TASK-001') {
  const projectRoot = tempDir();
  const configRoot = path.join(projectRoot, '.cospowers', 'docs', '6-tdd-loop');
  const artifactRoot = path.join(configRoot, 'output', 'workflow', 'L1', 'attempt-1', 'round-1');
  const tasksPath = path.join(configRoot, 'tasks.json');
  const gatePath = path.join(configRoot, 'gate.json');
  const statePath = path.join(artifactRoot, 'level-state.json');
  const resultPath = path.join(artifactRoot, 'level-result.json');
  const fragmentsPath = path.join(artifactRoot, 'verify');
  const verdictProofPath = path.join(artifactRoot, 'verdict-pass.json');
  write(tasksPath, {
    protocolVersion: '3.0', immutable: true,
    tasks: [{ id: taskId, objective: 'implement one thing', outputs: ['src/one'], dependencies: [] }],
    testScopes: { runner: 'node-other', checker: 'unit-tests', tasks: { [taskId]: { kind: 'none', reason: 'no testRequirements and no test path in writeScope' } } },
  });
  write(gatePath, { required: ['unit-tests'], max_rounds: 2 });
  const checkerPath = path.join(artifactRoot, 'verifiers', 'unit-tests.sh');
  fs.mkdirSync(path.dirname(checkerPath), { recursive: true });
  fs.writeFileSync(checkerPath,
    "#!/bin/sh\nprintf '%s\\n' '{\"checker\":\"unit-tests\",\"pass\":true,\"findings\":[],\"command\":\"fake unit-tests\",\"logPath\":\"fake.log\"}'\n",
    { mode: 0o755 });
  const checkersManifestPath = path.join(artifactRoot, 'checkers-manifest.json');
  write(checkersManifestPath, [{ checker: 'unit-tests', kind: 'verifier', path: checkerPath, digest: fileDigest(checkerPath, false) }]);
  const state = l1.init({
    statePath, artifactRoot, resultPath, fragmentsPath, verdictProofPath, tasksPath, sourcePath: projectRoot, gatePath,
    workflowRunId: 'workflow-fixture', levelRunId: 'workflow-fixture:L1:attempt-1',
    outerRound: 1, sourceIdentity: 'source:v1', checkersManifestPath,
  });
  return { projectRoot, artifactRoot, statePath, resultPath, fragmentsPath, verdictProofPath, state };
}

test('L1 requires state and outer result paths inside its explicit artifactRoot', () => {
  const item = fixture();
  assert.throws(() => fixture('../aliased-task'), /TASK-NNN/);
  assert.throws(() => l1.init({
    statePath: path.join(item.projectRoot, 'outside-state.json'), artifactRoot: item.artifactRoot,
    resultPath: item.resultPath, fragmentsPath: item.fragmentsPath, verdictProofPath: item.verdictProofPath,
    tasksPath: item.state.tasksPath, sourcePath: item.projectRoot, gatePath: item.state.gatePath,
    workflowRunId: item.state.workflowRunId, levelRunId: item.state.levelRunId,
    outerRound: item.state.outerRound, sourceIdentity: item.state.sourceIdentity,
  }), /statePath must stay inside artifactRoot/);
  assert.throws(() => l1.init({
    statePath: path.join(item.artifactRoot, 'other-state.json'), artifactRoot: item.artifactRoot,
    resultPath: path.join(item.projectRoot, 'outside-result.json'), fragmentsPath: item.fragmentsPath,
    verdictProofPath: item.verdictProofPath, tasksPath: item.state.tasksPath, sourcePath: item.projectRoot, gatePath: item.state.gatePath,
    workflowRunId: item.state.workflowRunId, levelRunId: item.state.levelRunId,
    outerRound: item.state.outerRound, sourceIdentity: item.state.sourceIdentity,
  }), /resultPath must stay inside artifactRoot/);

  const first = l1.next(item.statePath).tasks[0];
  write(first.resultPath, {
    workflowRunId: item.state.workflowRunId, taskId: first.taskId, runId: first.runId, round: first.round,
    verdictExitCode: 1, sourceIdentity: item.state.sourceIdentity, gateDigest: item.state.gateDigest,
    fragmentsPath: first.fragmentsPath,
  });
  write(path.join(first.fragmentsPath, `round-${first.round}`, 'unit-tests.json'), { checker: 'unit-tests', pass: false });
  l1.recordTask(item.statePath, first.resultPath);
  l1.recordTask(item.statePath, first.resultPath);
  const retry = l1.next(item.statePath).tasks[0];
  assert.equal(retry.round, 2);
  assert.notEqual(retry.resultPath, first.resultPath);
  assert.equal(retry.inputs.previousFragments, first.fragmentsPath);
  assert.equal(retry.inputs.previousResult, first.resultPath);
});

test('L1 persists action envelopes and accepts only their artifact-local result paths', () => {
  const item = fixture();
  const taskAction = l1.next(item.statePath).tasks[0];
  assert.equal(taskAction.inputs.tasks, item.state.tasksPath);
  assert.equal(taskAction.inputs.source, item.projectRoot);
  assert.equal(taskAction.taskDigest, item.state.tasks['TASK-001'].taskDigest);
  for (const key of ['artifactRoot', 'envelopePath', 'resultPath', 'pevStatePath', 'fragmentsPath', 'verdictProofPath']) {
    assert.equal(inside(item.artifactRoot, taskAction[key]), true, key);
  }
  assert.deepEqual(read(taskAction.envelopePath), taskAction);

  proof(taskAction.verdictProofPath, taskAction.runId, taskAction.round, item.state.gateDigest);
  const taskResult = {
    workflowRunId: item.state.workflowRunId, taskId: taskAction.taskId,
    runId: taskAction.runId, round: taskAction.round, verdictExitCode: 0,
    sourceIdentity: item.state.sourceIdentity, gateDigest: item.state.gateDigest,
    fragmentsPath: taskAction.fragmentsPath, verdictProofPath: taskAction.verdictProofPath,
  };
  const bypassTaskResult = path.join(item.artifactRoot, 'bypass-task-result.json');
  write(bypassTaskResult, taskResult);
  assert.throws(() => l1.recordTask(item.statePath, bypassTaskResult), /does not match an issued action/);

  const outsideProof = path.join(item.projectRoot, 'outside-proof.json');
  proof(outsideProof, taskAction.runId, taskAction.round, item.state.gateDigest);
  write(taskAction.resultPath, { ...taskResult, verdictProofPath: outsideProof });
  assert.throws(() => l1.recordTask(item.statePath, taskAction.resultPath), /must stay inside artifactRoot/);
  write(taskAction.resultPath, taskResult);
  assert.throws(() => l1.recordTask(item.statePath, taskAction.resultPath), /evidence directory unavailable/);
  write(path.join(taskAction.fragmentsPath, `round-${taskAction.round}`, 'unit-tests.json'), { checker: 'unit-tests', pass: true });
  write(taskAction.resultPath, taskResult);
  attachTaskEvidence(taskAction, item.state.sourceIdentity);
  l1.recordTask(item.statePath, taskAction.resultPath);

  const completed = l1.next(item.statePath);
  assert.equal(completed.action, 'complete');
  assert.equal(completed.status, 'completed');
  assert.equal(read(item.statePath).status, 'completed');

  const identity = { tasksDigest: item.state.tasksDigest, gateDigest: item.state.gateDigest, checkerDigest: 'sha256:checker' };
  const output = l1.result(item.statePath, identity);
  assert.equal(output.verdictExitCode, 0);
  assert.equal(output.verdictProofPath, item.verdictProofPath);
  assert.equal(output.fragmentsPath, item.fragmentsPath);
  const synthesized = read(item.verdictProofPath);
  assert.equal(synthesized.runId, item.state.levelRunId);
  assert.equal(synthesized.round, item.state.outerRound);
  assert.equal(synthesized.stage, 'tdd-L1');
  assert.equal(synthesized.gateHash, item.state.gateDigest.slice(7));
  assert.equal(synthesized.proof, crypto.createHash('sha256').update(`${synthesized.runId}|${synthesized.stage}|${synthesized.round}|${synthesized.gateHash}`, 'utf8').digest('hex'));
  assert.equal(fs.existsSync(path.join(item.fragmentsPath, `round-${item.state.outerRound}`, 'l1-completion.json')), true);
  assert.deepEqual(read(item.resultPath), output);
  assert.equal(read(path.join(item.artifactRoot, 'task-results.json')).tasks['TASK-001'].status, 'passed');
  assert.equal(fs.existsSync(path.join(item.artifactRoot, 'result.json')), false);
});

const unsafeFixturePaths = {
  'parent traversal into a sibling with the same prefix': (item, action, outside) => {
    const document = read(action.inputs.tasks);
    document.tasks[0].outputs = [`../${path.basename(outside)}/escaped.txt`];
    write(action.inputs.tasks, document);
  },
  'absolute output': (item, action, outside) => {
    const document = read(action.inputs.tasks);
    document.tasks[0].outputs = [path.join(outside, 'escaped.txt')];
    write(action.inputs.tasks, document);
  },
  'output directory symlink': (item, action, outside) => {
    fs.symlinkSync(outside, path.join(item.projectRoot, 'src'), 'dir');
  },
  'dangling output symlink': (item, action, outside) => {
    fs.mkdirSync(path.join(item.projectRoot, 'src'));
    fs.symlinkSync(path.join(outside, 'escaped.txt'), path.join(item.projectRoot, 'src/one'));
  },
  'artifact root outside the project': (item, action, outside) => {
    action.artifactRoot = outside;
  },
  'fragments outside the task artifacts': (item, action, outside) => {
    action.fragmentsPath = outside;
  },
  'result path outside the task artifacts': (item, action, outside) => {
    action.resultPath = path.join(outside, 'sentinel.json');
  },
  'existing result symlink': (item, action, outside) => {
    fs.symlinkSync(path.join(outside, 'sentinel.json'), action.resultPath);
  },
  'evidence directory symlink': (item, action, outside) => {
    fs.symlinkSync(outside, path.join(action.artifactRoot, 'evidence'), 'dir');
  },
  'checker name traversal': (item, action) => {
    const gate = read(action.gatePath);
    gate.required = ['../../../escaped'];
    write(action.gatePath, gate);
  },
};

for (const [name, mutate] of Object.entries(unsafeFixturePaths)) {
  test(`test evidence helper rejects ${name} without writing outside its roots`, t => {
    const item = fixture();
    const outside = `${item.projectRoot}-outside`;
    t.after(() => {
      fs.rmSync(item.projectRoot, { recursive: true, force: true });
      fs.rmSync(outside, { recursive: true, force: true });
    });
    const sentinel = path.join(outside, 'sentinel.json');
    write(sentinel, { untouched: true });
    const action = l1.next(item.statePath).tasks[0];
    mutate(item, action, outside);
    let error;
    try { attachTaskEvidence(action, item.state.sourceIdentity); } catch (caught) { error = caught; }
    assert.deepEqual(fs.readdirSync(outside), ['sentinel.json'], 'must not create files outside the fixture');
    assert.deepEqual(read(sentinel), { untouched: true }, 'must not overwrite an outside file');
    assert.match(error?.message || '', /fixture path|fixture output|unsafe fixture checker/);
  });
}
