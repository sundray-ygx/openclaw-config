#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { treeDigest, atomicWrite } = require('./level_manager');

function shaText(text) {
  return `sha256:${crypto.createHash('sha256').update(text, 'utf8').digest('hex')}`;
}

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
    'usage: level_state.js <init|progress> <run-level-action.json>',
    '',
    'Deterministic Level-state (pev ledger) + progressDigest for L2 tdd-loop rounds.',
    '',
    '  init <envelopePath>      Write pev-format level-state.json at envelope.pevStatePath.',
    '                           stage=tdd-<level>, runId=envelope.runId, round=envelope.round,',
    '                           max_rounds read from gate.json (envelope.paths.gate). Idempotent.',
    '  progress <envelopePath>  Print progressDigest (one sha256: line) for the round:',
    '                           tree digest of <fragmentsPath>/round-<round> when it exists,',
    '                           else a deterministic runId|level|round bound fallback.',
    '',
    'exit codes:',
    '  0  success',
    '  2  usage error (wrong arguments)',
    '  3  contract/validation error (see the printed {ok:false, errors:[...]} JSON)',
  ].join('\n');
}

function parseEnvelope(envelopePath) {
  const envelope = readJson(path.resolve(envelopePath), 'envelope');
  const errors = [];
  if (envelope.action !== 'run_level') errors.push(`envelope is not a run_level action (got ${JSON.stringify(envelope.action)})`);
  for (const key of ['level', 'runId', 'pevStatePath', 'fragmentsPath']) {
    if (typeof envelope[key] !== 'string' || envelope[key].trim() === '') errors.push(`envelope.${key} is required`);
  }
  if (!Number.isInteger(envelope.round) || envelope.round < 1) errors.push('envelope.round must be a positive integer');
  if (!envelope.paths || typeof envelope.paths.gate !== 'string' || envelope.paths.gate.trim() === '') {
    errors.push('envelope.paths.gate is required');
  }
  if (typeof envelope.artifactRoot !== 'string' || !path.isAbsolute(envelope.artifactRoot)) errors.push('envelope.artifactRoot must be an absolute path');
  return { envelope, errors };
}

function cmdInit(envelopePath) {
  const { envelope, errors } = parseEnvelope(envelopePath);
  if (!errors.length) {
    const statePath = path.resolve(envelope.pevStatePath);
    const artifactRoot = path.resolve(envelope.artifactRoot);
    if (!isInside(artifactRoot, statePath)) errors.push('envelope.pevStatePath must stay inside envelope.artifactRoot');
    const fragmentsPath = path.resolve(envelope.fragmentsPath);
    if (!isInside(artifactRoot, fragmentsPath)) errors.push('envelope.fragmentsPath must stay inside envelope.artifactRoot');
  }
  if (errors.length) {
    process.stdout.write(`${JSON.stringify({ ok: false, errors })}\n`);
    return 3;
  }
  let gate;
  try { gate = readJson(envelope.paths.gate, 'gate'); }
  catch (error) { process.stdout.write(`${JSON.stringify({ ok: false, errors: [error.message] })}\n`); return 3; }
  if (!Number.isInteger(gate.max_rounds) || gate.max_rounds < 1) {
    process.stdout.write(`${JSON.stringify({ ok: false, errors: ['gate.max_rounds must be a positive integer'] })}\n`);
    return 3;
  }
  const state = {
    protocolVersion: '3.0',
    stage: `tdd-${envelope.level}`,
    runId: envelope.runId,
    status: 'running',
    currentPhase: 'verify',
    round: envelope.round,
    max_rounds: gate.max_rounds,
    replan_count: 0,
    max_replans: 2,
    attempts: {},
    incidents: [],
  };
  const statePath = path.resolve(envelope.pevStatePath);
  try {
    const existing = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    if (JSON.stringify(existing) === JSON.stringify(state)) {
      process.stdout.write(`${JSON.stringify({ ok: true, path: statePath, level: envelope.level, round: envelope.round, stage: state.stage, max_rounds: state.max_rounds, idempotent: true })}\n`);
      return 0;
    }
  } catch (_) { /* missing or unparseable: (re)write below */ }
  atomicWrite(statePath, state);
  process.stdout.write(`${JSON.stringify({ ok: true, path: statePath, level: envelope.level, round: envelope.round, stage: state.stage, max_rounds: state.max_rounds })}\n`);
  return 0;
}

function cmdProgress(envelopePath) {
  const { envelope, errors } = parseEnvelope(envelopePath);
  if (errors.length) {
    process.stdout.write(`${JSON.stringify({ ok: false, errors })}\n`);
    return 3;
  }
  const roundDir = path.join(path.resolve(envelope.fragmentsPath), `round-${envelope.round}`);
  let stat = null;
  try { stat = fs.statSync(roundDir); } catch (_) { /* round evidence missing */ }
  const digest = stat && stat.isDirectory()
    ? treeDigest(roundDir)
    : shaText(`${envelope.runId}|${envelope.level}|${envelope.round}|no-evidence`);
  process.stdout.write(`${digest}\n`);
  return 0;
}

function main(argv) {
  if (argv.some((arg) => arg === '--help' || arg === '-h')) {
    process.stdout.write(`${usageText()}\n`);
    return 0;
  }
  if (argv.length !== 2 || !['init', 'progress'].includes(argv[0])) {
    process.stderr.write(`${usageText()}\n`);
    return 2;
  }
  try {
    return argv[0] === 'init' ? cmdInit(argv[1]) : cmdProgress(argv[1]);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ ok: false, errors: [error.message] })}\n`);
    return 3;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { levelStateInit: cmdInit, levelStateProgress: cmdProgress, shaText };
