'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'resolve_workflow_run.js');
const FIXTURE_TASKS = path.join(__dirname, 'fixtures', 'tasks.json');
const setup = require('../skills/cos-tdd-init/scripts/init_project');
const manager = require('../scripts/level_manager');
const { projectLayout, workflowDirectoryName } = require('../scripts/tdd_paths');
const { digest } = require('../scripts/validate_tasks');
const { resolveWorkflowRun, exitCodeFor, compareCodepoint } = require('../scripts/resolve_workflow_run');

const CHECKER = ['L1=node -e "process.exit(0)"'];

function read(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function tempProject() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-resolve-')));
  fs.mkdirSync(path.join(root, '.cospowers', 'docs', '5-task-decompose', 'output'), { recursive: true });
  fs.mkdirSync(path.join(root, '.cospowers', 'docs', '6-tdd-loop', 'output'), { recursive: true });
  return root;
}

function upstreamDir(root) { return path.join(root, '.cospowers', 'docs', '5-task-decompose', 'output'); }

// 写一份上游 tasks.json；mtime 可控（秒级整数，避免文件系统精度差异）。
function writeUpstream(root, runId, { content, mtimeSec } = {}) {
  const file = path.join(upstreamDir(root), runId, 'tasks.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (content === undefined) fs.copyFileSync(FIXTURE_TASKS, file);
  else fs.writeFileSync(file, typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`);
  if (mtimeSec !== undefined) fs.utimesSync(file, mtimeSec, mtimeSec);
  return file;
}

// 一份合同合法但 digest 不同的 tasks（objective 改写）。
function variantTasks() {
  const doc = read(FIXTURE_TASKS);
  doc.tasks[0].objective = 'implement base (variant)';
  return doc;
}

// 用真实 init_project.js 走 plan → apply，产出真实 receipt（绑定键与 realpath 都是真的）。
function initRun(root, runId, tasksPath) {
  const plan = setup.buildPlan({ workflowRunId: runId, project: root, tasks: tasksPath, checkerCommands: CHECKER, skillOverrides: {} });
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  assert.equal(receipt.status, 'initialized');
  return receipt;
}

// 用真实 level_manager.js 建 running state。
function startRun(root, runId, receipt, sourceIdentity = 'source:v1') {
  const statePath = projectLayout(root, runId).statePath;
  manager.initState({
    statePath, configPath: receipt.config, tasksPath: receipt.tasks, projectRoot: root, pluginRoot: ROOT,
    workflowRunId: runId, sourceIdentity,
  });
  return statePath;
}

function setStatus(statePath, status) {
  const state = read(statePath);
  state.status = status;
  writeJson(statePath, state);
}

function runCli(args) {
  const proc = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  let json = null;
  try { json = JSON.parse(proc.stdout); } catch (_) { json = null; }
  return { status: proc.status, json, stdout: proc.stdout, stderr: proc.stderr };
}

function resolve(root, intent) {
  const result = resolveWorkflowRun({ project: root, intent });
  return { result, exit: exitCodeFor(result) };
}

const REQUIRED_KEYS = ['projectRoot', 'intent', 'config', 'upstream', 'initialized', 'inflight', 'terminal', 'recommended', 'blocked', 'warnings'];

function assertSchema(json) {
  assert.deepEqual(Object.keys(json).sort(), [...REQUIRED_KEYS].sort());
  for (const key of ['upstream', 'initialized', 'inflight', 'terminal', 'warnings']) assert.ok(Array.isArray(json[key]), `${key} must be an array`);
}

function isRoot() { return typeof process.getuid === 'function' && process.getuid() === 0; }

// ---------- 参数 ----------

test('usage errors exit 2 with a JSON blocked.code=usage on stdout', () => {
  const root = tempProject();
  for (const args of [
    ['--intent', 'new'],
    ['--project', 'relative/root', '--intent', 'new'],
    ['--project', root, '--intent', 'foo'],
    ['--project', root],
    ['--project', root, '--intent', 'new', '--extra', 'x'],
    ['--project'],
  ]) {
    const cli = runCli(args);
    assert.equal(cli.status, 2, `args ${JSON.stringify(args)}: ${cli.stderr}`);
    assert.ok(cli.json, `stdout must be JSON for ${JSON.stringify(args)}: ${cli.stdout}`);
    assertSchema(cli.json);
    assert.equal(cli.json.blocked.code, 'usage');
    assert.equal(cli.json.recommended, null);
    assert.equal(cli.stdout.trim().split('\n').length, 1, 'stdout must be a single JSON line');
  }
  assert.equal(exitCodeFor(resolveWorkflowRun({ project: root })), 2);
  assert.equal(exitCodeFor(resolveWorkflowRun({ intent: 'new' })), 2);
});

// ---------- 读取 ----------

test('missing project root exits 3 with blocked.code=unreadable', () => {
  const missing = path.join(os.tmpdir(), `cospowers-resolve-missing-${process.pid}-${Date.now()}`);
  const cli = runCli(['--project', missing, '--intent', 'new']);
  assert.equal(cli.status, 3);
  assertSchema(cli.json);
  assert.equal(cli.json.blocked.code, 'unreadable');
  assert.equal(cli.json.recommended, null);
});

test('unreadable output directory exits 3', { skip: isRoot() || process.platform === 'win32' ? 'permission test needs a non-root POSIX user' : false }, () => {
  const root = tempProject();
  writeUpstream(root, 'A');
  const outputRoot = projectLayout(root).outputRoot;
  fs.chmodSync(outputRoot, 0o000);
  try {
    const cli = runCli(['--project', root, '--intent', 'new']);
    assert.equal(cli.status, 3, cli.stderr);
    assert.equal(cli.json.blocked.code, 'unreadable');
  } finally {
    fs.chmodSync(outputRoot, 0o755);
  }
});

// ---------- 零候选 ----------

test('no upstream and no runs → exit 4 no-upstream-tasks', () => {
  const root = tempProject();
  const cli = runCli(['--project', root, '--intent', 'new']);
  assert.equal(cli.status, 4);
  assertSchema(cli.json);
  assert.equal(cli.json.blocked.code, 'no-upstream-tasks');
  assert.equal(cli.json.recommended, null);
  assert.deepEqual(cli.json.upstream, []);
  assert.equal(cli.json.projectRoot, root);
  assert.deepEqual(cli.json.config, { path: projectLayout(root).configPath, exists: false, valid: null });
  assert.equal(resolve(root, 'resume-or-new').result.blocked.code, 'no-upstream-tasks');
});

test('no upstream but a valid receipt → exit 4 no-upstream-tasks and warnings list the receipt run', () => {
  const root = tempProject();
  const tasks = writeUpstream(root, 'A');
  initRun(root, 'A', tasks);
  fs.rmSync(path.join(upstreamDir(root), 'A'), { recursive: true });
  const { result, exit } = resolve(root, 'new');
  assert.equal(exit, 4);
  assert.equal(result.blocked.code, 'no-upstream-tasks');
  assert.match(result.blocked.reason, /A/);
  const warning = result.warnings.find((item) => item.code === 'initialized-without-upstream');
  assert.ok(warning, JSON.stringify(result.warnings));
  assert.match(warning.detail, /\bA\b/);
  assert.equal(result.initialized.length, 1);
  assert.equal(result.initialized[0].valid, true);
});

// ---------- 单 / 多上游 ----------

test('single upstream → upstream-latest with initResult=null', () => {
  const root = tempProject();
  const tasks = writeUpstream(root, '2026-09-07-gosvc-01');
  const cli = runCli(['--project', root, '--intent', 'new']);
  assert.equal(cli.status, 0, cli.stderr);
  assertSchema(cli.json);
  assert.equal(cli.json.blocked, null);
  assert.deepEqual(cli.json.recommended, {
    runId: '2026-09-07-gosvc-01', tasks, initResult: null, state: null, reason: 'upstream-latest',
  });
  assert.equal(cli.json.upstream.length, 1);
  assert.equal(cli.json.upstream[0].valid, true);
  assert.equal(cli.json.upstream[0].digest, digest(read(FIXTURE_TASKS)));
  assert.equal(typeof cli.json.upstream[0].mtimeMs, 'number');
  assert.deepEqual(cli.json.warnings, []);
  // resume-or-new 无在途时与 new 一致
  assert.equal(resolve(root, 'resume-or-new').result.recommended.reason, 'upstream-latest');
});

test('two upstreams with different mtime → the newer one wins regardless of name', () => {
  const root = tempProject();
  const base = 1_700_000_000;
  writeUpstream(root, 'zzz-old', { mtimeSec: base });
  writeUpstream(root, 'aaa-new', { mtimeSec: base + 100 });
  assert.equal(resolve(root, 'new').result.recommended.runId, 'aaa-new');
  fs.utimesSync(path.join(upstreamDir(root), 'zzz-old', 'tasks.json'), base + 200, base + 200);
  assert.equal(resolve(root, 'new').result.recommended.runId, 'zzz-old');
});

test('two upstreams with equal mtime → runId codepoint order descending (not numeric)', () => {
  const root = tempProject();
  const base = 1_700_000_000;
  writeUpstream(root, 'run-01', { mtimeSec: base });
  writeUpstream(root, 'run-02', { mtimeSec: base });
  assert.equal(resolve(root, 'new').result.recommended.runId, 'run-02');

  const root2 = tempProject();
  writeUpstream(root2, 'a-9', { mtimeSec: base });
  writeUpstream(root2, 'a-10', { mtimeSec: base });
  assert.equal(resolve(root2, 'new').result.recommended.runId, 'a-9', 'codepoint order: "9" > "1"');
  assert.ok(compareCodepoint('a-9', 'a-10') > 0);
  assert.ok(compareCodepoint('a-10', 'a-9') < 0);
  assert.equal(compareCodepoint('x', 'x'), 0);
});

test('newer corrupt candidate → exit 4 newer-candidate-corrupt, the older valid one is not picked', () => {
  const root = tempProject();
  const base = 1_700_000_000;
  writeUpstream(root, 'old-good', { mtimeSec: base });
  writeUpstream(root, 'new-bad', { content: '{ not json', mtimeSec: base + 10 });
  const cli = runCli(['--project', root, '--intent', 'new']);
  assert.equal(cli.status, 4);
  assert.equal(cli.json.blocked.code, 'newer-candidate-corrupt');
  assert.match(cli.json.blocked.reason, /new-bad/);
  assert.equal(cli.json.recommended, null);
  const bad = cli.json.upstream.find((item) => item.runId === 'new-bad');
  assert.equal(bad.valid, false);
  assert.ok(cli.json.warnings.some((item) => item.code === 'upstream-invalid' && item.path === path.join(upstreamDir(root), 'new-bad', 'tasks.json')));
  // resume-or-new 无在途时同样阻塞
  assert.equal(resolve(root, 'resume-or-new').result.blocked.code, 'newer-candidate-corrupt');
});

test('older corrupt candidate → newest valid is chosen, warnings carry the corrupt one', () => {
  const root = tempProject();
  const base = 1_700_000_000;
  writeUpstream(root, 'old-bad', { content: '{ not json', mtimeSec: base });
  const good = writeUpstream(root, 'new-good', { mtimeSec: base + 10 });
  const { result, exit } = resolve(root, 'new');
  assert.equal(exit, 0);
  assert.equal(result.recommended.runId, 'new-good');
  assert.equal(result.recommended.tasks, good);
  assert.ok(result.warnings.some((item) => item.code === 'upstream-invalid' && item.path.includes('old-bad')));
});

test('parseable tasks.json that fails validateTasks is valid:false', () => {
  const root = tempProject();
  const doc = read(FIXTURE_TASKS);
  doc.immutable = false;
  writeUpstream(root, 'A', { content: doc });
  const { result, exit } = resolve(root, 'new');
  assert.equal(exit, 4);
  assert.equal(result.blocked.code, 'no-upstream-tasks');
  assert.equal(result.upstream.length, 1);
  assert.equal(result.upstream[0].valid, false);
  assert.equal(result.upstream[0].digest, null);
  assert.match(result.warnings.find((item) => item.code === 'upstream-invalid').detail, /immutable/);
});

test('non-directory entries and directories without tasks.json are skipped with warnings, not candidates', () => {
  const root = tempProject();
  const tasks = writeUpstream(root, 'A');
  fs.writeFileSync(path.join(upstreamDir(root), 'README.md'), '# notes\n');
  fs.mkdirSync(path.join(upstreamDir(root), 'empty'));
  fs.symlinkSync(path.join(root, 'does-not-exist'), path.join(upstreamDir(root), 'dangling'));
  const { result, exit } = resolve(root, 'new');
  assert.equal(exit, 0);
  assert.equal(result.recommended.tasks, tasks);
  assert.equal(result.upstream.length, 1);
  assert.equal(result.warnings.filter((item) => item.code === 'upstream-skipped').length, 3);
});

// ---------- 已初始化 / receipt ----------

test('latest upstream with a valid receipt → upstream-latest-initialized with the receipt path', () => {
  const root = tempProject();
  const tasks = writeUpstream(root, 'A');
  const receipt = initRun(root, 'A', tasks);
  const { result, exit } = resolve(root, 'new');
  assert.equal(exit, 0);
  assert.deepEqual(result.recommended, {
    runId: 'A', tasks, initResult: projectLayout(root, 'A').initReceiptPath, state: null, reason: 'upstream-latest-initialized',
  });
  assert.equal(result.recommended.initResult, path.resolve(receipt.tasks, '..', '..', '..', 'output', 'A', 'init-result.json'));
  assert.equal(result.initialized.length, 1);
  assert.deepEqual(result.initialized[0], {
    runId: 'A', initResult: projectLayout(root, 'A').initReceiptPath, valid: true,
    binding: { tasksSource: tasks, frozenDigest: digest(read(FIXTURE_TASKS)) },
  });
  assert.deepEqual(result.config, { path: projectLayout(root).configPath, exists: true, valid: true });
});

test('receipt corruption for the latest upstream run → exit 4 invalid-receipt (never overwritten)', () => {
  const cases = [
    ['status', (receipt) => { receipt.status = 'planned'; }],
    ['projectRoot', (receipt) => { receipt.projectRoot = path.join(receipt.projectRoot, 'elsewhere'); }],
    ['tasks', (receipt) => { receipt.tasks = path.join(path.dirname(receipt.tasks), 'other.json'); }],
    ['config', (receipt) => { receipt.config = `${receipt.config}.bak`; }],
    ['unparsable', null],
  ];
  for (const [label, mutate] of cases) {
    const root = tempProject();
    const tasks = writeUpstream(root, 'A');
    initRun(root, 'A', tasks);
    const receiptPath = projectLayout(root, 'A').initReceiptPath;
    const before = fs.readFileSync(receiptPath);
    if (mutate) {
      const receipt = read(receiptPath);
      mutate(receipt);
      writeJson(receiptPath, receipt);
    } else fs.writeFileSync(receiptPath, '{ broken');
    const after = fs.readFileSync(receiptPath);
    const cli = runCli(['--project', root, '--intent', 'new']);
    assert.equal(cli.status, 4, `${label}: ${cli.stderr}`);
    assert.equal(cli.json.blocked.code, 'invalid-receipt', label);
    assert.equal(cli.json.recommended, null, label);
    assert.equal(cli.json.initialized[0].valid, false, label);
    assert.equal(cli.json.initialized[0].binding, null, label);
    assert.ok(cli.json.warnings.some((item) => item.code === 'receipt-invalid' && item.path === receiptPath), label);
    assert.ok(after.equals(fs.readFileSync(receiptPath)), `${label}: resolver must not touch the receipt`);
    assert.ok(!before.equals(after), `${label}: mutation must have changed the receipt`);
  }
});

test('receipt missing its frozen tasks copy is invalid', () => {
  const root = tempProject();
  const tasks = writeUpstream(root, 'A');
  const receipt = initRun(root, 'A', tasks);
  fs.rmSync(receipt.tasks);
  const { result, exit } = resolve(root, 'new');
  assert.equal(exit, 4);
  assert.equal(result.blocked.code, 'invalid-receipt');
  assert.match(result.initialized[0].error, /frozen tasks/);
});

test('run directory names round-trip through workflowDirectoryName', () => {
  const root = tempProject();
  const tasks = writeUpstream(root, 'featx');
  initRun(root, 'feat/x', tasks);
  const runDir = projectLayout(root, 'feat/x').runRoot;
  assert.equal(path.basename(runDir), 'feat%2Fx');
  // 非 canonical 别名目录：%41bc 解码为 Abc，再编码不等于 %41bc → 拒绝
  const alias = path.join(projectLayout(root).outputRoot, '%41bc');
  fs.mkdirSync(alias);
  fs.copyFileSync(path.join(runDir, 'init-result.json'), path.join(alias, 'init-result.json'));
  // 非法 % 序列：decodeURIComponent 抛 URIError → 进 warnings，不崩溃
  const broken = path.join(projectLayout(root).outputRoot, 'bad%2');
  fs.mkdirSync(broken);
  fs.writeFileSync(path.join(broken, 'state.json'), '{}\n');
  const { result, exit } = resolve(root, 'new');
  assert.equal(exit, 0);
  assert.equal(result.recommended.reason, 'upstream-latest-initialized');
  assert.equal(result.recommended.runId, 'feat/x');
  assert.deepEqual(result.initialized.map((item) => item.runId), ['feat/x']);
  const rejected = result.warnings.filter((item) => item.code === 'run-dir-invalid');
  assert.deepEqual(rejected.map((item) => item.path).sort(), [alias, broken].sort());
  assert.match(rejected.find((item) => item.path === alias).detail, /not canonical/);
  assert.match(rejected.find((item) => item.path === broken).detail, /not a valid encoding/);
});

test('special directory names %2E / %2E%2E follow the same round-trip rule without crashing', () => {
  const root = tempProject();
  const tasks = writeUpstream(root, 'A');
  const outputRoot = projectLayout(root).outputRoot;
  for (const name of ['%2E', '%2E%2E']) {
    fs.mkdirSync(path.join(outputRoot, name));
    fs.writeFileSync(path.join(outputRoot, name, 'init-result.json'), '{"status":"initialized"}\n');
  }
  assert.equal(workflowDirectoryName('.'), '%2E');
  assert.equal(workflowDirectoryName('..'), '%2E%2E');
  const { result, exit } = resolve(root, 'new');
  assert.equal(exit, 0);
  assert.equal(result.recommended.tasks, tasks);
  // 两个目录 round-trip 成立（runId "." / ".."），但 receipt 内容不合法 → receipt-invalid，不影响选择
  assert.deepEqual(result.initialized.map((item) => item.runId).sort(), ['.', '..']);
  assert.ok(result.initialized.every((item) => item.valid === false));
  assert.equal(result.warnings.filter((item) => item.code === 'receipt-invalid').length, 2);
  assert.equal(result.warnings.filter((item) => item.code === 'run-dir-invalid').length, 0);
});

test('checker-logs / code-review directories under output are ignored silently', () => {
  const root = tempProject();
  writeUpstream(root, 'A');
  const layout = projectLayout(root);
  fs.mkdirSync(path.join(layout.checkerLogRoot, 'x'), { recursive: true });
  fs.mkdirSync(layout.codeReviewRoot, { recursive: true });
  fs.writeFileSync(path.join(layout.outputRoot, 'stray.txt'), 'x');
  const { result } = resolve(root, 'new');
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.initialized, []);
});

// ---------- 在途 ----------

test('one running workflow bound to the latest upstream → bound-inflight with frozen tasks', () => {
  const root = tempProject();
  const tasks = writeUpstream(root, 'A');
  const receipt = initRun(root, 'A', tasks);
  const statePath = startRun(root, 'A', receipt);
  // 上游文件被 touch 得更新也不改选（绑定键按 realpath 仍一致）
  fs.utimesSync(tasks, Date.now() / 1000 + 100, Date.now() / 1000 + 100);
  const cli = runCli(['--project', root, '--intent', 'resume-or-new']);
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(cli.json.recommended, {
    runId: 'A', tasks: receipt.tasks, initResult: projectLayout(root, 'A').initReceiptPath, state: statePath, reason: 'bound-inflight',
  });
  assert.equal(cli.json.recommended.tasks, projectLayout(root, 'A').tasksPath);
  assert.equal(cli.json.inflight.length, 1);
  assert.deepEqual(cli.json.inflight[0], {
    runId: 'A', state: statePath, status: 'running', activeAction: false,
    binding: { tasksSource: tasks, frozenDigest: digest(read(FIXTURE_TASKS)) },
  });
  assert.deepEqual(cli.json.terminal, []);
});

test('activeAction is recorded on inflight entries but does not change the choice', () => {
  const root = tempProject();
  const tasks = writeUpstream(root, 'A');
  const receipt = initRun(root, 'A', tasks);
  const statePath = startRun(root, 'A', receipt);
  const state = read(statePath);
  state.activeAction = { id: 'act-1', kind: 'execute' };
  writeJson(statePath, state);
  const { result, exit } = resolve(root, 'resume-or-new');
  assert.equal(exit, 0);
  assert.equal(result.inflight[0].activeAction, true);
  assert.equal(result.recommended.reason, 'bound-inflight');
});

test('two running workflows → exit 4 ambiguous-inflight', () => {
  const root = tempProject();
  const tasks = writeUpstream(root, 'A');
  startRun(root, 'r1', initRun(root, 'r1', tasks));
  startRun(root, 'r2', initRun(root, 'r2', tasks));
  const cli = runCli(['--project', root, '--intent', 'resume-or-new']);
  assert.equal(cli.status, 4);
  assert.equal(cli.json.blocked.code, 'ambiguous-inflight');
  assert.match(cli.json.blocked.reason, /r1/);
  assert.match(cli.json.blocked.reason, /r2/);
  assert.equal(cli.json.inflight.length, 2);
});

test('terminal states are listed but never chosen; resume-or-new falls through to new', () => {
  const root = tempProject();
  const base = 1_700_000_000;
  const tasksA = writeUpstream(root, 'A', { mtimeSec: base });
  const waiting = startRun(root, 'A', initRun(root, 'A', tasksA));
  setStatus(waiting, 'waiting_user');
  const completed = startRun(root, 'A2', initRun(root, 'A2', tasksA));
  setStatus(completed, 'completed');
  const aborted = startRun(root, 'A3', initRun(root, 'A3', tasksA));
  manager.abort(aborted);
  const failed = startRun(root, 'A4', initRun(root, 'A4', tasksA));
  setStatus(failed, 'technical_failed');
  const tasksB = writeUpstream(root, 'B', { content: variantTasks(), mtimeSec: base + 10 });
  const { result, exit } = resolve(root, 'resume-or-new');
  assert.equal(exit, 0);
  assert.deepEqual(result.inflight, []);
  assert.deepEqual(result.terminal.map((item) => [item.runId, item.status]).sort(), [
    ['A', 'waiting_user'], ['A2', 'completed'], ['A3', 'aborted'], ['A4', 'technical_failed'],
  ]);
  assert.equal(result.terminal[0].state, projectLayout(root, 'A').statePath);
  assert.deepEqual(result.recommended, { runId: 'B', tasks: tasksB, initResult: null, state: null, reason: 'upstream-latest' });
});

test('intent=new ignores a running workflow and warns inflight-present', () => {
  const root = tempProject();
  const base = 1_700_000_000;
  const tasksA = writeUpstream(root, 'A', { mtimeSec: base });
  startRun(root, 'A', initRun(root, 'A', tasksA));
  const tasksB = writeUpstream(root, 'B', { content: variantTasks(), mtimeSec: base + 10 });
  const { result, exit } = resolve(root, 'new');
  assert.equal(exit, 0);
  assert.deepEqual(result.recommended, { runId: 'B', tasks: tasksB, initResult: null, state: null, reason: 'upstream-latest' });
  const warning = result.warnings.find((item) => item.code === 'inflight-present');
  assert.ok(warning);
  assert.match(warning.detail, /\bA\b/);
});

// A8 第一条
test('A8: running A (receipt.tasksSource → upstream A) + newer upstream B, resume-or-new → exit 4 inflight-upstream-mismatch', () => {
  const root = tempProject();
  const base = 1_700_000_000;
  const tasksA = writeUpstream(root, 'A', { mtimeSec: base });
  startRun(root, 'A', initRun(root, 'A', tasksA));
  const tasksB = writeUpstream(root, 'B', { content: variantTasks(), mtimeSec: base + 10 });
  const cli = runCli(['--project', root, '--intent', 'resume-or-new']);
  assert.equal(cli.status, 4, cli.stderr);
  assert.equal(cli.json.blocked.code, 'inflight-upstream-mismatch');
  assert.match(cli.json.blocked.reason, /\bA\b/);
  assert.match(cli.json.blocked.reason, /\bB\b/);
  assert.match(cli.json.blocked.recovery, /abort/);
  assert.equal(cli.json.recommended, null);
  assert.equal(cli.json.inflight[0].binding.tasksSource, tasksA);
  assert.equal(cli.json.upstream.find((item) => item.runId === 'B').tasks, tasksB);
});

test('running B + latest upstream B → bound-inflight even with an older upstream A around', () => {
  const root = tempProject();
  const base = 1_700_000_000;
  writeUpstream(root, 'A', { mtimeSec: base });
  const tasksB = writeUpstream(root, 'B', { content: variantTasks(), mtimeSec: base + 10 });
  const receipt = initRun(root, 'B', tasksB);
  startRun(root, 'B', receipt);
  const { result, exit } = resolve(root, 'resume-or-new');
  assert.equal(exit, 0);
  assert.equal(result.recommended.reason, 'bound-inflight');
  assert.equal(result.recommended.runId, 'B');
  assert.equal(result.recommended.tasks, receipt.tasks);
});

test('binding also matches by frozen digest when the upstream was republished at another path', () => {
  const root = tempProject();
  const base = 1_700_000_000;
  const tasksA = writeUpstream(root, 'A', { mtimeSec: base });
  startRun(root, 'A', initRun(root, 'A', tasksA));
  fs.rmSync(path.join(upstreamDir(root), 'A'), { recursive: true });
  writeUpstream(root, 'A-republished', { mtimeSec: base + 10 }); // 同一份内容，不同路径
  const { result, exit } = resolve(root, 'resume-or-new');
  assert.equal(exit, 0);
  assert.equal(result.recommended.reason, 'bound-inflight');
  assert.equal(result.recommended.runId, 'A');
});

test('frozen copy carrying init-derived testScopes still binds by digest and never reports drift', () => {
  // 3.3.5 起 L1 冻结副本顶层多一块 init 派生的 testScopes；绑定 digest 必须剥掉它只看上游合同，
  // 否则每个已初始化的 L1 项目都会被误判成 upstream-content-drift（intent=new 直接 blocked）
  const root = tempProject();
  const tasksA = writeUpstream(root, 'A');
  const receipt = initRun(root, 'A', tasksA);
  const frozen = read(receipt.tasks);
  assert.ok(frozen.testScopes && typeof frozen.testScopes === 'object', 'fixture init must freeze testScopes (CHECKER makes it custom → project/none)');
  assert.notEqual(digest(frozen), digest(read(tasksA)), 'whole-document digest differs precisely because of testScopes');
  const fresh = resolve(root, 'new');
  assert.equal(fresh.exit, 0);
  assert.equal(fresh.result.recommended.reason, 'upstream-latest-initialized');
  assert.equal(fresh.result.warnings.some((w) => w.code === 'upstream-content-drift'), false);
  assert.equal(fresh.result.initialized.find((item) => item.runId === 'A').binding.frozenDigest, digest(read(tasksA)));
  // 上游改路径重发同一内容 → 仍靠 digest 命中在途绑定
  startRun(root, 'A', receipt);
  fs.rmSync(path.join(upstreamDir(root), 'A'), { recursive: true });
  writeUpstream(root, 'A-republished');
  const inflight = resolve(root, 'resume-or-new');
  assert.equal(inflight.exit, 0);
  assert.equal(inflight.result.recommended.reason, 'bound-inflight');
});

test('running A with the upstream directory deleted → bound-inflight-no-upstream using the frozen copy', () => {
  const root = tempProject();
  const tasksA = writeUpstream(root, 'A');
  const receipt = initRun(root, 'A', tasksA);
  const statePath = startRun(root, 'A', receipt);
  fs.rmSync(path.join(root, '.cospowers', 'docs', '5-task-decompose'), { recursive: true });
  const cli = runCli(['--project', root, '--intent', 'resume-or-new']);
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(cli.json.recommended, {
    runId: 'A', tasks: receipt.tasks, initResult: projectLayout(root, 'A').initReceiptPath, state: statePath, reason: 'bound-inflight-no-upstream',
  });
  assert.ok(fs.existsSync(cli.json.recommended.tasks));
  assert.ok(cli.json.warnings.some((item) => item.code === 'inflight-no-upstream'));
  // tasksSource 原文件已删：绑定键退化为 path.resolve 规范化字符串，不报错
  assert.equal(cli.json.inflight[0].binding.tasksSource, tasksA);
});

test('running workflow whose receipt is missing or invalid → exit 4 invalid-receipt under resume-or-new', () => {
  const root = tempProject();
  const tasks = writeUpstream(root, 'A');
  const receipt = initRun(root, 'A', tasks);
  startRun(root, 'A', receipt);
  const receiptPath = projectLayout(root, 'A').initReceiptPath;
  fs.rmSync(receiptPath);
  let { result, exit } = resolve(root, 'resume-or-new');
  assert.equal(exit, 4);
  assert.equal(result.blocked.code, 'invalid-receipt');
  assert.equal(result.inflight[0].binding, null);
  assert.ok(result.warnings.some((item) => item.code === 'inflight-receipt-invalid'));

  fs.writeFileSync(receiptPath, '{"status":"planned"}\n');
  ({ result, exit } = resolve(root, 'resume-or-new'));
  assert.equal(exit, 4);
  assert.equal(result.blocked.code, 'invalid-receipt');
});

test('state.json that cannot be trusted is warned and neither inflight nor terminal', () => {
  const root = tempProject();
  const tasks = writeUpstream(root, 'A');
  const receipt = initRun(root, 'A', tasks);
  const statePath = startRun(root, 'A', receipt);
  const state = read(statePath);
  state.workflowRunId = 'someone-else';
  writeJson(statePath, state);
  const { result, exit } = resolve(root, 'resume-or-new');
  assert.equal(exit, 0);
  assert.deepEqual(result.inflight, []);
  assert.deepEqual(result.terminal, []);
  assert.ok(result.warnings.some((item) => item.code === 'state-invalid' && item.path === statePath));
  assert.equal(result.recommended.reason, 'upstream-latest-initialized');
});

// ---------- 绑定键 ----------

// A8 第二条
test('A8: interactive run custom-A bound to upstream A, intent=new → upstream-latest-initialized with runId custom-A', () => {
  const root = tempProject();
  const tasksA = writeUpstream(root, 'A');
  initRun(root, 'custom-A', tasksA);
  const cli = runCli(['--project', root, '--intent', 'new']);
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(cli.json.recommended, {
    runId: 'custom-A', tasks: tasksA, initResult: projectLayout(root, 'custom-A').initReceiptPath, state: null, reason: 'upstream-latest-initialized',
  });
  assert.equal(cli.json.initialized[0].binding.tasksSource, tasksA);
});

test('directory named after the upstream but bound elsewhere → exit 4 receipt-binding-mismatch', () => {
  const root = tempProject();
  const other = path.join(root, 'other-tasks.json');
  writeJson(other, variantTasks());
  initRun(root, 'A', other); // receipt 目录名 A，但 tasksSource/frozen digest 都指向 other
  writeUpstream(root, 'A');
  const cli = runCli(['--project', root, '--intent', 'new']);
  assert.equal(cli.status, 4, cli.stderr);
  assert.equal(cli.json.blocked.code, 'receipt-binding-mismatch');
  assert.equal(cli.json.recommended, null);
  assert.equal(cli.json.initialized[0].valid, true);
  assert.equal(cli.json.initialized[0].binding.tasksSource, other);
  assert.notEqual(cli.json.initialized[0].binding.frozenDigest, cli.json.upstream[0].digest);
});

test('one upstream initialized twice → exit 4 ambiguous-initialized', () => {
  const root = tempProject();
  const tasksA = writeUpstream(root, 'A');
  initRun(root, 'r1', tasksA);
  initRun(root, 'r2', tasksA);
  for (const intent of ['new', 'resume-or-new']) {
    const cli = runCli(['--project', root, '--intent', intent]);
    assert.equal(cli.status, 4, `${intent}: ${cli.stderr}`);
    assert.equal(cli.json.blocked.code, 'ambiguous-initialized');
    assert.match(cli.json.blocked.reason, /r1/);
    assert.match(cli.json.blocked.reason, /r2/);
  }
});

test('older initialized upstream A + newer uninitialized upstream B, intent=new → B (not A)', () => {
  const root = tempProject();
  const base = 1_700_000_000;
  const tasksA = writeUpstream(root, 'A', { mtimeSec: base });
  initRun(root, 'A', tasksA);
  const tasksB = writeUpstream(root, 'B', { content: variantTasks(), mtimeSec: base + 10 });
  const { result } = resolve(root, 'new');
  assert.deepEqual(result.recommended, { runId: 'B', tasks: tasksB, initResult: null, state: null, reason: 'upstream-latest' });
});

// ---------- 配置 ----------

test('corrupt tdd-loop-config.json → config.valid=false while the script still exits 0', () => {
  const root = tempProject();
  writeUpstream(root, 'A');
  const configPath = projectLayout(root).configPath;
  fs.mkdirSync(path.dirname(configPath), { recursive: true });

  fs.writeFileSync(configPath, '{ nope');
  let cli = runCli(['--project', root, '--intent', 'new']);
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(cli.json.config.exists, true);
  assert.equal(cli.json.config.valid, false);
  assert.match(cli.json.config.error, /unparsable/);
  assert.equal(cli.json.recommended.reason, 'upstream-latest');

  for (const levels of [[], ['L3'], ['L1', 'L1'], 'L1', undefined]) {
    writeJson(configPath, { protocolVersion: '3.0', levels });
    cli = runCli(['--project', root, '--intent', 'new']);
    assert.equal(cli.status, 0);
    assert.equal(cli.json.config.valid, false, JSON.stringify(levels));
    assert.match(cli.json.config.error, /levels/);
  }
  writeJson(configPath, []);
  assert.equal(resolve(root, 'new').result.config.valid, false);

  writeJson(configPath, { protocolVersion: '3.0', levels: ['L1', 'L2'] });
  const { result } = resolve(root, 'new');
  assert.deepEqual(result.config, { path: configPath, exists: true, valid: true });
});

// ---------- 半写 run ----------

test('frozen input/<id>/tasks.json without a receipt counts as uninitialized and apply still succeeds', () => {
  const root = tempProject();
  const tasks = writeUpstream(root, 'A');
  // 半写 run：apply 已落 config / rules / 冻结 tasks，但 receipt 没写出来（apply 的最后一步）
  const frozen = initRun(root, 'A', tasks).tasks;
  fs.rmSync(projectLayout(root, 'A').initReceiptPath);
  const { result, exit } = resolve(root, 'new');
  assert.equal(exit, 0);
  assert.deepEqual(result.recommended, { runId: 'A', tasks, initResult: null, state: null, reason: 'upstream-latest' });
  assert.deepEqual(result.initialized, []);
  const receipt = initRun(root, result.recommended.runId, result.recommended.tasks);
  assert.equal(receipt.tasks, frozen);
  assert.equal(resolve(root, 'new').result.recommended.reason, 'upstream-latest-initialized');
});

// ---------- 只读 ----------

test('resolver never writes into the project', () => {
  const root = tempProject();
  const tasks = writeUpstream(root, 'A');
  startRun(root, 'A', initRun(root, 'A', tasks));
  const snapshot = () => {
    const files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else files.push([path.relative(root, full), fs.readFileSync(full, 'utf8'), fs.statSync(full).mtimeMs]);
      }
    };
    walk(path.join(root, '.cospowers'));
    return JSON.stringify(files);
  };
  const before = snapshot();
  for (const intent of ['new', 'resume-or-new']) assert.equal(runCli(['--project', root, '--intent', intent]).status, 0);
  assert.equal(snapshot(), before);
});

// ---------- M1：路径命中但上游原地改写 ----------

test('M1: upstream rewritten in place after init, intent=new → exit 4 receipt-upstream-drift', () => {
  const root = tempProject();
  const tasksA = writeUpstream(root, 'A');
  initRun(root, 'A', tasksA);
  const before = read(projectLayout(root, 'A').initReceiptPath);
  writeJson(tasksA, variantTasks()); // 同一路径、不同内容、mtime 更新
  const cli = runCli(['--project', root, '--intent', 'new']);
  assert.equal(cli.status, 4, cli.stderr);
  assert.equal(cli.json.blocked.code, 'receipt-upstream-drift');
  assert.equal(cli.json.recommended, null);
  const frozenDigest = digest(read(FIXTURE_TASKS));
  const upstreamDigest = digest(variantTasks());
  assert.match(cli.json.blocked.reason, /\bA\b/);
  assert.ok(cli.json.blocked.reason.includes(frozenDigest) && cli.json.blocked.reason.includes(upstreamDigest));
  assert.match(cli.json.blocked.recovery, /--workflow-run-id/);
  const warning = cli.json.warnings.find((item) => item.code === 'upstream-content-drift');
  assert.ok(warning);
  assert.equal(warning.path, tasksA);
  assert.ok(warning.detail.includes('A') && warning.detail.includes(frozenDigest) && warning.detail.includes(upstreamDigest));
  assert.deepEqual(read(projectLayout(root, 'A').initReceiptPath), before, 'receipt untouched');
  // 无在途时 resume-or-new 落到 new 路径，同样阻塞
  assert.equal(resolve(root, 'resume-or-new').result.blocked.code, 'receipt-upstream-drift');
});

test('M1: running A with its upstream rewritten in place, resume-or-new → still bound-inflight plus drift warning', () => {
  const root = tempProject();
  const tasksA = writeUpstream(root, 'A');
  const receipt = initRun(root, 'A', tasksA);
  const statePath = startRun(root, 'A', receipt);
  writeJson(tasksA, variantTasks());
  const cli = runCli(['--project', root, '--intent', 'resume-or-new']);
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(cli.json.recommended, {
    runId: 'A', tasks: receipt.tasks, initResult: projectLayout(root, 'A').initReceiptPath, state: statePath, reason: 'bound-inflight',
  });
  const warning = cli.json.warnings.find((item) => item.code === 'upstream-content-drift');
  assert.ok(warning, JSON.stringify(cli.json.warnings));
  assert.equal(warning.path, tasksA);
  assert.ok(warning.detail.includes(digest(variantTasks())));
});

test('M1: digest hit never reports drift even when tasksSource points elsewhere', () => {
  const root = tempProject();
  const other = path.join(root, 'copy-of-A.json');
  fs.copyFileSync(FIXTURE_TASKS, other);
  initRun(root, 'A', other); // tasksSource → copy-of-A.json，内容与上游 A 相同
  const tasksA = writeUpstream(root, 'A');
  const { result, exit } = resolve(root, 'new');
  assert.equal(exit, 0);
  assert.equal(result.recommended.reason, 'upstream-latest-initialized');
  assert.equal(result.recommended.tasks, tasksA);
  assert.equal(result.initialized[0].binding.tasksSource, other);
  assert.ok(!result.warnings.some((item) => item.code === 'upstream-content-drift'));
  assert.equal(result.blocked, null);
});

// ---------- M2：终态 run 不经绑定复用 ----------

test('M2: receipt bound to the only upstream but its state is terminal → exit 4 bound-run-terminal', () => {
  for (const status of ['waiting_user', 'technical_failed', 'aborted', 'completed']) {
    const root = tempProject();
    const tasksA = writeUpstream(root, 'A');
    const statePath = startRun(root, 'A', initRun(root, 'A', tasksA));
    if (status === 'aborted') manager.abort(statePath);
    else setStatus(statePath, status);
    for (const intent of ['new', 'resume-or-new']) {
      const cli = runCli(['--project', root, '--intent', intent]);
      assert.equal(cli.status, 4, `${status}/${intent}: ${cli.stderr}`);
      assert.equal(cli.json.blocked.code, 'bound-run-terminal', `${status}/${intent}`);
      assert.match(cli.json.blocked.reason, /\bA\b/);
      assert.ok(cli.json.blocked.reason.includes(status), `${status}/${intent}: ${cli.json.blocked.reason}`);
      assert.match(cli.json.blocked.recovery, /resume\/abort/);
      assert.equal(cli.json.recommended, null);
      assert.deepEqual(cli.json.terminal, [{ runId: 'A', state: statePath, status }]);
      assert.deepEqual(cli.json.inflight, []);
    }
  }
});

test('M2: running run bound to the same upstream, intent=new → still upstream-latest-initialized with inflight-present', () => {
  const root = tempProject();
  const tasksA = writeUpstream(root, 'A');
  const statePath = startRun(root, 'A', initRun(root, 'A', tasksA));
  const cli = runCli(['--project', root, '--intent', 'new']);
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(cli.json.recommended, {
    runId: 'A', tasks: tasksA, initResult: projectLayout(root, 'A').initReceiptPath, state: statePath, reason: 'upstream-latest-initialized',
  });
  assert.ok(cli.json.warnings.some((item) => item.code === 'inflight-present'));
  assert.ok(!cli.json.blocked);
});

test('M2: drift takes precedence over terminal state on the same receipt', () => {
  const root = tempProject();
  const tasksA = writeUpstream(root, 'A');
  const statePath = startRun(root, 'A', initRun(root, 'A', tasksA));
  setStatus(statePath, 'completed');
  writeJson(tasksA, variantTasks());
  const { result, exit } = resolve(root, 'new');
  assert.equal(exit, 4);
  assert.equal(result.blocked.code, 'receipt-upstream-drift');
});

// ---------- L2：在途命中时更新的损坏候选只告警 ----------

test('L2: running A bound to latest valid A, a newer corrupt candidate only warns; without a match it blocks', () => {
  const root = tempProject();
  const base = 1_700_000_000;
  const tasksA = writeUpstream(root, 'A', { mtimeSec: base });
  const receipt = initRun(root, 'A', tasksA);
  const statePath = startRun(root, 'A', receipt);
  writeUpstream(root, 'B-bad', { content: '{ not json', mtimeSec: base + 10 });
  const cli = runCli(['--project', root, '--intent', 'resume-or-new']);
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(cli.json.recommended, {
    runId: 'A', tasks: receipt.tasks, initResult: projectLayout(root, 'A').initReceiptPath, state: statePath, reason: 'bound-inflight',
  });
  const ignored = cli.json.warnings.find((item) => item.code === 'newer-candidate-corrupt-ignored');
  assert.ok(ignored, JSON.stringify(cli.json.warnings));
  assert.match(ignored.detail, /B-bad/);
  assert.ok(cli.json.warnings.some((item) => item.code === 'upstream-invalid'));
  // new 路径仍阻塞
  assert.equal(resolve(root, 'new').result.blocked.code, 'newer-candidate-corrupt');
  // 在途不匹配最新有效候选 + 更新的损坏候选 → 仍是 newer-candidate-corrupt（不猜哪个才是真最新）
  writeUpstream(root, 'C', { content: variantTasks(), mtimeSec: base + 5 });
  const { result, exit } = resolve(root, 'resume-or-new');
  assert.equal(exit, 4);
  assert.equal(result.blocked.code, 'newer-candidate-corrupt');
});

// ---------- L3：上游 realpath 逃出项目根 ----------

test('L3: upstream tasks.json resolving outside the project root is valid:false with upstream-outside-project', { skip: process.platform === 'win32' ? 'symlink' : false }, () => {
  const root = tempProject();
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-outside-')));
  const outsideTasks = path.join(outside, 'tasks.json');
  fs.copyFileSync(FIXTURE_TASKS, outsideTasks);
  // 目录级 symlink 指向项目外
  fs.symlinkSync(outside, path.join(upstreamDir(root), 'linked-dir'));
  // 文件级 symlink 指向项目外
  fs.mkdirSync(path.join(upstreamDir(root), 'linked-file'));
  fs.symlinkSync(outsideTasks, path.join(upstreamDir(root), 'linked-file', 'tasks.json'));
  let { result, exit } = resolve(root, 'new');
  assert.equal(exit, 4);
  assert.equal(result.blocked.code, 'no-upstream-tasks');
  assert.equal(result.upstream.length, 2);
  assert.ok(result.upstream.every((item) => item.valid === false && item.tasks === outsideTasks && item.digest === null));
  assert.equal(result.warnings.filter((item) => item.code === 'upstream-outside-project').length, 2);
  // 项目内的 symlink 正常
  const inside = writeUpstream(root, 'real');
  fs.symlinkSync(path.join(upstreamDir(root), 'real'), path.join(upstreamDir(root), 'alias'));
  ({ result, exit } = resolve(root, 'new'));
  assert.equal(exit, 0);
  assert.equal(result.upstream.filter((item) => item.valid).length, 2);
  assert.equal(result.recommended.tasks, inside);
});

// ---------- L4：老 receipt 无 confirmation ----------

test('L4: a legacy receipt without confirmation is still valid and recommended', () => {
  const root = tempProject();
  const tasksA = writeUpstream(root, 'A');
  initRun(root, 'A', tasksA);
  const receiptPath = projectLayout(root, 'A').initReceiptPath;
  const receipt = read(receiptPath);
  assert.ok(receipt.confirmation, 'fresh apply writes confirmation');
  delete receipt.confirmation;
  writeJson(receiptPath, receipt);
  const { result, exit } = resolve(root, 'new');
  assert.equal(exit, 0);
  assert.equal(result.initialized[0].valid, true);
  assert.deepEqual(result.recommended, { runId: 'A', tasks: tasksA, initResult: receiptPath, state: null, reason: 'upstream-latest-initialized' });
});

// ---------- L10：未预期异常 ----------

test('L10: unexpected exceptions become blocked.code=internal-error with exit 3', () => {
  const root = tempProject();
  writeUpstream(root, 'A');
  const original = fs.existsSync;
  const stderrWrite = process.stderr.write;
  let captured = '';
  fs.existsSync = () => { throw new TypeError('boom from existsSync'); };
  process.stderr.write = (chunk) => { captured += String(chunk); return true; };
  let result;
  try {
    result = resolveWorkflowRun({ project: root, intent: 'new' });
  } finally {
    fs.existsSync = original;
    process.stderr.write = stderrWrite;
  }
  assertSchema(result);
  assert.equal(result.blocked.code, 'internal-error');
  assert.match(result.blocked.reason, /boom from existsSync/);
  assert.equal(result.recommended, null);
  assert.equal(exitCodeFor(result), 3);
  assert.match(captured, /TypeError: boom from existsSync/);
  assert.match(captured, /resolve_workflow_run\.js/);
});
