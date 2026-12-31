#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stageRootFor } from '../../../scripts/paths.mjs';
import { renderPlan } from './render-plan.mjs';
import { validatePlan } from './validate-plan.mjs';

const FILES = ['implementation-plan.md', 'task-graph.md', 'tasks.json'];
const SAFE_RUN_ID = /^\d{4}-\d{2}-\d{2}-[A-Za-z0-9][A-Za-z0-9._-]*-\d{2}$/u;

function within(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function requireDirectory(root, directory, label) {
  if (!within(root, directory)) throw new Error(`${label} escapes the project root`);
  const stat = fs.lstatSync(directory);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`${label} must be an ordinary directory`);
}

function readPackage(root, directory, immutable, label) {
  requireDirectory(root, directory, label);
  const entries = fs.readdirSync(directory).sort();
  if (JSON.stringify(entries) !== JSON.stringify([...FILES].sort())) {
    throw new Error(`${label} must contain exactly the three formal files`);
  }
  const contents = {};
  for (const name of FILES) {
    const file = path.join(directory, name);
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(`${label}/${name} must be an ordinary file`);
    contents[name] = fs.readFileSync(file);
  }
  let tasks;
  try { tasks = JSON.parse(contents['tasks.json'].toString('utf8')); }
  catch (error) { throw new Error(`${label}/tasks.json is invalid JSON: ${error.message}`); }
  if (tasks.protocolVersion !== '3.0' || tasks.immutable !== immutable) {
    throw new Error(`${label}/tasks.json has an invalid protocolVersion or immutable flag`);
  }
  return contents;
}

function samePackage(left, right) {
  return FILES.every((name) => left[name].equals(right[name]));
}

function frozenTasks(source) {
  const text = source.toString('utf8');
  const parsed = JSON.parse(text);
  if (parsed.immutable !== false) throw new Error('draft tasks.json immutable must be false');
  const desired = JSON.stringify({ ...parsed, immutable: true });
  for (const match of text.matchAll(/"immutable"\s*:\s*false/gu)) {
    const falseAt = match.index + match[0].lastIndexOf('false');
    const frozen = `${text.slice(0, falseAt)}true${text.slice(falseAt + 5)}`;
    if (JSON.stringify(JSON.parse(frozen)) === desired) return Buffer.from(frozen);
  }
  throw new Error('cannot isolate the top-level immutable transition in tasks.json');
}

function writePackage(directory, contents) {
  fs.mkdirSync(directory, { mode: 0o700 });
  try {
    for (const name of FILES) fs.writeFileSync(path.join(directory, name), contents[name], { flag: 'wx', mode: 0o600 });
  } catch (error) {
    fs.rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

function discardTransient(root, directory, label) {
  if (!fs.existsSync(directory)) return;
  requireDirectory(root, directory, label);
  for (const name of fs.readdirSync(directory)) {
    if (!FILES.includes(name)) throw new Error(`${label} contains an unexpected entry: ${name}`);
    const stat = fs.lstatSync(path.join(directory, name));
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(`${label}/${name} must be an ordinary file`);
  }
  fs.rmSync(directory, { recursive: true, force: true });
}

function publishPlan(options) {
  if (!options || typeof options !== 'object') throw new Error('options are required');
  if (!SAFE_RUN_ID.test(options.runId || '')) throw new Error(`unsafe runId: ${options.runId || ''}`);
  const root = fs.realpathSync(path.resolve(options.projectRoot || ''));
  const stage = stageRootFor(root);
  const run = path.join(stage, 'internal', options.runId);
  requireDirectory(root, run, 'decompose run');
  const paths = {
    draft: path.join(run, 'draft'),
    output: path.join(stage, 'output', options.runId),
    staging: path.join(run, '.publish-staging')
  };
  discardTransient(root, paths.staging, 'publication staging');
  if (fs.existsSync(paths.output)) throw new Error('output run already exists');

  const rendered = renderPlan({ projectRoot: root, runId: options.runId });
  const report = validatePlan({ projectRoot: root, runId: options.runId });
  if (!report.pass) throw new Error(`draft validation failed: ${report.findings.map((item) => `${item.code}@${item.location}`).join(', ')}`);
  const afterStep = typeof options.afterStep === 'function' ? options.afterStep : () => {};
  afterStep('rendered');
  afterStep('validated');

  const draft = readPackage(root, paths.draft, false, 'draft');
  const staged = { ...draft, 'tasks.json': frozenTasks(draft['tasks.json']) };
  writePackage(paths.staging, staged);
  if (!samePackage(staged, readPackage(root, paths.staging, true, 'publication staging'))) {
    throw new Error('staging bytes changed while being written');
  }
  try { afterStep('staged'); }
  catch (error) { discardTransient(root, paths.staging, 'publication staging'); throw error; }

  let installed = false;
  try {
    const outputParent = path.dirname(paths.output);
    if (!fs.existsSync(outputParent)) fs.mkdirSync(outputParent, { recursive: true, mode: 0o700 });
    fs.renameSync(paths.staging, paths.output);
    installed = true;
    afterStep('output-installed');
    const output = readPackage(root, paths.output, true, 'output');
    if (!samePackage(output, staged)) throw new Error('published output differs from staging');
    const outputReport = validatePlan({ projectRoot: root, runId: options.runId, artifact: 'output', immutable: true });
    if (!outputReport.pass) throw new Error('published output failed validation');
  } catch (error) {
    if (installed && fs.existsSync(paths.output)) fs.renameSync(paths.output, paths.staging);
    discardTransient(root, paths.staging, 'publication staging');
    throw error;
  }
  return {
    status: 'published',
    changed: true,
    rendered: rendered.status,
    output: `${path.relative(root, stage).split(path.sep).join('/')}/output/${options.runId}`
  };
}

function parseArgs(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!['--project-root', '--run-id'].includes(flag) || value === undefined || Object.hasOwn(values, flag)) {
      throw new Error(`invalid or duplicate argument: ${flag || '<missing>'}`);
    }
    values[flag] = value;
  }
  for (const flag of ['--project-root', '--run-id']) if (!values[flag]) throw new Error(`missing argument: ${flag}`);
  return { projectRoot: values['--project-root'], runId: values['--run-id'] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.stdout.write(`${JSON.stringify(publishPlan(parseArgs(process.argv.slice(2))))}\n`); }
  catch (error) { process.stderr.write(`PUBLISH_FAILED: ${error.message}\n`); process.exitCode = 2; }
}

export { publishPlan };
