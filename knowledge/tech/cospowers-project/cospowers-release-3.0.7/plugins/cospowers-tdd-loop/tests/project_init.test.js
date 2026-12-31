'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FIXTURE_TASKS = path.join(__dirname, 'fixtures', 'tasks.json');
const setup = require('../skills/cos-tdd-init/scripts/init_project');
const manager = require('../scripts/level_manager');
const { projectLayout } = require('../scripts/tdd_paths');
const { PUBLIC_SKILLS, INTERNAL_SKILLS, runDoctor } = require('../scripts/doctor');

function tempDir() { return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-tdd-init-'))); }
function read(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function hasSh() { return spawnSync('sh', ['-c', ':'], { encoding: 'utf8' }).status === 0; }
// 冻结副本 = 上游 + 顶层 testScopes；与上游比对时剥离它
function withoutTestScopes(document) { const { testScopes, ...rest } = document; return rest; }

const RUN_ID = 'init-fixture';

// 让 mcp 框架 apply 的 qianliu-ci 自动追加写到临时 home，绝不触碰开发机真实 ~/.claude/.claude.json
const MCP_CLAUDE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-claude-home-'));
process.env.COSPOWERS_CLAUDE_HOME = MCP_CLAUDE_HOME;
const mcpClaudeJson = () => path.join(MCP_CLAUDE_HOME, '.claude', '.claude.json');

test('cos-tdd-init requires a confirmed plan and generates project-level assets', () => {
  const project = tempDir();
  fs.copyFileSync(FIXTURE_TASKS, path.join(project, 'tasks.json'));
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"', 'test:component': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  const plan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1,L2', tasks: path.join(project, 'tasks.json'), checkerCommands: [],
    skillOverrides: { 'pre-L2': 'team:deploy', 'test-L2': 'team:run-tests', 'post-L2': 'team:analyze' },
  });
  assert.deepEqual(plan.levels, ['L1', 'L2']);
  assert.equal(plan.requiresConfirmation, true);
  assert.deepEqual(plan.briefCheckers, ['L2'], 'L2 functional-tests defaults to execute-brief gate');
  assert.equal(plan.checkerCommands.L2, undefined, 'L2 needs no local checker command in brief mode');
  assert.equal(plan.checkerCommands.L1.confidence, 'high');
  assert.equal(plan.framework, null);
  assert.equal(plan.paths.testConfig, null);
  assert.deepEqual(plan.runtimeRequirements, {
    framework: null, testConfig: null, missingTestConfigFields: [], qianliuToken: { required: false },
  });
  assert.equal(plan.confirmations.some((item) => item.id === 'test-framework'), false);
  assert.throws(() => setup.applyPlan(plan, { confirm: 'sha256:wrong', force: false }), /confirmation digest mismatch/);

  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  const layout = projectLayout(project, RUN_ID);
  assert.equal(layout.stageRoot, path.join(project, '.cospowers', 'docs', '6-tdd-loop'));
  assert.equal(layout.autoTestConfigPath, path.join(layout.rulesRoot, 'auto-test', 'config.yaml'));
  assert.equal(projectLayout(project, 'feature/one').runRoot, path.join(layout.outputRoot, 'feature%2Fone'));
  assert.equal(receipt.status, 'initialized');
  assert.equal(receipt.tasks, layout.tasksPath);
  assert.equal(fs.existsSync(path.join(project, '.cospowers', 'tdd-development')), false);
  assert.equal(receipt.tasksSource, path.join(project, 'tasks.json'));
  const frozen = read(receipt.tasks);
  assert.deepEqual(withoutTestScopes(frozen), read(FIXTURE_TASKS), 'frozen copy keeps the upstream document intact');
  // fixture 三 task 无 writeScope 也无 testRequirements；node -e 脚本归 node-other → 全 none
  assert.equal(frozen.testScopes.runner, 'node-other');
  assert.equal(frozen.testScopes.checker, 'unit-tests');
  assert.deepEqual(Object.keys(frozen.testScopes.tasks), ['TASK-001', 'TASK-002', 'TASK-003']);
  for (const scope of Object.values(frozen.testScopes.tasks)) assert.equal(scope.kind, 'none');
  assert.equal(plan.testScopesDigest, setup.digest(frozen.testScopes));
  const config = read(receipt.config);
  assert.deepEqual(config.checkerRoots, ['.cospowers/rules/6-tdd-loop/checkers']);
  assert.deepEqual(config.extensions, {
    'pre-L1': null, 'post-L1': null, 'finally-L1': null,
    'pre-L2': 'team:deploy', 'test-L2': 'team:run-tests', 'post-L2': 'team:analyze', 'finally-L2': 'cospowers-tdd-loop:cos-code-review',
  });
  assert.deepEqual(config.levelInputs.L1.execute, { initialTaskType: 'coding', retryTaskType: 'coding' });
  assert.deepEqual(config.levelInputs.L2.execute, { initialTaskType: 'testing', retryTaskType: 'coding' });
  assert.deepEqual(config.levelInputs.L2.gate, '.cospowers/rules/6-tdd-loop/gates/L2/gate.json');
  const locator = read(layout.initReceiptPath);
  assert.deepEqual(
    { config: locator.config, tasks: locator.tasks, testConfig: locator.testConfig },
    { config: receipt.config, tasks: receipt.tasks, testConfig: receipt.testConfig },
  );

  const checker = receipt.generatedCheckers[0];
  if (hasSh()) {
    if (process.platform !== 'win32') {
      assert.ok((fs.statSync(checker).mode & 0o111) !== 0, 'generated checker should be executable');
    }
    const checked = spawnSync('sh', [checker, project], { encoding: 'utf8' });
    assert.equal(checked.status, 0, checked.stderr);
    assert.equal(JSON.parse(checked.stdout).pass, true);
  }

  const doctor = runDoctor({ project, config: receipt.config, tasks: receipt.tasks, workflowRunId: RUN_ID });
  assert.equal(doctor.ok, hasSh(), JSON.stringify(doctor.checks.filter((item) => item.status === 'fail')));
  assert.equal(doctor.checks.some((item) => item.id === 'qianliu-token'), false);

  const statePath = manager.projectLayout(project, 'init-fixture').statePath;
  manager.initState({
    statePath, configPath: receipt.config, tasksPath: receipt.tasks, projectRoot: project, pluginRoot: ROOT,
    workflowRunId: 'init-fixture', sourceIdentity: 'source:v1',
  });
  const action = manager.nextAction(statePath);
  assert.equal(read(statePath).runRoot, path.join(layout.outputRoot, 'init-fixture'));
  assert.equal(action.level, 'L1');
  assert.equal(action.controller, 'cos-tdd-coding');
  assert.deepEqual(action.execute, { taskType: 'coding' });
  assert.equal(action.paths.checkers[0].checker, 'unit-tests');
  assert.equal(action.paths.checkers[0].path, checker);
});

test('one Level can declare several named checkers (C++ + Go): each gets its own script and fragment, all are required', () => {
  const project = tempDir();
  fs.copyFileSync(FIXTURE_TASKS, path.join(project, 'tasks.json'));
  const checkerCommands = ['L1:unit-tests-go=node -e "process.exit(0)"', 'L1:unit-tests-cpp=node -e "process.exit(7)"'];
  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: path.join(project, 'tasks.json'), checkerCommands });
  assert.deepEqual(plan.checkers.L1.map((entry) => [entry.name, entry.kind, entry.command]), [
    ['unit-tests-go', 'command', 'node -e "process.exit(0)"'], ['unit-tests-cpp', 'command', 'node -e "process.exit(7)"'],
  ]);
  assert.equal(plan.checkerCommands.L1.command, 'node -e "process.exit(0)"', 'compat field is the first command checker');
  assert.deepEqual(plan.confirmations.filter((item) => item.id.startsWith('checker-')).map((item) => item.id),
    ['checker-L1:unit-tests-go', 'checker-L1:unit-tests-cpp', 'checker-reminder-L1:unit-tests-go', 'checker-reminder-L1:unit-tests-cpp']);
  assert.deepEqual(plan.testScopes.checker, 'unit-tests-go');
  assert.deepEqual(plan.testScopes.checkers, ['unit-tests-go', 'unit-tests-cpp']);
  assert.equal(plan.testScopes.runner, 'custom');

  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  assert.deepEqual(receipt.generatedCheckers.map((file) => path.basename(file)), ['unit-tests-go.sh', 'unit-tests-cpp.sh']);
  assert.deepEqual(read(plan.paths.gates.L1).required, ['unit-tests-go', 'unit-tests-cpp']);
  assert.deepEqual(read(receipt.tasks).testScopes.checkers, ['unit-tests-go', 'unit-tests-cpp']);
  if (hasSh()) {
    const results = receipt.generatedCheckers.map((checker) => JSON.parse(spawnSync('sh', [checker, project], { encoding: 'utf8' }).stdout));
    assert.deepEqual(results.map((item) => [item.checker, item.pass]), [['unit-tests-go', true], ['unit-tests-cpp', false]], 'failures stay separated per checker');
  }
  const doctor = runDoctor({ project, config: receipt.config, tasks: receipt.tasks, workflowRunId: RUN_ID });
  assert.equal(doctor.ok, hasSh(), JSON.stringify(doctor.checks.filter((item) => item.status === 'fail')));
  const statePath = manager.projectLayout(project, RUN_ID).statePath;
  manager.initState({ statePath, configPath: receipt.config, tasksPath: receipt.tasks, projectRoot: project, pluginRoot: ROOT, workflowRunId: RUN_ID, sourceIdentity: 'source:v1' });
  const action = manager.nextAction(statePath);
  assert.deepEqual(action.paths.checkers.map((entry) => entry.checker).sort(), ['unit-tests-cpp', 'unit-tests-go']);
  // L1 manager 接受两个 checker 的冻结副本，task envelope 的 checker 是第一个
  const l1 = require('../scripts/l1_task_manager');
  const manifestPath = path.join(action.artifactRoot, 'checkers-manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(action.paths.checkers));
  l1.init({ statePath: action.pevStatePath, artifactRoot: action.artifactRoot, resultPath: action.resultPath, fragmentsPath: action.fragmentsPath,
    verdictProofPath: action.verdictProofPath, tasksPath: receipt.tasks, sourcePath: project, gatePath: plan.paths.gates.L1,
    workflowRunId: RUN_ID, levelRunId: `${RUN_ID}:L1:attempt-1`, outerRound: 1, sourceIdentity: 'source:v1', checkersManifestPath: manifestPath });
  assert.equal(l1.next(action.pevStatePath).tasks[0].testScope.checker, 'unit-tests-go');

  // 老写法 Lx=<cmd> 与 Lx:<默认名>=<cmd> 完全等价
  const legacy = setup.buildPlan({ workflowRunId: RUN_ID, project: tempDir(), levels: 'L1', tasks: path.join(project, 'tasks.json'), checkerCommands: ['L1=node -e "process.exit(0)"'] });
  assert.deepEqual(legacy.checkers.L1.map((entry) => entry.name), ['unit-tests']);
  assert.equal(legacy.testScopes.checkers, undefined, 'single checker keeps the frozen testScopes shape');
  assert.deepEqual(legacy.confirmations.filter((item) => item.id.startsWith('checker-')).map((item) => item.id), ['checker-L1', 'checker-reminder-L1']);
  for (const bad of [['L1:unit-tests-go=a', 'L1:unit-tests-go=b'], ['L1:bad name=a'], ['L1:=a'], ['L3:x=a']]) {
    assert.throws(() => setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: path.join(project, 'tasks.json'), checkerCommands: bad }), /--checker-command/, bad.join(' '));
  }
});

test('cos-tdd-init treats --levels L2 as L2-only: skip L1, run the functional L2 loop', () => {
  const project = tempDir();
  fs.copyFileSync(FIXTURE_TASKS, path.join(project, 'tasks.json'));
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"', 'test:component': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  const plan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L2', tasks: path.join(project, 'tasks.json'),
    checkerCommands: ['L2=node -e "process.exit(0)"'],
    skillOverrides: { 'test-L2': 'team:run-tests' },
  });
  assert.deepEqual(plan.levels, ['L2']);
  assert.deepEqual(Object.keys(plan.checkerCommands), ['L2']);
  assert.equal(plan.configTarget.levelInputs.L1, undefined);
  assert.deepEqual(plan.configTarget.levelInputs.L2.execute, { initialTaskType: 'testing', retryTaskType: 'coding' });
  assert.equal(plan.configTarget.extensions['finally-L1'], null);

  assert.equal(plan.testScopes, undefined, 'L2-only plan derives no testScopes');
  assert.equal(plan.testScopesDigest, undefined);
  assert.equal(plan.confirmations.some((item) => item.id === 'test-scopes'), false);

  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  assert.deepEqual(receipt.generatedCheckers.map((file) => path.basename(file)), ['functional-tests.sh']);
  assert.deepEqual(read(receipt.tasks), read(FIXTURE_TASKS), 'L2-only frozen copy carries no testScopes');
  const config = read(receipt.config);
  assert.deepEqual(config.levels, ['L2']);
  assert.equal(config.levelInputs.L1, undefined);
  const l1Gate = path.join(project, '.cospowers', 'rules', '6-tdd-loop', 'gates', 'L1', 'gate.json');
  const l2Gate = path.join(project, '.cospowers', 'rules', '6-tdd-loop', 'gates', 'L2', 'gate.json');
  assert.equal(fs.existsSync(l1Gate), false, 'L1 gate must not be generated for an L2-only plan');
  assert.equal(fs.existsSync(l2Gate), true, 'L2 gate must be generated for an L2-only plan');

  const doctor = runDoctor({ project, config: receipt.config, tasks: receipt.tasks, workflowRunId: RUN_ID });
  assert.equal(doctor.ok, hasSh(), JSON.stringify(doctor.checks.filter((item) => item.status === 'fail')));

  const statePath = manager.projectLayout(project, RUN_ID).statePath;
  manager.initState({
    statePath, configPath: receipt.config, tasksPath: receipt.tasks, projectRoot: project, pluginRoot: ROOT,
    workflowRunId: RUN_ID, sourceIdentity: 'source:v1',
  });
  const state = read(statePath);
  assert.deepEqual(state.selectedLevels, ['L2']);
  assert.equal(state.levels.L1.status, 'skipped');
  const action = manager.nextAction(statePath);
  assert.equal(action.level, 'L2');
  assert.equal(action.controller, 'tdd-loop');
  assert.deepEqual(action.execute, { taskType: 'testing', skills: ['team:run-tests'] });

  // L2-only 的冻结副本没有 testScopes 也能二次 reuse，不要求 --tasks
  const reuse = setup.buildPlan({ workflowRunId: RUN_ID, project });
  assert.equal(reuse.reuse, true);
});

test('cos-tdd-init defaults to L1 and treats L2 as opt-in', () => {
  const project = tempDir();
  fs.copyFileSync(FIXTURE_TASKS, path.join(project, 'tasks.json'));
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"', 'test:component': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, tasks: path.join(project, 'tasks.json'), checkerCommands: [] });
  assert.deepEqual(plan.levels, ['L1']);
  assert.equal(plan.framework, null);
  assert.equal(plan.paths.testConfig, null);
  assert.deepEqual(Object.keys(plan.checkerCommands), ['L1']);
  assert.deepEqual(plan.confirmations.map((item) => item.id), ['levels', 'checker-L1', 'resource-limits', 'tasks', 'test-scopes', 'checker-reminder-L1']);
});

test('cos-tdd-init records user-provided pre/test/post-Lx skills into extensions', () => {
  const project = tempDir();
  fs.copyFileSync(FIXTURE_TASKS, path.join(project, 'tasks.json'));
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"', 'test:component': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  const plan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1,L2', tasks: path.join(project, 'tasks.json'), checkerCommands: [],
    skillOverrides: { 'pre-L2': 'team:deploy', 'test-L2': 'team:run-tests', 'post-L2': ['team:analyze-a', 'team:analyze-b'] },
  });
  const config = plan.configTarget;
  assert.equal(config.extensions['pre-L2'], 'team:deploy');
  assert.equal(config.extensions['test-L2'], 'team:run-tests');
  assert.deepEqual(config.extensions['post-L2'], ['team:analyze-a', 'team:analyze-b']);
  assert.equal('test-L1' in config.extensions, false);
  assert.equal(config.extensions['finally-L2'], 'cospowers-tdd-loop:cos-code-review');
  const skillsL2 = plan.confirmations.find((item) => item.id === 'skills-L2');
  assert.ok(skillsL2);
  assert.ok(skillsL2.message.includes('team:run-tests'));
  const reminder = plan.confirmations.find((item) => item.id === 'checker-reminder-L2');
  assert.ok(reminder.message.includes('functional-tests.sh'));
  assert.ok(reminder.message.includes('brief'));

  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  const applied = read(receipt.config);
  assert.equal(applied.extensions['test-L2'], 'team:run-tests');
  assert.deepEqual(applied.extensions['post-L2'], ['team:analyze-a', 'team:analyze-b']);
});

test('cos-tdd-init requires test-L2 but treats pre-L2/post-L2 as optional when L2 is selected', () => {
  const project = tempDir();
  fs.copyFileSync(FIXTURE_TASKS, path.join(project, 'tasks.json'));
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"', 'test:component': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  assert.throws(() => setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1,L2', tasks: path.join(project, 'tasks.json'), checkerCommands: [],
    skillOverrides: { 'pre-L2': 'team:deploy', 'post-L2': 'team:analyze' },
  }), /--test-L2 is required when L2 is selected/);

  const plan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1,L2', tasks: path.join(project, 'tasks.json'), checkerCommands: [],
    skillOverrides: { 'test-L2': 'team:run-tests' },
  });
  assert.equal(plan.configTarget.extensions['test-L2'], 'team:run-tests');
  assert.equal(plan.configTarget.extensions['pre-L2'], null);
  assert.equal(plan.configTarget.extensions['post-L2'], null);
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  assert.equal(read(receipt.config).extensions['pre-L2'], null);
  assert.equal(read(receipt.config).extensions['post-L2'], null);
});

test('init CLI rejects --test-L1 as hidden and non-configurable', () => {
  const project = tempDir();
  fs.copyFileSync(FIXTURE_TASKS, path.join(project, 'tasks.json'));
  const result = spawnSync('node', [
    path.join(ROOT, 'skills', 'cos-tdd-init', 'scripts', 'init_project.js'),
    'plan', '--project', project, '--workflow-run-id', 'run', '--tasks', path.join(project, 'tasks.json'),
    '--levels', 'L1', '--test-L1', 'team:x',
  ], { encoding: 'utf8' });
  assert.equal(result.status, 3);
  assert.match(result.stderr, /--test-L1 is not supported/);
});

test('init CLI splits comma-separated L2 skill lists into arrays', () => {
  const project = tempDir();
  fs.copyFileSync(FIXTURE_TASKS, path.join(project, 'tasks.json'));
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"', 'test:component': 'node -e "process.exit(0)"' } }, null, 2)}\n`);
  const result = spawnSync('node', [
    path.join(ROOT, 'skills', 'cos-tdd-init', 'scripts', 'init_project.js'),
    'plan', '--project', project, '--workflow-run-id', 'run', '--tasks', path.join(project, 'tasks.json'),
    '--levels', 'L2', '--pre-L2', 'team:deploy-a,team:deploy-b', '--test-L2', 'team:run', '--post-L2', 'team:analyze-a,team:analyze-b',
  ], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const plan = JSON.parse(result.stdout);
  assert.deepEqual(plan.configTarget.extensions['pre-L2'], ['team:deploy-a', 'team:deploy-b']);
  assert.equal(plan.configTarget.extensions['test-L2'], 'team:run');
  assert.deepEqual(plan.configTarget.extensions['post-L2'], ['team:analyze-a', 'team:analyze-b']);
});

test('cos-tdd-init per-hook merges extensions when skill overrides are provided', () => {
  const project = tempDir();
  const tasksPath = path.join(project, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, tasksPath);
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"', 'test:component': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  const firstPlan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1,L2', tasks: tasksPath, checkerCommands: [],
    skillOverrides: { 'pre-L2': 'team:deploy', 'test-L2': 'team:run-tests', 'post-L2': 'team:analyze' },
  });
  setup.applyPlan(firstPlan, { confirm: firstPlan.planDigest, force: false });
  const configPath = projectLayout(project).configPath;
  const custom = read(configPath);
  custom.extensions['pre-L2'] = 'acme:preflight';
  custom.extensions['finally-L2'] = ['team:a', 'team:b'];
  fs.writeFileSync(configPath, `${JSON.stringify(custom, null, 2)}\n`);

  const plan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1,L2', tasks: tasksPath, checkerCommands: [],
    skillOverrides: { 'test-L2': 'team:new-tests' },
  });
  assert.equal(plan.confirmations.some((item) => item.id === 'merge-config'), true);
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  const merged = read(receipt.config);
  assert.equal(merged.extensions['pre-L2'], 'acme:preflight');
  assert.deepEqual(merged.extensions['finally-L2'], ['team:a', 'team:b']);
  assert.equal(merged.extensions['test-L2'], 'team:new-tests');
});

test('cos-tdd-init reuses an existing config without re-asking when no explicit intent is given', () => {
  const project = tempDir();
  const tasksPath = path.join(project, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, tasksPath);
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  const firstPlan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  setup.applyPlan(firstPlan, { confirm: firstPlan.planDigest, force: false });

  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project });
  assert.equal(plan.reuse, true);
  assert.deepEqual(plan.confirmations.map((item) => item.id), ['reuse']);
  const before = read(projectLayout(project).configPath);
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  assert.equal(receipt.configWritten, false);
  assert.deepEqual(read(projectLayout(project).configPath), before);
  assert.equal(receipt.config, projectLayout(project).configPath);

  // 3.3.4 及更早冻结的副本没有 testScopes：选了 L1 就不能 reuse，必须带 --tasks 重冻（D4 迁移）
  const frozenPath = projectLayout(project, RUN_ID).tasksPath;
  fs.writeFileSync(frozenPath, `${JSON.stringify(withoutTestScopes(read(frozenPath)), null, 2)}\n`);
  assert.throws(() => setup.buildPlan({ workflowRunId: RUN_ID, project }), /frozen tasks lack testScopes .*rerun with --tasks/);
  const refreeze = setup.buildPlan({ workflowRunId: RUN_ID, project, tasks: tasksPath });
  assert.equal(refreeze.reuse, undefined, 'stale frozen copy must go through a full plan');
  assert.ok(refreeze.testScopes);
  setup.applyPlan(refreeze, { confirm: refreeze.planDigest, force: false });
  assert.ok(read(frozenPath).testScopes, 're-freeze writes testScopes back');
  assert.equal(setup.buildPlan({ workflowRunId: RUN_ID, project }).reuse, true);
  // 冻结副本文件根本不在（或不是 JSON）不是「旧版冻结」，沿用原来的 --tasks 文案，别把用户引去做迁移
  fs.rmSync(frozenPath);
  assert.throws(() => setup.buildPlan({ workflowRunId: RUN_ID, project }), { message: '--tasks is required; explicitly provide the frozen upstream tasks.json' });
});

test('cos-tdd-init rejects malformed skill names and accepts array overrides', () => {
  const project = tempDir();
  fs.copyFileSync(FIXTURE_TASKS, path.join(project, 'tasks.json'));
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  assert.throws(() => setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1', tasks: path.join(project, 'tasks.json'), checkerCommands: [],
    skillOverrides: { 'pre-L1': '../bad' },
  }), /skill name/);
  const plan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1', tasks: path.join(project, 'tasks.json'), checkerCommands: [],
    skillOverrides: { 'post-L1': ['team:a', 'team:b'] },
  });
  assert.deepEqual(plan.configTarget.extensions['post-L1'], ['team:a', 'team:b']);
});

test('cos-tdd-init accepts an existing non-empty YAML design reference without inspecting its content', () => {
  const project = tempDir();
  const designRef = '.cospowers/feature/design/output/settings.yaml';
  const design = path.join(project, designRef);
  fs.mkdirSync(path.dirname(design), { recursive: true });
  fs.writeFileSync(design, 'deliberately not parsed: [\n', 'utf8');
  const tasks = read(FIXTURE_TASKS);
  tasks.tasks[0].designRefs = [designRef];
  const tasksPath = path.join(project, 'tasks.json');
  fs.writeFileSync(tasksPath, `${JSON.stringify(tasks, null, 2)}\n`, 'utf8');

  const plan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L2', tasks: tasksPath,
    checkerCommands: ['L1=node -e "process.exit(0)"', 'L2=node -e "process.exit(0)"'],
    skillOverrides: { 'pre-L2': 'team:deploy', 'test-L2': 'team:run-tests', 'post-L2': 'team:analyze' },
  });
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });

  assert.deepEqual(read(receipt.tasks).tasks[0].designRefs, [designRef]);
});

test('custom test-L2 leaves framework/testConfig unbound and rejects --framework', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"', 'test:component': 'node -e "process.exit(0)"' } }, null, 2)}\n`);
  const plan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L2', tasks: FIXTURE_TASKS,
    checkerCommands: ['L1=node -e "process.exit(0)"', 'L2=node -e "process.exit(0)"'],
    skillOverrides: { 'pre-L2': 'team:deploy', 'test-L2': 'team:run-tests', 'post-L2': 'team:analyze' },
  });
  assert.equal(plan.framework, null);
  assert.equal(plan.paths.testConfig, null);
  assert.equal(plan.confirmations.some((item) => item.id === 'test-framework'), false);
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  assert.equal(receipt.testConfig, null);
  assert.equal(read(projectLayout(project, RUN_ID).initReceiptPath).testConfig, null);
  assert.deepEqual(read(receipt.config).levelInputs.L2.execute, { initialTaskType: 'testing', retryTaskType: 'coding' });
  assert.deepEqual(read(receipt.tasks), read(FIXTURE_TASKS));

  assert.throws(() => setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L2', framework: 'mcp', tasks: FIXTURE_TASKS,
    checkerCommands: ['L1=node -e "process.exit(0)"', 'L2=node -e "process.exit(0)"'],
    skillOverrides: { 'pre-L2': 'team:deploy', 'test-L2': 'team:run-tests', 'post-L2': 'team:analyze' },
  }), /--framework only applies to L2 with --test-L2 cospowers-tdd-loop:auto-test/);
});

test('cos-tdd-init accepts frozen tasks with empty designRefs arrays', () => {
  const project = tempDir();
  const tasks = read(FIXTURE_TASKS);
  tasks.tasks[0].designRefs = [];
  const tasksPath = path.join(project, 'tasks.json');
  fs.writeFileSync(tasksPath, `${JSON.stringify(tasks, null, 2)}\n`, 'utf8');

  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: ['L1=node -e "process.exit(0)"'] });
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });

  assert.deepEqual(read(receipt.tasks).tasks[0].designRefs, []);
  // 只给 --checker-command 的项目走 custom：无 testRequirements → none，不报错
  assert.equal(read(receipt.tasks).testScopes.runner, 'custom');
  assert.equal(read(receipt.tasks).testScopes.tasks['TASK-001'].kind, 'none');
});

test('test-L2=auto-test requires --framework and rejects auto detection', () => {
  const project = tempDir();
  assert.throws(() => setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L2', tasks: FIXTURE_TASKS,
    checkerCommands: ['L1=node -e "process.exit(0)"', 'L2=node -e "process.exit(0)"'],
    skillOverrides: { 'pre-L2': 'team:deploy', 'test-L2': 'cospowers-tdd-loop:auto-test', 'post-L2': 'team:analyze' },
  }), /--test-L2 cospowers-tdd-loop:auto-test requires --framework mcp\|rf\|claw/);
  assert.throws(() => setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L2', framework: 'auto', tasks: FIXTURE_TASKS,
    checkerCommands: ['L1=node -e "process.exit(0)"', 'L2=node -e "process.exit(0)"'],
    skillOverrides: { 'pre-L2': 'team:deploy', 'test-L2': 'cospowers-tdd-loop:auto-test', 'post-L2': 'team:analyze' },
  }), /--framework must be mcp, rf or claw/);
});

test('test-L2=auto-test with --framework=mcp binds framework/testConfig and generates config.yaml', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"', 'test:component': 'node -e "process.exit(0)"' } }, null, 2)}\n`);
  const plan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1,L2', framework: 'mcp', tasks: FIXTURE_TASKS,
    checkerCommands: ['L1=node -e "process.exit(0)"', 'L2=node -e "process.exit(0)"'],
    skillOverrides: { 'pre-L2': 'team:deploy', 'test-L2': 'cospowers-tdd-loop:auto-test', 'post-L2': 'team:analyze' },
  });
  const layout = projectLayout(project, RUN_ID);
  assert.equal(plan.framework, 'mcp');
  assert.equal(plan.paths.testConfig, layout.autoTestConfigPath);
  assert.deepEqual(plan.configTarget.levelInputs.L1.execute, { initialTaskType: 'coding', retryTaskType: 'coding' });
  assert.deepEqual(plan.configTarget.levelInputs.L2.execute, {
    initialTaskType: 'testing', retryTaskType: 'coding',
    framework: 'mcp', testConfig: '.cospowers/rules/6-tdd-loop/auto-test/config.yaml',
  });
  assert.equal(plan.runtimeRequirements.qianliuToken.required, true);
  assert.ok(plan.runtimeRequirements.missingTestConfigFields.length > 0);
  const tf = plan.confirmations.find((item) => item.id === 'test-framework');
  assert.ok(tf && tf.message.includes('mcp'));
  const mc = plan.confirmations.find((item) => item.id === 'mcp-qianliu-ci');
  assert.ok(mc && mc.message.includes('qianliu-ci'));

  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  assert.equal(receipt.mcp.present, true);
  assert.equal(receipt.mcp.changed, true);
  assert.equal(receipt.mcp.configPath, mcpClaudeJson());
  const claudeConfig = read(mcpClaudeJson());
  assert.ok(claudeConfig.mcpServers && claudeConfig.mcpServers['qianliu-ci']);
  assert.equal(claudeConfig.mcpServers['qianliu-ci'].type, 'streamableHttp');
  assert.equal(receipt.testConfig, layout.autoTestConfigPath);
  assert.equal(read(layout.initReceiptPath).testConfig, layout.autoTestConfigPath);
  const template = fs.readFileSync(layout.autoTestConfigPath, 'utf8');
  assert.match(template, /^framework: mcp/m);
  assert.match(template, /testbed:/);
  assert.match(template, /tp_task:/);
});

test('existing config.yaml template is preserved on non-force apply and rebuilt with --force', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"', 'test:component': 'node -e "process.exit(0)"' } }, null, 2)}\n`);
  const args = () => ({
    workflowRunId: RUN_ID, project, levels: 'L2', framework: 'mcp', tasks: FIXTURE_TASKS,
    checkerCommands: ['L1=node -e "process.exit(0)"', 'L2=node -e "process.exit(0)"'],
    skillOverrides: { 'pre-L2': 'team:deploy', 'test-L2': 'cospowers-tdd-loop:auto-test', 'post-L2': 'team:analyze' },
  });
  const plan = setup.buildPlan(args());
  setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  const configPath = projectLayout(project).autoTestConfigPath;
  fs.appendFileSync(configPath, '\n# user-filled marker\n', 'utf8');

  const preservedPlan = setup.buildPlan(args());
  assert.ok(preservedPlan.preservedAssets.includes(configPath), 'existing template must be preserved');
  setup.applyPlan(preservedPlan, { confirm: preservedPlan.planDigest, force: false });
  assert.match(fs.readFileSync(configPath, 'utf8'), /user-filled marker/, 'non-force apply must keep the filled template');

  const forced = setup.buildPlan({ ...args(), force: true });
  setup.applyPlan(forced, { confirm: forced.planDigest, force: true });
  assert.doesNotMatch(fs.readFileSync(configPath, 'utf8'), /user-filled marker/, '--force must rebuild the template');
});

test('init refuses a missing explicit task input instead of reusing stale frozen tasks', () => {
  const project = tempDir();
  const staleTasks = projectLayout(project, RUN_ID).tasksPath;
  fs.mkdirSync(path.dirname(staleTasks), { recursive: true });
  fs.copyFileSync(FIXTURE_TASKS, staleTasks);
  assert.throws(() => setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1', checkerCommands: [],
  }), /--tasks is required/);
  assert.throws(() => setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1', tasks: path.join(project, 'missing-tasks.json'), checkerCommands: [],
  }), /--tasks input does not exist/);

});

test('init verifies confirmed task content before writing project assets', () => {
  const project = tempDir();
  const tasks = path.join(project, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, tasks);
  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks, checkerCommands: ['L1=node -e "process.exit(0)"'] });
  fs.appendFileSync(tasks, '\n');
  assert.throws(() => setup.applyPlan(plan, { confirm: plan.planDigest, force: false }), /tasks input changed after confirmation/);
  assert.equal(fs.existsSync(plan.paths.config), false);

  const missingProject = tempDir();
  const missingTasks = path.join(missingProject, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, missingTasks);
  const missingPlan = setup.buildPlan({ workflowRunId: RUN_ID, project: missingProject, levels: 'L1', tasks: missingTasks, checkerCommands: ['L1=node -e "process.exit(0)"'] });
  fs.unlinkSync(missingTasks);
  assert.throws(() => setup.applyPlan(missingPlan, { confirm: missingPlan.planDigest, force: false }), /tasks input disappeared after confirmation/);
  assert.equal(fs.existsSync(missingPlan.paths.config), false);
});

test('level init and project doctor both reject an unresolved required checker', () => {
  const project = tempDir();
  fs.copyFileSync(FIXTURE_TASKS, path.join(project, 'tasks.json'));
  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: path.join(project, 'tasks.json'), checkerCommands: ['L1=node -e "process.exit(0)"'] });
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  fs.unlinkSync(receipt.generatedCheckers[0]);
  assert.throws(() => manager.initState({
    statePath: manager.projectLayout(project, RUN_ID).statePath, configPath: receipt.config, tasksPath: receipt.tasks,
    projectRoot: project, pluginRoot: ROOT, workflowRunId: RUN_ID, sourceIdentity: 'source:v1',
  }), /required checker unresolved/);
  const doctor = runDoctor({ project, config: receipt.config, tasks: receipt.tasks, workflowRunId: RUN_ID });
  assert.equal(doctor.ok, false);
  assert.ok(doctor.checks.some((item) => item.id === 'checkers-L1' && item.status === 'fail'));
});

test('workflow accepts only init-owned inputs and canonical run artifact paths', () => {
  const project = tempDir();
  fs.copyFileSync(FIXTURE_TASKS, path.join(project, 'tasks.json'));
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { test: 'node -e "process.exit(0)"' } }, null, 2)}\n`);
  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: path.join(project, 'tasks.json'), checkerCommands: [] });
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  const layout = manager.projectLayout(project, RUN_ID);
  const alternateConfig = path.join(project, 'alternate-config.json');
  fs.copyFileSync(receipt.config, alternateConfig);

  assert.throws(() => manager.initState({
    statePath: layout.statePath, configPath: alternateConfig, tasksPath: receipt.tasks,
    projectRoot: project, pluginRoot: ROOT, workflowRunId: RUN_ID, sourceIdentity: 'source:v1',
  }), /config must come from cos-tdd-init/);
  assert.throws(() => manager.initState({
    statePath: path.join(project, 'state.json'), configPath: receipt.config, tasksPath: receipt.tasks,
    projectRoot: project, pluginRoot: ROOT, workflowRunId: RUN_ID, sourceIdentity: 'source:v1',
  }), /state must be <docsRoot>\/6-tdd-loop\/output/);

  manager.initState({
    statePath: layout.statePath, configPath: receipt.config, tasksPath: receipt.tasks,
    projectRoot: project, pluginRoot: ROOT, workflowRunId: RUN_ID, sourceIdentity: 'source:v1',
  });
  const action = manager.nextAction(layout.statePath);
  for (const key of ['artifactRoot', 'envelopePath', 'resultPath', 'pevStatePath', 'fragmentsPath', 'verdictProofPath']) {
    assert.ok(action[key].startsWith(`${layout.runRoot}${path.sep}`), `${key} must stay in the canonical run root`);
  }
  assert.equal(read(action.envelopePath).resultPath, action.resultPath);
  const tampered = read(layout.statePath);
  tampered.activeAction.resultPath = path.join(project, 'outside-result.json');
  fs.writeFileSync(layout.statePath, `${JSON.stringify(tampered, null, 2)}\n`);
  assert.throws(() => manager.nextAction(layout.statePath), /active action resultPath does not match/);
  tampered.activeAction.resultPath = action.resultPath;
  fs.writeFileSync(layout.statePath, `${JSON.stringify(tampered, null, 2)}\n`);
  assert.throws(() => manager.report(layout.statePath, path.join(project, 'final-result.json')), /final result must be <run-root>/);

  const config = read(receipt.config);
  config.checkerRoots = [path.join(project, 'outside-checkers')];
  fs.writeFileSync(receipt.config, `${JSON.stringify(config, null, 2)}\n`);
  const doctor = runDoctor({ project, workflowRunId: RUN_ID });
  assert.equal(doctor.ok, false);
  assert.ok(doctor.checks.some((item) => item.id === 'config' && item.status === 'fail'));
});

test('Claude Code and Codex expose exactly the five user-facing skills', () => {
  assert.deepEqual(PUBLIC_SKILLS, [
    'cos-tdd-init', 'cos-tdd-development', 'cos-code-review', 'cos-merge-branch', 'qianliu-tp',
  ]);
  assert.equal(INTERNAL_SKILLS.length, 18);
  const publicSkills = new Set(PUBLIC_SKILLS);
  const declaredSkills = new Set([...PUBLIC_SKILLS, ...INTERNAL_SKILLS]);
  const skillRoot = path.join(ROOT, 'skills');
  const installedSkills = fs.readdirSync(skillRoot).sort().filter((name) => (
    fs.existsSync(path.join(skillRoot, name, 'SKILL.md'))
  ));
  assert.deepEqual([...declaredSkills].sort(), installedSkills);
  for (const name of installedSkills) {
    const skillFile = path.join(skillRoot, name, 'SKILL.md');
    const skill = fs.readFileSync(skillFile, 'utf8');
    const openaiFile = path.join(skillRoot, name, 'agents', 'openai.yaml');
    assert.ok(fs.existsSync(openaiFile), `${name} needs Codex agents/openai.yaml`);
    const openai = fs.readFileSync(openaiFile, 'utf8');
    if (publicSkills.has(name)) {
      assert.doesNotMatch(skill, /^user-invocable:\s*false$/m, `${name} should be public in Claude Code`);
      assert.doesNotMatch(openai, /allow_implicit_invocation:\s*false/, `${name} should be public in Codex`);
    } else {
      assert.match(skill, /^user-invocable:\s*false$/m, `${name} should be hidden in Claude Code`);
      assert.match(openai, /allow_implicit_invocation:\s*false/, `${name} should be internal in Codex`);
    }
  }
  assert.ok(fs.existsSync(path.join(ROOT, '.claude-plugin', 'plugin.json')));
  assert.ok(fs.existsSync(path.join(ROOT, '.codex-plugin', 'plugin.json')));
});

test('Go L1/L2 default command is scoped to the tasks writeScope aggregate', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'go.mod'), 'module example.com/demo\n');
  const tasks = {
    protocolVersion: '3.0', immutable: true,
    tasks: [
      { id: 'TASK-001', objective: 'implement quota', outputs: ['internal/quota/service.go'], dependencies: [], writeScope: ['internal/quota/service.go', 'internal/quota/service_test.go', 'internal/handler/handler.go'] },
      { id: 'TASK-002', objective: 'implement handler', outputs: ['internal/handler/handler.go'], dependencies: ['TASK-001'], writeScope: ['internal/handler/handler.go'] },
    ],
  };
  const tasksPath = path.join(project, 'tasks.json');
  fs.writeFileSync(tasksPath, `${JSON.stringify(tasks, null, 2)}\n`);

  const plan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1,L2', tasks: tasksPath, checkerCommands: [],
    skillOverrides: { 'pre-L2': 'team:deploy', 'test-L2': 'team:run-tests', 'post-L2': 'team:analyze' },
  });
  assert.equal(plan.checkerCommands.L1.command, 'go test ./internal/handler/... ./internal/quota/...');
  assert.equal(plan.checkerCommands.L1.source, 'tasks.json#writeScope');
  assert.equal(plan.checkerCommands.L1.confidence, 'high');
  assert.equal(plan.checkerCommands.L2, undefined, 'L2 defaults to brief gate even for a Go project');
  assert.deepEqual(plan.briefCheckers, ['L2']);
  assert.deepEqual(plan.testScopes, {
    runner: 'go', checker: 'unit-tests',
    tasks: {
      'TASK-001': { kind: 'scoped', argv: ['go', 'test', './internal/handler/...', './internal/quota/...'], testPaths: ['internal/handler', 'internal/quota'] },
      'TASK-002': { kind: 'scoped', argv: ['go', 'test', './internal/handler/...'], testPaths: ['internal/handler'] },
    },
  });

  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  assert.deepEqual(read(receipt.tasks).testScopes, plan.testScopes, 'frozen copy carries the derived per-task scopes');
  assert.deepEqual(withoutTestScopes(read(receipt.tasks)), tasks);
  const unitScript = fs.readFileSync(receipt.generatedCheckers[0], 'utf8');
  assert.match(unitScript, /go test \.\/internal\/handler\/\.\.\. \.\/internal\/quota\/\.\.\./);
  const funcScript = fs.readFileSync(receipt.generatedCheckers[1], 'utf8');
  assert.doesNotMatch(funcScript, /go test/);
  assert.match(funcScript, /executionStatus/);
});

test('aggregateGoTestCommand keeps only non-root .go packages and prunes descendants', () => {
  const tasks = (writeScope) => ({ tasks: [{ writeScope }] });
  assert.equal(setup.aggregateGoTestCommand(tasks([
    'internal/quota/service.go', 'internal/quota/sub/handler.go', 'internal/quota/service_test.go',
  ])), 'go test ./internal/quota/...');
  assert.equal(setup.aggregateGoTestCommand(tasks(['main.go', 'internal/quota/service.go'])), 'go test ./internal/quota/...');
  assert.equal(setup.aggregateGoTestCommand(tasks(['internal/my dir/x.go', 'internal/quota/service.go'])), 'go test ./internal/quota/...');
  assert.equal(setup.aggregateGoTestCommand(tasks(['main.go'])), 'go test ./');
  assert.equal(setup.aggregateGoTestCommand(tasks(['docs/README.md', 'config.yaml'])), null);
  assert.equal(setup.aggregateGoTestCommand({ tasks: [{ writeScope: [] }, {}] }), null);
});

test('detectGoResourceLimits injects a default Go cap when env is unset and honors user env when set', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'go.mod'), 'module example.com/demo\n');
  const saved = { GOFLAGS: process.env.GOFLAGS, GOMAXPROCS: process.env.GOMAXPROCS };
  try {
    delete process.env.GOFLAGS;
    delete process.env.GOMAXPROCS;
    let limits = setup.detectGoResourceLimits(project);
    assert.deepEqual(limits, { concurrency: 2, env: { GOFLAGS: '-p=2', GOMAXPROCS: '2' }, fromEnv: false });

    process.env.GOFLAGS = '-mod=vendor';
    delete process.env.GOMAXPROCS;
    limits = setup.detectGoResourceLimits(project);
    assert.equal(limits.concurrency, 2);
    assert.equal(limits.fromEnv, false);
    assert.deepEqual(limits.env, { GOFLAGS: '-mod=vendor -p=2', GOMAXPROCS: '2' });

    process.env.GOFLAGS = '-mod=vendor -p=1';
    delete process.env.GOMAXPROCS;
    limits = setup.detectGoResourceLimits(project);
    assert.deepEqual(limits, { concurrency: 1, env: {}, fromEnv: true });

    delete process.env.GOFLAGS;
    process.env.GOMAXPROCS = '4';
    limits = setup.detectGoResourceLimits(project);
    assert.deepEqual(limits, { concurrency: 4, env: {}, fromEnv: true });
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('cos-tdd-init writes resourceLimits into config and injects Go env cap into checker', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'go.mod'), 'module example.com/demo\n');
  fs.copyFileSync(FIXTURE_TASKS, path.join(project, 'tasks.json'));
  const saved = { GOFLAGS: process.env.GOFLAGS, GOMAXPROCS: process.env.GOMAXPROCS };
  try {
    delete process.env.GOFLAGS;
    delete process.env.GOMAXPROCS;
    const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: path.join(project, 'tasks.json'), checkerCommands: [] });
    assert.equal(plan.resourceLimits.maxParallelTasks, 3);
    assert.equal(plan.resourceLimits.go.concurrency, 2);
    assert.deepEqual(plan.resourceLimits.go.env, { GOFLAGS: '-p=2', GOMAXPROCS: '2' });
    assert.equal(plan.confirmations.some((item) => item.id === 'resource-limits'), true);
    assert.match(plan.confirmations.find((item) => item.id === 'resource-limits').message, /注入默认并发上限/);

    const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
    assert.deepEqual(read(receipt.config).resourceLimits, plan.resourceLimits);
    const unitScript = fs.readFileSync(receipt.generatedCheckers[0], 'utf8');
    assert.match(unitScript, /const goEnv = \{"GOFLAGS":"-p=2","GOMAXPROCS":"2"\};/);
    assert.match(unitScript, /env: \{ \.\.\.process\.env, \.\.\.goEnv \}/);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('Go L1 keeps full go test ./... when tasks have no writeScope', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'go.mod'), 'module example.com/demo\n');
  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: FIXTURE_TASKS, checkerCommands: [] });
  assert.equal(plan.checkerCommands.L1.command, 'go test ./...');
  assert.equal(plan.checkerCommands.L1.source, 'go.mod');
});

test('Go L1 falls back to go test ./... when no writeScope entry is a usable Go package', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'go.mod'), 'module example.com/demo\n');
  const tasks = {
    protocolVersion: '3.0', immutable: true,
    tasks: [
      { id: 'TASK-001', objective: 'quota', outputs: ['internal/my dir/x.go'], dependencies: [], writeScope: ['internal/my dir/x.go'] },
    ],
  };
  const tasksPath = path.join(project, 'tasks.json');
  fs.writeFileSync(tasksPath, `${JSON.stringify(tasks, null, 2)}\n`);
  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  assert.equal(plan.checkerCommands.L1.command, 'go test ./...');
  assert.equal(plan.checkerCommands.L1.source, 'go.mod');
  // 聚合 shell 串拒绝含空格的包，但 argv 逐项进 spawn，per-task scope 照常保真
  assert.deepEqual(plan.testScopes.tasks['TASK-001'], { kind: 'scoped', argv: ['go', 'test', './internal/my dir/...'], testPaths: ['internal/my dir'] });
});

test('explicit --checker-command overrides the writeScope-scoped Go default', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'go.mod'), 'module example.com/demo\n');
  const tasks = {
    protocolVersion: '3.0', immutable: true,
    tasks: [
      { id: 'TASK-001', objective: 'quota', outputs: ['internal/quota/service.go'], dependencies: [], writeScope: ['internal/quota/service.go'] },
    ],
  };
  const tasksPath = path.join(project, 'tasks.json');
  fs.writeFileSync(tasksPath, `${JSON.stringify(tasks, null, 2)}\n`);
  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: ['L1=go test ./...'] });
  assert.equal(plan.checkerCommands.L1.command, 'go test ./...');
  assert.equal(plan.checkerCommands.L1.source, 'user override');
  assert.equal(plan.testScopes.runner, 'custom', 'user override always maps to the custom runner');
  assert.equal(plan.testScopes.tasks['TASK-001'].kind, 'none');
});

test('L2 needs no detected checker command and defaults to an execute-brief gate', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"' } }, null, 2)}\n`);
  const plan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1,L2', tasks: FIXTURE_TASKS, checkerCommands: [],
    skillOverrides: { 'test-L2': 'team:run-tests' },
  });
  assert.equal(plan.checkerCommands.L1.command, 'npm run test:unit');
  assert.equal(plan.checkerCommands.L2, undefined);
  assert.deepEqual(plan.briefCheckers, ['L2']);
  const reminder = plan.confirmations.find((item) => item.id === 'checker-reminder-L2');
  assert.ok(reminder && reminder.message.includes('brief'));

  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  const funcScript = fs.readFileSync(receipt.generatedCheckers.find((file) => file.endsWith('functional-tests.sh')), 'utf8');
  assert.doesNotMatch(funcScript, /const command = /);
  assert.match(funcScript, /execute brief/);
  assert.match(funcScript, /executionStatus/);
});

test('L2 --checker-command keeps functional-tests in command mode', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"' } }, null, 2)}\n`);
  const plan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L2', tasks: FIXTURE_TASKS,
    checkerCommands: ['L2=node -e "process.exit(0)"'],
    skillOverrides: { 'test-L2': 'team:run-tests' },
  });
  assert.deepEqual(plan.briefCheckers, []);
  assert.equal(plan.checkerCommands.L2.command, 'node -e "process.exit(0)"');
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  const funcScript = fs.readFileSync(receipt.generatedCheckers[0], 'utf8');
  assert.match(funcScript, /const command = /);
  assert.doesNotMatch(funcScript, /execute brief/);
});

test('functional-tests brief gate maps executionStatus to pass and strictly fails without a brief', () => {
  const project = tempDir();
  const cap = path.join(project, 'capability-result.json');
  const exec = path.join(project, 'execute-result.json');
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: {} }, null, 2)}\n`);
  const plan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L2', tasks: FIXTURE_TASKS, checkerCommands: [],
    skillOverrides: { 'test-L2': 'team:run-tests' },
  });
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  const gateScript = receipt.generatedCheckers[0];
  if (!hasSh()) return;
  const runGate = (briefPath) => {
    const args = ['sh', gateScript, project, cap, exec];
    if (briefPath) args.push(briefPath);
    return spawnSync(args[0], args.slice(1), { encoding: 'utf8' });
  };
  const brief = (executionStatus, analysis) => ({
    protocolVersion: '3.0', level: 'L2', runId: 'wf:L2:attempt-1', round: 1, taskType: 'testing',
    capability: 'team:run-tests', sourceIdentity: 'source:v1', executionStatus,
    summary: { total: 3, passed: executionStatus === 'succeeded' ? 3 : 1, failed: executionStatus === 'succeeded' ? 0 : 2, skipped: 0 },
    analysis, caseStatusPath: null, generatedAt: new Date().toISOString(),
  });
  const green = path.join(project, 'green-brief.json');
  fs.writeFileSync(green, `${JSON.stringify(brief('succeeded', ['所有用例通过 (passed=3)']))}\n`);
  const greenRun = runGate(green);
  assert.equal(greenRun.status, 0, greenRun.stderr);
  assert.equal(JSON.parse(greenRun.stdout).pass, true);

  const red = path.join(project, 'red-brief.json');
  fs.writeFileSync(red, `${JSON.stringify(brief('failed', ['2/3 用例失败 (passed=1)']))}\n`);
  const redRun = runGate(red);
  assert.equal(JSON.parse(redRun.stdout).pass, false);
  assert.deepEqual(JSON.parse(redRun.stdout).findings, ['2/3 用例失败 (passed=1)']);

  const missing = runGate(null);
  assert.equal(JSON.parse(missing.stdout).pass, false, 'missing brief must strictly fail');
  assert.match(JSON.parse(missing.stdout).findings[0], /严格门禁/);
});

test('cos-tdd-init regeneration merges and preserves user config fields without --force', () => {
  const project = tempDir();
  const tasksPath = path.join(project, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, tasksPath);
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"', 'test:component': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  const firstPlan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1,L2', tasks: tasksPath, checkerCommands: [],
    skillOverrides: { 'pre-L2': 'team:deploy', 'test-L2': 'team:run-tests', 'post-L2': 'team:analyze' },
  });
  setup.applyPlan(firstPlan, { confirm: firstPlan.planDigest, force: false });

  const configPath = projectLayout(project).configPath;
  const custom = read(configPath);
  custom.maxTotalRounds = 20;
  custom.stagnationLimit = 5;
  custom.extensions['pre-L2'] = 'acme:preflight';
  custom.resourceLimits = { maxParallelTasks: 1 };
  fs.writeFileSync(configPath, `${JSON.stringify(custom, null, 2)}\n`);

  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1,L2', tasks: tasksPath, checkerCommands: [] });
  assert.deepEqual(plan.configMerge.preserved, ['maxTotalRounds', 'stagnationLimit', 'extensions', 'resourceLimits']);
  assert.equal(plan.confirmations.some((item) => item.id === 'merge-config'), true);
  assert.equal(plan.confirmations.some((item) => item.id === 'overwrite'), false);

  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  const merged = read(receipt.config);
  assert.equal(merged.maxTotalRounds, 20);
  assert.equal(merged.stagnationLimit, 5);
  assert.equal(merged.extensions['pre-L2'], 'acme:preflight');
  assert.deepEqual(merged.resourceLimits, { maxParallelTasks: 1 });
  assert.deepEqual(merged.levels, ['L1', 'L2']);
  assert.deepEqual(merged.checkerRoots, ['.cospowers/rules/6-tdd-loop/checkers']);
  assert.deepEqual(merged.levelInputs.L1.execute, { initialTaskType: 'coding', retryTaskType: 'coding' });
  assert.deepEqual(merged.levelInputs.L2.execute, { initialTaskType: 'testing', retryTaskType: 'coding' });

  const noOp = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  assert.equal(noOp.configWritten, false);
});

test('cos-tdd-init regeneration preserves levelInputs.L1.execute.noRun without --force', () => {
  const project = tempDir();
  const tasksPath = path.join(project, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, tasksPath);
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  const firstPlan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  setup.applyPlan(firstPlan, { confirm: firstPlan.planDigest, force: false });

  const configPath = projectLayout(project).configPath;
  const custom = read(configPath);
  custom.levelInputs.L1.execute.noRun = true;
  fs.writeFileSync(configPath, `${JSON.stringify(custom, null, 2)}\n`);

  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  assert.deepEqual(plan.configMerge.preservedNoRunLevels, ['L1']);
  assert.equal(plan.confirmations.some((item) => item.id === 'merge-config'), true);

  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  const merged = read(receipt.config);
  assert.equal(merged.levelInputs.L1.execute.noRun, true);

  const noOp = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  assert.equal(noOp.configWritten, false);
});

test('cos-tdd-init regeneration preserves multi-skill extension arrays without --force', () => {
  const project = tempDir();
  const tasksPath = path.join(project, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, tasksPath);
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"', 'test:component': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  const firstPlan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1,L2', tasks: tasksPath, checkerCommands: [],
    skillOverrides: { 'pre-L2': 'team:deploy', 'test-L2': 'team:run-tests', 'post-L2': 'team:analyze' },
  });
  setup.applyPlan(firstPlan, { confirm: firstPlan.planDigest, force: false });

  const configPath = projectLayout(project).configPath;
  const custom = read(configPath);
  custom.extensions['finally-L2'] = ['team:a', 'team:b'];
  fs.writeFileSync(configPath, `${JSON.stringify(custom, null, 2)}\n`);

  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1,L2', tasks: tasksPath, checkerCommands: [] });
  assert.ok(plan.configMerge.preserved.includes('extensions'));
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  const merged = read(receipt.config);
  assert.deepEqual(merged.extensions['finally-L2'], ['team:a', 'team:b']);
  assert.equal(merged.extensions['finally-L1'], null);
});

test('cos-tdd-init --force rebuild discards user config fields', () => {
  const project = tempDir();
  const tasksPath = path.join(project, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, tasksPath);
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  const firstPlan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  setup.applyPlan(firstPlan, { confirm: firstPlan.planDigest, force: false });

  const configPath = projectLayout(project).configPath;
  const custom = read(configPath);
  custom.maxTotalRounds = 99;
  custom.extensions['pre-L1'] = 'acme:preflight';
  custom.resourceLimits = { maxParallelTasks: 1 };
  fs.writeFileSync(configPath, `${JSON.stringify(custom, null, 2)}\n`);

  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [], force: true });
  assert.equal(plan.configMerge, null);
  assert.equal(plan.confirmations.some((item) => item.id === 'overwrite'), true);
  assert.equal(plan.confirmations.some((item) => item.id === 'merge-config'), false);

  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: true });
  const rebuilt = read(receipt.config);
  assert.equal(rebuilt.maxTotalRounds, 3);
  assert.equal(rebuilt.stagnationLimit, 2);
  assert.equal(rebuilt.extensions['pre-L1'], null);
  assert.equal(rebuilt.resourceLimits.maxParallelTasks, 3);
});

test('cos-tdd-init refuses a non-mergeable existing config without --force', () => {
  const project = tempDir();
  const tasksPath = path.join(project, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, tasksPath);
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  const firstPlan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  setup.applyPlan(firstPlan, { confirm: firstPlan.planDigest, force: false });

  const configPath = projectLayout(project).configPath;
  fs.writeFileSync(configPath, 'not valid json {\n');

  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  assert.equal(plan.configMerge, null);
  assert.throws(() => setup.applyPlan(plan, { confirm: plan.planDigest, force: false }), /refusing to overwrite existing outputs/);
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: true });
  assert.equal(read(receipt.config).maxTotalRounds, 3);
});

test('cos-tdd-init explicit --checker-command rewrites the existing checker script but keeps a customized gate', () => {
  const project = tempDir();
  const tasksPath = path.join(project, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, tasksPath);
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  const firstPlan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  setup.applyPlan(firstPlan, { confirm: firstPlan.planDigest, force: false });

  const layout = projectLayout(project, RUN_ID);
  const gatePath = path.join(layout.gatesRoot, 'L1', 'gate.json');
  const checkerPath = path.join(layout.checkerRoot, 'verifiers', 'unit-tests.sh');
  const customGate = { required: ['unit-tests', 'my-custom-checker'], max_rounds: 7 };
  fs.writeFileSync(gatePath, `${JSON.stringify(customGate, null, 2)}\n`);
  const customScript = '#!/bin/sh\n# user-customized\n';
  fs.writeFileSync(checkerPath, customScript, { mode: 0o755 });

  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: ['L1=node -e "process.exit(7)"'] });
  assert.deepEqual(plan.preservedAssets, [gatePath]);
  assert.deepEqual(plan.rewrittenCheckers, [checkerPath]);
  assert.equal(plan.confirmations.some((item) => item.id === 'checker-preserve-L1'), false);
  assert.equal(plan.confirmations.some((item) => item.id === 'checker-reminder-L1'), true);
  assert.equal(plan.confirmations.some((item) => item.id === 'overwrite'), false);

  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  assert.equal(fs.readFileSync(gatePath, 'utf8'), `${JSON.stringify(customGate, null, 2)}\n`);
  assert.match(fs.readFileSync(checkerPath, 'utf8'), /process\.exit\(7\)/);
  assert.equal(read(receipt.config).maxTotalRounds, 3);
});

test('cos-tdd-init without an explicit choice keeps the existing checker script', () => {
  const project = tempDir();
  const tasksPath = path.join(project, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, tasksPath);
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"' } }, null, 2)}\n`);
  const firstPlan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  setup.applyPlan(firstPlan, { confirm: firstPlan.planDigest, force: false });
  const checkerPath = path.join(projectLayout(project, RUN_ID).checkerRoot, 'verifiers', 'unit-tests.sh');
  fs.writeFileSync(checkerPath, '#!/bin/sh\n# kept\n', { mode: 0o755 });

  const plan = setup.buildPlan({ workflowRunId: 'second-run', project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  assert.ok(plan.preservedAssets.includes(checkerPath));
  assert.deepEqual(plan.rewrittenCheckers, []);
  const preserve = plan.confirmations.find((item) => item.id === 'checker-preserve-L1');
  assert.ok(preserve);
  assert.doesNotMatch(preserve.message, /直接修改/);
  setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  assert.equal(fs.readFileSync(checkerPath, 'utf8'), '#!/bin/sh\n# kept\n');
});

test('cos-tdd-init --refresh-checkers rewrites command checkers to this plan and leaves user-added checkers alone', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'go.mod'), 'module example.com/demo\n');
  const writeTasks = (pkg) => {
    const file = path.join(project, `tasks-${pkg}.json`);
    fs.writeFileSync(file, `${JSON.stringify({ protocolVersion: '3.0', immutable: true, tasks: [
      { id: 'TASK-001', objective: pkg, outputs: [`internal/${pkg}/a.go`], dependencies: [], writeScope: [`internal/${pkg}/a.go`, `internal/${pkg}/a_test.go`] },
    ] }, null, 2)}\n`);
    return file;
  };
  const first = setup.buildPlan({ workflowRunId: 'req-1', project, levels: 'L1', tasks: writeTasks('quota'), checkerCommands: [] });
  setup.applyPlan(first, { confirm: first.planDigest, force: false });
  const layout = projectLayout(project, 'req-1');
  const checkerPath = path.join(layout.checkerRoot, 'verifiers', 'unit-tests.sh');
  const gatePath = path.join(layout.gatesRoot, 'L1', 'gate.json');
  const userChecker = path.join(layout.checkerRoot, 'verifiers', 'my-custom-checker.sh');
  const customGate = `${JSON.stringify({ required: ['unit-tests', 'my-custom-checker'], max_rounds: 5 }, null, 2)}\n`;
  fs.writeFileSync(gatePath, customGate);
  fs.writeFileSync(userChecker, '#!/bin/sh\n# mine\n', { mode: 0o755 });

  const tasks2 = writeTasks('handler');
  const kept = setup.buildPlan({ workflowRunId: 'req-2', project, levels: 'L1', tasks: tasks2, checkerCommands: [] });
  const refreshed = setup.buildPlan({ workflowRunId: 'req-2', project, levels: 'L1', tasks: tasks2, checkerCommands: [], refreshCheckers: true });
  assert.notEqual(refreshed.planDigest, kept.planDigest, '--refresh-checkers is part of the confirmed plan');
  assert.deepEqual(refreshed.rewrittenCheckers, [checkerPath]);
  assert.equal(refreshed.testScopes.runner, 'go', 'choosing the default keeps per-task scoped runs');

  setup.applyPlan(refreshed, { confirm: refreshed.planDigest, force: false });
  assert.match(fs.readFileSync(checkerPath, 'utf8'), /go test \.\/internal\/handler\/\.\.\./);
  assert.equal(fs.readFileSync(gatePath, 'utf8'), customGate);
  assert.equal(fs.readFileSync(userChecker, 'utf8'), '#!/bin/sh\n# mine\n');
});

test('cos-tdd-init aligns gate.required with the chosen command: drops checkers init generated before, keeps user ones', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'go.mod'), 'module example.com/demo\n');
  const tasks = path.join(project, 'tasks.json');
  fs.writeFileSync(tasks, `${JSON.stringify({ protocolVersion: '3.0', immutable: true, tasks: [
    { id: 'TASK-001', objective: 'a', outputs: ['internal/a/a.go'], dependencies: [], writeScope: ['internal/a/a.go', 'internal/a/a_test.go'] },
  ] }, null, 2)}\n`);
  // 上个需求用了具名 checker；用户另外在 gate 里加了自己写的 checker 并改了 max_rounds
  const first = setup.buildPlan({ workflowRunId: 'req-1', project, levels: 'L1', tasks, checkerCommands: ['L1:unit-tests-go=go test ./...'] });
  setup.applyPlan(first, { confirm: first.planDigest, force: false });
  const layout = projectLayout(project, 'req-1');
  const gatePath = path.join(layout.gatesRoot, 'L1', 'gate.json');
  const named = path.join(layout.checkerRoot, 'verifiers', 'unit-tests-go.sh');
  fs.writeFileSync(path.join(layout.checkerRoot, 'verifiers', 'my-lint.sh'), '#!/bin/sh\n# mine\n', { mode: 0o755 });
  fs.writeFileSync(gatePath, `${JSON.stringify({ required: ['unit-tests-go', 'my-lint'], max_rounds: 5 }, null, 2)}\n`);

  const untouched = setup.buildPlan({ workflowRunId: 'req-2', project, levels: 'L1', tasks, checkerCommands: [] });
  assert.equal(untouched.gateUpdates, undefined, 'no choice made: gate stays as it is');
  assert.ok(untouched.preservedAssets.includes(gatePath));

  for (const [label, choice] of [['default', { refreshCheckers: true }], ['custom', { checkerCommands: ['L1=go test -count=1 ./...'] }]]) {
    fs.writeFileSync(gatePath, `${JSON.stringify({ required: ['unit-tests-go', 'my-lint'], max_rounds: 5 }, null, 2)}\n`);
    const plan = setup.buildPlan({ workflowRunId: `req-2-${label}`, project, levels: 'L1', tasks, checkerCommands: [], ...choice });
    assert.deepEqual(plan.gateUpdates, { L1: ['my-lint', 'unit-tests'] }, label);
    assert.equal(plan.preservedAssets.includes(gatePath), false, label);
    assert.ok(plan.confirmations.some((item) => item.id === 'gate-update-L1'), label);
    const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
    const gate = read(gatePath);
    assert.deepEqual(gate, { required: ['my-lint', 'unit-tests'], max_rounds: 5 }, label);
    assert.ok(gate.required.includes(read(receipt.tasks).testScopes.checker), `${label}: L1 init requires testScopes.checker in gate.required`);
    assert.ok(fs.existsSync(named), `${label}: the dropped checker script is left on disk`);
  }
});

test('cos-tdd-init on the same run: refresh preflight still reports the command, and a new command can be applied', () => {
  const project = tempDir();
  const tasksPath = path.join(project, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, tasksPath);
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"' } }, null, 2)}\n`);
  const first = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  const receipt = setup.applyPlan(first, { confirm: first.planDigest, force: false });
  const checkerPath = path.join(projectLayout(project, RUN_ID).checkerRoot, 'verifiers', 'unit-tests.sh');

  const reuse = setup.buildPlan({ workflowRunId: RUN_ID, project, checkerCommands: [] });
  assert.equal(reuse.reuse, true);
  assert.equal(reuse.checkerCommands, undefined, 'a reuse plan carries no command, so the preflight must not rely on it');

  const preflight = setup.buildPlan({ workflowRunId: RUN_ID, project, tasks: receipt.tasksSource, checkerCommands: [], refreshCheckers: true });
  assert.equal(preflight.reuse, undefined);
  assert.equal(typeof preflight.checkerCommands.L1.command, 'string');

  const changed = setup.buildPlan({ workflowRunId: RUN_ID, project, tasks: receipt.tasksSource, checkerCommands: ['L1=node -e "process.exit(9)"'] });
  setup.applyPlan(changed, { confirm: changed.planDigest, force: false });
  assert.match(fs.readFileSync(checkerPath, 'utf8'), /process\.exit\(9\)/);
});

test('init CLI accepts --refresh-checkers as a flag on plan and apply', () => {
  const { project, tasksPath } = autorunProject();
  const args = ['--project', project, '--workflow-run-id', RUN_ID, '--tasks', tasksPath, '--levels', 'L1', '--refresh-checkers'];
  const planned = initCli(['plan', ...args]);
  assert.equal(planned.status, 0, planned.stderr);
  const plan = JSON.parse(planned.stdout);
  assert.equal(plan.refreshCheckers, true);
  const applied = initCli(['apply', ...args, '--confirm', plan.planDigest]);
  assert.equal(applied.status, 0, applied.stderr);
  const mismatch = initCli(['apply', ...args.filter((item) => item !== '--refresh-checkers'), '--confirm', plan.planDigest]);
  assert.notEqual(mismatch.status, 0);
});

test('cos-tdd-init regeneration writes missing gate/Checker assets while preserving existing ones', () => {
  const project = tempDir();
  const tasksPath = path.join(project, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, tasksPath);
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"', 'test:component': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  const firstPlan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  setup.applyPlan(firstPlan, { confirm: firstPlan.planDigest, force: false });

  const layout = projectLayout(project, RUN_ID);
  const l1Gate = path.join(layout.gatesRoot, 'L1', 'gate.json');
  const customGate = { required: ['unit-tests'], max_rounds: 9 };
  fs.writeFileSync(l1Gate, `${JSON.stringify(customGate, null, 2)}\n`);

  const plan = setup.buildPlan({ workflowRunId: RUN_ID,
    project, levels: 'L1,L2', tasks: tasksPath, checkerCommands: [],
    skillOverrides: { 'pre-L2': 'team:deploy', 'test-L2': 'team:run-tests', 'post-L2': 'team:analyze' },
  });
  const l1Checker = path.join(layout.checkerRoot, 'verifiers', 'unit-tests.sh');
  assert.deepEqual([...plan.preservedAssets].sort(), [l1Gate, l1Checker].sort());

  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  assert.equal(fs.readFileSync(l1Gate, 'utf8'), `${JSON.stringify(customGate, null, 2)}\n`);
  const l2Gate = path.join(layout.gatesRoot, 'L2', 'gate.json');
  assert.ok(fs.existsSync(l2Gate));
  assert.equal(JSON.parse(fs.readFileSync(l2Gate, 'utf8')).max_rounds, 3);
  assert.ok(fs.existsSync(path.join(layout.checkerRoot, 'verifiers', 'functional-tests.sh')));
  assert.ok(fs.existsSync(path.join(layout.checkerRoot, 'verifiers', 'unit-tests.sh')));
});

test('cos-tdd-init --force rebuilds gate/Checker assets even when they exist', () => {
  const project = tempDir();
  const tasksPath = path.join(project, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, tasksPath);
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"' } }, null, 2)}\n`);

  const firstPlan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  setup.applyPlan(firstPlan, { confirm: firstPlan.planDigest, force: false });

  const layout = projectLayout(project, RUN_ID);
  const gatePath = path.join(layout.gatesRoot, 'L1', 'gate.json');
  fs.writeFileSync(gatePath, `${JSON.stringify({ required: ['unit-tests'], max_rounds: 9 }, null, 2)}\n`);

  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [], force: true });
  assert.deepEqual(plan.preservedAssets, []);
  assert.equal(plan.confirmations.some((item) => item.id === 'checker-reminder-L1'), true);
  assert.equal(plan.confirmations.some((item) => item.id === 'checker-preserve-L1'), false);

  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: true });
  assert.equal(JSON.parse(fs.readFileSync(gatePath, 'utf8')).max_rounds, 3);
});

test('aggregateGoTestCommand maps absolute writeScope back to ./pkg under projectRoot', () => {
  const doc = { tasks: [{ id: 'TASK-001', writeScope: ['/proj/common/quota_math.go', '/proj/common/quota_math_test.go'] }] };
  assert.equal(setup.aggregateGoTestCommand(doc, '/proj'), 'go test ./common/...');
  assert.equal(setup.aggregateGoTestCommand(doc), null, 'without projectRoot absolute entries are skipped');
  const relDoc = { tasks: [{ id: 'TASK-001', writeScope: ['common/quota_math.go', 'common/quota_math_test.go'] }] };
  assert.equal(setup.aggregateGoTestCommand(relDoc, '/proj'), 'go test ./common/...');
});

// ---- 逐 task 单测范围（冻结副本顶层 testScopes）----

function scopeDoc(...tasks) {
  return {
    protocolVersion: '3.0', immutable: true,
    tasks: tasks.map((task, index) => ({ id: `TASK-00${index + 1}`, objective: `task ${index + 1}`, outputs: [task.writeScope[0]], dependencies: [], ...task })),
  };
}
const derive = (doc, runner, extra = {}) => setup.deriveTestScopes(doc, { runner, checker: 'unit-tests', projectRoot: '/proj', ...extra }).testScopes;

test('deriveTestScopes maps package.json scripts to runners by their first token', () => {
  assert.equal(setup.packageScriptRunner('node --test test/'), 'node-test');
  assert.equal(setup.packageScriptRunner('  node   --test'), 'node-test');
  assert.equal(setup.packageScriptRunner('jest --ci'), 'jest');
  assert.equal(setup.packageScriptRunner('vitest run'), 'vitest');
  assert.equal(setup.packageScriptRunner('mocha test/'), 'node-other');
  assert.equal(setup.packageScriptRunner('cross-env NODE_ENV=test jest'), 'node-other', 'wrapped jest is not detectable by first token');
  assert.equal(setup.packageScriptRunner('node -e "process.exit(0)"'), 'node-other');
  assert.throws(() => setup.deriveTestScopes(scopeDoc({ writeScope: ['a.js'] }), { runner: 'mocha', checker: 'unit-tests' }), /unknown L1 runner/);
});

test('deriveTestScopes: go scopes by .go package directory (file and root cases)', () => {
  const scopes = derive(scopeDoc(
    { writeScope: ['internal/quota/service.go', 'internal/quota/service_test.go', 'internal/quota/sub/x.go', 'docs/README.md'] },
    { writeScope: ['main.go', 'cmd/app/main.go'] },
    { writeScope: ['internal/handler'] },
  ), 'go');
  assert.equal(scopes.runner, 'go');
  assert.equal(scopes.checker, 'unit-tests');
  assert.deepEqual(scopes.tasks['TASK-001'], { kind: 'scoped', argv: ['go', 'test', './internal/quota/...'], testPaths: ['internal/quota'] });
  // 根包与子目录混合：`./` 只测根包、`./cmd/app/...` 测子树，两者都要在 argv 里（testPaths 有 `.` 就必须跑到根包）
  assert.deepEqual(scopes.tasks['TASK-002'], { kind: 'scoped', argv: ['go', 'test', './', './cmd/app/...'], testPaths: ['.', 'cmd/app'] });
  assert.deepEqual(derive(scopeDoc({ writeScope: ['main.go'] }), 'go').tasks['TASK-001'].argv, ['go', 'test', './']);
  // writeScope 写项目根本身（绝对路径或 '.'）：是根包不是越界，不能被丢成 none / 报错
  const rootScoped = setup.deriveTestScopes(scopeDoc({ writeScope: ['/proj'], testRequirements: ['x'] }, { writeScope: ['.'] }), { runner: 'go', checker: 'unit-tests', projectRoot: '/proj' });
  assert.deepEqual(rootScoped.warnings, []);
  assert.deepEqual(rootScoped.testScopes.tasks['TASK-001'], { kind: 'scoped', argv: ['go', 'test', './'], testPaths: ['.'] });
  assert.deepEqual(rootScoped.testScopes.tasks['TASK-002'], { kind: 'scoped', argv: ['go', 'test', './'], testPaths: ['.'] });
  // 合同允许 writeScope 写目录：无扩展名条目按包目录收，不把这类 task 卡成报错
  assert.deepEqual(scopes.tasks['TASK-003'], { kind: 'scoped', argv: ['go', 'test', './internal/handler/...'], testPaths: ['internal/handler'] });
  // 聚合 checker 命令沿用旧行为：只认 .go 文件，目录条目不进聚合串
  assert.equal(setup.aggregateGoTestCommand(scopeDoc({ writeScope: ['internal/handler'] }), null), null);
});

test('deriveTestScopes: node-test scopes by .test. files and test/tests directories', () => {
  const scopes = derive(scopeDoc(
    { writeScope: ['src/quota.mjs', 'test/quota.test.mjs', 'test/quota.test.mjs'] },
    { writeScope: ['src/peer.mjs', 'tests/unit', 'src/test'] },
    { writeScope: ['src/helpers.mjs', 'test/fixtures/data.json'] },
  ), 'node-test');
  assert.deepEqual(scopes.tasks['TASK-001'], { kind: 'scoped', argv: ['node', '--test', 'test/quota.test.mjs'], testPaths: ['test/quota.test.mjs'] });
  assert.deepEqual(scopes.tasks['TASK-002'], { kind: 'scoped', argv: ['node', '--test', 'src/test', 'tests/unit'], testPaths: ['src/test', 'tests/unit'] });
  // 文件按文件名判，目录下的非 .test. 文件不算测试路径
  assert.equal(scopes.tasks['TASK-003'].kind, 'none');
});

test('deriveTestScopes: jest scopes by .test./.spec. files only and forwards through the package manager', () => {
  const doc = scopeDoc(
    { writeScope: ['src/quota.ts', 'src/quota.test.ts', 'src/__tests__/peer.spec.ts'] },
    { writeScope: ['src/other.ts', '__tests__', 'test'] },
  );
  const npm = derive(doc, 'jest', { pmArgv: ['npm', 'test'] });
  assert.deepEqual(npm.tasks['TASK-001'], {
    kind: 'scoped', argv: ['npm', 'test', '--', '--runTestsByPath', 'src/__tests__/peer.spec.ts', 'src/quota.test.ts'],
    testPaths: ['src/__tests__/peer.spec.ts', 'src/quota.test.ts'],
  });
  assert.equal(npm.tasks['TASK-002'].kind, 'none', 'jest has no directory rule');
  const yarn = derive(doc, 'jest', { pmArgv: ['yarn', 'test'] });
  assert.deepEqual(yarn.tasks['TASK-001'].argv, ['yarn', 'test', '--runTestsByPath', 'src/__tests__/peer.spec.ts', 'src/quota.test.ts'], 'yarn needs no --');
  const pnpm = derive(doc, 'jest', { pmArgv: ['pnpm', 'run', 'test:unit'] });
  assert.deepEqual(pnpm.tasks['TASK-001'].argv, ['pnpm', 'run', 'test:unit', '--', '--runTestsByPath', 'src/__tests__/peer.spec.ts', 'src/quota.test.ts']);
});

test('deriveTestScopes: vitest scopes by test files and __tests__/test/tests directories', () => {
  const scopes = derive(scopeDoc(
    { writeScope: ['src/quota.ts', 'src/quota.spec.ts'] },
    { writeScope: ['src/peer.ts', 'src/__tests__', 'tests/peer'] },
  ), 'vitest', { pmArgv: ['npm', 'run', 'test:unit'] });
  assert.deepEqual(scopes.tasks['TASK-001'], { kind: 'scoped', argv: ['npm', 'run', 'test:unit', '--', 'run', 'src/quota.spec.ts'], testPaths: ['src/quota.spec.ts'] });
  assert.deepEqual(scopes.tasks['TASK-002'], { kind: 'scoped', argv: ['npm', 'run', 'test:unit', '--', 'run', 'src/__tests__', 'tests/peer'], testPaths: ['src/__tests__', 'tests/peer'] });
  assert.deepEqual(derive(scopeDoc({ writeScope: ['a.spec.ts'] }), 'vitest', { pmArgv: ['yarn', 'test'] }).tasks['TASK-001'].argv, ['yarn', 'test', 'run', 'a.spec.ts']);
  // 脚本本身已是 `vitest run` 时不再追加 run（第二个 run 会被 vitest 当成文件过滤器）
  assert.deepEqual(derive(scopeDoc({ writeScope: ['a.spec.ts'] }), 'vitest', { pmArgv: ['npm', 'test'], scriptTokens: ['vitest', 'run'] }).tasks['TASK-001'].argv, ['npm', 'test', '--', 'a.spec.ts']);
  // `--mode run` 的 run 是选项值不是子命令，仍要追加
  assert.deepEqual(derive(scopeDoc({ writeScope: ['a.spec.ts'] }), 'vitest', { pmArgv: ['npm', 'test'], scriptTokens: ['vitest', '--mode', 'run'] }).tasks['TASK-001'].argv, ['npm', 'test', '--', 'run', 'a.spec.ts']);
});

test('deriveTestScopes: pytest scopes by test_*.py / *_test.py files and tests/test directories', () => {
  const scopes = derive(scopeDoc(
    { writeScope: ['pkg/quota.py', 'tests/unit/test_quota.py', 'pkg/quota_test.py', 'pkg/testing_utils.py'] },
    { writeScope: ['pkg/peer.py', 'tests/unit', 'pkg/test'] },
    { writeScope: ['pkg/other.py', 'tests/conftest.py'] },
  ), 'pytest');
  assert.deepEqual(scopes.tasks['TASK-001'], { kind: 'scoped', argv: ['python', '-m', 'pytest', 'pkg/quota_test.py', 'tests/unit/test_quota.py'], testPaths: ['pkg/quota_test.py', 'tests/unit/test_quota.py'] });
  assert.deepEqual(scopes.tasks['TASK-002'], { kind: 'scoped', argv: ['python', '-m', 'pytest', 'pkg/test', 'tests/unit'], testPaths: ['pkg/test', 'tests/unit'] });
  assert.equal(scopes.tasks['TASK-003'].kind, 'none', 'conftest.py is not a test file');
});

test('deriveTestScopes: maven/gradle/cargo are project-level and never produce argv', () => {
  for (const runner of ['maven', 'gradle']) {
    const scopes = derive(scopeDoc(
      { writeScope: ['src/main/java/com/x/Quota.java', 'src/test/java/com/x/QuotaTest.java'] },
      { writeScope: ['src/main/java/com/x/Peer.java'] },
    ), runner);
    assert.deepEqual(scopes.tasks['TASK-001'], { kind: 'project', testPaths: ['src/test/java/com/x/QuotaTest.java'] }, runner);
    assert.equal(scopes.tasks['TASK-002'].kind, 'none', runner);
  }
  const cargo = derive(scopeDoc({ writeScope: ['src/lib.rs', 'Cargo.toml'] }, { writeScope: ['README.md'] }), 'cargo');
  assert.deepEqual(cargo.tasks['TASK-001'], { kind: 'project', testPaths: ['src/lib.rs'] });
  assert.equal(cargo.tasks['TASK-002'].kind, 'none');
});

test('deriveTestScopes: custom and node-other only look at testRequirements', () => {
  const doc = scopeDoc(
    { writeScope: ['test/quota.test.mjs'], testRequirements: ['quota rounds down'] },
    { writeScope: ['test/peer.test.mjs'] },
  );
  for (const runner of ['custom', 'node-other']) {
    const scopes = derive(doc, runner);
    assert.deepEqual(scopes.tasks['TASK-001'], { kind: 'project', testPaths: [] }, runner);
    assert.equal(scopes.tasks['TASK-002'].kind, 'none', runner);
    assert.match(scopes.tasks['TASK-002'].reason, /no testRequirements/);
  }
});

test('deriveTestScopes: three kinds and the two plan errors', () => {
  // scoped：有测试路径，无论 testRequirements
  assert.equal(derive(scopeDoc({ writeScope: ['test/a.test.mjs'], testRequirements: ['x'] }), 'node-test').tasks['TASK-001'].kind, 'scoped');
  assert.equal(derive(scopeDoc({ writeScope: ['test/a.test.mjs'] }), 'node-test').tasks['TASK-001'].kind, 'scoped');
  // none：无测试路径且无 testRequirements
  assert.deepEqual(derive(scopeDoc({ writeScope: ['src/a.mjs'] }), 'node-test').tasks['TASK-001'], { kind: 'none', reason: 'no testRequirements and no test path in writeScope' });
  // 报错：声明了 testRequirements 却推不出测试路径（scoped runner 与 project runner 同一文案）
  assert.throws(() => derive(scopeDoc({ writeScope: ['src/a.mjs'], testRequirements: ['x'] }), 'node-test'),
    { message: 'TASK-001 declares testRequirements but writeScope has no test path for runner node-test' });
  assert.throws(() => derive(scopeDoc({ writeScope: ['src/main/java/A.java'], testRequirements: ['x'] }), 'maven'),
    { message: 'TASK-001 declares testRequirements but writeScope has no test path for runner maven' });
  assert.throws(() => derive(scopeDoc({ writeScope: ['docs/README.md'], testRequirements: ['x'] }), 'go'),
    { message: 'TASK-001 declares testRequirements but writeScope has no test path for runner go' });
});

test('deriveTestScopes keeps argv items verbatim for paths with spaces and quotes', () => {
  const odd = "test/my dir/it's.test.mjs";
  const node = derive(scopeDoc({ writeScope: [odd] }), 'node-test');
  assert.deepEqual(node.tasks['TASK-001'].argv, ['node', '--test', odd]);
  const jest = derive(scopeDoc({ writeScope: ["src/it's.spec.ts"] }), 'jest', { pmArgv: ['npm', 'test'] });
  assert.deepEqual(jest.tasks['TASK-001'].argv, ['npm', 'test', '--', '--runTestsByPath', "src/it's.spec.ts"]);
  const py = derive(scopeDoc({ writeScope: ["tests/o'brien dir"] }), 'pytest');
  assert.deepEqual(py.tasks['TASK-001'].argv, ['python', '-m', 'pytest', "tests/o'brien dir"]);
  const go = derive(scopeDoc({ writeScope: ["internal/it's dir/x.go"] }), 'go');
  assert.deepEqual(go.tasks['TASK-001'].argv, ['go', 'test', "./internal/it's dir/..."]);
});

test('deriveTestScopes normalizes absolute writeScope entries and warns on out-of-tree ones', () => {
  const doc = scopeDoc({ writeScope: ['/proj/test/a.test.mjs', './test/b.test.mjs', 'test/c/', '/elsewhere/test/z.test.mjs'] });
  const { testScopes, warnings } = setup.deriveTestScopes(doc, { runner: 'node-test', checker: 'unit-tests', projectRoot: '/proj' });
  assert.deepEqual(testScopes.tasks['TASK-001'].testPaths, ['test/a.test.mjs', 'test/b.test.mjs', 'test/c']);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /TASK-001: writeScope entry outside project root ignored .*\/elsewhere\/test\/z\.test\.mjs/);
  // 没有 projectRoot 时绝对路径一律忽略
  const bare = setup.deriveTestScopes(doc, { runner: 'node-test', checker: 'unit-tests' });
  assert.deepEqual(bare.testScopes.tasks['TASK-001'].testPaths, ['test/b.test.mjs', 'test/c']);
  assert.equal(bare.warnings.length, 2);
});

test('cos-tdd-init freezes per-task node-test scopes and surfaces them as a confirmation', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { test: 'node --test test/' } }, null, 2)}\n`);
  const tasks = scopeDoc(
    { writeScope: ['src/quota.mjs', 'test/quota.test.mjs'], testRequirements: ['quota rounds down'] },
    { writeScope: ['src/peer.mjs'] },
  );
  const tasksPath = path.join(project, 'tasks.json');
  fs.writeFileSync(tasksPath, `${JSON.stringify(tasks, null, 2)}\n`);

  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  assert.equal(plan.checkerCommands.L1.runner, 'node-test');
  assert.deepEqual(plan.testScopes, {
    runner: 'node-test', checker: 'unit-tests',
    tasks: {
      'TASK-001': { kind: 'scoped', argv: ['node', '--test', 'test/quota.test.mjs'], testPaths: ['test/quota.test.mjs'] },
      'TASK-002': { kind: 'none', reason: 'no testRequirements and no test path in writeScope' },
    },
  });
  const confirmation = plan.confirmations.find((item) => item.id === 'test-scopes');
  assert.match(confirmation.message, /runner=node-test/);
  assert.match(confirmation.message, /TASK-001=scoped\(node --test test\/quota\.test\.mjs\)/);
  assert.match(confirmation.message, /TASK-002=none/);

  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  const frozen = read(receipt.tasks);
  assert.deepEqual(frozen.testScopes, plan.testScopes);
  assert.deepEqual(withoutTestScopes(frozen), tasks);
  assert.equal(frozen.testScopes.checker, JSON.parse(fs.readFileSync(plan.paths.gates.L1, 'utf8')).required[0], 'checker name matches the L1 gate');
});

test('cos-tdd-init freezes jest scopes through the detected package manager command', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'jest --ci' } }, null, 2)}\n`);
  fs.writeFileSync(path.join(project, 'yarn.lock'), '');
  const tasksPath = path.join(project, 'tasks.json');
  fs.writeFileSync(tasksPath, `${JSON.stringify(scopeDoc({ writeScope: ['src/a.ts', 'src/a.test.ts'] }), null, 2)}\n`);
  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  assert.equal(plan.checkerCommands.L1.command, 'yarn test:unit');
  assert.deepEqual(plan.testScopes.tasks['TASK-001'].argv, ['yarn', 'test:unit', '--runTestsByPath', 'src/a.test.ts']);
});

test('cos-tdd-init plan fails when a task declares testRequirements without a derivable test path', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { test: 'vitest' } }, null, 2)}\n`);
  const tasksPath = path.join(project, 'tasks.json');
  fs.writeFileSync(tasksPath, `${JSON.stringify(scopeDoc({ writeScope: ['src/a.ts'], testRequirements: ['x'] }), null, 2)}\n`);
  assert.throws(() => setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] }),
    { message: 'TASK-001 declares testRequirements but writeScope has no test path for runner vitest' });
  // 同一份 tasks 换成用户命令 → custom → project，不报错
  const custom = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: ['L1=npx vitest run'] });
  assert.deepEqual(custom.testScopes.tasks['TASK-001'], { kind: 'project', testPaths: [] });
  // L2-only 根本不派生，同样不报错
  const l2 = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L2', tasks: tasksPath, checkerCommands: [], skillOverrides: { 'test-L2': 'team:run-tests' } });
  assert.equal(l2.testScopes, undefined);
});

test('cos-tdd-init still derives testScopes when L1 execute.noRun is preserved', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { test: 'node --test' } }, null, 2)}\n`);
  const tasksPath = path.join(project, 'tasks.json');
  fs.writeFileSync(tasksPath, `${JSON.stringify(scopeDoc({ writeScope: ['test/a.test.mjs'] }), null, 2)}\n`);
  const first = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  setup.applyPlan(first, { confirm: first.planDigest, force: false });
  const configPath = projectLayout(project).configPath;
  const custom = read(configPath);
  custom.levelInputs.L1.execute.noRun = true;
  fs.writeFileSync(configPath, `${JSON.stringify(custom, null, 2)}\n`);

  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  assert.deepEqual(plan.configMerge.preservedNoRunLevels, ['L1']);
  assert.equal(plan.testScopes.tasks['TASK-001'].kind, 'scoped', 'noRun is a runtime decision; init still freezes the scope');
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  assert.equal(read(receipt.config).levelInputs.L1.execute.noRun, true);
  assert.equal(read(receipt.tasks).testScopes.tasks['TASK-001'].kind, 'scoped');
});

test('a changed derivation invalidates the confirmed plan digest even when tasks.json is byte-identical', () => {
  const project = tempDir();
  const packageFile = path.join(project, 'package.json');
  fs.writeFileSync(packageFile, `${JSON.stringify({ scripts: { test: 'node --test' } }, null, 2)}\n`);
  const tasksPath = path.join(project, 'tasks.json');
  fs.writeFileSync(tasksPath, `${JSON.stringify(scopeDoc({ writeScope: ['src/a.mjs', 'test/a.test.mjs'] }), null, 2)}\n`);
  const before = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  assert.deepEqual(before.testScopes.tasks['TASK-001'].argv, ['node', '--test', 'test/a.test.mjs']);

  // 只换测试脚本：checker 命令仍是 npm test、tasks.json 一个字节没变，但派生的 argv 变了
  fs.writeFileSync(packageFile, `${JSON.stringify({ scripts: { test: 'vitest' } }, null, 2)}\n`);
  const after = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  assert.equal(after.checkerCommands.L1.command, before.checkerCommands.L1.command);
  assert.equal(after.tasksDigest, before.tasksDigest);
  assert.notEqual(after.testScopesDigest, before.testScopesDigest);
  assert.notEqual(after.planDigest, before.planDigest);
  // 直接证明 planDigest 是对含 testScopesDigest 的 planCore 求的摘要：去掉该字段后摘要必须不同
  // （runner 切换同时也改了 checkerCommands.runner，仅比较前后摘要不足以隔离 testScopesDigest 的作用）
  const coreKeys = ['protocolVersion', 'projectRoot', 'levels', 'framework', 'checkers', 'checkerCommands', 'briefCheckers', 'paths',
    'tasksInput', 'freezeTasks', 'tasksDigest', 'configTarget', 'configMerge', 'generateTestConfig', 'resourceLimits', 'testScopesDigest'];
  const core = Object.fromEntries(coreKeys.map((key) => [key, after[key]]));
  assert.equal(after.testScopesDigest, setup.digest(after.testScopes));
  assert.equal(after.planDigest, setup.digest(core));
  const { testScopesDigest: _dropped, ...withoutScopes } = core;
  assert.notEqual(after.planDigest, setup.digest(withoutScopes));
  assert.deepEqual(after.testScopes.tasks['TASK-001'].argv, ['npm', 'test', '--', 'run', 'test/a.test.mjs']);
  assert.throws(() => setup.applyPlan(after, { confirm: before.planDigest, force: false }), /confirmation digest mismatch/);
  assert.equal(fs.existsSync(after.paths.tasks), false, 'nothing is frozen on a stale confirmation');
});

test('init CLI plan/apply round-trips testScopes into the frozen copy', () => {
  const project = tempDir();
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { test: 'node --test' } }, null, 2)}\n`);
  const tasksPath = path.join(project, 'tasks.json');
  fs.writeFileSync(tasksPath, `${JSON.stringify(scopeDoc({ writeScope: ['test/a.test.mjs'] }), null, 2)}\n`);
  const script = path.join(ROOT, 'skills', 'cos-tdd-init', 'scripts', 'init_project.js');
  const common = ['--project', project, '--workflow-run-id', RUN_ID, '--tasks', tasksPath, '--levels', 'L1'];
  const planned = spawnSync('node', [script, 'plan', ...common], { encoding: 'utf8' });
  assert.equal(planned.status, 0, planned.stderr);
  const plan = JSON.parse(planned.stdout);
  assert.equal(plan.testScopes.tasks['TASK-001'].kind, 'scoped');
  const applied = spawnSync('node', [script, 'apply', ...common, '--confirm', plan.planDigest], { encoding: 'utf8' });
  assert.equal(applied.status, 0, applied.stderr);
  const receipt = JSON.parse(applied.stdout);
  assert.deepEqual(read(receipt.tasks).testScopes, plan.testScopes);
});

// ---- design §4 / §7.2：apply 确认留痕（confirmation）与 autorun 参数校验 ----

const INIT_CLI = path.join(ROOT, 'skills', 'cos-tdd-init', 'scripts', 'init_project.js');

function listFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(path.relative(dir, full));
    }
  };
  walk(dir);
  return out;
}

function initCli(args) {
  return spawnSync(process.execPath, [INIT_CLI, ...args], { encoding: 'utf8' });
}

function autorunProject() {
  const project = tempDir();
  const tasksPath = path.join(project, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, tasksPath);
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"' } }, null, 2)}\n`);
  return { project, tasksPath, cospowers: path.join(project, '.cospowers') };
}

const AUTORUN_ARGS = (source) => ['--confirmed-by', 'autorun', '--autorun-source', source, '--levels-from', 'default', '--resolve-reason', 'upstream-latest'];

test('apply without --confirmed-by records confirmation.by=user with an ISO timestamp and nothing else', () => {
  const { project, tasksPath } = autorunProject();
  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  assert.deepEqual(Object.keys(receipt.confirmation).sort(), ['at', 'by']);
  assert.equal(receipt.confirmation.by, 'user');
  assert.equal(new Date(receipt.confirmation.at).toISOString(), receipt.confirmation.at, 'at must be an ISO timestamp');
  const onDisk = read(projectLayout(project, RUN_ID).initReceiptPath);
  assert.deepEqual(onDisk.confirmation, receipt.confirmation);
  assert.equal('source' in onDisk.confirmation, false);
  // 除 confirmation 外，receipt 其它字段与既有合同一致
  const { confirmation, ...rest } = onDisk;
  assert.deepEqual(Object.keys(rest).sort(), ['config', 'configWritten', 'generatedCheckers', 'planDigest', 'projectRoot', 'requiresTasks', 'status', 'tasks', 'tasksSource', 'testConfig']);
});

test('apply --confirmed-by autorun writes the full confirmation with source as realpath', () => {
  const { project, tasksPath } = autorunProject();
  // 通过 symlink 传 source：receipt.confirmation.source 必须是 realpath，而不是传入的字面路径
  const link = path.join(project, 'tasks-link.json');
  fs.symlinkSync(tasksPath, link);
  const planned = initCli(['plan', '--project', project, '--workflow-run-id', RUN_ID, '--tasks', tasksPath, '--levels', 'L1']);
  assert.equal(planned.status, 0, planned.stderr);
  const plan = JSON.parse(planned.stdout);
  for (const key of ['confirmedBy', 'autorunSource', 'levelsFrom', 'resolveReason']) assert.equal(key in plan, false, `${key} must not leak into plan`);

  const applied = initCli(['apply', '--project', project, '--workflow-run-id', RUN_ID, '--tasks', tasksPath, '--levels', 'L1', '--confirm', plan.planDigest, ...AUTORUN_ARGS(link)]);
  assert.equal(applied.status, 0, applied.stderr);
  const receipt = JSON.parse(applied.stdout);
  assert.equal(receipt.planDigest, plan.planDigest, 'apply with autorun params must accept the plan digest computed without them');
  assert.deepEqual(Object.keys(receipt.confirmation).sort(), ['at', 'by', 'levelsFrom', 'reason', 'source']);
  assert.equal(receipt.confirmation.by, 'autorun');
  assert.equal(receipt.confirmation.source, fs.realpathSync(tasksPath));
  assert.equal(receipt.confirmation.levelsFrom, 'default');
  assert.equal(receipt.confirmation.reason, 'upstream-latest');
  assert.equal(new Date(receipt.confirmation.at).toISOString(), receipt.confirmation.at);
  assert.deepEqual(read(projectLayout(project, RUN_ID).initReceiptPath).confirmation, receipt.confirmation);

  // 反向：plan 用 symlink 路径、source 用真实路径，同样按 realpath 绑定通过
  const other = autorunProject();
  const otherLink = path.join(other.project, 'upstream-link.json');
  fs.symlinkSync(other.tasksPath, otherLink);
  const otherPlan = setup.buildPlan({ workflowRunId: RUN_ID, project: other.project, levels: 'L1', tasks: otherLink, checkerCommands: [] });
  const otherReceipt = setup.applyPlan(otherPlan, { confirm: otherPlan.planDigest, force: false, confirmedBy: 'autorun', autorunSource: other.tasksPath, levelsFrom: 'inherited', resolveReason: 'upstream-latest-initialized' });
  assert.equal(otherReceipt.tasksSource, otherLink, 'tasksSource keeps the literal plan input');
  assert.equal(otherReceipt.confirmation.source, other.tasksPath);
  assert.equal(otherReceipt.confirmation.levelsFrom, 'inherited');
});

test('A7: invalid confirmation arguments exit 3 via CLI and leave .cospowers untouched', () => {
  const { project, tasksPath, cospowers } = autorunProject();
  fs.mkdirSync(path.join(project, 'a-dir'));
  const otherFile = path.join(project, 'other-tasks.json');
  fs.copyFileSync(tasksPath, otherFile);
  const base = ['--project', project, '--workflow-run-id', RUN_ID, '--tasks', tasksPath, '--levels', 'L1'];
  const planned = initCli(['plan', ...base]);
  assert.equal(planned.status, 0, planned.stderr);
  const digest = JSON.parse(planned.stdout).planDigest;
  const apply = ['apply', ...base, '--confirm', digest];

  const cases = [
    { name: 'autorun without --autorun-source', args: [...apply, '--confirmed-by', 'autorun', '--levels-from', 'default', '--resolve-reason', 'upstream-latest'], error: /requires --autorun-source/ },
    { name: 'autorun with empty --autorun-source', args: [...apply, '--confirmed-by', 'autorun', '--autorun-source', '', '--levels-from', 'default', '--resolve-reason', 'upstream-latest'], error: /missing value for --autorun-source/ },
    { name: 'source is a directory', args: [...apply, ...AUTORUN_ARGS(path.join(project, 'a-dir'))], error: /must be a regular file/ },
    { name: 'source is a relative path', args: [...apply, ...AUTORUN_ARGS('tasks.json')], error: /must be an absolute path/ },
    { name: 'source does not exist', args: [...apply, ...AUTORUN_ARGS(path.join(project, 'missing.json'))], error: /does not exist/ },
    { name: 'source differs from plan.tasksInput', args: [...apply, ...AUTORUN_ARGS(otherFile)], error: /must resolve to plan\.tasksInput/ },
    { name: '--confirmed-by foo', args: [...apply, '--confirmed-by', 'foo'], error: /--confirmed-by must be user or autorun/ },
    { name: '--confirmed-by empty', args: [...apply, '--confirmed-by', ''], error: /missing value for --confirmed-by/ },
    { name: 'user with --autorun-source', args: [...apply, '--confirmed-by', 'user', '--autorun-source', tasksPath], error: /only applies to --confirmed-by autorun/ },
    { name: 'implicit user with --levels-from', args: [...apply, '--levels-from', 'default'], error: /only applies to --confirmed-by autorun/ },
    { name: 'implicit user with --resolve-reason', args: [...apply, '--resolve-reason', 'upstream-latest'], error: /only applies to --confirmed-by autorun/ },
    { name: 'autorun without --levels-from', args: [...apply, '--confirmed-by', 'autorun', '--autorun-source', tasksPath, '--resolve-reason', 'upstream-latest'], error: /requires --levels-from/ },
    { name: 'autorun with bad --levels-from', args: [...apply, '--confirmed-by', 'autorun', '--autorun-source', tasksPath, '--levels-from', 'guessed', '--resolve-reason', 'upstream-latest'], error: /--levels-from must be/ },
    { name: 'autorun without --resolve-reason', args: [...apply, '--confirmed-by', 'autorun', '--autorun-source', tasksPath, '--levels-from', 'default'], error: /requires --resolve-reason/ },
    { name: 'autorun with --force', args: [...apply, ...AUTORUN_ARGS(tasksPath), '--force'], error: /does not authorize --force/ },
    { name: 'plan with --confirmed-by', args: ['plan', ...base, '--confirmed-by', 'autorun'], error: /--confirmed-by is only accepted by apply/ },
    { name: 'plan with --autorun-source', args: ['plan', ...base, '--autorun-source', tasksPath], error: /--autorun-source is only accepted by apply/ },
    { name: 'plan with --levels-from', args: ['plan', ...base, '--levels-from', 'default'], error: /--levels-from is only accepted by apply/ },
    { name: 'plan with --resolve-reason', args: ['plan', ...base, '--resolve-reason', 'x'], error: /--resolve-reason is only accepted by apply/ },
  ];
  const before = listFiles(cospowers);
  assert.deepEqual(before, [], 'fresh project has no .cospowers yet');
  for (const item of cases) {
    const result = initCli(item.args);
    assert.equal(result.status, 3, `${item.name}: expected exit 3, got ${result.status}\n${result.stdout}${result.stderr}`);
    assert.match(result.stderr, item.error, item.name);
    assert.deepEqual(listFiles(cospowers), before, `${item.name}: must not write any file`);
  }
  // 校验本身没把合法 apply 挡住：同一套参数正确时确实落盘
  const ok = initCli([...apply, ...AUTORUN_ARGS(tasksPath)]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(listFiles(cospowers).includes(path.relative(cospowers, projectLayout(project, RUN_ID).initReceiptPath)));
});

test('applyPlan enforces the confirmation contract when called directly', () => {
  const { project, tasksPath, cospowers } = autorunProject();
  const plan = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  const confirm = plan.planDigest;
  assert.throws(() => setup.applyPlan(plan, { confirm, confirmedBy: 'autorun' }), /requires --autorun-source/);
  assert.throws(() => setup.applyPlan(plan, { confirm, confirmedBy: 'autorun', autorunSource: '' , levelsFrom: 'default', resolveReason: 'r' }), /requires --autorun-source/);
  assert.throws(() => setup.applyPlan(plan, { confirm, confirmedBy: 'user', autorunSource: tasksPath }), /only applies to --confirmed-by autorun/);
  assert.throws(() => setup.applyPlan(plan, { confirm, confirmedBy: 'autorun', autorunSource: tasksPath, levelsFrom: 'default', resolveReason: 'upstream-latest', force: true }), /does not authorize --force/);
  assert.throws(() => setup.applyPlan(plan, { confirm, confirmedBy: 'autorun', autorunSource: tasksPath, levelsFrom: 'default' }), /requires --resolve-reason/);
  assert.throws(() => setup.applyPlan(plan, { confirm, confirmedBy: 'autorun', autorunSource: tasksPath, resolveReason: 'upstream-latest' }), /requires --levels-from/);
  assert.throws(() => setup.applyPlan(plan, { confirm, confirmedBy: 'bogus' }), /--confirmed-by must be user or autorun/);
  // 校验先于 digest 检查：错误参数即使配错 digest 也报参数错，且都不落盘
  assert.throws(() => setup.applyPlan(plan, { confirm: 'sha256:wrong', confirmedBy: 'autorun' }), /requires --autorun-source/);
  assert.deepEqual(listFiles(cospowers), []);
  // 空串按缺值处理：confirmedBy '' 等价 user
  const receipt = setup.applyPlan(plan, { confirm, confirmedBy: '' });
  assert.equal(receipt.confirmation.by, 'user');
});

test('reuse apply is a no-op on disk and keeps the original confirmation untouched', () => {
  const { project, tasksPath } = autorunProject();
  const first = setup.buildPlan({ workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] });
  const firstReceipt = setup.applyPlan(first, { confirm: first.planDigest, force: false });
  assert.equal(firstReceipt.confirmation.by, 'user');
  const receiptPath = projectLayout(project, RUN_ID).initReceiptPath;
  const bytes = fs.readFileSync(receiptPath);
  const mtimeMs = fs.statSync(receiptPath).mtimeMs;

  const reusePlan = setup.buildPlan({ workflowRunId: RUN_ID, project });
  assert.equal(reusePlan.reuse, true);
  const reused = setup.applyPlan(reusePlan, { confirm: reusePlan.planDigest, force: false });
  assert.equal(reused.reuse, true);
  assert.equal('confirmation' in reused, false, 'reuse return value gains no confirmation field');
  assert.ok(bytes.equals(fs.readFileSync(receiptPath)), 'reuse must not rewrite the receipt');
  assert.equal(fs.statSync(receiptPath).mtimeMs, mtimeMs);
  assert.equal(read(receiptPath).confirmation.by, 'user');

  // reuse 分支同样先过校验：非法参数不能借 reuse 静默通过；autorun 在 reuse plan 上无 tasksInput 可绑定 → 拒绝
  assert.throws(() => setup.applyPlan(reusePlan, { confirm: reusePlan.planDigest, confirmedBy: 'foo' }), /--confirmed-by must be user or autorun/);
  assert.throws(() => setup.applyPlan(reusePlan, { confirm: reusePlan.planDigest, confirmedBy: 'user', autorunSource: tasksPath }), /only applies to --confirmed-by autorun/);
  assert.throws(() => setup.applyPlan(reusePlan, { confirm: reusePlan.planDigest, confirmedBy: 'autorun', autorunSource: tasksPath, levelsFrom: 'inherited', resolveReason: 'upstream-latest-initialized' }), /reuse plan/);
  assert.ok(bytes.equals(fs.readFileSync(receiptPath)));
  assert.equal(fs.statSync(receiptPath).mtimeMs, mtimeMs);

  // 通过 CLI 走同一条 reuse 路径也不落盘
  const cli = initCli(['apply', '--project', project, '--workflow-run-id', RUN_ID, '--confirm', reusePlan.planDigest]);
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(JSON.parse(cli.stdout).reuse, true);
  assert.ok(bytes.equals(fs.readFileSync(receiptPath)));
  assert.equal(fs.statSync(receiptPath).mtimeMs, mtimeMs);
});

test('planDigest is identical with and without confirmation options', () => {
  const { project, tasksPath } = autorunProject();
  const base = { workflowRunId: RUN_ID, project, levels: 'L1', tasks: tasksPath, checkerCommands: [] };
  const plain = setup.buildPlan(base);
  const withAutorun = setup.buildPlan({ ...base, confirmedBy: 'autorun', autorunSource: tasksPath, levelsFrom: 'default', resolveReason: 'upstream-latest' });
  const withUser = setup.buildPlan({ ...base, confirmedBy: 'user' });
  assert.equal(withAutorun.planDigest, plain.planDigest);
  assert.equal(withUser.planDigest, plain.planDigest);
  for (const key of ['confirmedBy', 'autorunSource', 'levelsFrom', 'resolveReason', 'confirmation']) {
    assert.equal(key in withAutorun, false, `${key} must not enter the plan`);
  }
  assert.deepEqual(withAutorun, plain);
});
