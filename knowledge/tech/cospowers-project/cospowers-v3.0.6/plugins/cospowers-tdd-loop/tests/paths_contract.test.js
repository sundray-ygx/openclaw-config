'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const { resolveDocsRoot, projectLayout } = require('../scripts/tdd_paths');
const { validateExecuteContext } = require('../scripts/validate_execute_context');
const { resolveWorkflowRun } = require('../scripts/resolve_workflow_run');
const setup = require('../skills/cos-tdd-init/scripts/init_project');

// 仓库级自测依赖相邻的总体设计插件；不是独立安装包测试。
// 比较两份实现对已存在绝对目录根的解析结果，不比较非法 projectRoot 的兼容行为。
const REFERENCE_PATHS_MJS = path.resolve(ROOT, '..', 'cospowers-overall-design', 'scripts', 'paths.mjs');
const FIXTURE_TASKS = path.join(__dirname, 'fixtures', 'tasks.json');

const ASSEMBLED_STAGE_PATH = /\.cospowers[\\/"',\s]*docs[\\/"',\s]*\d+-[a-z]/u;
const ASSEMBLED_SEGMENTS = /["']\.cospowers["'][\s,]*["']docs["']/u;
const ILLEGAL_DOCS_ROOTS = ['/absolute/root', '../up', './here', 'inner/../escape', 'trailing/', ' lead', 'trail ', 'dollar$sign', 'brace{name}', 'C:/win', 'double//slash', '..'];

function tempProject() {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-tdd-paths-')));
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function writeConfig(root, value) {
  fs.mkdirSync(path.join(root, '.cospowers'), { recursive: true });
  fs.writeFileSync(
    path.join(root, '.cospowers', 'cospowers.config.json'),
    typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`,
  );
}

function runtimeFiles() {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') walk(full);
      } else if (/\.(?:js|mjs|md)$/.test(entry.name)) files.push(full);
    }
  };
  walk(path.join(ROOT, 'scripts'));
  walk(path.join(ROOT, 'skills'));
  return files.map((file) => path.relative(ROOT, file).split(path.sep).join('/'));
}

function referenceDocsRoot(projectRoot) {
  const run = spawnSync(process.execPath, [REFERENCE_PATHS_MJS, '--project-root', projectRoot], { encoding: 'utf8' });
  assert.equal(run.status, 0, `基准解析器执行失败：${run.stderr}`);
  return JSON.parse(run.stdout).docsRoot;
}

test('主链路脚本与提示词没有已知的默认产物根字面量', () => {
  const offenders = [];
  for (const relative of runtimeFiles()) {
    let body = fs.readFileSync(path.join(ROOT, relative), 'utf8');
    if (relative === 'scripts/tdd_paths.js') {
      body = body.replace(/const DEFAULT_DOCS_ROOT = Object\.freeze\(\['\.cospowers', 'docs'\]\);/, '')
        .replace('<projectRoot>/.cospowers/docs', 'default docs root');
    }
    if (ASSEMBLED_STAGE_PATH.test(body) || ASSEMBLED_SEGMENTS.test(body)) offenders.push(relative);
  }
  assert.deepEqual(offenders, [], '产物根必须经 tdd_paths.js 解析，不得在脚本内拼装');
});

test('本插件的产物根解析与其它插件的 paths.mjs 输出一致', () => {
  const cases = [
    { label: '无配置文件', config: null },
    { label: '配置无 paths', config: { version: '1.0', kind: 'cospowers-config' } },
    { label: '自定义相对根', config: { paths: { docsRoot: 'artifacts/cospowers' } } },
    { label: '未声明 paths.docsRoot', config: { paths: {} } },
    { label: 'docsRoot 非字符串', config: { paths: { docsRoot: 42 } } },
    { label: '坏 JSON', config: '{ not json' },
    ...ILLEGAL_DOCS_ROOTS.map((value) => ({ label: `非法值 ${value}`, config: { paths: { docsRoot: value } } })),
  ];
  for (const { label, config } of cases) {
    const root = tempProject();
    if (config !== null) writeConfig(root, config);
    assert.equal(resolveDocsRoot(root), referenceDocsRoot(root), label);
  }
});

test('自定义 docsRoot 下 projectLayout 的产物路径整体落在自定义树', () => {
  const root = tempProject();
  writeConfig(root, { paths: { docsRoot: 'artifacts/cospowers' } });
  const layout = projectLayout(root, 'workflow');
  const custom = path.join(root, 'artifacts', 'cospowers', '6-tdd-loop');

  assert.equal(layout.stageRoot, custom);
  assert.equal(layout.inputRoot, path.join(custom, 'input'));
  assert.equal(layout.outputRoot, path.join(custom, 'output'));
  assert.equal(layout.runRoot, path.join(custom, 'output', 'workflow'));
  assert.equal(layout.statePath, path.join(custom, 'output', 'workflow', 'state.json'));
  assert.equal(layout.initReceiptPath, path.join(custom, 'output', 'workflow', 'init-result.json'));
  assert.equal(layout.tasksPath, path.join(custom, 'input', 'workflow', 'tasks.json'));
  assert.equal(layout.checkerLogRoot, path.join(custom, 'output', 'checker-logs'));
  assert.equal(layout.codeReviewRoot, path.join(custom, 'output', 'code-review'));
  assert.equal(layout.autoTestTaskRoot, path.join(custom, 'auto-test', 'tasks'));

  // 规则与配置不随 docsRoot 移动
  assert.equal(layout.rulesRoot, path.join(root, '.cospowers', 'rules', '6-tdd-loop'));
  assert.equal(layout.configPath, path.join(root, '.cospowers', 'tdd-loop-config.json'));
  assert.equal(layout.cospowersRoot, path.join(root, '.cospowers'));

  assert.equal(fs.existsSync(path.join(root, '.cospowers', 'docs')), false, '不得顺带创建默认产物树');
});

test('上游 decompose 与本阶段共用产物根：自定义根下仍能解析到 tasks.json', () => {
  const root = tempProject();
  writeConfig(root, { paths: { docsRoot: 'artifacts/cospowers' } });
  const runDir = path.join(root, 'artifacts', 'cospowers', '5-task-decompose', 'output', '2026-09-01-demo-01');
  fs.mkdirSync(runDir, { recursive: true });
  fs.copyFileSync(FIXTURE_TASKS, path.join(runDir, 'tasks.json'));
  // 默认树存在但为空：解析结果只能来自自定义根
  fs.mkdirSync(path.join(root, '.cospowers', 'docs'), { recursive: true });

  const result = resolveWorkflowRun({ intent: 'new', project: root });
  assert.equal(result.blocked, null);
  assert.equal(result.upstream.length, 1);
  assert.equal(result.upstream[0].valid, true);
  assert.equal(result.upstream[0].tasks, path.join(runDir, 'tasks.json'));
});

test('自定义 docsRoot 下 execute context 的包含性判定不误报，越界仍报错', () => {
  const root = tempProject();
  writeConfig(root, { paths: { docsRoot: 'artifacts/cospowers' } });
  const layout = projectLayout(root, 'workflow');
  writeJson(layout.configPath, { protocolVersion: '3.0' });
  writeJson(layout.tasksPath, { protocolVersion: '3.0', immutable: true, tasks: [] });
  fs.mkdirSync(path.dirname(layout.autoTestConfigPath), { recursive: true });
  fs.writeFileSync(layout.autoTestConfigPath, 'framework: rf\n');
  writeJson(layout.initReceiptPath, {
    status: 'initialized', projectRoot: root, config: layout.configPath, tasks: layout.tasksPath,
    testConfig: layout.autoTestConfigPath, requiresTasks: false,
  });

  const artifactRoot = path.join(layout.runRoot, 'L2', 'attempt-1', 'round-1');
  const context = {
    protocolVersion: '3.0', workflowRunId: 'workflow', runId: 'workflow:L2:attempt-1', round: 1, level: 'L2',
    taskType: 'testing', capability: 'auto-test', framework: 'rf', skills: ['cospowers-tdd-loop:auto-test'],
    artifactRoot, resultPath: path.join(artifactRoot, 'execute-result.json'),
    capabilityResultPath: path.join(artifactRoot, 'capability-result.json'),
    capabilitiesRoot: path.join(artifactRoot, 'capabilities'),
    sourceIdentity: 'source:v1',
    inputs: { tasks: layout.tasksPath, source: root, testConfig: layout.autoTestConfigPath },
  };
  assert.equal(validateExecuteContext(context).valid, true, validateExecuteContext(context).errors.join(' '));

  // artifactRoot 同时落在项目根内、却在产物根与 .cospowers 之外时仍须判错
  const outside = path.join(root, 'elsewhere', 'round-1');
  const errors = validateExecuteContext({
    ...context, artifactRoot: outside,
    resultPath: path.join(outside, 'execute-result.json'),
    capabilityResultPath: path.join(outside, 'capability-result.json'),
  }).errors.join(' ');
  assert.match(errors, /must stay inside/);
});

test('自定义 docsRoot 下生成的 checker 把日志写进自定义树', () => {
  const root = tempProject();
  writeConfig(root, { paths: { docsRoot: 'artifacts/cospowers' } });
  const plan = setup.buildPlan({
    workflowRunId: 'workflow', project: root, levels: 'L2', tasks: FIXTURE_TASKS,
    checkerCommands: ['L2=node -e "process.exit(0)"'],
    skillOverrides: { 'test-L2': 'team:run-tests' },
  });
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  const script = receipt.generatedCheckers.find((file) => file.endsWith('functional-tests.sh'));
  assert.ok(script, 'init 应生成 functional-tests.sh');

  // 生成的 checker 以项目根为基准定位日志目录，写的是相对路径，故冻结后仍可运行
  // Windows 未提供 sh 时执行同一 wrapper 内的 Node 正文；POSIX 仍检查整个 shell wrapper。
  const body = fs.readFileSync(script, 'utf8').split("<<'COS_TDD_CHECKER'\n")[1].split('\nCOS_TDD_CHECKER')[0];
  const run = process.platform === 'win32'
    ? spawnSync(process.execPath, ['-', root], { input: body, encoding: 'utf8' })
    : spawnSync('sh', [script, root], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout.trim()).pass, true);

  const customLog = path.join(root, 'artifacts', 'cospowers', '6-tdd-loop', 'output', 'checker-logs', 'functional-tests.log');
  assert.ok(fs.existsSync(customLog), `日志应落在自定义产物根：${customLog}`);
  assert.equal(fs.existsSync(path.join(root, '.cospowers', 'docs')), false, '不得写入默认产物树');
});
