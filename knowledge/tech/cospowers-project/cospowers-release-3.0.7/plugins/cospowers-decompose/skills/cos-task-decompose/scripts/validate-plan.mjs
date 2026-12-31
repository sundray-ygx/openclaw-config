#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stageRootFor } from '../../../scripts/paths.mjs';

const TASK_START = '<!-- cospowers:task-facts:start -->';
const TASK_END = '<!-- cospowers:task-facts:end -->';
const DAG_START = '<!-- cospowers:dag:start -->';
const DAG_END = '<!-- cospowers:dag:end -->';

const FILES = ['implementation-plan.md', 'task-graph.md', 'tasks.json'];
const SAFE_RUN_ID = /^\d{4}-\d{2}-\d{2}-[A-Za-z0-9][A-Za-z0-9._-]*-\d{2}$/u;
const TASK_ID = /^TASK-\d{3}$/u;
const TOP_LEVEL_KEYS = ['protocolVersion', 'immutable', 'tasks'];
const TASK_KEYS = [
  'id', 'repository', 'objective', 'outputs', 'dependencies', 'acceptance',
  'testRequirements', 'designRefs', 'writeScope'
];
const TASK_FACTS_HEADING = '## Task Facts';
const TASK_FACTS_HEADER = ['Task ID', 'Repository', 'Objective', 'Outputs', 'Direct Dependencies'];
const PLACEHOLDER = /\b(?:TODO|TBD|PLACEHOLDER)\b|待确认|模板(?:示例|内容)|<\s*(?:project-root|run-NNN|round-N|placeholder|\.\.\.)\s*>|\{\{[^}\n]+\}\}/iu;
const GLOB = /[*?\[\]{}]/u;

function markdownEscape(value) {
  return value.replace(/[&|`;]|\r\n|\r|\n/gu, (char) => {
    if (char === '&') return '&amp;';
    if (char === '|') return '&#124;';
    if (char === '`') return '&#96;';
    if (char === ';') return '&#59;';
    return '&#10;';
  });
}

function mermaidEscape(value) {
  return value.replace(/&/gu, '&amp;').replace(/"/gu, '&quot;').replace(/\]/gu, '&#93;').replace(/\r\n|\r|\n/gu, '<br/>');
}

function taskFactsBody(tasks) {
  return [
    '## Task Facts', '',
    '| Task ID | Repository | Objective | Outputs | Direct Dependencies |',
    '|---|---|---|---|---|',
    ...tasks.map((task) => `| ${task.id} | \`${markdownEscape(task.repository)}\` | ${markdownEscape(task.objective)} | ${task.outputs.map((output) => `\`${markdownEscape(output)}\``).join('; ')} | ${task.dependencies.length === 0 ? 'none' : task.dependencies.join(', ')} |`)
  ].join('\n');
}

function dagBody(tasks) {
  return [
    '```mermaid', 'flowchart TD',
    ...tasks.map((task) => `  ${task.id.replace('-', '_')}["${task.id} @ ${mermaidEscape(task.repository)}: ${mermaidEscape(task.objective)}"]`),
    ...tasks.flatMap((task) => task.dependencies.map((dependency) => `  ${dependency.replace('-', '_')} --> ${task.id.replace('-', '_')}`)),
    '```'
  ].join('\n');
}

function taskFactsBlock(tasks) { return `${TASK_START}\n${taskFactsBody(tasks)}\n${TASK_END}`; }
function dagBlock(tasks) { return `${DAG_START}\n${dagBody(tasks)}\n${DAG_END}`; }

function finding(findings, code, location, message) {
  findings.push({ code, severity: 'error', location, message });
}

function within(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function pathIssue(value, location, root, findings, options = {}) {
  if (typeof value !== 'string' || value.trim() === '') {
    finding(findings, 'PATH_INVALID', location, 'Path must be a non-empty string.');
    return false;
  }
  if (value.includes('\0') || value.includes('\\')) {
    finding(findings, 'PATH_INVALID', location, `Path is not a canonical project-relative path: ${value}`);
    return false;
  }
  if (path.posix.isAbsolute(value) || path.win32.isAbsolute(value) || /^[A-Za-z]:/u.test(value)) {
    finding(findings, 'PATH_ABSOLUTE', location, `Absolute path is forbidden: ${value}`);
    return false;
  }
  const segments = value.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..') || path.posix.normalize(value) !== value) {
    finding(findings, 'PATH_ESCAPE', location, `Non-canonical or escaping path is forbidden: ${value}`);
    return false;
  }
  if (GLOB.test(value)) {
    finding(findings, 'PATH_GLOB', location, `Glob path is forbidden: ${value}`);
    return false;
  }
  if (PLACEHOLDER.test(value)) {
    finding(findings, 'PLACEHOLDER', location, `Placeholder path is forbidden: ${value}`);
    return false;
  }

  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    if (!within(root, current)) {
      finding(findings, 'PATH_ESCAPE', location, `Path escapes the project root: ${value}`);
      return false;
    }
    if (!fs.existsSync(current)) break;
    try {
      if (fs.lstatSync(current).isSymbolicLink() && options.allowSymlink !== true) {
        finding(findings, 'PATH_SYMLINK', location, `Path traverses a symbolic link: ${value}`);
        return false;
      }
    } catch (error) {
      finding(findings, 'PATH_UNREADABLE', location, `Cannot inspect path ${value}: ${error.message}`);
      return false;
    }
  }
  return true;
}

function absolutePathIssue(value, location, findings, repository = false) {
  const invalidCode = repository ? 'REPOSITORY_INVALID' : 'PATH_INVALID';
  const label = repository ? 'repository' : 'Path';
  if (typeof value !== 'string' || value.trim() === '') {
    finding(findings, invalidCode, location, `${label} must be a non-empty absolute path.`);
    return false;
  }
  if (!path.isAbsolute(value)) {
    finding(findings, 'PATH_ABSOLUTE', location, `Absolute path is required for an absolute repository: ${value}`);
    return false;
  }
  if (value.includes('\0')) {
    finding(findings, invalidCode, location, `${label} contains a NUL byte.`);
    return false;
  }
  const normalized = path.normalize(value);
  if (normalized !== value || (value !== path.parse(value).root && value.endsWith(path.sep))) {
    finding(findings, repository ? 'REPOSITORY_INVALID' : 'PATH_ESCAPE', location,
      `Non-canonical absolute ${repository ? 'repository' : 'path'} is forbidden: ${value}`);
    return false;
  }
  if (value === path.parse(value).root) {
    finding(findings, invalidCode, location, `Filesystem root cannot be used as ${repository ? 'a repository' : 'a task path'}: ${value}`);
    return false;
  }
  if (GLOB.test(value)) {
    finding(findings, repository ? 'REPOSITORY_INVALID' : 'PATH_GLOB', location, `Glob path is forbidden: ${value}`);
    return false;
  }
  if (PLACEHOLDER.test(value)) {
    finding(findings, 'PLACEHOLDER', location, `Placeholder path is forbidden: ${value}`);
    return false;
  }
  return true;
}

function repositoryDirectory(value, location, root, findings) {
  if (typeof value !== 'string' || value.trim() === '') {
    finding(findings, 'REPOSITORY_INVALID', location, 'repository must be ".", a project-relative directory, or a native absolute directory path.');
    return null;
  }
  if (path.isAbsolute(value)) {
    if (!absolutePathIssue(value, location, findings, true)) return null;
    if (within(root, value)) {
      finding(findings, 'REPOSITORY_INVALID', location,
        `repository inside projectRoot must use "." or a canonical project-relative path: ${value}`);
      return null;
    }
    return { absolute: true, display: value, target: value };
  }
  if (value !== '.' && (value.includes('\0') || value.includes('\\')
    || path.posix.isAbsolute(value) || path.win32.isAbsolute(value) || /^[A-Za-z]:/u.test(value)
    || value.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
    || path.posix.normalize(value) !== value || GLOB.test(value) || PLACEHOLDER.test(value))) {
    finding(findings, 'REPOSITORY_INVALID', location, `repository must be a canonical project-relative directory or ".": ${value}`);
    return null;
  }
  const target = value === '.' ? root : path.join(root, ...value.split('/'));
  if (!within(root, target)) {
    finding(findings, 'REPOSITORY_INVALID', location, `repository escapes the project root: ${value}`);
    return null;
  }
  let current = root;
  for (const segment of path.relative(root, target).split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    if (!fs.existsSync(current)) {
      return { absolute: false, display: value, target };
    }
    try {
      if (!fs.statSync(current).isDirectory()) {
        finding(findings, 'REPOSITORY_NOT_DIRECTORY', location, `repository parent must be a directory: ${value}`);
        return null;
      }
    } catch (error) {
      finding(findings, 'REPOSITORY_NOT_DIRECTORY', location, `Cannot inspect repository ${value}: ${error.message}`);
      return null;
    }
  }
  try {
    const stat = fs.statSync(target);
    if (!stat.isDirectory() || (stat.mode & 0o444) === 0) {
      finding(findings, 'REPOSITORY_NOT_DIRECTORY', location, `repository must be a readable directory: ${value}`);
      return null;
    }
  } catch (error) {
    finding(findings, 'REPOSITORY_NOT_DIRECTORY', location, `Cannot inspect repository ${value}: ${error.message}`);
    return null;
  }
  return { absolute: false, display: value, target };
}

function taskPathIssue(value, location, root, repository, findings) {
  if (repository?.absolute) {
    if (!absolutePathIssue(value, location, findings)) return false;
    if (!within(repository.target, value)) {
      finding(findings, 'TASK_REPOSITORY_MISMATCH', location,
        `Path must equal or stay inside task repository ${repository.display}: ${value}`);
      return false;
    }
    return true;
  }
  if (!pathIssue(value, location, root, findings, { allowSymlink: true })) return false;
  if (repository) {
    const target = path.join(root, ...value.split('/'));
    if (!within(repository.target, target)) {
      finding(findings, 'TASK_REPOSITORY_MISMATCH', location,
        `Path must equal or stay inside task repository ${repository.display}: ${value}`);
      return false;
    }
  }
  return true;
}

function scopeContainsOutput(scope, output, repository) {
  if (output === scope) return true;
  return repository?.absolute ? within(scope, output) : output.startsWith(`${scope}/`);
}

function readDraftFile(draft, name, findings) {
  const file = path.join(draft, name);
  if (!fs.existsSync(file)) {
    finding(findings, 'FILE_MISSING', name, 'Required draft file is missing.');
    return null;
  }
  let stat;
  try {
    stat = fs.lstatSync(file);
  } catch (error) {
    finding(findings, 'FILE_UNREADABLE', name, `Cannot inspect draft file: ${error.message}`);
    return null;
  }
  if (stat.isSymbolicLink()) {
    finding(findings, 'FILE_SYMLINK', name, 'Draft files must not be symbolic links.');
    return null;
  }
  if (!stat.isFile()) {
    finding(findings, 'FILE_NOT_REGULAR', name, 'Draft artifact must be an ordinary file.');
    return null;
  }
  if ((stat.mode & 0o444) === 0) {
    finding(findings, 'FILE_UNREADABLE', name, 'Draft file has no readable permission bits.');
    return null;
  }
  try {
    const contents = fs.readFileSync(file, 'utf8');
    if (contents.trim() === '') {
      finding(findings, 'FILE_EMPTY', name, 'Required draft file is empty.');
      return null;
    }
    return contents;
  } catch (error) {
    finding(findings, 'FILE_UNREADABLE', name, `Cannot read draft file: ${error.message}`);
    return null;
  }
}

function scanPlaceholders(name, contents, findings) {
  for (const [index, line] of contents.split(/\r?\n/u).entries()) {
    const match = PLACEHOLDER.exec(line);
    if (match) finding(findings, 'PLACEHOLDER', `${name}:${index + 1}:${match.index + 1}`, `Unresolved placeholder: ${match[0]}`);
  }
}

function stripManagedRegion(contents, startMarker, endMarker) {
  const start = contents.indexOf(startMarker);
  if (start === -1) return contents;
  const end = contents.indexOf(endMarker, start + startMarker.length);
  if (end === -1) return contents;
  const regionEnd = end + endMarker.length;
  const masked = contents.slice(start, regionEnd).replace(/[^\r\n]/gu, ' ');
  return `${contents.slice(0, start)}${masked}${contents.slice(regionEnd)}`;
}

function scanDuplicateDependencyViews(contents, findings) {
  let unmanaged = stripManagedRegion(contents, TASK_START, TASK_END);
  unmanaged = stripManagedRegion(unmanaged, DAG_START, DAG_END);
  const lines = unmanaged.split(/\r?\n/u);
  lines.forEach((line, index) => {
    if (!/^\s*\|.*\|\s*$/u.test(line)) return;
    const cells = markdownCells(line)
      .map((cell) => cell.replace(/`/gu, '').trim().toLowerCase());
    const hasTaskColumn = cells.some((cell) => cell === 'task' || cell === 'task id');
    const hasDependencyColumn = cells.some((cell) =>
      cell === 'dependencies' || cell === 'dependson' || cell === 'direct dependencies');
    if (hasTaskColumn && hasDependencyColumn) {
      finding(findings, 'DUPLICATE_DEPENDENCY_VIEW', `task-graph.md:${index + 1}`,
        'Exact dependency tables outside renderer-managed regions are forbidden; tasks.json.dependencies is the only authored dependency fact.');
    }
  });
}

function reachablePath(graph, start, target, visited = new Set()) {
  if (start === target) return [start];
  if (visited.has(start)) return null;
  const nextVisited = new Set(visited);
  nextVisited.add(start);
  for (const next of graph.get(start) || []) {
    const suffix = reachablePath(graph, next, target, nextVisited);
    if (suffix) return [start, ...suffix];
  }
  return null;
}

function validateDependencies(tasks, ids, findings) {
  const graph = new Map();
  for (const [index, task] of tasks.entries()) {
    if (!task || typeof task !== 'object' || Array.isArray(task) || !Array.isArray(task.dependencies)) continue;
    const seen = new Set();
    const usable = [];
    for (const [dependencyIndex, dependency] of task.dependencies.entries()) {
      const location = `tasks.json.tasks[${index}].dependencies[${dependencyIndex}]`;
      if (typeof dependency !== 'string') finding(findings, 'DEPENDENCY_TYPE', location, 'Dependency must be a task ID string.');
      else if (dependency === task.id) finding(findings, 'DEPENDENCY_SELF', location, `Task ${task.id} depends on itself.`);
      else if (!ids.has(dependency)) finding(findings, 'DEPENDENCY_UNKNOWN', location, `Unknown dependency: ${dependency}`);
      else if (seen.has(dependency)) finding(findings, 'DEPENDENCY_DUPLICATE', location, `Duplicate dependency: ${dependency}`);
      else usable.push(dependency);
      seen.add(dependency);
    }
    if (typeof task.id === 'string') graph.set(task.id, usable);
  }

  let cyclic = false;
  const visiting = new Set();
  const visited = new Set();
  function visit(id) {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    const found = (graph.get(id) || []).some(visit);
    visiting.delete(id);
    visited.add(id);
    return found;
  }
  for (const id of graph.keys()) cyclic = visit(id) || cyclic;
  if (cyclic) finding(findings, 'DEPENDENCY_CYCLE', 'tasks.json.tasks', 'Dependency graph contains a cycle.');

  if (!cyclic) {
    for (const [index, task] of tasks.entries()) {
      if (!task || !Array.isArray(task.dependencies)) continue;
      for (const [dependencyIndex, dependency] of task.dependencies.entries()) {
        const alternatives = task.dependencies.filter((_, candidateIndex) => candidateIndex !== dependencyIndex);
        const alternative = alternatives
          .map((other) => reachablePath(graph, other, dependency))
          .find((candidate) => candidate !== null);
        if (alternative) {
          finding(findings, 'DEPENDENCY_TRANSITIVE', `tasks.json.tasks[${index}].dependencies[${dependencyIndex}]`,
            `Redundant edge ${task.id} -> ${dependency} is transitive; alternative reachable path: ${[task.id, ...alternative].join(' -> ')}.`);
        }
      }
    }
  }
}

function markdownCells(line) {
  const trimmed = line.trim();
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return null;
  return trimmed.slice(1, -1).split('|').map((cell) => cell.trim());
}

function markdownUnescape(value) {
  return value
    .replace(/&#10;/gu, '\n')
    .replace(/&#96;/gu, '`')
    .replace(/&#124;/gu, '|')
    .replace(/&#59;/gu, ';')
    .replace(/&amp;/gu, '&');
}

function outputFacts(cell) {
  const values = cell.split(/(?<=`)\s*;\s*(?=`)/u);
  if (values.length === 0 || !values.every((value) => /^`[^`]+`$/u.test(value))) return null;
  return values.map((value) => markdownUnescape(value.slice(1, -1)));
}

function dependencyFacts(cell) {
  if (cell === 'none') return [];
  const dependencies = cell.split(',').map((value) => value.trim());
  return dependencies.length > 0 && dependencies.every((id) => TASK_ID.test(id)) ? dependencies : null;
}

function taskFacts(name, contents, findings) {
  const lines = contents.split(/\r?\n/u);
  const headings = lines.flatMap((line, index) => line.trim() === TASK_FACTS_HEADING ? [index] : []);
  if (headings.length === 0) {
    finding(findings, 'TASK_FACTS_REGION_MISSING', `${name}:Task Facts`, `Required ${TASK_FACTS_HEADING} region is missing.`);
    return new Map();
  }
  if (headings.length > 1) {
    finding(findings, 'TASK_FACTS_REGION_DUPLICATE', `${name}:Task Facts`, `Required ${TASK_FACTS_HEADING} region appears more than once.`);
    return new Map();
  }

  const start = headings[0] + 1;
  let end = lines.length;
  for (let index = start; index < lines.length; index += 1) {
    if (/^#{1,2}\s+/u.test(lines[index]) || lines[index].trim() === TASK_END) {
      end = index;
      break;
    }
  }
  const region = lines.slice(start, end)
    .map((line, offset) => ({ line, number: start + offset + 1 }))
    .filter(({ line }) => line.trim() !== '');
  if (region.length < 3) {
    finding(findings, 'TASK_FACTS_TABLE_INVALID', `${name}:Task Facts`, 'Task Facts must contain a header, separator, and at least one task row.');
    return new Map();
  }

  const header = markdownCells(region[0].line);
  if (!header || JSON.stringify(header) !== JSON.stringify(TASK_FACTS_HEADER)) {
    finding(findings, 'TASK_FACTS_HEADER_INVALID', `${name}:${region[0].number}`,
      `Task Facts columns must be exactly: ${TASK_FACTS_HEADER.join(', ')}.`);
  }
  const separator = markdownCells(region[1].line);
  if (!separator || separator.length !== TASK_FACTS_HEADER.length || !separator.every((cell) => /^:?-{3,}:?$/u.test(cell))) {
    finding(findings, 'TASK_FACTS_SEPARATOR_INVALID', `${name}:${region[1].number}`, 'Task Facts separator must define exactly five Markdown columns.');
  }

  const facts = new Map();
  for (const { line, number } of region.slice(2)) {
    const cells = markdownCells(line);
    const location = `${name}:${number}`;
    if (!cells || cells.length !== TASK_FACTS_HEADER.length) {
      finding(findings, 'TASK_FACTS_ROW_INVALID', location, 'Task Facts rows must contain exactly five cells.');
      continue;
    }
    const [id, repositoryCell, objective, outputsCell, dependenciesCell] = cells;
    const repository = /^`[^`]+`$/u.test(repositoryCell) ? markdownUnescape(repositoryCell.slice(1, -1)) : null;
    const outputs = outputFacts(outputsCell);
    const dependencies = dependencyFacts(dependenciesCell);
    if (!TASK_ID.test(id) || repository === null || objective === '' || !outputs || !dependencies) {
      finding(findings, 'TASK_FACTS_ROW_INVALID', location,
        'Task Facts row requires TASK-NNN, a backtick-wrapped repository, a non-empty objective, backtick-wrapped outputs separated by semicolons, and comma-separated dependencies or none.');
      continue;
    }
    if (facts.has(id)) {
      finding(findings, 'TASK_FACTS_DUPLICATE', `${name}:${id}`, `Task Facts contains duplicate row ${id}.`);
      continue;
    }
    facts.set(id, { repository, objective: markdownUnescape(objective), outputs, dependencies });
  }
  return facts;
}

function sameValues(actual, expected) {
  return JSON.stringify([...actual].sort()) === JSON.stringify([...expected].sort());
}

function compareMarkdown(name, contents, tasks, findings) {
  const facts = taskFacts(name, contents, findings);
  const known = new Set(tasks.map((task) => task && task.id).filter((id) => typeof id === 'string'));
  for (const id of facts.keys()) {
    if (!known.has(id)) finding(findings, 'TASK_ID_CONFLICT', `${name}:${id}`, `Markdown contains unknown task ID ${id}.`);
  }
  for (const task of tasks) {
    if (!task || typeof task.id !== 'string' || !TASK_ID.test(task.id)) continue;
    const location = `${name}:${task.id}`;
    const fact = facts.get(task.id);
    if (!fact) {
      finding(findings, 'TASK_FACTS_MISSING', location, `No Task Facts row found for ${task.id}.`);
      continue;
    }
    if (typeof task.objective === 'string' && fact.objective !== task.objective) {
      finding(findings, 'OBJECTIVE_CONFLICT', location, `Objective differs from tasks.json for ${task.id}.`);
    }
    if (typeof task.repository === 'string' && fact.repository !== task.repository) {
      finding(findings, 'REPOSITORY_CONFLICT', location, `Repository differs from tasks.json for ${task.id}.`);
    }
    if (Array.isArray(task.outputs) && !sameValues(fact.outputs, task.outputs.filter((output) => typeof output === 'string'))) {
      finding(findings, 'OUTPUT_CONFLICT', location, `Outputs differ from tasks.json for ${task.id}.`);
    }
    if (Array.isArray(task.dependencies) && !sameValues(fact.dependencies, task.dependencies.filter((id) => typeof id === 'string'))) {
      finding(findings, 'DEPENDENCY_CONFLICT', location, `Direct dependencies differ from tasks.json for ${task.id}.`);
    }
  }
}

function compareMermaid(contents, tasks, findings) {
  const dagStart = contents.indexOf(DAG_START);
  const dagEnd = contents.indexOf(DAG_END);
  const source = dagStart !== -1 && dagEnd > dagStart
    ? contents.slice(dagStart + DAG_START.length, dagEnd)
    : contents;
  const block = /```mermaid\s*\n([\s\S]*?)```/iu.exec(source);
  if (!block) {
    finding(findings, 'GRAPH_MISSING', 'task-graph.md:mermaid', 'Mermaid DAG is missing.');
    return;
  }
  const known = new Set(tasks.map((task) => task && task.id).filter((id) => typeof id === 'string'));
  const declarations = new Map();
  const unknown = new Set();
  const node = (token) => {
    const match = /^([A-Za-z][A-Za-z0-9_-]*)(?:\s*(?:\[([^\]]*)\]|\(([^)]*)\)|\{([^}]*)\}))?$/u.exec(token.trim());
    if (!match) return { raw: token.trim(), canonical: null, label: null };
    const raw = match[1];
    const label = [match[2], match[3], match[4]].find((value) => value !== undefined);
    const canonicalMatch = /^(?:T|TASK[_-])(\d{3})$/u.exec(raw);
    return {
      raw,
      canonical: canonicalMatch ? `TASK-${canonicalMatch[1]}` : null,
      label: label === undefined ? null : label.trim().replace(/^['"]|['"]$/gu, '')
    };
  };
  const register = (parsed) => {
    if (!parsed.canonical || !known.has(parsed.canonical)) {
      unknown.add(parsed.raw || '<invalid>');
      return;
    }
    if (/^T\d{3}$/u.test(parsed.raw) && parsed.label === null) {
      unknown.add(`${parsed.raw}(declaration-required)`);
      return;
    }
    if (parsed.label !== null) {
      const projected = /^(TASK-\d{3})(?=\s*(?:@|:))/u.exec(parsed.label);
      if (!projected || projected[1] !== parsed.canonical) {
        unknown.add(`${parsed.raw}(label-mismatch)`);
        return;
      }
    }
    declarations.set(parsed.raw, parsed.canonical);
  };
  const lines = block[1].split(/\r?\n/u)
    .map((line) => line.replace(/%%.*$/u, '').trim())
    .filter((line) => line !== ''
      && !/^(?:graph|flowchart)\s+(?:TD|TB|BT|RL|LR)\b/iu.test(line)
      && !/^(?:subgraph\b|end$|direction\b|style\b|classDef\b|class\b|click\b|linkStyle\b)/iu.test(line));

  for (const line of lines) {
    const tokens = line.includes('-->') ? line.split(/\s*-->\s*/u) : [line];
    for (const token of tokens) {
      const parsed = node(token);
      if (parsed.label !== null || !line.includes('-->')) register(parsed);
    }
  }

  const resolve = (token) => {
    const parsed = node(token);
    if (parsed.label !== null) register(parsed);
    if (declarations.has(parsed.raw)) return declarations.get(parsed.raw);
    if (/^TASK[_-]\d{3}$/u.test(parsed.raw) && parsed.canonical && known.has(parsed.canonical)) {
      declarations.set(parsed.raw, parsed.canonical);
      return parsed.canonical;
    }
    unknown.add(parsed.raw || '<invalid>');
    return null;
  };
  const actual = new Set();
  for (const line of lines.filter((value) => value.includes('-->'))) {
    const tokens = line.split(/\s*-->\s*/u);
    for (let index = 0; index < tokens.length - 1; index += 1) {
      const from = resolve(tokens[index]);
      const to = resolve(tokens[index + 1]);
      if (from && to) actual.add(`${from}->${to}`);
    }
  }
  const expected = new Set(tasks.flatMap((task) =>
    task && typeof task.id === 'string' && Array.isArray(task.dependencies)
      ? task.dependencies.filter((dependency) => typeof dependency === 'string').map((dependency) => `${dependency}->${task.id}`)
      : []));
  const missing = [...expected].filter((edge) => !actual.has(edge)).sort();
  const extra = [...actual].filter((edge) => !expected.has(edge)).sort();
  if (missing.length > 0 || extra.length > 0 || unknown.size > 0) {
    finding(findings, 'GRAPH_CONFLICT', 'task-graph.md:mermaid',
      `Mermaid graph differs: missing edges=[${missing.join(', ')}]; extra edges=[${extra.join(', ')}]; unknown nodes=[${[...unknown].sort().join(', ')}].`);
  }
}

function markerIndices(contents, marker) {
  const values = [];
  for (let offset = 0; ;) {
    const index = contents.indexOf(marker, offset);
    if (index === -1) return values;
    values.push(index);
    offset = index + marker.length;
  }
}

function validateManagedBlock(name, contents, startMarker, endMarker, expected, label, findings) {
  const starts = markerIndices(contents, startMarker);
  const ends = markerIndices(contents, endMarker);
  if (starts.length !== 1 || ends.length !== 1 || starts[0] >= ends[0]) {
    finding(findings, 'MANAGED_MARKER_INVALID', `${name}:${label}`, `${label} markers must be one ordered pair.`);
    return null;
  }
  const range = { start: starts[0], end: ends[0] + endMarker.length };
  if (contents.slice(range.start, range.end) !== expected) {
    finding(findings, 'DERIVED_VIEW_CONFLICT', `${name}:${label}`, `${label} is not the canonical tasks.json projection.`);
  }
  return range;
}

function headingExists(contents, fragment) {
  let decoded;
  try {
    decoded = decodeURIComponent(fragment);
  } catch {
    return false;
  }
  const slug = (value) => value.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/gu, '-');
  return [...contents.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gmu)]
    .some((match) => match[1].trim() === decoded || slug(match[1]) === slug(decoded));
}

function validateDesignRefs(tasks, context, findings) {
  const prefix = context.design
    ? `${path.relative(context.root, context.design).split(path.sep).join('/')}/`
    : null;
  for (const [taskIndex, task] of tasks.entries()) {
    if (!task || task.designRefs === undefined) continue;
    const base = `tasks.json.tasks[${taskIndex}].designRefs`;
    if (!Array.isArray(task.designRefs)) {
      finding(findings, 'DESIGN_REFS_TYPE', base, 'designRefs must be an array when present.');
      continue;
    }
    if (context.inputMode === 'request-driven' && task.designRefs.length > 0) {
      finding(findings, 'DESIGN_REFS_UNEXPECTED', base, 'request-driven tasks must use an empty designRefs array.');
      continue;
    }
    for (const [refIndex, reference] of task.designRefs.entries()) {
      const location = `${base}[${refIndex}]`;
      const [relative, ...fragmentParts] = typeof reference === 'string' ? reference.split('#') : [reference];
      if (!pathIssue(relative, location, context.root, findings, { allowSymlink: true })) continue;
      if (!prefix || !relative.startsWith(prefix)) {
        finding(findings, 'DESIGN_REF_OUTSIDE', location, `Design reference is outside the selected Design output: ${relative}`);
        continue;
      }
      const file = path.join(context.root, ...relative.split('/'));
      if (!fs.existsSync(file)) {
        finding(findings, 'DESIGN_REF_MISSING', location, `Design reference does not exist: ${relative}`);
        continue;
      }
      let stat;
      try {
        stat = fs.lstatSync(file);
      } catch (error) {
        finding(findings, 'DESIGN_REF_UNREADABLE', location, `Cannot inspect Design reference: ${error.message}`);
        continue;
      }
      if (!stat.isFile()) {
        finding(findings, 'DESIGN_REF_NOT_FILE', location, `Design reference is not an ordinary file: ${relative}`);
        continue;
      }
      if ((stat.mode & 0o444) === 0) {
        finding(findings, 'DESIGN_REF_UNREADABLE', location, `Design reference has no readable permission bits: ${relative}`);
        continue;
      }
      const fragment = fragmentParts.join('#');
      if (!fragment) {
        finding(findings, 'DESIGN_HEADING_MISSING', location, 'Design reference must include a heading fragment.');
        continue;
      }
      try {
        if (!headingExists(fs.readFileSync(file, 'utf8'), fragment)) {
          finding(findings, 'DESIGN_HEADING_MISSING', location, `Design heading does not exist: #${fragment}`);
        }
      } catch (error) {
        finding(findings, 'DESIGN_REF_UNREADABLE', location, `Cannot read Design reference: ${error.message}`);
      }
    }
  }
}

function sameKeys(value, expected) {
  return JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...expected].sort());
}

function validateStringArray(task, field, base, findings, allowEmpty = false) {
  const value = task[field];
  const location = `${base}.${field}`;
  if (!Array.isArray(value)) {
    finding(findings, 'TASK_ARRAY_TYPE', location, `${field} must be an array.`);
    return false;
  }
  if (!allowEmpty && value.length === 0) {
    finding(findings, 'TASK_ARRAY_EMPTY', location, `${field} must be a non-empty array.`);
    return false;
  }
  for (const [index, element] of value.entries()) {
    if (typeof element !== 'string' || element.trim() === '') {
      finding(findings, 'TASK_ARRAY_ELEMENT', `${location}[${index}]`, `${field} elements must be non-empty strings.`);
    }
  }
  return true;
}

function validateTaskDocument(contents, context, findings) {
  let value;
  try {
    value = JSON.parse(contents);
  } catch (error) {
    finding(findings, 'JSON_INVALID', 'tasks.json', `Invalid JSON: ${error.message}`);
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    finding(findings, 'JSON_SHAPE', 'tasks.json', 'tasks.json must contain a JSON object.');
    return null;
  }
  if (!sameKeys(value, TOP_LEVEL_KEYS)) {
    finding(findings, 'TOP_LEVEL_KEYS', 'tasks.json',
      `Top-level keys must be exactly: ${TOP_LEVEL_KEYS.join(', ')}.`);
  }
  if (value.protocolVersion !== '3.0') finding(findings, 'PROTOCOL_VERSION', 'tasks.json.protocolVersion', 'protocolVersion must equal "3.0".');
  if (value.immutable !== context.immutable) {
    finding(findings, context.immutable ? 'IMMUTABLE_OUTPUT' : 'IMMUTABLE_DRAFT', 'tasks.json.immutable',
      `${context.immutable ? 'Published output' : 'Draft'} immutable must be boolean ${context.immutable}.`);
  }
  if (!Array.isArray(value.tasks) || value.tasks.length === 0) {
    finding(findings, 'TASKS_EMPTY', 'tasks.json.tasks', 'tasks must be a non-empty array.');
    return [];
  }

  const ids = new Set();
  const outputs = new Map();
  const writeScopes = new Map();
  for (const [index, task] of value.tasks.entries()) {
    const base = `tasks.json.tasks[${index}]`;
    if (!task || typeof task !== 'object' || Array.isArray(task)) {
      finding(findings, 'TASK_SHAPE', base, 'Task must be an object.');
      continue;
    }
    if (!sameKeys(task, TASK_KEYS)) {
      finding(findings, 'TASK_KEYS', base, `Task keys must be exactly: ${TASK_KEYS.join(', ')}.`);
    }
    for (const field of TASK_KEYS) {
      if (!Object.hasOwn(task, field)) finding(findings, 'TASK_FIELD_REQUIRED', `${base}.${field}`, `Required task field is missing: ${field}`);
    }
    if (typeof task.id !== 'string' || !TASK_ID.test(task.id)) finding(findings, 'TASK_ID_FORMAT', `${base}.id`, 'Task id must match TASK-NNN.');
    else if (ids.has(task.id)) finding(findings, 'TASK_ID_DUPLICATE', `${base}.id`, `Duplicate task id: ${task.id}`);
    else ids.add(task.id);
    const expectedId = `TASK-${String(index + 1).padStart(3, '0')}`;
    if (typeof task.id === 'string' && TASK_ID.test(task.id) && task.id !== expectedId) {
      finding(findings, 'TASK_ID_SEQUENCE', `${base}.id`, `Task id must be ${expectedId} at array index ${index}.`);
    }
    if (typeof task.objective !== 'string' || task.objective.trim() === '') finding(findings, 'OBJECTIVE_INVALID', `${base}.objective`, 'objective must be a non-empty string.');
    const repository = Object.hasOwn(task, 'repository')
      ? repositoryDirectory(task.repository, `${base}.repository`, context.root, findings)
      : null;
    if (!Array.isArray(task.outputs) || task.outputs.length === 0) finding(findings, 'OUTPUTS_EMPTY', `${base}.outputs`, 'outputs must be a non-empty array.');
    else for (const [outputIndex, output] of task.outputs.entries()) {
      const location = `${base}.outputs[${outputIndex}]`;
      if (taskPathIssue(output, location, context.root, repository, findings)) {
        if (outputs.has(output)) finding(findings, 'OUTPUT_DUPLICATE', location, `Output is already owned by ${outputs.get(output)}: ${output}`);
        else outputs.set(output, task.id || base);
      }
    }
    if (!Array.isArray(task.dependencies)) finding(findings, 'DEPENDENCIES_TYPE', `${base}.dependencies`, 'dependencies must be an array.');
    else validateStringArray(task, 'dependencies', base, findings, true);
    for (const field of ['acceptance', 'testRequirements', 'writeScope']) validateStringArray(task, field, base, findings);
    validateStringArray(task, 'designRefs', base, findings, context.inputMode === 'request-driven');
    if (Array.isArray(task.writeScope)) {
      for (const [scopeIndex, scope] of task.writeScope.entries()) {
        const location = `${base}.writeScope[${scopeIndex}]`;
        if (taskPathIssue(scope, location, context.root, repository, findings) && typeof scope === 'string') {
          const owner = writeScopes.get(scope);
          if (owner && owner.index !== index) {
            finding(findings, 'WRITE_SCOPE_DUPLICATE', location, `writeScope is already owned by ${owner.label}: ${scope}`);
          } else if (!owner) writeScopes.set(scope, { index, label: task.id || base });
        }
      }
    }
    if (Array.isArray(task.outputs) && Array.isArray(task.writeScope)) {
      const scopes = task.writeScope.filter((scope) => typeof scope === 'string');
      for (const [outputIndex, output] of task.outputs.entries()) {
        if (typeof output === 'string' && !scopes.some((scope) => scopeContainsOutput(scope, output, repository))) {
          finding(findings, 'OUTPUT_OUTSIDE_WRITE_SCOPE', `${base}.outputs[${outputIndex}]`,
            `Output must be included in the same task writeScope: ${output}`);
        }
      }
    }
  }
  validateDependencies(value.tasks, ids, findings);
  validateDesignRefs(value.tasks, context, findings);
  return value.tasks;
}

function inputContextFor(root, runId) {
  const stage = stageRootFor(root);
  const run = path.join(stage, 'internal', runId);
  const inputPath = path.join(run, 'input-context.md');
  const inputStat = fs.lstatSync(inputPath);
  if (inputStat.isSymbolicLink() || !inputStat.isFile()) throw new Error('input context must be an ordinary file');
  const contents = fs.readFileSync(inputPath, 'utf8');
  const read = (label) => new RegExp(`^${label}: (.+)$`, 'mu').exec(contents)?.[1]?.trim();
  if (read('Run ID') !== runId) throw new Error('input context runId does not match its run directory');
  const inputMode = read('Input mode');
  if (!['design-backed', 'request-driven'].includes(inputMode)) throw new Error('input context has an invalid input mode');
  const designSource = read('Design source');
  if (!['feature-design', 'module-design', 'micro-design', 'none'].includes(designSource)) {
    throw new Error('input context has an invalid Design source');
  }
  const declaredDesign = read('Design root');
  let design = null;
  if (inputMode === 'design-backed') {
    if (designSource === 'none') throw new Error('design-backed input requires a Design source');
    if (!declaredDesign || !path.isAbsolute(declaredDesign)) throw new Error('design-backed input requires an absolute Design root');
    design = path.resolve(declaredDesign);
    if (!within(root, design) || !fs.statSync(design).isDirectory()) {
      throw new Error('selected Design must be a readable project path');
    }
  } else {
    if (designSource !== 'none') throw new Error('request-driven input must declare Design source: none');
    if (declaredDesign !== 'none') throw new Error('request-driven input must declare Design root: none');
  }
  return { stage, run, inputMode, designSource, design };
}

function taskContextFor(options) {
  if (!options || typeof options !== 'object') throw new Error('options are required');
  const { projectRoot, runId } = options;
  if (!SAFE_RUN_ID.test(runId || '')) throw new Error(`unsafe runId: ${runId || ''}`);
  const requestedRoot = path.resolve(projectRoot || '');
  const root = fs.realpathSync(requestedRoot);
  const input = inputContextFor(root, runId);
  return { root, runId, ...input, immutable: options.immutable === true };
}

function validateTasks(contents, options) {
  const context = taskContextFor(options);
  const findings = [];
  if (typeof contents !== 'string') throw new Error('tasks contents must be a string');
  scanPlaceholders('tasks.json', contents, findings);
  validateTaskDocument(contents, context, findings);
  return {
    checker: 'tasks-preflight',
    status: findings.length === 0 ? 'passed' : 'failed',
    pass: findings.length === 0,
    checkedFiles: ['tasks.json'],
    findings
  };
}

function contextFor(options) {
  if (!options || typeof options !== 'object') throw new Error('options are required');
  const { root, runId, stage, run, inputMode, design, immutable } = taskContextFor(options);
  const artifact = options.artifact === 'output' ? 'output' : 'draft';
  const directory = artifact === 'output'
    ? path.join(stage, 'output', runId)
    : path.join(run, 'draft');
  const stageStat = fs.statSync(stage);
  if (!stageStat.isDirectory()) throw new Error('decompose root must resolve to a directory');
  const artifactStat = fs.lstatSync(directory);
  if (artifactStat.isSymbolicLink() || !artifactStat.isDirectory()) throw new Error(`${artifact} must be an ordinary directory`);
  return { root, runId, stage, run, inputMode, design, immutable, artifact, draft: directory };
}

function validatePlan(options) {
  const context = contextFor(options);
  const findings = [];
  const contents = Object.fromEntries(FILES.map((name) => [name, readDraftFile(context.draft, name, findings)]));
  for (const name of FILES) if (contents[name] !== null) scanPlaceholders(name, contents[name], findings);
  const tasks = contents['tasks.json'] === null ? null : validateTaskDocument(contents['tasks.json'], context, findings);
  if (contents['task-graph.md'] !== null) scanDuplicateDependencyViews(contents['task-graph.md'], findings);
  if (tasks && tasks.length > 0) {
    const renderable = tasks.every((task) => task && typeof task.id === 'string' && typeof task.repository === 'string'
      && typeof task.objective === 'string'
      && Array.isArray(task.outputs) && task.outputs.every((output) => typeof output === 'string')
      && Array.isArray(task.dependencies) && task.dependencies.every((dependency) => typeof dependency === 'string'));
    const implementationTask = contents['implementation-plan.md'] === null ? null : validateManagedBlock(
      'implementation-plan.md', contents['implementation-plan.md'], TASK_START, TASK_END,
      renderable ? taskFactsBlock(tasks) : '', 'Task Facts', findings
    );
    const graphTask = contents['task-graph.md'] === null ? null : validateManagedBlock(
      'task-graph.md', contents['task-graph.md'], TASK_START, TASK_END,
      renderable ? taskFactsBlock(tasks) : '', 'Task Facts', findings
    );
    const graphDag = contents['task-graph.md'] === null ? null : validateManagedBlock(
      'task-graph.md', contents['task-graph.md'], DAG_START, DAG_END,
      renderable ? dagBlock(tasks) : '', 'DAG', findings
    );
    if (graphTask && graphDag && graphTask.start < graphDag.end && graphDag.start < graphTask.end) {
      finding(findings, 'MANAGED_MARKER_INVALID', 'task-graph.md:markers', 'Managed marker ranges overlap or nest.');
    }
    for (const name of ['implementation-plan.md', 'task-graph.md']) {
      if (contents[name] !== null) compareMarkdown(name, contents[name], tasks, findings);
    }
    if (contents['task-graph.md'] !== null) compareMermaid(contents['task-graph.md'], tasks, findings);
  }
  return {
    checker: 'artifact-precheck',
    status: findings.length === 0 ? 'passed' : 'failed',
    pass: findings.length === 0,
    checkedFiles: FILES,
    findings
  };
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--check-only') {
      if (options.checkOnly !== undefined) throw new Error('duplicate argument: --check-only');
      options.checkOnly = true;
      continue;
    }
    if (flag === '--check-tasks-only') {
      if (options.checkTasksOnly !== undefined) throw new Error('duplicate argument: --check-tasks-only');
      options.checkTasksOnly = true;
      continue;
    }
    const value = argv[index + 1];
    if (!['--project-root', '--run-id'].includes(flag) || value === undefined) throw new Error(`invalid argument: ${flag || '<missing>'}`);
    const key = flag.slice(2).replace(/-([a-z])/gu, (_, letter) => letter.toUpperCase());
    if (options[key] !== undefined) throw new Error(`duplicate argument: ${flag}`);
    options[key] = value;
    index += 1;
  }
  for (const key of ['projectRoot', 'runId']) if (!options[key]) throw new Error(`missing argument: ${key}`);
  if (options.checkOnly && options.checkTasksOnly) throw new Error('--check-only and --check-tasks-only are mutually exclusive');
  return {
    projectRoot: options.projectRoot,
    runId: options.runId,
    checkOnly: options.checkOnly === true,
    checkTasksOnly: options.checkTasksOnly === true
  };
}

function run(argv) {
  const options = parseArgs(argv);
  if (options.checkTasksOnly) {
    const context = contextFor(options);
    const findings = [];
    const contents = readDraftFile(context.draft, 'tasks.json', findings);
    let report;
    if (contents === null) {
      report = { checker: 'tasks-preflight', status: 'failed', pass: false, checkedFiles: ['tasks.json'], findings };
    } else {
      report = validateTasks(contents, options);
    }
    process.stdout.write(`${JSON.stringify({ status: report.status, findings: report.findings })}\n`);
    return report.pass ? 0 : 1;
  }
  const report = validatePlan(options);
  process.stdout.write(`${JSON.stringify({ status: report.status, findings: report.findings })}\n`);
  return report.pass ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = run(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`PRECHECK_FAILED: ${error.message}\n`);
    process.exitCode = 2;
  }
}

export {
  DAG_END, DAG_START, TASK_END, TASK_START,
  dagBlock, dagBody, taskFactsBlock, taskFactsBody, validatePlan, validateTasks
};
