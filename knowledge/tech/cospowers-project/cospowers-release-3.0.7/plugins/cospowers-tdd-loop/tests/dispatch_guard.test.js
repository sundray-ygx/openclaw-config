'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'dispatch_guard.js');
const FIXTURE_TASKS = path.join(__dirname, 'fixtures', 'tasks.json');
const DEFAULT_CONFIG = path.join(ROOT, 'config', 'tdd-development.json');
const manager = require('../scripts/level_manager');

function tempDir() { return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-dispatch-guard-'))); }
function read(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function write(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`); }
function baseConfig() {
  const config = read(DEFAULT_CONFIG);
  for (const level of manager.LEVELS) config.extensions[`finally-${level}`] = null;
  return config;
}
function preL1Config() {
  const config = baseConfig();
  config.extensions['pre-L1'] = 'cospowers-tdd-loop:test-pre';
  return config;
}
function run(args) { return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' }); }

function materializeProject(projectRoot, sourceConfig = baseConfig()) {
  const layout = manager.projectLayout(projectRoot, 'workflow-fixture');
  const config = typeof sourceConfig === 'string' ? read(sourceConfig) : JSON.parse(JSON.stringify(sourceConfig));
  const checkerRoot = layout.checkerRoot;
  const testConfig = layout.autoTestConfigPath;
  let usesTesting = false;
  fs.cpSync(path.join(ROOT, 'stages', 'verifiers'), path.join(checkerRoot, 'verifiers'), { recursive: true });
  config.checkerRoots = [checkerRoot];
  for (const level of config.levels) {
    const input = config.levelInputs[level];
    const sourceGate = path.isAbsolute(input.gate) ? input.gate : path.join(ROOT, input.gate);
    const gatePath = path.join(layout.gatesRoot, level, 'gate.json');
    write(gatePath, read(sourceGate));
    input.gate = gatePath;
    if (input.execute.initialTaskType === 'testing' || input.execute.retryTaskType === 'testing') {
      usesTesting = true;
      input.execute.framework = 'auto';
      input.execute.testConfig = testConfig;
    }
  }
  if (usesTesting) {
    fs.mkdirSync(path.dirname(testConfig), { recursive: true });
    fs.writeFileSync(testConfig, 'framework: auto\n', 'utf8');
  }
  write(layout.configPath, config);
  write(layout.tasksPath, read(FIXTURE_TASKS));
  write(layout.initReceiptPath, {
    status: 'initialized', projectRoot: layout.projectRoot,
    config: layout.configPath, tasks: layout.tasksPath, testConfig: usesTesting ? testConfig : null, requiresTasks: false,
  });
  return { ...layout, checkerRoot };
}

function init(statePath, config = baseConfig(), sourceIdentity = 'source:v1') {
  const marker = `${path.sep}.cospowers${path.sep}`;
  const markerIndex = path.resolve(statePath).indexOf(marker);
  if (markerIndex < 0) throw new Error(`state path is outside a CoSpowers project: ${statePath}`);
  const projectRoot = path.resolve(statePath).slice(0, markerIndex);
  const project = materializeProject(projectRoot, config);
  return manager.initState({
    statePath, configPath: project.configPath, tasksPath: project.tasksPath, projectRoot, pluginRoot: ROOT,
    workflowRunId: 'workflow-fixture', sourceIdentity,
  });
}

function freshState(config = baseConfig()) {
  const project = tempDir();
  const statePath = manager.projectLayout(project, 'workflow-fixture').statePath;
  init(statePath, config);
  return statePath;
}

test('reports fresh when no action is in-flight', () => {
  const statePath = freshState();
  const res = run([statePath, '--wait-secs', '0']);
  assert.equal(res.status, 0, res.stderr);
  const guard = JSON.parse(res.stdout);
  assert.equal(guard.ok, true);
  assert.equal(guard.status, 'fresh');
  assert.equal(guard.actionId, null);
});

test('reports in_flight snapshot after nextAction issued run_level', () => {
  const statePath = freshState();
  const action = manager.nextAction(statePath);
  assert.equal(action.action, 'run_level');
  const res = run([statePath, '--wait-secs', '0']);
  assert.equal(res.status, 0, res.stderr);
  const guard = JSON.parse(res.stdout);
  assert.equal(guard.ok, true);
  assert.equal(guard.status, 'in_flight');
  assert.equal(guard.actionId, action.actionId);
  assert.equal(guard.recoverable, true);
  assert.equal(path.resolve(guard.envelopePath), path.resolve(action.envelopePath));
  assert.equal(path.resolve(guard.resultPath), path.resolve(action.resultPath));
});

test('reports in_flight with recoverable=false for a pre-* extension (no resultPath)', () => {
  const statePath = freshState(preL1Config());
  const action = manager.nextAction(statePath);
  assert.equal(action.action, 'invoke_extension');
  assert.equal(action.hook, 'pre-L1');
  assert.equal(action.resultPath, undefined);
  const res = run([statePath, '--wait-secs', '0']);
  assert.equal(res.status, 0, res.stderr);
  const guard = JSON.parse(res.stdout);
  assert.equal(guard.ok, true);
  assert.equal(guard.status, 'in_flight');
  assert.equal(guard.actionId, action.actionId);
  assert.equal(guard.recoverable, false);
  assert.equal(guard.resultPath, null);
});

test('returns result_ready once the in-flight resultPath becomes valid JSON', () => {
  const statePath = freshState();
  const action = manager.nextAction(statePath);
  write(action.resultPath, {
    workflowRunId: 'workflow-fixture', level: action.level, runId: action.runId,
    round: action.round, verdictExitCode: 0,
  });
  const res = run([statePath, '--wait-secs', '5']);
  assert.equal(res.status, 0, res.stderr);
  const guard = JSON.parse(res.stdout);
  assert.equal(guard.ok, true);
  assert.equal(guard.status, 'result_ready');
  assert.equal(path.resolve(guard.resultPath), path.resolve(action.resultPath));
  assert.match(guard.resultDigest, /^sha256:[0-9a-f]{64}$/);
});

test('returns timeout when the in-flight resultPath never becomes valid JSON', () => {
  const statePath = freshState();
  manager.nextAction(statePath);
  const res = run([statePath, '--wait-secs', '1']);
  assert.equal(res.status, 0, res.stderr);
  const guard = JSON.parse(res.stdout);
  assert.equal(guard.ok, true);
  assert.equal(guard.status, 'timeout');
  assert.ok(guard.elapsedMs >= 0);
});

test('usage error without a state path returns exit 2', () => {
  const res = run([]);
  assert.equal(res.status, 2);
});

test('unreadable state returns exit 3', () => {
  const missing = path.join(tempDir(), 'nope', 'output', 'state.json');
  const res = run([missing]);
  assert.equal(res.status, 3);
  assert.equal(JSON.parse(res.stdout).ok, false);
});
