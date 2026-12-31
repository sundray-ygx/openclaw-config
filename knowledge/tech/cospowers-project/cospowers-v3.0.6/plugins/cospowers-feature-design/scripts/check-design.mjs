import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stageRootFor } from './paths.mjs';

export const outputs = ['index.md', 'ch02-对外接口.md', 'ch03-结构设计.md', 'ch04-流程设计.md', 'ch05-DFX特性设计.md', 'openapi.yaml'];
export const checkIds = ['FD-PRE', 'FD-REQ', 'FD-STRUCT', 'FD-API', 'FD-FLOW', 'FD-DFX', 'FD-FMEA'];
const weights = { feasibility: .35, testability: .25, requirements: .20, standards: .15, architecture: .05 };
const penalties = { Critical: 40, Error: 20, Warning: 8, Info: 0 };
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const issue = (issues, code, message) => issues.push({ code, message });
const inside = (base, path) => { const rel = relative(base, path); return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`)); };

// Resolve existing ancestors too: a not-yet-written output can have a symlink parent.
function physical(path) {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  return parent === path ? path : join(physical(parent), relative(parent, path));
}
const stageOf = projectRoot => stageRootFor(projectRoot);
const runIdPattern = /^\d{4}-\d{2}-\d{2}-[A-Za-z0-9][A-Za-z0-9_-]*?-\d{2}$/;
// 双根映射：`output/<file>` 位于 stage/output/<runId>/，`internal/<file>` 位于 stage/internal/（平铺）。
const absFile = (stage, runId, file) => file.startsWith('output/')
  ? join(stage, 'output', runId, file.slice('output/'.length))
  : file.startsWith('internal/') ? join(stage, 'internal', file.slice('internal/'.length)) : null;
function safeRunFile(stage, runId, file) {
  if (!nonempty(runId) || !nonempty(file) || file.includes('\\') || isAbsolute(file) || file.split('/').some(p => p === '..' || p === '.')) return false;
  const abs = absFile(stage, runId, file);
  return abs !== null && inside(physical(stage), physical(abs));
}
export function bindings(projectRoot, runId, requirementsPath) {
  const issues = [];
  for (const [name, value] of Object.entries({ projectRoot, requirementsPath })) {
    if (!nonempty(value) || !isAbsolute(value)) issue(issues, 'BINDING', `${name} 必须是绝对路径`);
  }
  if (!nonempty(runId)) issue(issues, 'BINDING', 'runId 必须非空');
  else if (!runIdPattern.test(runId)) issue(issues, 'RUN_ID', 'runId 必须形如 YYYY-MM-DD-<特性名>-NN（特性名仅限字母、数字、连字符与下划线）');
  if (issues.length) return issues;
  // stageRootFor 只接受已存在的绝对目录。项目根不可读时先报 PROJECT 并就此结束，
  // 不进入产物根推导，也不连带报告本次目录与来源问题。
  if (!existsSync(projectRoot) || !statSync(projectRoot).isDirectory()) { issue(issues, 'PROJECT', '项目根不可读'); return issues; }
  const stage = stageOf(projectRoot);
  const internalRoot = join(stage, 'internal');
  if (!inside(physical(projectRoot), physical(stage))) issue(issues, 'RUN_SCOPE', '特性阶段目录的真实路径越出项目根');
  if (!existsSync(internalRoot) || !statSync(internalRoot).isDirectory()) issue(issues, 'RUN', 'internal 工作区不存在');
  if (!existsSync(requirementsPath)) issue(issues, 'REQUIREMENTS', '系统需求来源不存在');
  else if (statSync(requirementsPath).isDirectory() && !existsSync(join(requirementsPath, 'index.md'))) issue(issues, 'REQUIREMENTS', '系统需求目录缺少 index.md');
  return issues;
}
function readJSON(path, issues) {
  try { return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')); }
  catch (error) { issue(issues, 'JSON', `${path}: ${error.message}`); return null; }
}
export function validatePlan(plan, { projectRoot, runId, requirementsPath }) {
  const issues = bindings(projectRoot, runId, requirementsPath);
  if (issues.length) return issues;
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return [...issues, { code: 'PLAN', message: 'Plan 必须为对象' }];
  if (plan.status !== 'ready') issue(issues, 'PLAN_STATUS', 'Plan 尚未 ready');
  for (const [key, expected] of Object.entries({ projectRoot, requirementsPath })) {
    if (!nonempty(plan[key]) || !isAbsolute(plan[key]) || resolve(plan[key]) !== resolve(expected)) issue(issues, 'PLAN_BINDING', `${key} 与调用绑定不一致`);
  }
  if (!nonempty(plan.runId) || plan.runId !== runId) issue(issues, 'PLAN_BINDING', 'runId 与调用绑定不一致');
  const stage = stageOf(projectRoot);
  const tasks = Array.isArray(plan.tasks) ? plan.tasks : [];
  const allowed = new Set([...outputs.map(f => `output/${f}`), 'internal/fmea-analysis.md']);
  const ids = new Map(), files = new Map();
  for (const task of tasks) {
    if (!task || typeof task !== 'object') { issue(issues, 'TASK', '任务必须为对象'); continue; }
    if (!nonempty(task.id) || ids.has(task.id)) issue(issues, 'TASK_ID', `任务 ID 缺失或重复：${task.id}`);
    else ids.set(task.id, task);
    if (!allowed.has(task.file) || !safeRunFile(stage, runId, task.file)) issue(issues, 'OWNERSHIP', `非法写入目标：${task.file}`);
    if (files.has(task.file)) issue(issues, 'OWNERSHIP', `多个任务写同一文件：${task.file}`);
    else files.set(task.file, task);
    if (task.writer !== (task.file === 'internal/fmea-analysis.md' ? 'fmea' : 'writer')) issue(issues, 'WRITER', `写者不匹配：${task.id}`);
    if (!Array.isArray(task.dependsOn) || task.dependsOn.some(d => !nonempty(d)) || new Set(task.dependsOn).size !== task.dependsOn.length) issue(issues, 'DEPENDENCY', `依赖列表无效：${task.id}`);
    if (!nonempty(task.completion)) issue(issues, 'COMPLETION', `缺完成条件：${task.id}`);
    if (!Array.isArray(task.units) || !task.units.length) issue(issues, 'UNITS', `缺写入单元：${task.id}`);
    for (const unit of Array.isArray(task.units) ? task.units : []) {
      if (!nonempty(unit?.scope) || !nonempty(unit?.target) || !Array.isArray(unit?.inputs) || !unit.inputs.length) { issue(issues, 'UNIT', `单元内容或输入缺失：${task.id}`); continue; }
      for (const ref of unit.inputs) if (!nonempty(ref?.path) || !isAbsolute(ref.path) || !nonempty(ref.section)) issue(issues, 'INPUT', `输入必须给绝对路径与章节：${task.id}`);
    }
  }
  for (const file of outputs) if (!files.has(`output/${file}`)) issue(issues, 'COVERAGE', `缺产物任务：${file}`);
  const visiting = new Set(), done = new Set();
  function visit(id) {
    if (visiting.has(id)) { issue(issues, 'CYCLE', `依赖成环：${id}`); return; }
    if (done.has(id)) return;
    visiting.add(id);
    for (const dep of Array.isArray(ids.get(id)?.dependsOn) ? ids.get(id).dependsOn : []) {
      if (!ids.has(dep)) issue(issues, 'DEPENDENCY', `${id} 依赖不存在：${dep}`);
      else visit(dep);
    }
    visiting.delete(id); done.add(id);
  }
  for (const id of ids.keys()) visit(id);
  function depends(task, target, seen = new Set()) {
    if (!task || seen.has(task.id)) return false;
    seen.add(task.id);
    return (Array.isArray(task.dependsOn) ? task.dependsOn : []).some(id => id === target || depends(ids.get(id), target, seen));
  }
  function requireEdge(consumer, producer) {
    if (files.has(consumer) && files.has(producer) && !depends(files.get(consumer), files.get(producer).id)) issue(issues, 'DEPENDENCY', `${consumer} 必须依赖 ${producer}`);
  }
  requireEdge('output/ch02-对外接口.md', 'output/openapi.yaml');
  requireEdge('internal/fmea-analysis.md', 'output/ch04-流程设计.md');
  requireEdge('output/ch05-DFX特性设计.md', 'internal/fmea-analysis.md');
  for (const f of outputs.filter(f => f !== 'index.md')) requireEdge('output/index.md', `output/${f}`);
  for (const task of ids.values()) for (const unit of Array.isArray(task.units) ? task.units : []) for (const ref of Array.isArray(unit?.inputs) ? unit.inputs : []) {
    if (!nonempty(ref?.path) || !isAbsolute(ref.path)) continue;
    const producer = [...files.values()].find(t => {
      const abs = nonempty(t.file) ? absFile(stage, runId, t.file) : null;
      return abs !== null && resolve(abs) === resolve(ref.path);
    });
    if (producer && producer.id !== task.id && !depends(task, producer.id)) issue(issues, 'INPUT_DEPENDENCY', `${task.id} 读取 ${producer.id} 却无依赖`);
    if (!producer && !existsSync(ref.path)) issue(issues, 'INPUT_MISSING', `输入不存在：${ref.path}`);
  }
  return issues;
}
export function scoreFindings(findings) {
  const dimensions = Object.fromEntries(Object.keys(weights).map(k => [k, 100]));
  for (const finding of findings) if (Object.hasOwn(dimensions, finding.dimension) && Object.hasOwn(penalties, finding.severity)) dimensions[finding.dimension] = Math.max(0, dimensions[finding.dimension] - penalties[finding.severity]);
  const score = Math.round(Object.entries(weights).reduce((s, [k, w]) => s + dimensions[k] * w, 0) * 100) / 100;
  const grade = findings.some(f => f.severity === 'Critical') ? 'F' : score >= 95 ? 'A' : score >= 80 ? 'B' : score >= 65 ? 'C' : 'D';
  return { score, grade };
}
export function validateReport(report, { projectRoot, runId }) {
  const stage = stageOf(projectRoot);
  const issues = [];
  if (!report || typeof report !== 'object' || Array.isArray(report)) return [{ code: 'REPORT', message: '报告必须为对象' }];
  if (!nonempty(report.runId) || report.runId !== runId) issue(issues, 'REPORT_BINDING', '报告 runId 与调用绑定不一致');
  if (!Number.isInteger(report.round) || report.round < 1 || report.round > 3) issue(issues, 'ROUND', 'round 必须为 1～3');
  if (!['passed', 'failed', 'blocked'].includes(report.status)) issue(issues, 'STATUS', '报告状态无效');
  if (!nonempty(report.details)) issue(issues, 'DETAILS', '缺少整体结论');
  if (!Array.isArray(report.checks) || !Array.isArray(report.findings)) return [...issues, { code: 'REPORT', message: 'checks 和 findings 必须为数组' }];
  const seen = new Set();
  for (const check of report.checks) {
    if (!check || !checkIds.includes(check.id) || seen.has(check.id)) { issue(issues, 'CHECK_ID', '检查 ID 无效或重复'); continue; }
    seen.add(check.id);
    if (!['pass', 'fail', 'not_applicable'].includes(check.verdict) || !nonempty(check.details) || !Array.isArray(check.refs) || !check.refs.every(nonempty) || !check.refs.length) issue(issues, 'CHECK', `检查缺结论或依据：${check.id}`);
    if (check.id !== 'FD-FMEA' && check.verdict === 'not_applicable') issue(issues, 'CHECK', `整体检查不可跳过，可在详情内说明具体条目不适用：${check.id}`);
  }
  const findingIds = new Set();
  for (const f of report.findings) {
    if (!f || typeof f !== 'object') { issue(issues, 'FINDING', '问题必须为对象'); continue; }
    for (const key of ['id', 'checkId', 'severity', 'dimension', 'route', 'file', 'location', 'problem', 'evidence', 'repair']) if (!nonempty(f[key])) issue(issues, 'FINDING', `问题缺字段：${key}`);
    if (findingIds.has(f.id)) issue(issues, 'FINDING_ID', `问题 ID 重复：${f.id}`);
    findingIds.add(f.id);
    if (!seen.has(f.checkId) || !Object.hasOwn(penalties, f.severity) || !Object.hasOwn(weights, f.dimension) || !['execute_repair', 'user_decision'].includes(f.route)) issue(issues, 'FINDING', `问题分类无效：${f.id}`);
    const allowed = new Set([...outputs.map(x => `output/${x}`), 'output/方案选型.md', 'internal/fmea-analysis.md']);
    if (!allowed.has(f.file) || !safeRunFile(stage, runId, f.file)) issue(issues, 'FINDING_PATH', `问题目标越界或不在产物内：${f.file}`);
    if (f.route === 'execute_repair' && f.file === 'output/方案选型.md') issue(issues, 'ROUTE', 'E 不得修改方案');
    if (!Array.isArray(f.relatedFiles) || f.relatedFiles.some(p => !allowed.has(p) || !safeRunFile(stage, runId, p) || (f.route === 'execute_repair' && p === 'output/方案选型.md'))) issue(issues, 'FINDING_PATH', '关联文件无效');
  }
  const fatal = f => ['Critical', 'Error'].includes(f?.severity);
  for (const check of report.checks.filter(c => c?.id)) {
    const hasError = report.findings.some(f => f?.checkId === check.id && fatal(f));
    if ((check.verdict === 'fail') !== hasError) issue(issues, 'VERDICT', `${check.id} 结论与阻塞问题不一致`);
  }
  const mechanicalFailed = report.checks.some(c => c?.id === 'FD-PRE' && c.verdict === 'fail');
  if (report.status === 'blocked' || mechanicalFailed) {
    if (report.score !== null || report.grade !== null) issue(issues, 'SCORE', '不完整评估不得评分');
    if (mechanicalFailed && report.status === 'passed') issue(issues, 'STATUS', '机械检查失败不能通过');
  } else {
    for (const id of checkIds) if (!seen.has(id)) issue(issues, 'CHECK_COVERAGE', `缺检查：${id}`);
    const expected = scoreFindings(report.findings.filter(f => f && typeof f === 'object'));
    if (report.score !== expected.score || report.grade !== expected.grade) issue(issues, 'SCORE', `应为 ${expected.score} / ${expected.grade}`);
    const passed = !report.findings.some(fatal) && !report.checks.some(c => c?.verdict === 'fail') && expected.score >= 80;
    if (report.status !== (passed ? 'passed' : 'failed')) issue(issues, 'STATUS', '整体状态与问题或分数不一致');
  }
  return issues;
}
// Mermaid sequenceDiagram 把半角分号当语句终止符，消息文本含分号会导致整图解析失败。
// 零依赖预检：仅检查时序图消息行冒号后的文本，其他图类型不做语法判断。
function checkMermaidSequence(file, content, issues) {
  for (const block of content.matchAll(/```mermaid\r?\n([\s\S]*?)```/g)) {
    if (!/^\s*sequenceDiagram\b/m.test(block[1])) continue;
    for (const line of block[1].split(/\r?\n/)) {
      if (!/->>|-->>|-x|--x|-\)|--\)/.test(line)) continue;
      const colon = line.indexOf(':');
      if (colon !== -1 && line.slice(colon + 1).includes(';')) issue(issues, 'MERMAID_SEQ', `${file}: 时序图消息文本含半角分号（mermaid 语句终止符，整图无法渲染），拆成多条消息：${line.trim().slice(0, 80)}`);
    }
  }
}
export function checkOutput(stage, runId) {
  const issues = [];
  const outputRoot = join(stage, 'output', runId);
  for (const file of ['方案选型.md', ...outputs]) {
    const rel = `output/${file}`, path = join(outputRoot, file);
    if (!safeRunFile(stage, runId, rel)) { issue(issues, 'OUTPUT_SCOPE', `文件越界：${file}`); continue; }
    if (!existsSync(path) || !statSync(path).isFile()) { issue(issues, 'OUTPUT_MISSING', `文件不存在或为空：${file}`); continue; }
    const content = readFileSync(path, 'utf8');
    if (!content.trim()) { issue(issues, 'OUTPUT_MISSING', `文件不存在或为空：${file}`); continue; }
    checkMermaidSequence(file, content, issues);
  }
  return issues;
}
export function runCheck(command, context) {
  let issues = bindings(context.projectRoot, context.runId, context.requirementsPath);
  if (issues.some(item => ['BINDING', 'PROJECT', 'RUN_ID'].includes(item.code))) return issues;
  const stage = stageOf(context.projectRoot || '');
  if (command === 'report') {
    // A blocked report must remain representable when its input source is unavailable.
    const pathErrors = issues.filter(i => i.code !== 'REQUIREMENTS');
    if (pathErrors.length) return pathErrors;
    if (!safeRunFile(stage, context.runId, 'internal/evaluation.json')) return [{ code: 'STATE_SCOPE', message: '内部文件真实路径越界' }];
    const report = readJSON(join(stage, 'internal', 'evaluation.json'), pathErrors);
    if (!report) return pathErrors;
    if (context.round !== undefined && report.round !== context.round) issue(pathErrors, 'ROUND_BINDING', '报告不属于本次调用轮次');
    if (report.status !== 'blocked') pathErrors.push(...issues.filter(i => i.code === 'REQUIREMENTS'));
    return [...pathErrors, ...validateReport(report, context)];
  }
  if (issues.length) return issues;
  const scheme = join(stage, 'output', context.runId, '方案选型.md');
  const header = safeRunFile(stage, context.runId, 'output/方案选型.md') && existsSync(scheme)
    ? readFileSync(scheme, 'utf8').replace(/^\uFEFF/, '').match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] : '';
  if (!/^approval:[ \t]*(?:confirmed|autorun_simulated)[ \t]*$/m.test(header || '')) issue(issues, 'APPROVAL', '方案尚未确认');
  const stateFile = command === 'plan' ? 'internal/plan.json' : null;
  if (stateFile && !safeRunFile(stage, context.runId, stateFile)) return [...issues, { code: 'STATE_SCOPE', message: '内部文件真实路径越界' }];
  if (command === 'plan') {
    const plan = readJSON(join(stage, 'internal', 'plan.json'), issues);
    if (plan) issues.push(...validatePlan(plan, context));
  } else if (command === 'output') issues.push(...checkOutput(stage, context.runId));
  else issue(issues, 'COMMAND', '只支持 plan、output、report');
  return issues;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [command, ...args] = process.argv.slice(2), params = {};
    for (let i = 0; i < args.length; i += 2) {
      if (!['--run', '--project', '--requirements', '--round'].includes(args[i]) || !args[i + 1] || params[args[i]]) throw new Error('参数为 --run <runId> --project <projectRoot> --requirements <requirementsPath>；report 另传 --round <轮次>');
      params[args[i]] = args[i + 1];
    }
    const round = params['--round'] === undefined ? undefined : Number(params['--round']);
    if (command === 'report' && (!Number.isInteger(round) || round < 1 || round > 3)) throw new Error('report 必须传入 --round 1～3');
    const issues = runCheck(command, { runId: params['--run'], projectRoot: params['--project'], requirementsPath: params['--requirements'], round });
    console.log(JSON.stringify({ status: issues.length ? 'invalid' : 'valid', issues }));
    process.exitCode = issues.length ? 1 : 0;
  } catch (error) {
    console.log(JSON.stringify({ status: 'invalid', issues: [{ code: 'IO_OR_ARGUMENT', message: error.message }] }));
    process.exitCode = 1;
  }
}
