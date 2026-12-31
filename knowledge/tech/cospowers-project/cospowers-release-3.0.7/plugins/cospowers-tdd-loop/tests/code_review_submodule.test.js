'use strict';

// 业务代码在 git submodule 里的仓库：根仓的 git 只把子仓记成一行 gitlink，看不到子仓里的文件。
// 这组用例钉住代码审查范围（review_scope）和源码身份（source_identity）进子仓的行为。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { reviewScope } = require('../skills/cos-code-review/scripts/review_scope');
const { sourceIdentity } = require('../skills/cos-code-review/scripts/source_identity');

const REVIEW_SCOPE = path.join(__dirname, '..', 'skills', 'cos-code-review', 'scripts', 'review_scope.js');

// 夹具的提交身份和 file 协议放行走环境变量，接在已有的 GIT_CONFIG_* 后面，不碰全局 git 配置；
// 外面传进来的 GIT_CONFIG_*（比如模拟 Git for Windows 默认配置）对夹具和被测脚本都生效。
const FIXTURE_ENV = (() => {
  const env = { ...process.env };
  let count = Number(env.GIT_CONFIG_COUNT || 0);
  for (const [key, value] of [['user.email', 't@t'], ['user.name', 't'], ['protocol.file.allow', 'always']]) {
    env[`GIT_CONFIG_KEY_${count}`] = key;
    env[`GIT_CONFIG_VALUE_${count}`] = value;
    count += 1;
  }
  env.GIT_CONFIG_COUNT = String(count);
  return env;
})();

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'cos-submodule-')); }
function write(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: FIXTURE_ENV });
  assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}
function repo(files) {
  const dir = tmp();
  git(dir, 'init', '-q');
  for (const [relative, text] of Object.entries(files)) write(path.join(dir, relative), text);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
  return dir;
}
// 根仓只有文档和一个入口文件，业务代码在子仓 svc 里；nested 时 svc 里还有子仓 deep
function superproject({ nested = false } = {}) {
  const svc = repo({ 'a.go': 'package svc\n', 'pkg/util.go': 'package pkg\n' });
  if (nested) {
    git(svc, 'submodule', 'add', '-q', repo({ 'd.go': 'package deep\n' }), 'deep');
    git(svc, 'commit', '-q', '-m', 'deep');
  }
  const root = repo({ 'README.md': '# root\n', 'cmd/main.go': 'package main\n' });
  git(root, 'submodule', 'add', '-q', svc, 'svc');
  git(root, 'submodule', 'update', '--init', '--recursive', '-q');
  git(root, 'commit', '-q', '-m', 'svc');
  return root;
}
const at = (root, ...parts) => path.join(root, ...parts);

// ---------- review_scope ----------

test('submodule：根仓只改文档、子仓里改代码（issue #4）→ 子仓里的代码进增量范围', () => {
  const root = superproject();
  write(at(root, 'README.md'), '# root v2\n');
  write(at(root, 'svc', 'a.go'), 'package svc // changed\n');
  write(at(root, 'svc', 'api', 'user.proto'), 'syntax = "proto3";\n');
  const scope = reviewScope(root);
  // .proto 不在审查白名单，那是 issue 的另一条根因，这里只钉子仓进得去
  assert.deepEqual(scope.included, ['svc/a.go']);
  assert.deepEqual(scope.deleted, []);
});

test('submodule：子仓里只有新文件（根仓 git diff 为空）→ 新文件进增量范围', () => {
  const root = superproject();
  write(at(root, 'svc', 'pkg', 'new.go'), 'package pkg\n');
  assert.equal(git(root, 'diff', '--name-only'), '');
  assert.deepEqual(reviewScope(root).included, ['svc/pkg/new.go']);
});

test('submodule：子仓里删了文件 → 进 deleted', () => {
  const root = superproject();
  fs.rmSync(at(root, 'svc', 'pkg', 'util.go'));
  const scope = reviewScope(root);
  assert.deepEqual(scope.included, []);
  assert.deepEqual(scope.deleted, ['svc/pkg/util.go']);
});

test('submodule：子仓里暂存了的改动 → 进增量范围', () => {
  const root = superproject();
  write(at(root, 'svc', 'a.go'), 'package svc // staged\n');
  git(at(root, 'svc'), 'add', 'a.go');
  assert.deepEqual(reviewScope(root).included, ['svc/a.go']);
});

test('submodule：嵌套子仓里只有新文件（根仓和中间那层 git diff 都为空）→ 按最里层的文件算', () => {
  const root = superproject({ nested: true });
  write(at(root, 'svc', 'deep', 'new.go'), 'package deep\n');
  assert.equal(git(root, 'diff', '--name-only'), '');
  assert.equal(git(at(root, 'svc'), 'diff', '--name-only'), '');
  assert.deepEqual(reviewScope(root).included, ['svc/deep/new.go']);
});

test('submodule：子仓没初始化（克隆后没 submodule update）→ 不报错，也不把根仓再查一遍', () => {
  const root = superproject();
  git(root, 'submodule', 'deinit', '-q', '-f', 'svc');
  assert.deepEqual(fs.readdirSync(at(root, 'svc')), []);
  write(at(root, 'new.go'), 'package main\n');
  fs.rmSync(at(root, 'cmd', 'main.go'));
  const scope = reviewScope(root);
  // 对空目录跑 git -C 会落回根仓，删除列表里就会多出 svc/cmd/main.go
  assert.deepEqual(scope.included, ['new.go']);
  assert.deepEqual(scope.deleted, ['cmd/main.go']);
});

for (const [name, configure] of [
  ['.gitmodules 设 ignore=dirty', (root) => { git(root, 'config', '-f', '.gitmodules', 'submodule.svc.ignore', 'dirty'); git(root, 'commit', '-q', '-am', 'ignore'); }],
  ['.gitmodules 设 ignore=all', (root) => { git(root, 'config', '-f', '.gitmodules', 'submodule.svc.ignore', 'all'); git(root, 'commit', '-q', '-am', 'ignore'); }],
  ['本地配置 diff.ignoreSubmodules=dirty', (root) => git(root, 'config', 'diff.ignoreSubmodules', 'dirty')],
]) {
  test(`submodule：根仓${name}（根仓 git status 看不到子仓）→ 子仓里的改动照样列出`, () => {
    const root = superproject();
    configure(root);
    write(at(root, 'svc', 'a.go'), 'package svc // changed\n');
    write(at(root, 'svc', 'b.go'), 'package svc\n');
    assert.equal(git(root, 'status', '--porcelain'), '');
    assert.deepEqual(reviewScope(root).included, ['svc/a.go', 'svc/b.go']);
  });
}

test('submodule：子仓里已经 commit、根仓指针没更新 → 和根仓一样只看未提交改动，不进范围', () => {
  const root = superproject();
  write(at(root, 'svc', 'b.go'), 'package svc\n');
  git(at(root, 'svc'), 'add', 'b.go');
  git(at(root, 'svc'), 'commit', '-q', '-m', 'in svc');
  assert.equal(git(root, 'diff', '--name-only'), 'svc');
  assert.deepEqual(reviewScope(root).included, []);
});

test('submodule：子仓的 .git 指向不存在的目录 → review_scope 退出码非零，不当成空子仓', () => {
  const root = superproject();
  // 根仓 diff 默认会检查子仓状态、自己先报错；忽略子仓后根仓 diff 能过，只剩进子仓那一步会发现它坏了
  git(root, 'config', 'diff.ignoreSubmodules', 'all');
  write(at(root, 'svc', '.git'), `gitdir: ${path.join(tmp(), 'missing')}\n`);
  assert.equal(git(root, 'diff', '--name-only'), '');
  const cli = spawnSync(process.execPath, [REVIEW_SCOPE, '--project', root], { encoding: 'utf8' });
  assert.notEqual(cli.status, 0, cli.stdout);
  assert.match(cli.stderr, /svc/);
});

// .git 是 git 不认的目录时 git 会往上落到根仓，从子仓目录看根仓那条 gitlink 是 "./"，不拦住就无限递归
const INVALID_DOT_GIT = [
  ['空的 .git 目录', (dir) => fs.mkdirSync(dir)],
  ['只有 HEAD 的残缺 .git 目录', (dir) => { fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'HEAD'), 'ref: refs/heads/main\n'); }],
];
function invalidDotGit(make) {
  const root = superproject();
  git(root, 'submodule', 'deinit', '-q', '-f', 'svc');
  make(at(root, 'svc', '.git'));
  return root;
}
function runBounded(args) {
  const cli = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 20000, killSignal: 'SIGKILL' });
  assert.equal(cli.signal, null, `${path.basename(args[0])} 超时（无限递归）`);
  return cli;
}

for (const [name, make] of INVALID_DOT_GIT) {
  test(`submodule：子仓目录里是${name} → review_scope 很快报错，不落回根仓`, () => {
    const root = invalidDotGit(make);
    // 根仓 diff 默认会先因为这个子仓报错；忽略子仓后才走到进子仓那一步
    git(root, 'config', 'diff.ignoreSubmodules', 'all');
    const cli = runBounded([REVIEW_SCOPE, '--project', root]);
    assert.notEqual(cli.status, 0, cli.stdout);
    assert.match(cli.stderr, /svc/);
  });
}

// ---------- source_identity ----------

test('submodule：子仓里改文件 → 整树身份变，scope 写子仓目录或其子目录的身份也变', () => {
  const root = superproject();
  const identities = () => ({
    all: sourceIdentity(root), dir: sourceIdentity(root, { scope: ['svc'] }), sub: sourceIdentity(root, { scope: ['svc/pkg'] }),
  });
  const before = identities();
  // 根仓 README.md、cmd/main.go、.gitmodules 加子仓 a.go、pkg/util.go
  assert.equal(before.all.fileCount, 5);
  assert.equal(before.dir.fileCount, 2);
  assert.equal(before.sub.fileCount, 1);
  write(at(root, 'svc', 'pkg', 'util.go'), 'package pkg // changed\n');
  const after = identities();
  assert.notEqual(after.all.sourceIdentity, before.all.sourceIdentity);
  assert.notEqual(after.dir.sourceIdentity, before.dir.sourceIdentity);
  assert.notEqual(after.sub.sourceIdentity, before.sub.sourceIdentity);
});

test('submodule：嵌套子仓里改文件 → 整树身份和 scope 写最里层子仓的身份都变', () => {
  const root = superproject({ nested: true });
  const before = { all: sourceIdentity(root), deep: sourceIdentity(root, { scope: ['svc/deep'] }) };
  assert.equal(before.deep.fileCount, 1);
  write(at(root, 'svc', 'deep', 'd.go'), 'package deep // changed\n');
  assert.notEqual(sourceIdentity(root).sourceIdentity, before.all.sourceIdentity);
  assert.notEqual(sourceIdentity(root, { scope: ['svc/deep'] }).sourceIdentity, before.deep.sourceIdentity);
});

test('submodule：子仓的 .git 指向不存在的目录 → source_identity 报错，不当成空子仓', () => {
  const root = superproject();
  write(at(root, 'svc', '.git'), `gitdir: ${path.join(tmp(), 'missing')}\n`);
  assert.throws(() => sourceIdentity(root), /svc/);
});

const SOURCE_IDENTITY = path.join(__dirname, '..', 'skills', 'cos-code-review', 'scripts', 'source_identity.js');
for (const [name, make] of INVALID_DOT_GIT) {
  test(`submodule：子仓目录里是${name} → source_identity 很快报错，不落回根仓`, () => {
    const cli = runBounded([SOURCE_IDENTITY, invalidDotGit(make)]);
    assert.notEqual(cli.status, 0, cli.stdout);
    assert.match(cli.stderr, /svc/);
  });
}

test('submodule：没有子仓的仓库，身份和改前（bc20f905）逐字节相同', () => {
  const root = tmp();
  git(root, 'init', '-q');
  write(at(root, 'main.go'), 'package main\n');
  write(at(root, 'pkg', 'util.go'), 'package pkg\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  write(at(root, 'README.md'), '# untracked\n');
  assert.equal(sourceIdentity(root).sourceIdentity, 'sha256:964de5de058aa52f5b809adced5df4a4094a212ba6b0814367ddf5d428ed7f64');
  assert.equal(sourceIdentity(root, { scope: ['pkg'] }).sourceIdentity, 'sha256:d33775a13f3a626ed07cd99c01bd730c94777744df79d4c95ef7fa36a3603000');
});

test('submodule：没初始化的子仓不影响身份（和改前 bc20f905 相同）', () => {
  const root = tmp();
  git(root, 'init', '-q');
  write(at(root, 'main.go'), 'package main\n');
  git(root, 'add', '-A');
  git(root, 'update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},svc`);
  fs.mkdirSync(at(root, 'svc'));
  assert.equal(sourceIdentity(root).sourceIdentity, 'sha256:ad0da02e11c43ab2af7da6223cbffb87a984e3704d43ff241b1f3dedd5105d33');
});
