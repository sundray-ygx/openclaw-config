'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const { arbitratePassedSibling } = require('../scripts/run_sibling_gate');

function tempDir() { return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-sibling-gate-'))); }
function read(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function write(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`); }
function hasSh() { return spawnSync('sh', ['-c', ':'], { encoding: 'utf8' }).status === 0; }

function verifierScript(pass) {
  const body = pass
    ? '{"checker":"unit-tests-example","pass":true,"findings":[]}'
    : '{"checker":"unit-tests-example","pass":false,"findings":["regression"]}';
  return `#!/bin/sh\nprintf '%s\\n' '${body}'\n`;
}

function makeState(dir, { script, missingScript = false, verifierOnly = false }) {
  const checkerDir = path.join(dir, 'checkers');
  const auditRoot = path.join(dir, 'run', 'sibling-gates');
  const statePath = path.join(dir, 'run', 'state.json');
  const checkerPath = path.join(checkerDir, 'unit-tests-example.sh');
  if (script) {
    fs.mkdirSync(checkerDir, { recursive: true });
    fs.writeFileSync(checkerPath, script, { mode: 0o755 });
  }
  const manifest = [];
  if (!verifierOnly) {
    manifest.push({ checker: 'unit-tests-example', kind: 'verifier', path: checkerPath, digest: 'sha256:x' });
  } else {
    manifest.push({ checker: 'unit-tests-example', kind: 'checklist', path: path.join(checkerDir, 'unit-tests-example.md'), digest: 'sha256:x' });
  }
  if (missingScript) fs.rmSync(checkerPath, { force: true });
  const source = path.join(dir, 'src');
  fs.mkdirSync(source, { recursive: true });
  write(statePath, {
    protocolVersion: '3.0', workflowRunId: 'sibling-fixture', selectedLevels: ['L1', 'L2'],
    projectRoot: dir, runRoot: path.join(dir, 'run'),
    sourceIdentity: 'source:v2',
    levels: {
      L1: { status: 'passed', acceptedSourceIdentity: 'source:v1', paths: { checkers: manifest } },
      L2: { status: 'passed', acceptedSourceIdentity: 'source:v2', paths: { checkers: [] } },
    },
  });
  return { statePath, sourceRoot: dir, auditDir: auditRoot };
}

test('run_sibling_gate accepts when the sibling frozen verifier gate passes', () => {
  if (!hasSh()) return;
  const dir = tempDir();
  const { statePath, sourceRoot, auditDir } = makeState(dir, { script: verifierScript(true) });
  const result = arbitratePassedSibling(statePath, sourceRoot, 'L1', 'source:v2');
  assert.equal(result.ok, true);
  assert.equal(result.pass, true);
  assert.equal(result.reason, null);
  assert.ok(result.auditPath && fs.existsSync(result.auditPath));
  const audit = read(result.auditPath);
  assert.equal(audit.level, 'L1');
  assert.equal(audit.sourceIdentity, 'source:v2');
  assert.equal(audit.pass, true);
});

test('run_sibling_gate accepts a passing verifier that prints more than 1 MiB to stderr', () => {
  if (!hasSh()) return;
  const dir = tempDir();
  const noisy = verifierScript(true).replace('#!/bin/sh\n', `#!/bin/sh\nhead -c ${2 * 1024 * 1024} /dev/zero | tr '\\0' e >&2\n`);
  const { statePath, sourceRoot } = makeState(dir, { script: noisy });
  const result = arbitratePassedSibling(statePath, sourceRoot, 'L1', 'source:v2');
  assert.equal(result.pass, true, result.reason);
});

test('run_sibling_gate fails (reset) when the sibling verifier gate fails', () => {
  if (!hasSh()) return;
  const dir = tempDir();
  const { statePath, sourceRoot } = makeState(dir, { script: verifierScript(false) });
  const result = arbitratePassedSibling(statePath, sourceRoot, 'L1', 'source:v2');
  assert.equal(result.ok, true);
  assert.equal(result.pass, false);
  assert.equal(result.reason, 'sibling_gate_failed');
});

test('run_sibling_gate conservatively resets when the verifier script is missing or the manifest has no verifier', () => {
  if (!hasSh()) return;
  const dir = tempDir();
  const missing = makeState(dir, { script: verifierScript(true), missingScript: true });
  const missingResult = arbitratePassedSibling(missing.statePath, missing.sourceRoot, 'L1', 'source:v2');
  assert.equal(missingResult.pass, false);
  assert.equal(missingResult.reason, 'sibling_gate_unrunnable');

  const checklistDir = tempDir();
  const checklist = makeState(checklistDir, { verifierOnly: true });
  const checklistResult = arbitratePassedSibling(checklist.statePath, checklist.sourceRoot, 'L1', 'source:v2');
  assert.equal(checklistResult.pass, false);
  assert.equal(checklistResult.reason, 'sibling_gate_unrunnable');
});

test('run_sibling_gate treats non-JSON verifier output as a technical failure (conservative reset)', () => {
  if (!hasSh()) return;
  const dir = tempDir();
  const script = '#!/bin/sh\nprintf "not-json\\n"\n';
  const { statePath, sourceRoot } = makeState(dir, { script });
  const result = arbitratePassedSibling(statePath, sourceRoot, 'L1', 'source:v2');
  assert.equal(result.ok, true);
  assert.equal(result.pass, false);
  assert.equal(result.reason, 'sibling_gate_technical');
});
