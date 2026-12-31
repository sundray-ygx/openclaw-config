#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stageRootFor } from '../../../scripts/paths.mjs';
import {
  DAG_END, DAG_START, TASK_END, TASK_START,
  dagBlock, dagBody, taskFactsBlock, taskFactsBody, validateTasks
} from './validate-plan.mjs';

const SAFE_RUN_ID = /^\d{4}-\d{2}-\d{2}-[A-Za-z0-9][A-Za-z0-9._-]*-\d{2}$/u;

class RenderError extends Error {
  constructor(message) {
    super(message);
    this.code = 'PLAN_RENDER_FAILED';
  }
}

function fail(message) {
  throw new RenderError(message);
}

function indices(text, marker) {
  const found = [];
  for (let offset = 0; ;) {
    const index = text.indexOf(marker, offset);
    if (index === -1) return found;
    found.push(index);
    offset = index + marker.length;
  }
}

function markerRange(text, startMarker, endMarker, label) {
  const starts = indices(text, startMarker);
  const ends = indices(text, endMarker);
  if (starts.length === 0 && ends.length === 0) return null;
  if (starts.length !== 1 || ends.length !== 1) fail(`${label} markers must appear exactly once as a pair`);
  if (starts[0] >= ends[0]) fail(`${label} markers are crossed or reversed`);
  return { start: starts[0], end: ends[0] + endMarker.length, startContent: starts[0] + startMarker.length, endContent: ends[0] };
}

function assertDisjoint(left, right) {
  if (left && right && left.start < right.end && right.start < left.end) fail('managed marker ranges must not overlap or nest');
}

function replaceManaged(text, range, body, startMarker, endMarker) {
  return `${text.slice(0, range.startContent)}\n${body}\n${text.slice(range.endContent)}`;
}

function lineEnding(text) {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

function headingRanges(text, heading) {
  const lines = text.split(/(?<=\n)/u);
  const ranges = [];
  let offset = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const bare = lines[index].replace(/\r?\n$/u, '');
    if (bare.trim() === heading) {
      let end = text.length;
      let cursor = offset + lines[index].length;
      for (let next = index + 1; next < lines.length; next += 1) {
        if (/^#{1,2}\s+/u.test(lines[next])) { end = cursor; break; }
        cursor += lines[next].length;
      }
      ranges.push({ start: offset, end, lineEnd: offset + lines[index].length });
    }
    offset += lines[index].length;
  }
  return ranges;
}

function installTaskBlock(text, block, label) {
  const legacy = headingRanges(text, '## Task Facts');
  if (legacy.length > 1) fail(`${label} has multiple legacy Task Facts regions`);
  if (legacy.length === 1) {
    const rest = text.slice(legacy[0].end);
    return `${text.slice(0, legacy[0].start)}${block}${rest === '' ? '' : `${lineEnding(text)}${lineEnding(text)}${rest}`}`;
  }
  const h1 = /^#\s+[^\n]*(?:\r?\n|$)/mu.exec(text);
  if (!h1) fail(`${label} needs one H1 before a fresh Task Facts marker can be created`);
  const eol = lineEnding(text);
  const at = h1.index + h1[0].length;
  return `${text.slice(0, at)}${eol}${block}${eol}${text.slice(at)}`;
}

function installDagBlock(text, block) {
  const mermaids = [...text.matchAll(/```mermaid\s*\r?\n[\s\S]*?```/giu)];
  if (mermaids.length > 1) fail('task-graph.md has multiple legacy Mermaid blocks');
  if (mermaids.length === 1) {
    const match = mermaids[0];
    return `${text.slice(0, match.index)}${block}${text.slice(match.index + match[0].length)}`;
  }
  const headings = headingRanges(text, '## Dependency DAG');
  if (headings.length > 1) fail('task-graph.md has multiple Dependency DAG headings');
  const eol = lineEnding(text);
  if (headings.length === 1) {
    return `${text.slice(0, headings[0].lineEnd)}${eol}${block}${eol}${text.slice(headings[0].lineEnd)}`;
  }
  const suffix = text.endsWith('\n') ? '' : eol;
  return `${text}${suffix}${eol}## Dependency DAG${eol}${eol}${block}${eol}`;
}

function ordinaryFile(file, label) {
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || !stat.isFile()) fail(`${label} must be an ordinary file`);
  return fs.readFileSync(file, 'utf8');
}

function ordinaryDirectory(root, directory, label) {
  const relative = path.relative(root, directory);
  if (relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)) fail(`${label} escapes the project root`);
  const stat = fs.lstatSync(directory);
  if (stat.isSymbolicLink() || !stat.isDirectory()) fail(`${label} must be an ordinary directory`);
}

function renderPlan(options) {
  if (!options || typeof options !== 'object') fail('options are required');
  if (!SAFE_RUN_ID.test(options.runId || '')) fail(`unsafe runId: ${options.runId || ''}`);
  const root = fs.realpathSync(path.resolve(options.projectRoot || ''));
  const draft = path.join(stageRootFor(root), 'internal', options.runId, 'draft');
  ordinaryDirectory(root, draft, 'draft');
  const files = {
    implementation: path.join(draft, 'implementation-plan.md'),
    graph: path.join(draft, 'task-graph.md'),
    tasks: path.join(draft, 'tasks.json')
  };
  const original = {
    implementation: ordinaryFile(files.implementation, 'implementation-plan.md'),
    graph: ordinaryFile(files.graph, 'task-graph.md')
  };
  const taskContents = ordinaryFile(files.tasks, 'tasks.json');
  const taskReport = validateTasks(taskContents, { projectRoot: root, runId: options.runId });
  if (!taskReport.pass) {
    fail(`task preflight failed: ${taskReport.findings.map((item) => `${item.code}@${item.location}`).join(', ')}`);
  }
  const tasks = JSON.parse(taskContents).tasks;
  const taskBlock = taskFactsBlock(tasks);
  const graphBlock = dagBlock(tasks);

  const implementationTask = markerRange(original.implementation, TASK_START, TASK_END, 'implementation-plan.md Task Facts');
  const graphTask = markerRange(original.graph, TASK_START, TASK_END, 'task-graph.md Task Facts');
  const graphDag = markerRange(original.graph, DAG_START, DAG_END, 'task-graph.md DAG');
  assertDisjoint(graphTask, graphDag);
  const established = Boolean(implementationTask || graphTask || graphDag);
  if (established && !(implementationTask && graphTask && graphDag)) fail('established marker set is incomplete');

  const rendered = established ? {
    implementation: replaceManaged(original.implementation, implementationTask, taskFactsBody(tasks), TASK_START, TASK_END),
    graph: replaceManaged(
      replaceManaged(original.graph, graphDag, dagBody(tasks), DAG_START, DAG_END),
      markerRange(replaceManaged(original.graph, graphDag, dagBody(tasks), DAG_START, DAG_END), TASK_START, TASK_END, 'task-graph.md Task Facts'),
      taskFactsBody(tasks), TASK_START, TASK_END
    )
  } : {
    implementation: installTaskBlock(original.implementation, taskBlock, 'implementation-plan.md'),
    graph: installDagBlock(installTaskBlock(original.graph, taskBlock, 'task-graph.md'), graphBlock)
  };

  const changed = rendered.implementation !== original.implementation || rendered.graph !== original.graph;
  if (changed) {
    const temporary = {
      implementation: `${files.implementation}.render-${process.pid}`,
      graph: `${files.graph}.render-${process.pid}`
    };
    try {
      fs.writeFileSync(temporary.implementation, rendered.implementation, { flag: 'wx' });
      fs.writeFileSync(temporary.graph, rendered.graph, { flag: 'wx' });
      fs.renameSync(temporary.implementation, files.implementation);
      fs.renameSync(temporary.graph, files.graph);
    } finally {
      for (const file of Object.values(temporary)) {
        try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch {}
      }
    }
  }

  // reclaim: renderer only projects facts; add local full validation only for a standalone render contract.
  return { status: changed ? 'rendered' : 'unchanged', changed };
}

function parseArgs(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!['--project-root', '--run-id'].includes(flag) || value === undefined) fail(`invalid argument: ${flag || '<missing>'}`);
    if (Object.hasOwn(values, flag)) fail(`duplicate argument: ${flag}`);
    values[flag] = value;
  }
  for (const flag of ['--project-root', '--run-id']) if (!values[flag]) fail(`missing argument: ${flag}`);
  return { projectRoot: values['--project-root'], runId: values['--run-id'] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.stdout.write(`${JSON.stringify(renderPlan(parseArgs(process.argv.slice(2))))}\n`); }
  catch (error) {
    process.stderr.write(`${error.code || 'PLAN_RENDER_FAILED'}: ${error.message}\n`);
    process.exitCode = 2;
  }
}

export { renderPlan };
