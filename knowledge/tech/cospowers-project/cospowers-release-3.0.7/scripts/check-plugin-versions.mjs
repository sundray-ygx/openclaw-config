#!/usr/bin/env node

/**
 * check-plugin-versions.mjs —— 插件版本号门禁（两种模式，对应两条分支）。
 *
 * 一、`--mode bump`（默认）—— 合并进 v3 的发布批次
 * 规则：只要 `plugins/<name>/` 下有改动（含 tests/、README.md），该插件的版本号就必须
 * 相对基线递增，且各声明位点的版本号必须一致。
 *
 * 二、`--mode freeze` —— 合并进 develop 的日常改动
 * 规则：日常开发**不许动版本号**。版本号由维护者在把 develop 合到 v3 时统一推进 ——
 * 多人并行开发时，各人改各自的版本号必然撞车（同一插件两处升到同一个号、或升号顺序
 * 冲突），所以把「改版本」这个动作收敛到发布那一次。
 * freeze 下：有改动的插件，其各位点版本必须与基线**逐一相同**（忽略 `+build` 元数据）；
 * 位点在基线里存在、现在被删掉也算改版本声明，同样阻断。新增插件天然没有基线，放行
 * （但仍要求位点一致、登记 marketplace）。
 *
 * freeze 有一个例外：**与发布分支（默认 v3）一致的升版放行** —— 发完版要把 v3 合回 develop，
 * v3 上的升版会随合回一起过来，那是「已发布」的事实，不是谁私自改号（判据是拿 head 的值去比
 * v3 的值，对不上照旧拦）。拿不到 v3 的 ref 时不豁免：宁可拦错，也不放行来历不明的升版。
 *
 * 一个插件的版本号散落在多个文件里，全部纳入校验：
 *   plugins/<name>/.claude-plugin/plugin.json   version    （权威位点，11 个插件都有）
 *   plugins/<name>/.codex-plugin/plugin.json    version    （11 个都有）
 *   plugins/<name>/cospowers.config.json        _version   （7 个有）
 *   plugins/<name>/package.json                 version    （2 个有）
 *   .claude-plugin/marketplace.json             plugins[].version
 *   .codex-plugin/marketplace.json              plugins[].version
 * （freeze 模式另外把仓库版本 package.json 的 version 也纳入「不许动」）
 *
 * 检查项：
 *   A 版本递增（阻断，bump）    —— 相对基线版本必须变大；基线不存在的插件视为新增，只要求版本号合法
 *   A' 版本冻结（阻断，freeze） —— 各位点版本必须与基线相同，且不许动仓库版本：见 evaluateFrozenSites
 *   B 位点一致（阻断）          —— 所有存在位点版本必须相同；仅允许末尾 `+build` 元数据不同
 *                                 （tdd-loop 的 `3.3.6` vs `3.3.6+codex.20260914152732` 是有意为之）
 *   C marketplace 登记（提示）  —— 有改动但没登记进 marketplace，只告警不阻断
 *
 * 用法：
 *   node scripts/check-plugin-versions.mjs [--mode bump|freeze] [--base <ref>] [--json] [--root <dir>]
 *
 * 基线解析顺序：--base → $CI_MERGE_REQUEST_DIFF_BASE_SHA → 对目标分支做 merge-base
 * （$CI_MERGE_REQUEST_TARGET_BRANCH_NAME，本地退回 origin/v3 → v3）。
 * 一个都解析不出来时以退出码 2 报错，绝不静默通过。
 *
 * 退出码：0 通过 / 1 检查失败 / 2 用法或环境错误
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PLUGINS_DIR = 'plugins';
const MANIFEST_REL = ['.claude-plugin', 'plugin.json'];

/** 插件目录内的声明位点 */
const LOCAL_SITES = [
  { file: ['.claude-plugin', 'plugin.json'], field: 'version', kind: 'claude-manifest', label: '.claude-plugin/plugin.json' },
  { file: ['.codex-plugin', 'plugin.json'], field: 'version', kind: 'codex-manifest', label: '.codex-plugin/plugin.json' },
  { file: ['cospowers.config.json'], field: '_version', kind: 'cospowers-config', label: 'cospowers.config.json' },
  { file: ['package.json'], field: 'version', kind: 'package-json', label: 'package.json' },
];

/** 仓库根的 marketplace 位点 */
const MARKETPLACES = [
  { file: '.claude-plugin/marketplace.json', kind: 'claude-marketplace' },
  { file: '.codex-plugin/marketplace.json', kind: 'codex-marketplace' },
];

const VERSION_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;

// ---------------------------------------------------------------- 纯函数

/**
 * 解析 semver，失败返回 null。
 * 只认 X.Y.Z 主干，`-prerelease` 与 `+build` 可选。
 */
export function parseVersion(raw) {
  if (typeof raw !== 'string') return null;
  const match = VERSION_RE.exec(raw.trim());
  if (!match) return null;
  return {
    raw: raw.trim(),
    numbers: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ?? null,
    build: match[5] ?? null,
  };
}

/** 只比较 X.Y.Z 主干，忽略 `-prerelease` 与 `+build`。任一方非法返回 null。 */
export function compareCore(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return null;
  for (let i = 0; i < 3; i += 1) {
    if (left.numbers[i] !== right.numbers[i]) return left.numbers[i] < right.numbers[i] ? -1 : 1;
  }
  return 0;
}

/** 一致性比较用的键：主干 + prerelease，刻意剥掉 `+build`。非法版本返回 null。 */
export function versionKey(raw) {
  const parsed = parseVersion(raw);
  if (!parsed) return null;
  const core = parsed.numbers.join('.');
  return parsed.prerelease ? `${core}-${parsed.prerelease}` : core;
}

/** 从一组仓库相对路径里抽出被动过的插件名。 */
export function extractChangedPluginNames(paths) {
  const names = new Set();
  for (const raw of paths) {
    const parts = String(raw).replaceAll('\\', '/').split('/');
    if (parts.length >= 2 && parts[0] === PLUGINS_DIR && parts[1]) names.add(parts[1]);
  }
  return [...names].sort();
}

/** 从 git -z 输出里切出路径列表（重命名会带出旧路径，一并保留以便识别）。 */
export function splitNulList(output) {
  return String(output).split('\0').filter((item) => item.length > 0);
}

/**
 * marketplace 的这条登记是不是就是这个插件。
 * 先按登记名匹配；目录名与登记名不一致时（如 `plugins/cosknow-plugin` 登记为 `cosknow`），
 * 再按 source 路径兜底 —— 否则会误报「没登记」，也会漏掉 marketplace 位点的版本比对。
 */
export function marketplaceEntryMatches(entry, pluginName) {
  if (!entry) return false;
  if (entry.name === pluginName) return true;
  if (typeof entry.source !== 'string') return false;
  const source = entry.source.trim().replace(/^\.\//, '').replace(/\/+$/, '');
  return source === `${PLUGINS_DIR}/${pluginName}`;
}

/**
 * 解析 `git status --porcelain -z`：返回工作区里被改动的路径。
 * 格式为 `XY <path>\0`，重命名/复制额外跟一个 `<oldPath>\0`。删除的条目跳过。
 * 工作区改动也纳入检测，本地跑（未提交时）才有意义；CI 里工作区即 HEAD，等价。
 */
export function parsePorcelainZ(output) {
  const parts = splitNulList(output);
  const paths = [];
  for (let i = 0; i < parts.length; i += 1) {
    const record = parts[i];
    if (record.length < 4) continue;
    const status = record.slice(0, 2);
    const path = record.slice(3);
    if (status.includes('R') || status.includes('C')) {
      const oldPath = parts[i + 1];
      i += 1;
      if (oldPath) paths.push(oldPath);
    }
    if (status.includes('D')) continue;
    paths.push(path);
  }
  return paths;
}

/** 收集某插件在磁盘上的全部版本声明位点。 */
export function collectDeclarationSites(rootDir, pluginName) {
  const sites = [];
  const pluginDir = join(rootDir, PLUGINS_DIR, pluginName);

  for (const site of LOCAL_SITES) {
    const absPath = join(pluginDir, ...site.file);
    if (!existsSync(absPath)) continue;
    const json = readJson(absPath);
    if (!json || typeof json[site.field] !== 'string') continue;
    sites.push({
      kind: site.kind,
      file: `${PLUGINS_DIR}/${pluginName}/${site.label}`,
      version: json[site.field],
    });
  }

  for (const marketplace of MARKETPLACES) {
    const absPath = join(rootDir, ...marketplace.file.split('/'));
    if (!existsSync(absPath)) continue;
    const json = readJson(absPath);
    const entry = json?.plugins?.find((item) => marketplaceEntryMatches(item, pluginName));
    if (!entry) continue;
    // 外部插件（source 是 git-subdir 之类的对象）仓库内没有对应目录，
    // 版本由上游仓库自己管，不在这里校验。
    if (typeof entry.source !== 'string') continue;
    sites.push({
      kind: marketplace.kind,
      file: marketplace.file,
      version: typeof entry.version === 'string' ? entry.version : null,
    });
  }

  return sites;
}

/**
 * 检查 B：各位点版本一致（两个模式共用）。
 * @param {string} name
 * @param {Array<{kind: string, file: string, version: string|null}>} sites
 */
export function evaluateSitesConsistency(name, sites) {
  const id = `manifest-consistency:${name}`;
  const invalid = sites.filter((site) => versionKey(site.version) === null);
  const keys = new Set(sites.map((site) => versionKey(site.version)).filter((key) => key !== null));

  if (invalid.length > 0) {
    return [{
      id,
      status: 'fail',
      message: `${name}: 以下位点版本号缺失或非法：`
        + invalid.map((site) => `${site.file}=${JSON.stringify(site.version)}`).join('、'),
      details: { plugin: name, sites },
    }];
  }
  if (keys.size > 1) {
    const rendered = sites.map((site) => `  ${site.file} = ${site.version}`).join('\n');
    return [{
      id,
      status: 'fail',
      message: `${name}: 各位点版本号不一致（忽略 +build 后仍有 ${keys.size} 种）：\n${rendered}`,
      details: { plugin: name, sites, distinct: [...keys].sort() },
    }];
  }
  return [{
    id,
    status: 'pass',
    message: `${name}: ${sites.length} 个声明位点版本一致（${[...keys][0] ?? '无'}）`,
    details: { plugin: name, sites },
  }];
}

/** 检查 C：marketplace 登记（提示，两个模式共用）。 */
export function evaluateMarketplaceRegistered(name, registeredInMarketplace) {
  if (registeredInMarketplace) return [];
  return [{
    id: `marketplace-registered:${name}`,
    status: 'warn',
    message: `${name}: 有改动但两个 marketplace.json 里都找不到它的条目，用户可能装不到，请确认是否漏登记`,
    details: { plugin: name },
  }];
}

/**
 * 对单个插件产出检查结果（bump 模式）。
 * @param {{name: string, isNew: boolean, baseVersion: string|null, headVersion: string|null,
 *          sites: Array<{kind: string, file: string, version: string|null}>,
 *          registeredInMarketplace: boolean}} input
 */
export function evaluatePlugin(input) {
  const { name, isNew, baseVersion, headVersion, sites, registeredInMarketplace } = input;
  const checks = [];

  // --- 检查 A：版本必须递增 ---
  const bumpId = `version-bump:${name}`;
  if (headVersion === null || parseVersion(headVersion) === null) {
    checks.push({
      id: bumpId,
      status: 'fail',
      message: `${name}: 权威位点 plugins/${name}/.claude-plugin/plugin.json 的版本号缺失或非法（读到 ${JSON.stringify(headVersion)}）`,
      details: { plugin: name, headVersion },
    });
  } else if (isNew) {
    checks.push({
      id: bumpId,
      status: 'pass',
      message: `${name}: 新增插件，版本 ${headVersion}`,
      details: { plugin: name, headVersion, isNew: true },
    });
  } else if (compareCore(headVersion, baseVersion) <= 0) {
    checks.push({
      id: bumpId,
      status: 'fail',
      message: `${name}: 插件有改动但版本号没升 —— 基线 ${baseVersion} → 当前 ${headVersion}。`
        + `请把 plugins/${name}/ 下所有声明位点升到大于 ${baseVersion} 的版本`,
      details: { plugin: name, baseVersion, headVersion },
    });
  } else {
    checks.push({
      id: bumpId,
      status: 'pass',
      message: `${name}: 版本已升 ${baseVersion} → ${headVersion}`,
      details: { plugin: name, baseVersion, headVersion },
    });
  }

  checks.push(...evaluateSitesConsistency(name, sites));
  checks.push(...evaluateMarketplaceRegistered(name, registeredInMarketplace));

  return checks;
}

// ---------------------------------------------------------------- freeze（合 develop 用的模式）

/**
 * freeze 模式：禁止改动版本号。位点对不上的地方在这里逐条报出来。
 *
 * 例外：`releaseSites`（发布分支同一组位点）里的版本与 head 一致时，算「合回带来的升版」放行 ——
 * 发完版把 v3 合回 develop 会把 v3 的升版一起带过来，那是已发布的事实。判据是拿 head 的值去比
 * 发布分支的值：对不上照旧拦。没给 `releaseRef` 时不豁免。
 */
export function evaluateFrozenSites(input) {
  const { name, isNew, baseSites, sites, releaseSites = [], releaseRef = null } = input;
  const checks = [];
  const id = `version-freeze:${name}`;
  const headByFile = new Map(sites.map((site) => [site.file, site]));
  const releaseByFile = new Map(releaseSites.map((site) => [site.file, site.version]));

  if (isNew) {
    checks.push({
      id,
      status: 'pass',
      message: `${name}: 新增插件（基线里没有），不校验版本冻结`,
      details: { plugin: name, isNew: true },
    });
    return checks;
  }

  const problems = [];
  const syncedFromRelease = [];
  for (const baseSite of baseSites) {
    if (baseSite.version === null || baseSite.version === undefined) continue;
    const headSite = headByFile.get(baseSite.file);
    if (!headSite) {
      problems.push(`${baseSite.file}：基线里有这个位点（${baseSite.version}），现在没了`);
      continue;
    }
    // 比 versionKey：`+build` 元数据（codex 构建时间戳）不算改版本号，与检查 B 同口径
    const same = versionKey(headSite.version) === versionKey(baseSite.version);
    if (same) continue;

    // 与发布分支一致 → 合回带来的升版，放行
    const releaseVersion = releaseByFile.get(baseSite.file);
    if (releaseRef && typeof releaseVersion === 'string' && headSite.version !== null
      && versionKey(headSite.version) === versionKey(releaseVersion)) {
      syncedFromRelease.push(
        `${baseSite.file}：${baseSite.version} → ${headSite.version}（与 ${releaseRef} 一致）`,
      );
      continue;
    }

    problems.push(`${baseSite.file}：${baseSite.version} → ${headSite.version === null ? '(缺失)' : headSite.version}`);
  }

  if (problems.length === 0) {
    if (syncedFromRelease.length > 0) {
      checks.push({
        id,
        status: 'pass',
        message: `${name}: 升版与发布分支 ${releaseRef} 一致（合回带来的），放行\n`
          + syncedFromRelease.map((line) => `  · ${line}`).join('\n'),
        details: { plugin: name, releaseRef, syncedFromRelease },
      });
    } else {
      const shown = baseSites.find((site) => site.version)?.version ?? '-';
      checks.push({
        id,
        status: 'pass',
        message: `${name}: 没动版本号（仍是 ${shown}）`,
        details: { plugin: name, sites: baseSites },
      });
    }
  } else {
    checks.push({
      id,
      status: 'fail',
      message: `${name}: 日常开发不要改版本号 —— 版本由维护者在合到 v3 时统一推进。\n`
        + problems.map((line) => `  · ${line}`).join('\n')
        + `\n  请把版本号改回基线值（改动本身照常合入 develop）`,
      details: { plugin: name, problems },
    });
  }
  return checks;
}

/**
 * freeze 模式：仓库版本（根 package.json 的 version）同样由发布时统一递增。
 * 与发布分支一致的升版同样放行 —— 理由见 evaluateFrozenSites 的例外说明。
 */
export function evaluateRepoVersionFrozen(baseVersion, headVersion, releaseVersion, releaseRef = 'v3') {
  const id = 'version-freeze:repo';
  if (baseVersion === headVersion) {
    return [{
      id,
      status: 'pass',
      message: `仓库版本（package.json）没动（仍是 ${headVersion ?? '-'}）`,
      details: { baseVersion, headVersion },
    }];
  }
  const synced = typeof releaseVersion === 'string'
    && versionKey(releaseVersion) !== null
    && versionKey(releaseVersion) === versionKey(headVersion);
  if (synced) {
    return [{
      id,
      status: 'pass',
      message: `仓库版本（package.json）${baseVersion ?? '-'} → ${headVersion} `
        + `与发布分支 ${releaseRef} 一致（合回带来的），放行`,
      details: { baseVersion, headVersion, releaseRef, releaseVersion },
    }];
  }
  return [{
    id,
    status: 'fail',
    message: '仓库版本号被改动 —— package.json 的 version '
      + `${baseVersion ?? '(缺失)'} → ${headVersion ?? '(缺失)'}。`
      + '它和插件版本一样，由维护者在合到 v3、准备发版时统一递增',
    details: { baseVersion, headVersion },
  }];
}

/** 汇总 checks 成报告对象。 */
export function summarize(base, changedPlugins, checks) {  const summary = { pass: 0, warn: 0, fail: 0 };
  for (const check of checks) {
    if (check.status in summary) summary[check.status] += 1;
  }
  return {
    ok: summary.fail === 0,
    base,
    changedPlugins,
    checks,
    summary,
  };
}

// ---------------------------------------------------------------- 环境读取

function readJson(absPath) {
  try {
    return JSON.parse(readFileSync(absPath, 'utf8'));
  } catch {
    return null;
  }
}

/** 读基线处某文件并解析 JSON；文件不存在或不是 JSON 返回 null。 */
function readBaseJson(rootDir, baseRef, relPath) {
  const raw = gitQuiet(rootDir, ['show', `${baseRef}:${relPath}`]);
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** 读根 package.json 的仓库版本（head 在磁盘、base 用 git show）。 */
export function readRepoVersion(rootDir, baseRef) {
  const headJson = readJson(join(rootDir, 'package.json'));
  const baseJson = readBaseJson(rootDir, baseRef, 'package.json');
  return {
    baseVersion: typeof baseJson?.version === 'string' ? baseJson.version : undefined,
    headVersion: typeof headJson?.version === 'string' ? headJson.version : undefined,
  };
}

function git(rootDir, args) {
  return execFileSync('git', args, {
    cwd: rootDir,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function gitQuiet(rootDir, args) {
  try {
    return git(rootDir, args);
  } catch {
    return null;
  }
}

function revExists(rootDir, ref) {
  // 以 `-` 开头的 ref 会被 git 当成选项，一律拒绝
  if (typeof ref !== 'string' || ref === '' || ref.startsWith('-')) return false;
  return gitQuiet(rootDir, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]) !== null;
}

/**
 * 基线解析：--base → GitLab MR 的 diff base → 目标分支 merge-base。
 * 全部失败返回 null，由调用方以退出码 2 收场。
 */
export function resolveBaseRef(rootDir, explicitBase, env = process.env) {
  if (explicitBase) {
    return revExists(rootDir, explicitBase)
      ? { ref: explicitBase, source: '--base' }
      : { error: `--base 指定的 ref 无法解析：${explicitBase}` };
  }

  const diffBase = env.CI_MERGE_REQUEST_DIFF_BASE_SHA;
  if (diffBase && revExists(rootDir, diffBase)) {
    return { ref: diffBase, source: 'CI_MERGE_REQUEST_DIFF_BASE_SHA' };
  }

  const target = env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME;
  const candidates = [
    target && `origin/${target}`,
    target,
    'origin/v3',
    'v3',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (!revExists(rootDir, candidate)) continue;
    const merged = gitQuiet(rootDir, ['merge-base', candidate, 'HEAD']);
    if (merged === null) continue;
    return { ref: merged.trim(), source: `merge-base(${candidate}, HEAD)` };
  }

  return {
    error: '无法确定比较基线。请在 MR 流水线里运行，或用 --base <ref> 显式指定（例如 --base origin/v3）。',
  };
}

/**
 * 解析「发布分支」的 ref（默认 v3）—— freeze 模式的合回豁免拿它比对版本号。
 * 顺序：`--release` → `origin/v3` → `v3`；一个都找不到时返回 `{ ref: null }`（不豁免，宁可拦错）。
 */
export function resolveReleaseRef(rootDir, explicitRef) {
  const candidates = [
    explicitRef ? { ref: explicitRef, source: '--release' } : null,
    explicitRef ? null : { ref: 'origin/v3', source: 'origin/v3' },
    explicitRef ? null : { ref: 'v3', source: 'v3' },
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (revExists(rootDir, candidate.ref)) return candidate;
  }
  return { ref: null, source: null };
}

/** 识别本次改动涉及的插件（已提交的 diff + 工作区未提交改动）。 */
export function detectChangedPlugins(rootDir, baseRef) {
  const paths = [];

  const committed = gitQuiet(rootDir, [
    'diff', '--name-only', '--diff-filter=ACMR', '-z', `${baseRef}...HEAD`, '--', `${PLUGINS_DIR}/`,
  ]);
  if (committed !== null) paths.push(...splitNulList(committed));

  const worktree = gitQuiet(rootDir, [
    'status', '--porcelain', '-z', '--untracked-files=all', '--', `${PLUGINS_DIR}/`,
  ]);
  if (worktree !== null) paths.push(...parsePorcelainZ(worktree));

  return extractChangedPluginNames(paths)
    .filter((name) => existsSync(join(rootDir, PLUGINS_DIR, name, ...MANIFEST_REL)));
}

/** 读插件在基线处的权威版本号；基线里没有该插件时返回 null。 */
export function readBaseVersion(rootDir, baseRef, pluginName) {
  const relPath = `${PLUGINS_DIR}/${pluginName}/${MANIFEST_REL.join('/')}`;
  const raw = gitQuiet(rootDir, ['show', `${baseRef}:${relPath}`]);
  if (raw === null) return null;
  try {
    const json = JSON.parse(raw);
    return typeof json.version === 'string' ? json.version : null;
  } catch {
    return null;
  }
}

/**
 * 收集某插件在基线处的全部版本声明位点，结构与 collectDeclarationSites 对齐。
 * 供 freeze 模式逐位点比对；插件在基线里不存在时返回空数组。
 */
export function collectBaseSites(rootDir, baseRef, pluginName) {
  const sites = [];

  for (const site of LOCAL_SITES) {
    const json = readBaseJson(rootDir, baseRef, `${PLUGINS_DIR}/${pluginName}/${site.file.join('/')}`);
    if (!json || typeof json[site.field] !== 'string') continue;
    sites.push({
      kind: site.kind,
      file: `${PLUGINS_DIR}/${pluginName}/${site.label}`,
      version: json[site.field],
    });
  }

  for (const marketplace of MARKETPLACES) {
    const json = readBaseJson(rootDir, baseRef, marketplace.file);
    const entry = json?.plugins?.find((item) => marketplaceEntryMatches(item, pluginName));
    if (!entry || typeof entry.source !== 'string') continue;
    sites.push({
      kind: marketplace.kind,
      file: marketplace.file,
      version: typeof entry.version === 'string' ? entry.version : null,
    });
  }

  return sites;
}

function readHeadVersion(rootDir, pluginName) {
  const json = readJson(join(rootDir, PLUGINS_DIR, pluginName, ...MANIFEST_REL));
  return typeof json?.version === 'string' ? json.version : null;
}

function isRegisteredInMarketplace(rootDir, pluginName) {
  for (const marketplace of MARKETPLACES) {
    const absPath = join(rootDir, ...marketplace.file.split('/'));
    if (!existsSync(absPath)) continue;
    const json = readJson(absPath);
    if (json?.plugins?.some((item) => marketplaceEntryMatches(item, pluginName))) return true;
  }
  return false;
}

// ---------------------------------------------------------------- CLI

const MODES = ['bump', 'freeze'];

function parseArgs(argv) {
  const options = { base: null, json: false, root: null, mode: 'bump', release: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') options.json = true;
    else if (arg === '--base') {
      options.base = argv[i + 1];
      i += 1;
      if (!options.base) throw new Error('--base 后面缺少 ref');
    } else if (arg.startsWith('--base=')) options.base = arg.slice('--base='.length);
    else if (arg === '--release') {
      options.release = argv[i + 1];
      i += 1;
      if (!options.release) throw new Error('--release 后面缺少 ref');
    } else if (arg.startsWith('--release=')) options.release = arg.slice('--release='.length);
    else if (arg === '--mode') {
      options.mode = argv[i + 1];
      i += 1;
      if (!options.mode) throw new Error('--mode 后面缺少模式');
    } else if (arg.startsWith('--mode=')) options.mode = arg.slice('--mode='.length);
    else if (arg === '--root') {
      options.root = argv[i + 1];
      i += 1;
      if (!options.root) throw new Error('--root 后面缺少目录');
    } else if (arg.startsWith('--root=')) options.root = arg.slice('--root='.length);
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`未知参数：${arg}`);
  }
  if (!MODES.includes(options.mode)) {
    throw new Error(`--mode 只支持 ${MODES.join(' / ')}，收到 ${JSON.stringify(options.mode)}`);
  }
  return options;
}

const USAGE = `用法：node scripts/check-plugin-versions.mjs [--mode bump|freeze] [--base <ref>] [--release <ref>] [--json] [--root <dir>]

  --mode <m>     bump（默认，合 v3：插件有改动必须升版、各位点一致）
                 freeze（合 develop：不许动版本号，版本由维护者在合到 v3 时统一推进）
  --base <ref>   比较基线，默认取 CI_MERGE_REQUEST_DIFF_BASE_SHA，其次对 v3 做 merge-base
  --release <ref> 发布分支，默认 origin/v3 → v3；freeze 下与它一致的升版视为合回带来的，放行
  --json         输出机器可读 JSON
  --root <dir>   仓库根目录，默认取脚本所在目录的上一级

两个模式都校验各位点（plugin.json / cospowers.config.json / package.json / marketplace）版本一致，
以及有改动却没登记进 marketplace 的提示。

freeze 的例外：发完版把 v3 合回 develop 时，v3 上的升版会一起过来 —— 这些位点的值只要与
发布分支一致就放行（拿 head 的值比发布分支的值，对不上照旧拦）。找不到发布分支时不豁免。`;

function renderReport(report) {
  const lines = [];
  lines.push(`模式：${report.mode}`
    + (report.mode === 'freeze' ? '（合 develop：不许动版本号）' : '（合 v3：有改动必须升版）'));
  lines.push(`基线：${report.base}`);
  if (report.mode === 'freeze') {
    lines.push(`发布分支：${report.releaseRef ?? '未找到（origin/v3、v3 都没有）—— 本次不做合回豁免'}`);
  }
  lines.push(`有改动的插件：${report.changedPlugins.length ? report.changedPlugins.join('、') : '（无）'}`);
  lines.push('');

  // freeze 模式下没有插件改动、只有仓库版本被改时，也要把结果打出来
  if (report.checks.length > 0) {
    lines.push('检查结果：');
    for (const check of report.checks) {
      const mark = check.status === 'pass' ? '  ✓' : check.status === 'warn' ? '  !' : '  ✗';
      const [head, ...rest] = check.message.split('\n');
      lines.push(`${mark} ${head}`);
      for (const line of rest) lines.push(`    ${line}`);
    }
    lines.push('');
  }

  const { pass, warn, fail } = report.summary;
  lines.push(`汇总：${pass} 通过、${warn} 告警、${fail} 失败`);
  if (fail > 0) {
    lines.push('');
    lines.push(report.mode === 'freeze'
      ? '门禁未通过：合到 develop 的改动不要改版本号 —— 版本由维护者在合到 v3 时统一推进。'
      : '门禁未通过：插件有改动就必须升版本号，且所有声明位点保持一致。');
  }
  return lines.join('\n');
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${USAGE}\n`);
    return 2;
  }

  if (options.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }

  const rootDir = resolve(options.root ?? join(dirname(fileURLToPath(import.meta.url)), '..'));

  let base;
  try {
    base = resolveBaseRef(rootDir, options.base);
  } catch (error) {
    process.stderr.write(`无法执行 git（${rootDir}）：${error.message}\n`);
    return 2;
  }
  if (base.error) {
    process.stderr.write(`${base.error}\n`);
    return 2;
  }

  let changedPlugins;
  let checks;
  // 发布分支只在 freeze 下有用（判定「合回带来的升版」）；bump 模式不去解析它
  const release = options.mode === 'freeze'
    ? resolveReleaseRef(rootDir, options.release)
    : { ref: null, source: null };
  try {
    changedPlugins = detectChangedPlugins(rootDir, base.ref);

    checks = [];
    if (options.mode === 'freeze') {
      const { baseVersion, headVersion } = readRepoVersion(rootDir, base.ref);
      const releaseRepo = release.ref ? readBaseJson(rootDir, release.ref, 'package.json') : null;
      checks.push(...evaluateRepoVersionFrozen(
        baseVersion,
        headVersion,
        typeof releaseRepo?.version === 'string' ? releaseRepo.version : undefined,
        release.ref ?? 'v3',
      ));
    }
    for (const name of changedPlugins) {
      const sites = collectDeclarationSites(rootDir, name);
      const registeredInMarketplace = isRegisteredInMarketplace(rootDir, name);
      if (options.mode === 'freeze') {
        const baseSites = collectBaseSites(rootDir, base.ref, name);
        checks.push(...evaluateFrozenSites({
          name,
          isNew: baseSites.length === 0,
          baseSites,
          sites,
          releaseSites: release.ref ? collectBaseSites(rootDir, release.ref, name) : [],
          releaseRef: release.ref,
        }));
        // 位点一致性与 marketplace 登记，两个模式共用
        checks.push(...evaluateSitesConsistency(name, sites));
        checks.push(...evaluateMarketplaceRegistered(name, registeredInMarketplace));
      } else {
        const baseVersion = readBaseVersion(rootDir, base.ref, name);
        checks.push(...evaluatePlugin({
          name,
          isNew: baseVersion === null,
          baseVersion,
          headVersion: readHeadVersion(rootDir, name),
          sites,
          registeredInMarketplace,
        }));
      }
    }
  } catch (error) {
    process.stderr.write(`检查过程出错：${error.message}\n`);
    return 2;
  }

  const report = {
    ...summarize(`${base.ref}（来自 ${base.source}）`, changedPlugins, checks),
    mode: options.mode,
    releaseRef: release.ref ?? null,
  };

  if (options.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else process.stdout.write(`${renderReport(report)}\n`);

  return report.ok ? 0 : 1;
}

// 仅在被直接执行时跑 CLI，被 import 时只暴露纯函数
const invokedDirectly = process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invokedDirectly) {
  process.exitCode = main(process.argv.slice(2));
}

export { main, MARKETPLACES, LOCAL_SITES };
