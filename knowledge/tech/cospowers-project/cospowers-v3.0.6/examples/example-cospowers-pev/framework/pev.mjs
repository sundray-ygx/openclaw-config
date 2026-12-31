#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const PROTOCOL_VERSION = '1.0';
const PHASES = ['context', 'plan', 'execute', 'integrate', 'verify', 'repair', 'completed'];
const SEVERITIES = ['critical', 'error', 'warning', 'info'];
const ROUTES = ['repair', 'user_decision', 'none'];

class PevError extends Error {
  constructor(message, code = 10, details = undefined) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function now() {
  return new Date().toISOString();
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new PevError(`无法读取 JSON：${file}（${error.message}）`, 10);
  }
}

function atomicWriteJson(file, value) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const temp = path.join(dir, `.pev-${process.pid}-${Date.now()}.tmp`);
  try {
    fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    fs.renameSync(temp, file);
  } catch (error) {
    try { fs.unlinkSync(temp); } catch { /* ignore cleanup failure */ }
    throw new PevError(`无法原子写入：${file}（${error.message}）`, 10);
  }
}

function parseArgs(argv) {
  const command = argv[0];
  const options = {};
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) {
      throw new PevError(`无法识别的参数：${token}`, 2);
    }
    const key = token.slice(2);
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) {
      throw new PevError(`参数 --${key} 缺少值`, 2);
    }
    options[key] = value;
    index += 1;
  }
  return { command, options };
}

function requireOption(options, name) {
  const value = options[name];
  if (!value) throw new PevError(`缺少参数 --${name}`, 2);
  return value;
}

function resolveExisting(fileOrDir, label) {
  const resolved = path.resolve(fileOrDir);
  if (!fs.existsSync(resolved)) throw new PevError(`${label}不存在：${resolved}`, 10);
  return fs.realpathSync(resolved);
}

function safeRelativePath(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new PevError(`${label}必须是非空相对路径`, 11);
  }
  const normalized = path.normalize(value);
  if (path.isAbsolute(value) || normalized === '.' || normalized === '..' || normalized.startsWith(`..${path.sep}`)) {
    throw new PevError(`${label}必须位于目标根目录内：${value}`, 11);
  }
  return normalized;
}

function ensureInside(parent, child, label) {
  const relative = path.relative(parent, child);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new PevError(`${label}越出允许目录：${child}`, 10);
  }
}

function validateStageConfig(stageConfigPath) {
  const configPath = resolveExisting(stageConfigPath, 'stage config');
  const stageDir = path.dirname(configPath);
  const config = readJson(configPath);
  const problems = [];

  if (!isObject(config)) problems.push('根节点必须是对象');
  if (config.protocolVersion !== PROTOCOL_VERSION) problems.push(`protocolVersion 必须为 ${PROTOCOL_VERSION}`);
  if (typeof config.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(config.id)) {
    problems.push('id 必须是 1～64 位小写字母、数字或连字符，并以字母或数字开头');
  }
  if (typeof config.name !== 'string' || !config.name.trim()) problems.push('name 必须是非空字符串');
  if (!['interactive', 'autonomous'].includes(config.mode)) problems.push('mode 必须为 interactive 或 autonomous');
  if (!['artifact', 'workspace'].includes(config.delivery)) problems.push('delivery 必须为 artifact 或 workspace');
  if (!Number.isInteger(config.maxRepairRounds) || config.maxRepairRounds < 0) {
    problems.push('maxRepairRounds 必须是大于等于 0 的整数');
  }
  if (!isObject(config.inputs)) problems.push('inputs 必须是对象');
  if (!isObject(config.outputs) || Object.keys(config.outputs).length === 0) {
    problems.push('outputs 必须是非空对象');
  } else {
    const outputPaths = [];
    for (const [key, relative] of Object.entries(config.outputs)) {
      try {
        outputPaths.push({ key, relative: safeRelativePath(relative, `outputs.${key}`) });
      } catch (error) {
        problems.push(error.message);
      }
    }
    for (let left = 0; left < outputPaths.length; left += 1) {
      for (let right = left + 1; right < outputPaths.length; right += 1) {
        const first = outputPaths[left];
        const second = outputPaths[right];
        const firstToSecond = path.relative(first.relative, second.relative);
        const secondToFirst = path.relative(second.relative, first.relative);
        const same = firstToSecond === '';
        const nested = (
          (firstToSecond && firstToSecond !== '..' && !firstToSecond.startsWith(`..${path.sep}`) && !path.isAbsolute(firstToSecond))
          || (secondToFirst && secondToFirst !== '..' && !secondToFirst.startsWith(`..${path.sep}`) && !path.isAbsolute(secondToFirst))
        );
        if (same || nested) {
          problems.push(`outputs.${first.key} 与 outputs.${second.key} 的路径重复或相互包含`);
        }
      }
    }
  }

  const execution = config.execution;
  if (!isObject(execution)) {
    problems.push('execution 必须是对象');
  } else {
    if (typeof execution.parallel !== 'boolean') problems.push('execution.parallel 必须是布尔值');
    if (!['auto', 'always', 'never'].includes(execution.integration)) {
      problems.push('execution.integration 必须为 auto、always 或 never');
    }
  }

  const quality = config.quality;
  if (!isObject(quality)) {
    problems.push('quality 必须是对象');
  } else {
    try {
      const checklist = safeRelativePath(quality.checklist, 'quality.checklist');
      const checklistPath = path.resolve(stageDir, checklist);
      ensureInside(stageDir, checklistPath, 'quality.checklist');
      if (!fs.existsSync(checklistPath)) problems.push(`质量清单不存在：${quality.checklist}`);
      else if (readChecklistIds(checklistPath).length === 0) problems.push('质量清单至少需要一条 `[规则ID]` 规则');
    } catch (error) {
      problems.push(error.message);
    }
    if (!Array.isArray(quality.blockingSeverities) || quality.blockingSeverities.length === 0) {
      problems.push('quality.blockingSeverities 必须是非空数组');
    } else if (quality.blockingSeverities.some((severity) => !SEVERITIES.includes(severity))) {
      problems.push(`quality.blockingSeverities 只允许：${SEVERITIES.join(', ')}`);
    }
    if (quality.checks !== undefined && !Array.isArray(quality.checks)) {
      problems.push('quality.checks 必须是数组');
    } else {
      for (const relative of quality.checks || []) {
        try {
          const safe = safeRelativePath(relative, 'quality.checks[]');
          const script = path.resolve(stageDir, safe);
          ensureInside(stageDir, script, 'quality.checks[]');
          if (!fs.existsSync(script)) problems.push(`客观检查脚本不存在：${relative}`);
          else if (path.extname(script) !== '.mjs') problems.push(`客观检查脚本必须使用 .mjs：${relative}`);
        } catch (error) {
          problems.push(error.message);
        }
      }
    }
  }

  if (problems.length) throw new PevError(`stage config 无效：\n- ${problems.join('\n- ')}`, 11);
  return { config, configPath, stageDir };
}

function readChecklistIds(checklistPath) {
  const text = fs.readFileSync(checklistPath, 'utf8');
  const ids = [];
  const seen = new Set();
  const pattern = /^\s*[-*]\s*\[([A-Za-z0-9][A-Za-z0-9._-]*)\]\s+/gm;
  for (const match of text.matchAll(pattern)) {
    if (seen.has(match[1])) throw new PevError(`质量清单存在重复规则 ID：${match[1]}`, 11);
    seen.add(match[1]);
    ids.push(match[1]);
  }
  return ids;
}

function statePath(runRoot) {
  return path.join(runRoot, 'state.json');
}

function loadRun(runRootInput) {
  const runRoot = resolveExisting(runRootInput, 'run root');
  const state = readJson(statePath(runRoot));
  if (state.protocolVersion !== PROTOCOL_VERSION) throw new PevError('state.json 协议版本不受支持', 10);
  if (!PHASES.includes(state.phase)) throw new PevError(`state.json 含未知 phase：${state.phase}`, 10);
  const stage = validateStageConfig(state.stageConfigPath);
  if (stage.config.id !== state.stageId) throw new PevError('stage config 与 state.json 的 stageId 不一致', 10);
  return { runRoot, state, ...stage };
}

function runPaths(runRoot, state, config) {
  const targetRoot = config.delivery === 'artifact' ? path.join(runRoot, 'candidate') : state.projectRoot;
  const roundRoot = path.join(runRoot, 'verify', `round-${state.round}`);
  return {
    runRoot,
    statePath: statePath(runRoot),
    contextPath: path.join(runRoot, 'context.md'),
    planPath: path.join(runRoot, 'plan.md'),
    workRoot: path.join(runRoot, 'work'),
    candidateRoot: targetRoot,
    outputRoot: path.join(runRoot, 'output'),
    roundRoot,
    checksPath: path.join(roundRoot, 'checks.json'),
    evaluationPath: path.join(roundRoot, 'evaluation.json'),
    evaluationReportPath: path.join(roundRoot, 'evaluation.md'),
  };
}

function nonEmpty(file) {
  try { return fs.statSync(file).isFile() && fs.statSync(file).size > 0; } catch { return false; }
}

function nonEmptyArtifact(target) {
  try {
    const stat = fs.statSync(target);
    if (stat.isFile()) return stat.size > 0;
    if (stat.isDirectory()) return fs.readdirSync(target).length > 0;
    return false;
  } catch {
    return false;
  }
}

function outputProblems(run) {
  const paths = runPaths(run.runRoot, run.state, run.config);
  const problems = [];
  for (const [key, relative] of Object.entries(run.config.outputs)) {
    const target = path.resolve(paths.candidateRoot, safeRelativePath(relative, `outputs.${key}`));
    ensureInside(paths.candidateRoot, target, `outputs.${key}`);
    if (!nonEmptyArtifact(target)) problems.push(`${key} 缺失或为空：${target}`);
  }
  return problems;
}

function checkArtifact(run, artifact) {
  const paths = runPaths(run.runRoot, run.state, run.config);
  const problems = [];
  if (artifact === 'context' && !nonEmpty(paths.contextPath)) problems.push(`Context 缺失或为空：${paths.contextPath}`);
  else if (artifact === 'plan' && !nonEmpty(paths.planPath)) problems.push(`Plan 缺失或为空：${paths.planPath}`);
  else if (artifact === 'candidate') problems.push(...outputProblems(run));
  else if (artifact === 'evaluation') {
    problems.push(...validateEvaluation(run).problems);
    if (!nonEmpty(paths.evaluationReportPath)) problems.push(`评审报告缺失或为空：${paths.evaluationReportPath}`);
  } else if (!['context', 'plan', 'candidate', 'evaluation'].includes(artifact)) {
    throw new PevError(`未知 artifact：${artifact}`, 2);
  }
  return { artifact, valid: problems.length === 0, problems, paths };
}

function normalizeFinding(finding, index, source = 'review') {
  const raw = typeof finding === 'string' ? { message: finding } : finding;
  if (!isObject(raw)) throw new PevError(`${source} finding ${index + 1} 必须是字符串或对象`, 3);
  const severity = raw.severity || 'error';
  if (!SEVERITIES.includes(severity)) throw new PevError(`${source} finding ${index + 1} severity 非法`, 3);
  const route = raw.route || (['critical', 'error'].includes(severity) ? 'repair' : 'none');
  if (!ROUTES.includes(route)) throw new PevError(`${source} finding ${index + 1} route 非法`, 3);
  if (typeof raw.message !== 'string' || !raw.message.trim()) {
    throw new PevError(`${source} finding ${index + 1} 缺少 message`, 3);
  }
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : `${source.toUpperCase()}-${String(index + 1).padStart(3, '0')}`,
    severity,
    route,
    message: raw.message,
    ...(typeof raw.location === 'string' && raw.location ? { location: raw.location } : {}),
    ...(typeof raw.ownerTask === 'string' && raw.ownerTask ? { ownerTask: raw.ownerTask } : {}),
    ...(Array.isArray(raw.affectedFiles) ? { affectedFiles: raw.affectedFiles } : {}),
    source,
  };
}

function findingRouteProblems(findings, blockingSeverities) {
  const blocking = new Set(blockingSeverities);
  return findings
    .filter((finding) => blocking.has(finding.severity) && finding.route === 'none')
    .map((finding) => `阻断 finding 不能使用 route none：${finding.id}`);
}

function validateEvaluation(run) {
  const paths = runPaths(run.runRoot, run.state, run.config);
  const problems = [];
  let evaluation = null;
  try { evaluation = readJson(paths.evaluationPath); } catch (error) { problems.push(error.message); }
  if (!evaluation) return { problems, evaluation: null, findings: [] };
  if (!isObject(evaluation)) problems.push('evaluation.json 根节点必须是对象');
  if (evaluation.round !== run.state.round) problems.push(`evaluation.round 必须等于当前轮次 ${run.state.round}`);
  if (!Array.isArray(evaluation.checkedRuleIds)) problems.push('evaluation.checkedRuleIds 必须是数组');
  if (!Array.isArray(evaluation.findings)) problems.push('evaluation.findings 必须是数组');

  const checklistPath = path.resolve(run.stageDir, safeRelativePath(run.config.quality.checklist, 'quality.checklist'));
  const requiredIds = readChecklistIds(checklistPath);
  const checked = new Set(Array.isArray(evaluation.checkedRuleIds) ? evaluation.checkedRuleIds : []);
  const missing = requiredIds.filter((id) => !checked.has(id));
  if (missing.length) problems.push(`未覆盖质量规则：${missing.join(', ')}`);

  const findings = [];
  if (Array.isArray(evaluation.findings)) {
    for (let index = 0; index < evaluation.findings.length; index += 1) {
      try { findings.push(normalizeFinding(evaluation.findings[index], index, 'review')); }
      catch (error) { problems.push(error.message); }
    }
  }
  problems.push(...findingRouteProblems(findings, run.config.quality.blockingSeverities));
  return { problems, evaluation, findings };
}

function runChecks(run) {
  if (run.state.status !== 'running') throw new PevError(`当前状态 ${run.state.status} 不允许运行检查`, 10);
  const paths = runPaths(run.runRoot, run.state, run.config);
  fs.mkdirSync(paths.roundRoot, { recursive: true });
  const results = [];
  const ids = new Set();
  for (const relative of run.config.quality.checks || []) {
    const script = path.resolve(run.stageDir, safeRelativePath(relative, 'quality.checks[]'));
    ensureInside(run.stageDir, script, 'quality.checks[]');
    const result = spawnSync(process.execPath, [script, paths.candidateRoot, run.runRoot, run.configPath], {
      encoding: 'utf8',
      cwd: run.state.projectRoot,
    });
    if (result.status !== 0) {
      throw new PevError(`客观检查执行失败：${relative}\n${(result.stderr || '').trim()}`, 10);
    }
    let check;
    try { check = JSON.parse((result.stdout || '').trim()); }
    catch (error) { throw new PevError(`客观检查未输出合法 JSON：${relative}（${error.message}）`, 10); }
    if (!isObject(check) || typeof check.id !== 'string' || !check.id || typeof check.passed !== 'boolean') {
      throw new PevError(`客观检查输出必须包含 id 和 passed：${relative}`, 10);
    }
    if (ids.has(check.id)) throw new PevError(`客观检查 ID 重复：${check.id}`, 10);
    ids.add(check.id);
    if (!Array.isArray(check.findings)) throw new PevError(`客观检查 findings 必须是数组：${relative}`, 10);
    const normalizedFindings = [];
    for (let index = 0; index < check.findings.length; index += 1) {
      try {
        normalizedFindings.push(normalizeFinding(check.findings[index], index, check.id));
      } catch (error) {
        throw new PevError(`客观检查 finding 无效：${relative}（${error.message}）`, 10);
      }
    }
    const routeProblems = findingRouteProblems(normalizedFindings, run.config.quality.blockingSeverities);
    if (routeProblems.length) {
      throw new PevError(`客观检查 finding 无效：${relative}\n- ${routeProblems.join('\n- ')}`, 10);
    }
    results.push(check);
  }
  const document = { protocolVersion: PROTOCOL_VERSION, round: run.state.round, results };
  atomicWriteJson(paths.checksPath, document);
  return { status: 'valid', checksPath: paths.checksPath, results };
}

function readCheckFindings(run) {
  const paths = runPaths(run.runRoot, run.state, run.config);
  const configured = run.config.quality.checks || [];
  if (!configured.length) return [];
  if (!fs.existsSync(paths.checksPath)) throw new PevError(`缺少本轮客观检查结果：${paths.checksPath}`, 3);
  const document = readJson(paths.checksPath);
  if (document.round !== run.state.round || !Array.isArray(document.results)) {
    throw new PevError('checks.json 与当前轮次不一致或结构非法', 3);
  }
  if (document.results.length !== configured.length) throw new PevError('checks.json 未覆盖全部客观检查', 3);
  const findings = [];
  for (const check of document.results) {
    if (!Array.isArray(check.findings) || check.findings.length === 0) {
      if (!check.passed) {
        findings.push(normalizeFinding({ id: check.id, message: `客观检查 ${check.id} 未通过`, severity: 'error', route: 'repair' }, 0, check.id));
      }
      continue;
    }
    check.findings.forEach((finding, index) => findings.push(normalizeFinding(finding, index, check.id)));
  }
  return findings;
}

function copyDeclaredOutputs(run) {
  const paths = runPaths(run.runRoot, run.state, run.config);
  if (run.config.delivery !== 'artifact') return paths.outputRoot;
  const problems = outputProblems(run);
  if (problems.length) throw new PevError(`候选产物不完整：\n- ${problems.join('\n- ')}`, 3);

  if (fs.existsSync(paths.outputRoot)) {
    const published = Object.values(run.config.outputs).every((relative) => nonEmptyArtifact(path.resolve(paths.outputRoot, safeRelativePath(relative, 'output'))));
    if (published) return paths.outputRoot;
    throw new PevError(`发布目录已存在但不完整：${paths.outputRoot}`, 10);
  }

  const temp = `${paths.outputRoot}.tmp-${process.pid}-${Date.now()}`;
  fs.mkdirSync(temp, { recursive: true });
  try {
    for (const relative of Object.values(run.config.outputs)) {
      const safe = safeRelativePath(relative, 'output');
      const source = path.resolve(paths.candidateRoot, safe);
      const target = path.resolve(temp, safe);
      ensureInside(temp, target, '发布目标');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.cpSync(source, target, { recursive: true, errorOnExist: true });
    }
    fs.renameSync(temp, paths.outputRoot);
  } catch (error) {
    try { fs.rmSync(temp, { recursive: true, force: true }); } catch { /* ignore cleanup failure */ }
    throw new PevError(`发布失败：${error.message}`, 10);
  }
  return paths.outputRoot;
}

function commandDoctor(options) {
  if (Number(process.versions.node.split('.')[0]) < 18) throw new PevError(`Node.js 版本过低：${process.versions.node}，需要 18 或以上`, 10);
  const stage = validateStageConfig(requireOption(options, 'stage-config'));
  return { status: 'valid', node: process.versions.node, stageId: stage.config.id, stageConfigPath: stage.configPath };
}

function commandInit(options) {
  const projectRoot = resolveExisting(requireOption(options, 'project-root'), 'project root');
  const feature = requireOption(options, 'feature');
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(feature)) {
    throw new PevError('feature 必须是 1～64 位字母、数字、下划线或连字符，并以字母或数字开头', 2);
  }
  fs.accessSync(projectRoot, fs.constants.W_OK);
  const stage = validateStageConfig(requireOption(options, 'stage-config'));
  const featureRoot = path.join(projectRoot, '.cospowers', feature);
  const runRoot = path.join(featureRoot, stage.config.id);
  ensureInside(path.join(projectRoot, '.cospowers'), runRoot, 'run root');
  fs.mkdirSync(runRoot, { recursive: true });

  const existingState = statePath(runRoot);
  if (fs.existsSync(existingState)) {
    const existing = loadRun(runRoot);
    if (existing.state.projectRoot !== projectRoot || existing.state.stageId !== stage.config.id) {
      throw new PevError('已有 run 与本次项目或阶段不一致，拒绝混用', 10);
    }
    return { status: 'valid', resumed: true, state: existing.state, paths: runPaths(runRoot, existing.state, existing.config) };
  }

  const state = {
    protocolVersion: PROTOCOL_VERSION,
    runId: `${feature}-${stage.config.id}`,
    feature,
    stageId: stage.config.id,
    stageConfigPath: stage.configPath,
    projectRoot,
    status: 'running',
    phase: 'context',
    round: 1,
    repairCount: 0,
    maxRepairRounds: stage.config.maxRepairRounds,
    createdAt: now(),
  };
  atomicWriteJson(existingState, state);
  const paths = runPaths(runRoot, state, stage.config);
  fs.mkdirSync(paths.workRoot, { recursive: true });
  fs.mkdirSync(paths.roundRoot, { recursive: true });
  if (stage.config.delivery === 'artifact') fs.mkdirSync(paths.candidateRoot, { recursive: true });
  return { status: 'valid', resumed: false, state, paths };
}

function commandStatus(options) {
  const run = loadRun(requireOption(options, 'run-root'));
  return { status: 'valid', state: run.state, paths: runPaths(run.runRoot, run.state, run.config) };
}

function commandCheck(options) {
  const run = loadRun(requireOption(options, 'run-root'));
  const result = checkArtifact(run, requireOption(options, 'artifact'));
  if (!result.valid) throw new PevError(`产物检查失败：\n- ${result.problems.join('\n- ')}`, 3, result);
  return { status: 'valid', artifact: result.artifact, paths: result.paths };
}

function commandPhase(options) {
  const run = loadRun(requireOption(options, 'run-root'));
  const next = requireOption(options, 'name');
  if (!['plan', 'execute', 'integrate', 'verify'].includes(next)) throw new PevError(`不能手工进入 phase：${next}`, 2);
  if (run.state.status !== 'running') throw new PevError(`当前状态 ${run.state.status} 不允许切换 phase`, 10);
  if (run.state.phase === next) return { status: 'valid', state: run.state, paths: runPaths(run.runRoot, run.state, run.config) };

  const previousPhase = run.state.phase;
  const allowed = {
    context: ['plan'],
    plan: ['execute'],
    execute: ['integrate', 'verify'],
    integrate: ['verify'],
    repair: ['plan', 'verify'],
  };
  if (!(allowed[run.state.phase] || []).includes(next)) {
    throw new PevError(`非法 phase 转移：${run.state.phase} -> ${next}`, 10);
  }
  if (next === 'plan') commandCheck({ 'run-root': run.runRoot, artifact: 'context' });
  if (next === 'execute') commandCheck({ 'run-root': run.runRoot, artifact: 'plan' });
  if (next === 'verify') commandCheck({ 'run-root': run.runRoot, artifact: 'candidate' });
  if (previousPhase === 'repair' && next === 'plan') {
    const currentPlan = path.join(run.runRoot, 'plan.md');
    if (nonEmpty(currentPlan)) {
      const archivedPlan = path.join(run.runRoot, 'work', `plan-before-replan-round-${run.state.round}.md`);
      fs.copyFileSync(currentPlan, archivedPlan);
    }
    run.state.round += 1;
  } else if (previousPhase === 'repair' && next === 'verify') {
    run.state.round += 1;
  }
  run.state.phase = next;
  run.state.updatedAt = now();
  atomicWriteJson(statePath(run.runRoot), run.state);
  const paths = runPaths(run.runRoot, run.state, run.config);
  fs.mkdirSync(paths.roundRoot, { recursive: true });
  return { status: 'valid', state: run.state, paths };
}

function commandChecks(options) {
  const run = loadRun(requireOption(options, 'run-root'));
  if (run.state.phase !== 'verify') throw new PevError('只有 verify phase 可以运行客观检查', 10);
  commandCheck({ 'run-root': run.runRoot, artifact: 'candidate' });
  return runChecks(run);
}

function commandResume(options) {
  const run = loadRun(requireOption(options, 'run-root'));
  const next = options.phase || 'repair';
  if (run.state.status !== 'waiting-user') throw new PevError('只有 waiting-user 状态可以 resume', 10);
  if (!['plan', 'repair'].includes(next)) throw new PevError('resume phase 只能为 plan 或 repair', 2);
  run.state.status = 'running';
  run.state.phase = next;
  run.state.updatedAt = now();
  atomicWriteJson(statePath(run.runRoot), run.state);
  return { status: 'valid', state: run.state, paths: runPaths(run.runRoot, run.state, run.config) };
}

function commandVerdict(options) {
  const run = loadRun(requireOption(options, 'run-root'));
  if (run.state.status === 'completed') {
    return { status: 'completed', action: 'complete', paths: runPaths(run.runRoot, run.state, run.config) };
  }
  if (run.state.status !== 'running' || run.state.phase !== 'verify') {
    throw new PevError(`verdict 需要 running/verify，当前为 ${run.state.status}/${run.state.phase}`, 10);
  }

  const evaluation = validateEvaluation(run);
  if (evaluation.problems.length) throw new PevError(`Evaluation 不可裁决：\n- ${evaluation.problems.join('\n- ')}`, 3);
  const findings = [...evaluation.findings, ...readCheckFindings(run)];
  const routeProblems = findingRouteProblems(findings, run.config.quality.blockingSeverities);
  if (routeProblems.length) throw new PevError(`Evaluation 不可裁决：\n- ${routeProblems.join('\n- ')}`, 3);
  const blockingSet = new Set(run.config.quality.blockingSeverities);
  const userDecisions = findings.filter((finding) => finding.route === 'user_decision');
  const blocking = findings.filter((finding) => blockingSet.has(finding.severity));

  if (userDecisions.length) {
    run.state.status = 'waiting-user';
    run.state.phase = 'context';
    run.state.lastVerdict = { action: 'user_decision', round: run.state.round, findingIds: userDecisions.map((finding) => finding.id) };
    run.state.updatedAt = now();
    atomicWriteJson(statePath(run.runRoot), run.state);
    return { status: 'waiting-user', action: 'user_decision', findings: userDecisions, paths: runPaths(run.runRoot, run.state, run.config) };
  }

  if (blocking.length) {
    if (run.state.repairCount >= run.state.maxRepairRounds) {
      run.state.status = 'blocked';
      run.state.lastVerdict = { action: 'blocked', round: run.state.round, findingIds: blocking.map((finding) => finding.id) };
      run.state.updatedAt = now();
      atomicWriteJson(statePath(run.runRoot), run.state);
      return { status: 'blocked', action: 'blocked', findings: blocking, paths: runPaths(run.runRoot, run.state, run.config) };
    }
    run.state.repairCount += 1;
    run.state.phase = 'repair';
    run.state.lastVerdict = { action: 'repair', round: run.state.round, findingIds: blocking.map((finding) => finding.id) };
    run.state.updatedAt = now();
    atomicWriteJson(statePath(run.runRoot), run.state);
    return { status: 'retry', action: 'repair', repairRound: run.state.repairCount, findings: blocking, paths: runPaths(run.runRoot, run.state, run.config) };
  }

  const outputRoot = copyDeclaredOutputs(run);
  run.state.status = 'completed';
  run.state.phase = 'completed';
  run.state.completedAt = now();
  run.state.lastVerdict = { action: 'complete', round: run.state.round, findingIds: [] };
  atomicWriteJson(statePath(run.runRoot), run.state);
  return {
    status: 'completed',
    action: 'complete',
    outputRoot: run.config.delivery === 'artifact' ? outputRoot : run.state.projectRoot,
    evaluationReportPath: runPaths(run.runRoot, run.state, run.config).evaluationReportPath,
    paths: runPaths(run.runRoot, run.state, run.config),
  };
}

function emit(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function main() {
  const { command, options } = parseArgs(process.argv.slice(2));
  const commands = {
    doctor: commandDoctor,
    init: commandInit,
    status: commandStatus,
    check: commandCheck,
    phase: commandPhase,
    checks: commandChecks,
    resume: commandResume,
    verdict: commandVerdict,
  };
  if (!command || !commands[command]) {
    throw new PevError(`命令必须是：${Object.keys(commands).join(', ')}`, 2);
  }
  const result = commands[command](options);
  emit(result);
}

try {
  main();
} catch (error) {
  const code = error instanceof PevError ? error.code : 10;
  emit({ status: 'invalid', code, message: error.message, ...(error.details ? { details: error.details } : {}) });
  process.exit(code);
}
