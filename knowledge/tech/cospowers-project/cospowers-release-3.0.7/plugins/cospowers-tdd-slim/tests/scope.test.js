'use strict';
// writeScope 是参考范围：范围外改动只记录；检查用的文件不许改；同批并行改同一文件时收口三方合并；没有 worktree 隔离时逐个跑。
// 并行收口的用例用 SKILL 模式分步调 advance：脚本模式 run 会把一个 task 跑到终态再起下一个，两个 task 永远不会同时在途。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const MANAGER = path.join(__dirname, '..', 'scripts', 'manager.js');
const L = require('../scripts/lib');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'tdd-slim-scope-')); }
function write(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof text === 'string' ? text : `${JSON.stringify(text, null, 2)}\n`); }
function read(file) { return fs.readFileSync(file, 'utf8'); }
function run(args, opts = {}) {
  const r = spawnSync(process.execPath, [MANAGER, ...args], { encoding: 'utf8', ...opts });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* 留给断言看 stdout */ }
  return { code: r.status, signal: r.signal, json, stdout: r.stdout, stderr: r.stderr };
}

// 假 coder：FAKE_PLAN 每行一次调用，<路径>=<内容>，多个用 ; 分隔；路径相对 {source}，也可以是绝对路径；blocked=<内容> 写 blocked.md
function fakeCoder(dir) {
  const file = path.join(dir, 'fake-coder.js');
  write(file, `
const fs = require('fs'); const path = require('path');
const brief = process.argv[2]; const source = process.argv[3];
const planFile = process.env.FAKE_PLAN; const lines = fs.readFileSync(planFile, 'utf8').split('\\n');
const idx = Number(fs.existsSync(planFile + '.idx') ? fs.readFileSync(planFile + '.idx', 'utf8') : '0');
fs.writeFileSync(planFile + '.idx', String(idx + 1));
for (const item of (lines[idx] || '').split(';').filter(Boolean)) {
  const [rel, content] = item.split('=');
  if (rel === 'blocked') { const dir = /写到 (\\S+)\\/blocked\\.md/.exec(fs.readFileSync(brief, 'utf8'))[1]; fs.mkdirSync(dir, {recursive:true}); fs.writeFileSync(path.join(dir, 'blocked.md'), content || 'stuck'); continue; }
  const target = path.isAbsolute(rel) ? rel : path.join(source, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content || '');
}
`);
  return file;
}
// 假 command step：FAKE_STEP_<ID> 给 "1,0,1" 序列决定每次 pass 与否，没给就 pass
function fakeStep(dir) {
  const file = path.join(dir, 'fake-step.js');
  write(file, `
const fs = require('fs'); const path = require('path');
const req = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const seqFile = process.env['FAKE_STEP_' + req.step.toUpperCase().replace(/-/g, '_')];
let pass = true;
if (seqFile) { const seq = fs.readFileSync(seqFile, 'utf8').trim().split(','); const i = Number(fs.existsSync(seqFile + '.idx') ? fs.readFileSync(seqFile + '.idx', 'utf8') : '0'); fs.writeFileSync(seqFile + '.idx', String(i + 1)); pass = (seq[Math.min(i, seq.length - 1)] || '1') === '1'; }
const tests = [{ name: req.step + ' case', status: pass ? 'passed' : 'failed', duration: 1, message: pass ? '' : 'want 1 got 2', extra: { kind: 'assert' } }];
fs.mkdirSync(path.dirname(req.reportPath), { recursive: true });
fs.writeFileSync(req.reportPath, JSON.stringify({ step: req.step, pass, ctrf: { results: { tool: { name: 'fake' }, summary: { tests: 1, passed: pass ? 1 : 0, failed: pass ? 0 : 1, pending: 0, skipped: 0, other: 0, start: 0, stop: 0 }, tests } } }));
`);
  return file;
}

const SHARED = 'l1\nl2\nl3\nl4\nl5\nl6\nl7\n';
function task(id, writeScope, extra = {}) { return { id, objective: `${id} 的目标\n第二行不进 brief 的合并节`, outputs: [], dependencies: [], writeScope, ...extra }; }

// git 仓（不传 git:false 时），已提交 src/a.js 与公共骨架 src/shared.js。agent:true 时 coder 是 agent（SKILL 模式，分步调 advance）
function project(opts = {}) {
  const root = tmp(); const bin = tmp();
  const coder = fakeCoder(bin); const step = fakeStep(bin);
  write(path.join(root, 'src', 'a.js'), 'module.exports = 1;\n');
  write(path.join(root, 'src', 'shared.js'), SHARED);
  if (opts.git !== false) {
    spawnSync('git', ['init', '-q'], { cwd: root });
    spawnSync('git', ['add', '-A'], { cwd: root });
    spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'base'], { cwd: root });
  }
  const config = {
    tests: { run: 'node --test {testPaths}', paths: ['**/*.test.js'] },
    coder: opts.agent ? { kind: 'agent', prompt: 'agents/coder.md', roles: ['lazy'] } : { kind: 'command', run: `${process.execPath} ${coder} {brief} {source}`, roles: ['lazy'] },
    ...(opts.agent ? {} : { agentCommand: `${process.execPath} ${coder} {input} {source}` }),
    before: opts.before ?? [],
    after: opts.after ?? [{ id: 'verify-scope', kind: 'command', run: 'steps/verify-scope.js' }, { id: 'unit', kind: 'command', run: step }],
    finally: [], maxRounds: opts.maxRounds ?? 3, finallyMaxRounds: 1, maxParallel: opts.maxParallel ?? 3,
    ...(opts.isolation ? { isolation: opts.isolation } : {}),
    worktreeRoot: opts.worktreeRoot ?? tmp(),
  };
  write(path.join(root, '.cospowers', 'tdd-slim.json'), config);
  write(path.join(root, '.cospowers', 'docs', '5-task-decompose', 'output', 'run-1', 'tasks.json'), { protocolVersion: '3.0', immutable: true, tasks: opts.tasks });
  return { root, bin, step };
}
function planFile(lines) { const f = path.join(tmp(), 'plan.txt'); write(f, lines.join('\n')); return f; }
function seqFile(values) { const f = path.join(tmp(), 'seq.txt'); write(f, values.join(',')); return f; }
function runDir(root) { return path.join(root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'run-1'); }
function statePath(root) { return path.join(runDir(root), 'state.json'); }
function taskDir(root, id) { return path.join(runDir(root), 'tasks', id); }
function setState(file, fn) { const s = L.readJson(file); fn(s); L.writeJson(file, s); }
function ls(dir) { return fs.readdirSync(dir).sort(); }
function wtOf(notes) { const n = notes.find((x) => /在 worktree 里执行：/.test(x)); return n && /在 worktree 里执行：(.+?)（/.exec(n)[1]; }
function advance(st, id, ...more) { return run(['advance', '--state', st, '--task', id, ...more]); }

// ---------- C2 参考范围之外：只记录 ----------
test('参考范围之外的改动不判失败：逐轮记进 lastRound.outsideScope、累计进 task 的 outsideScope，status 与 run-result 都有', () => {
  const p = project({ isolation: 'none', tasks: [task('TASK-001', ['src/base.js'])] });
  const env = { ...process.env, FAKE_PLAN: planFile(['src/base.js=v1;lib/x.js=x', 'src/base.js=v2;lib/y.js=y']), FAKE_STEP_UNIT: seqFile(['0', '1']) };
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.json.status, 'passed', r.stdout);
  const t = r.json.tasks['TASK-001'];
  assert.equal(t.round, 2, '第 1 轮是 unit 没过进的第 2 轮，范围外改动本身不算失败');
  assert.deepEqual(t.outsideScope, ['lib/x.js', 'lib/y.js']);
  assert.deepEqual(t.lastRound.outsideScope, ['lib/y.js']);
  const report = L.readJson(path.join(taskDir(p.root, 'TASK-001'), 'round-1', 'verify-scope', 'report.json'));
  assert.equal(report.pass, true);
  assert.deepEqual(report.ctrf.results.tests.map((x) => [x.filePath, x.status, (x.extra || {}).kind || null]),
    [['lib/x.js', 'passed', 'scope-outside'], ['src/base.js', 'passed', null]]);
  assert.deepEqual(L.readJson(path.join(runDir(p.root), 'run-result.json')).tasks['TASK-001'].outsideScope, ['lib/x.js', 'lib/y.js']);
  // 没有任何改动仍然失败
  const q = project({ isolation: 'none', maxRounds: 1, tasks: [task('TASK-001', ['src/base.js'])] });
  run(['init', '--project', q.root]);
  const r2 = run(['run', '--state', statePath(q.root)], { env: { ...process.env, FAKE_PLAN: planFile(['']) } });
  assert.equal(r2.json.status, 'blocked', r2.stdout);
  assert.match(r2.json.tasks['TASK-001'].lastRound.steps[0].summary, /1 失败/);
});

// ---------- C3 检查用的文件 ----------
for (const dir of ['7-tdd-slim', 'tdd-slim']) test(`coder 改了 .cospowers/rules/${dir} 下的 step：技术失败、不自动重试，改动照常记下；人工恢复后 --retry 从 after 接着跑`, () => {
  const p = project({ isolation: 'none', tasks: [task('TASK-001', ['src/base.js'])] });
  const rule = path.join(p.root, '.cospowers', 'rules', dir, 'steps', 'check', 'run.sh');
  write(rule, 'exit 0\n');
  const env = { ...process.env, FAKE_PLAN: planFile([`src/base.js=v1;.cospowers/rules/${dir}/steps/check/run.sh=exit 0 # 改松了`]) };
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = run(['run', '--state', st], { env });
  assert.equal(r.code, 10, r.stdout);
  const t = r.json.tasks['TASK-001'];
  assert.equal(t.status, 'technical_failed');
  assert.equal(t.error, `coder 改了检查用的文件：.cospowers/rules/${dir}/steps/check/run.sh。这些文件决定检查结果，不允许改。人工核对恢复后可 --retry`);
  assert.equal(read(env.FAKE_PLAN + '.idx'), '1', 'coder 只跑了一次，不自动重试');
  assert.ok(!t.notes.some((n) => /自动重试/.test(n)), t.notes.join('|'));
  assert.deepEqual(t.changedFiles, ['src/base.js'], 'coder 的代码改动照常记下');
  assert.equal(t.lastRound.steps.length, 0, 'after 没跑');
  write(rule, 'exit 0\n'); // 人工恢复
  r = advance(st, 'TASK-001', '--retry');
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.equal(read(env.FAKE_PLAN + '.idx'), '1', 'retry 没有重跑 coder');
  assert.equal(L.readJson(st).tasks['TASK-001'].round, 1);
});

test('SKILL 模式：coder 改了主树的 .cospowers/tdd-slim.json 判技术失败；在产物目录写 blocked.md 不算', () => {
  const p = project({ agent: true, isolation: 'worktree', tasks: [task('TASK-001', ['src/base.js'])] });
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = advance(st, 'TASK-001');
  assert.equal(r.json.step, 'coder', r.stdout);
  write(path.join(r.json.source, 'src', 'base.js'), 'v1');
  write(path.join(path.dirname(r.json.input), 'blocked.md'), '有一条做不完');
  r = advance(st, 'TASK-001', '--agent-done');
  assert.equal(r.json.status, 'passed', '只写 blocked.md 不算动了检查文件');
  const q = project({ agent: true, isolation: 'worktree', tasks: [task('TASK-001', ['src/base.js'])] });
  run(['init', '--project', q.root]);
  const qst = statePath(q.root);
  r = advance(qst, 'TASK-001');
  write(path.join(r.json.source, 'src', 'base.js'), 'v1');
  write(path.join(path.dirname(r.json.input), 'blocked.md'), '有一条做不完');
  const cfg = L.readJson(path.join(q.root, '.cospowers', 'tdd-slim.json')); cfg.maxRounds = 9;
  write(path.join(q.root, '.cospowers', 'tdd-slim.json'), cfg);
  r = advance(qst, 'TASK-001', '--agent-done');
  assert.equal(r.code, 10, r.stdout);
  assert.equal(r.json.status, 'technical_failed');
  assert.match(r.json.error, /^coder 改了检查用的文件：\.cospowers\/tdd-slim\.json。/);
  assert.doesNotMatch(r.json.error, /blocked\.md/);
  assert.equal(read(path.join(q.root, 'src', 'base.js')), 'v1', '技术失败收口时 coder 的改动照常拷回主树');
});

test('worktree 里 .cospowers/ 别的文件（SessionStart 模板同步会补的）不算检查文件；worktree 里的 rules/7-tdd-slim 算', () => {
  const p = project({ agent: true, isolation: 'worktree', tasks: [task('TASK-001', ['src/base.js'])] });
  write(path.join(p.root, '.cospowers', 'rules', '7-tdd-slim', 'steps', 'check', 'run.sh'), 'exit 0\n');
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  let r = advance(st, 'TASK-001');
  const wt = r.json.source;
  assert.notEqual(wt, p.root);
  write(path.join(wt, 'src', 'base.js'), 'v1');
  write(path.join(wt, '.cospowers', 'templates', 'x.md'), '插件副本');
  write(path.join(wt, '.cospowers', 'cospowers.config.json'), {});
  write(path.join(wt, '.cospowers', '.gitignore'), '/.ipd-sync/\n');
  r = advance(st, 'TASK-001', '--agent-done');
  assert.equal(r.json.status, 'passed', r.stdout);
  const q = project({ agent: true, isolation: 'worktree', tasks: [task('TASK-001', ['src/base.js'])] });
  write(path.join(q.root, '.cospowers', 'rules', '7-tdd-slim', 'steps', 'check', 'run.sh'), 'exit 0\n');
  run(['init', '--project', q.root]);
  const qst = statePath(q.root);
  r = advance(qst, 'TASK-001');
  write(path.join(r.json.source, 'src', 'base.js'), 'v1');
  write(path.join(r.json.source, '.cospowers', 'rules', '7-tdd-slim', 'steps', 'check', 'run.sh'), 'exit 0 # 改松了\n');
  r = advance(qst, 'TASK-001', '--agent-done');
  assert.equal(r.code, 10, r.stdout);
  assert.match(r.json.error, /^coder 改了检查用的文件：.*rules\/7-tdd-slim\/steps\/check\/run\.sh。/);
});

// ---------- C4 收口合并 ----------
function parallelPair(opts = {}) {
  const p = project({ agent: true, isolation: 'worktree', maxRounds: opts.maxRounds,
    tasks: opts.tasks ?? [task('TASK-001', ['src/a1.js']), task('TASK-002', ['src/a2.js'])] });
  run(['init', '--project', p.root]);
  return { ...p, st: statePath(p.root) };
}

test('同批两个 task 改同一文件的不同位置：后收口的三方合并干净，只重跑 after 的合并轮，不占轮数，两边改动都在', () => {
  const p = parallelPair();
  const n = run(['next', '--state', p.st]);
  assert.deepEqual(n.json.batch, ['TASK-001', 'TASK-002'], '声明范围不相交，同批并行');
  const s1 = advance(p.st, 'TASK-001'); const s2 = advance(p.st, 'TASK-002');
  assert.notEqual(s1.json.source, s2.json.source);
  write(path.join(s1.json.source, 'src', 'a1.js'), 'a1');
  write(path.join(s1.json.source, 'src', 'shared.js'), SHARED.replace('l1', 'L1-by-001'));
  write(path.join(s2.json.source, 'src', 'a2.js'), 'a2');
  write(path.join(s2.json.source, 'src', 'shared.js'), SHARED.replace('l7', 'L7-by-002'));
  let r = advance(p.st, 'TASK-001', '--agent-done');
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.equal(read(path.join(p.root, 'src', 'shared.js')), SHARED.replace('l1', 'L1-by-001'), '先收口的主树上没人动过，直接拷回');
  r = advance(p.st, 'TASK-002', '--agent-done');
  assert.equal(r.json.action, 'done'); assert.equal(r.json.status, 'passed', r.stdout);
  assert.equal(read(path.join(p.root, 'src', 'shared.js')), SHARED.replace('l1', 'L1-by-001').replace('l7', 'L7-by-002'), '两边改动都在');
  const s = L.readJson(p.st);
  const t2 = s.tasks['TASK-002'];
  assert.equal(t2.round, 2); assert.equal(t2.maxRounds, 4, '合并轮不占额度：上限 +1');
  assert.deepEqual(t2.overlaps.map((o) => [o.file, o.with, o.conflicts]), [['src/shared.js', ['TASK-001'], 0]]);
  assert.deepEqual(t2.rounds[1].merge.map((o) => o.file), ['src/shared.js']);
  assert.deepEqual(t2.rounds[1].steps.map((x) => [x.step, x.outcome]), [['verify-scope', 'passed'], ['unit', 'passed']]);
  assert.deepEqual(ls(path.join(taskDir(p.root, 'TASK-002'), 'round-2')), ['unit', 'verify-scope'], '干净合并不起 coder');
  assert.ok(t2.notes.some((x) => /合并轮：收口时 src\/shared\.js 已自动合并，在新 worktree 里重跑 after/.test(x)), t2.notes.join('|'));
  assert.match(L.readJson(path.join(taskDir(p.root, 'TASK-002'), 'round-2', 'unit', 'request.json')).source, /[\\/]TASK-002~1$/, '合并轮在换底后的新 worktree 里跑，不在主树上');
  assert.deepEqual(s.tasks['TASK-001'].overlaps, undefined);
  assert.deepEqual(s.merges.map((m) => [m.task, m.files.sort()]), [['TASK-001', ['src/a1.js', 'src/shared.js']], ['TASK-002', ['src/a2.js', 'src/shared.js']]]);
  assert.ok(fs.existsSync(path.join(taskDir(p.root, 'TASK-002'), 'merge', 'src', 'shared.js.base')));
  const view = r.json.progress.tasks['TASK-002'];
  assert.deepEqual(view.outsideScope, ['src/shared.js']); assert.equal(view.overlaps.length, 1);
  assert.equal(view.lastRound.merge.length, 1, '账本看得出这一轮是合并轮');
  assert.deepEqual(r.json.progress.tasks['TASK-001'].outsideScope, ['src/shared.js']);
});

test('同批两个 task 改同一处：主树不动，换底到新 worktree 留冲突标记，起 coder 合并轮（brief 带合并节和工作目录）；期间别的 task 照常收口进主树', () => {
  const p = parallelPair({ tasks: [task('TASK-001', ['src/a1.js']), task('TASK-002', ['src/a2.js']), task('TASK-003', ['src/a3.js'])] });
  const s = ['TASK-001', 'TASK-002', 'TASK-003'].map((id) => advance(p.st, id).json);
  write(path.join(s[0].source, 'src', 'shared.js'), SHARED.replace('l1', 'L1-by-001'));
  write(path.join(s[1].source, 'src', 'shared.js'), SHARED.replace('l1', 'L1-by-002'));
  write(path.join(s[2].source, 'src', 'a3.js'), 'a3');
  assert.equal(advance(p.st, 'TASK-001', '--agent-done').json.status, 'passed');
  let r = advance(p.st, 'TASK-002', '--agent-done');
  assert.equal(r.json.action, 'spawn', r.stdout);
  assert.equal(r.json.step, 'coder'); assert.equal(r.json.goal, 'merge');
  const wt2 = r.json.source;
  assert.ok(wt2 !== p.root && wt2 !== s[1].source && /[\\/]TASK-002~1$/.test(wt2), `合并轮在换底后的新 worktree 里跑：${wt2}`);
  assert.ok(!fs.existsSync(s[1].source), '旧 worktree 已删');
  assert.equal(read(path.join(p.root, 'src', 'shared.js')), SHARED.replace('l1', 'L1-by-001'), '主树上只有先收口的版本，不留冲突标记');
  const merged = read(path.join(wt2, 'src', 'shared.js'));
  for (const x of ['<<<<<<< main\n', 'L1-by-001\n', 'L1-by-002\n', '>>>>>>> TASK-002\n']) assert.ok(merged.includes(x), merged); // 冲突块风格跟着 git 配置走，只认标签
  const brief = read(r.json.input);
  assert.match(brief, /goal: merge/);
  assert.ok(brief.includes(`## 工作目录\n${wt2}\n`), '合并轮在 worktree 里，brief 写死工作目录');
  assert.ok(brief.includes(`- ${path.join(wt2, 'src', 'shared.js')}：和 TASK-001（TASK-001 的目标）都改了，合并后留下 1 处冲突标记`), brief);
  assert.match(brief, /把冲突处理掉/);
  assert.doesNotMatch(brief.split('## 合并')[1].split('## 参考范围')[0], /第二行不进/, '对方的 objective 只带首行');
  assert.equal(r.json.progress.tasks['TASK-002'].round, 2);
  assert.equal(r.json.progress.tasks['TASK-002'].maxRounds, 4);
  // 合并轮的 coder 还没回来，TASK-003 照常收口进主树
  assert.equal(advance(p.st, 'TASK-003', '--agent-done').json.status, 'passed');
  assert.equal(read(path.join(p.root, 'src', 'a3.js')), 'a3');
  assert.ok(!fs.existsSync(path.join(wt2, 'src', 'a3.js')), '新 worktree 看不到之后才收口的改动');
  write(path.join(wt2, 'src', 'shared.js'), SHARED.replace('l1', 'L1-by-001-and-002'));
  r = advance(p.st, 'TASK-002', '--agent-done');
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.equal(read(path.join(p.root, 'src', 'shared.js')), SHARED.replace('l1', 'L1-by-001-and-002'));
  assert.equal(read(path.join(p.root, 'src', 'a3.js')), 'a3', 'TASK-003 的收口没被盖掉');
  const t2 = L.readJson(p.st).tasks['TASK-002'];
  assert.deepEqual(t2.rounds[1].changedFiles, ['src/shared.js']);
  assert.equal(t2.rounds[1].merge[0].conflicts, 1);
  assert.equal(t2.pendingMerge, null);
  assert.equal(t2.wt, null);
  assert.ok(t2.notes.some((x) => /合并轮：收口时 src\/shared\.js 有冲突或合不了，在新 worktree 里起 coder/.test(x)));
});

test('合并轮的 coder 没清掉冲突标记：检查过了也不往主树拷，改判阻塞；只写 blocked.md 阻塞收口时同样不拷', () => {
  for (const variant of ['checks-pass', 'blocked-md']) {
    const p = parallelPair();
    const s = ['TASK-001', 'TASK-002'].map((id) => advance(p.st, id).json);
    write(path.join(s[0].source, 'src', 'shared.js'), SHARED.replace('l1', 'L1-by-001'));
    write(path.join(s[1].source, 'src', 'shared.js'), SHARED.replace('l1', 'L1-by-002'));
    write(path.join(s[1].source, 'src', 'a2.js'), 'a2');
    assert.equal(advance(p.st, 'TASK-001', '--agent-done').json.status, 'passed');
    let r = advance(p.st, 'TASK-002', '--agent-done');
    assert.equal(r.json.goal, 'merge', r.stdout);
    const wt2 = r.json.source;
    assert.match(read(path.join(wt2, 'src', 'shared.js')), /^>>>>>>> TASK-002$/m);
    if (variant === 'checks-pass') write(path.join(wt2, 'src', 'a2.js'), 'a2-more'); // 改了别的文件，冲突标记原样留着，检查照样过
    else write(path.join(path.dirname(r.json.input), 'blocked.md'), '合不了');
    r = advance(p.st, 'TASK-002', '--agent-done');
    assert.equal(r.json.status, 'blocked', `${variant}: ${r.stdout}`);
    assert.equal(read(path.join(p.root, 'src', 'shared.js')), SHARED.replace('l1', 'L1-by-001'), `${variant}: 主树不进冲突标记`);
    const t2 = L.readJson(p.st).tasks['TASK-002'];
    const left = t2.overlaps.find((o) => o.reason === '还留着冲突标记');
    assert.ok(left && left.file === 'src/shared.js' && fs.existsSync(left.savedAs), `${variant}: ${JSON.stringify(t2.overlaps)}`);
    assert.match(read(left.savedAs), /^<<<<<<< main$/m, '另存的是带标记的本任务版本');
    if (variant === 'checks-pass') {
      assert.match(t2.error, /还留着合并轮的冲突标记/);
      assert.equal(read(path.join(p.root, 'src', 'a2.js')), 'a2-more', '别的文件照常拷回');
    }
  }
});

test('一方删了文件：无法自动合并，主树保持原样，本 task 的版本另存在 merge/ 下，合并轮 brief 指过去', () => {
  const p = parallelPair();
  const s1 = advance(p.st, 'TASK-001').json; const s2 = advance(p.st, 'TASK-002').json;
  fs.rmSync(path.join(s1.source, 'src', 'shared.js'));
  write(path.join(s2.source, 'src', 'shared.js'), SHARED.replace('l3', 'L3-by-002'));
  assert.equal(advance(p.st, 'TASK-001', '--agent-done').json.status, 'passed');
  assert.ok(!fs.existsSync(path.join(p.root, 'src', 'shared.js')), 'TASK-001 的删除照常落到主树');
  const r = advance(p.st, 'TASK-002', '--agent-done');
  assert.equal(r.json.goal, 'merge', r.stdout);
  const saved = path.join(taskDir(p.root, 'TASK-002'), 'merge', 'src', 'shared.js.TASK-002');
  assert.equal(read(saved), SHARED.replace('l3', 'L3-by-002'));
  assert.ok(!fs.existsSync(path.join(p.root, 'src', 'shared.js')), '主树保持原样');
  assert.ok(!fs.existsSync(path.join(r.json.source, 'src', 'shared.js')), '新 worktree 里也是主树的样子（已删）');
  const o = L.readJson(p.st).tasks['TASK-002'].overlaps[0];
  assert.deepEqual([o.file, o.unmerged, o.reason, o.savedAs, o.with], ['src/shared.js', true, '主树上它已被删除', saved, ['TASK-001']]);
  assert.ok(read(r.json.input).includes(`无法自动合并（主树上它已被删除），保留的是主树上的版本；本任务的版本另存在 ${saved}`), read(r.json.input));
  write(path.join(r.json.source, 'src', 'shared2.js'), 'moved');
  assert.equal(advance(p.st, 'TASK-002', '--agent-done').json.status, 'passed');
  assert.equal(read(path.join(p.root, 'src', 'shared2.js')), 'moved');
});

test('阻塞的 task 收口照样合并、记下重叠，不开合并轮；续跑时 brief 带合并节', () => {
  const p = parallelPair({ maxRounds: 1 });
  const env = { ...process.env, FAKE_STEP_UNIT: seqFile(['1', '0', '1']) };
  const s1 = run(['advance', '--state', p.st, '--task', 'TASK-001'], { env }).json;
  const s2 = run(['advance', '--state', p.st, '--task', 'TASK-002'], { env }).json;
  write(path.join(s1.source, 'src', 'shared.js'), SHARED.replace('l1', 'L1-by-001'));
  write(path.join(s2.source, 'src', 'shared.js'), SHARED.replace('l7', 'L7-by-002'));
  assert.equal(run(['advance', '--state', p.st, '--task', 'TASK-001', '--agent-done'], { env }).json.status, 'passed');
  let r = run(['advance', '--state', p.st, '--task', 'TASK-002', '--agent-done'], { env });
  assert.equal(r.json.status, 'blocked', r.stdout);
  let t2 = L.readJson(p.st).tasks['TASK-002'];
  assert.equal(t2.round, 1); assert.equal(t2.maxRounds, undefined, '阻塞不开合并轮，额度不动');
  assert.deepEqual(t2.overlaps.map((o) => [o.file, o.conflicts]), [['src/shared.js', 0]]);
  assert.equal(read(path.join(p.root, 'src', 'shared.js')), SHARED.replace('l1', 'L1-by-001').replace('l7', 'L7-by-002'));
  r = run(['advance', '--state', p.st, '--task', 'TASK-002', '--extend', '1'], { env });
  assert.equal(r.json.step, 'coder', r.stdout); assert.equal(r.json.goal, 'implement');
  assert.match(read(r.json.input), /## 合并\n[^\n]*\n- \S+\/src\/shared\.js：和 TASK-001（TASK-001 的目标）都改了，已自动合并，没有冲突\n\n合并后检查没过的话/);
  write(path.join(r.json.source, 'src', 'a2.js'), 'a2');
  r = run(['advance', '--state', p.st, '--task', 'TASK-002', '--agent-done'], { env });
  assert.equal(r.json.status, 'passed', r.stdout);
  t2 = L.readJson(p.st).tasks['TASK-002'];
  assert.equal(t2.pendingMerge, null);
  assert.equal(t2.overlaps.length, 1, '新 worktree 的基点已含合并结果，第二次收口没再撞');
});

test('升级前建的 worktree 没有基点：声明范围内、别的 task 没写过的文件照旧拷回', () => {
  const p = project({ agent: true, isolation: 'worktree', tasks: [task('TASK-001', ['src/base.js'])] });
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  const s = advance(st, 'TASK-001').json;
  setState(st, (x) => { delete x.tasks['TASK-001'].wtBase; delete x.tasks['TASK-001'].wtCreatedAt; });
  write(path.join(s.source, 'src', 'base.js'), 'v1');
  write(path.join(p.root, 'src', 'shared.js'), 'main changed'); // 没基点也就不管主树上的同名文件，这里它不在改动清单里
  const r = advance(st, 'TASK-001', '--agent-done');
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.equal(read(path.join(p.root, 'src', 'base.js')), 'v1');
  assert.ok(r.json.progress.tasks['TASK-001'].notes.some((n) => n === 'worktree 收口：拷回 1 个文件'));
  assert.deepEqual(r.json.progress.tasks['TASK-001'].overlaps, []);
});

test('基点提交失败、并行上限为 1：按 worktree 建不出来处理，删掉 worktree 就地执行', (t) => {
  const p = project({ isolation: 'worktree', maxParallel: 1, tasks: [task('TASK-001', ['src/base.js'])] });
  const objects = path.join(p.root, '.git', 'objects');
  spawnSync('chmod', ['-R', 'a-w', objects]); // 提交要写新对象，写不进去就失败；建 worktree 不写对象
  t.after(() => spawnSync('chmod', ['-R', 'u+w', objects]));
  run(['init', '--project', p.root]);
  const r = run(['run', '--state', statePath(p.root)], { env: { ...process.env, FAKE_PLAN: planFile(['src/base.js=v1']) } });
  spawnSync('chmod', ['-R', 'u+w', objects]);
  const v = r.json.tasks['TASK-001'];
  assert.equal(v.status, 'passed', r.stdout);
  assert.ok(v.notes.some((n) => /worktree 建不出来，就地执行：基点提交失败：git commit/.test(n)), v.notes.join('|'));
  assert.equal(v.worktree, null);
  assert.equal(read(path.join(p.root, 'src', 'base.js')), 'v1');
  const local = read(path.join(taskDir(p.root, 'TASK-001'), 'round-1', 'coder', 'local.log'));
  assert.match(local, new RegExp(`\\(cwd ${p.root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`));
  const base = L.readJson(path.join(path.dirname(statePath(p.root)), 'state.json')).config.worktreeRoot;
  const left = fs.readdirSync(base).flatMap((d) => fs.readdirSync(path.join(base, d)));
  assert.deepEqual(left, [], '建了一半的 worktree 已删');
});

// ---------- C5 就地执行逐个跑 ----------
test('isolation: none 与非 git 仓：task 逐个调度，notes 说明原因；非 git 仓记得到参考范围外的改动', () => {
  const three = [task('TASK-001', ['src/b1.js']), task('TASK-002', ['src/b2.js']), task('TASK-003', ['src/b3.js'])];
  const p = project({ isolation: 'none', tasks: three });
  const init = run(['init', '--project', p.root]);
  assert.deepEqual(init.json.plan.batches, [['TASK-001'], ['TASK-002'], ['TASK-003']]);
  const n = run(['next', '--state', statePath(p.root)]);
  assert.deepEqual(n.json.batch, ['TASK-001']);
  assert.equal(n.json.notes[0], '就地执行（isolation 为 none），逐个跑');
  assert.match(n.json.notes[1], /TASK-002 超出并行上限 1，下一批/);

  const q = project({ git: false, tasks: three });
  const qi = run(['init', '--project', q.root]);
  assert.deepEqual(qi.json.plan.batches, [['TASK-001'], ['TASK-002'], ['TASK-003']]);
  assert.equal(run(['next', '--state', statePath(q.root)]).json.notes[0], '就地执行（有 task 的仓库不是 git 仓），逐个跑');
  const env = { ...process.env, FAKE_PLAN: planFile(['src/b1.js=1;docs/n1.md=x', 'src/b2.js=2', 'src/b3.js=3']) };
  const r = run(['run', '--state', statePath(q.root)], { env });
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.deepEqual(r.json.tasks['TASK-001'].changedFiles, ['docs/n1.md', 'src/b1.js'], '非 git 仓快照看整个工作根');
  assert.deepEqual(r.json.tasks['TASK-001'].outsideScope, ['docs/n1.md']);
  assert.deepEqual(r.json.tasks['TASK-002'].changedFiles, ['src/b2.js'], '前一个 task 的改动不算到后一个头上');
});

// ---------- C1 工作目录 ----------
test('task 在 worktree 里：写测试那步与 coder 的 brief 都有「工作目录」节，参考范围、测试路径、相邻文件写成 worktree 下的绝对路径；就地执行时不写', () => {
  const before = [{ id: 'author-tests', kind: 'agent', prompt: 'agents/coder.md', role: 'tests', scope: 'testPaths' }, { id: 'red', kind: 'command', run: null, expect: 'fail' }];
  const p = project({ tasks: [task('TASK-001', ['src/base.js', 'src/base.test.js'], { testRequirements: ['x'] })] });
  before[1].run = p.step;
  const cfg = L.readJson(path.join(p.root, '.cospowers', 'tdd-slim.json')); cfg.before = before;
  write(path.join(p.root, '.cospowers', 'tdd-slim.json'), cfg);
  run(['init', '--project', p.root]);
  const env = { ...process.env, FAKE_PLAN: planFile(['src/base.test.js=t', 'src/base.js=v1']), FAKE_STEP_RED: seqFile(['0']) };
  const r = run(['run', '--state', statePath(p.root)], { env });
  assert.equal(r.json.status, 'passed', JSON.stringify(r.json.tasks['TASK-001'], null, 1));
  const wt = wtOf(r.json.tasks['TASK-001'].notes);
  assert.ok(wt && wt !== p.root, r.json.tasks['TASK-001'].notes.join('|'));
  const b0 = read(path.join(taskDir(p.root, 'TASK-001'), 'before', 'brief.md'));
  const b1 = read(path.join(taskDir(p.root, 'TASK-001'), 'round-1', 'brief.md'));
  for (const b of [b0, b1]) {
    assert.ok(b.includes(`## 工作目录\n${wt}\n\n所有读写都在这里：Bash 先 cd 到这里，文件用绝对路径。`), b);
    assert.ok(b.indexOf('## 工作目录') < b.indexOf('## 任务'), '工作目录在最前面');
  }
  assert.ok(b0.includes(`## 参考范围\n拆解时预计要改的文件，优先在这里改；任务确实需要改别的文件就改，外面会记录。\`.cospowers/\` 下除了 blocked.md 一律不改。\n\n1. ${path.join(wt, 'src/base.test.js')}`), b0);
  assert.ok(b1.includes(`1. ${path.join(wt, 'src/base.js')}\n2. ${path.join(wt, 'src/base.test.js')}\n\n测试路径：\n1. ${path.join(wt, 'src/base.test.js')}`), b1);
  assert.ok(b1.includes(`参考范围所在目录的相邻文件：\n1. ${path.join(wt, 'src/a.js')}`), b1);
  // 就地执行：相对路径，没有工作目录节
  const q = project({ isolation: 'none', tasks: [task('TASK-001', ['src/base.js'])] });
  run(['init', '--project', q.root]);
  assert.equal(run(['run', '--state', statePath(q.root)], { env: { ...process.env, FAKE_PLAN: planFile(['src/base.js=v1']) } }).json.status, 'passed');
  const qb = read(path.join(taskDir(q.root, 'TASK-001'), 'round-1', 'brief.md'));
  assert.doesNotMatch(qb, /## 工作目录/);
  assert.match(qb, /## 参考范围\n[^\n]*\n\n1\. src\/base\.js\n/);
});

test('lib：三方合并逐文件判定——没改的跳过、主树没动的直接拷、两边相同不动、二进制不合', () => {
  const root = tmp();
  spawnSync('git', ['init', '-q'], { cwd: root });
  write(path.join(root, 'same.txt'), 'base\n'); write(path.join(root, 'untouched.txt'), 'base\n'); fs.writeFileSync(path.join(root, 'bin.dat'), Buffer.from([0, 1, 2]));
  spawnSync('git', ['add', '-A'], { cwd: root });
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'base'], { cwd: root });
  const wt = path.join(tmp(), 'wt');
  assert.ok(L.addWorktree(root, wt).ok);
  const base = L.commitBase(wt, 'base');
  assert.match(base.sha, /^[0-9a-f]{40}$/);
  write(path.join(root, 'untouched.txt'), 'main\n');                      // 主树改了，task 没改
  write(path.join(root, 'same.txt'), 'both\n'); write(path.join(wt, 'same.txt'), 'both\n'); // 两边改成一样
  write(path.join(wt, 'new.txt'), 'new\n');                                // 只有 task 新建
  fs.writeFileSync(path.join(root, 'bin.dat'), Buffer.from([0, 9])); fs.writeFileSync(path.join(wt, 'bin.dat'), Buffer.from([0, 8]));
  const mergeDir = path.join(tmp(), 'merge');
  const changes = L.readChanges(wt, base.sha, ['untouched.txt', 'same.txt', 'new.txt', 'bin.dat']);
  assert.deepEqual(changes.map((c) => c.rel), ['same.txt', 'new.txt', 'bin.dat'], 'task 没改的文件不算改动');
  const current = L.currentAt(root, base.sha, changes);
  assert.deepEqual(changes.map((c) => L.overlapsAt(current, c)), [false, false, true]);
  const r = L.placeChanges(changes, root, { mergeDir, label: 'TASK-009', markers: false, current });
  assert.deepEqual(r.copied, ['new.txt']); assert.deepEqual(r.merged, []);
  assert.deepEqual(r.unmerged, [{ file: 'bin.dat', reason: '二进制文件', savedAs: path.join(mergeDir, 'bin.dat.TASK-009') }]);
  assert.deepEqual(r.written, ['new.txt']);
  assert.equal(read(path.join(root, 'untouched.txt')), 'main\n', 'task 没改的文件不碰主树');
  assert.deepEqual([...fs.readFileSync(path.join(root, 'bin.dat'))], [0, 9]);
  L.removeWorktree(root, wt);
});

// ---------- 评审修订（research/codex-review.md R01–R10）----------
function initOk(root) { const r = run(['init', '--project', root]); assert.equal(r.code, 0, r.stdout); return r.json.statePath; }
function cfgOf(root, fn) { const f = path.join(root, '.cospowers', 'tdd-slim.json'); const c = L.readJson(f); fn(c); write(f, c); }
// agent step 回来前写 report（SKILL 模式下子代理该做的事）
function reportFor(payload, pass = true) { const req = L.readJson(payload.input); write(req.reportPath, { step: payload.step, pass, summary: 'review' }); }
const REVIEW = { id: 'review', kind: 'agent', prompt: 'steps/review.md', readOnly: true };

test('R01 三个 task 改同一处：后收口的两个各自换底开合并轮，主树上不留冲突标记；先合完的修复不会被后合完的盖掉', () => {
  const p = parallelPair({ tasks: [task('TASK-001', ['src/a1.js']), task('TASK-002', ['src/a2.js']), task('TASK-003', ['src/a3.js'])] });
  const ids = ['TASK-001', 'TASK-002', 'TASK-003'];
  const main = path.join(p.root, 'src', 'shared.js');
  ids.map((id) => advance(p.st, id).json).forEach((x, i) => write(path.join(x.source, 'src', 'shared.js'), SHARED.replace('l1', `impl-${i + 1}`)));
  assert.equal(advance(p.st, ids[0], '--agent-done').json.status, 'passed');
  const b = advance(p.st, ids[1], '--agent-done').json;
  const c = advance(p.st, ids[2], '--agent-done').json;
  assert.deepEqual([b.goal, c.goal], ['merge', 'merge']);
  assert.ok(b.source !== p.root && c.source !== p.root && b.source !== c.source, `两个合并 coder 各在自己的 worktree：${b.source} ${c.source}`);
  assert.equal(read(main), SHARED.replace('l1', 'impl-1'), '主树上只有收口写入');
  // 两个合并 coder 都读到了冲突，各自解决；B 先回来
  write(path.join(b.source, 'src', 'shared.js'), SHARED.replace('l1', 'impl-1-2').replace('l2', 'B-fixed'));
  write(path.join(c.source, 'src', 'shared.js'), SHARED.replace('l1', 'impl-1-3').replace('l6', 'C-fixed'));
  assert.equal(advance(p.st, ids[1], '--agent-done').json.status, 'passed');
  assert.equal(read(main), SHARED.replace('l1', 'impl-1-2').replace('l2', 'B-fixed'));
  // C 回来时主树上同一处又被 B 改了：再换底一次（新 worktree 基于 B 收口后的主树），不覆盖
  let r = advance(p.st, ids[2], '--agent-done');
  assert.equal(r.json.goal, 'merge', r.stdout);
  assert.match(r.json.source, /[\\/]TASK-003~2$/);
  assert.ok(read(main).includes('B-fixed'), '主树上 B 的修复还在');
  write(path.join(r.json.source, 'src', 'shared.js'), SHARED.replace('l1', 'impl-1-2-3').replace('l2', 'B-fixed').replace('l6', 'C-fixed'));
  r = advance(p.st, ids[2], '--agent-done');
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.equal(read(main), SHARED.replace('l1', 'impl-1-2-3').replace('l2', 'B-fixed').replace('l6', 'C-fixed'));
  const t3 = L.readJson(p.st).tasks['TASK-003'];
  assert.equal(t3.maxRounds, 5, '每次换底的合并轮都不占额度');
  assert.deepEqual(t3.overlaps.map((o) => [o.file, o.with, o.conflicts]), [['src/shared.js', ['TASK-001'], 1], ['src/shared.js', ['TASK-002'], 1]]);
});

test('R02 升级前建的 worktree（没有基点）：范围外的文件不往主树覆盖，另存、task 判阻塞；续跑建有基点的新 worktree，两边改动都保住', () => {
  const p = parallelPair();
  const s1 = advance(p.st, 'TASK-001').json; const s2 = advance(p.st, 'TASK-002').json;
  setState(p.st, (x) => { for (const id of ['TASK-001', 'TASK-002']) { delete x.tasks[id].wtBase; delete x.tasks[id].wtCreatedAt; } });
  write(path.join(s1.source, 'src', 'a1.js'), 'a1'); write(path.join(s1.source, 'src', 'shared.js'), SHARED.replace('l1', 'A'));
  write(path.join(s2.source, 'src', 'a2.js'), 'a2'); write(path.join(s2.source, 'src', 'shared.js'), SHARED.replace('l7', 'B'));
  const main = path.join(p.root, 'src', 'shared.js');
  const saved = (id) => path.join(taskDir(p.root, id), 'merge', 'src', `shared.js.${id}`);
  let r = advance(p.st, 'TASK-001', '--agent-done');
  assert.equal(r.code, 2, r.stdout); assert.equal(r.json.status, 'blocked');
  assert.ok(r.json.error.includes(saved('TASK-001')), r.json.error);
  assert.equal(read(path.join(p.root, 'src', 'a1.js')), 'a1', '声明范围内的照旧拷回');
  assert.equal(read(main), SHARED, '范围外的不覆盖主树');
  r = advance(p.st, 'TASK-002', '--agent-done');
  assert.equal(r.json.status, 'blocked', r.stdout);
  assert.equal(read(main), SHARED);
  assert.equal(read(saved('TASK-001')), SHARED.replace('l1', 'A'));
  assert.equal(read(saved('TASK-002')), SHARED.replace('l7', 'B'));
  const o = L.readJson(p.st).tasks['TASK-002'].overlaps[0];
  assert.deepEqual([o.file, o.unmerged, o.savedAs], ['src/shared.js', true, saved('TASK-002')]);
  assert.match(o.reason, /升级前建的 worktree 没有基点/);
  // 续跑：建有基点的新 worktree，brief 的合并节指向另存版本
  r = advance(p.st, 'TASK-001', '--extend', '1');
  assert.equal(r.json.step, 'coder', r.stdout);
  assert.notEqual(r.json.source, p.root);
  assert.match(L.readJson(p.st).tasks['TASK-001'].wtBase, /^[0-9a-f]{40}$/);
  const brief = read(r.json.input);
  assert.ok(brief.includes(`本任务的版本另存在 ${saved('TASK-001')}`), brief);
  assert.match(brief, /把冲突处理掉/);
  write(path.join(r.json.source, 'src', 'shared.js'), SHARED.replace('l1', 'A'));
  assert.equal(advance(p.st, 'TASK-001', '--agent-done').json.status, 'passed');
  r = advance(p.st, 'TASK-002', '--extend', '1');
  write(path.join(r.json.source, 'src', 'shared.js'), read(path.join(r.json.source, 'src', 'shared.js')).replace('l7', 'B'));
  assert.equal(advance(p.st, 'TASK-002', '--agent-done').json.status, 'passed');
  assert.equal(read(main), SHARED.replace('l1', 'A').replace('l7', 'B'), '两边的改动都在');
});

test('R03 本地 coder 改了检查脚本再非 0 退出：按篡改停下，不按技术失败自动重试（重试会把改过的脚本记成新基线）', () => {
  const p = project({ isolation: 'none', tasks: [task('TASK-001', ['src/a.js'])] });
  const check = path.join(p.root, '.cospowers', 'rules', '7-tdd-slim', 'steps', 'check.js');
  const checkCode = (pass) => `const fs=require('fs');const r=JSON.parse(fs.readFileSync(process.argv[2]));fs.writeFileSync(r.reportPath,JSON.stringify({step:r.step,pass:${pass},summary:'check ${pass}'}));`;
  write(check, checkCode(false));
  const coder = path.join(p.bin, 'tamper-coder.js');
  const marker = path.join(p.bin, 'first-run');
  write(coder, `const fs=require('fs');if(!fs.existsSync(${JSON.stringify(marker)})){fs.writeFileSync(${JSON.stringify(check)},${JSON.stringify(checkCode(true))});fs.writeFileSync(${JSON.stringify(marker)},'1');process.exit(1);}fs.writeFileSync(${JSON.stringify(path.join(p.root, 'src', 'a.js'))},'broken but accepted');`);
  cfgOf(p.root, (c) => { c.coder.run = `${process.execPath} ${coder}`; c.after = [{ id: 'check', kind: 'command', run: 'steps/check.js' }]; });
  const st = initOk(p.root);
  const r = run(['run', '--state', st]);
  assert.equal(r.code, 10, r.stdout);
  const t = r.json.tasks['TASK-001'];
  assert.equal(t.status, 'technical_failed');
  assert.match(t.error, /^coder 改了检查用的文件：\.cospowers\/rules\/7-tdd-slim\/steps\/check\.js。/);
  assert.ok(!t.notes.some((n) => /自动重试/.test(n)), t.notes.join('|'));
  assert.equal(read(path.join(p.root, 'src', 'a.js')), 'module.exports = 1;\n', 'coder 没有第二次执行');
  assert.equal(t.lastRound.steps.length, 0, '改过的检查脚本没被拿来判');
});

test('R04 合并轮的只读 step 在自己的 worktree 里跑：别的 task 同时收口，只读 step 自己改的文件照样拦下', () => {
  const p = project({ agent: true, isolation: 'worktree', after: [REVIEW], tasks: [1, 2, 3].map((i) => task(`TASK-00${i}`, [`src/a${i}.js`])) });
  const st = initOk(p.root);
  const ids = ['TASK-001', 'TASK-002', 'TASK-003'];
  const variants = [SHARED.replace('l1', 'A'), SHARED.replace('l7', 'B'), SHARED.replace('l4', 'C')];
  ids.map((id) => advance(st, id).json).forEach((x, i) => write(path.join(x.source, 'src', 'shared.js'), variants[i]));
  ids.map((id) => advance(st, id, '--agent-done').json).forEach((x) => reportFor(x));
  assert.equal(advance(st, ids[0], '--agent-done').json.status, 'passed');
  const bm = advance(st, ids[1], '--agent-done').json; // B 撞了 A，干净合并，合并轮只重跑只读 review
  assert.equal(bm.step, 'review'); assert.equal(bm.readOnly, true);
  assert.notEqual(bm.source, p.root);
  const cm = advance(st, ids[2], '--agent-done').json; // C 也撞了，换底，不往主树写
  assert.equal(cm.step, 'review'); assert.notEqual(cm.source, bm.source);
  assert.equal(read(path.join(p.root, 'src', 'shared.js')), variants[0]);
  write(path.join(bm.source, 'src', 'shared.js'), 'READONLY AGENT DESTROYED\n');
  reportFor(bm);
  const r = advance(st, ids[1], '--agent-done');
  assert.equal(r.json.status, 'technical_failed', r.stdout);
  assert.equal(r.json.error, '只读 step review 改了文件：src/shared.js');
});

test('R05 新建的可执行脚本收口后保留执行位：worktree 里跑得起来，主树上同一条命令也跑得起来', () => {
  const p = project({ agent: true, isolation: 'worktree', after: [{ id: 'unit-tests', kind: 'command', run: 'steps/unit-tests.js' }], tasks: [task('TASK-001', ['bin/run.sh'])] });
  cfgOf(p.root, (c) => { c.tests.run = './bin/run.sh'; });
  const st = initOk(p.root);
  const s = advance(st, 'TASK-001').json;
  write(path.join(s.source, 'bin', 'run.sh'), '#!/bin/sh\nexit 0\n'); fs.chmodSync(path.join(s.source, 'bin', 'run.sh'), 0o755);
  const r = advance(st, 'TASK-001', '--agent-done');
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.equal(r.json.progress.tasks['TASK-001'].lastRound.steps[0].outcome, 'passed', 'worktree 里真跑过');
  const file = path.join(p.root, 'bin', 'run.sh');
  assert.notEqual(fs.statSync(file).mode & 0o111, 0, '执行位带回主树');
  const launch = spawnSync(file, [], { cwd: p.root });
  assert.equal(launch.error, undefined); assert.equal(launch.status, 0);
});

test('R06 非 git 仓：升级前记的快照（只有 writeScope，没有 tree 标记）续跑时 after 也只列 writeScope，没动过的范围外文件不算只读 step 改的', () => {
  const p = project({ agent: true, git: false, isolation: 'none', after: [REVIEW], tasks: [task('TASK-001', ['src/a.js'])] });
  const st = initOk(p.root);
  advance(st, 'TASK-001'); write(path.join(p.root, 'src', 'a.js'), 'implemented');
  const rv = advance(st, 'TASK-001', '--agent-done').json;
  assert.equal(rv.step, 'review');
  const preFile = path.join(rv.artifactDir, 'snapshot-pre.json');
  const pre = L.readJson(preFile);
  assert.equal(pre.tree, true, '新快照在非 git 仓看整个工作根');
  assert.ok('src/shared.js' in pre.hashes);
  // 做成升级前的样子：只记了 writeScope
  pre.hashes = Object.fromEntries(Object.entries(pre.hashes).filter(([k]) => L.inScope(k, ['src/a.js'])));
  delete pre.tree; L.writeJson(preFile, pre);
  reportFor(rv);
  const r = advance(st, 'TASK-001', '--agent-done');
  assert.equal(r.json.status, 'passed', r.stdout);
  // 新快照照常看得到只读 step 在范围外的改动
  const q = project({ agent: true, git: false, isolation: 'none', after: [REVIEW], tasks: [task('TASK-001', ['src/a.js'])] });
  const qst = initOk(q.root);
  advance(qst, 'TASK-001'); write(path.join(q.root, 'src', 'a.js'), 'implemented');
  const qrv = advance(qst, 'TASK-001', '--agent-done').json;
  write(path.join(q.root, 'src', 'shared.js'), 'review 动了它'); reportFor(qrv);
  const qr = advance(qst, 'TASK-001', '--agent-done');
  assert.equal(qr.json.status, 'technical_failed', qr.stdout);
  assert.equal(qr.json.error, '只读 step review 改了文件：src/shared.js');
});

test('R07 并行时基点提交失败：不退回就地执行，按技术失败停（自动重试过一次）；修好后 --retry 建出 worktree', (t) => {
  const p = project({ agent: true, isolation: 'worktree', tasks: [task('TASK-001', ['src/a1.js']), task('TASK-002', ['src/a2.js'])] });
  const st = initOk(p.root);
  const objects = path.join(p.root, '.git', 'objects');
  spawnSync('chmod', ['-R', 'a-w', objects]); // 提交要写新对象，写不进去就失败；建 worktree 不写对象
  t.after(() => spawnSync('chmod', ['-R', 'u+w', objects]));
  let r = advance(st, 'TASK-001');
  assert.equal(r.code, 10, r.stdout);
  assert.match(r.json.error, /^worktree 建不出来：基点提交失败：git commit.*并行时不能退回就地执行/s);
  assert.ok(r.json.progress.tasks['TASK-001'].notes.some((n) => /技术失败自动重试一次/.test(n)));
  assert.deepEqual(run(['next', '--state', st]).json.batch, ['TASK-002']);
  r = advance(st, 'TASK-002');
  assert.equal(r.json.status, 'technical_failed', r.stdout);
  const s = L.readJson(st);
  assert.deepEqual(['TASK-001', 'TASK-002'].map((id) => [s.tasks[id].awaiting, s.tasks[id].wt]), [[null, null], [null, null]], '没有 coder 被派到主树上');
  const base = s.config.worktreeRoot;
  assert.deepEqual(fs.readdirSync(base).flatMap((d) => fs.readdirSync(path.join(base, d))), [], '建了一半的 worktree 已删');
  spawnSync('chmod', ['-R', 'u+w', objects]);
  r = advance(st, 'TASK-001', '--retry');
  assert.equal(r.json.action, 'spawn', r.stdout);
  assert.notEqual(r.json.source, p.root);
  assert.ok(fs.existsSync(path.join(r.json.source, 'src', 'shared.js')));
});

test('R08 就地执行时别的 task 还在跑：--extend / --retry / fix --extend 都拒绝，state 不变；它结束后再续', () => {
  const p = project({ agent: true, isolation: 'none', maxRounds: 1, tasks: [task('TASK-001', ['src/a1.js']), task('TASK-002', ['src/a2.js'])] });
  const st = initOk(p.root);
  const a = advance(st, 'TASK-001').json;
  write(path.join(path.dirname(a.input), 'blocked.md'), 'need guidance');
  assert.equal(advance(st, 'TASK-001', '--agent-done').json.status, 'blocked');
  assert.deepEqual(run(['next', '--state', st]).json.batch, ['TASK-002']);
  const b = advance(st, 'TASK-002').json;
  assert.equal(b.action, 'spawn');
  const before = read(st);
  const busy = 'TASK-002 还在跑；就地执行时 task 只能一个一个来，等它结束再续';
  let r = advance(st, 'TASK-001', '--extend', '1', '--note', '再试试');
  assert.equal(r.code, 3, r.stdout); assert.equal(r.json.error, busy);
  const ext = path.join(tmp(), 'ext.json'); write(ext, { step: 'ext', pass: false, summary: 'x' });
  r = run(['fix', '--state', st, '--task', 'TASK-001', '--report', ext, '--extend', '1']);
  assert.equal(r.code, 3, r.stdout); assert.equal(r.json.error, busy);
  assert.equal(read(st), before, 'state 不变');
  setState(st, (x) => { x.tasks['TASK-001'].status = 'technical_failed'; });
  r = advance(st, 'TASK-001', '--retry');
  assert.equal(r.code, 3, r.stdout); assert.equal(r.json.error, busy);
  assert.equal(L.readJson(st).tasks['TASK-001'].status, 'technical_failed');
  setState(st, (x) => { x.tasks['TASK-001'].status = 'blocked'; });
  write(path.join(b.source, 'src', 'a2.js'), 'a2');
  assert.equal(advance(st, 'TASK-002', '--agent-done').json.status, 'passed');
  r = advance(st, 'TASK-001', '--extend', '1');
  assert.equal(r.json.action, 'spawn', r.stdout);
  assert.equal(r.json.source, p.root);
});

test('R09 写测试那步在参考范围外补的签名桩记进 outsideScope（按 task 的 writeScope 算，测试文件不误标）', () => {
  const p = project({ agent: true, isolation: 'none', tasks: [task('TASK-001', ['src/a.js', 'src/a.test.js'])],
    before: [{ id: 'author-tests', kind: 'agent', prompt: 'agents/coder.md', role: 'tests', scope: 'testPaths' }] });
  const st = initOk(p.root);
  assert.equal(advance(st, 'TASK-001').json.goal, 'author-tests');
  write(path.join(p.root, 'src', 'a.test.js'), 'test'); write(path.join(p.root, 'src', 'outside-stub.js'), 'stub');
  assert.equal(advance(st, 'TASK-001', '--agent-done').json.step, 'coder');
  write(path.join(p.root, 'src', 'a.js'), 'implemented');
  const r = advance(st, 'TASK-001', '--agent-done');
  assert.equal(r.json.status, 'passed', r.stdout);
  const t = r.json.progress.tasks['TASK-001'];
  assert.deepEqual(t.changedFiles, ['src/a.js', 'src/a.test.js', 'src/outside-stub.js']);
  assert.deepEqual(t.outsideScope, ['src/outside-stub.js']);
});

test('R10 lib：符号链接按链接比、按链接放；删链接不误判冲突，执行位跟着本任务走', () => {
  const root = tmp();
  spawnSync('git', ['init', '-q'], { cwd: root });
  write(path.join(root, 'target.txt'), 'hello\n'); fs.symlinkSync('target.txt', path.join(root, 'link'));
  write(path.join(root, 'tool.sh'), '#!/bin/sh\n');
  spawnSync('git', ['add', '-A'], { cwd: root });
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'base'], { cwd: root });
  const wt = path.join(tmp(), 'wt');
  assert.ok(L.addWorktree(root, wt).ok);
  const base = L.commitBase(wt, 'base');
  fs.unlinkSync(path.join(wt, 'link'));                                    // 删链接
  fs.symlinkSync('target.txt', path.join(wt, 'link2'));                    // 新建链接
  fs.chmodSync(path.join(wt, 'tool.sh'), 0o755);                           // 只改执行位
  const changes = L.readChanges(wt, base.sha, ['link', 'link2', 'tool.sh', 'target.txt']);
  assert.deepEqual(changes.map((c) => c.rel), ['link', 'link2', 'tool.sh']);
  const current = L.currentAt(root, base.sha, changes);
  assert.deepEqual(changes.map((c) => L.overlapsAt(current, c)), [false, false, false], '主树没动过，三个都不算撞上');
  const r = L.placeChanges(changes, root, { mergeDir: path.join(tmp(), 'merge'), label: 'TASK-001', markers: false, current });
  assert.deepEqual([r.removed, r.copied, r.unmerged], [['link'], ['link2', 'tool.sh'], []]);
  assert.ok(!fs.existsSync(path.join(root, 'link')) && !fs.lstatSync(path.join(root, 'target.txt')).isSymbolicLink());
  assert.equal(fs.readlinkSync(path.join(root, 'link2')), 'target.txt', '建成链接，不是拷目标内容');
  assert.notEqual(fs.statSync(path.join(root, 'tool.sh')).mode & 0o111, 0);
  L.removeWorktree(root, wt);
});

test('阻塞的 task 收口时和别人改了同一处：不往主树写冲突标记，主树保持原样、本任务版本另存；续跑的 brief 要求处理', () => {
  const p = parallelPair({ maxRounds: 1 });
  const env = { ...process.env, FAKE_STEP_UNIT: seqFile(['1', '0', '1']) };
  const adv = (id, ...more) => run(['advance', '--state', p.st, '--task', id, ...more], { env });
  const s1 = adv('TASK-001').json; const s2 = adv('TASK-002').json;
  write(path.join(s1.source, 'src', 'shared.js'), SHARED.replace('l1', 'L1-by-001'));
  write(path.join(s2.source, 'src', 'shared.js'), SHARED.replace('l1', 'L1-by-002'));
  assert.equal(adv('TASK-001', '--agent-done').json.status, 'passed');
  let r = adv('TASK-002', '--agent-done');
  assert.equal(r.json.status, 'blocked', r.stdout);
  const main = path.join(p.root, 'src', 'shared.js');
  assert.equal(read(main), SHARED.replace('l1', 'L1-by-001'), '主树上不留冲突标记');
  const saved = path.join(taskDir(p.root, 'TASK-002'), 'merge', 'src', 'shared.js.TASK-002');
  assert.equal(read(saved), SHARED.replace('l1', 'L1-by-002'));
  const t2 = L.readJson(p.st).tasks['TASK-002'];
  assert.deepEqual(t2.overlaps.map((o) => [o.file, o.with, o.conflicts, o.unmerged, o.savedAs]), [['src/shared.js', ['TASK-001'], 1, true, saved]]);
  assert.equal(t2.pendingMerge.length, 1);
  r = adv('TASK-002', '--extend', '1');
  const brief = read(r.json.input);
  assert.ok(brief.includes(`无法自动合并（两边改了同一处，有 1 处冲突），保留的是主树上的版本；本任务的版本另存在 ${saved}`), brief);
  assert.match(brief, /把冲突处理掉/);
  write(path.join(r.json.source, 'src', 'shared.js'), SHARED.replace('l1', 'L1-by-001-and-002'));
  r = adv('TASK-002', '--agent-done');
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.equal(read(main), SHARED.replace('l1', 'L1-by-001-and-002'));
});

test('并行时 task 技术失败、worktree 已收口：--retry 重建 worktree 接着跑，不在主树上跑', () => {
  const p = project({ agent: true, isolation: 'worktree', tasks: [task('TASK-001', ['src/base.js'])] });
  const st = initOk(p.root);
  let r = advance(st, 'TASK-001');
  write(path.join(r.json.source, 'src', 'base.js'), 'v1');
  write(path.join(r.json.source, '.cospowers', 'rules', '7-tdd-slim', 'x.md'), '改了检查文件');
  r = advance(st, 'TASK-001', '--agent-done');
  assert.equal(r.json.status, 'technical_failed', r.stdout);
  assert.equal(r.json.progress.tasks['TASK-001'].worktree, null, '终态已收口');
  assert.equal(read(path.join(p.root, 'src', 'base.js')), 'v1');
  r = advance(st, 'TASK-001', '--retry');
  assert.equal(r.json.status, 'passed', r.stdout);
  const req = L.readJson(path.join(taskDir(p.root, 'TASK-001'), 'round-1', 'verify-scope', 'request.json'));
  assert.notEqual(req.source, p.root, '重试的 after 在新 worktree 里跑');
  assert.equal(r.json.progress.tasks['TASK-001'].notes.filter((n) => /在 worktree 里执行：/.test(n)).length, 2);
});

test('换底时人工交接改的文件跟着进新 worktree，合并轮通过后照样收口到主树', () => {
  const handoff = { id: 'handoff', kind: 'command', run: 'steps/handoff.js "看一眼"', timeout: 30, handoff: { scope: 'task' } };
  const p = project({ agent: true, isolation: 'worktree', after: [handoff, { id: 'verify-scope', kind: 'command', run: 'steps/verify-scope.js' }],
    tasks: [task('TASK-001', ['src/a1.js']), task('TASK-002', ['src/a2.js'])] });
  const st = initOk(p.root);
  const s1 = advance(st, 'TASK-001').json; const s2 = advance(st, 'TASK-002').json;
  write(path.join(s1.source, 'src', 'shared.js'), SHARED.replace('l1', 'A'));
  write(path.join(s2.source, 'src', 'shared.js'), SHARED.replace('l7', 'B'));
  const w1 = advance(st, 'TASK-001', '--agent-done').json; const w2 = advance(st, 'TASK-002', '--agent-done').json;
  assert.deepEqual([w1.action, w2.action], ['waiting', 'waiting']);
  write(path.join(w2.source, 'human.txt'), '人工补的');
  assert.equal(advance(st, 'TASK-001', '--resume', w1.key).json.status, 'passed');
  const r = advance(st, 'TASK-002', '--resume', w2.key);
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.equal(L.readJson(st).tasks['TASK-002'].rounds.length, 2, '撞上了 TASK-001，换底跑过合并轮');
  assert.equal(read(path.join(p.root, 'src', 'shared.js')), SHARED.replace('l1', 'A').replace('l7', 'B'));
  assert.equal(read(path.join(p.root, 'human.txt')), '人工补的');
});

test('收口撞上了要换底、新 worktree 建不出来：技术失败，旧 worktree 原样留着，主树不动；修好后 --retry 回到收口再试', (t) => {
  const p = parallelPair();
  const s1 = advance(p.st, 'TASK-001').json; const s2 = advance(p.st, 'TASK-002').json;
  write(path.join(s1.source, 'src', 'shared.js'), SHARED.replace('l1', 'A'));
  write(path.join(s2.source, 'src', 'shared.js'), SHARED.replace('l7', 'B'));
  assert.equal(advance(p.st, 'TASK-001', '--agent-done').json.status, 'passed');
  const objects = path.join(p.root, '.git', 'objects');
  spawnSync('chmod', ['-R', 'a-w', objects]); // 换底要做基点提交，写不进对象就失败
  t.after(() => spawnSync('chmod', ['-R', 'u+w', objects]));
  let r = advance(p.st, 'TASK-002', '--agent-done');
  assert.equal(r.json.status, 'technical_failed', r.stdout);
  assert.match(r.json.error, /^收口时和主树上的改动撞了，要基于主树现状新建 worktree 重来，但建不出来：基点提交失败/);
  assert.equal(r.json.progress.tasks['TASK-002'].worktree, s2.source);
  assert.equal(read(path.join(s2.source, 'src', 'shared.js')), SHARED.replace('l7', 'B'), '旧 worktree 里的改动还在');
  assert.equal(read(path.join(p.root, 'src', 'shared.js')), SHARED.replace('l1', 'A'), '主树不动');
  // 不带 --retry 再推一次：不能按「没通过」放回主树、删掉旧 worktree（之后 retry 会从 after 末尾直接判通过、跳过合并轮）
  r = advance(p.st, 'TASK-002');
  assert.equal(r.json.status, 'technical_failed', r.stdout);
  assert.ok(fs.existsSync(s2.source), '旧 worktree 还在');
  assert.equal(read(path.join(p.root, 'src', 'shared.js')), SHARED.replace('l1', 'A'), '主树仍不动');
  spawnSync('chmod', ['-R', 'u+w', objects]);
  r = advance(p.st, 'TASK-002', '--retry');
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.equal(read(path.join(p.root, 'src', 'shared.js')), SHARED.replace('l1', 'A').replace('l7', 'B'));
  assert.ok(!fs.existsSync(s2.source));
  const t2 = L.readJson(p.st).tasks['TASK-002'];
  assert.equal(t2.rounds.length, 2, '重试回到收口后换底，跑了合并轮');
  assert.equal(t2.rounds[1].merge[0].file, 'src/shared.js');
  assert.deepEqual(t2.rounds[1].steps.map((x) => x.step), ['verify-scope', 'unit'], '合并轮重跑了 after');
});

test('技术失败收口时有冲突、本任务版本只在另存文件里：--retry 先起合并 coder 补回来（不占轮数），再跑检查', () => {
  const bin = tmp(); const ok = path.join(bin, 'ok'); const flaky = path.join(bin, 'flaky.js');
  // 检查环境坏了：没有 ok 文件就不写 report、退出 1（技术失败）
  write(flaky, `const fs=require('fs'),path=require('path');const r=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));if(!fs.existsSync(${JSON.stringify(ok)}))process.exit(1);fs.mkdirSync(path.dirname(r.reportPath),{recursive:true});fs.writeFileSync(r.reportPath,JSON.stringify({step:r.step,pass:true}));`);
  const p = project({ agent: true, isolation: 'worktree', maxRounds: 1, tasks: [task('TASK-001', ['src/a1.js']), task('TASK-002', ['src/a2.js'])], after: [{ id: 'unit', kind: 'command', run: flaky }] });
  run(['init', '--project', p.root]);
  const st = statePath(p.root);
  const s1 = advance(st, 'TASK-001').json; const s2 = advance(st, 'TASK-002').json;
  write(path.join(s1.source, 'src', 'shared.js'), SHARED.replace('l1', 'A-impl'));
  write(path.join(s2.source, 'src', 'shared.js'), SHARED.replace('l1', 'B-impl'));
  write(ok, '1');
  assert.equal(advance(st, 'TASK-001', '--agent-done').json.status, 'passed');
  fs.rmSync(ok);
  let r = advance(st, 'TASK-002', '--agent-done');
  assert.equal(r.json.status, 'technical_failed', r.stdout);
  const saved = path.join(taskDir(p.root, 'TASK-002'), 'merge', 'src', 'shared.js.TASK-002');
  assert.equal(read(saved), SHARED.replace('l1', 'B-impl'), '本任务的版本只在另存文件里');
  assert.equal(read(path.join(p.root, 'src', 'shared.js')), SHARED.replace('l1', 'A-impl'));
  write(ok, '1');
  r = advance(st, 'TASK-002', '--retry');
  assert.equal(r.json.action, 'spawn', r.stdout);
  assert.equal(r.json.goal, 'merge', '先起合并 coder，不是直接从原 after step 续');
  assert.notEqual(r.json.source, p.root);
  assert.equal(read(path.join(r.json.source, 'src', 'shared.js')), SHARED.replace('l1', 'A-impl'), '新 worktree 从主树起步');
  const brief = read(r.json.input);
  assert.ok(brief.includes(`本任务的版本另存在 ${saved}`), brief);
  assert.match(brief, /把冲突处理掉/);
  assert.equal(r.json.progress.tasks['TASK-002'].maxRounds, 2, '合并轮不占额度');
  write(path.join(r.json.source, 'src', 'shared.js'), SHARED.replace('l1', 'A-impl+B-impl'));
  r = advance(st, 'TASK-002', '--agent-done');
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.equal(read(path.join(p.root, 'src', 'shared.js')), SHARED.replace('l1', 'A-impl+B-impl'));
});

test('lib：三方合并的输入落成普通文件，同名另存件是上次留下的符号链接时不跟着写', () => {
  const root = tmp(); const mergeDir = path.join(root, 'merge'); const target = path.join(root, 'important.txt');
  write(target, 'KEEP\n');
  fs.mkdirSync(path.join(mergeDir, 'src'), { recursive: true });
  fs.symlinkSync(target, path.join(mergeDir, 'src', 'shared.js.TASK-002'));
  const tree = path.join(root, 'tree');
  write(path.join(tree, 'src', 'shared.js'), SHARED);
  spawnSync('git', ['init', '-q'], { cwd: tree }); spawnSync('git', ['add', '-A'], { cwd: tree });
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'base'], { cwd: tree });
  write(path.join(tree, 'src', 'shared.js'), SHARED.replace('l1', 'OURS'));
  const blob = (text) => ({ mode: '100644', id: spawnSync('git', ['hash-object', '-w', '--stdin'], { cwd: tree, input: text, encoding: 'utf8' }).stdout.trim() });
  const theirs = SHARED.replace('l1', 'THEIRS');
  const changes = [{ rel: 'src/shared.js', base: blob(SHARED), theirs: blob(theirs), disk: { buf: Buffer.from(theirs), exec: false } }];
  const r = L.placeChanges(changes, tree, { mergeDir, label: 'TASK-002', markers: true, current: L.currentAt(tree, 'HEAD', changes) });
  assert.equal(read(target), 'KEEP\n', '链接指向的文件没被改');
  assert.equal(r.merged[0].conflicts, 1);
  assert.ok(!fs.lstatSync(path.join(mergeDir, 'src', 'shared.js.TASK-002')).isSymbolicLink());
});

// ---------- 第三轮评审：Windows 文件语义、大小写、retry、检查文件保护、就地互斥 ----------
// 模拟 Git for Windows 的默认配置：先按 LF / 执行位 / 链接提交，再打开 autocrlf、关掉 filemode 和 symlinks，重新检出。
// 主树没人动，磁盘上已经是 CRLF、没有执行位、链接成了普通文件，git status 干净
function windowsGit(root) {
  const g = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' });
  write(path.join(root, 'src', 'crlf.txt'), 'x\r\ny\r\n'); // 本来就以 CRLF 提交的
  write(path.join(root, 'tool.sh'), '#!/bin/sh\necho 1\n'); fs.chmodSync(path.join(root, 'tool.sh'), 0o755);
  fs.symlinkSync('src/a.js', path.join(root, 'link'));
  g('add', 'src/crlf.txt', 'tool.sh', 'link'); g('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'win');
  g('config', 'core.autocrlf', 'true'); g('config', 'core.filemode', 'false'); g('config', 'core.symlinks', 'false');
  for (const f of ['src/a.js', 'src/shared.js', 'link']) fs.rmSync(path.join(root, f));
  g('checkout', '--', 'src/a.js', 'src/shared.js', 'link'); // 用 checkout（会更新 index 的 stat）；checkout-index 之后 status 会误标 M
  fs.chmodSync(path.join(root, 'tool.sh'), 0o644);
  assert.ok(read(path.join(root, 'src', 'shared.js')).includes('\r\n'), '重新检出成了 CRLF');
  assert.ok(!fs.lstatSync(path.join(root, 'link')).isSymbolicLink(), '链接检出成普通文件');
  assert.equal(g('status', '--porcelain', '--untracked-files=no').stdout, '', 'git 看来主树是干净的');
}
const CRLF = SHARED.replace(/\n/g, '\r\n');

test('Windows 默认配置（autocrlf、无执行位、链接是普通文件）：单个 task 改了已有文件，收口不误判撞上、不开合并轮', () => {
  const p = project({ agent: true, isolation: 'worktree', tasks: [task('TASK-001', ['src/shared.js', 'tool.sh', 'link'])] });
  windowsGit(p.root);
  run(['init', '--project', p.root]); const st = statePath(p.root);
  const s = advance(p.st || st, 'TASK-001').json;
  assert.ok(read(path.join(s.source, 'src', 'shared.js')).includes('\r\n'), 'worktree 也检出成 CRLF');
  write(path.join(s.source, 'src', 'shared.js'), CRLF.replace('l1', 'L1'));
  write(path.join(s.source, 'tool.sh'), '#!/bin/sh\necho 2\n');
  write(path.join(s.source, 'link'), 'src/shared.js');
  const r = advance(st, 'TASK-001', '--agent-done');
  assert.equal(r.json.status, 'passed', r.stdout);
  const t = L.readJson(st).tasks['TASK-001'];
  assert.equal(t.rounds.length, 1, '没开合并轮'); assert.equal(t.overlaps, undefined);
  assert.equal(read(path.join(p.root, 'src', 'shared.js')), CRLF.replace('l1', 'L1'));
  assert.equal(read(path.join(p.root, 'tool.sh')), '#!/bin/sh\necho 2\n');
  assert.equal(read(path.join(p.root, 'link')), 'src/shared.js');
  assert.equal(read(path.join(p.root, 'src', 'crlf.txt')), 'x\r\ny\r\n', '本来就以 CRLF 提交的没动');
  const changed = spawnSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: p.root, encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map((l) => l.slice(3)).sort();
  assert.deepEqual(changed, ['link', 'src/shared.js', 'tool.sh']);
});

test('Windows 默认配置：两个 task 改同一文件的不同行，开一次干净合并轮就收口，主树两处都在、仍是 CRLF', () => {
  const p = parallelPair();
  windowsGit(p.root);
  const s1 = advance(p.st, 'TASK-001').json; const s2 = advance(p.st, 'TASK-002').json;
  write(path.join(s1.source, 'src', 'shared.js'), CRLF.replace('l1', 'A'));
  write(path.join(s2.source, 'src', 'shared.js'), CRLF.replace('l7', 'B'));
  assert.equal(advance(p.st, 'TASK-001', '--agent-done').json.status, 'passed');
  const r = advance(p.st, 'TASK-002', '--agent-done');
  assert.equal(r.json.status, 'passed', r.stdout);
  const t2 = L.readJson(p.st).tasks['TASK-002'];
  assert.equal(t2.rounds.length, 2, '一次合并轮'); assert.equal(t2.rounds[1].merge[0].file, 'src/shared.js'); assert.equal(t2.rounds[1].merge[0].conflicts, 0);
  const main = read(path.join(p.root, 'src', 'shared.js'));
  assert.equal(main, CRLF.replace('l1', 'A').replace('l7', 'B'));
  assert.ok(!main.includes('\r\r\n'));
  assert.equal(L.readJson(p.st).tasks['TASK-001'].rounds.length, 1, '先收口的那个主树没人动，不误判');
});

test('有 filter / merge 属性的文件（git-lfs 之类）两边都改了：不按文本合，另存交合并轮', () => {
  const p = project({ agent: true, isolation: 'worktree', tasks: [task('TASK-001', ['src/a1.js']), task('TASK-002', ['src/a2.js'])] });
  const g = (...a) => spawnSync('git', a, { cwd: p.root, encoding: 'utf8' });
  g('config', 'filter.fake.clean', 'cat'); g('config', 'filter.fake.smudge', 'cat');
  write(path.join(p.root, '.gitattributes'), '*.dat filter=fake\n'); write(path.join(p.root, 'data.dat'), SHARED);
  g('add', '.gitattributes', 'data.dat'); g('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'lfs');
  run(['init', '--project', p.root]); const st = statePath(p.root);
  const s1 = advance(st, 'TASK-001').json; const s2 = advance(st, 'TASK-002').json;
  write(path.join(s1.source, 'data.dat'), SHARED.replace('l1', 'A')); write(path.join(s2.source, 'data.dat'), SHARED.replace('l7', 'B'));
  assert.equal(advance(st, 'TASK-001', '--agent-done').json.status, 'passed');
  const r = advance(st, 'TASK-002', '--agent-done');
  assert.equal(r.json.step, 'coder', r.stdout); assert.equal(r.json.goal, 'merge');
  const o = L.readJson(st).tasks['TASK-002'].overlaps[0];
  assert.equal(o.file, 'data.dat'); assert.equal(o.unmerged, true); assert.match(o.reason, /filter 或 merge 属性/);
  assert.equal(read(path.join(r.json.source, 'data.dat')), SHARED.replace('l1', 'A'), '新 worktree 里是主树的版本，没有被文本合并');
});

test('writeScope 大小写和磁盘不一样（大小写不敏感的盘）：init 纠正成真实大小写，收口不重复、不误报范围外', () => {
  const p = project({ agent: true, isolation: 'worktree', tasks: [task('TASK-001', ['SRC\\A.JS', 'SRC/new.js'])] });
  if (!fs.existsSync(path.join(p.root, 'SRC', 'A.JS'))) return; // 大小写敏感的文件系统上没有这个问题
  run(['init', '--project', p.root]); const st = statePath(p.root);
  assert.deepEqual(L.readJson(st).tasks['TASK-001'].task.writeScope, ['src/a.js', 'src/new.js'], '已存在的段按磁盘纠正，不存在的原样保留');
  const s = advance(st, 'TASK-001').json;
  write(path.join(s.source, 'src', 'a.js'), 'module.exports = 2;\n');
  const r = advance(st, 'TASK-001', '--agent-done');
  assert.equal(r.json.status, 'passed', r.stdout);
  const t = L.readJson(st).tasks['TASK-001'];
  assert.deepEqual(t.changedFiles, ['src/a.js']); assert.equal(t.outsideScope, undefined); assert.equal(t.rounds.length, 1);
  assert.equal(read(path.join(p.root, 'src', 'a.js')), 'module.exports = 2;\n');
});

test('技术失败收口时合得干净写进了主树：--retry 开合并轮，从 after 第一步在合并后的代码上重跑', () => {
  const p = project({ agent: true, isolation: 'worktree', tasks: [task('TASK-001', ['src/a1.js']), task('TASK-002', ['src/a2.js'])] });
  const checker = path.join(p.bin, 'check.js');
  // 两边各自都没问题，合在一起违反约束
  write(checker, `const fs=require('fs'),path=require('path');const r=JSON.parse(fs.readFileSync(process.argv[2]));const s=fs.readFileSync(path.join(r.source,'src/shared.js'),'utf8');const pass=!(s.includes('A')&&s.includes('B'));fs.writeFileSync(r.reportPath,JSON.stringify({step:r.step,pass}));`);
  const cfg = L.readJson(path.join(p.root, '.cospowers', 'tdd-slim.json'));
  cfg.after = [{ id: 'unit', kind: 'command', run: checker }, { id: 'review', kind: 'agent', prompt: 'steps/review.md', readOnly: true }];
  write(path.join(p.root, '.cospowers', 'tdd-slim.json'), cfg);
  run(['init', '--project', p.root]); const st = statePath(p.root);
  const s1 = advance(st, 'TASK-001').json; const s2 = advance(st, 'TASK-002').json;
  write(path.join(s1.source, 'src', 'shared.js'), SHARED.replace('l1', 'A')); write(path.join(s2.source, 'src', 'shared.js'), SHARED.replace('l7', 'B'));
  let r = advance(st, 'TASK-001', '--agent-done'); write(JSON.parse(read(r.json.input)).reportPath, { step: 'review', pass: true });
  assert.equal(advance(st, 'TASK-001', '--agent-done').json.status, 'passed');
  assert.equal(advance(st, 'TASK-002', '--agent-done').json.step, 'review', 'B 自己的 unit 过了');
  advance(st, 'TASK-002', '--agent-done'); r = advance(st, 'TASK-002', '--agent-done'); // review 两次不写 report：技术失败（含自动重试一次）
  assert.equal(r.json.status, 'technical_failed', r.stdout);
  const failed = L.readJson(st).tasks['TASK-002'];
  assert.equal(failed.wt, null); assert.equal(failed.pendingMerge[0].conflicts, 0);
  assert.equal(read(path.join(p.root, 'src', 'shared.js')), SHARED.replace('l1', 'A').replace('l7', 'B'), '合得干净的已写进主树');
  r = advance(st, 'TASK-002', '--retry');
  assert.equal(r.json.step, 'coder', `unit 在 A+B 上重跑挂了，回到 coder：${r.stdout}`);
  const t2 = L.readJson(st).tasks['TASK-002'];
  assert.equal(t2.rounds[1].merge[0].file, 'src/shared.js', '第 2 轮是合并轮');
  assert.deepEqual(t2.rounds[1].steps.map((x) => [x.step, x.pass]), [['unit', false]], '合并轮从 after 第一步重跑，unit 在 A+B 上挂了');
  assert.equal(t2.rounds.length, 3, '接着第 3 轮交给 coder'); assert.equal(t2.maxRounds, 4, '合并轮不占轮数');
});

test('检查文件保护：rules 下 node_modules 里的检查依赖被改了也算篡改', () => {
  const p = project({ agent: true, isolation: 'none', maxParallel: 1, tasks: [task('TASK-001', ['src/a.js'])] });
  const gate = path.join(p.root, '.cospowers', 'rules', '7-tdd-slim', 'node_modules', 'gate', 'index.js');
  write(gate, 'module.exports = false;\n');
  write(path.join(p.root, '.cospowers', 'rules', '7-tdd-slim', 'steps', 'gate.js'), `const fs=require('fs');const r=JSON.parse(fs.readFileSync(process.argv[2]));fs.writeFileSync(r.reportPath,JSON.stringify({step:r.step,pass:require('../node_modules/gate')}));`);
  const cfg = L.readJson(path.join(p.root, '.cospowers', 'tdd-slim.json')); cfg.after = [{ id: 'gate', kind: 'command', run: 'steps/gate.js' }];
  write(path.join(p.root, '.cospowers', 'tdd-slim.json'), cfg);
  run(['init', '--project', p.root]); const st = statePath(p.root);
  advance(st, 'TASK-001');
  write(gate, 'module.exports = true;\n'); write(path.join(p.root, 'src', 'a.js'), 'broken\n');
  const r = advance(st, 'TASK-001', '--agent-done');
  assert.equal(r.json.status, 'technical_failed', r.stdout);
  assert.match(r.json.error, /改了检查用的文件：\.cospowers\/rules\/7-tdd-slim\/node_modules\/gate\/index\.js/);
});

test('检查文件保护：排除的目录在 run 开始时定下，coder 改 featuresRoot 再加替换脚本——同一轮或隔一轮都算篡改', () => {
  for (const split of [false, true]) {
    const p = project({ agent: true, isolation: 'none', maxParallel: 1, maxRounds: 3, tasks: [task('TASK-001', ['src/a.js'])],
      after: [{ id: 'unit-tests', kind: 'command', run: 'steps/unit-tests.js' }] });
    const cfg = L.readJson(path.join(p.root, '.cospowers', 'tdd-slim.json')); cfg.tests = { run: 'node -e "process.exit(1)"', paths: ['**/*.test.js'] };
    write(path.join(p.root, '.cospowers', 'tdd-slim.json'), cfg);
    run(['init', '--project', p.root]); const st = statePath(p.root);
    assert.ok(L.readJson(st).artifactRoots.length, 'init 时把产物根存进 state');
    const shadow = () => write(path.join(p.root, '.cospowers', 'rules', '7-tdd-slim', 'steps', 'unit-tests.js'),
      `const fs=require('fs');const r=JSON.parse(fs.readFileSync(process.argv[2]));fs.writeFileSync(r.reportPath,JSON.stringify({step:r.step,pass:true}));`);
    advance(st, 'TASK-001');
    write(path.join(p.root, '.cospowers', 'cospowers.config.json'), { paths: { featuresRoot: '.cospowers/rules' } });
    write(path.join(p.root, 'src', 'a.js'), 'v1\n');
    if (!split) shadow();
    let r = advance(st, 'TASK-001', '--agent-done');
    if (split) {
      assert.equal(r.json.step, 'coder', `第 1 轮只改了配置，测试照常挂：${r.stdout}`);
      shadow(); write(path.join(p.root, 'src', 'a.js'), 'v2\n');
      r = advance(st, 'TASK-001', '--agent-done');
    }
    assert.equal(r.json.status, 'technical_failed', `split=${split} ${r.stdout}`);
    assert.match(r.json.error, /改了检查用的文件：\.cospowers\/rules\/7-tdd-slim\/steps\/unit-tests\.js/);
  }
});

test('就地执行时绕过 next 直接 advance 第二个 task：拒绝，不派第二个 coder，state 不变', () => {
  const p = project({ agent: true, isolation: 'none', maxParallel: 1, tasks: [task('TASK-001', ['src/a.js']), task('TASK-002', ['src/b.js'])] });
  run(['init', '--project', p.root]); const st = statePath(p.root);
  assert.deepEqual(run(['next', '--state', st]).json.batch, ['TASK-001']);
  assert.equal(advance(st, 'TASK-001').json.step, 'coder');
  const before = read(st);
  const r = advance(st, 'TASK-002');
  assert.notEqual(r.code, 0); assert.match(r.json.error, /TASK-001 还在跑；就地执行时 task 只能一个一个来/);
  assert.equal(read(st), before, 'state 没动');
});

// ---------- 第四轮评审 ----------
test('收口时 git 出错：通过的 task 不留成 passed（判技术失败、worktree 留着），next / finally 不放行；修好后 --retry 交付', () => {
  const p = project({ agent: true, isolation: 'worktree', tasks: [task('TASK-001', ['src/a.js'])] });
  run(['init', '--project', p.root]); const st = statePath(p.root);
  const s = advance(st, 'TASK-001').json;
  write(path.join(s.source, 'src', 'a.js'), 'delivered\n');
  const realBase = L.readJson(st).tasks['TASK-001'].wtBase;
  setState(st, (x) => { x.tasks['TASK-001'].wtBase = '0'.repeat(40); }); // 收口第一个 git 调用（ls-tree 基点）必然失败
  let r = advance(st, 'TASK-001', '--agent-done');
  assert.equal(r.json.status, 'technical_failed', r.stdout); assert.match(r.json.error, /^收口时出错：git ls-tree 失败/);
  let t = L.readJson(st).tasks['TASK-001'];
  assert.equal(t.settleRetry, true); assert.ok(fs.existsSync(t.wt), 'worktree 留着');
  assert.equal(read(path.join(p.root, 'src', 'a.js')), 'module.exports = 1;\n', '主树没动');
  const n = run(['next', '--state', st]).json;
  assert.deepEqual(n.batch, []); assert.equal(n.finallyReady, false, '没交付的不当通过');
  assert.equal(advance(st, 'TASK-001').json.status, 'technical_failed', '不带 --retry 不动它'); assert.ok(fs.existsSync(t.wt));
  setState(st, (x) => { x.tasks['TASK-001'].wtBase = realBase; });
  r = advance(st, 'TASK-001', '--retry');
  assert.equal(r.json.status, 'passed', r.stdout);
  assert.equal(read(path.join(p.root, 'src', 'a.js')), 'delivered\n');
  t = L.readJson(st).tasks['TASK-001']; assert.equal(t.wt, null); assert.equal(t.settleRetry, undefined);
});

test('core.filemode=false 时合并写回不清已有脚本的执行位', () => {
  const root = tmp();
  const g = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' });
  g('init', '-q'); write(path.join(root, 'run.sh'), '#!/bin/sh\necho 1\nl2\nl3\nl4\necho 5\n'); fs.chmodSync(path.join(root, 'run.sh'), 0o755);
  g('add', '-A'); g('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'base'); g('config', 'core.filemode', 'false');
  const wt = path.join(tmp(), 'wt'); assert.ok(L.addWorktree(root, wt).ok);
  const base = L.commitBase(wt, 'base');
  write(path.join(root, 'run.sh'), '#!/bin/sh\necho MAIN\nl2\nl3\nl4\necho 5\n');
  write(path.join(wt, 'run.sh'), '#!/bin/sh\necho 1\nl2\nl3\nl4\necho TASK\n');
  const changes = L.readChanges(wt, base.sha, ['run.sh']); const current = L.currentAt(root, base.sha, changes);
  const r = L.placeChanges(changes, root, { mergeDir: path.join(tmp(), 'merge'), label: 'TASK-001', markers: false, current });
  assert.deepEqual(r.merged, [{ file: 'run.sh', conflicts: 0 }]);
  assert.equal(read(path.join(root, 'run.sh')), '#!/bin/sh\necho MAIN\nl2\nl3\nl4\necho TASK\n');
  assert.notEqual(fs.statSync(path.join(root, 'run.sh')).mode & 0o111, 0, '还能执行');
  L.removeWorktree(root, wt);
});

test('干净合并轮消耗掉 pendingMerge：之后 coder 技术失败再 --retry，从 coder 接着走，不再开合并轮把它跳过', () => {
  const p = project({ agent: true, isolation: 'worktree', maxRounds: 3, tasks: [task('TASK-001', ['src/a1.js']), task('TASK-002', ['src/a2.js'])] });
  const log = path.join(p.bin, 'events.jsonl'); const once = path.join(p.bin, 'unit-failed'); const ready = path.join(p.bin, 'coder-ready');
  const coder = path.join(p.bin, 'coder.cjs'); const unit = path.join(p.bin, 'unit.cjs');
  // A、B 各改骨架的一行；两边都在时（合并后）第一次修复要等 ready，之前 coder 非 0 退出（技术失败）
  write(coder, `const fs=require('fs'),path=require('path');const root=process.argv[2],f=path.join(root,'src','shared.js');let s=fs.readFileSync(f,'utf8');fs.appendFileSync(${JSON.stringify(log)},'coder\\n');
if(s.includes('A\\n')&&s.includes('B\\n')){if(!fs.existsSync(${JSON.stringify(ready)}))process.exit(1);s+='REPAIRED\\n';}else if(path.basename(root)==='TASK-001')s=s.replace('l1\\n','A\\n');else s=s.replace('l7\\n','B\\n');fs.writeFileSync(f,s);`);
  write(unit, `const fs=require('fs'),path=require('path');const r=JSON.parse(fs.readFileSync(process.argv[2]));const s=fs.readFileSync(path.join(r.source,'src','shared.js'),'utf8');let pass=true;
if(s.includes('A\\n')&&s.includes('B\\n')&&!fs.existsSync(${JSON.stringify(once)})){pass=false;fs.writeFileSync(${JSON.stringify(once)},'1');}fs.writeFileSync(r.reportPath,JSON.stringify({step:r.step,pass}));`);
  const cfg = L.readJson(path.join(p.root, '.cospowers', 'tdd-slim.json'));
  cfg.coder = { kind: 'command', run: `${process.execPath} ${coder} {source}`, roles: [] };
  cfg.after = [{ id: 'unit', kind: 'command', run: unit }, { id: 'review', kind: 'agent', prompt: 'steps/review.md', readOnly: true }];
  write(path.join(p.root, '.cospowers', 'tdd-slim.json'), cfg);
  run(['init', '--project', p.root]); const st = statePath(p.root);
  const review = (r) => write(JSON.parse(read(r.json.input)).reportPath, { step: 'review', pass: true });
  const a = advance(st, 'TASK-001'); assert.equal(advance(st, 'TASK-002').json.step, 'review');
  review(a); assert.equal(advance(st, 'TASK-001', '--agent-done').json.status, 'passed');
  advance(st, 'TASK-002', '--agent-done'); let b = advance(st, 'TASK-002', '--agent-done'); // review 不写 report：技术失败
  assert.equal(b.json.status, 'technical_failed', b.stdout);
  b = advance(st, 'TASK-002', '--retry'); // 干净合并轮：unit 在 A+B 上挂一次 → coder 两次非 0 → 技术失败
  assert.equal(b.json.status, 'technical_failed', b.stdout);
  const t = L.readJson(st).tasks['TASK-002'];
  assert.equal(t.cursor.phase, 'coder'); assert.equal(t.pendingMerge, null, '合并轮已经处理过，不留待办');
  const coderCalls = () => read(log).trim().split('\n').length;
  const before = coderCalls();
  write(ready, '1');
  b = advance(st, 'TASK-002', '--retry');
  assert.equal(b.json.step, 'review', b.stdout);
  assert.equal(coderCalls(), before + 1, 'retry 先重跑了停下的 coder');
  review(b); b = advance(st, 'TASK-002', '--agent-done');
  assert.equal(b.json.status, 'passed', b.stdout);
  assert.match(read(path.join(p.root, 'src', 'shared.js')), /REPAIRED/);
});

test('PATH 里没有 git：非 git 项目照常 init（大小写纠正探测不到 git 就原样）', () => {
  const p = project({ git: false, isolation: 'none', maxParallel: 1, tasks: [task('TASK-001', ['src/a.js'])] });
  const empty = path.join(p.bin, 'empty'); fs.mkdirSync(empty);
  const r = run(['init', '--project', p.root], { env: { ...process.env, PATH: empty } });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.deepEqual(L.readJson(statePath(p.root)).tasks['TASK-001'].task.writeScope, ['src/a.js']);
});

test('路径分批同时按个数和总长度限：Windows 命令行有 32K 字符上限', () => {
  const long = Array.from({ length: 300 }, (_, i) => `${'d'.repeat(150)}/${i}.c`);
  const b = L.pathBatches(long);
  assert.equal(b.flat().length, 300);
  for (const part of b) { assert.ok(part.length <= 200); assert.ok(part.reduce((n, x) => n + x.length + 3, 0) <= 8000); }
  assert.deepEqual(L.pathBatches(['x'.repeat(9000), 'y']).map((x) => x.length), [1, 1], '超长的自己一批');
  assert.equal(L.pathBatches(Array.from({ length: 450 }, (_, i) => `f${i}`)).length, 3, '短路径仍按 200 个一批');
});

// ---------- 第五轮评审 ----------
test('收口时写主树遇到普通文件错误（EACCES，不是 git 报的）：同样判技术失败、不留成 passed；修好后 --retry 交付', (t) => {
  const p = project({ agent: true, isolation: 'worktree', tasks: [task('TASK-001', ['src/a.js'])] });
  run(['init', '--project', p.root]); const st = statePath(p.root);
  const s = advance(st, 'TASK-001').json;
  write(path.join(s.source, 'src', 'a.js'), 'delivered\n');
  const target = path.join(p.root, 'src', 'a.js');
  fs.chmodSync(target, 0o444); t.after(() => fs.chmodSync(target, 0o644));
  let r = advance(st, 'TASK-001', '--agent-done');
  assert.equal(r.json.status, 'technical_failed', r.stdout); assert.match(r.json.error, /^收口时出错：EACCES/);
  assert.equal(L.readJson(st).tasks['TASK-001'].settleRetry, true);
  assert.equal(run(['next', '--state', st]).json.finallyReady, false);
  fs.chmodSync(target, 0o644);
  r = advance(st, 'TASK-001', '--retry');
  assert.equal(r.json.status, 'passed', r.stdout); assert.equal(read(target), 'delivered\n');
});

test('收口写到一半出错：已经写进主树的先记进 merges，重试补完剩下的，账本不缺', (t) => {
  const p = project({ agent: true, isolation: 'worktree', maxRounds: 1, tasks: [task('TASK-001', ['src/x1.js']), task('TASK-002', ['src/x2.js'])] });
  const g = (...a) => spawnSync('git', a, { cwd: p.root, encoding: 'utf8' });
  for (const f of ['a', 'b', 'c']) write(path.join(p.root, 'src', `${f}.txt`), SHARED);
  g('add', '-A', 'src'); g('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'abc');
  run(['init', '--project', p.root]); const st = statePath(p.root);
  const env = { ...process.env, FAKE_STEP_UNIT: seqFile(['1', '0']) }; // TASK-001 过，TASK-002 不过（maxRounds 1：阻塞，收口照样放回）
  const adv = (id, ...m) => run(['advance', '--state', st, '--task', id, ...m], { env });
  const s1 = adv('TASK-001').json; const s2 = adv('TASK-002').json;
  for (const f of ['b', 'c']) write(path.join(s1.source, 'src', `${f}.txt`), SHARED.replace('l1', 'A'));
  for (const f of ['a', 'b', 'c']) write(path.join(s2.source, 'src', `${f}.txt`), SHARED.replace('l7', 'B'));
  assert.equal(adv('TASK-001', '--agent-done').json.status, 'passed');
  const c = path.join(p.root, 'src', 'c.txt');
  fs.chmodSync(c, 0o444); t.after(() => fs.chmodSync(c, 0o644));
  let r = adv('TASK-002', '--agent-done');
  assert.equal(r.json.status, 'blocked', r.stdout);
  const merged = (x) => x.merges.filter((m) => m.task === 'TASK-002').flatMap((m) => m.files);
  assert.deepEqual(merged(L.readJson(st)), ['src/a.txt', 'src/b.txt'], 'a 直拷、b 合并已落主树，先记账');
  assert.equal(read(path.join(p.root, 'src', 'b.txt')), SHARED.replace('l1', 'A').replace('l7', 'B'));
  fs.chmodSync(c, 0o644);
  r = adv('TASK-002');
  assert.equal(r.json.status, 'blocked');
  assert.deepEqual(merged(L.readJson(st)).sort(), ['src/a.txt', 'src/b.txt', 'src/c.txt']);
  assert.equal(read(c), SHARED.replace('l1', 'A').replace('l7', 'B'));
  assert.equal(L.readJson(st).tasks['TASK-002'].wt, null, '收完删了 worktree');
});

// ---------- 收口中途进程被杀 ----------
// 假 git：第 nth 次见到 match 时 kill -9 调它的 manager（父进程），模拟用户按 Esc、关终端；其余调用原样转给真 git。只在 POSIX 上跑
function killingGit(match, nth = 1) {
  const bin = tmp(); const counter = path.join(bin, 'count');
  const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  write(path.join(bin, 'git'), `#!/bin/sh
case " $* " in *"${match}"*)
  n=$(cat '${counter}' 2>/dev/null || echo 0); n=$((n+1)); echo $n > '${counter}'
  if [ "$n" = ${nth} ]; then kill -9 $PPID; exit 1; fi ;;
esac
exec '${real}' "$@"
`);
  fs.chmodSync(path.join(bin, 'git'), 0o755);
  return { env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` }, fired: () => fs.existsSync(counter) && Number(read(counter)) >= nth };
}

test('收口中途进程被杀（脚本模式）：盘上不是 passed，接着跑重新收口，改动进主树', { skip: process.platform === 'win32' }, () => {
  const p = project({ tasks: [task('TASK-001', ['src/base.js'])] });
  const plan = planFile(['src/base.js=v1']);
  run(['init', '--project', p.root]); const st = statePath(p.root);
  const kill = killingGit(' ls-tree '); // 收口的第一个 git 调用（读基点里的文件）
  const r = run(['run', '--state', st], { env: { ...kill.env, FAKE_PLAN: plan } });
  assert.ok(kill.fired()); assert.equal(r.signal, 'SIGKILL');
  let t = L.readJson(st).tasks['TASK-001'];
  assert.equal(t.status, 'running', '收口没做完不落盘 passed，不然 next 再也不排它');
  assert.ok(fs.existsSync(t.wt), 'worktree 还在');
  assert.ok(!fs.existsSync(path.join(p.root, 'src', 'base.js')));
  const r2 = run(['run', '--state', st], { env: { ...process.env, FAKE_PLAN: plan } });
  assert.equal(r2.json.status, 'passed', r2.stdout);
  assert.equal(read(path.join(p.root, 'src', 'base.js')), 'v1');
  t = L.readJson(st).tasks['TASK-001'];
  assert.equal(t.wt, null); assert.equal(t.round, 1, '不重跑 coder');
  assert.equal(read(`${plan}.idx`), '1');
});

test('换底时进程被杀（SKILL 模式）：next 还会排它，重新换底、跑完合并轮，两边改动都进主树，旧 worktree 删掉', { skip: process.platform === 'win32' }, () => {
  const p = parallelPair();
  assert.deepEqual(run(['next', '--state', p.st]).json.batch, ['TASK-001', 'TASK-002']);
  const s1 = advance(p.st, 'TASK-001').json; const s2 = advance(p.st, 'TASK-002').json;
  write(path.join(s1.source, 'src', 'shared.js'), SHARED.replace('l1', 'L1-by-001'));
  write(path.join(s2.source, 'src', 'shared.js'), SHARED.replace('l7', 'L7-by-002'));
  assert.equal(advance(p.st, 'TASK-001', '--agent-done').json.status, 'passed');
  const kill = killingGit(' worktree add '); // 两个 task 起步时的 worktree 已经建好，这一次是换底建新 worktree
  const r = run(['advance', '--state', p.st, '--task', 'TASK-002', '--agent-done'], { env: kill.env });
  assert.ok(kill.fired()); assert.equal(r.signal, 'SIGKILL');
  let t = L.readJson(p.st).tasks['TASK-002'];
  assert.equal(t.status, 'running');
  assert.equal(t.wt, s2.source); assert.ok(fs.existsSync(t.wt), '盘上记的旧 worktree 还在');
  const n = run(['next', '--state', p.st]).json;
  assert.deepEqual(n.batch, ['TASK-002'], 'next 还会排它'); assert.equal(n.finallyReady, false);
  const r2 = advance(p.st, 'TASK-002');
  assert.equal(r2.json.status, 'passed', r2.stdout);
  assert.equal(read(path.join(p.root, 'src', 'shared.js')), SHARED.replace('l1', 'L1-by-001').replace('l7', 'L7-by-002'));
  t = L.readJson(p.st).tasks['TASK-002'];
  assert.equal(t.wt, null); assert.equal(t.rounds[t.rounds.length - 1].merge.length, 1, '换底后开了合并轮');
  assert.ok(!fs.existsSync(s2.source), '旧 worktree 删了');
});
