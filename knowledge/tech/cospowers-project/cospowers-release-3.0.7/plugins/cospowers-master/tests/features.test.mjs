import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { activateFeature, createState, ensureFeatureWorkspace, listFeatures, loadState, parseArgs, readInput, stagePaths, transition } from '../scripts/stage_lib.mjs';

const require = createRequire(import.meta.url);
const plugins = fileURLToPath(new URL('../../', import.meta.url));
const master = fileURLToPath(new URL('../', import.meta.url));
const config = {
  version: '1.0', kind: 'cospowers-stage-config', default: 'micro', autorun: false,
  sops: [{ id: 'micro', name: 'Micro', stages: ['design'] }],
  stages: { design: { name: 'Design', entrySkill: 'cos-micro-design' } },
};
const names = ['master', 'decompose', 'draft-solution', 'feature-design', 'micro-design', 'module-design', 'overall-design', 'system-requirements', 'tdd-loop', 'tdd-slim', 'requirements', 'qianliu-ipd'];

function project(context) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'features-')));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, '.cospowers/rules'), { recursive: true });
  mkdirSync(join(root, '.cospowers/templates'));
  writeFileSync(join(root, '.cospowers/stage-config.json'), JSON.stringify(config));
  return root;
}

function run(root, script, args = [], feature, input) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: root, CLAUDE_PLUGIN_ROOT: master };
  delete env.COSPOWERS_FEATURE;
  if (feature !== undefined) env.COSPOWERS_FEATURE = feature;
  return spawnSync(process.execPath, [join(master, 'scripts', script), ...args], { cwd: root, env, input, encoding: 'utf8' });
}

for (const name of names) {
  test(`${name}: shared feature contract`, (context) => {
    const root = project(context);
    const api = require(join(plugins, `cospowers-${name}/scripts/feature_context.cjs`));
    const original = process.env.COSPOWERS_FEATURE;
    delete process.env.COSPOWERS_FEATURE;
    context.after(() => {
      if (original === undefined) delete process.env.COSPOWERS_FEATURE;
      else process.env.COSPOWERS_FEATURE = original;
    });
    assert.equal(api.resolveDocsRoot(root), join(root, '.cospowers/docs'));
    writeFileSync(join(root, '.cospowers/cospowers.config.json'), JSON.stringify({ paths: { docsRoot: 'shared/docs', featuresRoot: 'features' } }));
    for (const feature of ['甲-feature', 'beta']) mkdirSync(join(root, '.cospowers', feature), { recursive: true });
    mkdirSync(join(root, 'features/obsolete-only'), { recursive: true });
    assert.throws(() => api.resolveFeatureContext(root, { feature: 'obsolete-only' }), /does not exist/);
    assert.equal(api.resolveFeatureContext(root), null);
    writeFileSync(join(root, '.cospowers/.active-feature'), '甲-feature\n');
    assert.equal(api.resolveDocsRoot(root), join(root, '.cospowers/甲-feature/docs'));
    process.env.COSPOWERS_FEATURE = 'beta';
    assert.equal(api.resolveFeatureContext(root), 'beta');
    assert.equal(api.resolveFeatureContext(root, { feature: '甲-feature' }), '甲-feature');
    for (const feature of [null, '', 'none', 'NONE']) assert.equal(api.resolveDocsRoot(root, { feature }), join(root, '.cospowers/docs'));
    for (const feature of ['docs', 'Rules', 'CON', 'con.txt', 'LPT9', '../escape', 'a/b', 'a\\b', '.hidden', 'a.', 'a b', 'C:disk']) {
      assert.throws(() => api.resolveFeatureContext(root, { feature }), /feature/i);
    }
    assert.throws(() => api.resolveFeatureContext(root, { feature: 'missing' }), /does not exist/);
    process.env.COSPOWERS_FEATURE = 'missing';
    assert.throws(() => api.resolveFeatureContext(root), /does not exist/);
    delete process.env.COSPOWERS_FEATURE;
    writeFileSync(join(root, '.cospowers/.active-feature'), 'missing\n');
    const warnings = [];
    const originalError = console.error;
    console.error = (message) => warnings.push(message);
    try { assert.equal(api.resolveFeatureContext(root), null); } finally { console.error = originalError; }
    assert.match(warnings.join(''), /stale/);
    const outside = mkdtempSync(join(tmpdir(), 'feature-outside-'));
    context.after(() => rmSync(outside, { recursive: true, force: true }));
    symlinkSync(outside, join(root, '.cospowers/escape'));
    assert.throws(() => api.resolveDocsRoot(root, { feature: 'escape' }), /escapes/);
    symlinkSync(outside, join(root, '.cospowers/beta/docs'));
    assert.throws(() => api.resolveDocsRoot(root, { feature: 'beta' }), /escape/);
    for (const args of [['-f', 'beta'], ['--feature', 'beta'], ['--feature=beta']]) {
      assert.equal(api.parseFeatureArgs(args).feature, 'beta');
    }
    assert.throws(() => api.parseFeatureArgs(['--feature']), /requires/);
    assert.throws(() => api.parseFeatureArgs(['-f', 'beta', '--feature=beta']), /more than once/);
  });
}

test('every feature-aware paths CLI accepts the three aliases', (context) => {
  const root = project(context);
  ensureFeatureWorkspace(root, 'alpha');
  for (const name of names.filter((item) => item !== 'requirements')) {
    const script = name === 'tdd-loop' ? 'tdd_paths.js' : 'paths.mjs';
    for (const option of [['-f', 'alpha'], ['--feature', 'alpha'], ['--feature=alpha']]) {
      const result = spawnSync(process.execPath, [join(plugins, `cospowers-${name}/scripts/${script}`), '--project-root', root, ...option], { encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr || result.stdout);
      const paths = JSON.parse(result.stdout);
      assert.equal(paths.docsRoot, join(root, '.cospowers/alpha/docs'));
      assert.equal(paths.feature, 'alpha');
    }
  }
});

test('two features retain independent states while the pointer moves', (context) => {
  const root = project(context);
  writeFileSync(join(root, '.cospowers/cospowers.config.json'), JSON.stringify({ paths: { featuresRoot: 'workspaces' } }));
  for (const feature of ['alpha', 'beta']) {
    assert.equal(ensureFeatureWorkspace(root, feature), ensureFeatureWorkspace(root, feature));
    createState({ projectDir: root, config, sopId: 'micro', feature });
  }
  activateFeature(root, 'alpha');
  transition({ projectDir: root, feature: 'alpha', stageId: 'design', action: 'start' });
  activateFeature(root, 'beta');
  transition({ projectDir: root, feature: 'alpha', stageId: 'design', action: 'done' });
  assert.equal(loadState(root, { feature: 'alpha' }).state.stages.design.status, 'done');
  assert.equal(loadState(root, { feature: 'beta' }).state.stages.design.status, 'pending');
  assert.equal(stagePaths(root).statePath, join(root, '.cospowers/beta/stage-state.json'));
  assert.deepEqual(listFeatures(root).map(({ id, progress }) => [id, progress]), [['alpha', '1/1'], ['beta', '0/1']]);
  assert.equal(stagePaths(root, { feature: null }).statePath, join(root, '.cospowers/stage-state.json'));
  const listing = run(root, 'stage_state.mjs', ['list']);
  assert.match(listing.stdout, /alpha[\s\S]*beta/);
});

test('quoted requirements preserve literal options in stdin and argv', () => {
  const request = '为 CLI 增加 -f force 选项和 --feature=literal 与 -sop example';
  for (const quote of ['"', "'"]) {
    assert.deepEqual(parseArgs(`${quote}${request}${quote}`), { request, sop: null, revise: null });
    for (const option of ['-f cli-options', '--feature cli-options', '--feature=cli-options']) {
      assert.deepEqual(parseArgs(`${quote}${request}${quote} ${option}`), { request, sop: null, revise: null, feature: 'cli-options' });
      assert.equal(parseArgs(`${option} ${quote}${request}${quote}`).request, request);
    }
  }
  assert.deepEqual(parseArgs(readInput([request, '-f', 'cli-options'])), { request, sop: null, revise: null, feature: 'cli-options' });
  assert.throws(() => parseArgs('"literal -f force" -f alpha --feature beta'), /more than once/);
  assert.throws(() => parseArgs('"literal -f force" -f'), /requires a value/);
  assert.equal(parseArgs('"literal -f force" -f ""').feature, '');
  assert.equal(parseArgs('-revise design "增加 -f force 选项" -f alpha').revise, 'design');
});

test('pilot handles quoted request flags with a real external feature', (context) => {
  const root = project(context);
  const request = '为 CLI 增加 -f force 选项';
  const result = spawnSync(process.execPath, [join(master, 'scripts/pilot.mjs')], {
    cwd: root, encoding: 'utf8', input: `"${request}" -f cli-options`,
    env: { ...process.env, COSPOWERS_FEATURE: 'none', CLAUDE_PROJECT_DIR: root, CLAUDE_PLUGIN_ROOT: master },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /已立项/);
  assert.ok(result.stdout.includes(`（${request.length} 字符）`));
  assert.equal(loadState(root, { feature: 'cli-options' }).state.sopId, 'micro');
  assert.equal(existsSync(join(root, '.cospowers/force')), false);
  const argv = run(root, 'pilot.mjs', [request, '-f', 'cli-options']);
  assert.match(argv.stdout, /当前阶段/);
  assert.ok(argv.stdout.includes(`（${request.length} 字符）`));
});

test('pilot retries an archived request without state when content is identical', (context) => {
  const root = project(context);
  const source = join(root, 'request.md');
  const archive = join(root, '.cospowers/alpha/docs/1-user-requirements/input/request.md');
  mkdirSync(dirname(archive), { recursive: true });
  writeFileSync(source, '# Request\nKeep the original source.\n');
  writeFileSync(archive, readFileSync(source));
  const result = run(root, 'pilot.mjs', [source, '-f', 'alpha']);
  assert.match(result.stdout, /已立项/);
  assert.equal(loadState(root, { feature: 'alpha' }).state.stages.design.status, 'pending');
  assert.deepEqual(readFileSync(archive), readFileSync(source));
  assert.equal(readFileSync(join(root, '.cospowers/.active-feature'), 'utf8').trim(), 'alpha');
  const stateBefore = readFileSync(stagePaths(root, { feature: 'alpha' }).statePath, 'utf8');
  assert.doesNotMatch(run(root, 'pilot.mjs', [source, '-f', 'alpha']).stdout, /已立项|主控阻塞/);
  assert.equal(readFileSync(stagePaths(root, { feature: 'alpha' }).statePath, 'utf8'), stateBefore);
});

test('pilot rejects a conflicting archive without state or pointer changes', (context) => {
  const root = project(context);
  ensureFeatureWorkspace(root, 'beta');
  activateFeature(root, 'beta');
  const source = join(root, 'request.md');
  const archive = join(root, '.cospowers/alpha/docs/1-user-requirements/input/request.md');
  mkdirSync(dirname(archive), { recursive: true });
  writeFileSync(source, '# New request');
  writeFileSync(archive, '# Existing request');
  const result = run(root, 'pilot.mjs', [source, '-f', 'alpha']);
  assert.match(result.stdout, /主控阻塞[\s\S]*内容不同/);
  assert.equal(existsSync(join(root, '.cospowers/alpha/stage-state.json')), false);
  assert.equal(readFileSync(archive, 'utf8'), '# Existing request');
  assert.equal(readFileSync(join(root, '.cospowers/.active-feature'), 'utf8').trim(), 'beta');
});

function archivedFeature(context) {
  const root = project(context);
  const source = join(root, 'alpha.md');
  writeFileSync(source, '# Request\nOriginal.\n');
  assert.match(run(root, 'pilot.mjs', [source, '-f', 'alpha']).stdout, /已立项/);
  const archive = join(root, '.cospowers/alpha/docs/1-user-requirements/input/alpha.md');
  const snapshot = () => [archive, stagePaths(root, { feature: 'alpha' }).statePath, join(root, '.cospowers/.active-feature')].map((file) => readFileSync(file, 'utf8'));
  return { root, source, archive, snapshot };
}

test('pilot blocks a changed request document on resume without touching archive, state or pointer', (context) => {
  const { root, source, archive, snapshot } = archivedFeature(context);
  writeFileSync(source, '# Request\nChanged halfway.\n');
  for (const action of [null, 'start']) {
    if (action) transition({ projectDir: root, feature: 'alpha', stageId: 'design', action });
    const before = snapshot();
    for (const args of [[source, '-f', 'alpha'], [source]]) {
      const result = run(root, 'pilot.mjs', args);
      assert.match(result.stdout, /主控阻塞[\s\S]*源需求留档已存在且内容不同/);
      assert.match(result.stdout, /`\/cos-master -f alpha`/);
      assert.doesNotMatch(result.stdout, /当前阶段|-revise/);
      assert.deepEqual(snapshot(), before);
    }
  }
  const resumed = run(root, 'pilot.mjs', ['-f', 'alpha']);
  assert.match(resumed.stdout, /当前阶段/);
  assert.doesNotMatch(resumed.stdout, /主控阻塞/);
  ensureFeatureWorkspace(root, 'beta');
  createState({ projectDir: root, config, sopId: 'micro', feature: 'beta' });
  activateFeature(root, 'beta');
  assert.match(run(root, 'pilot.mjs', [source, '-f', 'alpha']).stdout, /源需求留档已存在且内容不同/);
  assert.equal(readFileSync(join(root, '.cospowers/.active-feature'), 'utf8').trim(), 'beta');
  assert.match(run(root, 'pilot.mjs', [source, '-f', 'gamma']).stdout, /已立项/);
  assert.deepEqual(readFileSync(join(root, '.cospowers/gamma/docs/1-user-requirements/input/alpha.md')), readFileSync(source));
  assert.equal(readFileSync(archive, 'utf8'), '# Request\nOriginal.\n');
});

test('pilot blocks a changed request document for failed and finished stages', (context) => {
  const { root, source, snapshot } = archivedFeature(context);
  transition({ projectDir: root, feature: 'alpha', stageId: 'design', action: 'start' });
  transition({ projectDir: root, feature: 'alpha', stageId: 'design', action: 'fail', error: '中断' });
  writeFileSync(source, '# Request\nChanged after failure.\n');
  let before = snapshot();
  let result = run(root, 'pilot.mjs', [source, '-f', 'alpha']);
  assert.match(result.stdout, /主控阻塞[\s\S]*源需求留档已存在且内容不同/);
  assert.doesNotMatch(result.stdout, /需要用户确认续跑|-revise/);
  assert.deepEqual(snapshot(), before);
  transition({ projectDir: root, feature: 'alpha', stageId: 'design', action: 'resume' });
  transition({ projectDir: root, feature: 'alpha', stageId: 'design', action: 'done' });
  before = snapshot();
  result = run(root, 'pilot.mjs', [source, '-f', 'alpha']);
  assert.match(result.stdout, /主控阻塞[\s\S]*源需求留档已存在且内容不同/);
  assert.match(result.stdout, /-revise <阶段> <改动要求> -f alpha/);
  assert.match(result.stdout, /Design（design）/);
  assert.doesNotMatch(result.stdout, /流程已完成/);
  assert.deepEqual(snapshot(), before);
  assert.match(run(root, 'pilot.mjs', ['-f', 'alpha', '-revise', 'design', '按新需求改']).stdout, /需要用户确认修订/);
});

test('pilot hands the archive to the entry skill when a resumed request document is unchanged', (context) => {
  const { root, source, archive } = archivedFeature(context);
  transition({ projectDir: root, feature: 'alpha', stageId: 'design', action: 'start' });
  const copy = join(root, 'elsewhere/alpha.md');
  mkdirSync(dirname(copy), { recursive: true });
  writeFileSync(copy, readFileSync(source));
  for (const doc of [source, copy]) {
    const result = run(root, 'pilot.mjs', [doc, '-f', 'alpha']);
    assert.doesNotMatch(result.stdout, /主控阻塞/);
    assert.ok(result.stdout.includes(`需求：已提供需求文档 \`${archive}\``));
    assert.ok(!result.stdout.includes(`\`${doc}\``));
  }
});

test('pilot treats line-ending-only differences from the archive as the same request', (context) => {
  const { root, source, archive } = archivedFeature(context);
  transition({ projectDir: root, feature: 'alpha', stageId: 'design', action: 'start' });
  const original = readFileSync(archive, 'utf8');
  // Git for Windows autocrlf 重新检出入库的留档后变成 CRLF，没入库的源文档仍是 LF；反过来同理
  for (const [archived, doc] of [[original.replace(/\n/g, '\r\n'), original], [original, original.replace(/\n/g, '\r\n')]]) {
    writeFileSync(archive, archived);
    writeFileSync(source, doc);
    const result = run(root, 'pilot.mjs', [source, '-f', 'alpha']);
    assert.doesNotMatch(result.stdout, /主控阻塞/);
    assert.ok(result.stdout.includes(`需求：已提供需求文档 \`${archive}\``));
  }
  writeFileSync(source, original.replace('Original.', 'Changed.').replace(/\n/g, '\r\n'));
  assert.match(run(root, 'pilot.mjs', [source, '-f', 'alpha']).stdout, /源需求留档已存在且内容不同/);
});

test('pilot keeps passing documents that have no same-named archive', (context) => {
  const { root } = archivedFeature(context);
  transition({ projectDir: root, feature: 'alpha', stageId: 'design', action: 'start' });
  const supplement = join(root, '补充说明.md');
  writeFileSync(supplement, '# 补充\n');
  let result = run(root, 'pilot.mjs', [supplement, '-f', 'alpha']);
  assert.doesNotMatch(result.stdout, /主控阻塞/);
  assert.ok(result.stdout.includes(`需求：已提供需求文档 \`${supplement}\``));
  assert.match(run(root, 'pilot.mjs', ['登录页加验证码', '-f', 'beta']).stdout, /已立项/);
  const doc = join(root, 'beta.md');
  writeFileSync(doc, '# 登录页加验证码\n');
  result = run(root, 'pilot.mjs', [doc, '-f', 'beta']);
  assert.doesNotMatch(result.stdout, /主控阻塞/);
  assert.ok(result.stdout.includes(`需求：已提供需求文档 \`${doc}\``));
});

test('supplementary requests use the existing SOP without a configured default', (context) => {
  const root = project(context);
  const withoutDefault = structuredClone(config);
  delete withoutDefault.default;
  writeFileSync(join(root, '.cospowers/stage-config.json'), JSON.stringify(withoutDefault));
  ensureFeatureWorkspace(root, 'alpha');
  createState({ projectDir: root, config: withoutDefault, sopId: 'micro', feature: 'alpha' });
  const result = run(root, 'pilot.mjs', ['补充需求', '-f', 'alpha']);
  assert.match(result.stdout, /当前阶段/);
  assert.doesNotMatch(result.stdout, /主控阻塞/);
  assert.equal(loadState(root, { feature: 'alpha' }).state.sopId, 'micro');
  ensureFeatureWorkspace(root, 'beta');
  activateFeature(root, 'beta');
  assert.match(run(root, 'pilot.mjs', ['补充需求', '-f', 'alpha', '-sop', 'other']).stdout, /不一致/);
  assert.equal(readFileSync(join(root, '.cospowers/.active-feature'), 'utf8').trim(), 'beta');
  assert.match(run(root, 'pilot.mjs', ['新需求', '-f', 'new-feature']).stdout, /未指定 SOP/);
  assert.equal(existsSync(join(root, '.cospowers/new-feature')), false);
});

test('feature revision preserves reopen semantics and binds commands across pointer changes', (context) => {
  const root = project(context);
  for (const feature of ['alpha', 'beta']) {
    ensureFeatureWorkspace(root, feature);
    createState({ projectDir: root, config, sopId: 'micro', feature });
  }
  transition({ projectDir: root, feature: 'alpha', stageId: 'design', action: 'start' });
  transition({ projectDir: root, feature: 'alpha', stageId: 'design', action: 'done' });
  activateFeature(root, 'beta');
  assert.match(run(root, 'pilot.mjs', ['-f', 'alpha']).stdout, /-revise <阶段> <改动要求> -f alpha/);
  const request = `增加 -f force 和 "debug" 选项，保留 user's 名称`;
  const result = run(root, 'pilot.mjs', ['-f', 'alpha', '-revise', 'design', request]);
  assert.match(result.stdout, /需要用户确认修订/);
  assert.match(result.stdout, /reopen design --feature 'alpha'/);
  const forwarded = result.stdout.match(/参数原样为 `([^`]+)`/)[1];
  assert.equal(parseArgs(forwarded).request, request);
  assert.equal(loadState(root, { feature: 'alpha' }).state.stages.design.status, 'done');
  activateFeature(root, 'beta');
  assert.equal(run(root, 'stage_state.mjs', ['reopen', 'design', '--feature=alpha']).status, 0);
  const resumed = run(root, 'pilot.mjs', [], undefined, forwarded);
  assert.ok(resumed.stdout.includes(`修订要求：${request}`));
  assert.doesNotMatch(resumed.stdout, /主控阻塞/);
  assert.match(resumed.stdout, /done design --feature 'alpha'/);
  assert.ok(loadState(root, { feature: 'alpha' }).state.stages.design.reopenedAt);
  assert.equal(loadState(root, { feature: 'beta' }).state.stages.design.status, 'pending');
  assert.match(run(root, 'pilot.mjs', ['-f', 'missing', '-revise', 'design', '改动要求']).stdout, /主控阻塞/);
  assert.equal(existsSync(join(root, '.cospowers/missing')), false);
});

test('legacy pipeline in progress keeps receiving requests without -f; only explicit -f opens a feature', (context) => {
  const root = project(context);
  createState({ projectDir: root, config, sopId: 'micro', feature: null });
  const request = join(root, '补充需求.md');
  writeFileSync(request, '# 补充需求\n');
  for (const args of [[request], ['补充需求原文']]) {
    const result = run(root, 'pilot.mjs', args);
    assert.match(result.stdout, /当前阶段/);
    assert.match(result.stdout, /start design --feature 'none'/);
    assert.doesNotMatch(result.stdout, /已立项/);
  }
  assert.equal(existsSync(join(root, '.cospowers/.active-feature')), false);
  assert.equal(existsSync(join(root, '.cospowers/补充需求')), false);
  assert.equal(existsSync(join(root, '.cospowers/补充需求原文')), false);
  const result = run(root, 'pilot.mjs', [request, '-f', 'beta']);
  assert.match(result.stdout, /已立项/);
  assert.equal(readFileSync(join(root, '.cospowers/.active-feature'), 'utf8').trim(), 'beta');
  assert.equal(loadState(root, { feature: null }).state.stages.design.status, 'pending', '遗留流程原样保留');
});

test('pilot derives, archives, blocks ambiguous selection and honors explicit overrides', (context) => {
  const root = project(context);
  const request = join(root, '登录需求.md');
  writeFileSync(request, '# 登录需求\n支持密码登录。\n');
  let result = run(root, 'pilot.mjs', [request]);
  assert.match(result.stdout, /已立项/);
  assert.equal(readFileSync(join(root, '.cospowers/.active-feature'), 'utf8').trim(), '登录需求');
  assert.equal(readFileSync(join(root, '.cospowers/登录需求/docs/1-user-requirements/input/登录需求.md'), 'utf8'), readFileSync(request, 'utf8'));
  assert.match(result.stdout, /特性：登录需求/);
  assert.match(result.stdout, /start design --feature '登录需求'/);
  result = run(root, 'pilot.mjs', ['另一需求']);
  assert.match(result.stdout, /主控阻塞[\s\S]*-f/);
  assert.equal(existsSync(join(root, '.cospowers/另一需求')), false);
  result = run(root, 'pilot.mjs', ['另一需求'], '登录需求');
  assert.match(result.stdout, /主控阻塞[\s\S]*-f/);
  result = run(root, 'pilot.mjs', ['另一需求', '--feature=beta']);
  assert.match(result.stdout, /已立项/);
  result = run(root, 'pilot.mjs');
  assert.match(result.stdout, /多条特性/);
  assert.match(result.stdout, /^- beta：/m);
  assert.match(result.stdout, /^- 登录需求：/m);
  result = run(root, 'pilot.mjs', [], '登录需求');
  assert.match(result.stdout, /多条特性/);
  assert.match(result.stdout, /^- beta：/m);
  assert.match(result.stdout, /^- 登录需求：/m);
  assert.equal(readFileSync(join(root, '.cospowers/.active-feature'), 'utf8').trim(), 'beta');
  for (const option of [['-f', '登录需求'], ['--feature', '登录需求'], ['--feature=登录需求']]) {
    result = run(root, 'pilot.mjs', option);
    assert.match(result.stdout, /当前阶段/);
    result = run(root, 'stage_state.mjs', ['next', ...option]);
    assert.equal(JSON.parse(result.stdout).kind, 'pending');
  }
  result = run(root, 'pilot.mjs', ['--feature=', '遗留需求']);
  assert.match(result.stdout, /已立项/);
  assert.equal(existsSync(join(root, '.cospowers/stage-state.json')), true);
  result = run(root, 'stage_state.mjs', ['next', '-f', 'missing']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /does not exist/);
  result = run(root, 'stage_state.mjs', ['list', '--feature=missing']);
  assert.equal(result.status, 1);
});

test('qianliu deliverables follow the active feature; requirement input stays shared', async (context) => {
  const root = project(context);
  ensureFeatureWorkspace(root, 'alpha');
  activateFeature(root, 'alpha');
  const qianliu = await import('../../cospowers-qianliu-ipd/scripts/paths.mjs');
  const original = process.env.COSPOWERS_FEATURE;
  delete process.env.COSPOWERS_FEATURE;
  context.after(() => {
    if (original === undefined) delete process.env.COSPOWERS_FEATURE;
    else process.env.COSPOWERS_FEATURE = original;
  });
  assert.equal(qianliu.resolveDocsRoot(root), join(root, '.cospowers/alpha/docs'));
  assert.equal(qianliu.resolveDocsRoot(root, { feature: null }), join(root, '.cospowers/docs'));
});

test('qianliu handoff command and file-name folding land on the feature pilot derives', (context) => {
  const handoff = readFileSync(join(plugins, 'cospowers-qianliu-ipd/skills/cos-qianliu-ipd/references/cos-master-handoff.md'), 'utf8');
  const template = handoff.match(/^\s*\/cos-master (.*<requirementPath>.*)$/m)[1].trim();
  const examples = [...handoff.matchAll(/`([^`]+\.md)` → `([^`]+)`/g)];
  assert.ok(examples.length >= 3, '交接文档给出折叠例子');
  for (const [, fileName, folded] of examples) {
    const root = project(context);
    const inputDir = join(root, '.cospowers/docs/1-user-requirements/input');
    mkdirSync(inputDir, { recursive: true });
    const requirementPath = join(inputDir, fileName);
    const body = `需求 ID：${folded}\n`;
    writeFileSync(requirementPath, body);
    const input = template.replace('<requirementPath>', requirementPath).replace('<feature>', folded).replace('{sopId}', 'micro');
    let result = run(root, 'pilot.mjs', [], undefined, input);
    assert.match(result.stdout, /已立项/, `${fileName}: ${result.stdout}`);
    assert.equal(readFileSync(join(root, '.cospowers', folded, 'docs/1-user-requirements/input', fileName), 'utf8'), body);
    // 之后不带 -f 交同一份文档：派生名与折叠名一致，续跑同一特性，不要求重新选择
    result = run(root, 'pilot.mjs', [], undefined, `"${requirementPath}"`);
    assert.doesNotMatch(result.stdout, /主控阻塞|已立项/, `${fileName}: ${result.stdout}`);
    assert.deepEqual(listFeatures(root).map((item) => item.id), [folded]);
  }
});

test('TR1 falls back to shared input, then prefers a feature-local publication', (context) => {
  const root = project(context);
  ensureFeatureWorkspace(root, 'alpha');
  activateFeature(root, 'alpha');
  writeFileSync(join(root, '.cospowers/cospowers.config.json'), JSON.stringify({ paths: { docsRoot: 'shared' } }));
  const shared = join(root, 'shared/docs/1-user-requirements/output');
  const local = join(root, 'shared/alpha/docs/1-user-requirements/output');
  mkdirSync(shared, { recursive: true });
  mkdirSync(local, { recursive: true });
  writeFileSync(join(shared, '2026-10-12-project-requirements.md'), '# shared');
  const script = join(plugins, 'cospowers-micro-design/skills/cos-micro-design/scripts/resolve-upstream-input.mjs');
  const invoke = () => JSON.parse(spawnSync(process.execPath, [script, '--project-root', root, '--stage', 'user-requirements'], { encoding: 'utf8' }).stdout);
  assert.equal(invoke().latest.source, shared);
  writeFileSync(join(local, '2026-10-11-project-requirements.md'), '# local');
  assert.equal(invoke().latest.source, local);
  const paths = spawnSync(process.execPath, [join(plugins, 'cospowers-requirements/scripts/paths.mjs'), '--project-root', root], { encoding: 'utf8', env: { ...process.env, COSPOWERS_FEATURE: 'missing' } });
  assert.equal(paths.status, 0, paths.stderr);
  assert.equal(JSON.parse(paths.stdout).stageRoot, join(root, 'shared/docs/1-user-requirements'));
});

test('sync protects feature documents and states and ignores runtime files at the fixed root despite obsolete configuration', (context) => {
  const root = project(context);
  writeFileSync(join(root, '.cospowers/cospowers.config.json'), JSON.stringify({ paths: { featuresRoot: 'workspaces' } }));
  ensureFeatureWorkspace(root, 'alpha');
  createState({ projectDir: root, config, sopId: 'micro', feature: 'alpha' });
  activateFeature(root, 'alpha');
  const statePath = join(root, '.cospowers/alpha/stage-state.json');
  const before = readFileSync(statePath, 'utf8');
  const document = join(root, '.cospowers/alpha/docs/design.md');
  mkdirSync(dirname(document), { recursive: true });
  writeFileSync(document, '# keep this design');
  writeFileSync(join(root, '.cospowers/.gitignore'), '# user rules\n/cache/\n');
  const result = spawnSync(process.execPath, [join(master, 'hooks/sync-template.mjs'), '--local-only'], { cwd: root, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(statePath, 'utf8'), before);
  assert.equal(readFileSync(document, 'utf8'), '# keep this design');
  assert.equal(existsSync(join(root, 'workspaces')), false, '旧配置不会创建外置根');
  assert.ok(readFileSync(join(root, '.cospowers/.gitignore'), 'utf8').startsWith('# user rules\n/cache/\n'));
  spawnSync('git', ['init', '-q'], { cwd: root });
  for (const relative of ['.cospowers/.active-feature', '.cospowers/alpha/stage-state.json', '.cospowers/alpha/docs/6-tdd-loop/output/run/state.json', '.cospowers/alpha/docs/6-tdd-slim/output/run/state.json']) {
    assert.equal(spawnSync('git', ['check-ignore', relative], { cwd: root }).status, 0, relative);
  }
  assert.equal(spawnSync('git', ['check-ignore', '.cospowers/alpha/docs/design.md'], { cwd: root }).status, 1);
});

test('slim excludes sibling workspaces from its task change tracking', (context) => {
  const root = project(context);
  writeFileSync(join(root, '.cospowers/cospowers.config.json'), JSON.stringify({ paths: { featuresRoot: 'workspaces' } }));
  ensureFeatureWorkspace(root, 'alpha');
  ensureFeatureWorkspace(root, 'beta');
  activateFeature(root, 'alpha');
  const manager = require(join(plugins, 'cospowers-tdd-slim/scripts/manager.js'));
  const library = require(join(plugins, 'cospowers-tdd-slim/scripts/lib.js'));
  const state = { source: root, __path: join(root, '.cospowers/alpha/docs/6-tdd-slim/output/run/state.json') };
  const ignore = manager.ignorePrefixes(state, root);
  const before = library.snapshot(root, ['.'], { ignore });
  writeFileSync(join(root, '.cospowers/beta/stage-state.json'), '{}');
  const after = library.snapshot(root, ['.'], { ignore });
  assert.deepEqual(library.diffSnapshot(before, after), []);
  writeFileSync(join(root, 'main.js'), 'module.exports = 1;');
  assert.ok(library.diffSnapshot(after, library.snapshot(root, ['.'], { ignore })).includes('main.js'));
});
