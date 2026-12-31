'use strict';
// 业务代码在 git submodule 里的项目：根仓的 git 只把子仓记成一个 gitlink 条目，看不到子仓里的文件。
// 这组用例钉住 tdd-slim 在这种仓库上的改动检测、越界围栏、worktree 隔离与人工交接。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const MANAGER = path.join(__dirname, '..', 'scripts', 'manager.js');
const L = require('../scripts/lib');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'tdd-slim-sub-')); }
function write(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof text === 'string' ? text : `${JSON.stringify(text, null, 2)}\n`); }
function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'protocol.file.allow=always', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
}
function run(args, opts = {}) {
  const r = spawnSync(process.execPath, [MANAGER, ...args], { encoding: 'utf8', ...opts });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* 留给断言看 stdout */ }
  return { code: r.status, json, stdout: r.stdout, stderr: r.stderr };
}

// 假 coder：FAKE_PLAN 每行一次调用，<相对路径>=<内容>，多个用 ; 分隔
function fakeCoder(dir) {
  const file = path.join(dir, 'fake-coder.js');
  write(file, `
const fs = require('fs'); const path = require('path');
const source = process.argv[3];
const planFile = process.env.FAKE_PLAN; const lines = fs.readFileSync(planFile, 'utf8').split('\\n');
const idx = Number(fs.existsSync(planFile + '.idx') ? fs.readFileSync(planFile + '.idx', 'utf8') : '0');
fs.writeFileSync(planFile + '.idx', String(idx + 1));
for (const item of (lines[idx] || '').split(';').filter(Boolean)) {
  const [rel, content] = item.split('=');
  const target = path.join(source, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content || '');
}
`);
  return file;
}

// 根仓只有 README，业务代码在 submodule svc/ 里（svc/lib/base.js 已提交）
function superproject({ tasks, after, isolation, worktreeRoot, finallySteps, finallyMaxRounds }) {
  const bin = tmp();
  const coder = fakeCoder(bin);
  const sub = tmp();
  git(sub, 'init', '-q');
  write(path.join(sub, 'lib', 'base.js'), 'module.exports = 1;\n');
  git(sub, 'add', '-A'); git(sub, 'commit', '-q', '-m', 'svc base');
  const root = tmp();
  git(root, 'init', '-q');
  write(path.join(root, 'README.md'), '# root\n');
  git(root, 'add', '-A'); git(root, 'commit', '-q', '-m', 'root base');
  git(root, 'submodule', 'add', '-q', sub, 'svc');
  git(root, 'commit', '-q', '-m', 'add svc');
  write(path.join(root, '.cospowers', 'tdd-slim.json'), {
    coder: { kind: 'command', run: `${process.execPath} ${coder} {brief} {source}`, roles: ['lazy'] },
    before: [],
    after: after ?? [{ id: 'verify-scope', kind: 'command', run: 'steps/verify-scope.js' }],
    finally: finallySteps ?? [], maxRounds: 1, finallyMaxRounds: finallyMaxRounds ?? 1, maxParallel: 3,
    isolation, worktreeRoot: worktreeRoot ?? tmp(),
  });
  write(path.join(root, '.cospowers', 'docs', '5-task-decompose', 'output', 'run-1', 'tasks.json'), { protocolVersion: '3.0', immutable: true, tasks });
  return { root };
}
function planFile(lines) { const f = path.join(tmp(), 'plan.txt'); write(f, lines.join('\n')); return f; }
function statePath(root) { return path.join(root, '.cospowers', 'docs', '6-tdd-slim', 'output', 'run-1', 'state.json'); }
function task(repository, writeScope) { return { id: 'TASK-001', objective: 'svc', outputs: [], dependencies: [], repository, writeScope }; }
function runAll(root, plan) {
  const env = { ...process.env, FAKE_PLAN: planFile(plan) };
  const init = run(['init', '--project', root]);
  assert.equal(init.code, 0, init.stdout + init.stderr);
  return run(['run', '--state', statePath(root)], { env });
}
const hasFile = (rel) => ({ id: 'has-base', kind: 'command', run: `steps/sh.js "test -f ${rel}"` });

test('submodule：repository 指向子仓、就地执行 → 改动路径相对子仓，围栏通过', () => {
  const p = superproject({ tasks: [task('svc', ['lib/x.js'])], isolation: 'none' });
  const r = runAll(p.root, ['lib/x.js=in-svc']);
  const t = r.json.tasks['TASK-001'];
  assert.equal(t.status, 'passed', JSON.stringify(t));
  assert.deepEqual(t.changedFiles, ['lib/x.js']);
  assert.equal(fs.readFileSync(path.join(p.root, 'svc', 'lib', 'x.js'), 'utf8'), 'in-svc');
});

test('submodule：repository 指向子仓、worktree 隔离 → worktree 里有子仓原有代码，改动拷回子仓', () => {
  const p = superproject({ tasks: [task('svc', ['lib/x.js'])], isolation: 'worktree',
    after: [{ id: 'verify-scope', kind: 'command', run: 'steps/verify-scope.js' }, hasFile('lib/base.js')] });
  const r = runAll(p.root, ['lib/x.js=in-svc']);
  const t = r.json.tasks['TASK-001'];
  assert.equal(t.status, 'passed', JSON.stringify(t));
  assert.equal(fs.readFileSync(path.join(p.root, 'svc', 'lib', 'x.js'), 'utf8'), 'in-svc');
});

test('submodule：task 都指向子仓，finally 失败起 FIX（FIX 固定在项目根跑）→ 修复改动按文件算，FIX 通过', () => {
  const marker = path.join(tmp(), 'once');
  const p = superproject({ tasks: [task('svc', ['lib/x.js'])], isolation: 'none', finallyMaxRounds: 2,
    finallySteps: [{ id: 'accept', kind: 'command', run: `steps/sh.js "if [ -f ${marker} ]; then exit 0; else touch ${marker}; exit 1; fi"` }] });
  const r = runAll(p.root, ['lib/x.js=v1', 'svc/lib/x.js=fixed']);
  const fix = Object.entries(r.json.tasks).find(([id]) => id.startsWith('FIX-'));
  assert.ok(fix, `应起 FIX：${r.stdout}`);
  assert.deepEqual(fix[1].changedFiles, ['svc/lib/x.js']);
  assert.equal(r.json.status, 'passed', JSON.stringify(r.json.finally ?? r.json));
});

test('submodule：repository 为 .、writeScope 写子仓内路径、就地执行 → 改动按文件算，子仓目录不当越界', () => {
  const p = superproject({ tasks: [task('.', ['svc/lib/x.js'])], isolation: 'none' });
  const r = runAll(p.root, ['svc/lib/x.js=v1']);
  const t = r.json.tasks['TASK-001'];
  assert.deepEqual(t.changedFiles, ['svc/lib/x.js']);
  assert.equal(t.status, 'passed', JSON.stringify(t));
});

test('submodule：repository 为 .、要求 worktree 隔离 → git worktree 检不出子仓，就地执行，coder 看得到子仓代码', () => {
  const p = superproject({ tasks: [task('.', ['svc/lib/x.js'])], isolation: 'worktree',
    after: [hasFile('svc/lib/base.js')] });
  const r = runAll(p.root, ['svc/lib/x.js=v1']);
  const t = r.json.tasks['TASK-001'];
  assert.equal(t.status, 'passed', JSON.stringify(t));
  assert.equal(t.worktree, null);
  assert.ok(t.notes.some((n) => n.includes('子仓')), JSON.stringify(t.notes));
  assert.equal(fs.readFileSync(path.join(p.root, 'svc', 'lib', 'x.js'), 'utf8'), 'v1');
});

test('submodule：嵌套子仓（svc 里还有 deep）→ 改动按最里层的文件算', () => {
  const p = superproject({ tasks: [task('.', ['.'])], isolation: 'none' });
  const deep = tmp();
  git(deep, 'init', '-q');
  write(path.join(deep, 'd.js'), 'module.exports = 0;\n');
  git(deep, 'add', '-A'); git(deep, 'commit', '-q', '-m', 'deep base');
  const svc = path.join(p.root, 'svc');
  git(svc, 'submodule', 'add', '-q', deep, 'deep');
  git(svc, 'commit', '-q', '-m', 'add deep');
  git(p.root, 'add', 'svc'); git(p.root, 'commit', '-q', '-m', 'bump svc');
  const r = runAll(p.root, ['svc/deep/d.js=changed']);
  const t = r.json.tasks['TASK-001'];
  assert.deepEqual(t.changedFiles, ['svc/deep/d.js']);
  assert.equal(t.status, 'passed', JSON.stringify(t));
});

test('submodule：子仓没初始化（克隆后没 submodule update）→ 不报错，worktree 照常用，子仓目录不算改动', () => {
  const origin = superproject({ tasks: [task('.', ['lib/y.js'])], isolation: 'worktree' });
  const root = path.join(tmp(), 'clone');
  git(path.dirname(root), 'clone', '-q', origin.root, root);
  assert.ok(!fs.existsSync(path.join(root, 'svc', '.git')), '克隆后子仓应未初始化');
  for (const rel of ['.cospowers/tdd-slim.json', '.cospowers/docs/5-task-decompose/output/run-1/tasks.json']) {
    write(path.join(root, rel), fs.readFileSync(path.join(origin.root, rel), 'utf8'));
  }
  assert.equal(L.hasSubrepos(root), false);
  const r = runAll(root, ['lib/y.js=v1']);
  const t = r.json.tasks['TASK-001'];
  assert.equal(t.status, 'passed', JSON.stringify(t));
  assert.deepEqual(t.changedFiles, ['lib/y.js']);
  assert.ok(t.notes.some((n) => n.includes('在 worktree 里执行')), JSON.stringify(t.notes));
});

test('submodule：writeScope 为 .（整仓）→ 子仓内新增文件算进改动', () => {
  const p = superproject({ tasks: [task('.', ['.'])], isolation: 'none' });
  const r = runAll(p.root, ['svc/lib/x.js=v1']);
  const t = r.json.tasks['TASK-001'];
  assert.deepEqual(t.changedFiles, ['svc/lib/x.js']);
  assert.equal(t.status, 'passed', JSON.stringify(t));
});

test('submodule：writeScope 为 .、子仓开跑前已有未提交改动 → coder 的改动仍查得到，原有改动不算它的', () => {
  const p = superproject({ tasks: [task('.', ['.'])], isolation: 'none' });
  write(path.join(p.root, 'svc', 'lib', 'base.js'), 'module.exports = 2; // 用户本地没提交的改动\n');
  const r = runAll(p.root, ['svc/lib/x.js=v1']);
  const t = r.json.tasks['TASK-001'];
  assert.deepEqual(t.changedFiles, ['svc/lib/x.js']);
  assert.equal(t.status, 'passed', JSON.stringify(t));
});

test('submodule：人工交接期间改了子仓里的文件 → 放行后记进 humanChangedFiles', () => {
  const p = superproject({ tasks: [task('.', ['svc/lib/x.js'])], isolation: 'none',
    after: [{ id: 'handoff', kind: 'command', run: 'steps/handoff.js "检查改动后继续"', timeout: 30 },
      { id: 'verify-scope', kind: 'command', run: 'steps/verify-scope.js' }] });
  const paused = runAll(p.root, ['svc/lib/x.js=v1']);
  assert.equal(paused.json.status, 'waiting', paused.stdout);
  write(path.join(p.root, 'svc', 'lib', 'base.js'), 'module.exports = 3; // 人工改的\n');
  const env = { ...process.env, FAKE_PLAN: planFile(['']) };
  run(['advance', '--state', statePath(p.root), '--task', 'TASK-001', '--resume', 'handoff'], { env });
  // 只看交接记录本身：coder 改动的判定由上面的用例管，这里不受它影响
  const handoff = Object.values(L.readJson(statePath(p.root)).handoffs)[0];
  assert.ok(handoff.releasedAt, JSON.stringify(handoff));
  assert.deepEqual(handoff.changedFiles, ['svc/lib/base.js']);
});
