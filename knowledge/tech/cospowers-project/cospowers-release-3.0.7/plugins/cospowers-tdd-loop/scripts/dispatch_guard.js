#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { readState, fileDigest } = require('./level_manager');

const DEFAULT_WAIT_SECS = 1800;
const POLL_MS = 5000;

function usageText() {
  return [
    'usage: dispatch_guard.js <statePath> [--wait-secs N]',
    '',
    'Read-only guard the cos-tdd-development orchestrator must run before every',
    '`level_manager.js next` call. It reports whether a dispatch is already',
    'in-flight (state.activeAction set and not yet recorded) and, if it is, waits',
    '(bounded) for the in-flight action resultPath to appear as valid JSON so the',
    'orchestrator never spawns a second processor for the same action.',
    '',
    'It never writes state and never calls next/record; closure stays in level_manager.',
    '',
    '  --wait-secs N   bounded wait when in-flight (N>=0 integer, default 1800).',
    '                  N=0 returns the in_flight snapshot without waiting.',
    '',
    'output:',
    '  one line of JSON with ok:true and a status field:',
    '    fresh          no in-flight action; safe to call next and dispatch',
    '    in_flight      an action is already dispatched; do NOT spawn a new agent',
    '    result_ready   the in-flight resultPath is now valid JSON; verify and record',
    '    timeout        resultPath never became valid JSON within --wait-secs',
    '  ok:false with exit 2/3 on usage or state validation errors.',
  ].join('\n');
}

function out(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

function parseArgs(argv) {
  if (argv.some((arg) => arg === '--help' || arg === '-h')) return { help: true };
  let waitSecs = DEFAULT_WAIT_SECS;
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--wait-secs') {
      const value = Number(argv[++i]);
      if (!Number.isInteger(value) || value < 0) return { error: '--wait-secs must be a non-negative integer' };
      waitSecs = value;
    } else if (arg.startsWith('--wait-secs=')) {
      const value = Number(arg.slice('--wait-secs='.length));
      if (!Number.isInteger(value) || value < 0) return { error: '--wait-secs must be a non-negative integer' };
      waitSecs = value;
    } else if (arg.startsWith('-') && arg !== '-') {
      return { error: `unknown option: ${arg}` };
    } else {
      positional.push(arg);
    }
  }
  if (positional.length !== 1) return { error: 'exactly one statePath is required' };
  return { statePath: path.resolve(positional[0]), waitSecs };
}

function isReadableJson(file) {
  try {
    JSON.parse(fs.readFileSync(file, 'utf8'));
    return true;
  } catch (_) {
    return false;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function dispatchGuard(statePath, waitSecs) {
  let state;
  try {
    state = readState(statePath);
  } catch (error) {
    out({ ok: false, errors: [`state unreadable or invalid: ${statePath}: ${error.message}`] });
    return 3;
  }

  const action = state.activeAction;
  if (!action) {
    out({ ok: true, status: 'fresh', actionId: null });
    return 0;
  }

  const recoverable = typeof action.resultPath === 'string' && action.resultPath.trim() !== '';
  const snapshot = {
    ok: true, status: 'in_flight', actionId: action.actionId, action: action.action,
    hook: action.hook || null, level: action.level, runId: action.runId, round: action.round,
    envelopePath: action.envelopePath, resultPath: action.resultPath || null, recoverable,
  };

  if (waitSecs === 0 || !recoverable) {
    out(snapshot);
    return 0;
  }

  const resultPath = path.resolve(action.resultPath);
  const start = Date.now();
  const deadline = start + waitSecs * 1000;
  for (;;) {
    if (isReadableJson(resultPath)) {
      let resultDigest = null;
      try { resultDigest = fileDigest(resultPath, true); } catch (_) { /* best effort */ }
      const elapsedMs = Date.now() - start;
      out({ ok: true, status: 'result_ready', resultPath, resultDigest, waitedMs: elapsedMs, elapsedMs });
      return 0;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      const elapsedMs = Date.now() - start;
      out({ ok: true, status: 'timeout', resultPath, waitedMs: elapsedMs, elapsedMs });
      return 0;
    }
    await sleep(Math.min(POLL_MS, remaining));
  }
}

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(`${usageText()}\n`);
    process.exitCode = 0;
  } else if (args.error) {
    process.stderr.write(`${usageText()}\n`);
    process.exitCode = 2;
  } else {
    dispatchGuard(args.statePath, args.waitSecs).then((code) => { process.exitCode = code; })
      .catch((error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 3; });
  }
}

module.exports = { dispatchGuard, parseArgs };
