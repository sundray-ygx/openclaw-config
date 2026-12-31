'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { projectLayout } = require('../scripts/tdd_paths');
const { prepareExecuteContext, writeExecuteContext } = require('../scripts/prepare_execute_context');
const { validateExecuteContext } = require('../scripts/validate_execute_context');
const { repairContexts } = require('../scripts/validate_execute_result');

const ROOT = path.resolve(__dirname, '..');
function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}
function fixture(t, round = 1) {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prepare-execute-')));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const layout = projectLayout(project, 'workflow');
  write(layout.configPath, { protocolVersion: '3.0' });
  write(layout.tasksPath, { protocolVersion: '3.0', immutable: true, tasks: [] });
  write(layout.autoTestConfigPath, 'framework: claw');
  write(layout.initReceiptPath, {
    status: 'initialized', projectRoot: project, config: layout.configPath,
    tasks: layout.tasksPath, testConfig: layout.autoTestConfigPath, requiresTasks: false,
  });
  const artifactRoot = path.join(layout.runRoot, 'L2', 'attempt-1', `round-${round}`);
  const actionPath = path.join(artifactRoot, 'run-level-action.json');
  const action = {
    action: 'run_level', workflowRunId: 'workflow', runId: 'workflow:L2:attempt-1',
    level: 'L2', round, attempt: 1, artifactRoot, envelopePath: actionPath,
    sourceIdentity: 'sha256:source',
    identity: { tasksDigest: 'sha256:tasks', gateDigest: 'sha256:gate', checkerDigest: 'sha256:checker' },
    inputs: { source: project, tasks: layout.tasksPath },
    paths: { gate: path.join(layout.gatesRoot, 'L2', 'gate.json') },
    execute: { taskType: 'testing', skills: ['cospowers-scc:test-managed-cloud'], framework: 'claw', testConfig: layout.autoTestConfigPath },
  };
  if (round > 1) {
    action.execute.plan = [{ type: 'coding' }];
    action.inputs.previousFragments = path.join(layout.runRoot, 'L2', 'attempt-1', 'round-1', 'verify');
    action.inputs.previousAnalysis = path.join(layout.runRoot, 'L2', 'attempt-1', 'round-1', 'analysis.md');
  }
  write(actionPath, action);
  return { action, actionPath };
}

test('initial testing action generates a fully bound handoff without illegal top-level fields', (t) => {
  const { action, actionPath } = fixture(t);
  const before = JSON.stringify(action);
  const prepared = prepareExecuteContext(action, actionPath);
  assert.equal(validateExecuteContext(prepared.context, prepared.binding).valid, true);
  assert.equal(JSON.stringify(action), before);
  assert.equal(prepared.context.capability, action.execute.skills[0]);
  assert.equal(prepared.context.inputs.testConfig, action.execute.testConfig);
  assert.equal(prepared.context.inputs.gate, action.paths.gate);
  assert.equal(prepared.context.inputs.identity, prepared.identityPath);
  for (const key of ['sourceIdentityBefore', 'identity', 'gate', 'source', 'tasks', 'testConfig', 'plan']) {
    assert.equal(Object.hasOwn(prepared.context, key), false, key);
  }
  assert.deepEqual(Object.keys(prepared.envelope.inputs).sort(), ['executeContext', 'levelAction']);
  assert.deepEqual(prepared.identity, action.identity);
});

test('repair round retains plan on action and feeds the existing coding/testing step derivation', (t) => {
  const { action, actionPath } = fixture(t, 2);
  const prepared = prepareExecuteContext(action, actionPath);
  assert.equal(validateExecuteContext(prepared.context, prepared.binding).valid, true);
  assert.deepEqual(action.execute.plan, [{ type: 'coding' }]);
  assert.equal(Object.hasOwn(prepared.context, 'plan'), false);
  assert.equal(prepared.context.inputs.previousFragments, action.inputs.previousFragments);
  assert.equal(prepared.context.inputs.previousAnalysis, action.inputs.previousAnalysis);
  const steps = repairContexts(prepared.context, action, 'sha256:after');
  for (const context of Object.values(steps)) {
    const checked = validateExecuteContext(context);
    assert.equal(checked.valid, true, checked.errors.join('; '));
  }
  assert.equal(steps.coding.sourceIdentity, action.sourceIdentity);
  assert.equal(steps.testing.sourceIdentity, 'sha256:after');
  assert.equal(steps.coding.inputs.testConfig, undefined);
});

test('optional test configuration is omitted when absent', (t) => {
  const { action, actionPath } = fixture(t);
  delete action.execute.framework;
  delete action.execute.testConfig;
  const prepared = prepareExecuteContext(action, actionPath);
  assert.equal(validateExecuteContext(prepared.context, prepared.binding).valid, true);
  assert.equal(Object.hasOwn(prepared.context, 'framework'), false);
  assert.equal(Object.hasOwn(prepared.context.inputs, 'testConfig'), false);
});

test('generation and strict binding reject bad paths, skills, plans and foreign run/config', (t) => {
  const { action, actionPath } = fixture(t);
  assert.throws(() => prepareExecuteContext(action, path.join(action.artifactRoot, 'wrong.json')), /Level action path/);
  assert.throws(() => prepareExecuteContext({ ...action, execute: { ...action.execute, skills: [] } }, actionPath), /non-empty skills/);
  assert.throws(() => prepareExecuteContext({ ...action, execute: { ...action.execute, plan: [{ type: 'coding' }] } }, actionPath), /repair round/);
  assert.throws(() => prepareExecuteContext({ ...action, execute: { ...action.execute, taskType: 'coding' } }, actionPath), /terminal testing/);
  const p = prepareExecuteContext(action, actionPath);
  for (const changed of [
    { ...p.context, runId: 'foreign' },
    { ...p.context, round: 2 },
    { ...p.context, inputs: { ...p.context.inputs, testConfig: path.join(action.artifactRoot, 'other.yaml') } },
    { ...p.context, sourceIdentityBefore: action.sourceIdentity, identity: action.identity,
      gate: action.paths.gate, source: action.inputs.source, tasks: action.inputs.tasks, testConfig: action.execute.testConfig },
  ]) assert.equal(validateExecuteContext(changed, p.binding).valid, false);
});

test('CLI writes idempotent artifacts accepted by the dispatcher validator and preserves prior evidence', (t) => {
  const { action, actionPath } = fixture(t);
  const cli = path.join(ROOT, 'scripts', 'prepare_execute_context.js');
  const run = () => spawnSync(process.execPath, [cli, actionPath], { encoding: 'utf8' });
  const result = run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const receipt = JSON.parse(result.stdout);
  assert.deepEqual(JSON.parse(fs.readFileSync(receipt.identityPath, 'utf8')), action.identity);
  const validated = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'validate_execute_context.js'), receipt.executeContextPath, receipt.executeEnvelopePath], { encoding: 'utf8' });
  assert.equal(validated.status, 0, validated.stdout + validated.stderr);
  assert.equal(run().status, 0);
  write(receipt.executeContextPath, { originalFailure: true });
  const preserved = fs.readFileSync(receipt.executeContextPath, 'utf8');
  const conflict = run();
  assert.equal(conflict.status, 3);
  assert.match(conflict.stdout, /refusing to overwrite/);
  assert.equal(fs.readFileSync(receipt.executeContextPath, 'utf8'), preserved);
});

test('invalid action fails before publishing any handoff files', (t) => {
  const { action, actionPath } = fixture(t);
  action.inputs.tasks = '/tmp/foreign-tasks.json';
  write(actionPath, action);
  assert.throws(() => writeExecuteContext(actionPath), /inputs.tasks/);
  for (const name of ['identity.json', 'execute-context.json', 'execute-envelope.json']) {
    assert.equal(fs.existsSync(path.join(action.artifactRoot, name)), false);
  }
});
