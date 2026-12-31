'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'level_state.js');

function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`);
}

function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
}

function fixture(round = 1, level = 'L2') {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-level-state-')));
  const artifactRoot = path.join(project, 'output', `L${level.slice(1)}`, 'attempt-1', `round-${round}`);
  const envelopePath = path.join(artifactRoot, 'run-level-action.json');
  const gatePath = path.join(project, 'gates', `L${level.slice(1)}`, 'gate.json');
  const pevStatePath = path.join(artifactRoot, 'level-state.json');
  const fragmentsPath = path.join(artifactRoot, 'verify');
  write(gatePath, { protocolVersion: '3.0', required: ['component-tests'], max_rounds: 3 });
  const envelope = {
    protocolVersion: '3.0', action: 'run_level', controller: 'tdd-loop',
    workflowRunId: 'workflow-fixture', runId: `workflow-fixture:${level}:attempt-1`,
    round, level, attempt: 1, sourceIdentity: 'source:v1',
    artifactRoot, envelopePath, pevStatePath, fragmentsPath,
    paths: { gate: gatePath },
  };
  write(envelopePath, envelope);
  return { project, artifactRoot, envelopePath, gatePath, pevStatePath, fragmentsPath, level, round };
}

test('init writes pev-format level-state at envelope.pevStatePath', () => {
  const f = fixture(1);
  const res = run(['init', f.envelopePath]);
  assert.equal(res.status, 0, res.stderr);
  const state = JSON.parse(fs.readFileSync(f.pevStatePath, 'utf8'));
  assert.equal(state.protocolVersion, '3.0');
  assert.equal(state.stage, 'tdd-L2');
  assert.equal(state.runId, 'workflow-fixture:L2:attempt-1');
  assert.equal(state.status, 'running');
  assert.equal(state.currentPhase, 'verify');
  assert.equal(state.round, 1);
  assert.equal(state.max_rounds, 3);
  assert.equal(state.replan_count, 0);
  assert.deepEqual(state.attempts, {});
  assert.deepEqual(state.incidents, []);
  const receipt = JSON.parse(res.stdout);
  assert.equal(receipt.ok, true);
  assert.equal(path.resolve(receipt.path), path.resolve(f.pevStatePath));
});

test('init is idempotent for the same round', () => {
  const f = fixture(2);
  const first = run(['init', f.envelopePath]);
  assert.equal(first.status, 0);
  const before = fs.readFileSync(f.pevStatePath, 'utf8');
  const second = run(['init', f.envelopePath]);
  assert.equal(second.status, 0);
  const after = fs.readFileSync(f.pevStatePath, 'utf8');
  assert.equal(before, after);
  assert.equal(JSON.parse(second.stdout).idempotent, true);
});

test('init uses the round from the envelope and gate.max_rounds', () => {
  const f = fixture(2);
  const res = run(['init', f.envelopePath]);
  assert.equal(res.status, 0);
  const state = JSON.parse(fs.readFileSync(f.pevStatePath, 'utf8'));
  assert.equal(state.round, 2);
  assert.equal(state.max_rounds, 3);
});

test('init rejects a non-run_level envelope', () => {
  const f = fixture(1);
  const bad = JSON.parse(fs.readFileSync(f.envelopePath, 'utf8'));
  bad.action = 'run_task';
  write(f.envelopePath, bad);
  const res = run(['init', f.envelopePath]);
  assert.equal(res.status, 3);
  assert.equal(JSON.parse(res.stdout).ok, false);
});

test('init rejects an envelope missing pevStatePath', () => {
  const f = fixture(1);
  const bad = JSON.parse(fs.readFileSync(f.envelopePath, 'utf8'));
  delete bad.pevStatePath;
  write(f.envelopePath, bad);
  const res = run(['init', f.envelopePath]);
  assert.equal(res.status, 3);
  assert.equal(JSON.parse(res.stdout).ok, false);
});

test('progress is a stable sha256 tree digest of the round fragments', () => {
  const f = fixture(1);
  const roundDir = path.join(f.fragmentsPath, 'round-1');
  write(path.join(roundDir, 'component-tests.json'), { checker: 'component-tests', pass: true, runId: 'workflow-fixture:L2:attempt-1', round: 1 });
  const first = run(['progress', f.envelopePath]);
  const second = run(['progress', f.envelopePath]);
  assert.equal(first.status, 0);
  assert.match(first.stdout.trim(), /^sha256:[0-9a-f]{64}$/);
  assert.equal(first.stdout, second.stdout);
});

test('progress changes when a fragment changes', () => {
  const f = fixture(1);
  const roundDir = path.join(f.fragmentsPath, 'round-1');
  write(path.join(roundDir, 'component-tests.json'), { checker: 'component-tests', pass: true, round: 1 });
  const before = run(['progress', f.envelopePath]).stdout;
  write(path.join(roundDir, 'component-tests.json'), { checker: 'component-tests', pass: false, round: 1 });
  const after = run(['progress', f.envelopePath]).stdout;
  assert.notEqual(before, after);
});

test('progress falls back deterministically when round evidence is missing', () => {
  const f = fixture(1);
  const digest = run(['progress', f.envelopePath]).stdout.trim();
  assert.match(digest, /^sha256:[0-9a-f]{64}$/);
  // same round/runId -> same fallback
  assert.equal(digest, run(['progress', f.envelopePath]).stdout.trim());
  // different round -> different fallback
  const f2 = fixture(2);
  const digest2 = run(['progress', f2.envelopePath]).stdout.trim();
  assert.notEqual(digest, digest2);
});

test('usage error returns exit 2 for wrong subcommand', () => {
  const res = run(['bogus', 'x.json']);
  assert.equal(res.status, 2);
});
