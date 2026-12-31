#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { finalize } = require('./l1_task_gate');

function readJson(file, label) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`${label} unreadable: ${file}: ${error.message}`); }
}

function isInside(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function usageText() {
  return [
    'usage: write_task_result.js <taskActionEnvelopePath>',
    '',
    'Deterministically synthesize a task-result for an L1 task from its on-disk',
    'evidence, so the L1 controller never depends on a sub-agent writing the result.',
    'Uses the same L1 task finalizer as normal execution. Complete independent',
    'checker and semantic evidence is required; incomplete evidence fails closed.',
    'Never overwrites an existing valid task result.',
    '',
    'exit codes:',
    '  0  task result written',
    '  2  usage error (wrong arguments)',
    '  3  contract/validation error (see the printed {ok:false, errors:[...]} JSON)',
    '',
    'output:',
    '  one line of JSON. On success: {ok:true, resultPath, taskId, round, verdictExitCode}.',
  ].join('\n');
}

function main(argv) {
  if (argv.some((arg) => arg === '--help' || arg === '-h')) {
    process.stdout.write(`${usageText()}\n`);
    return 0;
  }
  if (argv.length !== 1) {
    process.stderr.write(`${usageText()}\n`);
    return 2;
  }
  try {
    const envelopePath = path.resolve(argv[0]);
    const envelope = readJson(envelopePath, 'envelope');
    const errors = [];
    if (envelope.action !== 'run_task') errors.push(`envelope is not a run_task action (got ${JSON.stringify(envelope.action)})`);
    for (const key of ['taskId', 'workflowRunId', 'runId', 'sourceIdentity', 'artifactRoot', 'resultPath', 'gatePath', 'fragmentsPath', 'pevStatePath', 'verdictProofPath']) {
      if (typeof envelope[key] !== 'string' || envelope[key].trim() === '') errors.push(`envelope.${key} is required`);
    }
    if (!Number.isInteger(envelope.round) || envelope.round < 1) errors.push('envelope.round must be a positive integer');
    if (errors.length) {
      process.stdout.write(`${JSON.stringify({ ok: false, errors })}\n`);
      return 3;
    }
    const resultPath = path.resolve(envelope.resultPath);
    if (!isInside(envelope.artifactRoot, resultPath)) {
      process.stdout.write(`${JSON.stringify({ ok: false, errors: ['resultPath must stay inside the envelope artifactRoot'] })}\n`);
      return 3;
    }
    let existing = null;
    try { existing = JSON.parse(fs.readFileSync(resultPath, 'utf8')); } catch (_) { /* missing or unparseable is safe to overwrite */ }
    if (existing && typeof existing === 'object' && Object.prototype.hasOwnProperty.call(existing, 'verdictExitCode')) {
      process.stdout.write(`${JSON.stringify({ ok: false, errors: [`a valid task result already exists at ${resultPath}; record it instead of overwriting`] })}\n`);
      return 3;
    }
    const { verdictExitCode } = finalize(envelopePath);
    process.stdout.write(`${JSON.stringify({ ok: true, resultPath, taskId: envelope.taskId, round: envelope.round, verdictExitCode })}\n`);
    return 0;
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ ok: false, errors: [error.message] })}\n`);
    return 3;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { writeTaskResult: main };
