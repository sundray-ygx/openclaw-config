#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function readJson(file, label) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`${label} unreadable: ${file}: ${error.message}`); }
}

function shaText(text) {
  return `sha256:${crypto.createHash('sha256').update(text, 'utf8').digest('hex')}`;
}

function isInside(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function atomicWrite(file, value) {
  const target = path.resolve(file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = path.join(path.dirname(target), `.technical-failed-${process.pid}-${Date.now()}.tmp`);
  try {
    const fd = fs.openSync(temp, 'wx');
    try {
      fs.writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, target);
  } catch (error) {
    try { fs.unlinkSync(temp); } catch (_) { /* best effort */ }
    throw error;
  }
}

function usageText() {
  return [
    'usage: write_technical_failed.js <envelopePath>',
    '',
    'Fail-closed recovery for a vanished/degraded run_level agent.',
    'Reads the issued run_level action envelope and atomically writes a',
    'level-result with verdictExitCode=10 (TECHNICAL_FAILED) to the envelope',
    'resultPath, so the controller can immediately level_manager record it.',
    'Never overwrites an existing valid level result.',
    '',
    'exit codes:',
    '  0  technical_failed result written',
    '  2  usage error (wrong arguments)',
    '  3  contract/validation error (see the printed {ok:false, errors:[...]} JSON)',
    '',
    'output:',
    '  one line of JSON. On success: {ok:true, resultPath, level, round, verdictExitCode}.',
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
    const envelope = readJson(path.resolve(argv[0]), 'envelope');
    const errors = [];
    if (envelope.action !== 'run_level') errors.push(`envelope is not a run_level action (got ${JSON.stringify(envelope.action)})`);
    for (const key of ['workflowRunId', 'level', 'runId', 'sourceIdentity', 'artifactRoot', 'resultPath']) {
      if (typeof envelope[key] !== 'string' || envelope[key].trim() === '') errors.push(`envelope.${key} is required`);
    }
    if (!Number.isInteger(envelope.round) || envelope.round < 1) errors.push('envelope.round must be a positive integer');
    const identity = envelope.identity;
    if (!identity || typeof identity !== 'object' || Array.isArray(identity)) errors.push('envelope.identity is required');
    else {
      for (const key of ['tasksDigest', 'gateDigest', 'checkerDigest']) {
        if (typeof identity[key] !== 'string' || identity[key].trim() === '') errors.push(`envelope.identity.${key} is required`);
      }
    }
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
    try {
      existing = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
    } catch (_) { /* missing or unparseable is safe to overwrite */ }
    if (existing && typeof existing === 'object' && Object.prototype.hasOwnProperty.call(existing, 'verdictExitCode')) {
      process.stdout.write(`${JSON.stringify({ ok: false, errors: [`a valid level result already exists at ${resultPath}; record it instead of overwriting`] })}\n`);
      return 3;
    }
    const result = {
      workflowRunId: envelope.workflowRunId,
      level: envelope.level,
      runId: envelope.runId,
      round: envelope.round,
      verdictExitCode: 10,
      sourceIdentity: envelope.sourceIdentity,
      identity,
      progressDigest: shaText(`${envelope.runId}|${envelope.level}|${envelope.round}|technical_failed`),
    };
    atomicWrite(resultPath, result);
    process.stdout.write(`${JSON.stringify({ ok: true, resultPath, level: envelope.level, round: envelope.round, verdictExitCode: 10 })}\n`);
    return 0;
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ ok: false, errors: [error.message] })}\n`);
    return 3;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { writeTechnicalFailed: main, atomicWrite };
