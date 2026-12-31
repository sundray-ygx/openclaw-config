import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  collectDeclarationSites,
  compareCore,
  evaluateFrozenSites,
  evaluatePlugin,
  evaluateRepoVersionFrozen,
  extractChangedPluginNames,
  marketplaceEntryMatches,
  parsePorcelainZ,
  parseVersion,
  summarize,
  versionKey,
} from '../scripts/check-plugin-versions.mjs';

const REPO_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SCRIPT = join(REPO_ROOT, 'scripts', 'check-plugin-versions.mjs');

// ---------------------------------------------------------------- semver

test('parseVersion 接受 X.Y.Z 并带出 prerelease / build', () => {
  assert.deepEqual(parseVersion('3.2.6'), {
    raw: '3.2.6', numbers: [3, 2, 6], prerelease: null, build: null,
  });
  assert.deepEqual(parseVersion('3.3.6+codex.20260914152732'), {
    raw: '3.3.6+codex.20260914152732', numbers: [3, 3, 6], prerelease: null, build: 'codex.20260914152732',
  });
  assert.deepEqual(parseVersion('3.2.0-rc.1')?.prerelease, 'rc.1');
});

test('parseVersion 拒绝非 semver', () => {
  for (const bad of ['3.2', 'v3.2.6', '3.2.6.7', '', 'latest', null, undefined, 42]) {
    assert.equal(parseVersion(bad), null, `${String(bad)} 不该被接受`);
  }
});

test('compareCore 只比主干，忽略 +build 与 -prerelease', () => {
  assert.equal(compareCore('3.2.6', '3.2.5'), 1);
  assert.equal(compareCore('3.2.5', '3.2.6'), -1);
  assert.equal(compareCore('3.2.6', '3.2.6'), 0);
  assert.equal(compareCore('3.10.0', '3.9.9'), 1, '按数字比而非字典序');
  assert.equal(compareCore('3.3.6', '3.3.6+codex.20990101000000'), 0);
  assert.equal(compareCore('3.2.0-rc.1', '3.2.0'), 0);
});

test('compareCore 遇到非法版本返回 null', () => {
  assert.equal(compareCore('3.2.6', 'nope'), null);
});

test('versionKey 剥掉 +build、保留 prerelease', () => {
  assert.equal(versionKey('3.3.6'), '3.3.6');
  assert.equal(versionKey('3.3.6+codex.20260914152732'), '3.3.6');
  assert.equal(versionKey('3.2.0-rc.1+build.7'), '3.2.0-rc.1');
  assert.equal(versionKey('bad'), null);
});

// ---------------------------------------------------------------- 路径解析

test('extractChangedPluginNames 只认 plugins/<name>/ 下的路径', () => {
  assert.deepEqual(
    extractChangedPluginNames([
      'plugins/cospowers-master/skills/a/SKILL.md',
      'plugins/cospowers-master/README.md',
      'plugins/cospowers-tdd-loop/package.json',
      'docs/standards/x.md',
      'package.json',
      'plugins',
    ]),
    ['cospowers-master', 'cospowers-tdd-loop'],
  );
});

test('parsePorcelainZ 解析 -z 输出，跳过删除、带出重命名旧路径', () => {
  const input = [
    ' M plugins/a/README.md',
    '?? plugins/b/new.md',
    'D  plugins/c/gone.md',
    'R  plugins/d/after.md',
    'plugins/d/before.md',
    '',
  ].join('\0');
  assert.deepEqual(parsePorcelainZ(input), [
    'plugins/a/README.md',
    'plugins/b/new.md',
    'plugins/d/before.md',
    'plugins/d/after.md',
  ]);
});

// ---------------------------------------------------------------- 位点收集

test('collectDeclarationSites 收齐六类位点并跳过外部插件', () => {
  const root = mkdtempSync(join(tmpdir(), 'gate-sites-'));
  try {
    const pluginDir = join(root, 'plugins', 'demo');
    mkdirSync(join(pluginDir, '.claude-plugin'), { recursive: true });
    mkdirSync(join(pluginDir, '.codex-plugin'), { recursive: true });
    writeFileSync(join(pluginDir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }));
    writeFileSync(join(pluginDir, '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }));
    writeFileSync(join(pluginDir, 'cospowers.config.json'), JSON.stringify({ _version: '1.0.0' }));
    writeFileSync(join(pluginDir, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }));
    mkdirSync(join(root, '.claude-plugin'), { recursive: true });
    mkdirSync(join(root, '.codex-plugin'), { recursive: true });
    writeFileSync(join(root, '.claude-plugin', 'marketplace.json'), JSON.stringify({
      plugins: [
        { name: 'demo', version: '1.0.0', source: './plugins/demo' },
        { name: 'external', version: '9.9.9', source: { source: 'git-subdir', url: 'https://example.com/x.git' } },
      ],
    }));
    writeFileSync(join(root, '.codex-plugin', 'marketplace.json'), JSON.stringify({
      plugins: [{ name: 'demo', version: '1.0.0', source: './plugins/demo' }],
    }));

    const sites = collectDeclarationSites(root, 'demo');
    assert.equal(sites.length, 6);
    assert.deepEqual(sites.map((s) => s.kind).sort(), [
      'claude-manifest', 'claude-marketplace', 'codex-manifest',
      'codex-marketplace', 'cospowers-config', 'package-json',
    ]);

    // 外部插件（source 是对象）两个 marketplace 条目都该被跳过：
    // 仓库里没有它的目录，版本由上游仓库自己管。
    assert.deepEqual(collectDeclarationSites(root, 'external'), []);

    // 缺 cospowers.config.json / package.json 的插件只收 4 个
    rmSync(join(pluginDir, 'cospowers.config.json'));
    rmSync(join(pluginDir, 'package.json'));
    assert.equal(collectDeclarationSites(root, 'demo').length, 4);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('collectDeclarationSites 认出 marketplace 里版本缺失的条目', () => {
  const root = mkdtempSync(join(tmpdir(), 'gate-missing-'));
  try {
    mkdirSync(join(root, 'plugins', 'demo', '.claude-plugin'), { recursive: true });
    writeFileSync(join(root, 'plugins', 'demo', '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }));
    mkdirSync(join(root, '.claude-plugin'), { recursive: true });
    writeFileSync(join(root, '.claude-plugin', 'marketplace.json'), JSON.stringify({
      plugins: [{ name: 'demo', source: './plugins/demo' }],
    }));

    const sites = collectDeclarationSites(root, 'demo');
    const entry = sites.find((s) => s.kind === 'claude-marketplace');
    assert.equal(entry.version, null, '条目存在但没有 version 字段');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- 判定逻辑

const consistentSites = [
  { kind: 'claude-manifest', file: 'plugins/demo/.claude-plugin/plugin.json', version: '1.0.1' },
  { kind: 'codex-manifest', file: 'plugins/demo/.codex-plugin/plugin.json', version: '1.0.1' },
];

test('evaluatePlugin：正常升版全绿', () => {
  const checks = evaluatePlugin({
    name: 'demo',
    isNew: false,
    baseVersion: '1.0.0',
    headVersion: '1.0.1',
    sites: consistentSites,
    registeredInMarketplace: true,
  });
  assert.deepEqual(checks.map((c) => c.status), ['pass', 'pass']);
  assert.equal(summarize('v3', ['demo'], checks).ok, true);
});

test('evaluatePlugin：改了插件但没升版 → 失败', () => {
  const checks = evaluatePlugin({
    name: 'demo',
    isNew: false,
    baseVersion: '1.0.0',
    headVersion: '1.0.0',
    sites: consistentSites.map((s) => ({ ...s, version: '1.0.0' })),
    registeredInMarketplace: true,
  });
  const bump = checks.find((c) => c.id === 'version-bump:demo');
  assert.equal(bump.status, 'fail');
  assert.match(bump.message, /没升/);
  assert.equal(summarize('v3', ['demo'], checks).ok, false);
});

test('evaluatePlugin：版本号倒退 → 失败', () => {
  const checks = evaluatePlugin({
    name: 'demo',
    isNew: false,
    baseVersion: '2.0.0',
    headVersion: '1.9.9',
    sites: consistentSites.map((s) => ({ ...s, version: '1.9.9' })),
    registeredInMarketplace: true,
  });
  assert.equal(checks.find((c) => c.id === 'version-bump:demo').status, 'fail');
});

test('evaluatePlugin：新增插件不要求递增，只要求版本合法', () => {
  const checks = evaluatePlugin({
    name: 'demo',
    isNew: true,
    baseVersion: null,
    headVersion: '0.0.1',
    sites: consistentSites.map((s) => ({ ...s, version: '0.0.1' })),
    registeredInMarketplace: true,
  });
  assert.equal(checks.find((c) => c.id === 'version-bump:demo').status, 'pass');
  assert.equal(summarize('v3', ['demo'], checks).ok, true);
});

test('evaluatePlugin：位点不一致 → 失败并列出全部位点', () => {
  const checks = evaluatePlugin({
    name: 'demo',
    isNew: false,
    baseVersion: '1.0.0',
    headVersion: '1.0.1',
    sites: [
      { kind: 'claude-manifest', file: 'plugins/demo/.claude-plugin/plugin.json', version: '1.0.1' },
      { kind: 'codex-manifest', file: 'plugins/demo/.codex-plugin/plugin.json', version: '1.0.0' },
    ],
    registeredInMarketplace: true,
  });
  const consistency = checks.find((c) => c.id === 'manifest-consistency:demo');
  assert.equal(consistency.status, 'fail');
  assert.match(consistency.message, /\.codex-plugin\/plugin\.json = 1\.0\.0/);
  assert.equal(summarize('v3', ['demo'], checks).ok, false);
});

test('evaluatePlugin：仅 +build 后缀不同算一致（tdd-loop 场景）', () => {
  const checks = evaluatePlugin({
    name: 'demo',
    isNew: false,
    baseVersion: '3.3.3',
    headVersion: '3.3.6',
    sites: [
      { kind: 'claude-manifest', file: 'a', version: '3.3.6' },
      { kind: 'codex-manifest', file: 'b', version: '3.3.6+codex.20260914152732' },
    ],
    registeredInMarketplace: true,
  });
  assert.equal(checks.find((c) => c.id === 'manifest-consistency:demo').status, 'pass');
});

test('evaluatePlugin：位点版本非法 → 失败', () => {
  const checks = evaluatePlugin({
    name: 'demo',
    isNew: false,
    baseVersion: '1.0.0',
    headVersion: '1.0.1',
    sites: [{ kind: 'claude-manifest', file: 'a', version: 'not-a-version' }],
    registeredInMarketplace: true,
  });
  assert.equal(checks.find((c) => c.id === 'manifest-consistency:demo').status, 'fail');
});

test('evaluatePlugin：没登记进 marketplace → 仅告警，不阻断', () => {
  const checks = evaluatePlugin({
    name: 'demo',
    isNew: false,
    baseVersion: '1.0.0',
    headVersion: '1.0.1',
    sites: consistentSites,
    registeredInMarketplace: false,
  });
  const warn = checks.find((c) => c.status === 'warn');
  assert.ok(warn, '应有告警');
  assert.equal(summarize('v3', ['demo'], checks).ok, true, '告警不该让门禁红');
});

test('marketplaceEntryMatches：目录名与登记名不一致时按 source 兜底', () => {
  // 现网例子：目录 plugins/cosknow-plugin，marketplace 里登记名是 cosknow
  assert.equal(marketplaceEntryMatches({ name: 'cosknow', source: './plugins/cosknow-plugin' }, 'cosknow-plugin'), true);
  assert.equal(marketplaceEntryMatches({ name: 'demo', source: './plugins/demo' }, 'demo'), true);
  assert.equal(marketplaceEntryMatches({ name: 'other', source: './plugins/other' }, 'demo'), false);
  assert.equal(marketplaceEntryMatches({ name: 'ext', source: { source: 'git-subdir' } }, 'ext'), true, '外部插件按名字命中');
  assert.equal(marketplaceEntryMatches({ name: 'ext', source: { source: 'git-subdir' } }, 'ext-dir'), false);
  assert.equal(marketplaceEntryMatches(null, 'demo'), false);
});

// ---------------------------------------------------------------- 端到端

/** 在一个临时 git 仓库里跑一次门禁脚本，返回 { code, stdout }。 */
function runGate(repoDir, base, extraArgs = []) {
  try {
    const stdout = execFileSync(process.execPath, [SCRIPT, '--base', base, '--root', repoDir, ...extraArgs], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, stdout };
  } catch (error) {
    return { code: error.status, stdout: `${error.stdout ?? ''}${error.stderr ?? ''}` };
  }
}

function writeJson(absPath, value) {
  mkdirSync(dirname(absPath), { recursive: true });
  writeFileSync(absPath, `${JSON.stringify(value, null, 2)}\n`);
}

/** 造一个只有一个插件的最小仓库，返回 { dir, firstCommit }。 */
function makeScratchRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'gate-e2e-'));
  const run = (args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  run(['init', '-b', 'main']);
  run(['config', 'user.email', 'gate@test.local']);
  run(['config', 'user.name', 'gate test']);

  const version = '1.0.0';
  writeJson(join(dir, 'plugins', 'demo', '.claude-plugin', 'plugin.json'), { name: 'demo', version });
  writeJson(join(dir, 'plugins', 'demo', '.codex-plugin', 'plugin.json'), { name: 'demo', version });
  writeJson(join(dir, '.claude-plugin', 'marketplace.json'), {
    plugins: [{ name: 'demo', version, source: './plugins/demo' }],
  });
  writeJson(join(dir, '.codex-plugin', 'marketplace.json'), {
    plugins: [{ name: 'demo', version, source: './plugins/demo' }],
  });
  writeFileSync(join(dir, 'plugins', 'demo', 'README.md'), '# demo\n');
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: 'scratch', version: '3.0.0' }, null, 2)}\n`);

  run(['add', '-A']);
  run(['commit', '-m', 'init']);
  return { dir, firstCommit: run(['rev-parse', 'HEAD']).trim() };
}

test('端到端：改了插件不升版 → 门禁拦截', () => {
  const { dir, firstCommit } = makeScratchRepo();
  try {
    writeFileSync(join(dir, 'plugins', 'demo', 'README.md'), '# demo\n改了点东西\n');
    const result = runGate(dir, firstCommit);
    assert.equal(result.code, 1, result.stdout);
    assert.match(result.stdout, /cospowers|demo/);
    assert.match(result.stdout, /没升/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端：升版只改一个位点 → 门禁拦截不一致', () => {
  const { dir, firstCommit } = makeScratchRepo();
  try {
    writeFileSync(join(dir, 'plugins', 'demo', 'README.md'), '# demo\n改了点东西\n');
    // 只动 claude manifest，故意漏掉 codex manifest 与两个 marketplace
    writeJson(join(dir, 'plugins', 'demo', '.claude-plugin', 'plugin.json'), { name: 'demo', version: '1.0.1' });
    const result = runGate(dir, firstCommit);
    assert.equal(result.code, 1, result.stdout);
    assert.match(result.stdout, /不一致/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端：改插件并升齐所有位点 → 门禁通过', () => {
  const { dir, firstCommit } = makeScratchRepo();
  try {
    writeFileSync(join(dir, 'plugins', 'demo', 'README.md'), '# demo\n改了点东西\n');
    const version = '1.0.1';
    writeJson(join(dir, 'plugins', 'demo', '.claude-plugin', 'plugin.json'), { name: 'demo', version });
    writeJson(join(dir, 'plugins', 'demo', '.codex-plugin', 'plugin.json'), { name: 'demo', version });
    writeJson(join(dir, '.claude-plugin', 'marketplace.json'), {
      plugins: [{ name: 'demo', version, source: './plugins/demo' }],
    });
    writeJson(join(dir, '.codex-plugin', 'marketplace.json'), {
      plugins: [{ name: 'demo', version, source: './plugins/demo' }],
    });
    const result = runGate(dir, firstCommit);
    assert.equal(result.code, 0, result.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端：只动插件之外的目录 → 门禁不介入', () => {
  const { dir, firstCommit } = makeScratchRepo();
  try {
    writeFileSync(join(dir, 'README.md'), '# 仓库说明\n');
    const result = runGate(dir, firstCommit);
    assert.equal(result.code, 0, result.stdout);
    assert.match(result.stdout, /（无）/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端：--base 指了不存在的 ref → 退出码 2，不静默通过', () => {
  const { dir } = makeScratchRepo();
  try {
    const result = runGate(dir, 'no-such-ref');
    assert.equal(result.code, 2);
    assert.match(result.stdout, /无法解析/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- freeze（合 develop 的模式）

test('evaluateFrozenSites：版本没动 → 通过', () => {
  const sites = [
    { kind: 'claude-manifest', file: 'plugins/demo/.claude-plugin/plugin.json', version: '1.0.0' },
    { kind: 'claude-marketplace', file: '.claude-plugin/marketplace.json', version: '1.0.0' },
  ];
  const checks = evaluateFrozenSites({ name: 'demo', isNew: false, baseSites: sites, sites });
  assert.equal(checks.length, 1);
  assert.equal(checks[0].status, 'pass');
});

test('evaluateFrozenSites：动了一个位点 → 拦截并点名位点', () => {
  const baseSites = [
    { kind: 'claude-manifest', file: 'plugins/demo/.claude-plugin/plugin.json', version: '1.0.0' },
    { kind: 'claude-marketplace', file: '.claude-plugin/marketplace.json', version: '1.0.0' },
  ];
  const sites = [
    { kind: 'claude-manifest', file: 'plugins/demo/.claude-plugin/plugin.json', version: '1.0.1' },
    { kind: 'claude-marketplace', file: '.claude-plugin/marketplace.json', version: '1.0.0' },
  ];
  const checks = evaluateFrozenSites({ name: 'demo', isNew: false, baseSites, sites });
  assert.equal(checks[0].status, 'fail');
  assert.match(checks[0].message, /不要改版本号/);
  assert.match(checks[0].message, /1\.0\.0 → 1\.0\.1/);
});

test('evaluateFrozenSites：位点在基线里有、现在没了 → 拦截', () => {
  const baseSites = [
    { kind: 'claude-manifest', file: 'plugins/demo/.claude-plugin/plugin.json', version: '1.0.0' },
    { kind: 'claude-marketplace', file: '.claude-plugin/marketplace.json', version: '1.0.0' },
  ];
  const sites = [{ kind: 'claude-manifest', file: 'plugins/demo/.claude-plugin/plugin.json', version: '1.0.0' }];
  const checks = evaluateFrozenSites({ name: 'demo', isNew: false, baseSites, sites });
  assert.equal(checks[0].status, 'fail');
  assert.match(checks[0].message, /现在没了/);
});

test('evaluateFrozenSites：只有 +build 元数据变了 → 不算改版本号', () => {
  const baseSites = [{ kind: 'claude-manifest', file: 'a', version: '3.3.6' }];
  const sites = [{ kind: 'claude-manifest', file: 'a', version: '3.3.6+codex.20260914152732' }];
  const checks = evaluateFrozenSites({ name: 'demo', isNew: false, baseSites, sites });
  assert.equal(checks[0].status, 'pass');
});

test('evaluateFrozenSites：新增插件（基线为空）→ 不拦', () => {
  const checks = evaluateFrozenSites({
    name: 'demo', isNew: true, baseSites: [], sites: [{ kind: 'claude-manifest', file: 'a', version: '1.0.0' }],
  });
  assert.equal(checks[0].status, 'pass');
  assert.match(checks[0].message, /新增插件/);
});

// 合回豁免：发完版把 v3 合回 develop 时，v3 的升版会一起过来

const RELEASE_BASE = [
  { kind: 'claude-manifest', file: 'plugins/demo/.claude-plugin/plugin.json', version: '1.0.0' },
  { kind: 'claude-marketplace', file: '.claude-plugin/marketplace.json', version: '1.0.0' },
];
const RELEASE_SITES = [
  { kind: 'claude-manifest', file: 'plugins/demo/.claude-plugin/plugin.json', version: '1.0.1' },
  { kind: 'claude-marketplace', file: '.claude-plugin/marketplace.json', version: '1.0.1' },
];

test('evaluateFrozenSites：升版与发布分支一致 → 放行（合回）', () => {
  const checks = evaluateFrozenSites({
    name: 'demo',
    isNew: false,
    baseSites: RELEASE_BASE,
    sites: RELEASE_SITES,
    releaseSites: RELEASE_SITES,
    releaseRef: 'v3',
  });
  assert.equal(checks[0].status, 'pass');
  assert.match(checks[0].message, /发布分支 v3 一致/);
  assert.match(checks[0].message, /1\.0\.0 → 1\.0\.1/);
});

test('evaluateFrozenSites：自己造的号（发布分支上没有）→ 照样拦', () => {
  const checks = evaluateFrozenSites({
    name: 'demo',
    isNew: false,
    baseSites: RELEASE_BASE,
    sites: [
      { kind: 'claude-manifest', file: 'plugins/demo/.claude-plugin/plugin.json', version: '1.0.2' },
      { kind: 'claude-marketplace', file: '.claude-plugin/marketplace.json', version: '1.0.2' },
    ],
    releaseSites: RELEASE_SITES, // 发布分支上是 1.0.1，对不上
    releaseRef: 'v3',
  });
  assert.equal(checks[0].status, 'fail');
  assert.match(checks[0].message, /不要改版本号/);
});

test('evaluateFrozenSites：只带过来一部分（另一位点对不上）→ 拦，且点的是那位', () => {
  const checks = evaluateFrozenSites({
    name: 'demo',
    isNew: false,
    baseSites: RELEASE_BASE,
    sites: [
      { kind: 'claude-manifest', file: 'plugins/demo/.claude-plugin/plugin.json', version: '1.0.1' },
      { kind: 'claude-marketplace', file: '.claude-plugin/marketplace.json', version: '1.0.9' },
    ],
    releaseSites: RELEASE_SITES,
    releaseRef: 'v3',
  });
  assert.equal(checks[0].status, 'fail');
  assert.match(checks[0].message, /marketplace\.json：1\.0\.0 → 1\.0\.9/);
  assert.doesNotMatch(checks[0].message, /plugin\.json：1\.0\.0 → 1\.0\.1/);
});

test('evaluateFrozenSites：没给发布分支 ref → 不豁免', () => {
  const checks = evaluateFrozenSites({
    name: 'demo',
    isNew: false,
    baseSites: RELEASE_BASE,
    sites: RELEASE_SITES,
    releaseSites: RELEASE_SITES,
    releaseRef: null,
  });
  assert.equal(checks[0].status, 'fail');
});

test('evaluateFrozenSites：+build 差异与发布分支比对时同样忽略', () => {
  const checks = evaluateFrozenSites({
    name: 'demo',
    isNew: false,
    baseSites: [{ kind: 'claude-manifest', file: 'a', version: '3.3.9' }],
    sites: [{ kind: 'claude-manifest', file: 'a', version: '3.3.10+codex.20261015' }],
    releaseSites: [{ kind: 'claude-manifest', file: 'a', version: '3.3.10' }],
    releaseRef: 'v3',
  });
  assert.equal(checks[0].status, 'pass');
});

test('evaluateRepoVersionFrozen：仓库版本动了 → 拦截', () => {
  assert.equal(evaluateRepoVersionFrozen('3.0.0', '3.0.0')[0].status, 'pass');
  const checks = evaluateRepoVersionFrozen('3.0.0', '3.0.1');
  assert.equal(checks[0].status, 'fail');
  assert.match(checks[0].message, /3\.0\.0 → 3\.0\.1/);
});

test('evaluateRepoVersionFrozen：与发布分支一致 → 放行（合回）', () => {
  const checks = evaluateRepoVersionFrozen('3.0.5', '3.0.6', '3.0.6', 'v3');
  assert.equal(checks[0].status, 'pass');
  assert.match(checks[0].message, /发布分支 v3 一致/);
  // 发布分支上是别的号 → 照样拦
  assert.equal(evaluateRepoVersionFrozen('3.0.5', '3.0.9', '3.0.6', 'v3')[0].status, 'fail');
});

test('端到端 freeze：改插件不升版 → 通过', () => {
  const { dir, firstCommit } = makeScratchRepo();
  try {
    writeFileSync(join(dir, 'plugins', 'demo', 'README.md'), '# demo\n改了点东西\n');
    const result = runGate(dir, firstCommit, ['--mode', 'freeze']);
    assert.equal(result.code, 0, result.stdout);
    assert.match(result.stdout, /没动版本号/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端 freeze：改插件并升齐各位点 → 照样拦截', () => {
  const { dir, firstCommit } = makeScratchRepo();
  try {
    writeFileSync(join(dir, 'plugins', 'demo', 'README.md'), '# demo\n改了点东西\n');
    const version = '1.0.1';
    writeJson(join(dir, 'plugins', 'demo', '.claude-plugin', 'plugin.json'), { name: 'demo', version });
    writeJson(join(dir, 'plugins', 'demo', '.codex-plugin', 'plugin.json'), { name: 'demo', version });
    writeJson(join(dir, '.claude-plugin', 'marketplace.json'), {
      plugins: [{ name: 'demo', version, source: './plugins/demo' }],
    });
    writeJson(join(dir, '.codex-plugin', 'marketplace.json'), {
      plugins: [{ name: 'demo', version, source: './plugins/demo' }],
    });
    const result = runGate(dir, firstCommit, ['--mode', 'freeze']);
    assert.equal(result.code, 1, result.stdout);
    assert.match(result.stdout, /不要改版本号/);
    assert.match(result.stdout, /版本由维护者在合到 v3 时统一推进/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端 freeze：只改仓库版本号 → 拦截', () => {
  const { dir, firstCommit } = makeScratchRepo();
  try {
    writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: 'scratch', version: '3.0.1' }, null, 2)}\n`);
    const result = runGate(dir, firstCommit, ['--mode', 'freeze']);
    assert.equal(result.code, 1, result.stdout);
    assert.match(result.stdout, /仓库版本号被改动/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端 freeze：新增插件 → 冻结不拦（但要求登记 marketplace）', () => {
  const { dir, firstCommit } = makeScratchRepo();
  try {
    const version = '0.1.0';
    writeJson(join(dir, 'plugins', 'fresh', '.claude-plugin', 'plugin.json'), { name: 'fresh', version });
    writeJson(join(dir, 'plugins', 'fresh', '.codex-plugin', 'plugin.json'), { name: 'fresh', version });
    const result = runGate(dir, firstCommit, ['--mode', 'freeze']);
    assert.equal(result.code, 0, result.stdout);
    assert.match(result.stdout, /新增插件/);
    assert.match(result.stdout, /找不到它的条目/, '没登记 marketplace 应有告警');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端 freeze：--mode 拼错 → 退出码 2，不静默通过', () => {
  const { dir, firstCommit } = makeScratchRepo();
  try {
    const result = runGate(dir, firstCommit, ['--mode', 'frozen']);
    assert.equal(result.code, 2);
    assert.match(result.stdout, /只支持/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- 端到端：发版合回
//
// 发完版把 v3 合回 develop：版本号是随合回过来的，freeze 不该拦（发版手册的要求）。

/** 给 scratch 仓库升齐 demo 的四个插件位点 + 仓库版本。 */
function bumpDemo(dir, version, repoVersion) {
  writeJson(join(dir, 'plugins', 'demo', '.claude-plugin', 'plugin.json'), { name: 'demo', version });
  writeJson(join(dir, 'plugins', 'demo', '.codex-plugin', 'plugin.json'), { name: 'demo', version });
  writeJson(join(dir, '.claude-plugin', 'marketplace.json'), {
    plugins: [{ name: 'demo', version, source: './plugins/demo' }],
  });
  writeJson(join(dir, '.codex-plugin', 'marketplace.json'), {
    plugins: [{ name: 'demo', version, source: './plugins/demo' }],
  });
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: 'scratch', version: repoVersion }, null, 2)}\n`);
}

/** 造一个带本地 `v3` 分支的仓库：v3 上已升到 1.0.1 / 3.0.1，当前分支把同样的升版带了过来。 */
function makeScratchRepoWithRelease() {
  const { dir, firstCommit } = makeScratchRepo();
  const run = (args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

  run(['checkout', '-b', 'v3']);
  bumpDemo(dir, '1.0.1', '3.0.1');
  run(['add', '-A']);
  run(['commit', '-m', 'release 1.0.1']);

  run(['checkout', 'main']);
  bumpDemo(dir, '1.0.1', '3.0.1'); // 等价于把 v3 合回 develop 带过来的版本
  run(['add', '-A']);
  run(['commit', '-m', 'merge v3 back']);
  const mergedCommit = run(['rev-parse', 'HEAD']).trim();

  return { dir, firstCommit, mergedCommit, run };
}

test('端到端 freeze：合回带来的升版（与 v3 一致）→ 放行', () => {
  const { dir, firstCommit } = makeScratchRepoWithRelease();
  try {
    const result = runGate(dir, firstCommit, ['--mode', 'freeze']);
    assert.equal(result.code, 0, result.stdout);
    assert.match(result.stdout, /发布分支：v3/);
    assert.match(result.stdout, /合回带来的/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端 freeze：合回之后又自己造号 → 照样拦', () => {
  const { dir, mergedCommit, run } = makeScratchRepoWithRelease();
  try {
    bumpDemo(dir, '1.0.2', '3.0.2'); // v3 还停在 1.0.1
    run(['add', '-A']);
    run(['commit', '-m', '自己造号']);
    const result = runGate(dir, mergedCommit, ['--mode', 'freeze']);
    assert.equal(result.code, 1, result.stdout);
    assert.match(result.stdout, /不要改版本号/);
    assert.match(result.stdout, /1\.0\.1 → 1\.0\.2/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('端到端 freeze：仓库里没有发布分支可参考 → 不豁免，照拦', () => {
  const { dir, firstCommit } = makeScratchRepo();
  try {
    bumpDemo(dir, '1.0.1', '3.0.1');
    const result = runGate(dir, firstCommit, ['--mode', 'freeze']);
    assert.equal(result.code, 1, result.stdout);
    assert.match(result.stdout, /未找到/);
    assert.match(result.stdout, /不要改版本号/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
