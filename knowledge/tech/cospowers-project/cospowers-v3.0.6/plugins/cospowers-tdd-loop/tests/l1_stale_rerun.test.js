'use strict';
// stale / RETRY 重跑与证据门禁的配合：用真实 runEvidence 跑，不用 helper 合成证据。
// 背景：manager 判 stale 只看整棵树的 sourceIdentity，后一个 task 一改文件，前面通过的 task 就要重跑；
// 重跑时实现已在工作树里，development 模式拿不到 RED。manager 据 redProof 发 revalidation 的 action 解决这一点。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const l1 = require('../scripts/l1_task_manager');
const gate = require('../scripts/l1_task_gate');
const { fileDigest } = require('../scripts/level_manager');
const { sourceIdentity } = require('../skills/cos-code-review/scripts/source_identity');

const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
function write(p, value) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(value, null, 2) + '\n'); }

// 两个 development task，writeScope 互不重叠，B 依赖 A；scoped 单测各看各的文件内容是否为 good。
// independent=true 时 B 不依赖 A（两 task 同批并行用）。
function fixture(t, { maxParallelTasks = 1, frozenMode = {}, independent = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'l1-stale-rerun-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'src'));
  for (const f of ['a', 'b']) fs.writeFileSync(path.join(root, 'src', f), 'bad');
  const assets = path.join(root, '.cospowers');
  const artifact = path.join(assets, 'output/run/L1/attempt-1/round-1');
  const tasksPath = path.join(assets, 'tasks.json');
  const gatePath = path.join(assets, 'gate.json');
  const checker = path.join(assets, 'unit.sh');
  const task = (id, f, deps) => ({ id, objective: `make ${f} good`, outputs: [`src/${f}`], writeScope: [`src/${f}`], dependencies: deps,
    acceptance: [`${f} is good`], ...(frozenMode[id] ? { verificationMode: frozenMode[id] } : {}) });
  const scope = (f) => ({ kind: 'scoped', argv: [process.execPath, '-e', `process.exit(require('fs').readFileSync('src/${f}','utf8').trim()==='good'?0:1)`], testPaths: [`src/${f}`] });
  write(tasksPath, { protocolVersion: '3.0', immutable: true, tasks: [task('TASK-001', 'a', []), task('TASK-002', 'b', independent ? [] : ['TASK-001'])],
    testScopes: { checker: 'unit-tests', runner: 'custom', tasks: { 'TASK-001': scope('a'), 'TASK-002': scope('b') } } });
  write(gatePath, { required: ['unit-tests'], max_rounds: 3 });
  fs.writeFileSync(checker, '#!/bin/sh\nprintf \'{"checker":"unit-tests","pass":true,"findings":[]}\\n\'\n');
  const manifest = path.join(assets, 'manifest.json');
  write(manifest, [{ checker: 'unit-tests', kind: 'verifier', path: checker, digest: fileDigest(checker) }]);
  const limits = path.join(assets, 'limits.json');
  write(limits, { maxParallelTasks });
  const statePath = path.join(artifact, 'level-state.json');
  l1.init({ statePath, artifactRoot: artifact, resultPath: path.join(artifact, 'level-result.json'), fragmentsPath: path.join(artifact, 'verify'),
    verdictProofPath: path.join(artifact, 'verdict-pass.json'), tasksPath, sourcePath: root, gatePath,
    workflowRunId: 'run', levelRunId: 'run:L1:attempt-1', outerRound: 1,
    sourceIdentity: sourceIdentity(root).sourceIdentity, checkersManifestPath: manifest, resourceLimitsPath: limits });
  return { root, statePath };
}

// 诚实的 verifier：跑 verify、按 baseline 是否真红填归因、四项 checks 全 true。
function verifyAndReview(action) {
  gate.runEvidence(action.envelopePath, 'verify');
  const { semanticReviewPath } = gate.reviewTemplate(action.envelopePath);
  const review = read(semanticReviewPath);
  for (const key of Object.keys(review.checks)) review.checks[key] = true;
  const baselineRaw = path.join(action.artifactRoot, 'evidence/baseline/unit-tests.stdout.json');
  if (!read(baselineRaw).pass) { review.redFailureAttributedToTask = true; review.redEvidence = [baselineRaw]; }
  write(semanticReviewPath, review);
}

// 诚实的 development executor：先 baseline，再改码，再 green。
function develop(root, action, file) {
  gate.runEvidence(action.envelopePath, 'baseline');
  fs.writeFileSync(path.join(root, 'src', file), 'good');
  gate.runEvidence(action.envelopePath, 'green');
}

function finish(statePath, action) {
  verifyAndReview(action);
  const output = gate.finalize(action.envelopePath);
  l1.recordTask(statePath, output.resultPath);
  return output;
}

test('first round of a development task is issued as development and records redProof on PASS', (t) => {
  const { root, statePath } = fixture(t);
  const a = l1.next(statePath).tasks[0];
  assert.equal(a.verificationMode, 'development');
  develop(root, a, 'a');
  assert.equal(finish(statePath, a).verdictExitCode, 0);
  const task = read(statePath).tasks['TASK-001'];
  assert.equal(task.status, 'passed');
  assert.deepEqual(task.redProof, { runId: a.runId, round: 1, verificationMode: 'development', formalRedReproduced: true });
});

test('stale rerun after a sibling PASS is issued as revalidation and passes on a green baseline without RED', (t) => {
  const { root, statePath } = fixture(t);
  const a = l1.next(statePath).tasks[0]; develop(root, a, 'a'); finish(statePath, a);
  const b = l1.next(statePath).tasks[0]; develop(root, b, 'b'); finish(statePath, b);
  let state = read(statePath);
  assert.equal(state.tasks['TASK-001'].status, 'stale');
  assert.equal(state.tasks['TASK-001'].attempt, 2);
  assert.ok(state.tasks['TASK-001'].redProof, 'redProof survives stale invalidation');

  const rerun = l1.next(statePath).tasks[0];
  assert.equal(rerun.taskId, 'TASK-001');
  assert.equal(rerun.verificationMode, 'revalidation');
  const baseline = gate.runEvidence(rerun.envelopePath, 'baseline');
  assert.equal(baseline.allPassed, true, 'implementation is already in the tree');
  const output = finish(statePath, rerun);
  assert.equal(output.verdictExitCode, 0);
  assert.equal(read(output.semanticResultPath).formalRedReproduced, false);
  state = read(statePath);
  assert.equal(state.tasks['TASK-001'].status, 'passed');
  assert.equal(state.tasks['TASK-001'].redProof.runId, a.runId, 'original development proof is kept');
  assert.equal(l1.next(statePath).action, 'complete');
});

test('revalidation that finds a real regression fails without touching source, then round 2 is development with a genuine RED', (t) => {
  const { root, statePath } = fixture(t);
  const a = l1.next(statePath).tasks[0]; develop(root, a, 'a'); finish(statePath, a);
  const b = l1.next(statePath).tasks[0];
  // B 的实现顺手把 A 改坏了
  gate.runEvidence(b.envelopePath, 'baseline');
  fs.writeFileSync(path.join(root, 'src', 'b'), 'good');
  fs.writeFileSync(path.join(root, 'src', 'a'), 'broken by b');
  gate.runEvidence(b.envelopePath, 'green');
  finish(statePath, b);

  const rerun = l1.next(statePath).tasks[0];
  assert.equal(rerun.verificationMode, 'revalidation');
  assert.equal(gate.runEvidence(rerun.envelopePath, 'baseline').allPassed, false);
  gate.runEvidence(rerun.envelopePath, 'green');
  const failed = finish(statePath, rerun);
  assert.equal(failed.verdictExitCode, 1);
  assert.equal(read(failed.semanticResultPath).objectivePass, false);

  const round2 = l1.next(statePath).tasks[0];
  assert.equal(round2.round, 2);
  assert.equal(round2.verificationMode, 'development', 'a failed revalidation round hands the task back to development');
  develop(root, round2, 'a');
  const fixed = finish(statePath, round2);
  assert.equal(fixed.verdictExitCode, 0);
  assert.equal(read(fixed.semanticResultPath).formalRedReproduced, true);
  assert.equal(read(statePath).tasks['TASK-001'].status, 'passed');
});

test('RETRY after a semantic failure stays development: the next round must prove its own RED', (t) => {
  const { root, statePath } = fixture(t);
  const a = l1.next(statePath).tasks[0];
  develop(root, a, 'a');
  gate.runEvidence(a.envelopePath, 'verify');
  const { semanticReviewPath } = gate.reviewTemplate(a.envelopePath);
  const review = read(semanticReviewPath);
  for (const key of Object.keys(review.checks)) review.checks[key] = true;
  review.checks.taskIntentPreserved = false;
  review.findings = [{ level: 'L1', check: 'taskIntentPreserved', requirement: 'acceptance[0]', location: 'src/a:1', message: 'intent gap' }];
  review.redFailureAttributedToTask = true;
  review.redEvidence = [path.join(a.artifactRoot, 'evidence/baseline/unit-tests.stdout.json')];
  write(semanticReviewPath, review);
  const output = gate.finalize(a.envelopePath);
  assert.equal(output.verdictExitCode, 1);
  l1.recordTask(statePath, output.resultPath);
  assert.equal(read(statePath).tasks['TASK-001'].redProof, null);
  const round2 = l1.next(statePath).tasks[0];
  assert.equal(round2.round, 2);
  assert.equal(round2.verificationMode, 'development');
});

test('frozen revalidation task stays revalidation, and a forged action verificationMode is rejected', (t) => {
  const { statePath } = fixture(t, { frozenMode: { 'TASK-001': 'revalidation' } });
  const a = l1.next(statePath).tasks[0];
  assert.equal(a.verificationMode, 'revalidation');
  const forged = { ...a, verificationMode: 'development' };
  write(a.envelopePath, forged);
  assert.throws(() => gate.runEvidence(a.envelopePath, 'baseline'), /differs from the manager-issued action/);
  write(a.envelopePath, a);
  const state = read(statePath);
  state.tasks['TASK-001'].action.verificationMode = 'development';
  write(statePath, state);
  write(a.envelopePath, { ...a, verificationMode: 'development' });
  assert.throws(() => gate.runEvidence(a.envelopePath, 'baseline'), /frozen revalidation task/);
});

test('a state frozen before redProof existed still issues development actions', (t) => {
  const { statePath } = fixture(t);
  const state = read(statePath);
  for (const task of Object.values(state.tasks)) { delete task.redProof; delete task.frozenVerificationMode; }
  write(statePath, state);
  const a = l1.next(statePath).tasks[0];
  assert.equal(a.verificationMode, 'development');
});

test('task evidence binds only the task scope: a parallel sibling editing its own files does not break finalize or promotion', (t) => {
  // A、B 无依赖、同批并行（maxParallelTasks=2）。A 跑完 green 之后 B 改自己的文件，A 的 verify/finalize/record 都不受影响。
  const { root, statePath } = fixture(t, { maxParallelTasks: 2, independent: true });
  const batch = l1.next(statePath).tasks;
  assert.equal(batch.length, 2, 'both tasks are issued in one parallel batch');
  const [a, b] = batch;
  gate.runEvidence(a.envelopePath, 'baseline');
  gate.runEvidence(b.envelopePath, 'baseline');
  fs.writeFileSync(path.join(root, 'src', 'a'), 'good');
  gate.runEvidence(a.envelopePath, 'green');
  fs.writeFileSync(path.join(root, 'src', 'b'), 'good');   // B 的 executor 在 A 的 green 之后改码
  verifyAndReview(a);
  const outA = gate.finalize(a.envelopePath);
  assert.equal(outA.verdictExitCode, 0);
  fs.writeFileSync(path.join(root, 'src', 'b'), 'good\n');  // B 在 A record 之前又改了一次
  l1.recordTask(statePath, outA.resultPath);
  assert.equal(read(statePath).tasks['TASK-001'].status, 'passed');
  gate.runEvidence(b.envelopePath, 'green');
  verifyAndReview(b);
  const outB = gate.finalize(b.envelopePath);
  assert.equal(outB.verdictExitCode, 0);
  l1.recordTask(statePath, outB.resultPath);
  // B 记录时整树身份变了，A 仍会按既有 stale 机制重跑一次 revalidation；那是 manager 的语义，不是 gate 卡死
  const state = read(statePath);
  assert.equal(state.tasks['TASK-002'].status, 'passed');
  assert.ok(['passed', 'stale'].includes(state.tasks['TASK-001'].status));
  // 编辑 A 自己作用域内的文件仍然会被抓住
  const c = fixture(t);
  const x = l1.next(c.statePath).tasks[0]; develop(c.root, x, 'a'); verifyAndReview(x);
  const outX = gate.finalize(x.envelopePath);
  fs.writeFileSync(path.join(c.root, 'src', 'a'), 'edited after verify');
  assert.throws(() => l1.recordTask(c.statePath, outX.resultPath), /source changed after independent verification/);
});
