/**
 * bump-plugin-versions 的测试。
 *
 * 覆盖两类契约：
 *   1. 纯函数 —— 版本递增、决断（不降级/幂等/新增）、两种改写原语与其负例；
 *   2. 端到端 —— 在临时 git 仓库里跑 CLI，**最关键的不变量是「跑完之后真门禁
 *      （check-plugin-versions --mode bump）必须变绿」**，并且对照组要红，
 *      否则「绿」可能只是假绿。
 *
 * 改这些约定时同步改本文件；被测实现只有一份：scripts/bump-plugin-versions.mjs。
 */

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  assertByteInvariants,
  buildPlan,
  decideBump,
  detectCommittedPlugins,
  detectWorktreeOnlyPlugins,
  findHardcodedVersions,
  nextVersion,
  plannedEdits,
  renderCommitMessage,
  rewriteByKey,
  rewriteSiteVersion,
  collectSitesStrict,
  toSiteVersion,
} from '../scripts/bump-plugin-versions.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(ROOT, 'scripts', 'bump-plugin-versions.mjs');
const GATE = join(ROOT, 'scripts', 'check-plugin-versions.mjs');

// ---------------------------------------------------------------- 纯函数

test('nextVersion：PATCH/MINOR/MAJOR 各升各的', () => {
  assert.equal(nextVersion('3.0.4', 'patch'), '3.0.5');
  assert.equal(nextVersion('3.0.4', 'minor'), '3.1.0');
  assert.equal(nextVersion('3.0.4', 'major'), '4.0.0');
  assert.equal(nextVersion('3.2.15', 'patch'), '3.2.16');
});

test('nextVersion：+build 与 prerelease 默认丢弃，keepBuild 保留后缀', () => {
  assert.equal(nextVersion('3.3.6+codex.20260914152732', 'patch'), '3.3.7');
  assert.equal(nextVersion('3.3.6+codex.20260914152732', 'patch', true), '3.3.7+codex.20260914152732');
  assert.equal(nextVersion('3.3.6-rc.1', 'patch'), '3.3.7');
  assert.equal(nextVersion('3.3.6-rc.1+build.9', 'patch', true), '3.3.7+build.9');
});

test('nextVersion：非法输入或非法级别 → null', () => {
  for (const bad of ['', 'v3.0.4', '3.0', '3.0.4.1', null, undefined, 42]) {
    assert.equal(nextVersion(bad, 'patch'), null, `${String(bad)} 不该被接受`);
  }
  assert.equal(nextVersion('3.0.4', 'minorish'), null);
});

test('toSiteVersion：keepBuild 时那句位点保留自己的后缀', () => {
  assert.equal(toSiteVersion('3.3.8', '3.3.9', false), '3.3.9');
  assert.equal(toSiteVersion('3.3.8+codex.1', '3.3.9', false), '3.3.9');
  assert.equal(toSiteVersion('3.3.8+codex.1', '3.3.9', true), '3.3.9+codex.1');
});

test('decideBump：基线没有 → new（新增插件不参与升版）', () => {
  const decision = decideBump({ baseVersion: null, current: '1.0.0', level: 'patch' });
  assert.equal(decision.action, 'new');
  assert.equal(decision.target, null);
});

test('decideBump：当前高于目标 → ahead（绝不降级）', () => {
  const decision = decideBump({ baseVersion: '2.3.1', current: '2.5.2', level: 'patch' });
  assert.equal(decision.action, 'ahead');
  assert.equal(decision.target, '2.3.2');
});

test('decideBump：已在目标 → noop；低于目标 → bump', () => {
  assert.equal(decideBump({ baseVersion: '3.0.4', current: '3.0.5', level: 'patch' }).action, 'noop');
  assert.equal(decideBump({ baseVersion: '3.0.4', current: '3.0.4', level: 'patch' }).action, 'bump');
});

test('decideBump：--set 给的版本压过级别', () => {
  const decision = decideBump({ baseVersion: '3.0.4', current: '3.0.4', level: 'patch', explicit: '3.1.0' });
  assert.equal(decision.action, 'bump');
  assert.equal(decision.target, '3.1.0');
});

test('rewriteByKey：值里带 + 也能命中（正则只匹配键）', () => {
  const raw = '{\n  "version": "3.3.6+codex.20260914152732"\n}\n';
  const text = rewriteByKey(raw, { field: 'version', oldVersion: '3.3.6+codex.20260914152732', newVersion: '3.3.7' });
  assert.match(text, /"version": "3\.3\.7"/);
});

test('rewriteByKey：零处命中 → 报错；多处命中 → 报错（不猜）', () => {
  assert.throws(() => rewriteByKey('{"version": "1.0.0"}', { field: 'version', oldVersion: '2.0.0', newVersion: '2.0.1' }), /找不到/);
  const twice = '{\n  "a": {"version": "1.0.0"},\n  "b": {"version": "1.0.0"}\n}\n';
  assert.throws(() => rewriteByKey(twice, { field: 'version', oldVersion: '1.0.0', newVersion: '1.0.1' }), /出现 2 次/);
});

test('rewriteSiteVersion：能无损重排的清单走 canonical，只有目标值变', () => {
  const raw = `${JSON.stringify({ name: 'demo', version: '1.0.0', keywords: ['a'] }, null, 2)}\n`;
  const { text, mode } = rewriteSiteVersion(raw, {
    field: 'version', oldVersion: '1.0.0', newVersion: '1.0.1', kind: 'claude-manifest', plugin: 'demo',
  });
  assert.equal(mode, 'canonical');
  assert.equal(JSON.parse(text).version, '1.0.1');
  assert.equal(text, raw.replace('"1.0.0"', '"1.0.1"'));
});

test('rewriteSiteVersion：行内对象排版走 targeted，且只有 version 那一行变', () => {
  const raw = '{\n  "name": "demo",\n  "author": {"name": "Team"},\n  "version": "1.0.0",\n  "keywords": ["a", "b"]\n}\n';
  const { text, mode } = rewriteSiteVersion(raw, {
    field: 'version', oldVersion: '1.0.0', newVersion: '1.0.1', kind: 'claude-manifest', plugin: 'demo',
  });
  assert.equal(mode, 'targeted');
  const before = raw.split('\n');
  const after = text.split('\n');
  assert.equal(after.length, before.length, '行数不能变');
  const diffLines = before.map((line, i) => (line === after[i] ? null : i)).filter((i) => i !== null);
  assert.deepEqual(diffLines, [3], '只允许 version 那一行变化');
  assert.match(after[3], /"version": "1\.0\.1"/);
});

test('rewriteSiteVersion：marketplace 按条目定位，登记名≠目录名也不会改错', () => {
  const raw = `${JSON.stringify({
    plugins: [
      { name: 'other', version: '1.0.0', source: './plugins/other' },
      { name: 'cosknow', version: '2.5.2', source: './plugins/cosknow-plugin' },
    ],
  }, null, 2)}\n`;
  const { text } = rewriteSiteVersion(raw, {
    field: 'version', oldVersion: '2.5.2', newVersion: '2.5.3', kind: 'claude-marketplace', plugin: 'cosknow-plugin',
  });
  const parsed = JSON.parse(text);
  assert.equal(parsed.plugins[1].version, '2.5.3');
  assert.equal(parsed.plugins[0].version, '1.0.0', '同文件里版本相同的别的条目不能被顺带改掉');
});

test('rewriteSiteVersion：marketplace 非标准排版 → 报错，不冒险定点替换', () => {
  const raw = '{\n  "plugins": [{"name": "cosknow", "version": "2.5.2", "source": "./plugins/cosknow-plugin"}]\n}\n';
  assert.throws(() => rewriteSiteVersion(raw, {
    field: 'version', oldVersion: '2.5.2', newVersion: '2.5.3', kind: 'claude-marketplace', plugin: 'cosknow-plugin',
  }), /不是标准排版/);
});

test('assertByteInvariants：行数/CRLF/BOM 变了就报错', () => {
  const base = '{\n  "version": "1.0.0"\n}\n';
  assert.doesNotThrow(() => assertByteInvariants(base, '{\n  "version": "1.0.1"\n}\n'));
  assert.throws(() => assertByteInvariants(base, '{"version": "1.0.1"}\n'), /行数/);
  assert.throws(() => assertByteInvariants(base, '{\r\n  "version": "1.0.1"\r\n}\n'), /\\r 数量/);
  const bom = String.fromCharCode(0xFEFF);
  assert.throws(() => assertByteInvariants(base, `${bom}${base}`), /BOM/);
});

test('renderCommitMessage：没有要升的插件时不给提交信息', () => {
  const message = renderCommitMessage({ plugins: [{ action: 'noop', name: 'demo' }], repo: null }, { shortSha: 'abc12345', count: '1', date: '', subject: '' });
  assert.equal(message, '');
});

// ---------------------------------------------------------------- 端到端脚手架

/** 跑一次升级脚本，返回 { code, out }（stdout + stderr 合一 —— 人看的提示在 stderr 上）。 */
function runBump(repoDir, args) {
  const result = spawnSync(process.execPath, [SCRIPT, '--root', repoDir, ...args], { encoding: 'utf8' });
  return { code: result.status, out: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

/** 跑真门禁（bump 模式），返回退出码 —— 用来验证「升完版门禁必须绿」。 */
function runGate(repoDir, base) {
  try {
    execFileSync(process.execPath, [GATE, '--mode', 'bump', '--base', base, '--root', repoDir], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
    return 0;
  } catch (error) {
    return error.status;
  }
}

function writeFile(absPath, content) {
  mkdirSync(dirname(absPath), { recursive: true });
  writeFileSync(absPath, content);
}

const writeJson = (absPath, value) => writeFile(absPath, `${JSON.stringify(value, null, 2)}\n`);

/**
 * 造一个可升版的最小仓库：初始提交是对齐的基线，再提交一次「插件内容改动」当 HEAD。
 * 返回 { dir, base, demoManifest }；调用方负责在 finally 里 rmSync。
 */
function makeRepo({ inlineManifest = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'bump-e2e-'));
  const run = (args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  run(['init', '-b', 'main']);
  run(['config', 'user.email', 'bump@test.local']);
  run(['config', 'user.name', 'bump test']);

  writeJson(join(dir, 'package.json'), { name: 'scratch', version: '1.0.0', private: true });
  for (const file of ['.claude-plugin/marketplace.json', '.codex-plugin/marketplace.json']) {
    writeJson(join(dir, file), {
      plugins: [
        { name: 'other', version: '1.0.0', source: './plugins/other' },
        { name: 'demo', version: '1.0.0', source: './plugins/demo' },
      ],
    });
  }
  const demoManifest = join(dir, 'plugins', 'demo', '.claude-plugin', 'plugin.json');
  if (inlineManifest) {
    // 行内对象排版：JSON.stringify 往返不回来，必须走定点替换
    writeFile(demoManifest, '{\n  "name": "demo",\n  "author": {"name": "Team"},\n  "version": "1.0.0",\n  "keywords": ["a", "b"]\n}\n');
  } else {
    writeJson(demoManifest, { name: 'demo', version: '1.0.0', author: { name: 'Team' } });
  }
  writeJson(join(dir, 'plugins', 'demo', '.codex-plugin', 'plugin.json'), { name: 'demo', version: '1.0.0' });
  writeJson(join(dir, 'plugins', 'demo', 'cospowers.config.json'), { _version: '1.0.0' });
  writeJson(join(dir, 'plugins', 'other', '.claude-plugin', 'plugin.json'), { name: 'other', version: '1.0.0' });

  run(['add', '-A']);
  run(['commit', '-m', 'init']);
  const base = run(['rev-parse', 'HEAD']).trim();

  // 让 demo 有「本批改动」：改一个非位点文件并提交
  writeFile(join(dir, 'plugins', 'demo', 'SKILL.md'), '# demo\n改了一行\n');
  run(['add', '-A']);
  run(['commit', '-m', 'feat(demo): 改点东西']);
  return { dir, base, demoManifest };
}

const readDemoVersions = (dir) => ({
  claude: JSON.parse(readFileSync(join(dir, 'plugins', 'demo', '.claude-plugin', 'plugin.json'), 'utf8')).version,
  codex: JSON.parse(readFileSync(join(dir, 'plugins', 'demo', '.codex-plugin', 'plugin.json'), 'utf8')).version,
  config: JSON.parse(readFileSync(join(dir, 'plugins', 'demo', 'cospowers.config.json'), 'utf8'))._version,
  repo: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version,
});

// ---------------------------------------------------------------- 端到端

test('端到端：默认 PATCH 升版后，真门禁必须变绿（对照组：不升级就是红的）', () => {
  const { dir, base } = makeRepo();
  try {
    assert.equal(runGate(dir, base), 1, '升版前门禁应当是红的（插件有改动却没升版）');

    const { code, out } = runBump(dir, ['--base', base, '--write']);
    assert.equal(code, 0, out);
    assert.match(out, /门禁复核通过/);

    assert.equal(runGate(dir, base), 0, '升版后门禁必须是绿的');
    assert.deepEqual(readDemoVersions(dir), { claude: '1.0.1', codex: '1.0.1', config: '1.0.1', repo: '1.0.1' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端：dry-run 不落盘（所有位点字节不变）', () => {
  const { dir, base } = makeRepo();
  try {
    const before = JSON.stringify(readDemoVersions(dir));
    const { code, out } = runBump(dir, ['--base', base]);
    assert.equal(code, 0, out);
    assert.match(out, /加 --write 落盘/);
    assert.equal(JSON.stringify(readDemoVersions(dir)), before, 'dry-run 不该改任何位点');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端：幂等 —— 连着 --write 两次，第二次零改动', () => {
  const { dir, base } = makeRepo();
  try {
    assert.equal(runBump(dir, ['--base', base, '--write']).code, 0);
    const first = readDemoVersions(dir);
    const second = runBump(dir, ['--base', base, '--write']);
    assert.equal(second.code, 0);
    assert.match(second.out, /无需改动/);
    assert.deepEqual(readDemoVersions(dir), first);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端：--level minor 让插件与仓库版本都走 MINOR', () => {
  const { dir, base } = makeRepo();
  try {
    const { code, out } = runBump(dir, ['--base', base, '--level', 'minor', '--write']);
    assert.equal(code, 0, out);
    assert.deepEqual(readDemoVersions(dir), { claude: '1.1.0', codex: '1.1.0', config: '1.1.0', repo: '1.1.0' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端：--set 指定确切版本时按它写', () => {
  const { dir, base } = makeRepo();
  try {
    const { code, out } = runBump(dir, ['--base', base, '--set', 'demo=9.9.9', '--write']);
    assert.equal(code, 0, out);
    assert.equal(readDemoVersions(dir).claude, '9.9.9');
    assert.equal(readDemoVersions(dir).config, '9.9.9');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端：位点已高于目标 → 中止且一个字节都不写（不降级）', () => {
  const { dir, base } = makeRepo();
  try {
    // 有人提前手工把 demo 升到了 5.0.0
    writeJson(join(dir, 'plugins', 'demo', '.claude-plugin', 'plugin.json'), { name: 'demo', version: '5.0.0', author: { name: 'Team' } });
    writeJson(join(dir, 'plugins', 'demo', '.codex-plugin', 'plugin.json'), { name: 'demo', version: '5.0.0' });
    writeJson(join(dir, 'plugins', 'demo', 'cospowers.config.json'), { _version: '5.0.0' });

    const { code, out } = runBump(dir, ['--base', base, '--write']);
    assert.equal(code, 0, out);
    assert.match(out, /不降级/);
    assert.equal(readDemoVersions(dir).claude, '5.0.0', '绝不能把 5.0.0 写回 1.0.1');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端：一个位点定位不唯一 → 整批中止、所有文件不变（原子性）', () => {
  const { dir, base } = makeRepo();
  try {
    // 造一个「同一文件里两处同样版本字段」的坏位点，**提交它**让它进本批改动；
    // 同时 demo 是好位点 —— 验证 demo 也不会被写
    writeFile(join(dir, 'plugins', 'other', '.claude-plugin', 'plugin.json'),
      '{\n  "name": "other",\n  "version": "1.0.0",\n  "description": "版本 1.0.0 说明",\n  "nested": {"version": "1.0.0"}\n}\n');
    const run = (args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    run(['add', '-A']);
    run(['commit', '-m', 'feat(other): 也改点东西']);

    const otherBefore = readFileSync(join(dir, 'plugins', 'other', '.claude-plugin', 'plugin.json'), 'utf8');
    const demoBefore = JSON.stringify(readDemoVersions(dir));

    const { code, out } = runBump(dir, ['--base', base, '--write']);
    assert.equal(code, 1, out);
    assert.match(out, /未写盘/);
    assert.equal(readFileSync(join(dir, 'plugins', 'other', '.claude-plugin', 'plugin.json'), 'utf8'), otherBefore);
    assert.equal(JSON.stringify(readDemoVersions(dir)), demoBefore, '别的文件也不能被写');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端：行内排版清单只改 version 那一行（不重排整份文件）', () => {
  const { dir, base } = makeRepo({ inlineManifest: true });
  try {
    const before = readFileSync(join(dir, 'plugins', 'demo', '.claude-plugin', 'plugin.json'), 'utf8');
    const { code, out } = runBump(dir, ['--base', base, '--write']);
    assert.equal(code, 0, out);
    const after = readFileSync(join(dir, 'plugins', 'demo', '.claude-plugin', 'plugin.json'), 'utf8');

    const beforeLines = before.split('\n');
    const afterLines = after.split('\n');
    assert.equal(afterLines.length, beforeLines.length);
    const versionLine = beforeLines.findIndex((line) => line.includes('"version"'));
    const changed = beforeLines.map((line, i) => (line === afterLines[i] ? null : i)).filter((i) => i !== null);
    assert.deepEqual(changed, [versionLine], `只该改 version 那一行，实际改了 ${JSON.stringify(changed)}`);
    assert.match(afterLines[versionLine], /"version": "1\.0\.1"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端：只有工作区改动、没提交的插件不纳入升版', () => {
  const { dir, base } = makeRepo();
  try {
    // other 只改工作区、不提交
    writeFile(join(dir, 'plugins', 'other', 'SKILL.md'), '# other 未提交\n');
    const { code, out } = runBump(dir, ['--base', base, '--write']);
    assert.equal(code, 0, out);
    assert.match(out, /只有工作区未提交改动/);
    assert.equal(
      JSON.parse(readFileSync(join(dir, 'plugins', 'other', '.claude-plugin', 'plugin.json'), 'utf8')).version,
      '1.0.0',
      '未提交改动的插件不该被升版',
    );
    assert.equal(readDemoVersions(dir).claude, '1.0.1', '已提交改动的照升不误');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端：--json 输出可解析，且 stdout 里没有诊断噪音', () => {
  const { dir, base } = makeRepo();
  try {
    const out = execFileSync(process.execPath, [SCRIPT, '--root', dir, '--base', base, '--json'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
    const report = JSON.parse(out);
    assert.ok(report.base?.shortSha, '要有基线信息');
    assert.equal(report.plan.plugins.find((p) => p.name === 'demo').action, 'bump');
    assert.ok(Array.isArray(report.edits) && report.edits.length >= 4, '位点清单要含 demo 的 5 处');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端：未知参数 / --level 拼错 / 基线即 HEAD → 退出码 2', () => {
  const { dir } = makeRepo();
  try {
    assert.equal(runBump(dir, ['--nope']).code, 2);
    assert.equal(runBump(dir, ['--base', 'HEAD~1', '--level', 'minorish']).code, 2);
    // 基线 = HEAD：在发布分支上跑的场景，没有可升的内容
    const sameHead = runBump(dir, ['--base', 'HEAD']);
    assert.equal(sameHead.code, 2);
    assert.match(sameHead.out, /同一个提交/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端：指定的插件不在本批改动里 → 退出码 2（挡拼写错）', () => {
  const { dir, base } = makeRepo();
  try {
    const result = runBump(dir, ['--base', base, '--set', 'nonexistent=1.2.3']);
    assert.equal(result.code, 2);
    assert.match(result.out, /不在本批有改动的插件里/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- 与真实仓库形态对齐的纯函数

test('collectSitesStrict / detectCommittedPlugins：真实仓库里位点与改动都能数对', () => {
  const sites = collectSitesStrict(ROOT, 'cospowers-master');
  assert.deepEqual(
    sites.map((site) => site.file).sort(),
    [
      '.claude-plugin/marketplace.json',
      '.codex-plugin/marketplace.json',
      'plugins/cospowers-master/.claude-plugin/plugin.json',
      'plugins/cospowers-master/.codex-plugin/plugin.json',
    ].sort(),
  );
  assert.ok(detectCommittedPlugins(ROOT, 'v3.0.4').includes('cospowers-master'));
  assert.deepEqual(detectWorktreeOnlyPlugins(ROOT, ['cospowers-master']).includes('cospowers-master'), false);
});

test('findHardcodedVersions：能找出插件自带测试里写死的旧版本号', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bump-hardcoded-'));
  try {
    writeFile(join(dir, 'plugins', 'demo', 'tests', 'contracts.test.mjs'), "assert.equal(v, '1.2.3');\n");
    writeFile(join(dir, 'plugins', 'demo', 'tests', 'nested', 'other.py'), '版本 1.2.3\n');
    writeFile(join(dir, 'plugins', 'demo', 'tests', 'irrelevant.md'), '没有版本号\n');
    assert.deepEqual(findHardcodedVersions(dir, 'demo', '1.2.3').sort(), [
      'plugins/demo/tests/contracts.test.mjs',
      'plugins/demo/tests/nested/other.py',
    ]);
    assert.deepEqual(findHardcodedVersions(dir, 'demo', '9.9.9'), [], '没出现的版本不该命中');
    assert.deepEqual(findHardcodedVersions(dir, 'noluck', '1.2.3'), [], '没有 tests 目录 → 空');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildPlan：非 bump 的插件不许有待改位点（丢了会把已升过的插件降级）', () => {
  // 拿真实仓库跑，但只断言「永远成立」的不变量，不钉具体版本 —— 否则每次发版都要改这个测试
  const plan = buildPlan({
    rootDir: ROOT,
    base: 'v3.0.4',
    changedPlugins: ['cospowers-master'],
    worktreeOnly: [],
    level: 'patch',
    levelByPlugin: new Map(),
    setByPlugin: new Map(),
    repoVersion: null,
    keepBuild: false,
  });
  const master = plan.plugins.find((p) => p.name === 'cospowers-master');
  assert.ok(master, 'cospowers-master 相对 v3.0.4 应当算有改动');
  assert.equal(master.baseVersion, '3.2.8', 'v3.0.4 处该插件是 3.2.8（标签是固定的）');
  assert.equal(master.sites.length, 4, '两个清单 + 两个 marketplace 条目 = 4 个位点');
  assert.deepEqual(master.changedSites, [], `${master.action} 的插件不该有待改位点`);
  assert.deepEqual(plannedEdits(plan), [], '没有 bump 就不该有任何待改位点');
});
