'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { resolveDocsRoot, projectLayout } = require('../scripts/tdd_paths');
const { sourceIdentity } = require('../skills/cos-code-review/scripts/source_identity');
const { reviewScope } = require('../skills/cos-code-review/scripts/review_scope');
const { validateExecuteContext } = require('../scripts/validate_execute_context');

function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tdd-custom-docs-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, '.cospowers/cospowers.config.json', { paths: { docsRoot: 'artifacts/docs' } });
  return root;
}

function write(root, relative, data) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
  return file;
}

function git(root, ...args) {
  const result = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
}

test('CLI returns the same complete per-run layout without creating artifacts', (t) => {
  const root = fixture(t);
  const run = spawnSync(process.execPath, [path.join(__dirname, '../scripts/tdd_paths.js'),
    '--project-root', root, '--workflow-run-id', 'work:one'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), projectLayout(root, 'work:one'));
  assert.equal(fs.existsSync(path.join(root, 'artifacts')), false);
});

test('obsolete-root configuration leaves init, repeated Manager entry and source identity at the fixed root', (t) => {
  const root = fixture(t);
  git(root, 'init', '-q');
  write(root, 'main.js', 'module.exports = 1;');
  const setup = require('../skills/cos-tdd-init/scripts/init_project');
  const manager = require('../scripts/level_manager');
  const identity = sourceIdentity(root).sourceIdentity;
  const plan = setup.buildPlan({ project: root, workflowRunId: 'workflow', levels: 'L2',
    tasks: path.join(__dirname, 'fixtures/tasks.json'),
    checkerCommands: ['L2=node -e "process.exit(0)"'], skillOverrides: { 'test-L2': 'team:testing' } });
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  const layout = projectLayout(root, 'workflow');
  const inputs = { statePath: layout.statePath, configPath: receipt.config, tasksPath: receipt.tasks,
    projectRoot: root, pluginRoot: path.resolve(__dirname, '..'), workflowRunId: 'workflow', sourceIdentity: identity };
  manager.initState(inputs);
  assert.ok(fs.existsSync(layout.statePath));
  assert.equal(sourceIdentity(root).sourceIdentity, identity);
  manager.initState({ ...inputs, sourceIdentity: sourceIdentity(root).sourceIdentity });
  assert.equal(fs.existsSync(path.join(root, 'artifacts', 'docs')), false);
});

test('fixed legacy resolver needs no configured-root filesystem lookup and keeps permissive root inputs', (t) => {
  const root = fixture(t);
  const realpath = fs.realpathSync;
  t.mock.method(fs, 'realpathSync', (...args) => {
    if (args[0] === root) throw Object.assign(new Error('temporary denial'), { code: 'EACCES' });
    return realpath(...args);
  });
  assert.equal(resolveDocsRoot(root), path.join(root, '.cospowers', 'docs'));
  const missing = path.join(root, 'missing');
  assert.equal(resolveDocsRoot(missing), path.join(missing, '.cospowers', 'docs'));
  const file = write(root, 'not-directory', 'file');
  assert.equal(resolveDocsRoot(file), path.join(file, '.cospowers', 'docs'));
  const relative = path.relative(process.cwd(), missing);
  assert.equal(resolveDocsRoot(relative), path.join(missing, '.cospowers', 'docs'));
});

for (const mode of ['git', 'filesystem']) {
  test(`${mode} source identity ignores added changed and deleted artifacts, but includes source in the obsolete configured root`, (t) => {
    const root = fixture(t);
    if (mode === 'git') git(root, 'init', '-q');
    write(root, 'main.js', 'module.exports = 1;');
    write(root, 'artifacts/docs/code.js', 'module.exports = 2;');
    const baseline = sourceIdentity(root);
    assert.equal(baseline.mode, mode);
    assert.equal(baseline.fileCount, 2);
    const artifact = write(root, '.cospowers/docs/6-tdd-loop/output/coverage.json', { pass: true });
    if (mode === 'git') git(root, 'add', '--', '.cospowers/docs');
    assert.equal(sourceIdentity(root).sourceIdentity, baseline.sourceIdentity);
    fs.writeFileSync(artifact, '{"pass":false}');
    assert.equal(sourceIdentity(root).sourceIdentity, baseline.sourceIdentity);
    fs.unlinkSync(artifact);
    assert.equal(sourceIdentity(root).sourceIdentity, baseline.sourceIdentity);
    write(root, 'artifacts/docs/code.js', 'module.exports = 3;');
    assert.notEqual(sourceIdentity(root).sourceIdentity, baseline.sourceIdentity);
  });
}

test('review excludes tracked untracked deleted and explicit artifact paths without excluding source in the obsolete configured root', (t) => {
  const root = fixture(t);
  git(root, 'init', '-q');
  write(root, '.cospowers/docs/6-tdd-loop/output/tracked.json', '{}');
  const deleted = write(root, '.cospowers/docs/6-tdd-loop/output/deleted.json', '{}');
  write(root, 'artifacts/docs/code.js', 'module.exports = 1;');
  git(root, 'add', '--', 'artifacts', '.cospowers/docs');
  fs.unlinkSync(deleted);
  write(root, '.cospowers/docs/6-tdd-loop/output/new.json', '{}');
  const scope = reviewScope(root, 'incremental', ['.cospowers/docs/6-tdd-loop/output/new.json']);
  assert.deepEqual(scope.included, ['artifacts/docs/code.js']);
  assert.deepEqual(scope.deleted, []);
  assert.deepEqual(scope.excludedRoots, [resolveDocsRoot(root)]);
  assert.deepEqual(reviewScope(root, 'full').excludedRoots, [resolveDocsRoot(root)]);
});

for (const mode of ['git', 'filesystem']) {
  test(`${mode}: sibling feature artifacts do not change source identity or review scope`, (t) => {
    const root = fixture(t);
    write(root, '.cospowers/cospowers.config.json', { paths: { docsRoot: 'shared/docs', featuresRoot: 'workspaces' } });
    write(root, '.cospowers/.active-feature', 'alpha\n');
    write(root, '.cospowers/alpha/stage-state.json', '{}');
    write(root, '.cospowers/beta/stage-state.json', '{}');
    write(root, 'workspaces-source/main.js', 'module.exports = 1;');
    write(root, 'sibling-task/main.js', 'module.exports = 1;');
    if (mode === 'git') git(root, 'init', '-q');
    const baseline = sourceIdentity(root).sourceIdentity;
    const taskScope = ['workspaces-source', '.cospowers/beta', '.cospowers/docs/input.json'];
    const scopedBaseline = sourceIdentity(root, { scope: taskScope }).sourceIdentity;
    write(root, '.cospowers/beta/stage-state.json', '{"progress":"done"}');
    write(root, '.cospowers/beta/docs/result.json', '{"passed":true}');
    write(root, '.cospowers/docs/input.json', '{}');
    if (mode === 'git') git(root, 'add', '--', '.cospowers');
    assert.equal(sourceIdentity(root).sourceIdentity, baseline);
    assert.equal(sourceIdentity(root, { scope: taskScope }).sourceIdentity, scopedBaseline);
    write(root, 'sibling-task/main.js', 'module.exports = 2;');
    assert.equal(sourceIdentity(root, { scope: taskScope }).sourceIdentity, scopedBaseline);
    const scope = reviewScope(root, 'incremental', ['.cospowers/beta/docs/result.json', 'workspaces-source/main.js']);
    assert.deepEqual(scope.included, mode === 'git'
      ? ['sibling-task/main.js', 'workspaces-source/main.js'] : ['workspaces-source/main.js']);
    assert.ok(reviewScope(root, 'full').excludedRoots.includes(path.join(root, '.cospowers/alpha/docs')));
    assert.ok(!reviewScope(root, 'full').excludedRoots.includes(path.join(root, 'workspaces')), '旧根不作为产物排除目录');
    write(root, 'workspaces-source/main.js', 'module.exports = 2;');
    assert.notEqual(sourceIdentity(root).sourceIdentity, baseline);
    assert.notEqual(sourceIdentity(root, { scope: taskScope }).sourceIdentity, scopedBaseline);
  });
}

test('context without an envelope binds testConfig to its receipt and gate to TDD roots', (t) => {
  const root = fixture(t);
  const layout = projectLayout(root, 'workflow');
  write(root, path.relative(root, layout.initReceiptPath), {
    status: 'initialized', projectRoot: root, config: layout.configPath,
    tasks: layout.tasksPath, testConfig: layout.autoTestConfigPath, requiresTasks: false,
  });
  const artifactRoot = path.join(layout.runRoot, 'L2', 'attempt-1', 'round-1');
  const context = {
    protocolVersion: '3.0', workflowRunId: 'workflow', runId: 'workflow:L2:attempt-1',
    round: 1, level: 'L2', taskType: 'testing', skills: ['team:testing'],
    artifactRoot, resultPath: path.join(artifactRoot, 'execute-result.json'),
    capabilityResultPath: path.join(artifactRoot, 'capability-result.json'),
    capabilitiesRoot: path.join(artifactRoot, 'capabilities'), sourceIdentity: 'source:v1',
    inputs: { source: root, tasks: layout.tasksPath, testConfig: layout.autoTestConfigPath },
  };
  assert.equal(validateExecuteContext(context).valid, true);
  context.inputs.testConfig = path.join(layout.docsRoot, 'other/config.yaml');
  assert.match(validateExecuteContext(context).errors.join(' '), /testConfig must match/);
  delete context.inputs.testConfig;
  delete context.skills;
  context.taskType = 'coding';
  context.capability = 'cos-tdd-coding';
  context.inputs.identity = path.join(artifactRoot, 'identity.json');
  for (const allowed of [layout.rulesRoot, layout.stageRoot]) {
    context.inputs.gate = path.join(allowed, 'gate.json');
    assert.equal(validateExecuteContext(context).valid, true);
  }
  context.inputs.gate = path.join(layout.docsRoot, '5-task-decompose/gate.json');
  assert.match(validateExecuteContext(context).errors.join(' '), /gate must stay inside/);
});
