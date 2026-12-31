'use strict';
// 用假 step 驱动状态机：不调模型，不联网。coder 与 agent step 都用本地 node 脚本代替。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const MANAGER = path.join(__dirname, '..', 'scripts', 'manager.js');
const L = require('../scripts/lib');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'tdd-slim-')); }
function write(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof text === 'string' ? text : `${JSON.stringify(text, null, 2)}\n`); }
function run(args, opts = {}) {
  const r = spawnSync(process.execPath, [MANAGER, ...args], { encoding: 'utf8', ...opts });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* 留给断言看 stdout */ }
  return { code: r.status, json, stdout: r.stdout, stderr: r.stderr };
}

// 假 coder：读 brief，把「计划」写进可写范围。计划由环境变量 FAKE_PLAN 指定：每次调用按顺序消费一行。
// 行格式：<相对路径>=<内容>，多个用 ; 分隔；空行表示什么也不写。
function fakeCoderScript(dir) {
  const file = path.join(dir, 'fake-coder.js');
  write(file, `
const fs = require('fs'); const path = require('path');
const brief = process.argv[2]; const source = process.argv[3];
const planFile = process.env.FAKE_PLAN; const lines = fs.readFileSync(planFile, 'utf8').split('\\n');
const idx = Number(fs.existsSync(planFile + '.idx') ? fs.readFileSync(planFile + '.idx', 'utf8') : '0');
fs.writeFileSync(planFile + '.idx', String(idx + 1));
const line = lines[idx] || '';
for (const item of line.split(';').filter(Boolean)) {
  const [rel, content] = item.split('=');
  if (rel === 'blocked') { const dir = /写到 (\\S+)\\/blocked\\.md/.exec(fs.readFileSync(brief, 'utf8'))[1]; fs.mkdirSync(dir, {recursive:true}); fs.writeFileSync(path.join(dir, 'blocked.md'), content || 'stuck'); continue; }
  const target = path.isAbsolute(rel) ? rel : path.join(source, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content || '');
}
`);
  return file;
}

// 假 command step：按 FAKE_STEP_<ID> 环境变量给的序列决定每次 pass 与否（字符串 "1,0,1"），没给就 pass。
function fakeStepScript(dir) {
  const file = path.join(dir, 'fake-step.js');
  write(file, `
const fs = require('fs'); const path = require('path');
const req = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const key = 'FAKE_STEP_' + req.step.toUpperCase().replace(/-/g, '_');
const seqFile = process.env[key];
let pass = true;
if (seqFile) { const seq = fs.readFileSync(seqFile, 'utf8').trim().split(','); const i = Number(fs.existsSync(seqFile + '.idx') ? fs.readFileSync(seqFile + '.idx', 'utf8') : '0'); fs.writeFileSync(seqFile + '.idx', String(i + 1)); const v = seq[Math.min(i, seq.length - 1)] || '1'; if (v === 'x') process.exit(0); pass = v === '1'; }
const tests = [{ name: req.step + ' case', status: pass ? 'passed' : 'failed', duration: 1, message: pass ? '' : 'want 1 got 2', filePath: 'src/a.js', line: 3, extra: { kind: 'assert' } }];
fs.mkdirSync(path.dirname(req.reportPath), { recursive: true });
fs.writeFileSync(req.reportPath, JSON.stringify({ step: req.step, pass, ctrf: { results: { tool: { name: 'fake' }, summary: { tests: 1, passed: pass ? 1 : 0, failed: pass ? 0 : 1, pending: 0, skipped: 0, other: 0, start: 0, stop: 0 }, tests } } }));
`);
  return file;
}

function project(opts = {}) {
  const root = tmp();
  const bin = tmp(); // 假脚本和计划文件放在项目外，免得它们的状态文件被快照当成改动
  const coder = fakeCoderScript(bin);
  const step = fakeStepScript(bin);
  spawnSync('git', ['init', '-q'], { cwd: root }); // 真实项目都是 git 仓；越界检测依赖 git status
  write(path.join(root, 'package.json'), { name: 'x', scripts: { test: 'node --test' } });
  write(path.join(root, 'src', 'a.js'), 'module.exports = 1;\n');
  spawnSync('git', ['add', '-A'], { cwd: root });
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'base'], { cwd: root });
  const before = opts.before ?? [
    { id: 'author-tests', kind: 'agent', prompt: 'agents/coder.md', role: 'tests', scope: 'testPaths' },
    { id: 'red', kind: 'command', run: step, expect: 'fail' },
  ];
  const config = {
    // 项目声明的测试契约：框架不探测语言，只认这三个字段
    tests: opts.tests === null ? undefined : (opts.tests ?? { run: 'node --test {testPaths}', paths: ['**/*.test.js'] }),
    coder: { kind: 'command', run: `${process.execPath} ${coder} {brief} {source}`, roles: ['lazy'] },
    agentCommand: `${process.execPath} ${coder} {input} {source}`,
    before,
    after: opts.after ?? [{ id: 'verify-scope', kind: 'command', run: 'steps/verify-scope.js' }, { id: 'unit', kind: 'command', run: step }],
    finally: opts.finally ?? [],
    maxRounds: opts.maxRounds ?? 3, finallyMaxRounds: opts.finallyMaxRounds ?? 1, maxParallel: 3,
    ...(opts.isolation ? { isolation: opts.isolation } : {}),
    worktreeRoot: opts.worktreeRoot ?? path.join(root, '.cospowers', 'worktrees'),
  };
  write(path.join(root, '.cospowers', 'tdd-slim.json'), config);
  const tasks = opts.tasks ?? [
    { id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js', 'src/base.test.js'], testRequirements: ['x'] },
    { id: 'TASK-002', objective: 'use base', outputs: ['src/use.js'], dependencies: ['TASK-001'], writeScope: ['src/use.js', 'src/use.test.js'], testRequirements: ['y'] },
  ];
  write(path.join(root, '.cospowers', 'docs', '5-task-decompose', 'output', 'run-1', 'tasks.json'), { protocolVersion: '3.0', immutable: true, tasks });
  return { root, bin, coder, step };
}

function plan(root, lines) { const f = path.join(tmp(), 'plan.txt'); write(f, lines.join('\n')); return f; }
function seq(root, id, values) { const f = path.join(tmp(), `seq-${id}.txt`); write(f, values.join(',')); return f; }
function statePath(root) { return path.join(root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'run-1', 'state.json'); }

test('默认流程：写测试 → RED → 实现 → 围栏 → GREEN，两个串行 task 全通过', () => {
  const p = project();
  const env = { ...process.env, FAKE_PLAN: plan(p.root, [
    'src/base.test.js=t1', 'src/base.js=impl1',     // TASK-001：author-tests、implement
    'src/use.test.js=t2', 'src/use.js=impl2',       // TASK-002
  ]), FAKE_STEP_RED: seq(p.root, 'red', ['0']) };
  const init = run(['init', '--project', p.root]);
  assert.equal(init.code, 0, init.stdout);
  assert.equal(init.json.run, 'run-1');
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.status, 'passed');
  assert.deepEqual(r.json.tasks['TASK-001'].changedFiles, ['src/base.js', 'src/base.test.js']);
  assert.equal(r.json.tasks['TASK-002'].round, 1);
  const brief = fs.readFileSync(path.join(p.root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'run-1', 'tasks', 'TASK-002', 'round-1', 'brief.md'), 'utf8');
  assert.match(brief, /依赖任务改过的文件[\s\S]*TASK-001：src\/base\.js/);
  assert.match(brief, /RED，预期失败/);
  assert.match(brief, /goal: implement/);
  assert.ok(fs.existsSync(path.join(p.root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'run-1', 'run-result.json')));
});

test('RED 不成立（测试在实现前就通过）算技术失败，不进 coder', () => {
  const p = project();
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.test.js=t1']), FAKE_STEP_RED: seq(p.root, 'red', ['1']) };
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.code, 10);
  assert.equal(r.json.tasks['TASK-001'].status, 'technical_failed');
  assert.match(r.json.tasks['TASK-001'].error, /RED 不成立/);
  assert.equal(r.json.tasks['TASK-001'].round, 0);
});

test('after 失败进下一轮，新 brief 带失败项；maxRounds 用完阻塞并记 blocked.md', () => {
  const p = project({ maxRounds: 2, tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js', 'src/base.test.js'], testRequirements: ['x'] }] });
  const env = { ...process.env,
    FAKE_PLAN: plan(p.root, ['src/base.test.js=t1', 'src/base.js=v1', 'src/base.js=v2;blocked=测试 3 挂在外部依赖']),
    FAKE_STEP_RED: seq(p.root, 'red', ['0']), FAKE_STEP_UNIT: seq(p.root, 'unit', ['0', '0']) };
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.code, 2, r.stdout);
  const t = r.json.tasks['TASK-001'];
  assert.equal(t.status, 'blocked');
  assert.equal(t.round, 2);
  assert.match(t.blockedPath, /round-2\/blocked\.md$/);
  const brief2 = fs.readFileSync(path.join(p.root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'run-1', 'tasks', 'TASK-001', 'round-2', 'brief.md'), 'utf8');
  assert.match(brief2, /- verify-scope：通过/);
  assert.match(brief2, /- unit：未通过[\s\S]*unit case \(src\/a\.js:3\)[\s\S]*want 1 got 2/);
  assert.match(brief2, /最后一轮/);
});

test('coder 没改文件只写 blocked.md → 立即阻塞，不烧剩余轮数', () => {
  const p = project({ maxRounds: 3, tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js', 'src/base.test.js'], testRequirements: ['x'] }] });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.test.js=t1', 'src/base.js=v1', 'blocked=测试自相矛盾']), FAKE_STEP_RED: seq(p.root, 'red', ['0']), FAKE_STEP_UNIT: seq(p.root, 'unit', ['0', '0', '0']) };
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.code, 2, r.stdout);
  const t = r.json.tasks['TASK-001'];
  assert.equal(t.status, 'blocked');
  assert.equal(t.round, 2, '第 2 轮没改文件就该停，不该跑到第 3 轮');
  assert.match(t.error, /未改动任何文件并写了 blocked\.md/);
});

test('参考范围之外的改动不再被 verify-scope 拦下：报告里标 scope-outside，task 照常通过', () => {
  const p = project({ tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js', 'src/base.test.js'], testRequirements: ['x'] }], maxRounds: 1 });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.test.js=t1', 'src/base.js=v1;src/other.js=oops']), FAKE_STEP_RED: seq(p.root, 'red', ['0']) };
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.code, 0, r.stdout);
  const report = JSON.parse(fs.readFileSync(path.join(p.root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'run-1', 'tasks', 'TASK-001', 'round-1', 'verify-scope', 'report.json'), 'utf8'));
  assert.equal(report.pass, true);
  const other = report.ctrf.results.tests.find((t) => t.filePath === 'src/other.js');
  assert.equal(other.status, 'passed'); assert.equal(other.extra.kind, 'scope-outside'); assert.match(other.message, /参考范围之外的改动（已记录）/);
  assert.deepEqual(r.json.tasks['TASK-001'].outsideScope, ['src/other.js']);
});

test('finally 失败 → 临时修复任务 → after → 重跑 finally 通过', () => {
  const p = project({ finally: [{ id: 'func', kind: 'command', run: fakeStepScript(tmp()) }], finallyMaxRounds: 1,
    tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js', 'src/base.test.js'], testRequirements: ['x'] }] });
  const env = { ...process.env,
    FAKE_PLAN: plan(p.root, ['src/base.test.js=t1', 'src/base.js=v1', 'src/base.js=v2']),
    FAKE_STEP_RED: seq(p.root, 'red', ['0']), FAKE_STEP_FUNC: seq(p.root, 'func', ['0', '1']) };
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.status, 'passed');
  assert.equal(r.json.finally.status, 'passed');
  assert.equal(r.json.finally.fixCount, 1);
  assert.equal(r.json.tasks['FIX-001'].status, 'passed');
  const brief = fs.readFileSync(path.join(p.root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'run-1', 'finally', 'FIX-001', 'round-1', 'brief.md'), 'utf8');
  assert.match(brief, /goal: fix-finally/);
  assert.match(brief, /- func：未通过/);
  assert.match(brief, /TASK-001：base/);
});

test('finally 的 brief 是需求索引：三种入口都给得出需求，status 带 finally 各 step 的 report 路径', () => {
  const cases = [
    { name: 'decompose', args: [], expect: [/需求来源：任务拆解：.*tasks\.json/, /objective: base/, /1\. 返回 201/] },
    { name: 'doc', args: ['--doc', 'docs/spec.md', '--scope', 'src/base.js', '--run', 'run-1'], expect: [/需求来源：文档/, /需求 \/ 设计文档（自己读）\n1\. .*docs\/spec\.md/, /acceptance\n（无/] },
    { name: 'objective', args: ['--objective', '加一个 feature', '--scope', 'src/base.js', '--run', 'run-1'], expect: [/需求来源：一句话需求/, /objective: 加一个 feature/, /acceptance\n（无/] },
  ];
  for (const c of cases) {
    const p = project({ before: [], finally: [{ id: 'func', kind: 'command', run: fakeStepScript(tmp()) }],
      tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js'], acceptance: ['返回 201'] }] });
    if (c.name !== 'decompose') fs.rmSync(path.join(p.root, '.cospowers', 'docs', '5-task-decompose'), { recursive: true });
    write(path.join(p.root, 'docs', 'spec.md'), '# 配额接口需求\n');
    assert.equal(run(['init', '--project', p.root, ...c.args], { cwd: p.root }).code, 0, c.name);
    const r = run(['run', '--state', statePath(p.root)], { env: { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1']) } });
    assert.equal(r.json.status, 'passed', `${c.name}: ${r.stdout}`);
    const dir = path.join(p.root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'run-1', 'finally', 'round-1');
    const request = JSON.parse(fs.readFileSync(path.join(dir, 'func', 'request.json'), 'utf8'));
    assert.equal(request.briefPath, path.join(dir, 'brief.md'), c.name);
    const brief = fs.readFileSync(request.briefPath, 'utf8');
    for (const re of c.expect) assert.match(brief, re, `${c.name}:\n${brief}`);
    assert.deepEqual(r.json.finally.steps.map((x) => [x.step, x.pass, x.reportPath]), [['func', true, path.join(dir, 'func', 'report.json')]], c.name);
  }
});

test('finally 修复轮数用完 → 阻塞', () => {
  const p = project({ finally: [{ id: 'func', kind: 'command', run: fakeStepScript(tmp()) }], finallyMaxRounds: 0,
    tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js', 'src/base.test.js'], testRequirements: ['x'] }] });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.test.js=t1', 'src/base.js=v1']), FAKE_STEP_RED: seq(p.root, 'red', ['0']), FAKE_STEP_FUNC: seq(p.root, 'func', ['0']) };
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.code, 2);
  assert.equal(r.json.finally.status, 'blocked');
});

test('objective 模式：没有 tasks.json，一句需求 + scope，跳过写测试和 RED', () => {
  const p = project();
  fs.rmSync(path.join(p.root, '.cospowers', 'docs', '5-task-decompose'), { recursive: true });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/feature.js=done']) };
  const init = run(['init', '--project', p.root, '--objective', '加一个 feature', '--scope', 'src/feature.js', '--run', 'obj']);
  assert.equal(init.code, 0, init.stdout);
  const st = path.join(p.root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'obj', 'state.json');
  const r = run(['run', '--state', st], { env });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.tasks['TASK-001'].status, 'passed');
  assert.ok(r.json.tasks['TASK-001'].notes.some((n) => /跳过 author-tests/.test(n)));
  assert.ok(r.json.tasks['TASK-001'].notes.some((n) => /跳过 red/.test(n)));
});

test('doc 模式：一份普通文档当输入，进 designRefs，objective 从标题取', () => {
  const p = project();
  fs.rmSync(path.join(p.root, '.cospowers', 'docs', '5-task-decompose'), { recursive: true });
  write(path.join(p.root, 'docs', 'spec.md'), '# 配额接口需求\n\n## 接口\n\n要有 POST /api/quota\n');
  const init = run(['init', '--project', p.root, '--doc', path.join(p.root, 'docs', 'spec.md'), '--scope', 'src', '--run', 'doc']);
  assert.equal(init.code, 0, init.stdout);
  const st = path.join(p.root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'doc', 'state.json');
  const state = JSON.parse(fs.readFileSync(st, 'utf8'));
  assert.deepEqual(state.tasks['TASK-001'].task.designRefs, ['docs/spec.md']);
  assert.match(state.tasks['TASK-001'].task.objective, /按文档 docs\/spec\.md 实现：配额接口需求/);
  // scope 是目录 src：`**/*.test.js` 对它成立，写测试与 RED 都要跑（0.2.3 前目录型 scope 配不上 glob，两步被静默跳过）
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/q.test.js=t', 'src/q.js=done']), FAKE_STEP_RED: seq(p.root, 'red', ['0']) };
  const r = run(['run', '--state', st], { env });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.tasks['TASK-001'].status, 'passed');
  assert.ok(!r.json.tasks['TASK-001'].notes.some((n) => /跳过 author-tests|跳过 red/.test(n)), '目录 scope 不再跳过写测试与 RED');
  assert.ok(fs.existsSync(path.join(p.root, 'src', 'q.test.js')), '写测试那步真的写了');
  const brief = fs.readFileSync(path.join(p.root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'doc', 'tasks', 'TASK-001', 'round-1', 'brief.md'), 'utf8');
  assert.match(brief, /### docs\/spec\.md\n（整份文件，按需自行阅读）/);
});

test('--out：产物放到指定目录（trellis 任务目录），不进 .cospowers', () => {
  const p = project({ before: [], isolation: 'none', tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js'] }] });
  const out = path.join(p.root, '.trellis', 'tasks', '09-19-x', 'tdd-slim');
  const init = run(['init', '--project', p.root, '--objective', 'x', '--scope', 'src/base.js', '--run', 't1', '--out', out]);
  assert.equal(init.code, 0, init.stdout);
  assert.equal(init.json.statePath, path.join(out, 't1', 'state.json'));
  const r = run(['run', '--state', init.json.statePath], { env: { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1']) } });
  assert.equal(r.code, 0, r.stdout);
  assert.ok(fs.existsSync(path.join(out, 't1', 'run-result.json')));
  assert.deepEqual(r.json.tasks['TASK-001'].changedFiles, ['src/base.js'], '产物目录在项目内也不能算改动');
});

test('声明了 testRequirements 但 writeScope 没有测试路径 → 技术失败并说明', () => {
  const p = project({ tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js'], testRequirements: ['x'] }] });
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env: { ...process.env, FAKE_PLAN: plan(p.root, ['']) } });
  assert.equal(r.code, 10);
  assert.match(r.json.tasks['TASK-001'].error, /没有匹配 tests\.paths（\*\*\/\*\.test\.js）的路径/);
});

test('外部 fix：给一份报告修一轮，退出码反映 after 结果', () => {
  const p = project({ tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js', 'src/base.test.js'], testRequirements: ['x'] }] });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.test.js=t1', 'src/base.js=v1', 'src/base.js=v2']), FAKE_STEP_RED: seq(p.root, 'red', ['0']) };
  run(['init', '--project', p.root]);
  const r1 = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r1.code, 0, r1.stdout);
  const report = path.join(p.bin, 'external.json');
  write(report, { step: 'platform', pass: false, ctrf: { results: { tool: { name: 'qianliu' }, summary: { tests: 1, passed: 0, failed: 1, pending: 0, skipped: 0, other: 0, start: 0, stop: 0 }, tests: [{ name: 'TC-9', status: 'failed', duration: 1, message: '接口 500', filePath: 'src/base.js', line: 1 }] } } });
  const r2 = run(['fix', '--state', statePath(p.root), '--task', 'TASK-001', '--report', report], { env });
  assert.equal(r2.code, 0, r2.stdout);
  assert.equal(r2.json.status, 'passed');
  const brief = fs.readFileSync(path.join(p.root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'run-1', 'tasks', 'TASK-001', 'round-2', 'brief.md'), 'utf8');
  assert.match(brief, /external:platform：未通过[\s\S]*TC-9[\s\S]*接口 500/);
});

test('外部 fix 无 state：--scope 造临时任务', () => {
  const p = project();
  const report = path.join(p.bin, 'external.json');
  write(report, { step: 'e2e', pass: false, ctrf: { results: { tool: { name: 'x' }, summary: { tests: 1, passed: 0, failed: 1, pending: 0, skipped: 0, other: 0, start: 0, stop: 0 }, tests: [{ name: 'flow', status: 'failed', duration: 1, message: 'boom' }] } } });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/a.js=fixed']) };
  const r = run(['fix', '--project', p.root, '--report', report, '--scope', 'src/a.js', '--run', 'hot'], { env });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(fs.readFileSync(path.join(p.root, 'src', 'a.js'), 'utf8'), 'fixed');
});

test('SKILL 模式：advance 返回 spawn 请求，agent-done 后继续；只读 agent step 改文件算技术失败', () => {
  const p = project({ before: [], after: [{ id: 'review', kind: 'agent', prompt: 'steps/review.md', readOnly: true }], isolation: 'none',
    tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js'] }] });
  const cfg = JSON.parse(fs.readFileSync(path.join(p.root, '.cospowers', 'tdd-slim.json'), 'utf8'));
  cfg.coder = { kind: 'agent', prompt: 'agents/coder.md', roles: ['lazy'] };
  delete cfg.agentCommand;
  write(path.join(p.root, '.cospowers', 'tdd-slim.json'), cfg);
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = run(['advance', '--state', st, '--task', 'TASK-001']);
  assert.equal(r.json.action, 'spawn');
  assert.equal(r.json.step, 'coder');
  assert.match(r.json.instructions, /Agent\(subagent_type="general-purpose"/);
  assert.ok(fs.existsSync(r.json.prompt) && fs.existsSync(r.json.input));
  const prompt = fs.readFileSync(r.json.prompt, 'utf8');
  assert.match(prompt, /写之前先看参考范围所在目录/); // lazy role 已拼入
  assert.doesNotMatch(prompt, /\{\{ROLES\}\}/);
  // 模拟 coder：改文件
  write(path.join(p.root, 'src', 'base.js'), 'x');
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--agent-done']);
  assert.equal(r.json.action, 'spawn');
  assert.equal(r.json.step, 'review');
  assert.equal(r.json.readOnly, true);
  // 模拟 reviewer 越权改文件 + 写 report
  const req = JSON.parse(fs.readFileSync(r.json.input, 'utf8'));
  assert.deepEqual(req.changedFiles, ['src/base.js']);
  write(path.join(p.root, 'src', 'base.js'), 'tampered');
  write(req.reportPath, { step: 'review', pass: true });
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--agent-done']);
  assert.equal(r.json.action, 'done');
  assert.equal(r.json.status, 'technical_failed');
  assert.match(r.json.error, /只读 step review 改了文件/);
});

test('next：拓扑分批、writeScope 相交拆批、maxParallel', () => {
  const state = {
    config: { maxParallel: 2 },
    order: ['TASK-001', 'TASK-002', 'TASK-003', 'TASK-004', 'TASK-005'],
    tasks: {
      'TASK-001': { id: 'TASK-001', status: 'passed', task: { dependencies: [], writeScope: ['a'] } },
      'TASK-002': { id: 'TASK-002', status: 'pending', task: { dependencies: ['TASK-001'], writeScope: ['b/x.go'] } },
      'TASK-003': { id: 'TASK-003', status: 'pending', task: { dependencies: ['TASK-001'], writeScope: ['b'] } },
      'TASK-004': { id: 'TASK-004', status: 'pending', task: { dependencies: ['TASK-001'], writeScope: ['c'] } },
      'TASK-005': { id: 'TASK-005', status: 'pending', task: { dependencies: ['TASK-002'], writeScope: ['d'] } },
    },
  };
  const { batch, notes } = L.nextBatch(state);
  assert.deepEqual(batch, ['TASK-002', 'TASK-004']);
  assert.ok(notes.some((n) => /TASK-003 与 TASK-002 的 writeScope 相交/.test(n)));
});

test('配置校验：expect fail 前面必须有 agent step；role 超预算报错', () => {
  const p = project({ before: [{ id: 'red', kind: 'command', run: 'x.js', expect: 'fail' }] });
  const r = run(['init', '--project', p.root]);
  assert.equal(r.code, 3);
  assert.match(r.json.error, /expect: fail，但它前面没有写测试的 agent step/);
  write(path.join(p.root, '.cospowers', 'rules', '7-tdd-slim', 'roles', 'huge.md'), 'x'.repeat(13000));
  assert.throws(() => L.renderPrompt({ selfCheckLimit: 2 }, p.root, ['huge'], path.join(L.PLUGIN_ROOT, 'agents', 'coder.md')), /超过上限/);
});

test('rules 目录：先找 7-tdd-slim，同名以它为准；旧目录 tdd-slim 照样认，都没有才用插件自带的', () => {
  const root = tmp();
  const rule = (dir, rel) => path.join(root, '.cospowers', 'rules', dir, rel);
  for (const f of ['steps/both.js', 'roles/lazy.md']) { write(rule('7-tdd-slim', f), ''); write(rule('tdd-slim', f), ''); }
  write(rule('tdd-slim', 'steps/old.js'), '');
  write(rule('tdd-slim', 'roles/old.md'), '');
  assert.equal(L.resolveAsset(root, 'steps/both.js'), rule('7-tdd-slim', 'steps/both.js'));
  assert.equal(L.resolveAsset(root, 'steps/old.js'), rule('tdd-slim', 'steps/old.js'));
  assert.equal(L.resolveAsset(root, 'steps/unit-tests.js'), path.join(L.PLUGIN_ROOT, 'steps', 'unit-tests.js'));
  assert.equal(L.resolveRole(root, 'lazy'), rule('7-tdd-slim', 'roles/lazy.md'));
  assert.equal(L.resolveRole(root, 'old'), rule('tdd-slim', 'roles/old.md'));
  assert.equal(L.resolveRole(root, 'tests'), path.join(L.PLUGIN_ROOT, 'roles', 'tests.md'));
});

test('brief：designRefs 按锚点抽章节，锚点未命中留说明', () => {
  const root = tmp();
  write(path.join(root, 'design.md'), '# 设计\n\n## 2.2 方案设计\n\n正文 A\n\n### 2.2.1 细节\n\n正文 B\n\n## 2.3 别的\n\n正文 C\n');
  const sections = L.designSections(root, ['design.md#2.2 方案设计', 'design.md#不存在的', 'design.md']);
  assert.match(sections[0].text, /正文 A[\s\S]*正文 B/);
  assert.doesNotMatch(sections[0].text, /正文 C/);
  assert.equal(sections[1].text, null);
  assert.match(sections[1].note, /锚点未命中/);
  assert.match(sections[2].note, /整份文件/);
});

test('快照比对：本地已有未提交改动不算 coder 的；不是 git 仓也能用', () => {
  const root = tmp();
  write(path.join(root, 'src', 'a.js'), 'a');
  write(path.join(root, 'src', 'dirty.js'), 'dirty');
  const before = L.snapshot(root, ['src/a.js']);
  write(path.join(root, 'src', 'a.js'), 'a2');
  write(path.join(root, 'src', 'new.js'), 'n');
  const after = L.snapshot(root, ['src/a.js']);
  // 非 git 仓：整个工作根都记 hash，参考范围外新增的 src/new.js 也查得到；开跑前就有的 dirty.js 没动，不算
  assert.deepEqual(L.diffSnapshot(before, after), ['src/a.js', 'src/new.js']);
  spawnSync('git', ['init', '-q'], { cwd: root });
  const b2 = L.snapshot(root, ['src/a.js']);
  write(path.join(root, 'src', 'b.js'), 'b');
  write(path.join(root, 'src', 'dirty.js'), 'dirty2');
  const a2 = L.snapshot(root, ['src/a.js']);
  const diff = L.diffSnapshot(b2, a2);
  assert.ok(diff.includes('src/b.js'), diff.join());
  assert.ok(diff.includes('src/dirty.js'), 'dirty 文件在快照之后又改了，要算');
  assert.ok(!diff.includes('src/a.js'));
});

test('command step：expect fail 反读、async 只回 pending 不在进程里等、超时归技术失败', () => {
  const root = tmp();
  const dir = path.join(root, 'art');
  const mk = (id, body) => { const f = path.join(root, `${id}.js`); write(f, body); return f; };
  const failing = mk('f', `const fs=require('fs');const r=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));fs.mkdirSync(require('path').dirname(r.reportPath),{recursive:true});fs.writeFileSync(r.reportPath,JSON.stringify({step:r.step,pass:false}));`);
  const asyncOne = mk('a', `const fs=require('fs');const r=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));fs.mkdirSync(require('path').dirname(r.reportPath),{recursive:true});fs.writeFileSync(r.reportPath,JSON.stringify({step:r.step,async:true}));setTimeout(()=>fs.writeFileSync(r.reportPath,JSON.stringify({step:r.step,pass:true})),300).unref();require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{require("fs").writeFileSync(process.argv[1],JSON.stringify({step:"async",pass:true}))},300)',r.reportPath],{detached:true,stdio:'ignore'}).unref();`);
  const slow = mk('s', `setTimeout(()=>{}, 5000);`);
  const request = (id) => { const rp = path.join(dir, `req-${id}.json`); const req = { step: id, source: root, artifactDir: dir, reportPath: path.join(dir, 'reports', `${id}.json`) }; write(rp, req); req.__requestPath = rp; return req; };
  let r = L.runCommandStep({ id: 'red', run: failing, expect: 'fail' }, request('red'));
  assert.equal(r.ok, true); assert.equal(r.pass, false);
  const t0 = Date.now();
  r = L.runCommandStep({ id: 'async', run: asyncOne, async: true, timeout: 5 }, request('async'));
  assert.equal(r.pending, true, JSON.stringify(r));
  assert.ok(Date.now() - t0 < 3000, '不在进程里等外部结果');
  r = L.runCommandStep({ id: 'slow', run: slow, timeout: 1 }, request('slow'));
  assert.equal(r.technical, true); assert.match(r.error, /超时/);
  r = L.runCommandStep({ id: 'missing', run: path.join(root, 'nope.js') }, request('missing'));
  assert.equal(r.technical, true);
});


test('after 里的 agent step（review）通过后 task 通过；readOnly 未设时改文件不算越权', () => {
  const p = project({ before: [], after: [{ id: 'review', kind: 'agent', prompt: 'steps/review.md' }],
    tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js'] }], isolation: 'none' });
  const cfg = JSON.parse(fs.readFileSync(path.join(p.root, '.cospowers', 'tdd-slim.json'), 'utf8'));
  cfg.coder = { kind: 'agent', prompt: 'agents/coder.md', roles: ['lazy'] }; delete cfg.agentCommand;
  write(path.join(p.root, '.cospowers', 'tdd-slim.json'), cfg);
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = run(['advance', '--state', st, '--task', 'TASK-001']);
  assert.equal(r.json.step, 'coder');
  write(path.join(p.root, 'src', 'base.js'), 'x');
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--agent-done']);
  assert.equal(r.json.step, 'review', JSON.stringify(r.json));
  const req = JSON.parse(fs.readFileSync(r.json.input, 'utf8'));
  write(req.reportPath, { step: 'review', pass: false, ctrf: { results: { tool: { name: 'r' }, summary: { tests: 1, passed: 0, failed: 1, pending: 0, skipped: 0, other: 0, start: 0, stop: 0 }, tests: [{ name: '重复校验', status: 'failed', duration: 0, message: '删掉一处', extra: { kind: 'review' } }] } } });
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--agent-done']);
  assert.equal(r.json.action, 'spawn'); assert.equal(r.json.step, 'coder', 'review 没过要回 coder');
  assert.match(fs.readFileSync(r.json.input, 'utf8'), /- review：未通过[\s\S]*重复校验/);
  write(path.join(p.root, 'src', 'base.js'), 'y');
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--agent-done']);
  assert.equal(r.json.step, 'review');
  const req2 = JSON.parse(fs.readFileSync(r.json.input, 'utf8'));
  write(req2.reportPath, { step: 'review', pass: true });
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--agent-done']);
  assert.equal(r.json.action, 'done'); assert.equal(r.json.status, 'passed');
  const state = JSON.parse(fs.readFileSync(st, 'utf8'));
  assert.equal(state.tasks['TASK-001'].round, 2);
  assert.equal(state.tasks['TASK-001'].before.length, 0, 'review 结果不能记进 before');
});

test('worktree 隔离：coder 在 worktree 里干活，主树里别人的改动不算它的，通过后改动拷回主树、worktree 删除', () => {
  const wtRoot = tmp();
  const p = project({ before: [], isolation: 'worktree', worktreeRoot: wtRoot, tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js'] }] });
  const pollute = path.join(p.root, 'src', 'other.js'); // 模拟同批的 TASK-002 在主树改了别的文件
  const env = { ...process.env, FAKE_PLAN: plan(p.root, [`src/base.js=v1;${pollute}=by-other-task`]) };
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.code, 0, r.stdout);
  const t = r.json.tasks['TASK-001'];
  assert.deepEqual(t.changedFiles, ['src/base.js'], '主树里别的 task 的改动不能算进来');
  assert.equal(fs.readFileSync(path.join(p.root, 'src', 'base.js'), 'utf8'), 'v1', '改动要拷回主树');
  assert.ok(t.notes.some((n) => /在 worktree 里执行/.test(n)) && t.notes.some((n) => /worktree 收口：拷回 1 个文件/.test(n)), t.notes.join('|'));
  const runDirs = fs.readdirSync(wtRoot).filter((d) => d.startsWith('run-1-'));
  assert.equal(runDirs.length, 1, `worktree 按 <run>-<项目指纹> 分目录：${fs.readdirSync(wtRoot).join(',')}`);
  assert.equal(fs.readdirSync(path.join(wtRoot, runDirs[0])).length, 0, 'worktree 应已删除');
  const local = fs.readFileSync(path.join(p.root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'run-1', 'tasks', 'TASK-001', 'round-1', 'coder', 'local.log'), 'utf8');
  assert.match(local, new RegExp(`\\(cwd ${wtRoot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), 'coder 的 cwd 应是 worktree');
});

test('worktree 路径按项目区分：两个项目 run id 相同、worktreeRoot 相同，后跑的不删先跑的 worktree', () => {
  const wtRoot = tmp();
  const mk = () => project({ before: [], isolation: 'worktree', worktreeRoot: wtRoot,
    after: [{ id: 'handoff', kind: 'command', run: 'steps/handoff.js' }],
    tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js'] }] });
  const a = mk(); const b = mk();
  run(['init', '--project', a.root]);
  const ra = run(['run', '--state', statePath(a.root)], { env: { ...process.env, FAKE_PLAN: plan(a.root, ['src/base.js=a']) } });
  assert.equal(ra.json.status, 'waiting', ra.stdout);
  const wtA = ra.json.tasks['TASK-001'].worktree;
  assert.ok(wtA && fs.existsSync(path.join(wtA, 'src', 'base.js')), `A 停在交接，worktree 应还在：${wtA}`);
  run(['init', '--project', b.root]);
  const rb = run(['run', '--state', statePath(b.root)], { env: { ...process.env, FAKE_PLAN: plan(b.root, ['src/base.js=b']) } });
  assert.equal(rb.json.status, 'waiting', rb.stdout);
  const wtB = rb.json.tasks['TASK-001'].worktree;
  assert.notEqual(wtA, wtB);
  assert.equal(fs.readFileSync(path.join(wtA, 'src', 'base.js'), 'utf8'), 'a', 'B 建 worktree 时不能删掉 A 的');
  assert.equal(fs.readFileSync(path.join(wtB, 'src', 'base.js'), 'utf8'), 'b');
});

for (const dir of ['7-tdd-slim', 'tdd-slim']) test(`worktree 隔离：tests.run 引用被 git 忽略的 .cospowers/rules/${dir} 脚本，在 worktree 里也找得到`, () => {
  const wtRoot = tmp();
  const p = project({
    before: [], isolation: 'worktree', worktreeRoot: wtRoot,
    tests: { run: `sh .cospowers/rules/${dir}/steps/t.sh {testPaths}`, paths: ['src/*.test.js'] },
    after: [{ id: 'unit-tests', kind: 'command', run: 'steps/unit-tests.js' }],
    tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js'] }],
  });
  write(path.join(p.root, '.cospowers', '.gitignore'), '/rules/\n'); // cospowers 生成的 .gitignore 就是这样忽略整个 rules/
  write(path.join(p.root, '.cospowers', 'rules', dir, 'steps', 't.sh'), 'exit 0\n');
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1']) };
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.tasks['TASK-001'].status, 'passed', JSON.stringify(r.json.tasks['TASK-001']));
  assert.deepEqual(r.json.tasks['TASK-001'].changedFiles, ['src/base.js'], '拷进 worktree 的脚本不算 coder 的改动');
});

test('旧 docsRoot 不生效：固定产物目录不算 coder 的改动', () => {
  const p = project({ before: [], isolation: 'none', tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js'] }] });
  write(path.join(p.root, '.cospowers', 'cospowers.config.json'), { version: '1.0', paths: { docsRoot: 'docs/cospowers' } });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1']) };
  const init = run(['init', '--project', p.root]);
  assert.match(init.json.statePath, /\.cospowers\/docs\/6-tdd-slim\/output\/run-1\/state\.json$/);
  const r = run(['run', '--state', init.json.statePath], { env });
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(r.json.tasks['TASK-001'].changedFiles, ['src/base.js']);
});

test('repository 子仓：coder 与 step 在子目录里跑，改动路径相对子仓', () => {
  const p = project({ before: [], isolation: 'none', tasks: [{ id: 'TASK-001', objective: 'svc', outputs: ['lib/x.js'], dependencies: [], repository: 'svc', writeScope: ['lib/x.js'] }] });
  write(path.join(p.root, 'svc', 'package.json'), { name: 'svc', scripts: { test: 'node --test' } });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['lib/x.js=in-svc']) };
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(r.json.tasks['TASK-001'].changedFiles, ['lib/x.js']);
  assert.equal(fs.readFileSync(path.join(p.root, 'svc', 'lib', 'x.js'), 'utf8'), 'in-svc');
  assert.match(r.json.tasks['TASK-001'].root, /\/svc$/);
});

test('RED 那步失败原因是环境不可用时不算 RED，归技术失败', () => {
  const p = project({ tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js', 'src/base.test.js'], testRequirements: ['x'] }], isolation: 'none' });
  const envStep = path.join(p.bin, 'env-step.js');
  write(envStep, `const fs=require('fs');const r=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));fs.mkdirSync(require('path').dirname(r.reportPath),{recursive:true});fs.writeFileSync(r.reportPath,JSON.stringify({step:r.step,pass:false,ctrf:{results:{tool:{name:'x'},summary:{tests:1,passed:0,failed:0,pending:0,skipped:0,other:1,start:0,stop:0},tests:[{name:'runner',status:'other',duration:0,message:'python not found',extra:{kind:'env'}}]}}}));`);
  const cfg = JSON.parse(fs.readFileSync(path.join(p.root, '.cospowers', 'tdd-slim.json'), 'utf8'));
  cfg.before[1] = { id: 'red', kind: 'command', run: envStep, expect: 'fail' };
  write(path.join(p.root, '.cospowers', 'tdd-slim.json'), cfg);
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env: { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.test.js=t1']) } });
  assert.equal(r.code, 10);
  assert.match(r.json.tasks['TASK-001'].error, /环境不可用，不能算 RED/);
});

test('lib：tests.paths 的 glob 匹配；-z 解析 rename；slug 锚点；run 空串校验', () => {
  const root = tmp();
  for (const rel of ['go.mod', 'Makefile', 'docs/api.md', 'pkg/a.go', 'pkg/a_test.go', 'server/internal/handlers/h.go']) write(path.join(root, rel), '');
  assert.deepEqual(L.testPathsOf({ paths: ['**/*_test.go'] }, ['go.mod', 'Makefile', 'docs/api.md', 'pkg/a.go', 'pkg/a_test.go'], root), ['pkg/a_test.go'], '文件只认精确匹配；Makefile 在磁盘上是文件，不当目录');
  // 09-22 事故：目录型 writeScope 比 glob 前缀深、或 glob 以 **/ 开头时配不上，author-tests / RED 静默跳过
  assert.deepEqual(L.testPathsOf({ paths: ['**/*_test.go'] }, ['server/internal/handlers', 'pkg/a.go'], root), ['server/internal/handlers'], '**/ 对任何目录成立');
  assert.deepEqual(L.testPathsOf({ paths: ['server/**/*_test.go'] }, ['server', 'server/internal/handlers', 'client/x', 'server/main.go'], root), ['server', 'server/internal/handlers'], '目录与 glob 前缀互为祖先都算，别的目录不算');
  assert.deepEqual(L.testPathsOf({ paths: ['tests/test_*.c'] }, ['src/ringbuf.c', 'tests', 'tests/test_ops.c', 'tests/harness.h', 'tests/unit']), ['tests', 'tests/test_ops.c'], '测试目录本身与匹配文件都算，harness.h 不算；tests/unit 不在 glob 能到的范围');
  assert.deepEqual(L.testPathsOf({ paths: ['src/{a,b}/*.test.js'] }, ['src/a/x.test.js', 'src/c/x.test.js', '.']), ['src/a/x.test.js', '.']);
  assert.deepEqual(L.testPathsOf({ run: 'x' }, ['a', 'b']), ['a', 'b'], '没声明 paths 就整个 writeScope');
  assert.equal(L.expandTests({ run: 'make test OUT={artifactDir}', report: 'ctrf:{artifactDir}/u.json' }, { testPaths: [], artifactDir: '/r/round-1' }).run, 'make test OUT=/r/round-1');
  const entries = L.parseStatusZ('R  new.go\0old.go\0 M a.go\0?? b.go\0 D c.go\0');
  assert.deepEqual(entries.map((e) => e.path), ['new.go', 'a.go', 'b.go', 'c.go']);
  assert.equal(entries[3].deleted, true);
  write(path.join(root, 'd.md'), '# 设计\n\n## 3.2 接口变更\n\n正文 X\n\n## 3.3 别的\n\n正文 Y\n');
  assert.match(L.extractSection(path.join(root, 'd.md'), '32-接口变更').text, /正文 X/);
  assert.deepEqual([L.extractSection(path.join(root, 'd.md'), '3.2 接口变更')].map((s) => [s.start, s.end]), [[3, 6]]);
  assert.equal(L.extractSection(path.join(root, 'd.md'), '3.2'), null, '不再前缀匹配');
  const p = project({ after: [{ id: 'x', kind: 'command', run: '' }] });
  const r = run(['init', '--project', p.root]);
  assert.equal(r.code, 3); assert.match(r.json.error, /run 必填且不能为空/);
});

test('没声明 tests.run 时，带 expect: fail / scope: testPaths 的配置在 init 就拒绝，并给出示例行', () => {
  const p = project({ tests: null });
  const r = run(['init', '--project', p.root]);
  assert.equal(r.code, 3);
  assert.match(r.json.error, /scope: testPaths[\s\S]*expect: fail[\s\S]*"tests": \{ "run":/);
  const q = project({ tests: null, before: [], after: [{ id: 'verify-scope', kind: 'command', run: 'steps/verify-scope.js' }] });
  assert.equal(run(['init', '--project', q.root]).code, 0, '不需要测试契约的流水线照常启动');
});

test('unit-tests step：sh -c 跑声明的命令，退出码定 pass，尾部当证据，127 归 env，report 声明了就装 CTRF', () => {
  const root = tmp(); const dir = path.join(root, 'art');
  const mk = (id, tests) => { const sd = path.join(dir, id); const req = { step: id, source: root, artifactDir: sd, tests, reportPath: path.join(sd, 'report.json') }; const rp = path.join(sd, 'request.json'); write(rp, req); req.__requestPath = rp; return req; };
  const step = { id: 'unit-tests', run: 'steps/unit-tests.js' };
  let r = L.runCommandStep(step, mk('unit-tests', { run: 'echo line1; echo boom >&2; exit 1' }));
  assert.equal(r.pass, false); assert.equal(r.technical, undefined);
  const t = r.report.ctrf.results.tests[0];
  assert.equal(t.extra.kind, 'assert'); assert.match(t.trace, /line1[\s\S]*boom/); assert.match(t.message, /退出码 1；完整输出：.*\/unit-tests\/output\.log/);
  r = L.runCommandStep(step, mk('unit-tests', { run: 'echo ok' }));
  assert.equal(r.pass, true);
  r = L.runCommandStep(step, mk('unit-tests', { run: 'no-such-tool-xyz --version' }));
  assert.equal(r.technical, true); assert.match(r.error, /环境不可用/);
  r = L.runCommandStep({ ...step, expect: 'fail' }, mk('unit-tests', { run: 'no-such-tool-xyz' }));
  assert.equal(r.technical, true, 'RED 阶段命令不存在也是技术失败');
  r = L.runCommandStep({ ...step, expect: 'fail' }, mk('unit-tests', { run: 'echo "a.c:3: error: implicit declaration" >&2; exit 2' }));
  assert.equal(r.ok, true, '编译失败照算 RED');
  const ctrf = path.join(dir, 'u.json');
  write(ctrf, { results: { tool: { name: 'x' }, summary: { tests: 2, passed: 1, failed: 1, pending: 0, skipped: 0, other: 0, start: 0, stop: 0 }, tests: [{ name: 'TestA', status: 'passed', duration: 1 }, { name: 'TestB', status: 'failed', duration: 1, message: 'want 1' }] } });
  r = L.runCommandStep(step, mk('unit-tests', { run: 'exit 1', report: `ctrf:${ctrf}` }));
  assert.deepEqual(r.report.ctrf.results.tests.map((x) => x.name), ['TestA', 'TestB']);
  r = L.runCommandStep(step, mk('unit-tests', { run: 'exit 1', report: 'ctrf:missing.json' }));
  assert.match(r.report.summary, /不存在，改用输出尾部/);
  r = L.runCommandStep(step, mk('unit-tests', null));
  assert.equal(r.technical, true); assert.match(r.error, /没有声明测试命令/);
});

test('step 失败项全是 env 类 → 技术失败，不起修复轮', () => {
  const root = tmp(); const dir = path.join(root, 'art');
  const envStep = path.join(root, 'env-step.js');
  write(envStep, `const fs=require('fs');const r=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));fs.mkdirSync(require('path').dirname(r.reportPath),{recursive:true});fs.writeFileSync(r.reportPath,JSON.stringify({step:r.step,pass:false,summary:'tool down',ctrf:{results:{tool:{name:'x'},summary:{tests:1,passed:0,failed:0,pending:0,skipped:0,other:1,start:0,stop:0},tests:[{name:'tool',status:'other',duration:0,message:'503',extra:{kind:'env'}}]}}}));`);
  const req = { step: 'ext', source: root, artifactDir: dir, reportPath: path.join(dir, 'reports', 'ext.json') };
  const rp = path.join(dir, 'request.json'); write(rp, req); req.__requestPath = rp;
  const r = L.runCommandStep({ id: 'ext', run: envStep }, req);
  assert.equal(r.technical, true); assert.match(r.error, /环境不可用/);
});

// ---------- brief 是索引不是仓库 ----------
test('brief：设计节超过内联上限只给行号指针；RED 清单只列用例名；失败超 20 条其余指向 report', () => {
  const p = project({ tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js', 'src/base.test.js'], testRequirements: ['x'], designRefs: ['docs/design.md#大节', 'docs/design.md#小节'] }] });
  write(path.join(p.root, 'docs', 'design.md'), `# 设计\n\n## 大节\n\n${Array.from({ length: 250 }, (_, i) => `大节正文第 ${i + 1} 行`).join('\n')}\n\n## 小节\n\n小节正文\n`);
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.test.js=t1', 'src/base.js=v1']), FAKE_STEP_RED: seq(p.root, 'red', ['0']) };
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.code, 0, r.stdout);
  const brief = fs.readFileSync(path.join(p.root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'run-1', 'tasks', 'TASK-001', 'round-1', 'brief.md'), 'utf8');
  assert.match(brief, /### docs\/design\.md#大节\n（第 3–\d+ 行共 25\d 行，超过内联上限 200 行，按行号自行阅读）/);
  assert.doesNotMatch(brief, /大节正文第 100 行/);
  assert.match(brief, /### docs\/design\.md#小节\n## 小节\n\n小节正文/);
  assert.match(brief, /- red（RED，预期失败[^\n]*\n  - red case \(src\/a\.js:3\) \[assert\]\n/);
  assert.doesNotMatch(brief, /want 1 got 2/, 'RED 不带 message / trace');
  // failureLines 直接验上限
  const tests = Array.from({ length: 25 }, (_, i) => ({ name: `t${i}`, status: 'failed', duration: 0, message: `m${i}` }));
  const text = L.failureLines({ ctrf: { results: { tests } } }, { reportPath: '/r/reports/unit.json' });
  assert.equal(text.split('\n').filter((l) => /^  - t\d+/.test(l)).length, 20);
  assert.match(text, /- …还有 5 条，完整报告：\/r\/reports\/unit\.json$/);
  assert.equal(L.failureLines({ ctrf: { results: { tests } } }, { namesOnly: true, maxItems: 3 }), '  - t0\n  - t1\n  - t2\n  - …还有 22 条');
});

test('brief：下一轮带上一轮改过的文件与 blocked.md 原文；request.reports 列出本阶段已出 report 的 step', () => {
  const p = project({ tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js', 'src/base.test.js'], testRequirements: ['x'] }] });
  const env = { ...process.env,
    FAKE_PLAN: plan(p.root, ['src/base.test.js=t1', 'src/base.js=v1;blocked=依赖 foo 没装，先用桩顶着', 'src/base.js=v2']),
    FAKE_STEP_RED: seq(p.root, 'red', ['0']), FAKE_STEP_UNIT: seq(p.root, 'unit', ['0', '1']) };
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.code, 0, r.stdout);
  const out = path.join(p.root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'run-1', 'tasks', 'TASK-001');
  const brief2 = fs.readFileSync(path.join(out, 'round-2', 'brief.md'), 'utf8');
  assert.match(brief2, /上一轮改过的文件：\n1\. \/\S+\/TASK-001\/src\/base\.js\n/, '在 worktree 里跑，路径写成 worktree 下的绝对路径');
  assert.match(brief2, /## 上一轮 coder 留下的 blocked\.md\n依赖 foo 没装，先用桩顶着/);
  const brief1 = fs.readFileSync(path.join(out, 'round-1', 'brief.md'), 'utf8');
  assert.doesNotMatch(brief1, /上一轮改过的文件/);
  const reqUnit = JSON.parse(fs.readFileSync(path.join(out, 'round-1', 'unit', 'request.json'), 'utf8'));
  assert.deepEqual(Object.keys(reqUnit.reports), ['verify-scope']);
  assert.match(reqUnit.reports['verify-scope'], /round-1\/verify-scope\/report\.json$/);
  const reqScope = JSON.parse(fs.readFileSync(path.join(out, 'round-1', 'verify-scope', 'request.json'), 'utf8'));
  assert.deepEqual(reqScope.reports, {}, '第一个 step 前面没有 report');
});

// ---------- 续跑 ----------
test('技术失败自动重试一次；连续两次才停；--retry 从原 step 续，不重跑前面的', () => {
  const p = project({ tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js', 'src/base.test.js'], testRequirements: ['x'] }] });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.test.js=t1', 'src/base.js=v1']), FAKE_STEP_RED: seq(p.root, 'red', ['0']), FAKE_STEP_UNIT: seq(p.root, 'unit', ['x', 'x', '1']) };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.code, 10, r.stdout);
  assert.equal(r.json.status, 'technical_failed'); assert.match(r.json.error, /step unit：report\.json 不存在/);
  const saved = JSON.parse(fs.readFileSync(st, 'utf8')).tasks['TASK-001'];
  assert.deepEqual(saved.cursor, { phase: 'after', index: 1 }, 'cursor 停在失败的那一步');
  assert.equal(fs.readFileSync(env.FAKE_STEP_UNIT + '.idx', 'utf8'), '2', 'unit 跑了两次：原始 + 自动重试');
  assert.ok(saved.notes.some((n) => /自动重试一次（after:1:round1）/.test(n)), saved.notes.join('|'));
  r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.status, 'technical_failed', '不带 --retry 只是重复终态');
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--retry'], { env });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.status, 'passed');
  const t = JSON.parse(fs.readFileSync(st, 'utf8')).tasks['TASK-001'];
  assert.equal(t.round, 1, '没有多开一轮');
  assert.equal(fs.readFileSync(env.FAKE_PLAN + '.idx', 'utf8'), '2', 'coder 只跑了写测试和实现各一次');
});

test('doc / objective 模式的 run id 由输入算出：同参数再 init 是续跑，换参数是新 run', () => {
  const p = project();
  fs.rmSync(path.join(p.root, '.cospowers', 'docs', '5-task-decompose'), { recursive: true });
  write(path.join(p.root, 'docs', 'spec.md'), '# 配额接口\n');
  const a = run(['init', '--project', p.root, '--doc', path.join(p.root, 'docs', 'spec.md'), '--scope', 'src']);
  assert.equal(a.code, 0, a.stdout); assert.match(a.json.run, /^slim-[0-9a-f]{8}$/); assert.ok(!a.json.resumed);
  const b = run(['init', '--project', p.root, '--doc', path.join(p.root, 'docs', 'spec.md'), '--scope', 'src']);
  assert.equal(b.json.resumed, true); assert.equal(b.json.statePath, a.json.statePath);
  const c = run(['init', '--project', p.root, '--doc', path.join(p.root, 'docs', 'spec.md'), '--scope', 'src', '--objective', '换个说法']);
  assert.ok(!c.json.resumed); assert.notEqual(c.json.run, a.json.run);
});

test('steps/sh.js：裸命令当 step，退出码定 pass，127 归 env 技术失败', () => {
  const root = tmp(); const dir = path.join(root, 'r1');
  const mk = (id) => { const req = { step: id, source: root, artifactDir: dir, reportPath: path.join(dir, 'reports', `${id}.json`) }; const rp = path.join(dir, `request-${id}.json`); write(rp, req); req.__requestPath = rp; return req; };
  const ok = L.runCommandStep({ id: 'ok', run: 'steps/sh.js "echo hi && exit 0"' }, mk('ok'));
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.report.ctrf.results.tool.name, 'tdd-slim-sh');
  const bad = L.runCommandStep({ id: 'bad', run: 'steps/sh.js echo boom && exit 3' }, mk('bad'));
  assert.equal(bad.ok, false); assert.equal(bad.pass, false); assert.match(bad.report.ctrf.results.tests[0].message, /退出码 3/); assert.match(bad.report.ctrf.results.tests[0].trace, /boom/);
  const env = L.runCommandStep({ id: 'env', run: 'steps/sh.js no-such-command-xyz' }, mk('env'));
  assert.equal(env.technical, true); assert.match(env.error, /环境不可用/);
});

test('tests 命令：真跑 tests 契约，报 glob 匹配数与退出码；没声明 3、命令退出非 0 是 1、命令不存在 10', () => {
  const p = project({ tests: { run: 'node -e "console.log(process.argv.slice(1).join(\',\'))" {testPaths}', paths: ['**/*.test.js', 'nothing/*.spec.js'] } });
  write(path.join(p.root, 'src', 'a.test.js'), '');
  const ok = run(['tests', '--project', p.root]);
  assert.equal(ok.code, 0, ok.stdout);
  assert.equal(ok.json.ok, true);
  assert.deepEqual(ok.json.matched['**/*.test.js'], { count: 1, sample: ['src/a.test.js'] });
  assert.equal(ok.json.matched['nothing/*.spec.js'].count, 0);
  assert.match(ok.json.warnings[0], /nothing\/\*\.spec\.js.*没匹配到任何文件/);
  assert.match(fs.readFileSync(ok.json.logPath, 'utf8'), /src\/a\.test\.js/, '{testPaths} 展开成匹配到的文件');
  const red = project({ tests: { run: 'echo boom; exit 1', paths: ['**/*.test.js'] } });
  const r1 = run(['tests', '--project', red.root]);
  assert.equal(r1.code, 1); assert.equal(r1.json.ok, false); assert.match(r1.json.tail, /boom/);
  const env = project({ tests: { run: 'no-such-tool-xyz' } });
  assert.equal(run(['tests', '--project', env.root]).code, 10, '127 归 env');
  const none = project({ tests: null, before: [], after: [] });
  const r3 = run(['tests', '--project', none.root]);
  assert.equal(r3.code, 3); assert.match(r3.json.error, /"tests": \{ "run":/);
});

test('进度账本：init 给 plan，next 记批次，advance / status 带阶段、step、等待中的子代理、耗时与 outcome', () => {
  const p = project({ before: [], isolation: 'none' });
  const cfg = JSON.parse(fs.readFileSync(path.join(p.root, '.cospowers', 'tdd-slim.json'), 'utf8'));
  cfg.coder = { kind: 'agent', prompt: 'agents/coder.md', roles: ['lazy'] }; delete cfg.agentCommand;
  write(path.join(p.root, '.cospowers', 'tdd-slim.json'), cfg);
  const init = run(['init', '--project', p.root]);
  assert.deepEqual(init.json.plan.batches, [['TASK-001'], ['TASK-002']], '按依赖模拟出的分批');
  assert.deepEqual(init.json.plan.tasks.map((t) => [t.id, t.dependencies]), [['TASK-001', []], ['TASK-002', ['TASK-001']]]);
  assert.equal(init.json.plan.tasks[0].objective, 'base');
  const st = statePath(p.root);
  let r = run(['next', '--state', st]);
  assert.deepEqual(r.json.batch, ['TASK-001']);
  assert.equal(r.json.progress.batch.no, 1);
  assert.deepEqual(r.json.progress.counts, { pending: 2 });
  assert.equal(r.json.progress.remainingBatches, 2);
  assert.equal(r.json.progress.tasks['TASK-002'].phase, null, '没开始的 task 没有"当前在哪一步"');
  r = run(['next', '--state', st]);
  assert.equal(r.json.progress.batch.no, 1, '同一批重复问不重复记');

  r = run(['advance', '--state', st, '--task', 'TASK-001']);
  assert.equal(r.json.action, 'spawn');
  const t1 = r.json.progress.tasks['TASK-001'];
  assert.equal(t1.status, 'running'); assert.equal(t1.phase, 'coder'); assert.equal(t1.step, 'coder');
  assert.equal(t1.round, 1); assert.equal(t1.maxRounds, 3);
  assert.equal(t1.awaiting.step, 'coder'); assert.equal(t1.awaiting.kind, 'agent');
  assert.equal(typeof t1.awaiting.elapsedSec, 'number'); assert.ok(t1.startedAt); assert.equal(t1.endedAt, null);
  assert.equal(typeof r.json.progress.elapsedSec, 'number');

  write(path.join(p.root, 'src', 'base.js'), 'x');
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--agent-done']);
  assert.equal(r.json.action, 'done'); assert.equal(r.json.status, 'passed');
  const done = r.json.progress.tasks['TASK-001'];
  assert.equal(done.phase, null); assert.equal(done.awaiting, null); assert.ok(done.endedAt);
  assert.equal(typeof done.elapsedSec, 'number');
  assert.deepEqual(done.lastRound.steps.map((s) => [s.step, s.outcome]), [['verify-scope', 'passed'], ['unit', 'passed']]);
  assert.ok(done.lastRound.steps.every((s) => s.at && s.reportPath));
  assert.deepEqual(done.lastRound.changedFiles, ['src/base.js']);

  r = run(['next', '--state', st]);
  assert.deepEqual(r.json.batch, ['TASK-002']);
  assert.equal(r.json.progress.batch.no, 2);
  assert.deepEqual(r.json.progress.counts, { passed: 1, pending: 1 });
  assert.equal(r.json.progress.remainingBatches, 1);
  const s = run(['status', '--state', st]);
  assert.equal(s.json.batch.no, 2); assert.equal(s.json.status, 'running');

  // 旧版 state（没有 outcome / 时间戳）也要能出账本：outcome 从布尔推，耗时算不出就是 null
  const state = JSON.parse(fs.readFileSync(st, 'utf8'));
  for (const ts of Object.values(state.tasks)) { delete ts.startedAt; delete ts.endedAt; for (const rd of ts.rounds) { delete rd.startedAt; for (const x of rd.steps) { delete x.outcome; delete x.at; } } }
  delete state.batches;
  write(st, state);
  const old = run(['status', '--state', st]);
  assert.equal(old.code, 0, old.stdout);
  assert.deepEqual(old.json.tasks['TASK-001'].lastRound.steps.map((x) => x.outcome), ['passed', 'passed']);
  assert.equal(old.json.tasks['TASK-001'].elapsedSec, null);
  assert.equal(old.json.batch, null);
});

test('RED 那步的 outcome 是 red，不是 failed；跑完的 run 记 finishedAt', () => {
  const p = project();
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.test.js=t1', 'src/base.js=impl1', 'src/use.test.js=t2', 'src/use.js=impl2']), FAKE_STEP_RED: seq(p.root, 'red', ['0']) };
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.deepEqual(r.json.tasks['TASK-001'].before.map((s) => [s.step, s.outcome]), [['author-tests', 'passed'], ['red', 'red']]);
  assert.ok(r.json.finishedAt); assert.equal(typeof r.json.elapsedSec, 'number');
  assert.equal(typeof r.json.tasks['TASK-002'].elapsedSec, 'number');
  assert.equal(r.json.tasks['TASK-002'].lastRound.round, 1);
});

test('缺配置：init 返回 kind=config 与运行模式；stage-config 的 autorun 为 true 才是 autorun，其余都按 interactive', () => {
  const p = project({ tests: null });
  const sc = path.join(p.root, '.cospowers', 'stage-config.json');
  let r = run(['init', '--project', p.root]);
  assert.equal(r.code, 3);
  assert.equal(r.json.kind, 'config'); assert.equal(r.json.runMode, 'interactive', '没有 stage-config');
  assert.match(r.json.hint, /cos-tdd-slim-config/);
  write(sc, { autorun: false });
  assert.equal(run(['init', '--project', p.root]).json.runMode, 'interactive');
  write(sc, '{ 不是 json');
  assert.equal(run(['init', '--project', p.root]).json.runMode, 'interactive', '读不出来按 interactive');
  write(sc, { autorun: true });
  r = run(['init', '--project', p.root]);
  assert.equal(r.code, 3); assert.equal(r.json.runMode, 'autorun');
  assert.match(r.json.hint, /不代配/);
  // 配置之外的错误不带这两项：找不到 tasks.json 不是配置问题
  const q = project();
  fs.rmSync(path.join(q.root, '.cospowers', 'docs'), { recursive: true, force: true });
  const r2 = run(['init', '--project', q.root]);
  assert.equal(r2.code, 3); assert.match(r2.json.error, /找不到 tasks\.json/); assert.equal(r2.json.kind, undefined);
});

// ---------- async 在途落 state；agent step 的 env 分类 ----------
// 假 async step：每执行一次计数 +1，提交标识 T<n>；FAKE_ASYNC_DELAY 给了就起后台进程过一会写最终结果，不给就由测试手写
function asyncStepScript(dir) {
  const file = path.join(dir, 'async-step.js');
  write(file, `
const fs = require('fs'); const path = require('path');
const req = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const cnt = process.env.FAKE_ASYNC_COUNT; const n = Number(fs.existsSync(cnt) ? fs.readFileSync(cnt, 'utf8') : '0') + 1; fs.writeFileSync(cnt, String(n));
const taskDir = 'T' + n;
fs.mkdirSync(path.dirname(req.reportPath), { recursive: true });
fs.writeFileSync(req.reportPath, JSON.stringify({ step: req.step, async: true, summary: '已提交 ' + taskDir, taskDir }));
const delay = Number(process.env.FAKE_ASYNC_DELAY || 0);
if (delay) require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => require("fs").writeFileSync(process.argv[1], JSON.stringify({ step: process.argv[2], pass: true, taskDir: process.argv[3] })), Number(process.argv[4]))', req.reportPath, req.step, taskDir, String(delay)], { detached: true, stdio: 'ignore' }).unref();
`);
  return file;
}
const ONE_TASK = [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js'] }];
function countOf(file) { return fs.existsSync(file) ? Number(fs.readFileSync(file, 'utf8')) : 0; }
function setState(st, fn) { const s = JSON.parse(fs.readFileSync(st, 'utf8')); fn(s); write(st, s); }
const LONG_AGO = '2000-01-01T00:00:00.000Z';

test('async step：提交后记进 state 返回 poll；再叫只读 report 不重跑；结果回来照常往下走', () => {
  const bin = tmp();
  const p = project({ before: [], after: [{ id: 'verify-scope', kind: 'command', run: 'steps/verify-scope.js' }, { id: 'plat', kind: 'command', run: asyncStepScript(bin), async: true, timeout: 60, pollSec: 120 }], tasks: ONE_TASK });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1']), FAKE_ASYNC_COUNT: path.join(bin, 'count') };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.action, 'poll'); assert.equal(r.json.step, 'plat'); assert.equal(r.json.pollSec, 120);
  assert.match(r.json.instructions, /advance --state .* --task TASK-001/);
  const aw = JSON.parse(fs.readFileSync(st, 'utf8')).tasks['TASK-001'].awaiting;
  assert.equal(aw.kind, 'async'); assert.equal(aw.token, 'T1'); assert.equal(aw.timeout, 60);
  assert.equal(r.json.progress.tasks['TASK-001'].awaiting.kind, 'async', '状态板看得到在等外部结果');
  // 会话断了、换个进程续跑：只读 report，不再提交
  r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.action, 'poll');
  assert.equal(countOf(env.FAKE_ASYNC_COUNT), 1, '续跑没有重新执行 step');
  write(r.json.reportPath, { step: 'plat', pass: true, taskDir: 'T1' });
  r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.action, 'done'); assert.equal(r.json.status, 'passed');
  const t = JSON.parse(fs.readFileSync(st, 'utf8')).tasks['TASK-001'];
  assert.equal(t.awaiting, null);
  assert.equal(t.rounds[0].steps.find((s) => s.step === 'plat').outcome, 'passed');
  assert.equal(countOf(env.FAKE_ASYNC_COUNT), 1);
});

test('async step：对不上提交标识的结果不收；超时自动重提交一次，再超时技术失败，--retry 再提交', () => {
  const bin = tmp();
  const p = project({ before: [], after: [{ id: 'plat', kind: 'command', run: asyncStepScript(bin), async: true, timeout: 60 }], tasks: ONE_TASK });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1']), FAKE_ASYNC_COUNT: path.join(bin, 'count') };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.action, 'poll');
  const reportPath = r.json.reportPath;
  assert.match(reportPath, /round-1\/plat\/report\.json$/, '第一次提交的文件名不带编号');
  write(reportPath, { step: 'plat', pass: false, taskDir: 'T0' }); // 旧提交的轮询写进来的
  r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.action, 'poll', '旧结果不收');
  assert.ok(r.json.progress.tasks['TASK-001'].notes.some((n) => /不属于本次提交的结果（T0）/.test(n)));
  setState(st, (s) => { s.tasks['TASK-001'].awaiting.since = LONG_AGO; });
  r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.action, 'poll', '超时 → 自动重试一次 → 重新提交，又在等');
  assert.equal(countOf(env.FAKE_ASYNC_COUNT), 2);
  assert.equal(JSON.parse(fs.readFileSync(st, 'utf8')).tasks['TASK-001'].awaiting.token, 'T2');
  assert.notEqual(r.json.reportPath, reportPath, '重提交用自己的 report 文件');
  assert.match(r.json.reportPath, /round-1\/plat\/report-2\.json$/);
  assert.ok(fs.existsSync(path.join(path.dirname(r.json.reportPath), 'request-2.json')), '重提交的 request 也编号，和 report 在同一个 step 目录');
  write(reportPath, { step: 'plat', pass: true, taskDir: 'T1' }); // 旧提交的后台这时才写完：写进的是它自己的文件
  r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.action, 'poll', '旧提交的结果碰不到新提交');
  setState(st, (s) => { s.tasks['TASK-001'].awaiting.since = LONG_AGO; });
  r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.code, 10, r.stdout);
  assert.equal(r.json.status, 'technical_failed'); assert.match(r.json.error, /异步等待超时（60s）/);
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--retry'], { env });
  assert.equal(r.json.action, 'poll');
  assert.equal(countOf(env.FAKE_ASYNC_COUNT), 3);
  assert.match(r.json.reportPath, /round-1\/plat\/report-3\.json$/);
  write(r.json.reportPath, { step: 'plat', pass: true, taskDir: 'T3' });
  r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.equal(JSON.parse(fs.readFileSync(st, 'utf8')).tasks['TASK-001'].round, 1, '重试不烧轮数');
});

test('finally 里的 async step：SKILL 模式返回 poll、续跑不重提交；脚本模式 run 自己睡一会再叫', () => {
  const bin = tmp();
  const step = asyncStepScript(bin);
  const p = project({ before: [], finally: [{ id: 'tp', kind: 'command', run: step, async: true, timeout: 60 }], tasks: ONE_TASK });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1']), FAKE_ASYNC_COUNT: path.join(bin, 'count') };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  let r = run(['advance', '--state', st, '--finally'], { env });
  assert.equal(r.json.action, 'poll'); assert.equal(r.json.task, 'FINALLY');
  assert.equal(r.json.progress.finally.awaiting.kind, 'async');
  r = run(['advance', '--state', st, '--finally'], { env });
  assert.equal(r.json.action, 'poll');
  assert.equal(countOf(env.FAKE_ASYNC_COUNT), 1);
  write(r.json.reportPath, { step: 'tp', pass: true, taskDir: 'T1' });
  r = run(['advance', '--state', st, '--finally'], { env });
  assert.equal(r.json.status, 'passed', r.stdout);

  const bin2 = tmp();
  const q = project({ before: [], finally: [{ id: 'tp', kind: 'command', run: asyncStepScript(bin2), async: true, timeout: 60 }], tasks: ONE_TASK });
  const env2 = { ...process.env, FAKE_PLAN: plan(q.root, ['src/base.js=v1']), FAKE_ASYNC_COUNT: path.join(bin2, 'count'), FAKE_ASYNC_DELAY: '1500' }; // 晚于提交脚本退出，run 必然先拿到 poll 再睡
  run(['init', '--project', q.root]);
  r = run(['run', '--state', statePath(q.root), '--poll-ms', '50'], { env: env2 });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.status, 'passed');
  assert.equal(countOf(env2.FAKE_ASYNC_COUNT), 1);
});

test('FIX 任务的 after 里有 async step：finally 把 poll 原样交给控制器，不空转', () => {
  const bin = tmp();
  const p = project({ before: [], after: [{ id: 'plat', kind: 'command', run: asyncStepScript(bin), async: true, timeout: 60 }],
    finally: [{ id: 'func', kind: 'command', run: fakeStepScript(tmp()) }], finallyMaxRounds: 1, tasks: ONE_TASK });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1', 'src/base.js=v2']), FAKE_ASYNC_COUNT: path.join(bin, 'count'), FAKE_STEP_FUNC: seq(p.root, 'func', ['0', '1']) };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  write(r.json.reportPath, { step: 'plat', pass: true, taskDir: 'T1' });
  r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.status, 'passed', r.stdout);
  r = run(['advance', '--state', st, '--finally'], { env });
  assert.equal(r.json.action, 'poll', r.stdout); assert.equal(r.json.task, 'FIX-001');
  assert.match(r.json.instructions, /--finally/);
  write(r.json.reportPath, { step: 'plat', pass: true, taskDir: 'T2' });
  r = run(['advance', '--state', st, '--finally'], { env });
  assert.equal(r.json.status, 'passed', r.stdout);
});

function envReport(step) {
  return { step, pass: false, summary: '执行机掉线', ctrf: { results: { tool: { name: 'x' }, summary: { tests: 1, passed: 0, failed: 0, pending: 0, skipped: 0, other: 1, start: 0, stop: 0 },
    tests: [{ name: step, status: 'other', duration: 0, message: 'ssh timeout', extra: { kind: 'env' } }] } } };
}
function answer(payload, report) { write(JSON.parse(fs.readFileSync(payload.input, 'utf8')).reportPath, report); }

test('agent step 报的失败全是 env：不起修复轮，自动重试一次后技术失败，--retry 从原 step 续（finally / after 一致）', () => {
  const p = project({ before: [], finally: [{ id: 'deploy', kind: 'agent', prompt: 'steps/review.md' }], tasks: ONE_TASK });
  const cfg = JSON.parse(fs.readFileSync(path.join(p.root, '.cospowers', 'tdd-slim.json'), 'utf8'));
  delete cfg.agentCommand; write(path.join(p.root, '.cospowers', 'tdd-slim.json'), cfg); // coder 仍是 command，agent step 交给控制器
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1']) };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  let r = run(['advance', '--state', st, '--finally'], { env });
  assert.equal(r.json.action, 'spawn'); assert.equal(r.json.step, 'deploy');
  answer(r.json, envReport('deploy'));
  r = run(['advance', '--state', st, '--finally', '--agent-done'], { env });
  assert.equal(r.json.action, 'spawn', '自动重试一次'); assert.equal(r.json.step, 'deploy');
  answer(r.json, envReport('deploy'));
  r = run(['advance', '--state', st, '--finally', '--agent-done'], { env });
  assert.equal(r.code, 10, r.stdout);
  assert.equal(r.json.status, 'technical_failed'); assert.match(r.json.error, /deploy 环境不可用：执行机掉线/);
  let s = JSON.parse(fs.readFileSync(st, 'utf8'));
  assert.equal(s.finally.fixCount, 0); assert.equal(s.tasks['FIX-001'], undefined, '没起修复任务');
  r = run(['advance', '--state', st, '--finally', '--retry'], { env });
  assert.equal(r.json.action, 'spawn'); assert.equal(r.json.step, 'deploy');
  answer(r.json, { step: 'deploy', pass: true });
  r = run(['advance', '--state', st, '--finally', '--agent-done'], { env });
  assert.equal(r.json.status, 'passed', r.stdout);

  const q = project({ before: [], after: [{ id: 'review', kind: 'agent', prompt: 'steps/review.md' }], tasks: ONE_TASK });
  const qcfg = JSON.parse(fs.readFileSync(path.join(q.root, '.cospowers', 'tdd-slim.json'), 'utf8'));
  delete qcfg.agentCommand; write(path.join(q.root, '.cospowers', 'tdd-slim.json'), qcfg);
  const qenv = { ...process.env, FAKE_PLAN: plan(q.root, ['src/base.js=v1']) };
  run(['init', '--project', q.root]);
  const qst = statePath(q.root);
  r = run(['advance', '--state', qst, '--task', 'TASK-001'], { env: qenv });
  answer(r.json, envReport('review'));
  r = run(['advance', '--state', qst, '--task', 'TASK-001', '--agent-done'], { env: qenv });
  answer(r.json, envReport('review'));
  r = run(['advance', '--state', qst, '--task', 'TASK-001', '--agent-done'], { env: qenv });
  assert.equal(r.json.status, 'technical_failed', r.stdout);
  s = JSON.parse(fs.readFileSync(qst, 'utf8')).tasks['TASK-001'];
  assert.equal(s.round, 1); assert.equal(s.rounds.length, 1, '没进下一轮 coder');
});

test('反例：agent step 失败里有一项不是 env → 照常起修复轮；汇总把 env 项单列', () => {
  const p = project({ before: [], finally: [{ id: 'deploy', kind: 'agent', prompt: 'steps/review.md' }], finallyMaxRounds: 1, tasks: ONE_TASK });
  const cfg = JSON.parse(fs.readFileSync(path.join(p.root, '.cospowers', 'tdd-slim.json'), 'utf8'));
  delete cfg.agentCommand; write(path.join(p.root, '.cospowers', 'tdd-slim.json'), cfg);
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1', 'src/base.js=v2']) };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  let r = run(['advance', '--state', st, '--finally'], { env });
  const mixed = envReport('deploy');
  mixed.ctrf.results.tests.push({ name: 'case-104', status: 'failed', duration: 0, message: 'want 1 got 2', extra: { kind: 'functional' } });
  mixed.ctrf.results.summary = { ...mixed.ctrf.results.summary, tests: 2, failed: 1 };
  answer(r.json, mixed);
  r = run(['advance', '--state', st, '--finally', '--agent-done'], { env });
  const s = JSON.parse(fs.readFileSync(st, 'utf8'));
  assert.equal(s.finally.fixCount, 1, r.stdout);
  assert.equal(s.finally.results[0].summary, '1 失败 / 2 总 · 1 项环境不可用');
  assert.equal(L.summarizeReport(envReport('x')), '0 失败 / 1 总 · 1 项环境不可用');
});

test('配置校验：pollSec 只用于 async step，且是正整数', () => {
  for (const step of [{ pollSec: 30 }, { async: true, pollSec: 0 }, { async: true, pollSec: -5 }, { async: true, pollSec: 1.5 }, { async: true, pollSec: '30' }]) {
    const p = project({ before: [], after: [{ id: 'unit', kind: 'command', run: 'steps/verify-scope.js', ...step }], tasks: ONE_TASK });
    const r = run(['init', '--project', p.root]);
    assert.equal(r.code, 3, JSON.stringify(step) + r.stdout); assert.match(r.json.error, /pollSec 只用于 async step/);
  }
});

test('async 在途：读到半截 report 不算失败、接着等；提交时带了标识，最终 report 没带也不收；timeout 从开始跑 step 算', () => {
  const bin = tmp();
  const p = project({ before: [], after: [{ id: 'plat', kind: 'command', run: asyncStepScript(bin), async: true, timeout: 60 }], tasks: ONE_TASK });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1']), FAKE_ASYNC_COUNT: path.join(bin, 'count') };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  const reportPath = r.json.reportPath;
  fs.writeFileSync(reportPath, '{"step":"plat","pa'); // 后台覆盖写到一半
  r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.action, 'poll', r.stdout);
  assert.equal(countOf(env.FAKE_ASYNC_COUNT), 1, '没有因为读错重提交');
  write(reportPath, { step: 'plat', pass: true }); // 没带 taskDir
  r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.action, 'poll');
  assert.ok(r.json.progress.tasks['TASK-001'].notes.some((n) => /没带任务标识/.test(n)));
  write(reportPath, { step: 'plat', pass: true, taskDir: 'T1' });
  r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.status, 'passed', r.stdout);

  // 提交脚本自己跑 1.8 秒，timeout 3 秒，隔 1.5 秒再叫：从开始跑 step 算已超时；只从提交完算（1.5 秒）就不会。
  // 提交那一步同步跑、也受 timeout 管，余量要留给 node 启动：原来 1.5 / 2 秒只剩 0.5 秒，测试文件并行、机器忙时提交本身就超时
  const bin2 = tmp();
  const slow = path.join(bin2, 'slow-async.js');
  write(slow, `const fs=require('fs'),path=require('path');const req=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));const cnt=process.env.FAKE_ASYNC_COUNT;fs.writeFileSync(cnt,String(Number(fs.existsSync(cnt)?fs.readFileSync(cnt,'utf8'):'0')+1));setTimeout(()=>{fs.mkdirSync(path.dirname(req.reportPath),{recursive:true});fs.writeFileSync(req.reportPath,JSON.stringify({step:req.step,async:true,taskDir:'S'}));},1800);`);
  const q = project({ before: [], after: [{ id: 'plat', kind: 'command', run: slow, async: true, timeout: 3 }], tasks: ONE_TASK });
  const qenv = { ...process.env, FAKE_PLAN: plan(q.root, ['src/base.js=v1']), FAKE_ASYNC_COUNT: path.join(bin2, 'count') };
  run(['init', '--project', q.root]);
  r = run(['advance', '--state', statePath(q.root), '--task', 'TASK-001'], { env: qenv });
  assert.equal(r.json.action, 'poll', r.stdout);
  L.sleepMs(1500);
  r = run(['advance', '--state', statePath(q.root), '--task', 'TASK-001'], { env: qenv });
  assert.equal(countOf(qenv.FAKE_ASYNC_COUNT), 2, '算上提交耗时已超时 → 自动重提交一次');
});

for (const mode of ['worktree', 'repository']) {
  test(`feature-bound ${mode} uses project context while generating task briefs`, () => {
    const repository = mode === 'repository' ? 'svc' : '.';
    const fixture = project({ before: [], isolation: mode === 'worktree' ? 'worktree' : 'none', worktreeRoot: tmp(), tasks: [{ id: 'TASK-001', objective: 'feature', outputs: ['src/feature.js'], dependencies: [], repository, writeScope: ['src/feature.js'] }] });
    write(path.join(fixture.root, repository, 'src/helper.js'), 'helper');
    fs.mkdirSync(path.join(fixture.root, '.cospowers/alpha'), { recursive: true });
    fs.renameSync(path.join(fixture.root, '.cospowers/docs'), path.join(fixture.root, '.cospowers/alpha/docs'));
    const env = { ...process.env, COSPOWERS_FEATURE: 'alpha', FAKE_PLAN: plan(fixture.root, ['src/feature.js=done']) };
    const init = run(['init', '--project', fixture.root], { env });
    assert.equal(init.code, 0, init.stdout);
    assert.match(init.json.statePath, /alpha[/\\]docs/);
    const result = run(['run', '--state', init.json.statePath], { env });
    assert.equal(result.code, 0, result.stdout);
    assert.equal(result.json.status, 'passed');
    assert.equal(fs.readFileSync(path.join(fixture.root, repository, 'src/feature.js'), 'utf8'), 'done');
    assert.deepEqual(result.json.tasks['TASK-001'].changedFiles, ['src/feature.js']);
    const brief = fs.readFileSync(path.join(path.dirname(init.json.statePath), 'tasks/TASK-001/round-1/brief.md'), 'utf8');
    assert.match(brief, /src\/helper\.js/);
  });
}

test('brief artifact exclusions map into worktrees without hiding child-repository business files', (context) => {
  const projectRoot = tmp();
  const source = tmp();
  context.after(() => { fs.rmSync(projectRoot, { recursive: true, force: true }); fs.rmSync(source, { recursive: true, force: true }); });
  write(path.join(projectRoot, '.cospowers/cospowers.config.json'), { paths: { featuresRoot: 'workspaces', docsRoot: 'shared/docs' } });
  fs.mkdirSync(path.join(projectRoot, '.cospowers/alpha'), { recursive: true });
  write(path.join(projectRoot, '.cospowers/.active-feature'), 'alpha');
  write(path.join(source, '.cospowers/alpha/docs/artifact.md'), 'artifact');
  write(path.join(source, 'src/helper.js'), 'helper');
  const task = { id: 'TASK-001', root: projectRoot, task: { objective: 'test', dependencies: [] }, artifactDir: path.join(projectRoot, 'output') };
  const input = { state: { source, docsSource: projectRoot, tasks: {} }, task, round: 1, goal: 'implement', writeScope: ['src/new.js', '.cospowers/alpha/docs/new.md'] };
  const brief = L.renderBrief(input).split('参考范围所在目录的相邻文件：')[1];
  assert.match(brief, /src\/helper\.js/);
  assert.doesNotMatch(brief, /artifact\.md/);
  write(path.join(source, 'workspaces/business.js'), 'business');
  const childBrief = L.renderBrief({ ...input, task: { ...task, root: path.join(projectRoot, 'svc') }, writeScope: ['workspaces/new.js'] });
  assert.match(childBrief, /workspaces\/business\.js/);
});

// ---------- 产物按 step 分目录 ----------
function runDir(root) { return path.join(root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'run-1'); }
function ls(dir) { return fs.readdirSync(dir).sort(); }

test('产物按 step 分子目录：before / round / finally / FIX 下每个 step 一个目录，{artifactDir} 展开到 step 目录', () => {
  const p = project({
    tests: { run: 'echo {artifactDir}', paths: ['**/*.test.js'] },
    after: [{ id: 'verify-scope', kind: 'command', run: 'steps/verify-scope.js' }, { id: 'unit-tests', kind: 'command', run: 'steps/unit-tests.js' }],
    finally: [{ id: 'func', kind: 'command', run: fakeStepScript(tmp()) }], finallyMaxRounds: 1,
    tasks: [{ id: 'TASK-001', objective: 'base', outputs: ['src/base.js'], dependencies: [], writeScope: ['src/base.js', 'src/base.test.js'], testRequirements: ['x'] }],
  });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.test.js=t1', 'src/base.js=v1', 'src/base.js=v2']),
    FAKE_STEP_RED: seq(p.root, 'red', ['0']), FAKE_STEP_FUNC: seq(p.root, 'func', ['0', '1']) };
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.json.status, 'passed', r.stdout);
  const task = path.join(runDir(p.root), 'tasks', 'TASK-001');
  // before：brief 在阶段目录根上，写测试那步与 RED 各一个目录
  assert.deepEqual(ls(path.join(task, 'before')), ['author-tests', 'brief.md', 'red']);
  assert.deepEqual(ls(path.join(task, 'before', 'author-tests')), ['local.log', 'prompt.md', 'snapshot-pre.json']);
  assert.deepEqual(ls(path.join(task, 'before', 'red')), ['report.json', 'request.json', 'stdout.log']);
  assert.match(fs.readFileSync(path.join(task, 'before', 'brief.md'), 'utf8'), /before\/author-tests/, '写测试那步的自检命令展开到它自己的目录');
  // round-N：brief 留在轮目录根上，coder 与每个 after step 各一个目录；没有 reports/、request-*.json
  const r1 = path.join(task, 'round-1');
  assert.deepEqual(ls(r1), ['brief.md', 'coder', 'unit-tests', 'verify-scope']);
  assert.deepEqual(ls(path.join(r1, 'coder')), ['local.log', 'prompt.md', 'snapshot-pre.json']);
  assert.deepEqual(ls(path.join(r1, 'verify-scope')), ['report.json', 'request.json', 'stdout.log']);
  assert.deepEqual(ls(path.join(r1, 'unit-tests')), ['output.log', 'report.json', 'request.json', 'stdout.log']);
  const req = L.readJson(path.join(r1, 'unit-tests', 'request.json'));
  assert.equal(req.artifactDir, path.join(r1, 'unit-tests'));
  assert.equal(req.reportPath, path.join(r1, 'unit-tests', 'report.json'));
  assert.equal(req.briefPath, path.join(r1, 'brief.md'));
  assert.deepEqual(req.reports, { 'verify-scope': path.join(r1, 'verify-scope', 'report.json') });
  assert.equal(fs.readFileSync(path.join(r1, 'unit-tests', 'output.log'), 'utf8').trim(), path.join(r1, 'unit-tests'), '{artifactDir} 展开成 step 自己的目录');
  assert.match(fs.readFileSync(path.join(r1, 'brief.md'), 'utf8'), /round-1\/coder/, 'coder 自检命令里的 {artifactDir} 是 coder 目录');
  // finally 各轮与 FIX 各轮同样分目录
  const fin = path.join(runDir(p.root), 'finally');
  assert.deepEqual(ls(path.join(fin, 'round-1')), ['brief.md', 'func']);
  assert.deepEqual(ls(path.join(fin, 'round-1', 'func')), ['report.json', 'request.json', 'stdout.log']);
  assert.deepEqual(ls(path.join(fin, 'FIX-001', 'round-1')), ['brief.md', 'coder', 'unit-tests', 'verify-scope']);
  const state = L.readJson(statePath(p.root));
  assert.equal(state.tasks['FIX-001'].before[0].reportPath, path.join(fin, 'round-1', 'func', 'report.json'), 'FIX 记的触发失败指向 finally step 目录里的 report');
});

test('升级前建的 run：在途记录指向旧布局路径照常收结果，之后的 step 用新布局', () => {
  // async command step 在途，report 在旧版的 reports/<id>.json
  const bin = tmp();
  const p = project({ before: [], isolation: 'none', tasks: ONE_TASK,
    after: [{ id: 'plat', kind: 'command', run: asyncStepScript(bin), async: true, timeout: 60 }, { id: 'verify-scope', kind: 'command', run: 'steps/verify-scope.js' }] });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1']), FAKE_ASYNC_COUNT: path.join(bin, 'count') };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.action, 'poll', r.stdout);
  const r1 = path.join(runDir(p.root), 'tasks', 'TASK-001', 'round-1');
  const oldReport = path.join(r1, 'reports', 'plat.json');
  fs.mkdirSync(path.dirname(oldReport), { recursive: true });
  fs.renameSync(path.join(r1, 'plat', 'request.json'), path.join(r1, 'request-plat.json'));
  fs.renameSync(path.join(r1, 'plat', 'report.json'), oldReport);
  fs.rmSync(path.join(r1, 'plat'), { recursive: true });
  setState(st, (s) => { s.tasks['TASK-001'].awaiting.reportPath = oldReport; });
  r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.action, 'poll', '旧路径上还没结果，接着等');
  assert.equal(r.json.reportPath, oldReport);
  write(oldReport, { step: 'plat', pass: true, taskDir: 'T1' });
  r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.equal(countOf(env.FAKE_ASYNC_COUNT), 1, '没有重新提交');
  const steps = L.readJson(st).tasks['TASK-001'].rounds[0].steps;
  assert.deepEqual(steps.map((x) => [x.step, x.reportPath]), [['plat', oldReport], ['verify-scope', path.join(r1, 'verify-scope', 'report.json')]]);
  assert.equal(L.readJson(path.join(r1, 'verify-scope', 'request.json')).reports.plat, oldReport, '后面的 step 按账本找得到旧路径上的 report');
  assert.ok(!fs.existsSync(path.join(r1, 'plat')), '在途的 step 没在新布局里重跑');

  // agent coder 在途，prompt 与快照在旧版的 prompt-coder.md、snapshot-pre-coder.json
  const q = project({ before: [], isolation: 'none', tasks: ONE_TASK, after: [{ id: 'verify-scope', kind: 'command', run: 'steps/verify-scope.js' }] });
  const cfg = L.readJson(path.join(q.root, '.cospowers', 'tdd-slim.json'));
  cfg.coder = { kind: 'agent', prompt: 'agents/coder.md', roles: ['lazy'] }; delete cfg.agentCommand;
  write(path.join(q.root, '.cospowers', 'tdd-slim.json'), cfg);
  run(['init', '--project', q.root]);
  const qst = statePath(q.root);
  r = run(['advance', '--state', qst, '--task', 'TASK-001']);
  assert.equal(r.json.step, 'coder', r.stdout);
  const q1 = path.join(runDir(q.root), 'tasks', 'TASK-001', 'round-1');
  const oldPrompt = path.join(q1, 'prompt-coder.md'); const oldPre = path.join(q1, 'snapshot-pre-coder.json');
  fs.renameSync(path.join(q1, 'coder', 'prompt.md'), oldPrompt);
  fs.renameSync(path.join(q1, 'coder', 'snapshot-pre.json'), oldPre);
  fs.rmSync(path.join(q1, 'coder'), { recursive: true });
  setState(qst, (s) => {
    const aw = s.tasks['TASK-001'].awaiting;
    aw.preFile = oldPre; aw.payload.instructions = aw.payload.instructions.split(aw.payload.prompt).join(oldPrompt); aw.payload.prompt = oldPrompt; aw.payload.artifactDir = q1;
  });
  r = run(['advance', '--state', qst, '--task', 'TASK-001']);
  assert.equal(r.json.prompt, oldPrompt, '子代理没回来之前原样给出旧的 spawn');
  write(path.join(q.root, 'src', 'base.js'), 'x');
  r = run(['advance', '--state', qst, '--task', 'TASK-001', '--agent-done']);
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.deepEqual(r.json.progress.tasks['TASK-001'].changedFiles, ['src/base.js'], '按旧路径上的快照算出改动');
  assert.deepEqual(ls(q1), ['brief.md', 'prompt-coder.md', 'snapshot-pre-coder.json', 'verify-scope']);
});

// ---------- 阻塞后续跑（--extend / --note） ----------
function read(file) { return fs.readFileSync(file, 'utf8'); }
function taskDir(root, id) { return path.join(runDir(root), id.startsWith('FIX-') ? 'finally' : 'tasks', id); }

test('task 轮数用完后续 N 轮：轮号接续、旧轮产物不动、上限 = 当前轮 + N，note 进之后每一轮 brief', () => {
  const p = project({ before: [], maxRounds: 1, isolation: 'none', tasks: ONE_TASK });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1', 'src/base.js=v2', 'src/base.js=v3']), FAKE_STEP_UNIT: seq(p.root, 'unit', ['0', '0', '1']) };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.code, 2, r.stdout);
  assert.equal(r.json.status, 'blocked');
  assert.equal(r.json.progress.runMode, 'interactive');
  const view = r.json.progress.tasks['TASK-001'];
  assert.equal(view.maxRounds, 1); assert.deepEqual(view.extensions, []);
  assert.equal(view.unblock.instructions, `仅用户明确要求继续时调用 advance --state '${st}' --task TASK-001 --extend <N> [--note "<用户原话>"]`);
  const r1 = path.join(taskDir(p.root, 'TASK-001'), 'round-1');
  const brief1 = read(path.join(r1, 'brief.md')); const report1 = read(path.join(r1, 'unit', 'report.json'));

  r = run(['advance', '--state', st, '--task', 'TASK-001', '--extend', '2', '--note', '先看 src/a.js 的导出'], { env });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.status, 'passed');
  const t = L.readJson(st).tasks['TASK-001'];
  assert.equal(t.round, 3); assert.equal(t.maxRounds, 3);
  assert.deepEqual(t.rounds.map((x) => x.round), [1, 2, 3], '轮号接续，不重号');
  assert.equal(t.extensions.length, 1);
  assert.deepEqual(({ ...t.extensions[0], at: null }), { at: null, fromRound: 1, rounds: 2, limit: 3, note: '先看 src/a.js 的导出' });
  assert.deepEqual(t.guidance.map((g) => g.text), ['先看 src/a.js 的导出']);
  assert.equal(t.error, null); assert.equal(t.blockedPath, null);
  assert.equal(read(path.join(r1, 'brief.md')), brief1, 'round-1 的 brief 没被覆盖');
  assert.equal(read(path.join(r1, 'unit', 'report.json')), report1, 'round-1 的 report 没被覆盖');
  assert.doesNotMatch(brief1, /用户补充/);
  const brief2 = read(path.join(taskDir(p.root, 'TASK-001'), 'round-2', 'brief.md'));
  const brief3 = read(path.join(taskDir(p.root, 'TASK-001'), 'round-3', 'brief.md'));
  for (const b of [brief2, brief3]) assert.match(b, /## 用户补充\n[^\n]*\n1\. 先看 src\/a\.js 的导出/);
  assert.match(brief2, /## 上一轮结果[\s\S]*- unit：未通过/);
  assert.doesNotMatch(brief2, /最后一轮/); assert.match(brief3, /这是最后一轮（maxRounds=3）/);
  const s = run(['status', '--state', st]).json;
  assert.equal(s.tasks['TASK-001'].maxRounds, 3);
  assert.equal(s.tasks['TASK-001'].extensions.length, 1, 'status 看得到续跑记录');
  assert.equal(s.tasks['TASK-001'].unblock, null);
  assert.equal(s.finishedAt, null, '阻塞时记的 finishedAt 在续跑时清掉');
  const fin = run(['advance', '--state', st, '--finally'], { env });
  assert.equal(fin.json.runStatus, 'passed', fin.stdout);
  assert.ok(fin.json.progress.finishedAt);
});

test('coder 没改动只写 blocked.md 提前阻塞后续跑：新一轮 brief 带 blocked.md 原文和再前一轮的失败', () => {
  const p = project({ before: [], maxRounds: 3, isolation: 'none', tasks: ONE_TASK });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1', 'blocked=缺 foo 的接口说明', 'src/base.js=v3']), FAKE_STEP_UNIT: seq(p.root, 'unit', ['0', '1']) };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.status, 'blocked', r.stdout);
  assert.match(r.json.error, /未改动任何文件并写了 blocked\.md/);
  assert.equal(r.json.progress.tasks['TASK-001'].round, 2);
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--extend', '1', '--note', '接口说明在 docs/foo.md'], { env });
  assert.equal(r.json.status, 'passed', r.stdout);
  const t = L.readJson(st).tasks['TASK-001'];
  assert.equal(t.round, 3); assert.equal(t.maxRounds, 3, '提前阻塞在第 2 轮，再给 1 轮上限是 3');
  const brief3 = read(path.join(taskDir(p.root, 'TASK-001'), 'round-3', 'brief.md'));
  assert.match(brief3, /## 上一轮 coder 留下的 blocked\.md\n缺 foo 的接口说明/);
  assert.match(brief3, /## 上一轮结果\n- verify-scope：通过\n- unit：未通过[\s\S]*want 1 got 2/, '第 2 轮没跑检查，取第 1 轮的失败');
  assert.match(brief3, /## 用户补充[\s\S]*接口说明在 docs\/foo\.md/);
});

test('--extend 的用法错误：不是 blocked、技术失败、--note 单独用、N 不是正整数、与 --retry 混用都退 3；SKILL 模式续跑返回下一轮 coder 的 spawn', () => {
  const p = project({ before: [], maxRounds: 1, isolation: 'none', tasks: ONE_TASK });
  const cfg = L.readJson(path.join(p.root, '.cospowers', 'tdd-slim.json'));
  cfg.coder = { kind: 'agent', prompt: 'agents/coder.md', roles: ['lazy'] }; delete cfg.agentCommand;
  write(path.join(p.root, '.cospowers', 'tdd-slim.json'), cfg);
  const env = { ...process.env, FAKE_STEP_UNIT: seq(p.root, 'unit', ['0', '1']) };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = run(['advance', '--state', st, '--task', 'TASK-001', '--extend', '1'], { env });
  assert.equal(r.code, 3); assert.match(r.json.error, /TASK-001 当前是 pending，没有阻塞，不需要续/);
  r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.step, 'coder');
  write(path.join(p.root, 'src', 'base.js'), 'v1');
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--agent-done'], { env });
  assert.equal(r.json.status, 'blocked', r.stdout);
  for (const [args, re] of [
    [['--note', '提示'], /--note 只能和 --extend 一起用/],
    [['--extend', '0'], /--extend 要跟正整数/],
    [['--extend', '1.5'], /--extend 要跟正整数/],
    [['--extend'], /--extend 要跟正整数/],
    [['--extend', '1', '--note'], /--note 要带用户原话/],
    [['--extend', '1', '--retry'], /--extend 不能和/],
  ]) {
    const x = run(['advance', '--state', st, '--task', 'TASK-001', ...args], { env });
    assert.equal(x.code, 3, `${args.join(' ')}: ${x.stdout}`); assert.match(x.json.error, re, args.join(' '));
  }
  assert.equal(L.readJson(st).tasks['TASK-001'].status, 'blocked', '用法错误不动 state');
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--extend', '1'], { env });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.action, 'spawn'); assert.equal(r.json.step, 'coder');
  assert.equal(r.json.input, path.join(taskDir(p.root, 'TASK-001'), 'round-2', 'brief.md'));
  assert.equal(r.json.runStatus, 'running');
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--extend', '1'], { env });
  assert.equal(r.code, 3); assert.match(r.json.error, /当前是 running，没有阻塞/);
  write(path.join(p.root, 'src', 'base.js'), 'v2');
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--agent-done'], { env });
  assert.equal(r.json.status, 'passed', r.stdout);
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--extend', '1'], { env });
  assert.equal(r.code, 3); assert.match(r.json.error, /当前是 passed，没有阻塞/);

  const q = project({ before: [], isolation: 'none', tasks: ONE_TASK });
  const qenv = { ...process.env, FAKE_PLAN: plan(q.root, ['src/base.js=v1']), FAKE_STEP_UNIT: seq(q.root, 'unit', ['x', 'x']) };
  run(['init', '--project', q.root]);
  r = run(['advance', '--state', statePath(q.root), '--task', 'TASK-001'], { env: qenv });
  assert.equal(r.json.status, 'technical_failed', r.stdout);
  assert.equal(r.json.progress.tasks['TASK-001'].unblock, null, '技术失败不给续跑指令');
  r = run(['advance', '--state', statePath(q.root), '--task', 'TASK-001', '--extend', '1'], { env: qenv });
  assert.equal(r.code, 3); assert.match(r.json.error, /技术失败[\s\S]*--retry/);
  r = run(['advance', '--state', statePath(q.root), '--finally', '--extend', '1'], { env: qenv });
  assert.equal(r.code, 3); assert.match(r.json.error, /finally 当前是 pending，没有阻塞/);
});

test('finally 卡在修复任务个数上：续 N 个直接拿上次的失败起修复任务，不重跑 finally step；note 进修复任务 brief', () => {
  const fin = fakeStepScript(tmp());
  const p = project({ before: [], isolation: 'none', tasks: ONE_TASK, finally: [{ id: 'func', kind: 'command', run: fin }], finallyMaxRounds: 0 });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1', 'src/base.js=v2']), FAKE_STEP_FUNC: seq(p.root, 'func', ['0', '1']) };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  let r = run(['advance', '--state', st, '--finally'], { env });
  assert.equal(r.code, 2, r.stdout);
  assert.equal(r.json.status, 'blocked');
  const f0 = r.json.progress.finally;
  assert.equal(f0.maxFixes, 0); assert.match(f0.error, /已起 0 个修复任务，上限 0/);
  assert.match(f0.unblock.instructions, /--finally --extend <N> \[--note "<用户原话>"\]；N 是再允许起几个修复任务/);
  assert.equal(read(env.FAKE_STEP_FUNC + '.idx'), '1');
  r = run(['advance', '--state', st, '--finally', '--extend', '1', '--note', 'func 看的是 src/base.js 的返回值'], { env });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.status, 'passed');
  assert.equal(read(env.FAKE_STEP_FUNC + '.idx'), '2', 'func 只跑了两次：第一次失败、修复后重跑；续跑时没先重跑一遍');
  const s = L.readJson(st);
  assert.equal(s.tasks['FIX-001'].status, 'passed');
  assert.equal(s.tasks['FIX-001'].before[0].reportPath, path.join(runDir(p.root), 'finally', 'round-1', 'func', 'report.json'));
  assert.equal(s.finally.maxFixes, 1); assert.equal(s.finally.fixCount, 1); assert.equal(s.finally.round, 2);
  assert.deepEqual({ ...s.finally.extensions[0], at: null }, { at: null, kind: 'fixes', fromRound: 1, fixCount: 0, rounds: 1, limit: 1, note: 'func 看的是 src/base.js 的返回值' });
  const brief = read(path.join(taskDir(p.root, 'FIX-001'), 'round-1', 'brief.md'));
  assert.match(brief, /## 用户补充[\s\S]*func 看的是 src\/base\.js 的返回值/);
  assert.match(brief, /## 整体验收失败\n[^\n]*\n- func：未通过[\s\S]*want 1 got 2/);
  assert.doesNotMatch(brief, /## 上一轮结果/, '触发失败只在「整体验收失败」里出现一次');
  const st2 = run(['status', '--state', st]).json;
  assert.equal(st2.finally.extensions.length, 1); assert.equal(st2.finally.unblock, null);
});

test('finally 卡在修复任务的轮数上：续 N 轮给这个修复任务加轮，第 2 轮起 brief 仍带整体验收失败；fix / advance --task 不能直接动 FIX', () => {
  const p = project({ before: [], isolation: 'none', tasks: ONE_TASK, maxRounds: 1, finally: [{ id: 'func', kind: 'command', run: fakeStepScript(tmp()) }], finallyMaxRounds: 1 });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1', 'src/base.js=v2', 'src/base.js=v3', 'src/base.js=v4']),
    FAKE_STEP_UNIT: seq(p.root, 'unit', ['1', '0', '0', '1']), FAKE_STEP_FUNC: seq(p.root, 'func', ['0', '1']) };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  let r = run(['advance', '--state', st, '--finally'], { env });
  assert.equal(r.json.status, 'blocked', r.stdout);
  assert.match(r.json.progress.finally.error, /修复任务 FIX-001/);
  assert.match(r.json.progress.finally.unblock.instructions, /--finally --extend <N>.*；N 是修复任务 FIX-001 再给几轮/);
  assert.match(r.json.progress.tasks['FIX-001'].unblock.instructions, /--finally --extend/);
  const report = path.join(p.bin, 'external.json');
  write(report, { step: 'x', pass: false });
  r = run(['fix', '--state', st, '--task', 'FIX-001', '--report', report], { env });
  assert.equal(r.code, 3); assert.match(r.json.error, /FIX-001 是 finally 的修复任务，要经 finally 推进：advance .* --finally --extend/);
  r = run(['advance', '--state', st, '--task', 'FIX-001', '--extend', '1'], { env });
  assert.equal(r.code, 3); assert.match(r.json.error, /要经 finally 推进/);
  r = run(['advance', '--state', st, '--finally', '--extend', '2', '--note', '别动测试'], { env });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.status, 'passed');
  const s = L.readJson(st);
  assert.equal(s.tasks['FIX-001'].round, 3); assert.equal(s.tasks['FIX-001'].maxRounds, 3);
  assert.equal(s.tasks['FIX-001'].extensions, undefined, '--finally 的续跑记在 finally 上');
  assert.deepEqual({ ...s.finally.extensions[0], at: null }, { at: null, kind: 'fix-rounds', task: 'FIX-001', fromRound: 1, rounds: 2, limit: 3, note: '别动测试' });
  assert.equal(s.finally.fixCount, 1, '没有多起修复任务');
  for (const n of [2, 3]) {
    const brief = read(path.join(taskDir(p.root, 'FIX-001'), `round-${n}`, 'brief.md'));
    assert.match(brief, /## 整体验收失败\n[^\n]*\n- func：未通过/, `FIX round-${n}`);
    assert.match(brief, /## 用户补充[\s\S]*别动测试/, `FIX round-${n}`);
  }
  assert.match(read(path.join(taskDir(p.root, 'FIX-001'), 'round-2', 'brief.md')), /## 上一轮结果[\s\S]*- unit：未通过/);
  assert.doesNotMatch(read(path.join(taskDir(p.root, 'FIX-001'), 'round-1', 'brief.md')), /用户补充/);
});

// AF 的配置：coder 没有自检命令，after 是 verify-scope 加一个调编译机的 agent step。FIX 第 1 轮不改文件（AF 实跑中招三次）、
// 第 2 轮编不过，每一轮 brief 都要同时看得到要修的整体验收失败和上一轮 after 的结果
test('修复任务的 after 里有 agent 编译 step：不改文件那轮不编译；编不过时下一轮 brief 同时带整体验收失败和编译错误', () => {
  const p = project({ before: [], tests: null, isolation: 'none', tasks: ONE_TASK, maxRounds: 3, finallyMaxRounds: 1,
    after: [{ id: 'verify-scope', kind: 'command', run: 'steps/verify-scope.js' }, { id: 'compile', kind: 'agent', prompt: 'steps/review.md' }],
    finally: [{ id: 'func', kind: 'command', run: fakeStepScript(tmp()) }] });
  const cfg = JSON.parse(read(path.join(p.root, '.cospowers', 'tdd-slim.json')));
  delete cfg.agentCommand; write(path.join(p.root, '.cospowers', 'tdd-slim.json'), cfg);
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1', '', 'src/base.js=v2', 'src/base.js=v3']), FAKE_STEP_FUNC: seq(p.root, 'func', ['0', '1']) };
  const built = (ok) => (ok ? { step: 'compile', pass: true, summary: '编译通过' } : { step: 'compile', pass: false, summary: '1 个编译错误',
    ctrf: { results: { tool: { name: 'build' }, summary: { tests: 1, passed: 0, failed: 1, pending: 0, skipped: 0, other: 0, start: 0, stop: 0 },
      tests: [{ name: 'src/base.js:3 implicit declaration of function', status: 'failed', duration: 0, filePath: 'src/base.js', line: 3, message: "error: implicit declaration of function 'dst_unref'", extra: { kind: 'build' } }] } } });
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.step, 'compile', r.stdout);
  answer(r.json, built(true));
  assert.equal(run(['advance', '--state', st, '--task', 'TASK-001', '--agent-done'], { env }).json.status, 'passed');
  r = run(['advance', '--state', st, '--finally'], { env });
  // FIX 第 1 轮没改文件：verify-scope 挂，compile 不跑，直接进第 2 轮；第 2 轮改了文件才派编译
  assert.equal(r.json.task, 'FIX-001', r.stdout); assert.equal(r.json.step, 'compile');
  assert.match(r.json.instructions, /advance --state .* --finally --agent-done/);
  const fix = taskDir(p.root, 'FIX-001');
  assert.equal(fs.existsSync(path.join(fix, 'round-1', 'compile')), false, '没改文件的那一轮不该编译');
  assert.ok(fs.existsSync(path.join(fix, 'round-2', 'compile', 'request.json')));
  answer(r.json, built(false));
  r = run(['advance', '--state', st, '--finally', '--agent-done'], { env });
  assert.equal(r.json.step, 'compile', r.stdout);
  answer(r.json, built(true));
  r = run(['advance', '--state', st, '--finally', '--agent-done'], { env });
  assert.equal(r.json.status, 'passed', r.stdout);
  const s = L.readJson(st);
  assert.equal(s.tasks['FIX-001'].status, 'passed'); assert.equal(s.tasks['FIX-001'].round, 3);
  assert.equal(s.finally.status, 'passed'); assert.equal(s.finally.round, 2, 'FIX 通过后 finally 从头重跑');
  const brief = (n) => read(path.join(fix, `round-${n}`, 'brief.md'));
  for (const n of [1, 2, 3]) {
    assert.match(brief(n), /## 整体验收失败\n[^\n]*\n- func：未通过[\s\S]*func case \(src\/a\.js:3\)[\s\S]*want 1 got 2/, `round-${n}`);
    assert.match(brief(n), /## 自检命令\n无。/, `round-${n}`);
  }
  assert.doesNotMatch(brief(1), /## 上一轮结果/);
  assert.match(brief(2), /## 上一轮结果\n- verify-scope：未通过[\s\S]*本轮没有改动任何文件/);
  assert.doesNotMatch(brief(2), /- compile：/);
  assert.match(brief(3), /## 上一轮结果\n- verify-scope：通过\n- compile：未通过（1 失败 \/ 1 总）\n  - src\/base\.js:3[\s\S]*implicit declaration of function 'dst_unref'/);
  assert.ok(brief(3).indexOf('## 整体验收失败') < brief(3).indexOf('## 上一轮结果'), '要修的东西排在上一轮结果前面');
});

test('fix --reset-rounds 等同 --extend maxRounds：轮号接续，不覆盖旧轮目录；不带它时到上限提示 --extend', () => {
  const p = project({ before: [], maxRounds: 1, isolation: 'none', tasks: ONE_TASK });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1', 'src/base.js=v2']), FAKE_STEP_UNIT: seq(p.root, 'unit', ['0', '1']) };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  assert.equal(run(['advance', '--state', st, '--task', 'TASK-001'], { env }).json.status, 'blocked');
  const r1 = path.join(taskDir(p.root, 'TASK-001'), 'round-1');
  const brief1 = read(path.join(r1, 'brief.md')); const report1 = read(path.join(r1, 'unit', 'report.json'));
  const report = path.join(p.bin, 'external.json');
  write(report, { step: 'platform', pass: false, ctrf: { results: { tool: { name: 'p' }, summary: { tests: 1, passed: 0, failed: 1, pending: 0, skipped: 0, other: 0, start: 0, stop: 0 }, tests: [{ name: 'TC-9', status: 'failed', duration: 1, message: '接口 500' }] } } });
  let r = run(['fix', '--state', st, '--task', 'TASK-001', '--report', report], { env });
  assert.equal(r.code, 2, r.stdout); assert.match(r.json.error, /round 已达上限 maxRounds=1；要继续加 --extend <N>/);
  r = run(['fix', '--state', st, '--task', 'TASK-001', '--report', report, '--reset-rounds'], { env });
  assert.equal(r.code, 0, r.stdout); assert.equal(r.json.status, 'passed');
  const t = L.readJson(st).tasks['TASK-001'];
  assert.equal(t.round, 2); assert.equal(t.maxRounds, 2);
  assert.equal(t.extensions[0].via, 'fix'); assert.equal(t.extensions[0].limit, 2);
  assert.equal(read(path.join(r1, 'brief.md')), brief1, 'round-1 的 brief 没被覆盖');
  assert.equal(read(path.join(r1, 'unit', 'report.json')), report1);
  assert.match(read(path.join(taskDir(p.root, 'TASK-001'), 'round-2', 'brief.md')), /external:platform：未通过[\s\S]*TC-9/);
});

test('worktree 模式下续跑：重建 worktree，带上主树里之前几轮的改动，通过后拷回', () => {
  const wtRoot = tmp();
  const p = project({ before: [], isolation: 'worktree', worktreeRoot: wtRoot, maxRounds: 1, tasks: ONE_TASK });
  const env = { ...process.env, FAKE_PLAN: plan(p.root, ['src/base.js=v1', 'src/base.js=v2']), FAKE_STEP_UNIT: seq(p.root, 'unit', ['0', '1']) };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = run(['advance', '--state', st, '--task', 'TASK-001'], { env });
  assert.equal(r.json.status, 'blocked', r.stdout);
  assert.equal(r.json.progress.tasks['TASK-001'].worktree, null, '阻塞收口后 worktree 已删');
  assert.equal(read(path.join(p.root, 'src', 'base.js')), 'v1', '阻塞时的改动已拷回主树');
  r = run(['advance', '--state', st, '--task', 'TASK-001', '--extend', '1'], { env });
  assert.equal(r.code, 0, r.stdout); assert.equal(r.json.status, 'passed');
  const t = r.json.progress.tasks['TASK-001'];
  const built = t.notes.filter((n) => /在 worktree 里执行/.test(n));
  assert.equal(built.length, 2, t.notes.join('|'));
  assert.match(built[1], /同步了 1 个未提交文件/, '新 worktree 带上了第 1 轮拷回主树的改动');
  assert.equal(read(path.join(p.root, 'src', 'base.js')), 'v2');
  const local = read(path.join(taskDir(p.root, 'TASK-001'), 'round-2', 'coder', 'local.log'));
  assert.match(local, new RegExp(`\\(cwd ${wtRoot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), '第 2 轮的 coder 在新 worktree 里跑');
  const runDirs = fs.readdirSync(wtRoot).filter((d) => d.startsWith('run-1-'));
  assert.equal(fs.readdirSync(path.join(wtRoot, runDirs[0])).length, 0, '收口后 worktree 删除');
});
