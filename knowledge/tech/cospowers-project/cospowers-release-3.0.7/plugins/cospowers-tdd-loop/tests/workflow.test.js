'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FIXTURE_TASKS = path.join(__dirname, 'fixtures', 'tasks.json');
const DEFAULT_CONFIG = path.join(ROOT, 'config', 'tdd-development.json');
const manager = require('../scripts/level_manager');
const l1 = require('../scripts/l1_task_manager');
const { attachTaskEvidence } = require('./helpers/l1_gate_evidence');
const { validateTasks } = require('../scripts/validate_tasks');
const { getExtension } = require('../scripts/get_ext_skill');
const { freezeFixtureTasks } = require('./helpers/freeze_fixture_tasks');

function tempDir() { return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-tdd-test-'))); }
function read(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function write(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`); }
function baseConfig() {
  const config = read(DEFAULT_CONFIG);
  for (const level of manager.LEVELS) config.extensions[`finally-${level}`] = null;
  return config;
}
function workflowState(projectRoot, workflowRunId = 'workflow-fixture') {
  return manager.projectLayout(projectRoot, workflowRunId).statePath;
}
function materializeProject(projectRoot, sourceConfig = baseConfig(), { copyCheckers = true, runId = 'workflow-fixture' } = {}) {
  const layout = manager.projectLayout(projectRoot, runId);
  const config = typeof sourceConfig === 'string' ? read(sourceConfig) : JSON.parse(JSON.stringify(sourceConfig));
  const checkerRoot = layout.checkerRoot;
  const testConfig = layout.autoTestConfigPath;
  let usesTesting = false;
  if (copyCheckers) fs.cpSync(path.join(ROOT, 'stages', 'verifiers'), path.join(checkerRoot, 'verifiers'), { recursive: true });
  else fs.mkdirSync(checkerRoot, { recursive: true });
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
  write(layout.tasksPath, freezeFixtureTasks());
  write(layout.initReceiptPath, {
    status: 'initialized', projectRoot: layout.projectRoot,
    config: layout.configPath, tasks: layout.tasksPath, testConfig: usesTesting ? testConfig : null, requiresTasks: false,
  });
  return { ...layout, checkerRoot };
}
function materializeAdditionalRun(projectRoot, baseLayout, runId) {
  const runLayout = manager.projectLayout(projectRoot, runId);
  write(runLayout.tasksPath, freezeFixtureTasks());
  write(runLayout.initReceiptPath, {
    status: 'initialized', projectRoot,
    config: baseLayout.configPath, tasks: runLayout.tasksPath,
    testConfig: fs.existsSync(baseLayout.autoTestConfigPath) ? baseLayout.autoTestConfigPath : null,
    requiresTasks: false,
  });
  return runLayout;
}
function token(proof) {
  return crypto.createHash('sha256').update(`${proof.runId}|${proof.stage}|${proof.round}|${proof.gateHash}`, 'utf8').digest('hex');
}
function passResult(statePath, level, sourceIdentity = 'source:v1') {
  const state = read(statePath);
  const item = state.levels[level];
  const action = state.activeAction;
  assert.equal(action.level, level);
  const proofPath = action.verdictProofPath;
  const pevStatePath = action.pevStatePath;
  const gate = read(item.paths.gate);
  write(pevStatePath, {
    protocolVersion: '3.0', stage: `tdd-${level}`, runId: item.runId, status: 'running',
    currentPhase: 'verify', round: item.round, max_rounds: item.maxRounds, replan_count: 0, max_replans: 0,
  });
  write(path.join(action.fragmentsPath, `round-${item.round}`, `${gate.required[0]}.json`), {
    checker: gate.required[0], pass: true, runId: item.runId, round: item.round,
  });
  const verdict = spawnSync(process.execPath, [path.join(ROOT, 'framework', 'bin', 'pev'), 'verdict',
    '--gate', item.paths.gate, '--fragments-dir', action.fragmentsPath,
    '--state', pevStatePath, '--proof-out', proofPath], { encoding: 'utf8' });
  assert.equal(verdict.status, 0, verdict.stderr);
  const result = {
    workflowRunId: state.workflowRunId, level, runId: item.runId, round: item.round,
    verdictExitCode: 0, sourceIdentity, identity: item.expectedIdentity,
    progressDigest: `${level}:green:${item.round}`, fragmentsPath: action.fragmentsPath, verdictProofPath: proofPath,
  };
  const resultPath = action.resultPath;
  write(resultPath, result);
  return resultPath;
}
function proofFor(file, runId, round, gateDigest, stage = 'tdd-L1') {
  const proof = { runId, stage, round, gateHash: gateDigest.slice(7) };
  proof.proof = token(proof);
  write(file, proof);
  return file;
}
function retryResult(statePath, level = 'L2') {
  const state = read(statePath);
  const item = state.levels[level];
  const action = state.activeAction;
  assert.equal(action.level, level);
  const fragmentDir = path.join(action.fragmentsPath, `round-${item.round}`);
  write(path.join(fragmentDir, 'functional-tests.json'), { checker: 'functional-tests', pass: false, runId: item.runId, round: item.round });
  write(action.resultPath, {
    workflowRunId: state.workflowRunId, level, runId: item.runId, round: item.round,
    verdictExitCode: 1, sourceIdentity: state.sourceIdentity, identity: item.expectedIdentity,
    progressDigest: `${level}:red:${item.round}`, fragmentsPath: action.fragmentsPath,
  });
  manager.recordResult(statePath, action.resultPath);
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
function initL1(projectRoot) {
  const config = baseConfig();
  config.levels = ['L1'];
  const project = materializeProject(projectRoot, config);
  const gatePath = read(project.configPath).levelInputs.L1.gate;
  const checkerName = read(gatePath).required[0];
  // 假 checker 写在外层 snapshot 将解析的 checkerRoot/verifiers（initState 前落位），使 L1 manifest
  // 与外层 expectedIdentity 指向同一文件，recordResult 才能以覆写后的权威 identity 收口。
  const checkerPath = path.join(project.checkerRoot, 'verifiers', `${checkerName}.sh`);
  fs.writeFileSync(checkerPath,
    `#!/bin/sh\nprintf '%s\\n' '{"checker":"${checkerName}","pass":true,"findings":[],"command":"fake unit-tests","logPath":"${checkerName}.log"}'\n`,
    { mode: 0o755 });
  const outerStatePath = workflowState(projectRoot);
  manager.initState({
    statePath: outerStatePath, configPath: project.configPath, tasksPath: project.tasksPath,
    projectRoot, pluginRoot: ROOT, workflowRunId: 'workflow-fixture', sourceIdentity: 'source:v1',
  });
  const outerAction = manager.nextAction(outerStatePath);
  const { artifactRoot, pevStatePath: statePath, resultPath, fragmentsPath, verdictProofPath } = outerAction;
  const checkersManifestPath = writeL1Checkers(artifactRoot, outerAction.paths.checkers);
  l1.init({
    statePath, artifactRoot, resultPath, fragmentsPath, verdictProofPath,
    tasksPath: project.tasksPath, sourcePath: projectRoot, gatePath,
    workflowRunId: 'workflow-fixture', levelRunId: 'workflow-fixture:L1:attempt-1',
    outerRound: 1, sourceIdentity: 'source:v1', checkersManifestPath,
  });
  return { statePath, resultPath, outerStatePath, outerAction };
}
function writeL1Checkers(artifactRoot, checkers) {
  const manifestPath = path.join(artifactRoot, 'checkers-manifest.json');
  write(manifestPath, checkers.map((entry) => ({ ...entry })));
  return manifestPath;
}

test('frozen task validation returns deterministic topology and rejects cycles', () => {
  const valid = validateTasks(read(FIXTURE_TASKS));
  assert.equal(valid.valid, true);
  assert.deepEqual(valid.layers, [['TASK-001'], ['TASK-002', 'TASK-003']]);
  const cyclic = read(FIXTURE_TASKS);
  cyclic.tasks[0].dependencies = ['TASK-002'];
  const bad = validateTasks(cyclic);
  assert.equal(bad.valid, false);
  assert.match(bad.errors.join(' '), /cycle/);
  const mutable = read(FIXTURE_TASKS);
  mutable.immutable = false;
  assert.equal(validateTasks(mutable).valid, false);
});

test('frozen task validation enforces the decompose-to-TDD task contract', () => {
  const base = read(FIXTURE_TASKS);
  const invalid = [];
  invalid.push({ ...base, tasks: [{ id: 'TASK-1', objective: 'bad id', outputs: ['src/a'], dependencies: [] }] });
  invalid.push({ ...base, tasks: [{ id: 'TASK-001', objective: 'empty outputs', outputs: [], dependencies: [] }] });
  invalid.push({ ...base, tasks: [
    { id: 'TASK-001', objective: 'owner one', outputs: ['src/shared'], dependencies: [] },
    { id: 'TASK-002', objective: 'owner two', outputs: ['src/shared'], dependencies: [] },
  ] });
  invalid.push({ ...base, tasks: [
    { id: 'TASK-001', objective: 'base', outputs: ['src/a'], dependencies: [] },
    { id: 'TASK-002', objective: 'duplicate dependency', outputs: ['src/b'], dependencies: ['TASK-001', 'TASK-001'] },
  ] });
  invalid.push({ ...base, tasks: [
    { id: 'TASK-001', objective: 'base', outputs: ['src/a'], dependencies: [] },
    { id: 'TASK-002', objective: 'middle', outputs: ['src/b'], dependencies: ['TASK-001'] },
    { id: 'TASK-003', objective: 'redundant edge', outputs: ['src/c'], dependencies: ['TASK-001', 'TASK-002'] },
  ] });
  invalid.push({ ...base, tasks: [{
    id: 'TASK-001', objective: 'bad optional field', outputs: ['src/a'], dependencies: [], testRequirements: 'not-an-array',
  }] });
  for (const document of invalid) assert.equal(validateTasks(document).valid, false);

  // 绝对路径改为“提示不中止”：命中绝对路径只产生 warning，合同仍然有效；非绝对原因继续硬 error。
  const absolute = { ...base, tasks: [{
    id: 'TASK-001', objective: 'absolute output', outputs: ['/src/a.ts'], dependencies: [],
    writeScope: ['/src'], designRefs: [],
  }] };
  const absoluteResult = validateTasks(absolute);
  assert.equal(absoluteResult.valid, true);
  assert.ok(absoluteResult.warnings.some((warning) => /absolute path/.test(warning)));

  const windowsAbsolute = { ...base, tasks: [{
    id: 'TASK-001', objective: 'windows absolute output', outputs: ['D:\\proj\\src\\a.ts'], dependencies: [],
    writeScope: ['D:\\proj\\src'],
  }] };
  const windowsResult = validateTasks(windowsAbsolute);
  assert.equal(windowsResult.valid, true);
  assert.equal(windowsResult.warnings.length >= 2, true);

  // 绝对路径中的 `..` 逃逸段仍是硬 error；绝对 designRef 指向不存在/空文件仍为 error。
  const escapedAbsolute = { ...base, tasks: [{ id: 'TASK-001', objective: 'escaped absolute', outputs: ['D:\\proj\\..\\outside\\a.ts'], dependencies: [] }] };
  assert.equal(validateTasks(escapedAbsolute).valid, false);
  const missingAbsoluteDesign = { ...base, tasks: [{ id: 'TASK-001', objective: 'missing abs design', outputs: ['src/a.ts'], dependencies: [], designRefs: ['D:\\proj\\docs\\missing.md'] }] };
  assert.equal(validateTasks(missingAbsoluteDesign).valid, false);

  // 混合相对/绝对拼写且都落在同一 projectRoot 时，writeScope 覆盖判定按归一身份通过。
  const mixed = { ...base, tasks: [{
    id: 'TASK-001', objective: 'mixed spellings', outputs: ['common/quota_math.go', '/proj/common/quota_math_test.go'], dependencies: [],
    writeScope: ['/proj/common'],
  }] };
  assert.equal(validateTasks(mixed, { projectRoot: '/proj' }).valid, true);

  // 相对/绝对拼写指向同一文件仍判重复归属（跨拼写 owner 唯一）。
  const dupAcrossSpelling = { ...base, tasks: [
    { id: 'TASK-001', objective: 'a', outputs: ['/proj/common/shared.ts'], dependencies: [], writeScope: ['/proj/common'] },
    { id: 'TASK-002', objective: 'b', outputs: ['common/shared.ts'], dependencies: [], writeScope: ['common'] },
  ] };
  assert.equal(validateTasks(dupAcrossSpelling, { projectRoot: '/proj' }).valid, false);

  const projectRoot = tempDir();
  const design = path.join(projectRoot, '.cospowers', 'feature', 'design', 'output', 'module.md');
  fs.mkdirSync(path.dirname(design), { recursive: true });
  fs.writeFileSync(design, '# Module design\n', 'utf8');
  const complete = {
    protocolVersion: '3.0', immutable: true,
    tasks: [{
      id: 'TASK-001', objective: 'implement module', outputs: ['src/module.js', 'tests/module.test.js'], dependencies: [],
      acceptance: ['returns an observable result'], testRequirements: ['record RED before GREEN'],
      designRefs: ['.cospowers/feature/design/output/module.md#Module design'],
      writeScope: ['src/module.js', 'tests/module.test.js'],
    }],
  };
  assert.equal(validateTasks(complete, { projectRoot }).valid, true);
  complete.tasks[0].designRefs = [];
  assert.equal(validateTasks(complete, { projectRoot }).valid, true);
  complete.tasks[0].designRefs = ['.cospowers/feature/design/output/module.md#Module design'];
  complete.tasks[0].designRefs[0] = '.cospowers/feature/design/output/module.md#Missing heading';
  assert.equal(validateTasks(complete, { projectRoot }).valid, true);
  complete.tasks[0].designRefs[0] = '.cospowers/feature/design/output/module.md';
  assert.equal(validateTasks(complete, { projectRoot }).valid, true);

  const yaml = path.join(projectRoot, '.cospowers', 'feature', 'design', 'output', 'settings.yaml');
  const yml = path.join(projectRoot, '.cospowers', 'feature', 'design', 'output', 'workflow.yml');
  const empty = path.join(projectRoot, '.cospowers', 'feature', 'design', 'output', 'empty.yaml');
  fs.writeFileSync(yaml, 'featureEnabled: true\n', 'utf8');
  fs.writeFileSync(yml, 'steps:\n  - build\n', 'utf8');
  fs.writeFileSync(empty, '', 'utf8');
  complete.tasks[0].designRefs = ['.cospowers/feature/design/output/settings.yaml'];
  assert.equal(validateTasks(complete, { projectRoot }).valid, true);
  complete.tasks[0].designRefs = ['.cospowers/feature/design/output/workflow.yml#upstream-section'];
  assert.equal(validateTasks(complete, { projectRoot }).valid, true);
  complete.tasks[0].designRefs = ['.cospowers/feature/design/output/missing.yaml'];
  assert.equal(validateTasks(complete, { projectRoot }).valid, false);
  complete.tasks[0].designRefs = ['.cospowers/feature/design/output/empty.yaml'];
  assert.equal(validateTasks(complete, { projectRoot }).valid, false);
  complete.tasks[0].designRefs = ['.cospowers/feature/design/output/settings.yaml#'];
  assert.equal(validateTasks(complete, { projectRoot }).valid, false);
  complete.tasks[0].designRefs = ['.cospowers/feature/design/output/settings.json'];
  assert.equal(validateTasks(complete, { projectRoot }).valid, false);
  complete.tasks[0].designRefs = [];
  assert.equal(validateTasks(complete, { projectRoot }).valid, true);
  delete complete.tasks[0].designRefs;
  assert.equal(validateTasks(complete, { projectRoot }).valid, true);
});

test('extension lookup consumes only explicitly configured skill names', () => {
  const config = { extensions: { 'pre-L1': 'team:prepare-tests', 'finally-L1': 'team:clean-tests' } };
  assert.equal(getExtension(config, 'pre-L1'), 'team:prepare-tests');
  assert.equal(getExtension(config, 'post-L1'), null);
  assert.equal(getExtension(config, 'finally-L1'), 'team:clean-tests');
  assert.throws(() => getExtension({ extensions: { arbitrary: 'x' } }, 'pre-L1'), /unknown extension/);
  assert.throws(() => getExtension({ extensions: { 'pre-L1': '../scan' } }, 'pre-L1'), /skill name/);
});

test('validateConfig accepts multiple extension skills and rejects malformed lists', () => {
  const config = baseConfig();
  config.extensions['finally-L2'] = ['team:a', 'team:b'];
  assert.deepEqual(manager.validateConfig(config), ['L1', 'L2']);
  config.extensions['finally-L2'] = ['team:a', 'team:a'];
  assert.throws(() => manager.validateConfig(config), /duplicate/);
  config.extensions['finally-L2'] = ['../bad'];
  assert.throws(() => manager.validateConfig(config), /skill name/);
});

test('multiple finally skills run serially and complete only after the last', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  config.extensions['finally-L2'] = ['team:clean-a', 'team:clean-b'];
  const configPath = path.join(dir, 'config.json');
  write(configPath, config);
  const statePath = workflowState(dir);
  init(statePath, configPath);
  manager.nextAction(statePath);
  manager.recordResult(statePath, passResult(statePath, 'L2'));

  const passed = read(statePath).levels.L2;
  assert.equal(passed.status, 'passed');
  assert.equal(passed.phase, 'finally');
  assert.deepEqual(passed.finalization.skills, ['team:clean-a', 'team:clean-b']);
  assert.equal(passed.finalization.index, 0);

  const a = manager.nextAction(statePath);
  assert.equal(a.hook, 'finally-L2');
  assert.equal(a.skill, 'team:clean-a');
  assert.equal(a.extSeq, 1);
  assert.equal(manager.nextAction(statePath).actionId, a.actionId);

  write(a.resultPath, {
    workflowRunId: a.workflowRunId, level: a.level, runId: a.runId, round: a.round,
    actionId: a.actionId, outcome: 'completed', sourceIdentity: 'source:clean-a', checksPassed: true,
  });
  manager.recordExtensionResult(statePath, a.resultPath);
  const mid = read(statePath);
  assert.equal(mid.levels.L2.phase, 'finally');
  assert.equal(mid.levels.L2.finalization.status, 'pending');
  assert.equal(mid.levels.L2.finalization.index, 1);
  assert.equal(mid.levels.L2.finalization.receipts.length, 1);
  assert.equal(mid.sourceIdentity, 'source:v1');
  const stateAfterA = read(statePath);
  manager.recordExtensionResult(statePath, a.resultPath);
  assert.deepEqual(read(statePath), stateAfterA);

  const b = manager.nextAction(statePath);
  assert.equal(b.skill, 'team:clean-b');
  assert.equal(b.extSeq, 2);
  assert.notEqual(b.actionId, a.actionId);
  assert.notEqual(path.resolve(b.resultPath), path.resolve(a.resultPath));

  write(b.resultPath, {
    workflowRunId: b.workflowRunId, level: b.level, runId: b.runId, round: b.round,
    actionId: b.actionId, outcome: 'completed', sourceIdentity: 'source:clean-b', checksPassed: true,
  });
  manager.recordExtensionResult(statePath, b.resultPath);

  const done = read(statePath);
  assert.equal(done.levels.L2.phase, 'complete');
  assert.equal(done.levels.L2.finalization.status, 'completed');
  assert.equal(done.levels.L2.finalization.index, 2);
  assert.equal(done.levels.L2.finalization.receipts.length, 2);
  assert.equal(done.sourceIdentity, 'source:clean-b');
  assert.equal(done.identityTransitions.length, 1);
  assert.equal(manager.nextAction(statePath).action, 'complete');
});

test('finally interruption mid-sequence resumes from the interrupted skill', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  config.extensions['finally-L2'] = ['team:clean-a', 'team:clean-b'];
  const configPath = path.join(dir, 'config.json');
  write(configPath, config);
  const statePath = workflowState(dir);
  init(statePath, configPath);
  manager.nextAction(statePath);
  manager.recordResult(statePath, passResult(statePath, 'L2'));
  const promotion = read(statePath).levels.L2.promotion;

  const a = manager.nextAction(statePath);
  write(a.resultPath, {
    workflowRunId: a.workflowRunId, level: a.level, runId: a.runId, round: a.round,
    actionId: a.actionId, outcome: 'completed', sourceIdentity: 'source:clean-a', checksPassed: true,
  });
  manager.recordExtensionResult(statePath, a.resultPath);

  const b = manager.nextAction(statePath);
  write(b.resultPath, {
    workflowRunId: b.workflowRunId, level: b.level, runId: b.runId, round: b.round,
    actionId: b.actionId, outcome: 'technical_failed', sourceIdentity: 'source:broke', checksPassed: false,
  });
  manager.recordExtensionResult(statePath, b.resultPath);
  const interrupted = read(statePath);
  assert.equal(interrupted.status, 'technical_failed');
  assert.equal(interrupted.levels.L2.status, 'passed');
  assert.equal(interrupted.levels.L2.finalization.index, 1);
  assert.equal(interrupted.levels.L2.finalization.receipts.length, 2);

  const environmentPath = path.join(read(statePath).runRoot, 'environment-proof.json');
  write(environmentPath, { ok: true, digest: 'env:finally-ready' });
  manager.resume(statePath, 'source:broke', environmentPath);
  const resumed = read(statePath);
  assert.equal(resumed.levels.L2.finalization.status, 'pending');
  assert.equal(resumed.levels.L2.finalization.index, 1);

  const retry = manager.nextAction(statePath);
  assert.equal(retry.skill, 'team:clean-b');
  assert.equal(retry.extSeq, 2);
  assert.equal(retry.actionId, b.actionId);
  assert.equal(retry.inputs.sourceIdentity, 'source:broke');
  write(retry.resultPath, {
    workflowRunId: retry.workflowRunId, level: retry.level, runId: retry.runId, round: retry.round,
    actionId: retry.actionId, outcome: 'completed', sourceIdentity: 'source:clean-b-fixed', checksPassed: true,
  });
  manager.recordExtensionResult(statePath, retry.resultPath);
  assert.equal(manager.nextAction(statePath).action, 'complete');
  const done = read(statePath);
  assert.equal(done.sourceIdentity, 'source:clean-b-fixed');
  assert.deepEqual(done.levels.L2.promotion, promotion);
});

test('multiple pre skills run serially before execute', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  config.extensions['pre-L2'] = ['team:pre-a', 'team:pre-b'];
  const configPath = path.join(dir, 'config.json');
  write(configPath, config);
  const statePath = workflowState(dir);
  init(statePath, configPath);

  const a = manager.nextAction(statePath);
  assert.equal(a.hook, 'pre-L2');
  assert.equal(a.skill, 'team:pre-a');
  assert.equal(a.extSeq, 1);
  manager.extensionComplete(statePath, 'pre-L2', a.actionId);

  const b = manager.nextAction(statePath);
  assert.equal(b.hook, 'pre-L2');
  assert.equal(b.skill, 'team:pre-b');
  assert.equal(b.extSeq, 2);
  assert.notEqual(b.actionId, a.actionId);
  manager.extensionComplete(statePath, 'pre-L2', b.actionId);

  const run = manager.nextAction(statePath);
  assert.equal(run.action, 'run_level');
  assert.equal(run.round, 1);
});

test('multiple post skills run serially and the last analysis reaches the next fix round', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  config.extensions['post-L2'] = ['team:post-a', 'team:post-b'];
  const configPath = path.join(dir, 'config.json');
  write(configPath, config);
  const statePath = workflowState(dir);
  init(statePath, configPath);
  const run = manager.nextAction(statePath);
  const fragments = run.fragmentsPath;
  write(path.join(fragments, 'round-1', 'functional-tests.json'), { checker: 'functional-tests', pass: false });
  const state = read(statePath);
  write(run.resultPath, {
    workflowRunId: state.workflowRunId, level: 'L2', runId: state.levels.L2.runId, round: 1,
    verdictExitCode: 1, sourceIdentity: state.sourceIdentity, identity: state.levels.L2.expectedIdentity,
    progressDigest: 'component:red', fragmentsPath: fragments,
  });
  manager.recordResult(statePath, run.resultPath);

  const a = manager.nextAction(statePath);
  assert.equal(a.hook, 'post-L2');
  assert.equal(a.skill, 'team:post-a');
  assert.equal(a.extSeq, 1);
  fs.mkdirSync(path.dirname(a.analysisOutputPath), { recursive: true });
  fs.writeFileSync(a.analysisOutputPath, 'analysis-a\n');
  write(a.resultPath, {
    workflowRunId: a.workflowRunId, level: a.level, runId: a.runId, round: a.round,
    actionId: a.actionId, outcome: 'completed', analysisPath: a.analysisOutputPath,
  });
  manager.extensionComplete(statePath, 'post-L2', a.actionId, null, a.resultPath);

  const b = manager.nextAction(statePath);
  assert.equal(b.hook, 'post-L2');
  assert.equal(b.skill, 'team:post-b');
  assert.equal(b.extSeq, 2);
  assert.notEqual(b.actionId, a.actionId);
  assert.notEqual(path.resolve(b.resultPath), path.resolve(a.resultPath));
  fs.mkdirSync(path.dirname(b.analysisOutputPath), { recursive: true });
  fs.writeFileSync(b.analysisOutputPath, 'analysis-b\n');
  write(b.resultPath, {
    workflowRunId: b.workflowRunId, level: b.level, runId: b.runId, round: b.round,
    actionId: b.actionId, outcome: 'completed', analysisPath: b.analysisOutputPath,
  });
  manager.extensionComplete(statePath, 'post-L2', b.actionId, null, b.resultPath);

  const run2 = manager.nextAction(statePath);
  assert.equal(run2.action, 'run_level');
  assert.equal(run2.round, 2);
  assert.equal(run2.inputs.previousAnalysis, path.resolve(b.analysisOutputPath));
  assert.equal(run2.execute.taskType, 'testing');
  assert.deepEqual(run2.execute.plan, [{ type: 'coding' }], 'a failed initial testing round retries as one coding+testing fix round (round +1 only)');
});

test('L2 fix rounds bundle coding and testing into a single round; each RETRY advances round by exactly one', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  const configPath = path.join(dir, 'config.json');
  write(configPath, config);
  const statePath = workflowState(dir);
  init(statePath, configPath);

  const round1 = manager.nextAction(statePath);
  assert.equal(round1.action, 'run_level');
  assert.equal(round1.round, 1);
  assert.equal(round1.execute.taskType, 'testing');
  assert.equal(round1.execute.plan, undefined, 'first L2 round is pure testing, no coding pre-step');
  retryResult(statePath, 'L2');

  const round2 = manager.nextAction(statePath);
  assert.equal(round2.action, 'run_level');
  assert.equal(round2.round, 2);
  assert.equal(round2.execute.taskType, 'testing', 'a fix round still gates on its terminal testing step');
  assert.deepEqual(round2.execute.plan, [{ type: 'coding' }], 'RETRY after a red testing round is a coding+testing fix round in the SAME round');
  retryResult(statePath, 'L2');

  const round3 = manager.nextAction(statePath);
  assert.equal(round3.action, 'run_level');
  assert.equal(round3.round, 3);
  assert.equal(round3.execute.taskType, 'testing');
  assert.deepEqual(round3.execute.plan, [{ type: 'coding' }], 'every subsequent RETRY is again one fix round');
});

test('Post cannot force a coding-only round on L2; the next round plan is policy-derived', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  config.extensions['post-L2'] = ['team:post-a'];
  const configPath = path.join(dir, 'config.json');
  write(configPath, config);
  const statePath = workflowState(dir);
  init(statePath, configPath);

  const round1 = manager.nextAction(statePath);
  assert.equal(round1.execute.taskType, 'testing');
  retryResult(statePath, 'L2');
  const post = manager.nextAction(statePath);
  assert.equal(post.hook, 'post-L2');
  fs.mkdirSync(path.dirname(post.analysisOutputPath), { recursive: true });
  fs.writeFileSync(post.analysisOutputPath, 'analysis\n');
  write(post.resultPath, {
    workflowRunId: post.workflowRunId, level: post.level, runId: post.runId, round: post.round,
    actionId: post.actionId, outcome: 'completed', analysisPath: post.analysisOutputPath,
    nextExecute: { taskType: 'coding' },
  });
  assert.throws(() => manager.extensionComplete(statePath, 'post-L2', post.actionId, null, post.resultPath), /Post cannot override the next round plan/);
  // Post 只做分析（不声明 nextExecute）即收口，下一轮仍是一个 fix round
  write(post.resultPath, {
    workflowRunId: post.workflowRunId, level: post.level, runId: post.runId, round: post.round,
    actionId: post.actionId, outcome: 'completed', analysisPath: post.analysisOutputPath,
  });
  manager.extensionComplete(statePath, 'post-L2', post.actionId, null, post.resultPath);
  const round2 = manager.nextAction(statePath);
  assert.equal(round2.round, 2);
  assert.deepEqual(round2.execute.plan, [{ type: 'coding' }]);
});

test('L1 retry rounds stay coding because initial === retry', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L1'];
  const configPath = path.join(dir, 'config.json');
  write(configPath, config);
  const statePath = workflowState(dir);
  init(statePath, configPath);

  const round1 = manager.nextAction(statePath);
  assert.equal(round1.execute.taskType, 'coding');
  retryResult(statePath, 'L1');
  const round2 = manager.nextAction(statePath);
  assert.equal(round2.action, 'run_level');
  assert.equal(round2.execute.taskType, 'coding');
});

test('finally runs after PASS, keeps the Level passed, and blocks completion until it finishes', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  config.maxTotalRounds = 2;
  config.extensions['finally-L2'] = 'team:cleanup-component';
  const configPath = path.join(dir, 'config.json');
  write(configPath, config);
  const statePath = workflowState(dir);
  init(statePath, configPath);
  assert.equal(manager.nextAction(statePath).level, 'L2');
  manager.recordResult(statePath, passResult(statePath, 'L2'));

  const passed = read(statePath).levels.L2;
  assert.equal(passed.status, 'passed');
  assert.equal(passed.phase, 'finally');
  assert.ok(passed.promotion.verdictProof.path);
  const action = manager.nextAction(statePath);
  assert.equal(action.hook, 'finally-L2');
  assert.equal(action.skill, 'team:cleanup-component');
  assert.equal(action.inputs.passFragments, passed.promotion.evidence.path);
  assert.equal(action.inputs.verdictProof, passed.promotion.verdictProof.path);
  assert.equal(manager.nextAction(statePath).actionId, action.actionId);

  write(action.resultPath, {
    workflowRunId: action.workflowRunId, level: action.level, runId: action.runId, round: action.round,
    actionId: action.actionId, outcome: 'completed', sourceIdentity: 'source:invalid-finally', checksPassed: false,
  });
  const beforeInvalid = fs.readFileSync(statePath, 'utf8');
  assert.throws(() => manager.recordExtensionResult(statePath, action.resultPath), /completed finally requires/);
  assert.equal(fs.readFileSync(statePath, 'utf8'), beforeInvalid);
  write(action.resultPath, {
    workflowRunId: action.workflowRunId, level: action.level, runId: action.runId, round: action.round,
    actionId: action.actionId, outcome: 'completed', sourceIdentity: 'source:finally-L2', checksPassed: true,
  });
  manager.recordExtensionResult(statePath, action.resultPath);
  manager.recordExtensionResult(statePath, action.resultPath);
  const next = manager.nextAction(statePath);
  assert.equal(next.action, 'complete');
  const finalized = read(statePath);
  assert.equal(finalized.levels.L2.status, 'passed');
  assert.equal(finalized.levels.L2.phase, 'complete');
  assert.equal(finalized.levels.L2.finalization.status, 'completed');
});

test('finally still runs when PASS consumes the last global round', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  config.maxTotalRounds = 1;
  config.extensions['finally-L2'] = 'team:last-round-cleanup';
  const configPath = path.join(dir, 'config.json');
  write(configPath, config);
  const statePath = workflowState(dir);
  init(statePath, configPath);
  manager.nextAction(statePath);
  manager.recordResult(statePath, passResult(statePath, 'L2'));
  const action = manager.nextAction(statePath);
  assert.equal(action.hook, 'finally-L2');
  assert.equal(read(statePath).totalRounds, 1);
});

test('finally is never dispatched for a non-PASS verdict', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  config.extensions['finally-L2'] = 'team:must-not-run';
  const configPath = path.join(dir, 'config.json');
  write(configPath, config);
  const statePath = workflowState(dir);
  init(statePath, configPath);
  const action = manager.nextAction(statePath);
  const state = read(statePath);
  const resultPath = action.resultPath;
  write(resultPath, {
    workflowRunId: state.workflowRunId, level: 'L2', runId: state.levels.L2.runId, round: 1,
    verdictExitCode: 3, sourceIdentity: state.sourceIdentity, identity: state.levels.L2.expectedIdentity,
    progressDigest: 'no-verdict-before-finally',
  });
  manager.recordResult(statePath, resultPath);
  const stopped = manager.nextAction(statePath);
  assert.equal(stopped.action, 'stop');
  assert.equal(read(statePath).levels.L2.finalization, null);
});

test('finally owns its interruption and resume without rerunning the passed Level', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  config.extensions['finally-L2'] = 'team:self-healing-cleanup';
  const configPath = path.join(dir, 'config.json');
  write(configPath, config);
  const statePath = workflowState(dir);
  init(statePath, configPath);
  manager.nextAction(statePath);
  manager.recordResult(statePath, passResult(statePath, 'L2'));
  const promotion = read(statePath).levels.L2.promotion;
  const action = manager.nextAction(statePath);
  write(action.resultPath, {
    workflowRunId: action.workflowRunId, level: action.level, runId: action.runId, round: action.round,
    actionId: action.actionId, outcome: 'technical_failed', sourceIdentity: 'source:partial-cleanup', checksPassed: false,
  });
  manager.recordExtensionResult(statePath, action.resultPath);
  manager.recordExtensionResult(statePath, action.resultPath);
  const interrupted = read(statePath);
  assert.equal(interrupted.status, 'technical_failed');
  assert.equal(interrupted.levels.L2.status, 'passed');
  assert.equal(interrupted.levels.L2.attempt, 1);
  assert.deepEqual(interrupted.levels.L2.promotion, promotion);

  const environmentPath = path.join(read(statePath).runRoot, 'environment-proof.json');
  write(environmentPath, { ok: true, digest: 'env:finally-ready' });
  manager.resume(statePath, 'source:partial-cleanup', environmentPath);
  const resumed = read(statePath);
  assert.equal(resumed.levels.L2.status, 'passed');
  assert.equal(resumed.levels.L2.attempt, 1);
  assert.deepEqual(resumed.levels.L2.promotion, promotion);
  const retry = manager.nextAction(statePath);
  assert.equal(retry.hook, 'finally-L2');
  assert.equal(retry.actionId, action.actionId);
  assert.equal(retry.inputs.sourceIdentity, 'source:partial-cleanup');
  write(retry.resultPath, {
    workflowRunId: retry.workflowRunId, level: retry.level, runId: retry.runId, round: retry.round,
    actionId: retry.actionId, outcome: 'completed', sourceIdentity: 'source:cleanup-complete', checksPassed: true,
  });
  manager.recordExtensionResult(statePath, retry.resultPath);
  assert.equal(manager.nextAction(statePath).action, 'complete');
});

test('a later finally source transition reaches earlier passed Levels through gate-first arbitration', () => {
  const dir = tempDir();
  const passScript = '#!/bin/sh\nprintf \'%s\\n\' \'{"checker":"unit-tests-example","pass":true,"findings":[]}\'\n';
  const { statePath } = initWithL1GateScript(dir, passScript, (config) => {
    config.extensions['finally-L2'] = 'team:finalize-integration';
  });
  manager.nextAction(statePath);
  manager.recordResult(statePath, passResult(statePath, 'L1'));
  manager.nextAction(statePath);
  manager.recordResult(statePath, passResult(statePath, 'L2'));
  const action = manager.nextAction(statePath);
  write(action.resultPath, {
    workflowRunId: action.workflowRunId, level: action.level, runId: action.runId, round: action.round,
    actionId: action.actionId, outcome: 'completed', sourceIdentity: 'source:after-finally', checksPassed: true,
  });
  manager.recordExtensionResult(statePath, action.resultPath);
  // finally 不再盲刷兄弟 acceptedSource；L1 gate 在 after-finally 上通过 -> 保留 promotion 并接受新 source。
  assert.equal(manager.nextAction(statePath).action, 'complete');
  const state = read(statePath);
  assert.equal(state.levels.L1.status, 'passed');
  assert.equal(state.levels.L1.attempt, 1);
  assert.equal(state.levels.L1.acceptedSourceIdentity, 'source:after-finally');
  assert.equal(state.levels.L2.acceptedSourceIdentity, 'source:after-finally');
  assert.equal(state.identityTransitions.length, 1);
});

test('pre runs every round, post runs only after RETRY, and analysis reaches the next round', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  config.extensions['pre-L2'] = 'team:before-component';
  config.extensions['post-L2'] = 'team:analyze-component';
  const configPath = path.join(dir, 'config.json');
  write(configPath, config);
  const statePath = workflowState(dir);
  init(statePath, configPath);
  const pre1 = manager.nextAction(statePath);
  assert.equal(pre1.hook, 'pre-L2');
  assert.equal(pre1.round, 1);
  assert.equal(manager.nextAction(statePath).actionId, pre1.actionId);
  manager.extensionComplete(statePath, 'pre-L2', pre1.actionId);
  const run1 = manager.nextAction(statePath);
  assert.equal(run1.action, 'run_level');
  assert.equal(run1.execute.taskType, 'testing');
  assert.deepEqual(run1.execute.skills, ['cospowers-tdd-loop:auto-test']);
  assert.equal(run1.execute.framework, 'auto');
  const fragments1 = run1.fragmentsPath;
  write(path.join(fragments1, 'round-1', 'functional-tests.json'), { checker: 'functional-tests', pass: false });
  const retryPath = run1.resultPath;
  const state1 = read(statePath);
  write(retryPath, {
    workflowRunId: state1.workflowRunId, level: 'L2', runId: state1.levels.L2.runId, round: 1,
    verdictExitCode: 1, sourceIdentity: state1.sourceIdentity, identity: state1.levels.L2.expectedIdentity,
    progressDigest: 'component:red', fragmentsPath: fragments1,
  });
  manager.recordResult(statePath, retryPath);
  const post1 = manager.nextAction(statePath);
  assert.equal(post1.hook, 'post-L2');
  assert.equal(post1.round, 1);
  fs.mkdirSync(path.dirname(post1.analysisOutputPath), { recursive: true });
  fs.writeFileSync(post1.analysisOutputPath, 'focus on the component boundary\n');
  write(post1.resultPath, {
    workflowRunId: post1.workflowRunId, level: post1.level, runId: post1.runId, round: post1.round,
    actionId: post1.actionId, outcome: 'completed', analysisPath: post1.analysisOutputPath,
  });
  manager.extensionComplete(statePath, 'post-L2', post1.actionId, null, post1.resultPath);
  const pre2 = manager.nextAction(statePath);
  assert.equal(pre2.hook, 'pre-L2');
  assert.equal(pre2.round, 2);
  assert.equal(pre2.inputs.previousFragments, path.resolve(fragments1));
  assert.equal(pre2.inputs.previousAnalysis, path.resolve(post1.analysisOutputPath));
  manager.extensionComplete(statePath, 'pre-L2', pre2.actionId);
  const run2 = manager.nextAction(statePath);
  assert.equal(run2.round, 2);
  assert.equal(run2.inputs.previousAnalysis, path.resolve(post1.analysisOutputPath));
  assert.equal(run2.execute.taskType, 'testing');
  assert.deepEqual(run2.execute.plan, [{ type: 'coding' }], 'round-2 fix round still carries the previous post analysis');
  manager.recordResult(statePath, passResult(statePath, 'L2'));
  assert.equal(manager.nextAction(statePath).action, 'complete');
});

test('retryTaskType=coding makes later L2 rounds coding+testing fix rounds; retryTaskType=testing keeps pure re-test rounds', () => {
  // 默认 retry=coding：无 Post 时 round2 仍是 terminal testing，但带前置 coding 修复步（plan），round 只 +1。
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  config.extensions['post-L2'] = null;
  const configPath = path.join(dir, 'config.json');
  write(configPath, config);
  const statePath = workflowState(dir);
  init(statePath, configPath);
  const first = manager.nextAction(statePath);
  assert.equal(first.execute.taskType, 'testing');
  assert.deepEqual(first.execute.skills, ['cospowers-tdd-loop:auto-test']);
  assert.equal(first.execute.framework, 'auto');
  assert.equal(first.execute.plan, undefined);
  const fragments = first.fragmentsPath;
  write(path.join(fragments, 'round-1', 'functional-tests.json'), { checker: 'functional-tests', pass: false });
  const state = read(statePath);
  const resultPath = first.resultPath;
  write(resultPath, {
    workflowRunId: state.workflowRunId, level: 'L2', runId: state.levels.L2.runId, round: 1,
    verdictExitCode: 1, sourceIdentity: state.sourceIdentity, identity: state.levels.L2.expectedIdentity,
    progressDigest: 'component:red', fragmentsPath: fragments,
  });
  manager.recordResult(statePath, resultPath);
  const second = manager.nextAction(statePath);
  assert.equal(second.round, 2);
  assert.equal(second.execute.taskType, 'testing');
  assert.deepEqual(second.execute.plan, [{ type: 'coding' }], 'retryTaskType=coding retries as one coding+testing fix round');

  // retry=testing：round2 是纯重测轮（不改码），execute 不带 coding plan。
  const rerunDir = tempDir();
  const rerunConfig = baseConfig();
  rerunConfig.levels = ['L2'];
  rerunConfig.levelInputs.L2.execute = { initialTaskType: 'testing', retryTaskType: 'testing' };
  rerunConfig.extensions['post-L2'] = null;
  const rerunPath = workflowState(rerunDir);
  init(rerunPath, rerunConfig);
  const r1 = manager.nextAction(rerunPath);
  assert.equal(r1.execute.taskType, 'testing');
  write(path.join(r1.fragmentsPath, 'round-1', 'functional-tests.json'), { checker: 'functional-tests', pass: false });
  const s1 = read(rerunPath);
  write(r1.resultPath, {
    workflowRunId: s1.workflowRunId, level: 'L2', runId: s1.levels.L2.runId, round: 1,
    verdictExitCode: 1, sourceIdentity: s1.sourceIdentity, identity: s1.levels.L2.expectedIdentity,
    progressDigest: 'component:red', fragmentsPath: r1.fragmentsPath,
  });
  manager.recordResult(rerunPath, r1.resultPath);
  const r2 = manager.nextAction(rerunPath);
  assert.equal(r2.round, 2);
  assert.equal(r2.execute.taskType, 'testing');
  assert.equal(r2.execute.plan, undefined, 'retryTaskType=testing only re-runs testing without a coding step');
});

test('run_level testing uses test-Lx skills and falls back to auto-test when unset', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  config.extensions['test-L2'] = ['team:alpha-test', 'team:beta-test'];
  const statePath = workflowState(dir);
  init(statePath, config);
  const action = manager.nextAction(statePath);
  assert.equal(action.action, 'run_level');
  assert.equal(action.execute.taskType, 'testing');
  assert.deepEqual(action.execute.skills, ['team:alpha-test', 'team:beta-test']);

  const fallbackDir = tempDir();
  const fallbackConfig = baseConfig();
  fallbackConfig.levels = ['L2'];
  delete fallbackConfig.extensions['test-L2'];
  const fallbackState = workflowState(fallbackDir);
  init(fallbackState, fallbackConfig);
  const fallbackAction = manager.nextAction(fallbackState);
  assert.equal(fallbackAction.execute.taskType, 'testing');
  assert.deepEqual(fallbackAction.execute.skills, ['cospowers-tdd-loop:auto-test']);
});

test('run_level testing carries the frozen testConfig on the action when bound', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  const statePath = workflowState(dir);
  init(statePath, config);
  const action = manager.nextAction(statePath);
  assert.equal(action.action, 'run_level');
  assert.equal(action.execute.taskType, 'testing');
  assert.equal(action.execute.framework, 'auto');
  assert.equal(action.execute.testConfig, manager.projectLayout(dir, 'workflow-fixture').autoTestConfigPath);
  assert.ok(path.isAbsolute(action.execute.testConfig));
});

test('Post result without nextExecute is accepted because Post only analyses', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  config.extensions['post-L2'] = 'team:analyze-component';
  const configPath = path.join(dir, 'config.json');
  write(configPath, config);
  const statePath = workflowState(dir);
  init(statePath, configPath);
  const run = manager.nextAction(statePath);
  const fragments = run.fragmentsPath;
  write(path.join(fragments, 'round-1', 'functional-tests.json'), { checker: 'functional-tests', pass: false });
  const state = read(statePath);
  const resultPath = run.resultPath;
  write(resultPath, {
    workflowRunId: state.workflowRunId, level: 'L2', runId: state.levels.L2.runId, round: 1,
    verdictExitCode: 1, sourceIdentity: state.sourceIdentity, identity: state.levels.L2.expectedIdentity,
    progressDigest: 'component:red', fragmentsPath: fragments,
  });
  manager.recordResult(statePath, resultPath);
  const post = manager.nextAction(statePath);
  fs.mkdirSync(path.dirname(post.analysisOutputPath), { recursive: true });
  fs.writeFileSync(post.analysisOutputPath, 'analysis\n');
  write(post.resultPath, {
    workflowRunId: post.workflowRunId, level: post.level, runId: post.runId, round: post.round,
    actionId: post.actionId, outcome: 'completed', analysisPath: post.analysisOutputPath,
  });
  manager.extensionComplete(statePath, post.hook, post.actionId, null, post.resultPath);
  const next = manager.nextAction(statePath);
  assert.equal(next.action, 'run_level');
  assert.equal(next.round, 2);
  assert.equal(next.execute.taskType, 'testing', 'next round plan is policy-derived, not chosen by Post');
  assert.deepEqual(next.execute.plan, [{ type: 'coding' }]);
  assert.equal(next.inputs.previousAnalysis, path.resolve(post.analysisOutputPath));
});

test('validateConfig rejects L2 initialTaskType=coding because the first L2 round is a pure testing probe', () => {
  const config = baseConfig();
  config.levels = ['L2'];
  config.levelInputs.L2.execute = { initialTaskType: 'coding', retryTaskType: 'coding' };
  assert.throws(() => manager.validateConfig(config), /L2 execute.initialTaskType must be testing/);
});

test('init is idempotent and derives every max round from its gate', () => {
  const dir = tempDir();
  const statePath = workflowState(dir);
  const first = init(statePath);
  const second = init(statePath);
  assert.equal(first.workflowRunId, second.workflowRunId);
  assert.deepEqual(first.selectedLevels, ['L1', 'L2']);
  for (const level of first.selectedLevels) assert.equal(first.levels[level].maxRounds, 3);
  assert.throws(() => init(statePath, baseConfig(), 'source:v2'), /sourceIdentity differs.*resume/);
});

test('legacy state without an explicit Execute policy fails closed', () => {
  const dir = tempDir();
  const statePath = workflowState(dir);
  init(statePath);
  const legacy = read(statePath);
  delete legacy.levels.L1.executePolicy;
  delete legacy.levels.L1.currentExecuteTaskType;
  write(statePath, legacy);
  assert.throws(() => init(statePath), /state predates the explicit Execute policy/);
});

test('dry-run fixture advances L1-L2 only through valid PEV proofs', () => {
  const dir = tempDir();
  const statePath = workflowState(dir);
  init(statePath);
  for (const level of ['L1', 'L2']) {
    const action = manager.nextAction(statePath);
    assert.equal(action.action, 'run_level');
    assert.equal(action.level, level);
    assert.equal(action.execute.taskType, level === 'L1' ? 'coding' : 'testing');
    if (level !== 'L1') {
      assert.deepEqual(action.execute.skills, ['cospowers-tdd-loop:auto-test']);
      assert.equal(action.execute.framework, 'auto');
    }
    manager.recordResult(statePath, passResult(statePath, level));
  }
  assert.deepEqual(manager.nextAction(statePath), { action: 'complete', workflowRunId: 'workflow-fixture', status: 'completed' });
  const state = read(statePath);
  assert.equal(state.status, 'completed');
  for (const level of state.selectedLevels) {
    assert.equal(state.levels[level].status, 'passed');
    assert.equal(state.levels[level].promotion.sourceIdentity, state.sourceIdentity);
  }
});

test('claimed PASS without a valid proof fails closed and does not mutate state', () => {
  const dir = tempDir();
  const statePath = workflowState(dir);
  init(statePath);
  manager.nextAction(statePath);
  const before = fs.readFileSync(statePath, 'utf8');
  const resultPath = passResult(statePath, 'L1');
  const result = read(resultPath);
  result.verdictProofPath = path.join(read(statePath).activeAction.artifactRoot, 'missing-proof.json');
  write(resultPath, result);
  assert.throws(() => manager.recordResult(statePath, resultPath), /verdictProofPath does not match/);
  assert.equal(fs.readFileSync(statePath, 'utf8'), before);
});

test('EXHAUSTED interrupts the workflow and blocks all later levels', () => {
  const dir = tempDir();
  const statePath = workflowState(dir);
  init(statePath);
  const action = manager.nextAction(statePath);
  const state = read(statePath);
  const item = state.levels.L1;
  const resultPath = action.resultPath;
  const fragmentsPath = action.fragmentsPath;
  write(resultPath, {
    workflowRunId: state.workflowRunId, level: 'L1', runId: item.runId, round: item.round,
    verdictExitCode: 2, sourceIdentity: state.sourceIdentity, identity: item.expectedIdentity,
    progressDigest: 'still-red', fragmentsPath,
  });
  write(path.join(fragmentsPath, 'round-1', 'unit-tests.json'), { checker: 'unit-tests', pass: false });
  manager.recordResult(statePath, resultPath);
  const stopped = manager.nextAction(statePath);
  assert.equal(stopped.action, 'stop');
  assert.equal(stopped.status, 'waiting_user');
  assert.equal(stopped.interruption.reason, 'exhausted');
  assert.equal(read(statePath).levels.L2.status, 'pending');
});

test('repeated RETRY trips stagnation detection before unbounded looping', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L1'];
  config.maxTotalRounds = 20;
  const configPath = path.join(dir, 'config.json');
  write(configPath, config);
  const statePath = workflowState(dir);
  init(statePath, configPath);
  const initialized = read(statePath);
  initialized.levels.L1.maxRounds = 10;
  write(statePath, initialized);
  let action = manager.nextAction(statePath);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const state = read(statePath);
    const item = state.levels.L1;
    const resultPath = action.resultPath;
    const fragmentsPath = action.fragmentsPath;
    write(resultPath, {
      workflowRunId: state.workflowRunId, level: 'L1', runId: item.runId, round: item.round,
      verdictExitCode: 1, sourceIdentity: state.sourceIdentity, identity: item.expectedIdentity,
      progressDigest: 'unchanged-failures', fragmentsPath,
    });
    write(path.join(fragmentsPath, `round-${item.round}`, 'unit-tests.json'), { checker: 'unit-tests', pass: false });
    manager.recordResult(statePath, resultPath);
    if (attempt < 2) {
      assert.equal(read(statePath).status, 'running');
      action = manager.nextAction(statePath);
      assert.equal(action.action, 'run_level');
    }
  }
  assert.equal(read(statePath).interruption.reason, 'stalled');
});

test('explicit resume preserves workflow id, creates a new attempt, and revalidates environment', () => {
  const dir = tempDir();
  const statePath = workflowState(dir);
  init(statePath);
  const action = manager.nextAction(statePath);
  const state = read(statePath);
  const resultPath = action.resultPath;
  write(resultPath, {
    workflowRunId: state.workflowRunId, level: 'L1', runId: state.levels.L1.runId, round: 1,
    verdictExitCode: 3, sourceIdentity: state.sourceIdentity, identity: state.levels.L1.expectedIdentity, progressDigest: 'missing-checker',
  });
  manager.recordResult(statePath, resultPath);
  const environmentPath = path.join(read(statePath).runRoot, 'environment-proof.json');
  assert.throws(() => manager.resume(statePath, 'source:v1', environmentPath), /cannot read JSON/);
  write(environmentPath, { ok: true, digest: 'env:ready' });
  const resumed = manager.resume(statePath, 'source:v2', environmentPath);
  assert.equal(resumed.workflowRunId, 'workflow-fixture');
  assert.equal(resumed.levels.L1.attempt, 2);
  assert.equal(resumed.levels.L1.round, 0);
  assert.equal(resumed.status, 'running');
  assert.equal(manager.nextAction(statePath).round, 1);
});

function initWithL1GateScript(dir, script, mutateConfig = null) {
  const layout = manager.projectLayout(dir, 'workflow-fixture');
  const config = baseConfig(); // levels L1,L2; finally-* null
  if (mutateConfig) mutateConfig(config);
  const checkerRoot = layout.checkerRoot;
  fs.cpSync(path.join(ROOT, 'stages', 'verifiers'), path.join(checkerRoot, 'verifiers'), { recursive: true });
  const testConfig = layout.autoTestConfigPath;
  config.checkerRoots = [checkerRoot];
  for (const level of config.levels) {
    const input = config.levelInputs[level];
    const sourceGate = path.isAbsolute(input.gate) ? input.gate : path.join(ROOT, input.gate);
    const gatePath = path.join(layout.gatesRoot, level, 'gate.json');
    write(gatePath, read(sourceGate));
    input.gate = gatePath;
    if (input.execute.initialTaskType === 'testing' || input.execute.retryTaskType === 'testing') {
      input.execute.framework = 'auto';
      input.execute.testConfig = testConfig;
    }
  }
  fs.mkdirSync(path.dirname(testConfig), { recursive: true });
  fs.writeFileSync(testConfig, 'framework: auto\n', 'utf8');
  const checkerPath = path.join(checkerRoot, 'verifiers', 'unit-tests-example.sh');
  if (script) fs.writeFileSync(checkerPath, script, { mode: 0o755 });
  write(layout.configPath, config);
  write(layout.tasksPath, freezeFixtureTasks());
  write(layout.initReceiptPath, {
    status: 'initialized', projectRoot: dir, config: layout.configPath, tasks: layout.tasksPath,
    testConfig, requiresTasks: false,
  });
  const statePath = workflowState(dir);
  manager.initState({
    statePath, configPath: layout.configPath, tasksPath: layout.tasksPath,
    projectRoot: dir, pluginRoot: ROOT, workflowRunId: 'workflow-fixture', sourceIdentity: 'source:v1',
  });
  return { statePath, projectRoot: dir, checkerPath };
}

test('gate-first sibling arbitration: L1 gate passes on the new source so L1 keeps its promotion', () => {
  const dir = tempDir();
  const gateScript = '#!/bin/sh\nif [ -f "$1/unit-pass" ]; then printf \'%s\\n\' \'{"checker":"unit-tests-example","pass":true,"findings":[]}\'; else printf \'%s\\n\' \'{"checker":"unit-tests-example","pass":false,"findings":["regression"]}\'; fi\n';
  const { statePath, projectRoot } = initWithL1GateScript(dir, gateScript);
  manager.nextAction(statePath);
  manager.recordResult(statePath, passResult(statePath, 'L1', 'source:v1'));
  manager.nextAction(statePath);
  manager.recordResult(statePath, passResult(statePath, 'L2', 'source:v2'));
  const state = read(statePath);
  assert.equal(state.sourceIdentity, 'source:v2');
  assert.equal(state.levels.L1.status, 'passed');
  fs.writeFileSync(path.join(projectRoot, 'unit-pass'), 'x', 'utf8');
  const next = manager.nextAction(statePath);
  assert.equal(next.action, 'complete', 'L1 frozen unit-tests gate passes on the new source => L1 keeps its promotion, no rerun');
  const done = read(statePath);
  assert.equal(done.levels.L1.status, 'passed');
  assert.equal(done.levels.L1.attempt, 1);
  assert.equal(done.levels.L1.acceptedSourceIdentity, 'source:v2');
});

test('gate-first sibling arbitration: L1 gate fails on the new source so L1 is reset and re-runs', () => {
  const dir = tempDir();
  const gateScript = '#!/bin/sh\nprintf \'%s\\n\' \'{"checker":"unit-tests-example","pass":false,"findings":["regression"]}\'\n';
  const { statePath } = initWithL1GateScript(dir, gateScript);
  manager.nextAction(statePath);
  manager.recordResult(statePath, passResult(statePath, 'L1', 'source:v1'));
  manager.nextAction(statePath);
  manager.recordResult(statePath, passResult(statePath, 'L2', 'source:v2'));
  const action = manager.nextAction(statePath);
  assert.equal(action.action, 'run_level');
  assert.equal(action.level, 'L1');
  assert.equal(action.runId, 'workflow-fixture:L1:attempt-2', 'L1 aggregate gate failed on the new source => reset and rerun L1');
});

test('gate-first sibling arbitration: unrunnable sibling gate conservatively resets the passed sibling', () => {
  const dir = tempDir();
  const gateScript = '#!/bin/sh\nprintf \'%s\\n\' \'{"checker":"unit-tests-example","pass":true,"findings":[]}\'\n';
  const { statePath, checkerPath } = initWithL1GateScript(dir, gateScript);
  manager.nextAction(statePath);
  manager.recordResult(statePath, passResult(statePath, 'L1', 'source:v1'));
  manager.nextAction(statePath);
  manager.recordResult(statePath, passResult(statePath, 'L2', 'source:v2'));
  fs.rmSync(checkerPath);
  const action = manager.nextAction(statePath);
  assert.equal(action.action, 'run_level');
  assert.equal(action.level, 'L1');
  assert.equal(action.runId, 'workflow-fixture:L1:attempt-2', 'no runnable sibling gate => conservative reset (fail-closed)');
});

test('L1 task manager respects topology and completes after all tasks pass and the frozen checker gate', () => {
  const dir = tempDir();
  const { statePath } = initL1(dir);
  let action = l1.next(statePath);
  assert.deepEqual(action.tasks.map((task) => task.taskId), ['TASK-001']);
  for (const taskId of ['TASK-001']) recordL1Pass(statePath, taskId);
  action = l1.next(statePath);
  assert.deepEqual(action.tasks.map((task) => task.taskId), ['TASK-002', 'TASK-003']);
  for (const taskId of ['TASK-002', 'TASK-003']) recordL1Pass(statePath, taskId);
  const completed = l1.next(statePath);
  assert.equal(completed.action, 'complete');
  assert.equal(completed.status, 'completed');
  const state = read(statePath);
  assert.equal(state.status, 'completed');
  const identity = { tasksDigest: state.tasksDigest, gateDigest: state.gateDigest, checkerDigest: 'sha256:checker' };
  const output = l1.result(statePath, identity);
  assert.equal(output.verdictExitCode, 0);
  assert.equal(output.fragmentsPath, state.fragmentsPath);
  assert.equal(output.verdictProofPath, state.verdictProofPath);
  const gateFragment = path.join(state.fragmentsPath, `round-${state.outerRound}`, `${read(state.gatePath).required[0]}.json`);
  assert.equal(read(gateFragment).pass, true);
  assert.equal(read(gateFragment).command, 'fake unit-tests');
  const completion = read(path.join(state.fragmentsPath, `round-${state.outerRound}`, 'l1-completion.json'));
  assert.equal(completion.tasks.length, 3);
  assert.equal(completion.gate.length, 1);
  assert.equal(read(read(statePath).taskResultsPath).tasks['TASK-003'].status, 'passed');
});

test('L1 noRun is frozen into execute policy, threaded into task envelopes, and still completes', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L1'];
  config.levelInputs.L1.execute.noRun = true;
  const project = materializeProject(dir, config);
  const outerStatePath = workflowState(dir);
  manager.initState({
    statePath: outerStatePath, configPath: project.configPath, tasksPath: project.tasksPath,
    projectRoot: dir, pluginRoot: ROOT, workflowRunId: 'workflow-fixture', sourceIdentity: 'source:v1',
  });
  const outerAction = manager.nextAction(outerStatePath);
  assert.equal(outerAction.action, 'run_level');
  assert.equal(outerAction.level, 'L1');
  assert.deepEqual(outerAction.execute, { taskType: 'coding', noRun: true });

  const gatePath = read(project.configPath).levelInputs.L1.gate;
  const { artifactRoot, pevStatePath: statePath, resultPath, fragmentsPath, verdictProofPath } = outerAction;
  // testScopes.checker 必须能在冻结 manifest 里找到同名 verifier，noRun 也不例外
  const checkersManifestPath = writeL1Checkers(artifactRoot, outerAction.paths.checkers);
  l1.init({
    statePath, artifactRoot, resultPath, fragmentsPath, verdictProofPath,
    tasksPath: project.tasksPath, sourcePath: dir, gatePath,
    workflowRunId: 'workflow-fixture', levelRunId: 'workflow-fixture:L1:attempt-1',
    outerRound: 1, sourceIdentity: 'source:v1', noRun: true, checkersManifestPath,
  });
  const first = l1.next(statePath).tasks[0];
  assert.equal(first.noRun, true);
  driveL1ToComplete(statePath);
  const output = l1.result(statePath, outerAction.identity);
  assert.equal(output.verdictExitCode, 0);
});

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

function driveL1ToComplete(statePath) {
  while (true) {
    const action = l1.next(statePath);
    if (action.action === 'complete') return action;
    assert.equal(action.action, 'run_tasks');
    for (const task of action.tasks) recordL1Pass(statePath, task.taskId);
  }
}

test('L1 result uses outer evidence paths accepted by Level Manager for exit 0 and 2', () => {
  const { statePath, resultPath, outerStatePath, outerAction } = initL1(tempDir());
  driveL1ToComplete(statePath);
  const state = read(statePath);
  const result = l1.result(statePath, outerAction.identity);
  assert.equal(result.verdictExitCode, 0);
  assert.equal(result.fragmentsPath, outerAction.fragmentsPath);
  assert.equal(result.verdictProofPath, outerAction.verdictProofPath);
  const proof = read(result.verdictProofPath);
  assert.equal(proof.runId, state.levelRunId);
  assert.equal(proof.round, state.outerRound);
  assert.equal(proof.stage, 'tdd-L1');
  manager.recordResult(outerStatePath, resultPath);
  const outer = read(outerStatePath);
  assert.equal(outer.levels.L1.status, 'passed');

  const l1b = initL1(tempDir());
  const task = l1.next(l1b.statePath).tasks[0];
  const st = read(l1b.statePath);
  write(path.join(task.fragmentsPath, `round-${task.round}`, 'unit-tests.json'), { checker: 'unit-tests', pass: false });
  write(task.resultPath, {
    workflowRunId: st.workflowRunId, taskId: task.taskId, runId: task.runId, round: task.round,
    verdictExitCode: 2, sourceIdentity: st.sourceIdentity, gateDigest: st.gateDigest,
    fragmentsPath: task.fragmentsPath,
  });
  l1.recordTask(l1b.statePath, task.resultPath);
  const result2 = l1.result(l1b.statePath, l1b.outerAction.identity);
  assert.equal(result2.verdictExitCode, 2);
  assert.equal(result2.fragmentsPath, l1b.outerAction.fragmentsPath);
  assert.equal(fs.existsSync(path.join(l1b.outerAction.fragmentsPath, 'interruption-evidence.json')), true);
  manager.recordResult(l1b.outerStatePath, l1b.resultPath);
  assert.equal(read(l1b.outerStatePath).status, 'waiting_user');
});

test('L1 task exhaustion interrupts immediately before dependent tasks start', () => {
  const dir = tempDir();
  const { statePath } = initL1(dir);
  const action = l1.next(statePath).tasks[0];
  const state = read(statePath);
  const task = state.tasks['TASK-001'];
  const resultPath = action.resultPath;
  write(resultPath, {
    workflowRunId: state.workflowRunId, taskId: task.id, runId: task.runId, round: task.round,
    verdictExitCode: 2, sourceIdentity: state.sourceIdentity, gateDigest: state.gateDigest,
    fragmentsPath: action.fragmentsPath,
  });
  write(path.join(action.fragmentsPath, `round-${action.round}`, 'unit-tests.json'), { checker: 'unit-tests', pass: false });
  l1.recordTask(statePath, resultPath);
  l1.recordTask(statePath, resultPath);
  assert.equal(l1.next(statePath).action, 'stop');
  assert.equal(read(statePath).tasks['TASK-002'].status, 'pending');
});

test('explicit abort is terminal and never becomes completed', () => {
  const dir = tempDir();
  const statePath = workflowState(dir);
  init(statePath);
  const aborted = manager.abort(statePath);
  assert.equal(aborted.status, 'aborted');
  assert.equal(manager.nextAction(statePath).status, 'aborted');
  assert.equal(manager.abort(statePath).status, 'aborted');
});

test('PEV missing-fragment fault injection returns NO_VERDICT', () => {
  const dir = tempDir();
  const statePath = path.join(dir, 'pev-state.json');
  write(statePath, { protocolVersion: '3.0', stage: 'tdd-L1', runId: 'fault-run', status: 'running', currentPhase: 'verify', round: 1, max_rounds: 3, replan_count: 0, max_replans: 0 });
  const result = spawnSync(process.execPath, [path.join(ROOT, 'framework', 'bin', 'pev'), 'verdict',
    '--gate', path.join(ROOT, 'stages', 'levels', 'L1', 'gate.json'),
    '--fragments-dir', path.join(dir, 'fragments'), '--state', statePath], { encoding: 'utf8' });
  assert.equal(result.status, 3);
  assert.match(result.stderr, /NO_VERDICT/);
});

test('level-manager CLI is callable with machine-readable output', () => {
  const dir = tempDir();
  const statePath = workflowState(dir, 'cli-workflow');
  const config = baseConfig();
  config.levels = ['L2'];
  const project = materializeProject(dir, config, { runId: 'cli-workflow' });
  const initResult = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'level_manager.js'), 'init',
    '--state', statePath, '--config', project.configPath, '--tasks', project.tasksPath, '--plugin-root', ROOT,
    '--project-root', dir,
    '--workflow-run-id', 'cli-workflow', '--source-identity', 'source:cli'], { encoding: 'utf8' });
  assert.equal(initResult.status, 0, initResult.stderr);
  assert.equal(JSON.parse(initResult.stdout).selectedLevels[0], 'L2');
  const nextResult = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'level_manager.js'), 'next', '--state', statePath], { encoding: 'utf8' });
  assert.equal(nextResult.status, 0, nextResult.stderr);
  assert.equal(JSON.parse(nextResult.stdout).level, 'L2');
});

test('record accepts only the currently issued level action', () => {
  const dir = tempDir();
  const statePath = workflowState(dir);
  init(statePath);
  const issued = manager.nextAction(statePath);
  assert.equal(issued.level, 'L1');
  const state = read(statePath);
  const resultPath = path.join(issued.artifactRoot, 'out-of-order.json');
  write(resultPath, {
    workflowRunId: state.workflowRunId, level: 'L2', runId: state.levels.L2.runId, round: 1,
    verdictExitCode: 3, sourceIdentity: state.sourceIdentity, identity: state.levels.L2.expectedIdentity,
    progressDigest: 'out-of-order',
  });
  const before = fs.readFileSync(statePath, 'utf8');
  assert.throws(() => manager.recordResult(statePath, resultPath), /result path does not match/);
  assert.equal(fs.readFileSync(statePath, 'utf8'), before);
  assert.equal(manager.nextAction(statePath).actionId, issued.actionId);
});

test('checker assets participate in gate identity', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L2'];
  const project = materializeProject(dir, config, { copyCheckers: false, runId: 'checker-unresolved' });
  const runUnresolved = manager.projectLayout(dir, 'checker-unresolved');
  const runFirst = materializeAdditionalRun(dir, project, 'checker-first');
  const runSecond = materializeAdditionalRun(dir, project, 'checker-second');
  assert.throws(() => manager.initState({
    statePath: workflowState(dir, 'checker-unresolved'), configPath: project.configPath, tasksPath: runUnresolved.tasksPath,
    projectRoot: dir, pluginRoot: ROOT,
    workflowRunId: 'checker-unresolved', sourceIdentity: 'source:v1',
  }), /required checker unresolved/);
  const checkerPath = path.join(project.checkerRoot, 'verifiers', 'functional-tests-example.sh');
  fs.mkdirSync(path.dirname(checkerPath), { recursive: true });
  fs.writeFileSync(checkerPath, '#!/bin/sh\nprintf "v1"\n');
  const first = manager.initState({
    statePath: workflowState(dir, 'checker-first'), configPath: project.configPath, tasksPath: runFirst.tasksPath,
    projectRoot: dir, pluginRoot: ROOT,
    workflowRunId: 'checker-first', sourceIdentity: 'source:v1',
  });
  fs.writeFileSync(checkerPath, '#!/bin/sh\nprintf "v2"\n');
  const second = manager.initState({
    statePath: workflowState(dir, 'checker-second'), configPath: project.configPath, tasksPath: runSecond.tasksPath,
    projectRoot: dir, pluginRoot: ROOT,
    workflowRunId: 'checker-second', sourceIdentity: 'source:v1',
  });
  assert.notEqual(first.levels.L2.expectedIdentity.checkerDigest, second.levels.L2.expectedIdentity.checkerDigest);
});

test('new and rewritten skills keep concise frontmatter and stay below 300 lines', () => {
  const expected = {
    'cos-tdd-init': ['name', 'description', 'allowed-tools'],
    'cos-tdd-development': ['name', 'description', 'allowed-tools'],
    'cos-tdd-coding': ['name', 'description', 'user-invocable'],
    'level-manager': ['name', 'description', 'user-invocable'],
    'tdd-loop': ['name', 'description', 'user-invocable'],
  };
  for (const name of Object.keys(expected)) {
    const body = fs.readFileSync(path.join(ROOT, 'skills', name, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
    const frontmatter = body.split('---\n')[1].trim().split('\n').map((line) => line.split(':', 1)[0]);
    assert.deepEqual(frontmatter, expected[name]);
    assert.ok(body.split('\n').length <= 300, `${name} is too long`);
  }
});

// ---- autorun 运行模式注入与 SKILL 契约（design §7.3）----

const AUTORUN_SKILLS = ['cos-tdd-init', 'cos-tdd-development'];
const SYSTEM_REQ_OVERRIDE = path.resolve(ROOT, '..', 'cospowers-system-requirements', 'skills', 'cos-system-requirement', 'scripts', 'read-autorun-override.mjs');
function readSkill(name) { return fs.readFileSync(path.join(ROOT, 'skills', name, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n'); }
// 3.3.6：脚本只有一份，和 level_manager.js 等一起放插件根 scripts/——模型会按其它脚本的位置类推，放 skills/<skill>/scripts/ 曾被猜错路径
const OVERRIDE_SCRIPT = path.join(ROOT, 'scripts', 'read-autorun-override.mjs');
function overrideSection(source) {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((line) => line.includes('"<OVERRIDE>"'));
  const end = lines.findIndex((line) => line.includes('"</OVERRIDE>"'));
  assert.ok(start >= 0 && end > start, 'OVERRIDE section missing');
  return lines.slice(start, end + 1);
}
function runOverride(args, env = {}, cwd = ROOT) {
  const result = spawnSync(process.execPath, [OVERRIDE_SCRIPT, ...args], {
    encoding: 'utf8', cwd, env: { ...process.env, CLAUDE_PROJECT_DIR: '', ...env },
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
function rootLine(stdout) {
  const match = stdout.match(/<RUN_MODE_ROOT>(.*)<\/RUN_MODE_ROOT>/);
  assert.ok(match, `missing <RUN_MODE_ROOT> in:\n${stdout}`);
  return match[1];
}
function sectionOf(body, heading) {
  const lines = body.split('\n');
  const start = lines.findIndex((line) => line.startsWith(heading));
  assert.ok(start >= 0, `heading ${heading} missing`);
  let end = lines.findIndex((line, index) => index > start && /^## /.test(line));
  if (end < 0) end = lines.length;
  return lines.slice(start, end);
}

test('autorun skills carry the injection block, the run-mode section, and a Bash(node *) frontmatter', () => {
  for (const name of AUTORUN_SKILLS) {
    const body = readSkill(name);
    // 宿主预执行只替换 ${CLAUDE_PLUGIN_ROOT}，其它 ${} 展开会让权限检查拒绝整个 Skill 加载，注入行不得带项目根参数
    const expectedCommand = 'node "${CLAUDE_PLUGIN_ROOT}/scripts/read-autorun-override.mjs"';
    assert.ok(body.includes('```!\n' + expectedCommand + '\n```'), `${name} injection block missing`);
    const injectionBlocks = body.match(/```!\n[\s\S]*?\n```/g) || [];
    assert.equal(injectionBlocks.length, 1, `${name} must have exactly one injection block`);
    assert.ok(!injectionBlocks[0].includes('CLAUDE_PROJECT_DIR'), `${name} injection block must not reference CLAUDE_PROJECT_DIR`);
    assert.deepEqual(injectionBlocks[0].match(/\$\{[^}]*\}/g), ['${CLAUDE_PLUGIN_ROOT}'], `${name} injection block may only expand CLAUDE_PLUGIN_ROOT`);
    assert.ok(body.includes('allowed-tools: Bash(node *)'), `${name} allowed-tools missing`);
    // 注入结果已存在时不得重跑；兜底命令必须写出完整路径，不允许"从 Skill 位置定位"这类让模型自己猜的措辞
    assert.ok(body.includes('上方已有 `<RUN_MODE>` 与 `<RUN_MODE_ROOT>` 时直接采用，不再查找、不再重跑该脚本'), `${name} must not rerun the override script`);
    assert.ok(body.includes('唯一的补救是执行 `' + expectedCommand + ' <绝对项目根>`'), `${name} fallback must spell out the plugin-root scripts/ path`);
    assert.ok(!body.includes('从当前已加载 Skill 的绝对路径定位'), `${name} must not ask the model to locate the script by itself`);
    for (const skill of AUTORUN_SKILLS) {
      assert.ok(!body.includes(`skills/${skill}/scripts/read-autorun-override.mjs`), `${name} still points at the old per-skill copy`);
    }
    assert.ok(body.includes('## 运行模式与授权边界'), `${name} run-mode section missing`);
    assert.ok(body.includes('不得默认按 interactive 执行'), `${name} must not default to interactive`);
    assert.ok(body.includes('它不授权 `--force`，不授权自动 resume/abort'), `${name} must not authorize --force/resume/abort`);
    assert.ok(body.includes('run-mode-root-mismatch'), `${name} must block on root mismatch`);
    assert.ok(body.includes('run-mode-unavailable'), `${name} must block when run mode is unavailable`);
    assert.ok(body.includes('confirmation.by=autorun'), `${name} delivery must name the apply confirmation`);
    assert.ok(body.includes('autorun 复用既有 receipt，未产生新的 apply 确认'), `${name} delivery must name the reuse case`);
    // M3：OVERRIDE 规则 3/6 自称高于下文流程，SKILL 必须把 runId/tasks/Level/技能/凭据排除在模拟与替代路径之外
    assert.ok(body.includes('`<OVERRIDE>` 规则 3 的模拟决定与规则 6 的替代路径不适用于 `workflowRunId`、`upstreamTasks`、Level、技能名、framework、凭据：这些只能来自 resolver 输出、调用方显式输入或协议缺省；resolver 输出的 `recovery` 是给用户看的恢复条件，不是本 Skill 可执行的替代路径。'), `${name} must exclude run binding from OVERRIDE rules 3/6`);
  }
});

test('read-autorun-override.mjs lives only at the plugin-root scripts/ and shares the system-requirements OVERRIDE block', () => {
  for (const name of AUTORUN_SKILLS) {
    assert.ok(!fs.existsSync(path.join(ROOT, 'skills', name, 'scripts', 'read-autorun-override.mjs')), `${name} must not keep a per-skill copy`);
  }
  const initSource = fs.readFileSync(OVERRIDE_SCRIPT);
  const ours = overrideSection(initSource.toString('utf8'));
  const theirs = overrideSection(fs.readFileSync(SYSTEM_REQ_OVERRIDE, 'utf8'));
  assert.deepEqual(ours, theirs);
  assert.ok(initSource.toString('utf8').includes('"按下文 interactive 分支执行；需要用户填写或确认的点照常询问。"'));
});

test('read-autorun-override reports interactive/autorun plus a realpath RUN_MODE_ROOT and blocks on corrupt stage-config', () => {
  const raw = fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-autorun-'));
  const real = fs.realpathSync(raw);
  const stageConfig = path.join(raw, '.cospowers', 'stage-config.json');
  const setConfig = (text) => { fs.mkdirSync(path.dirname(stageConfig), { recursive: true }); fs.writeFileSync(stageConfig, text); };

  // 无 stage-config → interactive
  let out = runOverride([raw]);
  assert.ok(out.includes('<RUN_MODE>interactive</RUN_MODE>'), out);
  assert.ok(!out.includes('<OVERRIDE>'));
  assert.equal(rootLine(out), real);

  // autorun:true → autorun + OVERRIDE
  setConfig(JSON.stringify({ autorun: true }));
  out = runOverride([raw]);
  assert.ok(out.includes('<RUN_MODE>autorun</RUN_MODE>'), out);
  assert.ok(out.includes('<OVERRIDE>') && out.includes('</OVERRIDE>'));
  assert.equal(rootLine(out), real);

  // autorun:false 与字段缺失 → interactive
  for (const text of [JSON.stringify({ autorun: false }), JSON.stringify({ other: 1 })]) {
    setConfig(text);
    out = runOverride([raw]);
    assert.ok(out.includes('<RUN_MODE>interactive</RUN_MODE>'), out);
    assert.equal(rootLine(out), real);
  }

  // 三处配置阻塞都带 <RUN_MODE_ROOT>
  for (const text of ['"yes"', '{ not json', '[1,2]', JSON.stringify({ autorun: 'yes' }), JSON.stringify({ autorun: null })]) {
    setConfig(text);
    out = runOverride([raw]);
    assert.ok(out.includes('autorun 配置阻塞'), `${text} should block:\n${out}`);
    assert.ok(!out.includes('<RUN_MODE>'), `${text} must not emit a run mode`);
    assert.equal(rootLine(out), real);
  }
  fs.rmSync(stageConfig);
  fs.rmSync(raw, { recursive: true, force: true });
});

test('read-autorun-override prefers the explicit argv root over CLAUDE_PROJECT_DIR and cwd', () => {
  const wanted = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-autorun-argv-')));
  const wrongEnv = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-autorun-env-')));
  const wrongCwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-autorun-cwd-')));
  write(path.join(wanted, '.cospowers', 'stage-config.json'), { autorun: true });
  write(path.join(wrongEnv, '.cospowers', 'stage-config.json'), { autorun: false });
  fs.writeFileSync(path.join(wrongCwd, '.cospowers'), 'not a dir');

  const out = runOverride([wanted], { CLAUDE_PROJECT_DIR: wrongEnv }, wrongCwd);
  assert.ok(out.includes('<RUN_MODE>autorun</RUN_MODE>'), out);
  assert.equal(rootLine(out), wanted);

  // 空 argv 退到 CLAUDE_PROJECT_DIR
  const viaEnv = runOverride([''], { CLAUDE_PROJECT_DIR: wrongEnv }, wrongCwd);
  assert.ok(viaEnv.includes('<RUN_MODE>interactive</RUN_MODE>'), viaEnv);
  assert.equal(rootLine(viaEnv), wrongEnv);

  // 相对路径不接受
  const relative = spawnSync(process.execPath, [OVERRIDE_SCRIPT, 'relative/root'], { encoding: 'utf8', cwd: wrongCwd, env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
  assert.equal(relative.status, 0);
  assert.ok(relative.stdout.includes('autorun 配置阻塞'));
  assert.ok(!relative.stdout.includes('<RUN_MODE>'));
  for (const dir of [wanted, wrongEnv, wrongCwd]) fs.rmSync(dir, { recursive: true, force: true });
});

test('cos-tdd-init SKILL keeps the interactive fill-in rule and an autorun resolver branch in the same step (A6)', () => {
  const body = readSkill('cos-tdd-init');
  const lines = body.split('\n').map((line) => line.trim());
  const fillIn = lines.filter((line) => line.includes('直接请用户填写'));
  assert.ok(fillIn.length >= 1, '"直接请用户填写" sentence missing');
  for (const line of fillIn) assert.ok(line.startsWith('interactive：'), `expected interactive prefix: ${line}`);
  assert.ok(lines.some((line) => line.startsWith('autorun：') && line.includes('resolve_workflow_run.js') && line.includes('--intent new')));

  const step1 = sectionOf(body, '## 首次执行');
  const fillInIndex = step1.findIndex((line) => line.includes('直接请用户填写'));
  const autorunIndex = step1.findIndex((line) => line.trim().startsWith('autorun：') && line.includes('resolve_workflow_run.js'));
  assert.ok(fillInIndex >= 0 && autorunIndex > fillInIndex, 'autorun branch must follow the interactive branch in the same section');

  assert.ok(body.includes('--confirmed-by autorun --autorun-source'));
  // M4：显式的一半不得与 resolver 的另一半拼接
  assert.ok(body.includes('`workflowRunId` 与 `upstreamTasks` 必须成对。调用方只给其一时：若该 runId 已有合法 receipt，走「再次执行」；否则运行 resolver，其 `recommended.runId` 必须等于调用方 runId（只给 tasks 时则 `recommended.tasks` 的 realpath 必须等于调用方 tasks），否则返回 `blocked`（`explicit-run-mismatch`，恢复：同时显式传 runId 与 tasks），不得把显式的一半与 resolver 的另一半拼在一起。'));
  assert.ok(body.includes('explicit-run-mismatch'));
  assert.ok(body.includes('--levels-from'));
  assert.ok(body.includes('--resolve-reason'));
  assert.ok(body.includes('config-corrupt'));
  assert.ok(body.includes('不得发明技能名、框架或凭据'));
  assert.ok(body.includes('interactive：不得把自动探测当作用户确认，不得在用户明确确认前执行 `apply`。autorun：不得在 plan 成功且 `planDigest` 校验通过前执行 `apply`'));
  assert.ok(/description:.*autorun/.test(body.split('---\n')[1]), 'description must mention autorun');
});

test('cos-tdd-development SKILL resolves runs with resume-or-new and never opens a new run to bypass old state', () => {
  const body = readSkill('cos-tdd-development');
  assert.ok(body.includes('resolve_workflow_run.js --project <root> --intent resume-or-new'));
  assert.ok(body.includes('source_identity.js'));
  assert.ok(body.includes('不得为绕过旧 state 开新 run'));
  assert.ok(body.includes('bound-inflight'));
  assert.ok(body.includes('upstream-latest*'));
  assert.ok(body.includes('autorun 下不索取，resolver 未给出 tasks 即按其 `blocked` 返回'));
  assert.ok(body.includes('interactive 下 `cos-tdd-init` 未得到用户明确确认、或任一模式下 `apply` 失败'));
  assert.ok(body.includes('`waiting_user` 后只接受用户明确的 resume 或 abort。autorun 不覆盖本条。'));
  assert.ok((body.match(/autorun 不覆盖本条/g) || []).length >= 5);
});

test('write_technical_failed converts a vanished run_level agent into a resumable technical_failed', () => {
  const dir = tempDir();
  const statePath = workflowState(dir);
  init(statePath);
  const issued = manager.nextAction(statePath);
  assert.equal(issued.action, 'run_level');
  assert.equal(issued.level, 'L1');
  assert.equal(fs.existsSync(issued.resultPath), false);

  const writeResult = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'write_technical_failed.js'), issued.envelopePath], { encoding: 'utf8' });
  assert.equal(writeResult.status, 0, writeResult.stderr + writeResult.stdout);
  assert.deepEqual(JSON.parse(writeResult.stdout), {
    ok: true, resultPath: issued.resultPath, level: 'L1', round: issued.round, verdictExitCode: 10,
  });

  const expectedProgress = `sha256:${crypto.createHash('sha256').update(`${issued.runId}|L1|${issued.round}|technical_failed`, 'utf8').digest('hex')}`;
  assert.deepEqual(read(issued.resultPath), {
    workflowRunId: 'workflow-fixture', level: 'L1', runId: issued.runId, round: issued.round,
    verdictExitCode: 10, sourceIdentity: issued.sourceIdentity, identity: issued.identity,
    progressDigest: expectedProgress,
  });

  const recorded = manager.recordResult(statePath, issued.resultPath);
  assert.equal(recorded.status, 'technical_failed');
  assert.equal(recorded.interruption.verdictExitCode, 10);
  assert.equal(recorded.activeAction, null);
  assert.deepEqual(manager.nextAction(statePath), {
    action: 'stop', workflowRunId: 'workflow-fixture', status: 'technical_failed', interruption: recorded.interruption,
  });

  const proofPath = path.join(path.dirname(statePath), 'environment-proof.json');
  write(proofPath, { ok: true, digest: 'source:v1' });
  const resumed = manager.resume(statePath, 'source:v1', proofPath);
  assert.equal(resumed.status, 'running');
  assert.equal(manager.nextAction(statePath).action, 'run_level');
});

test('write_technical_failed refuses to overwrite an existing valid level result', () => {
  const dir = tempDir();
  const statePath = workflowState(dir);
  init(statePath);
  const issued = manager.nextAction(statePath);
  write(issued.resultPath, {
    workflowRunId: 'workflow-fixture', level: 'L1', runId: issued.runId, round: issued.round,
    verdictExitCode: 0, sourceIdentity: 'source:v1', identity: issued.identity, progressDigest: 'real-pass',
  });
  const writeResult = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'write_technical_failed.js'), issued.envelopePath], { encoding: 'utf8' });
  assert.equal(writeResult.status, 3);
  const payload = JSON.parse(writeResult.stdout);
  assert.equal(payload.ok, false);
  assert.match(payload.errors.join(' '), /already exists/);
  assert.equal(read(issued.resultPath).verdictExitCode, 0);
});

test('write_technical_failed rejects a non-run_level envelope', () => {
  const dir = tempDir();
  const notRunLevel = path.join(dir, 'not-run-level.json');
  write(notRunLevel, { action: 'invoke_extension', hook: 'finally-L1' });
  const writeResult = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'write_technical_failed.js'), notRunLevel], { encoding: 'utf8' });
  assert.equal(writeResult.status, 3);
  assert.match(JSON.parse(writeResult.stdout).errors.join(' '), /not a run_level action/);
});

