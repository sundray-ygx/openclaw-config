#!/usr/bin/env node

/**
 * bump-plugin-versions.mjs —— 发版时「统一推进插件版本号」这一步。
 *
 * 背景：一次发版要改三层版本号（仓库 / 插件 / 市场登记），一个插件的版本散在最多 6 个位点，
 * 手工改必然遗漏或撞车。本脚本**不重新实现任何判定**，全部复用
 * `scripts/check-plugin-versions.mjs` 导出的函数与常量 —— 那份实现就是门禁本尊，
 * 复用才能保证「脚本说升好了」与「门禁说升好了」永远同一套口径。
 *
 * 口径（与门禁的关系）：
 *   · 有改动的插件 = **只算已提交的**（`git diff <基线>...HEAD -- plugins/`）。门禁的
 *     detectChangedPlugins 还会算上工作区未提交改动；发版是发布动作，不该被别人的 WIP 带偏，
 *     所以这里刻意收窄。门禁跑在 CI 里、验收的是提交后的树，两边不会打架。
 *   · 目标版本**从基线版本算**（`bump(基线版本, 级别)`），不是从工作区当前值算 —— 门禁比的就是
 *     基线，且这样重跑得到同一个值（幂等）。
 *   · 位点当前值已**高于**目标值时**中止**，绝不静默降级（有人提前手工升过，得让维护者自己说清）。
 *   · 落盘后**跑一遍真门禁**（子进程调 check-plugin-versions.mjs --mode bump），不过则整批回滚。
 *
 * 用法：
 *   node scripts/bump-plugin-versions.mjs [--base <ref>] [--level patch|minor|major]
 *                                        [--plugin <名>=<级别>]... [--set <名>=<版本>]...
 *                                        [--repo-version <x.y.z>] [--keep-build]
 *                                        [--json] [--write] [--root <dir>]
 *
 *   不带 `--write` 只打印计划（dry-run）。级别默认 PATCH：`--level minor` 全局改级别，
 *   `--plugin demo=minor` 只改某个插件，`--set demo=9.9.9` 直接指定确切版本（优先级最高）。
 *   仓库版本默认取本批**最高**级别（本批有 MINOR 时仓库版本也 MINOR），`--repo-version` 覆盖。
 *   位点里带 `+build` 元数据（如 `3.3.9+codex.20260930`）默认**丢弃**后缀 —— 它描述的是旧产物
 *   的构建，主干一升就不再成立（先例 dca2c0e9 也是直接丢）；`--keep-build` 保留。
 *
 * 退出码：0 成功（dry-run 打印计划也算）/ 1 计划或自检失败（一个字节都不写）/ 2 用法或环境错误
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  LOCAL_SITES,
  MARKETPLACES,
  collectDeclarationSites,
  compareCore,
  evaluatePlugin,
  evaluateSitesConsistency,
  extractChangedPluginNames,
  marketplaceEntryMatches,
  parsePorcelainZ,
  parseVersion,
  readBaseVersion,
  readRepoVersion,
  resolveBaseRef,
  splitNulList,
} from './check-plugin-versions.mjs';

const PLUGINS_DIR = 'plugins';
const MANIFEST_REL = ['.claude-plugin', 'plugin.json'];
const LEVELS = ['patch', 'minor', 'major'];
const LEVEL_NAME = { patch: 'PATCH', minor: 'MINOR', major: 'MAJOR' };
const LEVEL_RANK = { patch: 0, minor: 1, major: 2 };
const TEXT_FILE_RE = /\.(mjs|cjs|js|ts|json|py|md|ya?ml|txt)$/;

// ---------------------------------------------------------------- 纯函数

/**
 * 按级别递增版本主干。prerelease 与 `+build` 默认丢弃（它们描述的是旧产物），
 * `keepBuild` 为真时保留原 `+build` 后缀。解析不了或级别非法返回 null。
 */
export function nextVersion(raw, level, keepBuild = false) {
  const parsed = parseVersion(raw);
  if (!parsed || !LEVELS.includes(level)) return null;
  const [major, minor, patch] = parsed.numbers;
  const bumped = level === 'major' ? [major + 1, 0, 0]
    : level === 'minor' ? [major, minor + 1, 0]
      : [major, minor, patch + 1];
  return `${bumped.join('.')}${keepBuild && parsed.build ? `+${parsed.build}` : ''}`;
}

/** 某个位点该写成什么：主干换目标值，`+build` 按开关决定留还是丢。 */
export function toSiteVersion(oldRaw, target, keepBuild) {
  const parsed = parseVersion(oldRaw);
  return keepBuild && parsed?.build ? `${target}+${parsed.build}` : target;
}

/**
 * 决断单个插件怎么处理（纯函数，好测）。返回 { action, target, reason }：
 *   new        —— 基线里没有这个插件（新增），不参与升版
 *   bad-target —— 算不出目标版本 / 当前版本不可解析
 *   ahead      —— 当前已高于目标：有人提前升过，中止（绝不降级）
 *   noop       —— 已在目标版本（重跑幂等）
 *   bump       —— 按目标升
 */
export function decideBump({ baseVersion, current, level, explicit, keepBuild = false }) {
  if (baseVersion === null || baseVersion === undefined) {
    return { action: 'new', target: null, reason: '基线里没有这个插件（新增插件，版本由首发决定）' };
  }
  const target = explicit ?? nextVersion(baseVersion, level, keepBuild);
  if (!target || !parseVersion(target)) {
    return { action: 'bad-target', target: null, reason: `算不出目标版本（基线 ${baseVersion}、级别 ${level}）` };
  }
  if (!parseVersion(current)) {
    return { action: 'bad-target', target, reason: `当前版本 ${JSON.stringify(current)} 不是合法版本号` };
  }
  const cmp = compareCore(current, target);
  if (cmp > 0) return { action: 'ahead', target, reason: `当前 ${current} 已高于目标 ${target}（基线 ${baseVersion}），不降级` };
  if (cmp === 0) return { action: 'noop', target, reason: `已在目标版本 ${target}` };
  return { action: 'bump', target, reason: `${baseVersion} → ${target}` };
}

/** 正则只匹配**键**，值一律用字符串相等比对 —— 值里可能有 `+`（正则量词）、`.` 等元字符。 */
function keyPattern(field) {
  return new RegExp(`"${field}"\\s*:\\s*"([^"]*)"`, 'g');
}

const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 逐字节不变量：行数、\r 数、BOM 都不能变（兑现 .gitattributes 的 LF 约定）。
 * 不再单独查「结尾换行」—— 它一变行数必变，行数那条已经覆盖。
 */
export function assertByteInvariants(before, after) {
  const check = (name, a, b) => {
    if (a !== b) throw new Error(`改写破坏了「${name}」不变量（${String(a)} → ${String(b)}），已中止`);
  };
  check('行数', before.split('\n').length, after.split('\n').length);
  check('\\r 数量', (before.match(/\r/g) ?? []).length, (after.match(/\r/g) ?? []).length);
  check('BOM', before.startsWith('﻿'), after.startsWith('﻿'));
}

/** 定点替换：把 `field` 的值从 oldVersion 换成 newVersion。要求值**恰好出现一次**。 */
export function rewriteByKey(raw, { field, oldVersion, newVersion }) {
  const matches = [...raw.matchAll(keyPattern(field))].filter((m) => m[1] === oldVersion);
  if (matches.length === 0) throw new Error(`找不到 "${field}": "${oldVersion}"`);
  if (matches.length > 1) {
    throw new Error(`"${field}": "${oldVersion}" 出现 ${matches.length} 次，无法确定改哪一个`);
  }
  const [match] = matches;
  const start = match.index + match[0].indexOf(match[1]);
  return raw.slice(0, start) + newVersion + raw.slice(start + match[1].length);
}

/**
 * 改写一个位点文本。先看能不能**无损重排**
 * （`JSON.stringify(JSON.parse(raw), null, 2) + '\n' === raw`）：
 * 能，就整文件重排 —— 序列化是纯函数、其它字段的序列化结果与该字段的值无关，所以可以证明
 * 「只差目标那一个 token」，再用计数校验兜底；不能（仓库里 5 个清单用了行内对象排版），
 * 才退回定点替换。分叉由**数据**决定，不按文件类型写死。
 * @returns {{ text: string, mode: 'canonical'|'targeted' }}
 */
export function rewriteSiteVersion(raw, site) {
  const { field, oldVersion, newVersion, kind, plugin } = site;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`不是合法 JSON：${error.message}`);
  }

  if (`${JSON.stringify(parsed, null, 2)}\n` === raw) {
    const next = JSON.parse(raw);
    if (MARKETPLACES.some((m) => m.kind === kind)) {
      const entry = next.plugins?.find((item) => marketplaceEntryMatches(item, plugin));
      if (!entry) throw new Error(`marketplace 里找不到 ${plugin} 的条目`);
      if (entry.version !== oldVersion) {
        throw new Error(`marketplace 里 ${plugin} 的版本是 ${JSON.stringify(entry.version)}，与待改的 ${JSON.stringify(oldVersion)} 不符`);
      }
      entry.version = newVersion;
    } else {
      next[field] = newVersion;
    }
    const text = `${JSON.stringify(next, null, 2)}\n`;
    assertByteInvariants(raw, text);
    // 计数校验：旧值少一次 —— 同文件里两个条目版本相同时，这条能挡住「改错条目」
    const count = (s, value) => (s.match(new RegExp(`"${escaped(value)}"`, 'g')) ?? []).length;
    if (count(text, oldVersion) !== count(raw, oldVersion) - 1) {
      throw new Error(`重排后 "${oldVersion}" 出现次数不对（${count(raw, oldVersion)} → ${count(text, oldVersion)}）`);
    }
    return { text, mode: 'canonical' };
  }

  // 非标准排版：marketplace 条目靠定点替换容易改错条目，宁可让人工处理
  if (MARKETPLACES.some((m) => m.kind === kind)) {
    throw new Error('marketplace 不是标准排版，不敢用定点替换；请恢复排版或手工改这一处');
  }
  const text = rewriteByKey(raw, { field, oldVersion, newVersion });
  assertByteInvariants(raw, text);
  return { text, mode: 'targeted' };
}

/** 严格收集位点：文件存在就必须能解析、字段必须是字符串。绝不静默跳过（那会漏改）。 */
export function collectSitesStrict(rootDir, pluginName) {
  const sites = [];

  for (const site of LOCAL_SITES) {
    const absPath = join(rootDir, PLUGINS_DIR, pluginName, ...site.file);
    if (!existsSync(absPath)) continue; // 没有这个位点就不升，也绝不新建
    let json;
    try {
      json = JSON.parse(readFileSync(absPath, 'utf8'));
    } catch (error) {
      throw new Error(`${PLUGINS_DIR}/${pluginName}/${site.label} 解析失败：${error.message}`);
    }
    if (typeof json[site.field] !== 'string') {
      throw new Error(`${PLUGINS_DIR}/${pluginName}/${site.label} 里 ${site.field} 不是字符串`);
    }
    sites.push({
      plugin: pluginName,
      kind: site.kind,
      file: `${PLUGINS_DIR}/${pluginName}/${site.label}`,
      field: site.field,
      version: json[site.field],
    });
  }

  for (const marketplace of MARKETPLACES) {
    const absPath = join(rootDir, ...marketplace.file.split('/'));
    if (!existsSync(absPath)) continue;
    let json;
    try {
      json = JSON.parse(readFileSync(absPath, 'utf8'));
    } catch (error) {
      throw new Error(`${marketplace.file} 解析失败：${error.message}`);
    }
    const entry = json.plugins?.find((item) => marketplaceEntryMatches(item, pluginName));
    if (!entry) continue;
    if (typeof entry.source !== 'string') continue; // 外部插件（git-subdir）版本由上游管，不校验也不改
    if (typeof entry.version !== 'string') {
      throw new Error(`${marketplace.file} 里 ${pluginName} 条目没有 version`);
    }
    sites.push({
      plugin: pluginName,
      kind: marketplace.kind,
      file: marketplace.file,
      field: 'version',
      version: entry.version,
    });
  }

  return sites;
}

/** 算出一个插件的目标位点值（含 `+build` 处理），返回 { target, sites: [{...,newVersion,changed}] }。 */
export function planPluginSites(sites, target, keepBuild) {
  return sites.map((site) => {
    const newVersion = toSiteVersion(site.version, target, keepBuild);
    // oldVersion 与 version 是同一个值：前者是改写函数要的形状，后者保留给计划输出看
    return { ...site, oldVersion: site.version, newVersion, changed: site.version !== newVersion };
  });
}

/** 插件目录下 tests/ 里出现过的旧版本字面量（升版后那些断言会红，提醒人一并更新）。只报不改。 */
export function findHardcodedVersions(rootDir, pluginName, version) {
  const hits = [];
  const walk = (dir, rel) => {
    let items;
    try {
      items = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      const abs = join(dir, item.name);
      const relPath = `${rel}/${item.name}`;
      if (item.isDirectory()) {
        walk(abs, relPath);
        continue;
      }
      if (!TEXT_FILE_RE.test(item.name)) continue;
      try {
        if (readFileSync(abs, 'utf8').includes(version)) hits.push(relPath);
      } catch { /* 读不了就跳过 */ }
    }
  };
  walk(join(rootDir, PLUGINS_DIR, pluginName, 'tests'), `${PLUGINS_DIR}/${pluginName}/tests`);
  return hits;
}

// ---------------------------------------------------------------- 改动检测（只算已提交）

function git(rootDir, args) {
  return execFileSync('git', args, {
    cwd: rootDir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function gitQuiet(rootDir, args) {
  try {
    return git(rootDir, args);
  } catch {
    return null;
  }
}

/** 只看**已提交**的改动（有意收窄，见文件头「口径」）。 */
export function detectCommittedPlugins(rootDir, baseRef) {
  const out = gitQuiet(rootDir, [
    'diff', '--name-only', '--diff-filter=ACMR', '-z', `${baseRef}...HEAD`, '--', `${PLUGINS_DIR}/`,
  ]);
  const names = out === null ? [] : extractChangedPluginNames(splitNulList(out));
  return names.filter((name) => existsSync(join(rootDir, PLUGINS_DIR, name, ...MANIFEST_REL)));
}

/** 只有工作区改动、没有提交的插件 —— 报出来提醒，但不纳入升版。 */
export function detectWorktreeOnlyPlugins(rootDir, committed) {
  const out = gitQuiet(rootDir, ['status', '--porcelain', '-z', '--untracked-files=all', '--', `${PLUGINS_DIR}/`]);
  if (out === null) return [];
  return extractChangedPluginNames(parsePorcelainZ(out)).filter((name) => !committed.includes(name));
}

// ---------------------------------------------------------------- 计划

/**
 * 算出整批计划。输入输出都是纯数据，便于测试。
 * @returns {{ plugins: Array, repo: object|null, errors: string[], warnings: string[] }}
 */
export function buildPlan({ rootDir, base, changedPlugins, worktreeOnly, level, levelByPlugin, setByPlugin, repoVersion, keepBuild }) {
  const plugins = [];
  const errors = [];
  const warnings = [];

  for (const name of changedPlugins) {
    const pluginLevel = levelByPlugin.get(name) ?? level;
    const explicit = setByPlugin.get(name) ?? null;

    // 与门禁的「静默跳过」语义对账：数量对不上说明有位点被吞了，绝不能装作没看见
    let sites;
    try {
      sites = collectSitesStrict(rootDir, name);
    } catch (error) {
      errors.push(`${name}: ${error.message}`);
      continue;
    }
    const looseCount = collectDeclarationSites(rootDir, name).length;
    if (looseCount !== sites.length) {
      errors.push(`${name}: 位点数对不上（严格枚举 ${sites.length} / 门禁口径 ${looseCount}），可能有位点解析失败被静默跳过`);
      continue;
    }

    const current = sites.find((site) => site.kind === 'claude-manifest')?.version ?? null;
    if (current === null) {
      errors.push(`${name}: 缺权威位点 plugins/${name}/.claude-plugin/plugin.json 的 version`);
      continue;
    }
    if (explicit !== null && !parseVersion(explicit)) {
      errors.push(`${name}: --set 给的版本 ${JSON.stringify(explicit)} 非法`);
      continue;
    }

    const decision = decideBump({ baseVersion: readBaseVersion(rootDir, base, name), current, level: pluginLevel, explicit, keepBuild });
    if (decision.action === 'bad-target') {
      errors.push(`${name}: ${decision.reason}`);
      continue;
    }

    // 只有真要升的插件才算「待改位点」—— 跳过的（已升过/新增）绝不能产出降级计划
    const willBump = decision.action === 'bump';
    const annotated = willBump ? planPluginSites(sites, decision.target, keepBuild) : sites;
    const changedSites = willBump ? annotated.filter((site) => site.changed) : [];
    const action = willBump && changedSites.length === 0 ? 'noop' : decision.action;

    const entry = {
      name,
      baseVersion: readBaseVersion(rootDir, base, name),
      current,
      target: decision.target,
      action,
      reason: decision.reason,
      level: pluginLevel,
      sites: annotated,
      changedSites,
    };

    if (action === 'bump') {
      const hardcoded = findHardcodedVersions(rootDir, name, current);
      if (hardcoded.length) {
        warnings.push(`${name}: 自带测试里硬编码了旧版本 ${current} —— ${hardcoded.join('、')}（升版后这些断言会红，需一并更新）`);
      }
    } else if (action === 'new') {
      warnings.push(`${name}: 新增插件，不参与升版；记得确认已登记进两个 marketplace`);
    }
    plugins.push(entry);
  }

  // 仓库版本：默认取本批最高级别（本批有 MINOR 时仓库版本也该 MINOR）
  let repo = null;
  const { baseVersion: repoBase, headVersion: repoHead } = readRepoVersion(rootDir, base);
  const bumpedLevels = plugins.filter((p) => p.action === 'bump').map((p) => p.level);
  const repoLevel = bumpedLevels.length
    ? bumpedLevels.reduce((a, b) => (LEVEL_RANK[a] >= LEVEL_RANK[b] ? a : b))
    : level;
  if (repoBase === undefined || repoHead === undefined) {
    warnings.push('读不到仓库 package.json 的 version，跳过仓库版本');
  } else {
    const hasBump = plugins.some((p) => p.action === 'bump');
    const target = repoVersion ?? nextVersion(repoBase, repoLevel, keepBuild);
    if (!target || !parseVersion(target)) {
      errors.push(`仓库版本算不出来（基线 ${repoBase}、级别 ${repoLevel}）`);
    } else if (compareCore(repoHead, target) > 0) {
      errors.push(`仓库版本 ${repoHead} 已高于目标 ${target}，不降级；确实要改就显式给 --repo-version`);
    } else {
      // 本批没有插件要升就别单独推进仓库版本（发版总是有内容改的，这里只是不制造空批次）
      const atTarget = compareCore(repoHead, target) === 0;
      repo = {
        baseVersion: repoBase,
        current: repoHead,
        target,
        level: repoLevel,
        action: atTarget || !hasBump ? 'noop' : 'bump',
      };
    }
  }

  for (const name of worktreeOnly) {
    warnings.push(`${name}: 只有工作区未提交改动，**不纳入**本次升版（先提交，或用 --set 显式指定）`);
  }

  return { plugins, repo, errors, warnings };
}

/** 计划里所有「值需要变」的位点，含仓库 package.json 的 version。 */
export function plannedEdits(plan) {
  const edits = plan.plugins.flatMap((plugin) => plugin.changedSites);
  if (plan.repo?.action === 'bump') {
    edits.push({
      file: 'package.json',
      field: 'version',
      kind: 'package-json',
      plugin: null,
      oldVersion: plan.repo.current,
      newVersion: plan.repo.target,
    });
  }
  return edits;
}

// ---------------------------------------------------------------- 渲染

function renderPlan(plan, baseInfo) {
  const lines = [];
  lines.push(`基线：${baseInfo.shortSha}（${baseInfo.date}）${baseInfo.subject}`);
  lines.push(`基线..HEAD 共 ${baseInfo.count} 个提交`);
  lines.push('');
  const bump = plan.plugins.filter((p) => p.action === 'bump');
  const skipped = plan.plugins.filter((p) => p.action !== 'bump');
  if (bump.length) {
    lines.push('将升版：');
    const width = Math.max(...bump.map((p) => p.name.length), 20);
    for (const p of bump) {
      const dropped = p.changedSites.filter((s) => parseVersion(s.version)?.build && !s.newVersion.includes('+')).length;
      lines.push(`  ${p.name.padEnd(width)}  ${p.current} → ${p.target}`
        + `   ${p.changedSites.length}/${p.sites.length} 个位点  [${LEVEL_NAME[p.level]}]`
        + `${dropped ? `  丢弃 ${dropped} 处 +build 后缀` : ''}`);
    }
    lines.push('');
  } else {
    lines.push('没有需要升版的插件。');
    lines.push('');
  }
  if (skipped.length) {
    lines.push('跳过：');
    const width = Math.max(...skipped.map((p) => p.name.length), 20);
    for (const p of skipped) lines.push(`  ${p.name.padEnd(width)}  ${String(p.current ?? '-').padEnd(9)} ${p.reason}`);
    lines.push('');
  }
  if (plan.repo) {
    lines.push(plan.repo.action === 'bump'
      ? `仓库版本 ${plan.repo.current} → ${plan.repo.target}（${LEVEL_NAME[plan.repo.level]}）`
      : `仓库版本已在 ${plan.repo.current}，不动`);
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}

/** 建议的提交信息（照 b37de38f 的形状）。不自动提交，由维护者过目后自己写。 */
export function renderCommitMessage(plan, baseInfo) {
  const bump = plan.plugins.filter((p) => p.action === 'bump');
  if (bump.length === 0) return '';
  const levels = [...new Set(bump.map((p) => LEVEL_NAME[p.level]))];
  const repoVersion = plan.repo?.action === 'bump' ? plan.repo.target : (plan.repo?.current ?? '');
  const lines = [];
  lines.push(`chore(release): 推进本批插件版本号到 ${repoVersion}`
    + `（相对 ${baseInfo.shortSha} 有改动的 ${bump.length} 个插件，${levels.join(' + ')}）`);
  lines.push('');
  lines.push('声明位点一次升到位、两个 marketplace 同步：');
  lines.push('');
  const width = Math.max(...bump.map((p) => p.name.length), 20);
  for (const p of bump) {
    lines.push(`  ${p.name.padEnd(width)}  ${p.current.padEnd(9)} → ${p.target}${p.level === 'patch' ? '' : `（${LEVEL_NAME[p.level]}）`}`);
  }
  lines.push('');
  if (plan.repo?.action === 'bump') lines.push(`仓库版本 package.json ${plan.repo.current} → ${plan.repo.target}。`);
  lines.push('');
  lines.push('版本号只在发版这一步动（docs/release/README.md）：升版落在 develop 上，由 develop → v3');
  lines.push('的发版 MR 带过去（v3 门禁比的是源分支的树，改在 v3 上会被判「没升版」）。');
  return lines.join('\n');
}

// ---------------------------------------------------------------- CLI

const USAGE = `用法：node scripts/bump-plugin-versions.mjs [选项]

  --base <ref>             比较基线，默认与门禁同源（--base → CI_MERGE_REQUEST_DIFF_BASE_SHA → merge-base(origin/v3, HEAD)）
  --level <l>              全局递增级别：patch（默认）/ minor / major
  --plugin <名>=<级别>      只给某个插件换级别，可重复（如 --plugin cospowers-master=minor）
  --set <名>=<版本>         直接指定某个插件的目标版本（优先级最高），可重复
  --repo-version <x.y.z>   直接指定仓库版本（默认按本批最高级别递增）
  --keep-build             保留位点里的 +build 后缀（默认丢弃）
  --json                   以 JSON 输出计划（给 CI 或别的脚本用）
  --write                  落盘（默认只打印计划；落盘后跑一遍真门禁，不过则整批回滚）
  --root <dir>             仓库根目录，默认取脚本所在目录的上一级
  -h, --help               看这页

退出码：0 成功 / 1 计划或自检失败（一个字节都不写）/ 2 用法或环境错误`;

function parseArgs(argv) {
  const options = {
    base: null, level: 'patch', json: false, write: false, root: null,
    keepBuild: false, repoVersion: null, pluginLevels: [], sets: [],
  };
  const need = (arg, value) => {
    if (value === undefined) throw new Error(`${arg} 后面要跟一个值`);
    return value;
  };
  const pair = (arg, value, what) => {
    const at = value.indexOf('=');
    if (at <= 0 || at === value.length - 1) throw new Error(`${arg} 要写成 <名>=<${what}>，收到 ${JSON.stringify(value)}`);
    return [value.slice(0, at), value.slice(at + 1)];
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') options.json = true;
    else if (arg === '--write') options.write = true;
    else if (arg === '--keep-build') options.keepBuild = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--base') options.base = need(arg, argv[++i]);
    else if (arg.startsWith('--base=')) options.base = arg.slice('--base='.length);
    else if (arg === '--level') options.level = need(arg, argv[++i]);
    else if (arg.startsWith('--level=')) options.level = arg.slice('--level='.length);
    else if (arg === '--repo-version') options.repoVersion = need(arg, argv[++i]);
    else if (arg.startsWith('--repo-version=')) options.repoVersion = arg.slice('--repo-version='.length);
    else if (arg === '--root') options.root = need(arg, argv[++i]);
    else if (arg.startsWith('--root=')) options.root = arg.slice('--root='.length);
    else if (arg === '--plugin') options.pluginLevels.push(pair(arg, need(arg, argv[++i]), '级别'));
    else if (arg === '--set') options.sets.push(pair(arg, need(arg, argv[++i]), '版本'));
    else throw new Error(`未知参数：${arg}`);
  }
  if (!LEVELS.includes(options.level)) {
    throw new Error(`--level 只支持 ${LEVELS.join(' / ')}，收到 ${JSON.stringify(options.level)}`);
  }
  for (const [name, value] of options.pluginLevels) {
    if (!LEVELS.includes(value)) throw new Error(`--plugin ${name}= 只支持 ${LEVELS.join(' / ')}，收到 ${JSON.stringify(value)}`);
  }
  if (options.repoVersion !== null && !parseVersion(options.repoVersion)) {
    throw new Error(`--repo-version 给的 ${JSON.stringify(options.repoVersion)} 不是合法版本号`);
  }
  return options;
}

/** 子进程跑真门禁 —— 走完整的参数解析 + 执行路径，是「两套口径一致」的硬证明。 */
function runGate(rootDir, base) {
  const gate = join(dirname(fileURLToPath(import.meta.url)), 'check-plugin-versions.mjs');
  const args = [gate, '--mode', 'bump', '--base', base, '--root', rootDir, '--json'];
  // 门禁的失败项要能归到具体插件：本批插件的失败是「我们的锅」，其它插件的多来自工作区未提交改动
  const fromReport = (report) => {
    const { pass, warn, fail } = report.summary ?? {};
    const failures = (report.checks ?? [])
      .filter((check) => check.status === 'fail')
      .map((check) => ({
        plugin: check.details?.plugin ?? String(check.id ?? '').split(':').slice(1).join(':') ?? null,
        message: check.message,
      }));
    return { failures, summary: `${pass ?? '?'} 通过 / ${warn ?? '?'} 告警 / ${fail ?? '?'} 失败` };
  };
  try {
    const output = execFileSync(process.execPath, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const report = JSON.parse(output);
    const { failures, summary } = fromReport(report);
    return { ok: report.ok, code: 0, failures, output, summary };
  } catch (error) {
    const raw = `${error.stdout ?? ''}${error.stderr ?? ''}`.trim();
    try {
      const { failures, summary } = fromReport(JSON.parse(error.stdout ?? '{}'));
      return { ok: false, code: error.status ?? 1, failures, output: raw, summary };
    } catch {
      return { ok: false, code: error.status ?? 1, failures: [], output: raw || String(error.message), summary: '' };
    }
  }
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`✗ ${error.message}\n\n${USAGE}\n`);
    return 2;
  }
  if (options.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }

  const rootDir = resolve(options.root ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
  if (!existsSync(join(rootDir, '.git'))) {
    process.stderr.write(`✗ ${rootDir} 不是 git 仓库根目录\n`);
    return 2;
  }

  // 基线与门禁同源，并规范化成单个 commit（改动检测与取旧值必须用同一棵树）
  let resolved;
  try {
    resolved = resolveBaseRef(rootDir, options.base);
  } catch (error) {
    process.stderr.write(`✗ 无法执行 git：${error.message}\n`);
    return 2;
  }
  if (resolved.error) {
    process.stderr.write(`✗ ${resolved.error}\n`);
    return 2;
  }
  const merged = gitQuiet(rootDir, ['merge-base', resolved.ref, 'HEAD']);
  if (merged === null) {
    process.stderr.write(`✗ 取不到 ${resolved.ref} 与 HEAD 的 merge-base\n`);
    return 2;
  }
  const base = merged.trim();
  const head = (gitQuiet(rootDir, ['rev-parse', 'HEAD']) ?? '').trim();
  if (base === head) {
    process.stderr.write('✗ 基线与 HEAD 是同一个提交（在发布分支上跑？），没有可升的内容。'
      + '发版流程见 docs/release/README.md\n');
    return 2;
  }
  const baseInfo = {
    sha: base,
    shortSha: base.slice(0, 8),
    date: (gitQuiet(rootDir, ['log', '-1', '--format=%ad', '--date=short', base]) ?? '').trim(),
    subject: (gitQuiet(rootDir, ['log', '-1', '--format=%s', base]) ?? '').trim(),
    count: (gitQuiet(rootDir, ['rev-list', '--count', `${base}..HEAD`]) ?? '0').trim(),
  };
  process.stderr.write(`· 基线 ${baseInfo.shortSha}（${baseInfo.date}）${baseInfo.subject}\n`);
  process.stderr.write(`· 基线..HEAD ${baseInfo.count} 个提交（基线来源：${resolved.source}）\n`);

  const changedPlugins = detectCommittedPlugins(rootDir, base);
  const worktreeOnly = detectWorktreeOnlyPlugins(rootDir, changedPlugins);
  process.stderr.write(`· 有已提交改动的插件 ${changedPlugins.length} 个${changedPlugins.length ? `：${changedPlugins.join('、')}` : ''}\n`);
  if (worktreeOnly.length) process.stderr.write(`· 另有 ${worktreeOnly.length} 个插件只有工作区改动（不纳入）\n`);

  const known = new Set(changedPlugins);
  for (const name of [...options.pluginLevels.map(([n]) => n), ...options.sets.map(([n]) => n)]) {
    if (!known.has(name)) {
      process.stderr.write(`✗ --plugin/--set 指定的 ${name} 不在本批有改动的插件里`
        + `（本批：${changedPlugins.join('、') || '无'}）\n`);
      return 2;
    }
  }

  let plan;
  try {
    plan = buildPlan({
      rootDir,
      base,
      changedPlugins,
      worktreeOnly,
      level: options.level,
      levelByPlugin: new Map(options.pluginLevels),
      setByPlugin: new Map(options.sets),
      repoVersion: options.repoVersion,
      keepBuild: options.keepBuild,
    });
  } catch (error) {
    process.stderr.write(`✗ 收集位点失败：${error.message}\n`);
    return 1;
  }

  for (const warning of plan.warnings) process.stderr.write(`! ${warning}\n`);
  if (plan.errors.length) {
    for (const error of plan.errors) process.stderr.write(`✗ ${error}\n`);
    process.stderr.write('✗ 计划有问题，未做任何修改\n');
    return 1;
  }

  const edits = plannedEdits(plan);
  const commitMessage = renderCommitMessage(plan, baseInfo);
  // --json 时 stdout 只能是 JSON（提交信息一并放进 JSON），诊断一律走 stderr
  const payload = (extra) => `${JSON.stringify({ base: baseInfo, plan, edits, commitMessage, ...extra }, null, 2)}\n`;
  const printCommitMessage = () => {
    if (!options.json && commitMessage) process.stdout.write(`\n${commitMessage}\n`);
  };
  if (!options.json) process.stdout.write(`${renderPlan(plan, baseInfo)}\n`);

  if (edits.length === 0) {
    if (options.json) process.stdout.write(payload());
    process.stderr.write('✓ 无需改动（没有要升的插件，或都已在目标版本）\n');
    return 0;
  }
  if (!options.write) {
    if (options.json) process.stdout.write(payload());
    else printCommitMessage();
    process.stderr.write(`· 以上为计划：${edits.length} 处位点 / ${new Set(edits.map((e) => e.file)).size} 个文件。加 --write 落盘\n`);
    return 0;
  }

  // 先全部在内存里改好，再一次性写盘 —— 任何一处失败都不留半个批次
  // 注意同一文件的多处编辑必须**串行叠加**（后一处要基于前一处的结果）
  const pending = new Map();
  try {
    for (const edit of edits) {
      const absPath = join(rootDir, edit.file);
      const previous = pending.get(absPath);
      const before = previous ? previous.text : readFileSync(absPath, 'utf8');
      const { text, mode } = rewriteSiteVersion(before, edit);
      pending.set(absPath, { raw: previous ? previous.raw : before, text, mode });
      edit.mode = mode;
    }
  } catch (error) {
    process.stderr.write(`✗ 改写失败：${error.message}\n✗ 未写盘\n`);
    return 1;
  }

  for (const [absPath, { text }] of pending) writeFileSync(absPath, text, 'utf8');
  const modes = [...new Set([...pending.values()].map((p) => p.mode))];
  process.stderr.write(`✓ 已写 ${pending.size} 个文件（改写方式：${modes.join(' + ')}）\n`);

  // 落盘后跑真门禁；只把「本批插件的失败」当阻断（工作区未提交改动会让门禁把那些插件也算成
  // 有改动却没升版 —— 那不是这次的锅，但要大声提醒，因为提交后 CI 会真的红）
  const verdict = runGate(rootDir, base);
  const mine = new Set(changedPlugins);
  const blocking = verdict.failures.filter((failure) => failure.plugin === null || mine.has(failure.plugin));
  const others = verdict.failures.filter((failure) => failure.plugin !== null && !mine.has(failure.plugin));

  if (blocking.length) {
    for (const [absPath, { raw }] of pending) writeFileSync(absPath, raw, 'utf8');
    process.stderr.write(`✗ 门禁未过（退出码 ${verdict.code}），已回滚 ${pending.size} 个文件\n`);
    for (const failure of blocking) process.stderr.write(`    ${failure.message.split('\n').join('\n    ')}\n`);
    process.stderr.write(`    本地复现：node scripts/check-plugin-versions.mjs --mode bump --base ${base}\n`);
    return 1;
  }
  process.stderr.write(`✓ 门禁复核通过：${verdict.summary}\n`);
  for (const failure of others) {
    process.stderr.write(`! 门禁还报了别的插件的失败（不在本次升版范围，多半是工作区未提交改动）——`
      + `提交后 CI 会拦，先处理掉：\n    ${failure.message.split('\n').join('\n    ')}\n`);
  }
  if (options.json) {
    process.stdout.write(payload({ gate: verdict.summary }));
    return 0;
  }
  printCommitMessage();
  return 0;
}

// 仅在被直接执行时跑 CLI，被 import 时只暴露纯函数
const invokedDirectly = process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invokedDirectly) {
  process.exitCode = main(process.argv.slice(2));
}

export { main, USAGE };
