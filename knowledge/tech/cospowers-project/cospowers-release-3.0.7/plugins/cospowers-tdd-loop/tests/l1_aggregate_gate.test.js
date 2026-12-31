'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_CONFIG = path.join(ROOT, 'config', 'tdd-development.json');
const manager = require('../scripts/level_manager');
const { fileDigest } = manager;
const l1 = require('../scripts/l1_task_manager');
const { projectLayout } = require('../scripts/tdd_paths');
const { freezeFixtureTasks, FIXTURE_TASKS } = require('./helpers/freeze_fixture_tasks');
const { attachTaskEvidence } = require('./helpers/l1_gate_evidence');

function tempDir() { return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-l1-gate-'))); }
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
function proofFor(file, runId, round, gateDigest, stage) {
  const proof = { runId, stage, round, gateHash: gateDigest.slice(7) };
  proof.proof = token(proof);
  write(file, proof);
  return file;
}
// frozenTasks 默认是 fixture 的冻结副本（全 none）；测试可传入带其它档位的副本验证分批。
function materializeProject(projectRoot, config, frozenTasks = freezeFixtureTasks()) {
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
  write(layout.tasksPath, frozenTasks);
  write(layout.initReceiptPath, {
    status: 'initialized', projectRoot: layout.projectRoot,
    config: layout.configPath, tasks: layout.tasksPath, testConfig: null, requiresTasks: false,
  });
  return layout;
}
function checkerScript(checkerName, pass, extra = {}, stderrBytes = 0) {
  const payload = JSON.stringify({ checker: checkerName, pass, findings: [], command: 'fake unit-tests', logPath: 'fake.log', ...extra });
  const noise = stderrBytes ? `head -c ${stderrBytes} /dev/zero | tr '\\0' e >&2\n` : '';
  return `#!/bin/sh\n${noise}printf '%s\\n' '${payload}'\n`;
}
// checkerBody=true 写 pass checkerBody；false 保持原 stage 脚本；string 写入自定义体。manifestDigest 可注入错误摘要模拟资产漂移。
// 假 checker 必须写在外层 snapshot 将解析的位置（checkerRoot/verifiers），并让 L1 manifest 与外层
// expectedIdentity 逐字节一致（同一路径/摘要）；否则覆写后的权威 checkerDigest 会与外层失配。
function makeL1({ checkerBody = true, checkerPass = true, checkerStderrBytes = 0, noRun = false, manifestDigest = 'computed', frozenTasks = freezeFixtureTasks() } = {}) {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L1'];
  const layout = materializeProject(dir, config, frozenTasks);
  const gatePath = read(layout.configPath).levelInputs.L1.gate;
  const checkerName = read(gatePath).required[0];
  const checkerPath = path.join(layout.checkerRoot, 'verifiers', `${checkerName}.sh`);
  if (checkerBody === true) {
    fs.writeFileSync(checkerPath, checkerScript(checkerName, checkerPass, {}, checkerStderrBytes), { mode: 0o755 });
  } else if (typeof checkerBody === 'string') {
    fs.writeFileSync(checkerPath, checkerBody, { mode: 0o755 });
  }
  const outerStatePath = manager.projectLayout(dir, 'workflow-fixture').statePath;
  manager.initState({
    statePath: outerStatePath, configPath: layout.configPath,
    tasksPath: layout.tasksPath, projectRoot: dir, pluginRoot: ROOT,
    workflowRunId: 'workflow-fixture', sourceIdentity: 'source:v1',
  });
  const outerAction = manager.nextAction(outerStatePath);
  const { artifactRoot, pevStatePath: statePath, resultPath, fragmentsPath, verdictProofPath } = outerAction;
  const manifest = outerAction.paths.checkers.map((entry) => ({ ...entry }));
  if (manifestDigest !== 'computed') for (const entry of manifest) entry.digest = manifestDigest;
  const checkersManifestPath = path.join(artifactRoot, 'checkers-manifest.json');
  write(checkersManifestPath, manifest);
  l1.init({
    statePath, artifactRoot, resultPath, fragmentsPath, verdictProofPath,
    tasksPath: layout.tasksPath, sourcePath: dir, gatePath,
    workflowRunId: 'workflow-fixture', levelRunId: 'workflow-fixture:L1:attempt-1',
    outerRound: 1, sourceIdentity: 'source:v1', noRun,
    checkersManifestPath,
  });
  return { dir, statePath, outerStatePath, outerAction, resultPath, fragmentsPath, gatePath, layout, checkersManifestPath };
}
function recordL1Pass(statePath, taskId) {
  const state = read(statePath);
  const task = state.tasks[taskId];
  const proofPath = proofFor(task.action.verdictProofPath, task.runId, task.round, state.gateDigest, 'tdd-L1-task');
  write(path.join(task.action.fragmentsPath, `round-${task.round}`, 'unit-tests.json'), { checker: 'unit-tests', pass: true });
  write(task.action.resultPath, {
    workflowRunId: state.workflowRunId, taskId, runId: task.runId, round: task.round,
    verdictExitCode: 0, sourceIdentity: state.sourceIdentity, gateDigest: state.gateDigest,
    verdictProofPath: proofPath, fragmentsPath: task.action.fragmentsPath,
  });
  attachTaskEvidence(task.action, state.sourceIdentity);
  l1.recordTask(statePath, task.action.resultPath);
}
function driveL1ToComplete(statePath) {
  while (true) {
    const action = l1.next(statePath);
    if (action.action === 'complete') return action;
    assert.equal(action.action, 'run_tasks');
    for (const task of action.tasks) recordL1Pass(statePath, task.taskId);
  }
}
function identityFor(statePath, outerAction) {
  return { tasksDigest: statePath && read(statePath).tasksDigest, gateDigest: outerAction.identity.gateDigest, checkerDigest: outerAction.identity.checkerDigest };
}

test('L1 PASS requires a frozen verifier checker and runs it as the aggregate gate', () => {
  const { statePath, outerAction, fragmentsPath } = makeL1({});
  driveL1ToComplete(statePath);
  const state = read(statePath);
  const output = l1.result(statePath, identityFor(statePath, outerAction));
  assert.equal(output.verdictExitCode, 0);
  assert.equal(output.fragmentsPath, fragmentsPath);
  assert.equal(output.verdictProofPath, state.verdictProofPath);
  const checkerName = read(state.gatePath).required[0];
  const gateFragment = read(path.join(fragmentsPath, `round-1`, `${checkerName}.json`));
  assert.equal(gateFragment.pass, true);
  assert.equal(gateFragment.command, 'fake unit-tests');
  assert.equal(gateFragment.logPath, 'fake.log');
  assert.equal(gateFragment.runId, state.levelRunId);
  assert.equal(gateFragment.round, 1);
  const completion = read(path.join(fragmentsPath, 'round-1', 'l1-completion.json'));
  assert.equal(completion.gate.length, 1);
  assert.equal(completion.gate[0].pass, true);
  assert.equal(completion.gate[0].fragment, path.join(fragmentsPath, 'round-1', `${checkerName}.json`));
  assert.equal(fs.existsSync(state.verdictProofPath), true);
});

test('L1 aggregate gate failure downgrades PASS to RETRY without a proof', () => {
  const { statePath, outerAction, fragmentsPath } = makeL1({ checkerPass: false });
  driveL1ToComplete(statePath);
  const state = read(statePath);
  const output = l1.result(statePath, identityFor(statePath, outerAction));
  assert.equal(output.verdictExitCode, 1);
  assert.equal(output.fragmentsPath, fragmentsPath);
  assert.equal(output.verdictProofPath, undefined);
  assert.equal(fs.existsSync(state.verdictProofPath), false);
  const checkerName = read(state.gatePath).required[0];
  const gateFragment = read(path.join(fragmentsPath, 'round-1', `${checkerName}.json`));
  assert.equal(gateFragment.pass, false);
});

test('L1 aggregate gate accepts a passing checker that prints more than 1 MiB to stderr', () => {
  // 自定义 checker 把编译输出打到 stderr 时，大仓库日志会超过 spawnSync 默认 maxBuffer（1 MiB），被误判为 checker 没跑起来。
  const { statePath, outerAction } = makeL1({ checkerStderrBytes: 2 * 1024 * 1024 });
  driveL1ToComplete(statePath);
  assert.equal(l1.result(statePath, identityFor(statePath, outerAction)).verdictExitCode, 0);
});

test('L1 aggregate gate infrastructure failure fails closed as technical_failed', () => {
  const { statePath, outerAction, fragmentsPath } = makeL1({ checkerBody: '#!/bin/sh\necho not-json\n' });
  driveL1ToComplete(statePath);
  const state = read(statePath);
  const output = l1.result(statePath, identityFor(statePath, outerAction));
  assert.equal(output.verdictExitCode, 10);
  assert.equal(output.fragmentsPath, undefined);
  assert.equal(fs.existsSync(state.verdictProofPath), false);
  const failure = read(path.join(fragmentsPath, 'round-1', 'gate-technical-failure.json'));
  assert.match(failure.error, /stdout is not JSON/);
});

test('L1 aggregate gate rejects a checker asset whose digest drifted', () => {
  const { statePath, outerAction, fragmentsPath } = makeL1({});
  driveL1ToComplete(statePath);
  fs.appendFileSync(read(statePath).checkers[0].path, '\n# changed after task PASS');
  const state = read(statePath);
  const output = l1.result(statePath, identityFor(statePath, outerAction));
  assert.equal(output.verdictExitCode, 10);
  assert.equal(fs.existsSync(state.verdictProofPath), false);
  const failure = read(path.join(fragmentsPath, 'round-1', 'gate-technical-failure.json'));
  assert.match(failure.error, /changed during the active round/);
});

test('L1 noRun writes declarative gate fragments and still passes', () => {
  const { statePath, outerAction, fragmentsPath } = makeL1({ noRun: true, checkerPass: true });
  driveL1ToComplete(statePath);
  const state = read(statePath);
  const output = l1.result(statePath, identityFor(statePath, outerAction));
  assert.equal(output.verdictExitCode, 0);
  const checkerName = read(state.gatePath).required[0];
  const gateFragment = read(path.join(fragmentsPath, 'round-1', `${checkerName}.json`));
  assert.equal(gateFragment.pass, true);
  assert.match(gateFragment.findings[0], /noRun/);
});

test('L1 init rejects a checkers manifest whose asset is missing', () => {
  const dir = tempDir();
  const config = baseConfig();
  config.levels = ['L1'];
  materializeProject(dir, config);
  const outerStatePath = manager.projectLayout(dir, 'workflow-fixture').statePath;
  manager.initState({
    statePath: outerStatePath, configPath: manager.projectLayout(dir, 'workflow-fixture').configPath,
    tasksPath: manager.projectLayout(dir, 'workflow-fixture').tasksPath, projectRoot: dir, pluginRoot: ROOT,
    workflowRunId: 'workflow-fixture', sourceIdentity: 'source:v1',
  });
  const outerAction = manager.nextAction(outerStatePath);
  const { artifactRoot, pevStatePath: statePath, resultPath, fragmentsPath, verdictProofPath } = outerAction;
  const gatePath = read(manager.projectLayout(dir, 'workflow-fixture').configPath).levelInputs.L1.gate;
  const manifestPath = path.join(artifactRoot, 'missing-manifest.json');
  write(manifestPath, [{ checker: read(gatePath).required[0], kind: 'verifier', path: path.join(artifactRoot, 'no-such.sh'), digest: 'sha256:x' }]);
  assert.throws(() => l1.init({
    statePath, artifactRoot, resultPath, fragmentsPath, verdictProofPath,
    tasksPath: manager.projectLayout(dir, 'workflow-fixture').tasksPath, sourcePath: dir, gatePath,
    workflowRunId: 'workflow-fixture', levelRunId: 'workflow-fixture:L1:attempt-1',
    outerRound: 1, sourceIdentity: 'source:v1', checkersManifestPath: manifestPath,
  }), /checker asset unavailable/);
});

test('L1 result feeds the outer Level Manager only through a valid PASS proof', () => {
  const { statePath, outerStatePath, outerAction, resultPath } = makeL1({});
  driveL1ToComplete(statePath);
  const state = read(statePath);
  l1.result(statePath, outerAction.identity);
  manager.recordResult(outerStatePath, resultPath);
  const outer = read(outerStatePath);
  assert.equal(outer.levels.L1.status, 'passed');
  assert.equal(outer.levels.L1.promotion.sourceIdentity, read(resultPath).sourceIdentity);
});

test('L1 result overwrites a corrupted caller checkerDigest from the frozen checkers and still feeds the outer manager', () => {
  const { statePath, outerStatePath, outerAction, resultPath } = makeL1({});
  driveL1ToComplete(statePath);
  // 复现单文件摘要 bug：把 checkerDigest 写成某个 checker 的文件摘要而非 checkers 数组聚合摘要
  const output = l1.result(statePath, { ...outerAction.identity, checkerDigest: outerAction.paths.checkers[0].digest });
  assert.equal(output.verdictExitCode, 0);
  assert.equal(output.identity.checkerDigest, outerAction.identity.checkerDigest);
  manager.recordResult(outerStatePath, resultPath);
  assert.equal(read(outerStatePath).levels.L1.status, 'passed');
});

test('L1 result still fails closed when tasks/gate identity drifts from the frozen state', () => {
  const { statePath, outerAction } = makeL1({});
  driveL1ToComplete(statePath);
  assert.throws(() => l1.result(statePath, { ...outerAction.identity, tasksDigest: 'sha256:0000' }), /L1 tasks\/gate identity mismatch/);
  assert.throws(() => l1.result(statePath, { ...outerAction.identity, gateDigest: 'sha256:0000' }), /L1 tasks\/gate identity mismatch/);
});

test('L1 task envelopes carry the frozen checker manifest so non-Go tasks can run the verifier script', () => {
  const { statePath, outerAction } = makeL1({});
  const action = l1.next(statePath);
  assert.equal(action.action, 'run_tasks');
  const state = read(statePath);
  const checkerName = read(state.gatePath).required[0];
  for (const task of action.tasks) {
    const envelope = read(state.tasks[task.taskId].action.envelopePath);
    assert.deepEqual(envelope.checkers, state.checkers);
    assert.deepEqual(envelope.checkers, outerAction.paths.checkers);
    const verifier = envelope.checkers.find((entry) => entry.kind === 'verifier' && entry.checker === checkerName);
    assert.ok(verifier && fs.existsSync(verifier.path), `${checkerName} verifier path must be resolvable from the task envelope`);
  }
});

// ---- design §4 / §7.2：逐 task 单测门（testScopes）----

const TEST_SCOPES_ERROR = /frozen tasks lack a valid testScopes block; rerun cos-tdd-init \(plugin >= 3\.3\.5\), then resume or start a new workflowRunId/;
const SCOPED = (argv, testPaths) => ({ kind: 'scoped', argv, testPaths });
const PROJECT = (testPaths) => ({ kind: 'project', testPaths });

// 用 makeL1 的产物按同一组参数再次调用 init，走存在态分支。
function reinit(item, extra = {}) {
  const { artifactRoot, resultPath, fragmentsPath, verdictProofPath } = item.outerAction;
  return l1.init({
    statePath: item.statePath, artifactRoot, resultPath, fragmentsPath, verdictProofPath,
    tasksPath: item.layout.tasksPath, sourcePath: item.dir, gatePath: item.gatePath,
    workflowRunId: 'workflow-fixture', levelRunId: 'workflow-fixture:L1:attempt-1',
    outerRound: 1, sourceIdentity: 'source:v1', checkersManifestPath: item.checkersManifestPath, ...extra,
  });
}
function batches(statePath) {
  const seen = [];
  while (true) {
    const action = l1.next(statePath);
    if (action.action === 'complete') return seen;
    seen.push(action.tasks.map((task) => task.taskId));
    for (const task of action.tasks) recordL1Pass(statePath, task.taskId);
  }
}

test('L1 task envelopes carry testScope from the frozen copy with the gate checker name and a rendered command', () => {
  const frozenTasks = freezeFixtureTasks({ runner: 'node-test', overrides: {
    'TASK-001': SCOPED(['node', '--test', 'test/my dir/base.test.mjs', "test/it's.test.mjs"], ['test/my dir/base.test.mjs', "test/it's.test.mjs"]),
    'TASK-002': PROJECT(['src/test/java/ConsumerTest.java']),
  } });
  const { statePath, gatePath } = makeL1({ frozenTasks });
  const checkerName = read(gatePath).required[0];
  assert.equal(frozenTasks.testScopes.checker, checkerName);
  const state = read(statePath);
  assert.equal(state.testScopesChecker, checkerName);
  for (const id of ['TASK-001', 'TASK-002', 'TASK-003']) assert.deepEqual(state.tasks[id].testScope, frozenTasks.testScopes.tasks[id]);

  const first = l1.next(statePath).tasks[0];
  assert.equal(first.taskId, 'TASK-001');
  assert.deepEqual(first.testScope, {
    ...frozenTasks.testScopes.tasks['TASK-001'], checker: checkerName,
    command: "node --test 'test/my dir/base.test.mjs' 'test/it'\\''s.test.mjs'",
  });
  assert.equal(first.testScope.command, l1.renderCommand(first.testScope.argv));
  assert.deepEqual(read(first.envelopePath).testScope, first.testScope);
  recordL1Pass(statePath, 'TASK-001');
  const second = l1.next(statePath).tasks;
  const project = second.find((task) => task.taskId === 'TASK-002');
  assert.deepEqual(project.testScope, { kind: 'project', testPaths: ['src/test/java/ConsumerTest.java'], checker: checkerName });
  assert.equal('command' in project.testScope, false, 'project scope has no argv, so no rendered command');
});

test('L1 init accepts several unit checkers only when every one is required by the gate and frozen as a verifier', () => {
  const names = ['unit-tests-example', 'unit-tests-cpp'];
  // 先按单 checker 建好 fixture，再把第二个 checker 补进 gate 与冻结清单，换上两 checker 的冻结副本后重建 state
  const item = makeL1({});
  const second = path.join(path.dirname(read(item.checkersManifestPath)[0].path), 'unit-tests-cpp.sh');
  fs.writeFileSync(second, checkerScript('unit-tests-cpp', true), { mode: 0o755 });
  write(item.checkersManifestPath, [...read(item.checkersManifestPath), { checker: 'unit-tests-cpp', kind: 'verifier', path: second, digest: fileDigest(second) }]);
  const attempt = (checkers, gateRequired = names) => {
    write(item.layout.tasksPath, freezeFixtureTasks({ checkers }));
    const gate = read(item.gatePath); gate.required = gateRequired; write(item.gatePath, gate);
    fs.rmSync(item.statePath, { force: true });
    return reinit(item);
  };
  assert.equal(attempt(names).testScopesChecker, 'unit-tests-example');
  assert.equal(l1.next(item.statePath).tasks[0].testScope.checker, 'unit-tests-example', 'envelope carries the first checker');
  assert.throws(() => attempt(names, ['unit-tests-example']), /testScopes\.checker "unit-tests-cpp" is not in gate\.required/);
  for (const [label, checkers] of Object.entries({ 'first differs from checker': ['unit-tests-cpp', 'unit-tests-example'], duplicate: [...names, 'unit-tests-cpp'], 'not a list': 'unit-tests-cpp', 'empty name': [...names, ''] })) {
    assert.throws(() => attempt(checkers), TEST_SCOPES_ERROR, label);
  }
});

test('L1 init rejects a frozen tasks copy without testScopes and points at resume / new workflowRunId', () => {
  assert.throws(() => makeL1({ frozenTasks: read(FIXTURE_TASKS) }), TEST_SCOPES_ERROR);
  const message = (() => { try { makeL1({ frozenTasks: read(FIXTURE_TASKS) }); } catch (error) { return error.message; } })();
  assert.match(message, /resume/);
  assert.match(message, /new workflowRunId/);
  assert.match(message, /rerun cos-tdd-init/);
});

test('L1 init rejects malformed testScopes with the same migration message', () => {
  const broken = (mutate) => {
    const frozenTasks = freezeFixtureTasks();
    mutate(frozenTasks.testScopes);
    return frozenTasks;
  };
  const cases = {
    'checker missing': broken((scopes) => { delete scopes.checker; }),
    'task id set differs (missing)': broken((scopes) => { delete scopes.tasks['TASK-003']; }),
    'task id set differs (extra)': broken((scopes) => { scopes.tasks['TASK-009'] = { kind: 'none', reason: 'x' }; }),
    'unknown kind': broken((scopes) => { scopes.tasks['TASK-001'] = { kind: 'go' }; }),
    'scoped without argv': broken((scopes) => { scopes.tasks['TASK-001'] = { kind: 'scoped', testPaths: ['a_test.go'] }; }),
    'scoped with empty argv': broken((scopes) => { scopes.tasks['TASK-001'] = { kind: 'scoped', argv: [], testPaths: ['a_test.go'] }; }),
    'scoped with non-string argv item': broken((scopes) => { scopes.tasks['TASK-001'] = { kind: 'scoped', argv: ['go', 1], testPaths: ['a_test.go'] }; }),
    'none without reason': broken((scopes) => { scopes.tasks['TASK-001'] = { kind: 'none' }; }),
    'tasks not an object': broken((scopes) => { scopes.tasks = []; }),
  };
  for (const [label, frozenTasks] of Object.entries(cases)) {
    assert.throws(() => makeL1({ frozenTasks }), TEST_SCOPES_ERROR, label);
  }
  // checker 名对不上 gate / 清单：重跑 init 也修不了（init 恒写同一个名字），文案必须指向 gate / 清单而不是迁移
  assert.throws(() => makeL1({ frozenTasks: broken((scopes) => { scopes.checker = 'not-a-gate-checker'; }) }),
    /testScopes\.checker "not-a-gate-checker" is not in gate\.required \[unit-tests-example\]; restore the frozen gate\.json/);
  const item = makeL1({});
  const manifest = read(item.checkersManifestPath).map((entry) => ({ ...entry, checker: `${entry.checker}-renamed` }));
  write(item.checkersManifestPath, manifest);
  fs.rmSync(item.statePath);
  assert.throws(() => reinit(item), /--checkers manifest has no kind=verifier entry for testScopes\.checker "unit-tests-example"/, 'manifest lacks a verifier named testScopes.checker');
  assert.throws(() => reinit(item, { checkersManifestPath: null }), /--checkers manifest is required to resolve testScopes\.checker/, 'manifest not passed at all');
});

test('L1 init fails fast on an existing state whose tasks lack testScope (state frozen by plugin < 3.3.5)', () => {
  const item = makeL1({});
  assert.equal(reinit(item).tasks['TASK-001'].testScope.kind, 'none', 'intact state re-initializes');
  const state = read(item.statePath);
  delete state.tasks['TASK-002'].testScope;
  write(item.statePath, state);
  assert.throws(() => reinit(item), TEST_SCOPES_ERROR);
  const legacy = read(item.statePath);
  for (const task of Object.values(legacy.tasks)) delete task.testScope;
  delete legacy.testScopesChecker;
  write(item.statePath, legacy);
  assert.throws(() => reinit(item), TEST_SCOPES_ERROR);
  assert.throws(() => l1.next(item.statePath), TEST_SCOPES_ERROR, 'legacy state cannot be scheduled either');
});

test('L1 next() gives a kind=project task its own batch while scoped tasks still share one', () => {
  // TASK-002 / TASK-003 同层就绪；maxParallelTasks 默认 3
  const projectAlone = makeL1({ frozenTasks: freezeFixtureTasks({ overrides: {
    'TASK-002': PROJECT(['src/test/java/ConsumerTest.java']),
  } }) });
  assert.deepEqual(batches(projectAlone.statePath), [['TASK-001'], ['TASK-002'], ['TASK-003']], 'project first in order: alone, then the rest');

  const projectLater = makeL1({ frozenTasks: freezeFixtureTasks({ overrides: {
    'TASK-002': SCOPED(['go', 'test', './consumer/...'], ['consumer/consumer_test.go']),
    'TASK-003': PROJECT(['src/test/java/PeerTest.java']),
  } }) });
  assert.deepEqual(batches(projectLater.statePath), [['TASK-001'], ['TASK-002'], ['TASK-003']], 'project after a scoped sibling: batch closes before it');

  const bothScoped = makeL1({ frozenTasks: freezeFixtureTasks({ runner: 'go', overrides: {
    'TASK-002': SCOPED(['go', 'test', './consumer/...'], ['consumer/consumer_test.go']),
    'TASK-003': SCOPED(['go', 'test', './peer/...'], ['peer/peer_test.go']),
  } }) });
  assert.deepEqual(batches(bothScoped.statePath), [['TASK-001'], ['TASK-002', 'TASK-003']], 'two scoped tasks share a batch');

  const bothProject = makeL1({ frozenTasks: freezeFixtureTasks({ runner: 'maven', overrides: {
    'TASK-001': PROJECT(['src/test/java/BaseTest.java']),
    'TASK-002': PROJECT(['src/test/java/ConsumerTest.java']),
    'TASK-003': PROJECT(['src/test/java/PeerTest.java']),
  } }) });
  assert.deepEqual(batches(bothProject.statePath), [['TASK-001'], ['TASK-002'], ['TASK-003']], 'every project task is serialized');
});

test('L1 next() refuses a corrupted state where a kind=project task runs alongside another task', () => {
  const item = makeL1({ frozenTasks: freezeFixtureTasks({ overrides: {
    'TASK-002': PROJECT(['src/test/java/ConsumerTest.java']),
  } }) });
  l1.next(item.statePath);
  recordL1Pass(item.statePath, 'TASK-001');
  assert.deepEqual(l1.next(item.statePath).tasks.map((task) => task.taskId), ['TASK-002']);
  const state = read(item.statePath);
  state.tasks['TASK-003'].status = 'running';
  state.tasks['TASK-003'].round = 1;
  write(item.statePath, state);
  assert.throws(() => l1.next(item.statePath), /kind=project task is running alongside other tasks/);
});

test('L1 completion summary counts per-task gate kinds and marks the aggregate gate as executed or skipped', () => {
  const overrides = {
    'TASK-001': SCOPED(['go', 'test', './base/...'], ['base/base_test.go']),
    'TASK-002': PROJECT(['src/test/java/ConsumerTest.java']),
  };
  const executed = makeL1({ frozenTasks: freezeFixtureTasks({ overrides }) });
  driveL1ToComplete(executed.statePath);
  assert.equal(l1.result(executed.statePath, identityFor(executed.statePath, executed.outerAction)).verdictExitCode, 0);
  const completion = read(path.join(executed.fragmentsPath, 'round-1', 'l1-completion.json'));
  assert.equal(completion.summary, 'per-task gates: scoped=1 project=1 none=1; aggregate gate: executed-pass');

  const skipped = makeL1({ noRun: true, frozenTasks: freezeFixtureTasks({ overrides }) });
  driveL1ToComplete(skipped.statePath);
  assert.equal(l1.result(skipped.statePath, identityFor(skipped.statePath, skipped.outerAction)).verdictExitCode, 0);
  const skippedCompletion = read(path.join(skipped.fragmentsPath, 'round-1', 'l1-completion.json'));
  assert.equal(skippedCompletion.summary, 'per-task gates: scoped=1 project=1 none=1; aggregate gate: skipped-noRun');

  const allNone = makeL1({});
  driveL1ToComplete(allNone.statePath);
  l1.result(allNone.statePath, identityFor(allNone.statePath, allNone.outerAction));
  assert.equal(read(path.join(allNone.fragmentsPath, 'round-1', 'l1-completion.json')).summary, 'per-task gates: scoped=0 project=0 none=3; aggregate gate: executed-pass');
});

test('L1 agents use deterministic execution and preserve objective fragments', () => {
  const verifier = fs.readFileSync(path.join(ROOT, 'skills/cos-tdd-coding/agents/l1-task-verifier.md'), 'utf8');
  const executor = fs.readFileSync(path.join(ROOT, 'skills/cos-tdd-coding/agents/l1-task-executor.md'), 'utf8');
  assert.match(verifier, /l1_task_gate\.js run <taskActionPath> verify/);
  assert.match(verifier, /不得编辑 unit-tests\.json/);
  assert.match(executor, /l1_task_gate\.js run <action.envelopePath> baseline/);
  assert.match(executor, /run <action.envelopePath> green/);
  assert.match(executor, /单测命令只取已冻结的 `testScope`/);
  for (const text of [executor, verifier]) {
    assert.doesNotMatch(text, /无 `\.go` 时该 task 无单测、fragment 记 pass/);
    assert.doesNotMatch(text, /go test \.\/<dir>\/\.\.\./);
    assert.doesNotMatch(text, /`writeScope` 中 `\.go` 文件所在目录推导/);
  }
});

test('project-kind checker contract: generated checker wrapper exits 0 on test failure, pass is decided by stdout JSON through pev', () => {
  const { spawnSync } = require('child_process');
  const { checkerScript } = require('../skills/cos-tdd-init/scripts/init_project');
  const dir = tempDir();
  const pev = path.join(ROOT, 'framework', 'bin', 'pev');
  const gatePath = path.join(dir, 'gate.json');
  write(gatePath, { required: ['unit-tests'], max_rounds: 3 });
  const runOne = (label, command) => {
    const script = path.join(dir, `${label}.sh`);
    fs.writeFileSync(script, checkerScript('unit-tests', command, {}, path.relative(dir, projectLayout(dir).checkerLogRoot)), { mode: 0o755 });
    const run = spawnSync('sh', [script, dir], { encoding: 'utf8' });
    assert.equal(run.status, 0, `wrapper itself must exit 0 (${label})`);
    const fragment = JSON.parse(run.stdout.trim());
    assert.equal(fragment.checker, 'unit-tests');
    const fragmentsDir = path.join(dir, label, 'verify');
    write(path.join(fragmentsDir, 'round-1', 'unit-tests.json'), { ...fragment, runId: 'contract', round: 1 });
    const statePath = path.join(dir, label, 'pev-state.json');
    write(statePath, { protocolVersion: '3.0', stage: 'tdd-L1', runId: 'contract', round: 1, max_rounds: 3 });
    const verdict = spawnSync(process.execPath, [pev, 'verdict', '--gate', gatePath, '--fragments-dir', fragmentsDir, '--state', statePath], { encoding: 'utf8' });
    return { fragment, verdictExit: verdict.status };
  };
  const red = runOne('red', 'printf "compile failure\\n"; exit 7');
  assert.equal(red.fragment.pass, false);
  assert.equal(red.verdictExit, 1, 'failed test -> RETRY even though the wrapper exited 0');
  const green = runOne('green', 'exit 0');
  assert.equal(green.fragment.pass, true);
  assert.equal(green.verdictExit, 0, 'passing test -> PASS');
});

test('generated checker keeps the full log and passes when a build prints more than 1 MiB', () => {
  // 大仓库的编译 / 单测日志动辄超过 spawnSync 默认 maxBuffer（1 MiB），超了会被 ENOBUFS 杀掉并误判为不通过。
  const { spawnSync } = require('child_process');
  const { checkerScript } = require('../skills/cos-tdd-init/scripts/init_project');
  const dir = tempDir();
  const script = path.join(dir, 'unit-tests.sh');
  const logRelative = path.relative(dir, projectLayout(dir).checkerLogRoot);
  const bytes = 2 * 1024 * 1024;
  const command = `head -c ${bytes} /dev/zero | tr '\\0' o; head -c ${bytes} /dev/zero | tr '\\0' e >&2`;
  fs.writeFileSync(script, checkerScript('unit-tests', command, {}, logRelative), { mode: 0o755 });
  const run = spawnSync('sh', [script, dir], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const fragment = JSON.parse(run.stdout.trim());
  assert.equal(fragment.pass, true, JSON.stringify(fragment.findings));
  assert.equal(fs.statSync(fragment.logPath).size, 2 * bytes);
});

test('L1 controller finalizes the deterministic objective and semantic evidence', () => {
  const controller = fs.readFileSync(path.join(ROOT, 'skills/cos-tdd-coding/SKILL.md'), 'utf8');
  assert.match(controller, /l1_task_gate\.js finalize <task.envelopePath>/);
  assert.match(controller, /manager 在晋级前再次机械核验/);
  const initCommand = controller.match(/l1_task_manager\.js init [^\n]+/);
  assert.ok(initCommand, 'controller must spell out the manager init command');
  for (const flag of ['--state', '--artifact-root', '--result-path', '--fragments-path', '--verdict-proof-path', '--tasks', '--source', '--gate', '--workflow-run-id', '--run-id', '--round', '--source-identity', '--resource-limits', '--checkers']) {
    assert.match(initCommand[0], new RegExp(`(^|\\s)${flag}\\s`), `manager init command must carry ${flag}`);
  }
  assert.match(controller, /`next` 让 `testScope\.kind=project` 的 task 单独成批/);
  assert.match(controller, /manager 在 init 时从冻结 tasks（`inputs\.tasks`）顶层的 `testScopes`/);
});
