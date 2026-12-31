/**
 * cospowers-master 共享库 —— pilot.mjs / stage_state.mjs 的全部确定性逻辑。
 *
 * 分区：
 *   路径与输入   resolveProjectDir / stagePaths / readInput / parseArgs
 *   环境自举     ensureEnvironment（执行两个 SessionStart hook 脚本，返回仍缺失的目录）
 *   流程配置     validateConfig / loadConfig / findSop
 *   阶段状态     validateState / nextStage / transition / createState
 *
 * 状态机（每个阶段一个 status；合法转移见 TRANSITIONS）：
 *
 *   pending ──start──▶ running ──done──▶ done
 *                        │
 *                        └──fail──▶ failed
 *   running / failed ──reset（需用户确认）──▶ pending
 *   running / failed ──resume（需用户确认）──▶ running（继续执行，在失败处续上）
 *   done ──reopen（需用户确认）──▶ running（修订已发布产物，条目记 reopenedAt）
 *
 * 整体不变量（orderErrors，按 SOP 顺序）：done 构成连续前缀；最多一个 running，其前只能是 done、
 * 其后只能是 pending/failed；failed 之后只能是 pending。start 额外要求前序阶段全部 done。
 * 带 reopenedAt 的条目在顺序不变量里按 done 计：它的下游已经消费过旧产物，修订不重跑下游。
 *
 * 存储模型（单 SOP 自建 + 纯消费）：阶段状态由特性上下文定位；无特性时使用 `.cospowers/stage-state.json`。master 可立项：
 * 状态文件缺失且提供需求时，按所选 SOP 从 stage-config.json 生成初始状态（全 pending）并写入；
 * 已存在时只读取并做运行期状态转移，绝不覆盖。SOP 从状态文件读取，调用方无需在续跑时传入。
 *
 * 写入纪律（transition / createState）：读 → 校验 → 只改目标阶段的 status/error（或生成初始状态）
 * → 再校验 → 临时文件 rename → 回读核对。状态文件是唯一真相；提示词层不再描述这些规则，
 * 只告诉模型"调用哪个子命令"。
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { resolveFeatureContext, resolveFeaturesRoot, featureWorkspace, validateFeature, parseFeatureArgs } from './paths.mjs';
export { resolveFeatureContext } from './paths.mjs';

export const STATUSES = ['pending', 'running', 'done', 'failed'];
export const CONFIG_KIND = 'cospowers-stage-config';
export const STATE_KIND = 'cospowers-stage-state';
export class StageError extends Error {}

export function resolveProjectDir() {
  return resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd());
}
/**
 * 每条特性各自保存阶段状态；无特性时沿用 `.cospowers/stage-state.json`。
 * master 立项时按所选 SOP 生成状态文件；配置始终从仓库共享路径读取。
 */
export function stagePaths(projectDir, options) {
  const feature = resolveFeatureContext(projectDir, options);
  const cospowersDir = join(projectDir, '.cospowers');
  const wsRoot = feature === null ? cospowersDir : featureWorkspace(projectDir, feature);
  return { projectDir, cospowersDir, wsRoot, feature, configPath: join(cospowersDir, 'stage-config.json'), statePath: join(wsRoot, 'stage-state.json') };
}

export function ensureFeatureWorkspace(projectDir, id) {
  const workspace = featureWorkspace(projectDir, id);
  mkdirSync(workspace, { recursive: true });
  return workspace;
}

export function activateFeature(projectDir, id) {
  resolveFeatureContext(projectDir, { feature: validateFeature(id) });
  const pointer = join(projectDir, '.cospowers', '.active-feature');
  mkdirSync(join(projectDir, '.cospowers'), { recursive: true });
  const temporary = `${pointer}.${randomUUID()}.tmp`;
  writeFileSync(temporary, `${id}\n`, 'utf8');
  renameSync(temporary, pointer);
}

export function listFeatures(projectDir) {
  const featuresRoot = resolveFeaturesRoot(projectDir);
  if (!existsSync(featuresRoot)) return [];
  const features = [];
  for (const entry of readdirSync(featuresRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    try { validateFeature(entry.name); } catch { continue; }
    const items = listState(projectDir, { feature: entry.name });
    if (items.length) features.push({ id: entry.name, ...items[0] });
  }
  return features.sort((left, right) => left.id.localeCompare(right.id));
}

/**
 * 幂等自举运行环境：以 `--local-only` 跑本插件的 SessionStart hook，只在从没同步过时用插件种子
 * 补齐 stage-config.json 与 rules/templates，绝不联网。拉 IPD 只属于会话启动那一次 hook；
 * /cos-master 在会话中间被敲多少次都不重拉，否则 IPD 返回一变，跑到一半的项目就会被换成另一套配置。
 * 返回自举后仍缺失的目录列表；非空表示环境不可用，调用方应阻塞。
 */
export function ensureEnvironment(pluginRoot, projectDir) {
  try {
    spawnSync(process.execPath, [join(pluginRoot, 'hooks', 'sync-template.mjs'), '--local-only'], {
      cwd: projectDir, env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir }, stdio: 'ignore', windowsHide: true,
    });
  } catch { /* 交由下方缺失检查给出结论 */ }
  const { cospowersDir } = stagePaths(projectDir, { feature: null });
  return ['rules', 'templates'].map((d) => join(cospowersDir, d)).filter((d) => !existsSync(d));
}

export const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';

export function readJson(path, label) {
  if (!existsSync(path)) throw new StageError(`${label}缺失 —— \`${path}\` 不存在。`);
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new StageError(`${label}解析失败 —— \`${path}\` 不是合法 JSON。`);
  }
}

// ---------- 流程配置 ----------

export function validateConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return ['根值必须是 JSON 对象。'];
  const errors = [];
  if (!isNonEmptyString(config.version)) errors.push('`version` 必须为非空字符串。');
  if (config.kind !== CONFIG_KIND) errors.push(`\`kind\` 必须等于 \`${CONFIG_KIND}\`。`);
  if ('autorun' in config && typeof config.autorun !== 'boolean') errors.push('`autorun` 必须为布尔值。');
  if (!Array.isArray(config.sops) || config.sops.length === 0) errors.push('`sops` 必须是非空数组。');
  const stages = config.stages;
  if (!stages || typeof stages !== 'object' || Array.isArray(stages)) errors.push('`stages` 必须是对象。');
  if (errors.length) return errors;

  const seen = new Set();
  config.sops.forEach((sop, i) => {
    if (!sop || typeof sop !== 'object' || Array.isArray(sop)) {
      errors.push(`sops[${i}] 必须是对象。`);
      return;
    }
    const label = isNonEmptyString(sop.id) ? `SOP \`${sop.id}\`` : `sops[${i}]`;
    if (!isNonEmptyString(sop.id)) errors.push(`sops[${i}] 的 \`id\` 必须为非空字符串。`);
    else if (seen.has(sop.id)) errors.push(`SOP \`${sop.id}\` 的 id 重复。`);
    else seen.add(sop.id);
    if (!isNonEmptyString(sop.name)) errors.push(`${label} 的 \`name\` 必须为非空字符串。`);
    if (!Array.isArray(sop.stages) || sop.stages.length === 0 || !sop.stages.every(isNonEmptyString)) {
      errors.push(`${label} 的 \`stages\` 必须是非空字符串数组。`);
      return;
    }
    const dup = sop.stages.find((s, idx) => sop.stages.indexOf(s) !== idx);
    if (dup) errors.push(`${label} 中阶段 \`${dup}\` 重复。`);
    for (const stageId of sop.stages) {
      const def = stages[stageId];
      if (!def || typeof def !== 'object' || Array.isArray(def)) {
        errors.push(`${label} 引用的阶段 \`${stageId}\` 不存在于 \`stages\`。`);
        continue;
      }
      if (!isNonEmptyString(def.name)) errors.push(`阶段 \`${stageId}\` 的 \`name\` 必须为非空字符串。`);
      if (!isNonEmptyString(def.entrySkill)) errors.push(`阶段 \`${stageId}\` 的 \`entrySkill\` 必须为非空字符串。`);
    }
  });
  if ('default' in config) {
    if (!isNonEmptyString(config.default)) errors.push('`default` 必须为非空字符串。');
    else if (!config.sops.some((s) => s.id === config.default)) errors.push(`\`default\` 指向的 SOP \`${config.default}\` 不存在于 \`sops\`。`);
  }
  return errors;
}

export function loadConfig(projectDir) {
  const { configPath } = stagePaths(projectDir, { feature: null });
  const config = readJson(configPath, '流程配置');
  const errors = validateConfig(config);
  if (errors.length) {
    throw new StageError(`流程配置不合法 —— \`${configPath}\`：\n${errors.map((e) => `- ${e}`).join('\n')}`);
  }
  return { config, configPath };
}

export const describeSops = (config) => config.sops.map((s) => `\`${s.id}\`（${s.name}）`).join('、');

export function findSop(config, sopId) {
  const sop = config.sops.find((s) => s.id === sopId);
  if (!sop) throw new StageError(`状态文件引用的 SOP \`${sopId}\` 不在当前流程配置中。可选：${describeSops(config)}。`);
  return sop;
}

/** 立项：按 SOP 从流程配置生成初始状态文件（全 pending），原子写入；已存在则报错，绝不覆盖。 */
export function createState({ projectDir, config, sopId, feature }) {
  const { wsRoot, statePath } = stagePaths(projectDir, { feature });
  if (existsSync(statePath)) {
    throw new StageError(`阶段状态文件已存在 —— \`${statePath}\`，主控不会覆盖，请直接续跑。`);
  }
  const sop = findSop(config, sopId);
  const stages = {};
  for (const stageId of sop.stages) {
    stages[stageId] = { status: 'pending', entrySkill: config.stages[stageId].entrySkill };
  }
  const state = { version: '1.0', kind: STATE_KIND, sopId: sop.id, stages };
  mkdirSync(wsRoot, { recursive: true });
  writeStateAtomic(statePath, state);
  return { state, statePath, sop };
}

// ---------- 阶段状态 ----------

function orderErrors(entries) {
  const statuses = entries.map((e) => (e.reopenedAt ? 'done' : e.status));
  const errors = new Set();
  const firstNonDone = statuses.findIndex((s) => s !== 'done');
  if (firstNonDone !== -1 && statuses.slice(firstNonDone).includes('done')) errors.add('`done` 阶段必须构成连续前缀。');
  const running = statuses.map((s, i) => (s === 'running' ? i : -1)).filter((i) => i >= 0);
  if (running.length > 1) errors.add('最多只能有一个 `running` 阶段。');
  if (running.length === 1) {
    const r = running[0];
    if (statuses.slice(0, r).some((s) => s !== 'done')) errors.add('`running` 之前只能是 `done`。');
    if (statuses.slice(r + 1).some((s) => s !== 'pending' && s !== 'failed')) errors.add('`running` 之后只能是 `pending` 或 `failed`。');
  }
  const failed = statuses.indexOf('failed');
  if (failed !== -1 && statuses.slice(failed + 1).some((s) => s !== 'pending')) errors.add('`failed` 之后只能是 `pending`。');
  return [...errors];
}

export function validateState(state, sop) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return ['状态根值必须是 JSON 对象。'];
  const errors = [];
  if (!isNonEmptyString(state.version)) errors.push('`version` 必须为非空字符串。');
  if (state.kind !== STATE_KIND) errors.push(`\`kind\` 必须等于 \`${STATE_KIND}\`。`);
  if (sop && state.sopId !== sop.id) errors.push(`\`sopId\` 为 \`${state.sopId}\`，与所选 SOP \`${sop.id}\` 不一致。`);
  const stages = state.stages;
  if (!stages || typeof stages !== 'object' || Array.isArray(stages)) {
    errors.push('`stages` 必须是对象。');
    return errors;
  }
  if (sop) {
    const keys = Object.keys(stages);
    const same = keys.length === sop.stages.length && sop.stages.every((id) => id in stages);
    if (!same) errors.push(`阶段集合与 SOP \`${sop.id}\` 不一致（期望：${sop.stages.join(', ')}；实际：${keys.join(', ') || '空'}）。`);
  }
  for (const [id, entry] of Object.entries(stages)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`阶段 \`${id}\` 的条目必须是对象。`);
      continue;
    }
    if (!STATUSES.includes(entry.status)) errors.push(`阶段 \`${id}\` 的 \`status\` 非法：\`${entry.status}\`。`);
    if ('entrySkill' in entry && !isNonEmptyString(entry.entrySkill)) errors.push(`阶段 \`${id}\` 的 \`entrySkill\` 必须为非空字符串。`);
  }
  if (sop && errors.length === 0) errors.push(...orderErrors(sop.stages.map((id) => stages[id])));
  return errors;
}

export function loadState(projectDir, options) {
  const { statePath } = stagePaths(projectDir, options);
  return { state: readJson(statePath, '阶段状态'), statePath };
}

/** 定位下一步：all-done | pending | running | failed（附阶段 id） */
export function nextStage(state, sop) {
  for (const id of sop.stages) {
    const entry = state.stages[id];
    if (entry.status === 'done') continue;
    return { kind: entry.status, stageId: id, error: entry.error };
  }
  return { kind: 'all-done' };
}

export function progressLine(state, sop) {
  const mark = { done: '✅', running: '▶', failed: '✗', pending: '○' };
  return sop.stages.map((id) => `${id} ${mark[state.stages[id].status]}`).join(' → ');
}

export function writeStateAtomic(statePath, state) {
  const tmp = `${statePath}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8');
  renameSync(tmp, statePath);
}
const TRANSITIONS = {
  start: { from: ['pending'], to: 'running' },
  done: { from: ['running'], to: 'done' },
  fail: { from: ['running'], to: 'failed' },
  reset: { from: ['running', 'failed'], to: 'pending' },
  resume: { from: ['running', 'failed'], to: 'running' },
  reopen: { from: ['done'], to: 'running' },
};

/**
 * 状态转移：写前校验不变量，原子替换，写后回读。
 */
export function transition({ projectDir, stageId, action, error, feature }) {
  const rule = TRANSITIONS[action];
  if (!rule) throw new StageError(`未知动作 \`${action}\`，可选：${Object.keys(TRANSITIONS).join(' | ')}。`);
  const { config } = loadConfig(projectDir);
  const { state, statePath } = loadState(projectDir, { feature });
  const sop = findSop(config, state.sopId);
  const errors = validateState(state, sop);
  if (errors.length) throw new StageError(`状态文件不满足约束，停止 —— \`${statePath}\`：\n${errors.map((e) => `- ${e}`).join('\n')}`);
  const entry = state.stages[stageId];
  if (!entry) throw new StageError(`阶段 \`${stageId}\` 不在 SOP \`${sop.id}\` 中。`);
  if (!rule.from.includes(entry.status)) {
    throw new StageError(`阶段 \`${stageId}\` 当前为 \`${entry.status}\`，不允许 \`${action}\`（要求：${rule.from.map((s) => `\`${s}\``).join(' 或 ')}）。`);
  }
  if (action === 'start') {
    const idx = sop.stages.indexOf(stageId);
    const blocker = sop.stages.slice(0, idx).find((id) => state.stages[id].status !== 'done');
    if (blocker) throw new StageError(`阶段 \`${stageId}\` 之前的 \`${blocker}\` 尚未 \`done\`，不得开始。`);
  }
  const next = structuredClone(state);
  const target = next.stages[stageId];
  target.status = rule.to;
  if (action === 'fail') target.error = isNonEmptyString(error) ? error.trim() : '未提供原因';
  else delete target.error;
  if (action === 'reopen') target.reopenedAt = new Date().toISOString();
  const after = validateState(next, sop);
  if (after.length) throw new StageError(`转移后状态不满足约束，未写入：\n${after.map((e) => `- ${e}`).join('\n')}`);
  writeStateAtomic(statePath, next);
  const reread = readJson(statePath, '阶段状态');
  if (reread.stages[stageId].status !== rule.to) throw new StageError(`写后回读不一致 —— \`${statePath}\`。`);
  return { state: reread, statePath, sop, config };
}

/** 读取固定状态文件，返回其 SOP 与进度。 */
export function listState(projectDir, options) {
  const { statePath } = stagePaths(projectDir, options);
  if (!existsSync(statePath)) return [];
  try {
    const state = JSON.parse(readFileSync(statePath, 'utf8'));
    const stages = state.stages && typeof state.stages === 'object' ? Object.entries(state.stages) : [];
    const done = stages.filter(([, e]) => e && e.status === 'done').length;
    return [{ sopId: state.sopId, progress: `${done}/${stages.length}` }];
  } catch {
    return [{ sopId: '?', progress: '状态文件不可解析' }];
  }
}

// ---------- 启动参数 ----------
/**
 * 解析 `-sop <id>` 与 `-revise <stageId>`（支持 `--x` 与 `-x=v`），其余原样作为需求原文；
 * 带 `-revise` 时其余是对该阶段已发布产物的改动要求。
 */
export function parseArgs(input) {
  const text = Array.isArray(input) ? null : String(input ?? '');
  const tokens = text === null
    ? input.map((value) => ({ value, raw: value }))
    : [...text.matchAll(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)].map((match) => ({
      raw: match[0], value: match[0].replace(/"([^"]*)"|'([^']*)'/g, (_, double, single) => double ?? single),
      start: match.index, end: match.index + match[0].length,
    }));
  const flags = {};
  const removed = new Set();
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const option = token.raw.match(/^(-f|--feature|--?sop|--?revise)(?:=([^\n]*))?$/);
    if (!option) continue;
    const name = ['-f', '--feature'].includes(option[1]) ? 'feature' : option[1].replace(/^-+/, '');
    if (name === 'feature' && Object.hasOwn(flags, name)) throw new StageError('Feature option supplied more than once');
    removed.add(index);
    const value = option[2] === undefined ? tokens[++index]?.value : token.value.slice(option[1].length + 1);
    if (option[2] === undefined) removed.add(index);
    if (value === undefined) throw new StageError(`${option[1]} requires a value`);
    flags[name] = name === 'feature' ? parseFeatureArgs(['--feature', value]).feature : value;
  }
  let request;
  if (text === null) request = tokens.filter((_, index) => !removed.has(index)).map((token) => token.value).join(' ');
  else {
    let cursor = 0;
    request = '';
    for (const [index, token] of tokens.entries()) {
      request += text.slice(cursor, token.start);
      if (!removed.has(index)) request += token.raw;
      cursor = token.end;
    }
    request += text.slice(cursor);
    request = request.trim();
    const remaining = tokens.filter((_, index) => !removed.has(index));
    if (remaining.length === 1 && /^["']/.test(remaining[0].raw)) request = remaining[0].value;
  }
  return { sop: flags.sop ?? null, revise: flags.revise ?? null, request: request.trim(), ...(Object.hasOwn(flags, 'feature') ? { feature: flags.feature } : {}) };
}

/** 读取脚本输入：优先 argv，其次 stdin（非 TTY 时）。 */
export function readInput(argv) {
  if (argv.length > 0) return argv;
  if (process.stdin.isTTY) return '';
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

export const bullet = (items) => items.map((i) => `- ${i}`).join('\n');
