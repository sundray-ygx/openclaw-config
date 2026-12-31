#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

function inside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function candidateRoot(projectRoot, value) {
  if (typeof value !== 'string' || !value || /[\s$%{}]/u.test(value)) return null;
  if (path.posix.isAbsolute(value) || path.win32.isAbsolute(value) || /^[A-Za-z]:/.test(value)) return null;
  const segments = value.split(/[\\/]/);
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return null;
  const root = path.resolve(projectRoot);
  const candidate = path.resolve(root, ...segments);
  if (!inside(root, candidate)) return null;
  const realRoot = fs.realpathSync(root);
  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    try {
      fs.lstatSync(current);
    } catch (error) {
      if (error.code === 'ENOENT') break;
      throw error;
    }
    if (!inside(realRoot, fs.realpathSync(current))) return null;
  }
  return candidate;
}

function resolveFeaturesRoot(projectRoot) {
  return path.join(projectRoot, '.cospowers');
}

/**
 * 产物根基座:默认 `.cospowers`,配了 `paths.docsRoot` 用配置值。
 * 产物路径结构为 `<docsRoot 基座>/<需求名>/<outdir>`。
 * 项目配置固定读 `.cospowers/cospowers.config.json`。
 */
/** 已报过告警的「配置项|值」集合，避免同一异常反复刷屏。 */
const warnedConfigKeys = new Set();
/** 本次进程累积的配置告警（供 CLI 编排者如 pilot 取用并打到它的 stdout——skill 调用下 stderr 不进上下文）。 */
const configWarnings = [];

/**
 * 取走累积的配置告警并清空（一次性消费，避免重复展示）。返回数组拷贝。
 * CLI 编排入口（pilot）应在启动早期调用并把内容 console.log 到 stdout；
 * hook 内部无需调用（那里 stdout 是协议通道，不能塞文本）。
 */
function takeConfigWarnings() {
  if (configWarnings.length === 0) return [];
  const out = configWarnings.splice(0, configWarnings.length);
  return out;
}

function warnConfig(key, value, reason, fallback, projectRoot) {
  const sign = `${key}|${String(value)}`;
  if (warnedConfigKeys.has(sign)) return;
  warnedConfigKeys.add(sign);
  void projectRoot; // 预留：若将来要落盘告警到项目目录，projectRoot 已在调用点传入
  const msg = `[cospowers-config] ${key} 未生效：${reason}已回落默认 ${fallback}`;
  configWarnings.push(msg);
  // 默认走 stderr：CLI（Bash 工具 / pilot / stage 脚本）配 2>&1 能随工具结果显示，
  // 且不污染 hook 的 stdout 协议通道（hook 的 stdout 只认 JSON，塞文本会破坏 `{}` 契约）。
  console.error(msg);
}

function resolveDocsRootBase(projectRoot) {
  const cfgPath = path.join(projectRoot, '.cospowers', 'cospowers.config.json');
  let value;
  let readError = null;
  try {
    value = require('node:fs').readFileSync(cfgPath, 'utf8');
    value = JSON.parse(value)?.paths?.docsRoot;
  } catch (error) { readError = error; }
  const fallback = path.join(projectRoot, '.cospowers');
  try {
    const valid = candidateRoot(projectRoot, value);
    if (valid) return valid;
    if (readError) {
      // 区分场景，别把所有异常混成一句"无法解析"：文件缺失 vs JSON 语法错误，带出真实 error.message
      const detail = readError.code === 'ENOENT'
        ? `\`${cfgPath}\` 不存在。`
        : `解析失败：${readError.message}。`;
      warnConfig('paths.docsRoot', value, detail, fallback, projectRoot);
    } else if (typeof value === 'string') {
      // 配置了但非法才告警；未配置（undefined/null）本就是合法默认，静默回落。
      warnConfig('paths.docsRoot', value, `当前值 ${JSON.stringify(value)} 非法，须为相对路径 A 或 A/B，不以 / 或 \\ 开头，不含空格/./..。`, fallback, projectRoot);
    }
    return fallback;
  } catch { return fallback; }
}

/**
 * 解析某个阶段的产物目录 outdir:读 `stage-config.json` 的 `stages.<stageKey>.outdir`。
 * 返回经校验的相对路径字符串(供各插件拼 `join(base, feature?, outdir)`);
 * 未配置或非法 → 返回 null,由调用方回落到默认 outdir。
 */
function resolveStageOutdir(projectRoot, stageKey) {
  const cfgPath = path.join(projectRoot, '.cospowers', 'stage-config.json');
  let value;
  let readError = null;
  try {
    value = JSON.parse(require('node:fs').readFileSync(cfgPath, 'utf8'))
      ?.stages?.[stageKey]?.outdir;
  } catch (error) { readError = error; }
  const key = `stages.${stageKey}.outdir`;
  if (readError) {
    const detail = readError.code === 'ENOENT'
      ? `\`${cfgPath}\` 不存在。`
      : `解析失败：${readError.message}。`;
    warnConfig(key, value, detail, 'docs/<defaultDir>', projectRoot);
    return null;
  }
  if (typeof value !== 'string' || !value) return null;
  try {
    if (candidateRoot(projectRoot, value)) return value;
    warnConfig(key, value, `当前值 ${JSON.stringify(value)} 非法，须为相对路径 A 或 A/B，不以 / 或 \\ 开头，不含空格/./..。`, 'docs/<defaultDir>', projectRoot);
    return null;
  } catch { return null; }
}

/**
 * 解析某个上游/下游阶段的三段式产物根 `<docsRoot 基座>/<feature?>/<outdir>`。
 * outdir 优先读 `stage-config.json` 的 `stages.<stageKey>.outdir`,未配则回落 `docs/<defaultDir>`。
 * options 透传给 resolveFeatureContext(支持 `{ feature }` / `{ feature: null }` 显式指定)。
 * 与各插件 stageRootFor / tdd-path 的 resolveStageRoot 同构,只是可对任意阶段 key 解析。
 */
function resolveStageProductRoot(projectRoot, stageKey, defaultDir, options) {
  const root = path.resolve(projectRoot);
  const base = resolveDocsRootBase(root);
  const feature = resolveFeatureContext(root, options);
  const seg = resolveStageOutdir(root, stageKey) ?? `docs/${defaultDir}`;
  return feature ? path.join(base, feature, seg) : path.join(base, seg);
}

function validateFeature(value) {
  if (typeof value !== 'string' || !/^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u.test(value) || value.endsWith('.')) {
    throw new Error(`Invalid feature id: ${JSON.stringify(value)}`);
  }
  if (/^(?:docs|rules|templates|logs|none)$/i.test(value) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)) {
    throw new Error(`Reserved feature id: ${value}`);
  }
  return value;
}

function featureWorkspace(projectRoot, feature) {
  validateFeature(feature);
  const target = path.join(resolveFeaturesRoot(projectRoot), feature);
  const candidate = candidateRoot(projectRoot, path.relative(projectRoot, target));
  if (!candidate) throw new Error(`Feature workspace escapes project: ${feature}`);
  return candidate;
}

function resolveFeatureContext(projectRoot, { feature } = {}) {
  let selected = feature;
  let pointer = false;
  if (selected === undefined) selected = process.env.COSPOWERS_FEATURE;
  if (selected === undefined) {
    try {
      selected = fs.readFileSync(path.join(projectRoot, '.cospowers', '.active-feature'), 'utf8').trim();
      pointer = true;
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
      throw error;
    }
  }
  if (selected === null || selected === '' || selected.toLowerCase?.() === 'none') return null;
  const workspace = featureWorkspace(projectRoot, selected);
  let exists = false;
  try { exists = fs.statSync(workspace).isDirectory(); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (!exists) {
    if (pointer) {
      console.error(`Warning: stale .active-feature (${selected}); using legacy paths`);
      return null;
    }
    throw new Error(`Feature workspace does not exist: ${selected}`);
  }
  return selected;
}

function resolveDocsRoot(projectRoot, options) {
  projectRoot = path.resolve(projectRoot);
  const feature = resolveFeatureContext(projectRoot, options);
  if (feature === null) return path.join(projectRoot, '.cospowers', 'docs');
  const docsRoot = path.join(featureWorkspace(projectRoot, feature), 'docs');
  if (!candidateRoot(projectRoot, path.relative(projectRoot, docsRoot))) throw new Error(`Feature docs escape project: ${feature}`);
  return docsRoot;
}

function artifactRootsFor(projectRoot) {
  const roots = [resolveDocsRoot(projectRoot), resolveDocsRoot(projectRoot, { feature: null })];
  return [...new Set(roots)];
}

function parseFeatureArgs(argv) {
  const rest = [];
  let feature;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '-f' || token === '--feature' || token.startsWith('--feature=')) {
      if (feature !== undefined) throw new Error('Feature option supplied more than once');
      const value = token.startsWith('--feature=') ? token.slice(10) : argv[++index];
      if (value === undefined || value.startsWith('--')) throw new Error('Feature option requires a value');
      feature = value;
    } else rest.push(token);
  }
  return { feature, argv: rest };
}

module.exports = { artifactRootsFor, candidateRoot, resolveFeaturesRoot, validateFeature, featureWorkspace, resolveFeatureContext, resolveDocsRoot, resolveDocsRootBase, resolveStageOutdir, resolveStageProductRoot, parseFeatureArgs, takeConfigWarnings };
