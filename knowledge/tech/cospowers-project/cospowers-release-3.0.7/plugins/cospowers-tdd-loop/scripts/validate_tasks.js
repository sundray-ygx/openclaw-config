#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TASK_ID = /^TASK-\d{3}$/;
const OPTIONAL_LISTS = ['acceptance', 'testRequirements', 'designRefs', 'writeScope'];
// request-driven 任务固定携带空 designRefs 数组，允许为空但不得包含重复项。
const EMPTY_ALLOWED_LISTS = ['designRefs'];

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(canonical(value), 'utf8').digest('hex')}`;
}

function isProjectRelative(value) {
  if (typeof value !== 'string' || value.trim() === '' || value !== value.trim()) return false;
  if (path.posix.isAbsolute(value) || path.win32.isAbsolute(value) || value.includes('\\')) return false;
  if (value === '.' || value.split('/').some((part) => part === '' || part === '.' || part === '..')) return false;
  if (/[*?\[\]{}<>]|\$\{|\.\.\./.test(value)) return false;
  return path.posix.normalize(value) === value;
}

function isAbsolutePath(value) {
  return typeof value === 'string' && (path.posix.isAbsolute(value) || path.win32.isAbsolute(value));
}

// 把一次路径违规分类为 'ok' | 'absolute' | 'invalid'。只有"绝对路径"这一种原因被降级
// （调用方决定提示不中止）；即便绝对形式，`..` 逃逸段、glob、模板/占位符仍判 invalid，
// 相对形式沿用 isProjectRelative 的全部既有约束（含反斜杠、`.`/`..`、非规范等）。
function pathViolation(value) {
  if (typeof value !== 'string' || value.trim() === '' || value !== value.trim()) return 'invalid';
  if (isAbsolutePath(value)) {
    if (/[*?\[\]{}<>]|\$\{|\.\.\./.test(value)) return 'invalid';
    if (value.split(/[\\/]+/).includes('..')) return 'invalid';
    return 'absolute';
  }
  return isProjectRelative(value) ? 'ok' : 'invalid';
}

// 仅用于路径归属/覆盖比较时的分隔符归一（Windows 反斜杠绝对路径按正斜杠前缀判断）。
function toSlash(value) {
  return typeof value === 'string' ? value.split('\\').join('/') : value;
}

// 把一条路径归一到用于覆盖/归属比较的身份：给出 projectRoot 时，相对路径按 projectRoot
// 解析、绝对路径按自身解析，使 `common/a.go` 与 `<root>/common/a.go` 指向同一身份。
function coverIdentity(projectRoot, value) {
  if (!projectRoot && !isAbsolutePath(value)) return toSlash(value);
  const resolved = isAbsolutePath(value) ? path.resolve(value) : path.resolve(projectRoot, value);
  return toSlash(path.normalize(resolved));
}

function validateStringList(task, key, at, errors, { required = false, nonEmpty = false } = {}) {
  const value = task[key];
  if (value === undefined) {
    if (required) errors.push(`${at}.${key} is required`);
    return [];
  }
  if (!Array.isArray(value)) {
    errors.push(`${at}.${key} must be an array`);
    return [];
  }
  if (nonEmpty && value.length === 0) errors.push(`${at}.${key} must be non-empty`);
  const seen = new Set();
  for (const item of value) {
    if (typeof item !== 'string' || item.trim() === '') errors.push(`${at}.${key} must contain non-empty strings`);
    else if (seen.has(item)) errors.push(`${at}.${key} must not contain duplicates: ${item}`);
    else seen.add(item);
  }
  return value;
}

function parseDesignRef(reference) {
  const separator = reference.indexOf('#');
  const filePart = separator < 0 ? reference : reference.slice(0, separator);
  const kind = pathViolation(filePart);
  if (kind !== 'ok' && kind !== 'absolute') return null;
  const extension = path.posix.extname(filePart).toLowerCase();
  if (!['.md', '.yaml', '.yml'].includes(extension)) return null;
  if (separator >= 0 && reference.slice(separator + 1).trim() === '') return null;
  return { filePart, absolute: kind === 'absolute' };
}

function validateTasks(document, options = {}) {
  const errors = [];
  const warnings = [];
  const projectRoot = options.projectRoot ? path.resolve(options.projectRoot) : null;
  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    return { valid: false, errors: ['tasks.json must be an object'], warnings };
  }
  if (document.protocolVersion !== '3.0') errors.push('protocolVersion must equal "3.0"');
  if (document.immutable !== true) errors.push('immutable must be true; only a frozen task set is accepted');
  if (!Array.isArray(document.tasks) || document.tasks.length === 0) {
    errors.push('tasks must be a non-empty array');
    return { valid: false, errors, warnings };
  }

  const byId = new Map();
  for (const [index, task] of document.tasks.entries()) {
    const at = `tasks[${index}]`;
    if (!task || typeof task !== 'object' || Array.isArray(task)) {
      errors.push(`${at} must be an object`);
      continue;
    }
    if (typeof task.id !== 'string' || !TASK_ID.test(task.id)) errors.push(`${at}.id must match TASK-NNN`);
    else if (byId.has(task.id)) errors.push(`duplicate task id: ${task.id}`);
    else byId.set(task.id, task);
    if (typeof task.objective !== 'string' || task.objective.trim() === '') errors.push(`${at}.objective must be a non-empty string`);
    if (task.verificationMode !== undefined && !['development', 'revalidation'].includes(task.verificationMode)) {
      errors.push(`${at}.verificationMode must be development or revalidation`);
    }
    if (task.l2Requirements !== undefined) {
      const refs = validateStringList(task, 'l2Requirements', at, errors);
      for (const ref of refs) {
        const match = /^(acceptance|testRequirements)\[(\d+)\]$/.exec(ref);
        if (!match || !Array.isArray(task[match[1]]) || Number(match[2]) >= task[match[1]].length) errors.push(`${at}.l2Requirements must reference an existing acceptance/testRequirements item`);
      }
    }
    const outputs = validateStringList(task, 'outputs', at, errors, { required: true, nonEmpty: true });
    const dependencies = validateStringList(task, 'dependencies', at, errors, { required: true });
    for (const output of outputs) {
      const kind = pathViolation(output);
      if (kind === 'invalid') errors.push(`${at}.outputs must contain concrete project-relative paths: ${output}`);
      else if (kind === 'absolute') warnings.push(`${at}.outputs uses an absolute path; the TDD contract expects project-relative paths: ${output}`);
    }
    for (const dependency of dependencies) if (typeof dependency === 'string' && !TASK_ID.test(dependency)) errors.push(`${at}.dependencies must contain TASK-NNN ids: ${dependency}`);
    for (const key of OPTIONAL_LISTS) validateStringList(task, key, at, errors, { nonEmpty: !EMPTY_ALLOWED_LISTS.includes(key) });
    for (const scope of Array.isArray(task.writeScope) ? task.writeScope : []) {
      const kind = pathViolation(scope);
      if (kind === 'invalid') errors.push(`${at}.writeScope must contain concrete project-relative paths: ${scope}`);
      else if (kind === 'absolute') warnings.push(`${at}.writeScope uses an absolute path; the TDD contract expects project-relative paths: ${scope}`);
    }
    for (const ref of Array.isArray(task.designRefs) ? task.designRefs : []) {
      if (typeof ref !== 'string') continue;
      const parsed = parseDesignRef(ref);
      if (!parsed) {
        errors.push(`${at}.designRefs must reference a concrete non-empty .md, .yaml, or .yml file: ${ref}`);
        continue;
      }
      if (parsed.absolute) {
        warnings.push(`${at}.designRefs uses an absolute path; the TDD contract expects project-relative paths: ${ref}`);
        try {
          const stat = fs.statSync(parsed.filePart);
          if (!stat.isFile() || stat.size === 0) errors.push(`${at}.designRefs is not an existing non-empty file: ${ref}`);
        } catch (_) {
          errors.push(`${at}.designRefs is not an existing non-empty file: ${ref}`);
        }
      } else if (projectRoot) {
        const file = path.resolve(projectRoot, parsed.filePart);
        try {
          const stat = fs.statSync(file);
          if (!stat.isFile() || stat.size === 0) errors.push(`${at}.designRefs is not an existing non-empty file: ${ref}`);
        } catch (_) {
          errors.push(`${at}.designRefs is not an existing non-empty file: ${ref}`);
        }
      }
    }
    if (Array.isArray(task.writeScope)) {
      for (const output of outputs) {
        const identity = coverIdentity(projectRoot, output);
        if (!task.writeScope.some((scope) => {
          const scopeIdentity = coverIdentity(projectRoot, scope);
          return identity === scopeIdentity || identity.startsWith(`${scopeIdentity}/`);
        })) {
          errors.push(`${at}.writeScope does not cover output: ${output}`);
        }
      }
    }
  }

  const outputOwners = new Map();
  for (const task of byId.values()) {
    for (const output of Array.isArray(task.outputs) ? task.outputs : []) {
      const key = coverIdentity(projectRoot, output);
      if (outputOwners.has(key)) errors.push(`output ${output} is owned by both ${outputOwners.get(key)} and ${task.id}`);
      else outputOwners.set(key, task.id);
    }
  }

  for (const task of byId.values()) {
    for (const dependency of Array.isArray(task.dependencies) ? task.dependencies : []) {
      if (!byId.has(dependency)) errors.push(`${task.id} depends on unknown task ${dependency}`);
      if (dependency === task.id) errors.push(`${task.id} cannot depend on itself`);
    }
  }
  if (errors.length) return { valid: false, errors, warnings };

  const indegree = new Map([...byId.keys()].map((id) => [id, 0]));
  const outgoing = new Map([...byId.keys()].map((id) => [id, []]));
  for (const task of byId.values()) {
    for (const dependency of task.dependencies || []) {
      indegree.set(task.id, indegree.get(task.id) + 1);
      outgoing.get(dependency).push(task.id);
    }
  }

  const layers = [];
  let ready = [...byId.keys()].filter((id) => indegree.get(id) === 0).sort();
  const order = [];
  while (ready.length) {
    const layer = ready;
    layers.push(layer);
    order.push(...layer);
    const next = [];
    for (const id of layer) {
      for (const child of outgoing.get(id).sort()) {
        indegree.set(child, indegree.get(child) - 1);
        if (indegree.get(child) === 0) next.push(child);
      }
    }
    ready = next.sort();
  }
  if (order.length !== byId.size) return { valid: false, errors: ['task dependency graph contains a cycle'], warnings };
  const reaches = (from, target, visited = new Set()) => {
    if (from === target) return true;
    if (visited.has(from)) return false;
    visited.add(from);
    const task = byId.get(from);
    return task ? (task.dependencies || []).some((dependency) => reaches(dependency, target, visited)) : false;
  };
  for (const task of byId.values()) {
    const direct = task.dependencies || [];
    for (const dependency of direct) {
      if (direct.some((other) => other !== dependency && reaches(other, dependency))) {
        errors.push(`${task.id} has transitively redundant dependency ${dependency}`);
      }
    }
  }
  if (errors.length) return { valid: false, errors, warnings };
  return { valid: true, digest: digest(document), order, layers, warnings };
}

function usageText() {
  return [
    'usage: validate_tasks.js <tasks.json> [project-root]',
    '',
    'Validates a frozen TDD tasks contract (protocolVersion 3.0, immutable task DAG).',
    '',
    'positional arguments:',
    '  tasks.json    path to the frozen tasks.json; must be the canonical tasks path',
    '                registered in the run-scoped init-result.json (output/<workflowRunId>/),',
    '                never the upstream input or a guessed path',
    '  project-root  project root; required so designRefs files are checked to exist',
    '                and be non-empty. When omitted, designRefs existence checks are',
    '                skipped, so validation is incomplete.',
    '',
    'options:',
    '  -h, --help    show this help and exit',
    '',
    'exit codes:',
    '  0  contract is valid',
    '  2  usage error (wrong arguments)',
    '  3  contract is invalid (see the printed {valid:false, errors:[...]} JSON)',
    '',
    'output:',
    '  one line of JSON. On success: {valid:true, digest, order, layers}.',
    '  On failure: {valid:false, errors:[...]}.',
  ].join('\n');
}

function main(argv) {
  if (argv.some((arg) => arg === '--help' || arg === '-h')) {
    process.stdout.write(`${usageText()}\n`);
    return 0;
  }
  if (![1, 2].includes(argv.length)) {
    process.stderr.write(`${usageText()}\n`);
    return 2;
  }
  let document;
  try {
    document = JSON.parse(fs.readFileSync(argv[0], 'utf8'));
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ valid: false, errors: [`tasks.json unreadable: ${error.message}`] })}\n`);
    return 3;
  }
  const result = validateTasks(document, argv[1] ? { projectRoot: argv[1] } : {});
  process.stdout.write(`${JSON.stringify(result)}\n`);
  return result.valid ? 0 : 3;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { canonical, digest, validateTasks };
