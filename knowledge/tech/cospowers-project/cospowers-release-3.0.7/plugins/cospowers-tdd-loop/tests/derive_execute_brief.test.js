'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'derive_execute_brief.js');
const { deriveBriefFromResults, validateExecuteBrief } = require(SCRIPT);

const RUN_ID = 'workflow-fixture:L2:attempt-1';

function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
}

function resultFixture(dir, overrides = {}) {
  const artifactRoot = path.join(dir, 'round-2');
  const summary = { total: 10, passed: 7, failed: 3, skipped: 0 };
  const { artifacts, summary: summaryOverride, ...rest } = overrides;
  const base = {
    protocolVersion: '3.0', runId: RUN_ID, round: 2, taskType: 'testing',
    capability: 'cospowers-tdd-loop:auto-test', framework: 'mcp',
    sourceIdentity: 'source:v1', status: 'completed', summary, artifacts: artifacts || {
      caseStatus: path.join(artifactRoot, 'capabilities', 'auto-test', 'case_status.json'),
    },
  };
  return { ...base, ...rest, summary: { ...summary, ...(summaryOverride || {}) } };
}

function artifactRootFixture() {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-brief-')));
  const artifactRoot = path.join(project, 'round-2');
  return { project, artifactRoot };
}

test('derive: single succeeded capability writes succeeded brief', () => {
  const { artifactRoot } = artifactRootFixture();
  const cap = resultFixture(artifactRoot, { summary: { total: 10, passed: 10, failed: 0, skipped: 0 } });
  const capPath = path.join(artifactRoot, 'capabilities', 'auto-test', 'capability-result-1.json');
  write(capPath, cap);
  const briefOut = path.join(artifactRoot, 'execute-brief.json');
  const res = run(['derive', briefOut, capPath]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).ok, true);
  const brief = JSON.parse(fs.readFileSync(briefOut, 'utf8'));
  assert.equal(brief.protocolVersion, '3.0');
  assert.equal(brief.level, 'L2');
  assert.equal(brief.runId, RUN_ID);
  assert.equal(brief.round, 2);
  assert.equal(brief.taskType, 'testing');
  assert.equal(brief.capability, 'cospowers-tdd-loop:auto-test');
  assert.equal(brief.framework, 'mcp');
  assert.equal(brief.sourceIdentity, 'source:v1');
  assert.equal(brief.executionStatus, 'succeeded');
  assert.deepEqual(brief.summary, { total: 10, passed: 10, failed: 0, skipped: 0 });
  assert.deepEqual(brief.analysis, ['所有用例通过 (passed=10)']);
  assert.equal(path.resolve(brief.caseStatusPath), path.resolve(cap.artifacts.caseStatus));
  assert.ok(brief.generatedAt);
  const val = run(['validate', briefOut]);
  assert.equal(val.status, 0, val.stdout);
  assert.equal(JSON.parse(val.stdout).ok, true);
});

test('derive: completed with failed>0 derives failed', () => {
  const { artifactRoot } = artifactRootFixture();
  const derived = deriveBriefFromResults([resultFixture(artifactRoot)]);
  assert.equal(derived.errors.length, 0);
  assert.equal(derived.brief.executionStatus, 'failed');
  assert.deepEqual(derived.brief.analysis, ['3/10 用例失败 (passed=7)']);
});

test('derive: technical_failed derives technical_failed', () => {
  const { artifactRoot } = artifactRootFixture();
  const cap = resultFixture(artifactRoot, { status: 'technical_failed', summary: { total: 0, passed: 0, failed: 0, skipped: 0 } });
  const derived = deriveBriefFromResults([cap]);
  assert.equal(derived.errors.length, 0);
  assert.equal(derived.brief.executionStatus, 'technical_failed');
  assert.match(derived.brief.analysis[0], /测试执行未完成/);
});

test('derive: completed with zero passed (all skipped / total=0) derives failed', () => {
  const { artifactRoot } = artifactRootFixture();
  const cap = resultFixture(artifactRoot, { summary: { total: 5, passed: 0, failed: 0, skipped: 5 } });
  const derived = deriveBriefFromResults([cap]);
  assert.equal(derived.brief.executionStatus, 'failed');
  assert.match(derived.brief.analysis[0], /无通过用例/);
  const zero = deriveBriefFromResults([resultFixture(artifactRoot, { summary: { total: 0, passed: 0, failed: 0, skipped: 0 } })]);
  assert.equal(zero.brief.executionStatus, 'failed');
});

test('derive: multi skill aggregate success sums summary and omits framework', () => {
  const { artifactRoot } = artifactRootFixture();
  const a = resultFixture(artifactRoot, { capability: 'cospowers-tdd-loop:auto-test', summary: { total: 10, passed: 10, failed: 0, skipped: 0 } });
  const b = resultFixture(artifactRoot, { capability: 'project:custom-test-func', framework: undefined, summary: { total: 5, passed: 5, failed: 0, skipped: 0 } });
  const derived = deriveBriefFromResults([a, b]);
  assert.equal(derived.errors.length, 0);
  const brief = derived.brief;
  assert.equal(brief.capability, 'aggregate');
  assert.equal(brief.executionStatus, 'succeeded');
  assert.deepEqual(brief.summary, { total: 15, passed: 15, failed: 0, skipped: 0 });
  assert.deepEqual(brief.analysis, ['所有用例通过 (passed=10)', '所有用例通过 (passed=5)']);
  assert.equal(brief.framework, undefined);
});

test('derive: multi skill with any failed result aggregates failed', () => {
  const { artifactRoot } = artifactRootFixture();
  const green = resultFixture(artifactRoot, { capability: 'cospowers-tdd-loop:auto-test', summary: { total: 10, passed: 10, failed: 0, skipped: 0 } });
  const red = resultFixture(artifactRoot, { capability: 'project:custom-test-func', framework: undefined, summary: { total: 4, passed: 1, failed: 3, skipped: 0 } });
  const derived = deriveBriefFromResults([green, red]);
  assert.equal(derived.brief.executionStatus, 'failed');
  assert.deepEqual(derived.brief.summary, { total: 14, passed: 11, failed: 3, skipped: 0 });
  // caseStatusPath copies the first failed result's pointer
  assert.equal(path.resolve(derived.brief.caseStatusPath), path.resolve(red.artifacts.caseStatus));
});

test('derive: multi skill technical_failed without failed aggregates technical_failed', () => {
  const { artifactRoot } = artifactRootFixture();
  const green = resultFixture(artifactRoot, { capability: 'cospowers-tdd-loop:auto-test', summary: { total: 10, passed: 10, failed: 0, skipped: 0 } });
  const tech = resultFixture(artifactRoot, { capability: 'project:custom-test-func', framework: undefined, status: 'technical_failed', summary: { total: 0, passed: 0, failed: 0, skipped: 0 } });
  const derived = deriveBriefFromResults([green, tech]);
  assert.equal(derived.brief.executionStatus, 'technical_failed');
});

test('derive: rejects zero results and mismatched identity', () => {
  assert.equal(deriveBriefFromResults([]).errors.length > 0, true);
  const { artifactRoot } = artifactRootFixture();
  const a = resultFixture(artifactRoot, { runId: RUN_ID });
  const b = resultFixture(artifactRoot, { runId: 'workflow-fixture:L2:attempt-2' });
  const derived = deriveBriefFromResults([a, b]);
  assert.ok(derived.errors.some((error) => error.includes('runId')));
});

test('derive: rejects a non-canonical runId', () => {
  const { artifactRoot } = artifactRootFixture();
  const cap = resultFixture(artifactRoot, { runId: 'flat-run-id' });
  const derived = deriveBriefFromResults([cap]);
  assert.ok(derived.errors.some((error) => error.includes('runId is not a canonical')));
});

test('derive: missing inputs is a usage error (exit 2)', () => {
  const res = run(['derive']);
  assert.equal(res.status, 2);
});

test('derive: wrong subcommand is a usage error (exit 2)', () => {
  const res = run(['bogus', 'x.json']);
  assert.equal(res.status, 2);
});

test('validate: rejects bad executionStatus and inconsistent summary', () => {
  const { artifactRoot } = artifactRootFixture();
  const good = resultFixture(artifactRoot, { summary: { total: 10, passed: 10, failed: 0, skipped: 0 } });
  const brief = { ...deriveBriefFromResults([good]).brief };
  assert.equal(validateExecuteBrief(brief, artifactRoot).ok, true);
  const badStatus = { ...brief, executionStatus: 'maybe' };
  assert.equal(validateExecuteBrief(badStatus, artifactRoot).ok, false);
  const badSummary = { ...brief, summary: { total: 10, passed: 10, failed: 3, skipped: 0 } };
  assert.equal(validateExecuteBrief(badSummary, artifactRoot).ok, false);
  const succeededZero = { ...brief, summary: { total: 0, passed: 0, failed: 0, skipped: 0 } };
  assert.equal(validateExecuteBrief(succeededZero, artifactRoot).ok, false);
});

test('validate: caseStatusPath must stay inside artifactRoot', () => {
  const { project, artifactRoot } = artifactRootFixture();
  const good = resultFixture(artifactRoot, { summary: { total: 10, passed: 10, failed: 0, skipped: 0 } });
  const brief = { ...deriveBriefFromResults([good]).brief };
  const outside = { ...brief, caseStatusPath: path.join(project, '..', 'outside', 'case_status.json') };
  const checked = validateExecuteBrief(outside, artifactRoot);
  assert.equal(checked.ok, false);
  assert.ok(checked.errors.some((error) => error.includes('inside artifactRoot')));
});

test('validate CLI exits 3 on a malformed brief file', () => {
  const { artifactRoot } = artifactRootFixture();
  const good = resultFixture(artifactRoot, { summary: { total: 10, passed: 10, failed: 0, skipped: 0 } });
  const brief = deriveBriefFromResults([good]).brief;
  brief.executionStatus = 'nope';
  const briefPath = path.join(artifactRoot, 'execute-brief.json');
  write(briefPath, brief);
  const res = run(['validate', briefPath]);
  assert.equal(res.status, 3);
  assert.equal(JSON.parse(res.stdout).ok, false);
});
