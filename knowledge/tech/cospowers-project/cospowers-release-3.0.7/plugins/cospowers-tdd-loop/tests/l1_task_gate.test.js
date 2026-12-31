'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const l1 = require('../scripts/l1_task_manager');
const gate = require('../scripts/l1_task_gate');
const { fileDigest } = require('../scripts/level_manager');
const { sourceIdentity } = require('../skills/cos-code-review/scripts/source_identity');
const { validateTasks } = require('../scripts/validate_tasks');
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
function write(p, value) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(value, null, 2) + '\n'); }
// cppChecker：同 Level 第二个单测 checker（unit-tests-cpp，读 src/cpp 判红绿），模拟 C++ + Go 混合工程
function fixture(t, mode = 'revalidation', initial = 'good', scopeKind = 'scoped', noRun = false, extraChecker = false, scopedArgv = null, cppChecker = null) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'l1-task-gate-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'src/out'); fs.mkdirSync(path.dirname(source), { recursive: true }); fs.writeFileSync(source, initial);
  if (cppChecker) fs.writeFileSync(path.join(root, 'src/cpp'), cppChecker);
  const assets = path.join(root, '.cospowers'); const artifact = path.join(assets, 'output/run/L1/attempt-1/round-1');
  const tasks = path.join(assets, 'tasks.json'); const gatePath = path.join(assets, 'gate.json'); const checker = path.join(assets, 'unit-tests.sh');
  write(tasks, { protocolVersion: '3.0', immutable: true, tasks: [{ id: 'TASK-001', objective: 'verify output',
    ...(mode ? { verificationMode: mode } : {}), outputs: ['src/out'], writeScope: cppChecker ? ['src/out', 'src/cpp'] : ['src/out'], dependencies: [],
    l2Requirements: ['acceptance[1]'], acceptance: ['Current output equals good', 'L2 deployment and live API test must pass'] }] });
  write(gatePath, { required: ['unit-tests'], max_rounds: 3 });
  fs.writeFileSync(checker, '#!/bin/sh\nif [ "$(cat "$1/src/out")" = good ]; then p=true; else p=false; fi\nprintf \'{"checker":"unit-tests","pass":%s,"findings":[]}\\n\' "$p"\n');
  const manifest = path.join(assets, 'manifest.json'); write(manifest, [{ checker: 'unit-tests', kind: 'verifier', path: checker, digest: fileDigest(checker) }]);
  const doc = read(tasks);
  const scope = scopeKind === 'scoped' ? { kind: 'scoped', argv: scopedArgv || [process.execPath, '-e', "process.exit(require('fs').readFileSync('src/out','utf8') === 'good' ? 0 : 1)"], testPaths: ['src/out'] }
    : scopeKind === 'project' ? { kind: 'project', testPaths: [] } : { kind: 'none', reason: 'documentation only' };
  doc.testScopes = { checker: 'unit-tests', runner: 'custom', ...(cppChecker ? { checkers: ['unit-tests', 'unit-tests-cpp'] } : {}), tasks: { 'TASK-001': scope } };
  write(tasks, doc);
  if (cppChecker) {
    const cpp = path.join(assets, 'unit-tests-cpp.sh');
    fs.writeFileSync(cpp, '#!/bin/sh\nif [ "$(cat "$1/src/cpp")" = good ]; then p=true; else p=false; fi\nprintf \'{"checker":"unit-tests-cpp","pass":%s,"findings":[]}\\n\' "$p"\n');
    write(gatePath, { required: ['unit-tests', 'unit-tests-cpp'], max_rounds: 3 });
    write(manifest, [...read(manifest), { checker: 'unit-tests-cpp', kind: 'verifier', path: cpp, digest: fileDigest(cpp) }]);
  }
  if (extraChecker) {
    const other=path.join(assets,'other.sh');
    fs.writeFileSync(other, '#!/bin/sh\nprintf \'{"checker":"other","pass":false,"findings":[]}\\n\'\n');
    write(gatePath, { required: ['unit-tests','other'], max_rounds: 3 });
    write(manifest, [...read(manifest), {checker:'other',kind:'verifier',path:other,digest:fileDigest(other)}]);
  }
  const statePath = path.join(artifact, 'level-state.json');
  l1.init({ statePath, artifactRoot: artifact, resultPath: path.join(artifact, 'level-result.json'), fragmentsPath: path.join(artifact, 'verify'),
    verdictProofPath: path.join(artifact, 'verdict-pass.json'), tasksPath: tasks, sourcePath: root, gatePath,
    workflowRunId: 'run', levelRunId: 'run:L1:attempt-1', outerRound: 1,
    sourceIdentity: sourceIdentity(root).sourceIdentity, checkersManifestPath: manifest, noRun });
  const action = l1.next(statePath).tasks[0];
  return { root, source, statePath, action, checker, gatePath, tasks };
}
function review(f, attributed = false) {
  gate.runEvidence(f.action.envelopePath, 'verify');
  const { semanticReviewPath } = gate.reviewTemplate(f.action.envelopePath);
  const value = read(semanticReviewPath);
  for (const key of Object.keys(value.checks)) value.checks[key] = true;
  value.deferredL2 = ['acceptance[1]'];
  value.redFailureAttributedToTask = attributed;
  if (attributed) value.redEvidence = [path.join(f.action.artifactRoot, 'evidence/baseline/unit-tests.stdout.json')];
  write(semanticReviewPath, value);
  return semanticReviewPath;
}
function ready(f) { gate.runEvidence(f.action.envelopePath, 'baseline'); return review(f); }

test('unchanged frozen revalidation passes fresh baseline and independent evidence without RED; canonical whitespace is accepted', t => {
  const f = fixture(t); ready(f);
  assert.notEqual(fileDigest(f.gatePath), fileDigest(f.gatePath, true));
  fs.writeFileSync(f.gatePath, '{"max_rounds":3,"required":["unit-tests"]}');
  assert.doesNotThrow(() => gate.loadAction(f.action.envelopePath));
  const output = gate.finalize(f.action.envelopePath);
  assert.equal(output.verdictExitCode, 0);
  assert.equal(read(output.semanticResultPath).formalRedReproduced, false);
  assert.equal(fs.existsSync(path.join(f.root, 'L2')), false);
  l1.recordTask(f.statePath, output.resultPath);
  assert.equal(read(f.statePath).tasks['TASK-001'].status, 'passed');
});

test('scoped unit command printing more than 1 MiB still completes and keeps its full log', t => {
  // 大仓库单测 / 编译输出常超过 spawnSync 默认 maxBuffer（1 MiB），超了会被 ENOBUFS 杀掉，门禁报 checker command did not complete。
  const bytes = 2 * 1024 * 1024;
  const loud = [process.execPath, '-e', `process.stdout.write('o'.repeat(${bytes})); process.stderr.write('e'.repeat(${bytes}))`];
  const f = fixture(t, 'revalidation', 'good', 'scoped', false, false, loud);
  const result = gate.runEvidence(f.action.envelopePath, 'baseline');
  assert.equal(result.allPassed, true);
  assert.equal(fs.statSync(path.join(f.action.artifactRoot, 'evidence/baseline/unit-tests.log')).size, 2 * bytes);
});

test('development requires attributed real RED; agent classification and invalid mode cannot waive it', t => {
  const f = fixture(t, null); gate.runEvidence(f.action.envelopePath, 'baseline'); gate.runEvidence(f.action.envelopePath, 'green'); review(f);
  const output = gate.finalize(f.action.envelopePath);
  assert.equal(output.verdictExitCode, 1);
  assert.match(read(output.semanticResultPath).findings.join(' '), /real task-attributed RED/);
  assert.equal(fs.existsSync(f.action.verdictProofPath), false);
  const p = path.join(f.action.artifactRoot, 'semantic-review.json'); const r = read(p); r.verificationMode = 'revalidation'; write(p, r);
  assert.throws(() => gate.finalize(f.action.envelopePath), /cannot select/);
  const d = read(f.tasks); d.tasks[0].verificationMode = 'skip';
  assert.equal(validateTasks(d).valid, false);
});

test('real RED then code repair and independent GREEN pass, but un-attributed setup-style RED cannot', t => {
  const f = fixture(t, 'development', 'bad'); gate.runEvidence(f.action.envelopePath, 'baseline');
  fs.writeFileSync(f.source, 'good'); gate.runEvidence(f.action.envelopePath, 'green'); const p = review(f);
  assert.equal(gate.finalize(f.action.envelopePath).verdictExitCode, 1);
  assert.equal(read(path.join(f.action.artifactRoot, 'semantic-result.json')).formalRedReproduced, false);
  const r = read(p); r.redFailureAttributedToTask = true; r.redEvidence = [path.join(f.action.artifactRoot, 'evidence/baseline/unit-tests.stdout.json')]; write(p, r);
  assert.equal(gate.finalize(f.action.envelopePath).verdictExitCode, 0);
});

test('semantic failure remains blocking without rewriting unit PASS; missing or foreign review and false L2 deferral reject', t => {
  const f = fixture(t); const p = ready(f); const r = read(p);
  r.checks.l1RequirementsCovered = false;
  r.findings = [{ level: 'L1', check: 'l1RequirementsCovered', requirement: 'acceptance[0]', location: 'src/out:1', message: 'real business chain is mocked away' }]; write(p, r);
  assert.equal(gate.finalize(f.action.envelopePath).verdictExitCode, 1);
  assert.equal(read(path.join(f.action.fragmentsPath, 'round-1/unit-tests.json')).pass, true);
  r.checks.l1RequirementsCovered = true; r.findings = []; r.deferredL2 = ['acceptance[0]']; write(p, r);
  assert.throws(() => gate.finalize(f.action.envelopePath), /only explicitly L2/);
  r.deferredL2 = []; r.round = 9; write(p, r);
  assert.throws(() => gate.finalize(f.action.envelopePath), /identity mismatch/);
  fs.unlinkSync(p); assert.throws(() => gate.finalize(f.action.envelopePath), /ENOENT/);
});

test('raw checker failure blocks, both fragment polarity changes and archive tampering reject', t => {
  const f = fixture(t, 'development', 'bad'); gate.runEvidence(f.action.envelopePath, 'baseline'); gate.runEvidence(f.action.envelopePath, 'green'); review(f, true);
  assert.equal(gate.finalize(f.action.envelopePath).verdictExitCode, 1);
  const p = path.join(f.action.fragmentsPath, 'round-1/unit-tests.json'); const original = read(p);
  write(p, { ...original, pass: true }); assert.throws(() => gate.finalize(f.action.envelopePath), /differs from archived/);
  write(p, original);
  const raw = path.join(f.action.artifactRoot, 'evidence/verify/unit-tests.stdout.json'); write(raw, { checker: 'unit-tests', pass: true, findings: [] });
  assert.throws(() => gate.finalize(f.action.envelopePath), /raw checker evidence changed/);
  const g = fixture(t); ready(g); const gp = path.join(g.action.fragmentsPath, 'round-1/unit-tests.json'); write(gp, { ...read(gp), pass: false });
  assert.throws(() => gate.finalize(g.action.envelopePath), /differs from archived/);
});

test('manager refuses missing, stale, wrong-stage and invalid proofs and changed semantic evidence after finalize', t => {
  const f = fixture(t); const reviewPath = ready(f); const output = gate.finalize(f.action.envelopePath);
  const proof = read(f.action.verdictProofPath);
  for (const mutation of [p => { p.round++; }, p => { p.proof = 'forged'; }, p => {
    p.stage = 'tdd-L1'; p.proof = crypto.createHash('sha256').update(`${p.runId}|${p.stage}|${p.round}|${p.gateHash}`).digest('hex');
  }, p => {
    p.stage = 'tdd-L2'; p.proof = crypto.createHash('sha256').update(`${p.runId}|${p.stage}|${p.round}|${p.gateHash}`).digest('hex');
  }]) {
    const p = { ...proof }; mutation(p); write(f.action.verdictProofPath, p);
    assert.throws(() => l1.recordTask(f.statePath, output.resultPath), /proof/);
  }
  fs.unlinkSync(f.action.verdictProofPath); assert.throws(() => l1.recordTask(f.statePath, output.resultPath), /cannot read JSON/);
  write(f.action.verdictProofPath, proof);
  const r = read(reviewPath); r.taskDigest = 'wrong'; write(reviewPath, r);
  assert.throws(() => l1.recordTask(f.statePath, output.resultPath), /identity mismatch/);
});

test('frozen asset/action changes and source edits in revalidation do not silently self-heal', t => {
  const f = fixture(t); ready(f); fs.appendFileSync(f.checker, '\n# drift');
  assert.throws(() => gate.finalize(f.action.envelopePath), /checker identity|checker asset/);
  const g = fixture(t); ready(g); write(g.gatePath, { required: ['unit-tests'], max_rounds: 4 });
  assert.throws(() => gate.finalize(g.action.envelopePath), /identity mismatch/);
  const h = fixture(t); const a = read(h.action.envelopePath); a.noRun = true; write(h.action.envelopePath, a);
  assert.throws(() => gate.runEvidence(h.action.envelopePath, 'baseline'), /manager-issued/);
  const i = fixture(t); gate.runEvidence(i.action.envelopePath, 'baseline'); fs.writeFileSync(i.source, 'good\n'); review(i);
  assert.throws(() => gate.finalize(i.action.envelopePath), /GREEN\/source identity mismatch/);
});


test('RED must precede GREEN; explicit L2 requirements cannot be recast as L1 failures', t => {
  const f = fixture(t, 'development');
  assert.throws(() => gate.runEvidence(f.action.envelopePath, 'green'), /ENOENT|execution order/);
  const g = fixture(t); const p = ready(g); const r = read(p);
  r.checks.l1RequirementsCovered = false;
  r.findings = [{ level: 'L1', check: 'l1RequirementsCovered', requirement: 'acceptance[1]', location: 'L2/result.json', message: 'L2 has not run' }];
  write(p, r); assert.throws(() => gate.finalize(g.action.envelopePath), /frozen L1 requirement/);
});

test('promotion rechecks current source and cannot consume pre-edit evidence', t => {
  const f = fixture(t); ready(f); const output = gate.finalize(f.action.envelopePath);
  fs.writeFileSync(f.source, 'broken after verification');
  assert.throws(() => l1.recordTask(f.statePath, output.resultPath), /source changed after/);
});

test('promotion rejects replaced logs or removed log-manifest entries after finalization', t => {
  for (const removeManifest of [false, true]) {
    const f = fixture(t); ready(f); const output = gate.finalize(f.action.envelopePath);
    const p = path.join(f.action.artifactRoot, 'evidence/verify/receipt.json'); const r = read(p);
    const log = r.entries[0].artifacts[0].path;
    if (removeManifest) { r.entries[0].artifacts = []; write(p, r); fs.unlinkSync(log); }
    else fs.writeFileSync(log, 'replaced evidence');
    assert.throws(() => l1.recordTask(f.statePath, output.resultPath), /archived.*(changed|missing)/);
  }
});


test('project scope uses frozen checker JSON and permits un-attributed project RED', t => {
  const f = fixture(t, 'development', 'bad', 'project');
  gate.runEvidence(f.action.envelopePath, 'baseline');
  fs.writeFileSync(f.source, 'good');
  gate.runEvidence(f.action.envelopePath, 'green'); review(f, false);
  const result = gate.finalize(f.action.envelopePath);
  assert.equal(result.verdictExitCode, 0);
  assert.equal(read(result.semanticResultPath).formalRedReproduced, false);
});
test('none scope emits declared evidence, no real RED requirement, but semantic failures still block', t => {
  const f = fixture(t, 'development', 'bad', 'none');
  gate.runEvidence(f.action.envelopePath, 'baseline');
  gate.runEvidence(f.action.envelopePath, 'green'); const p = review(f);
  const raw = read(path.join(f.action.artifactRoot, 'evidence/verify/unit-tests.stdout.json'));
  assert.equal(raw.pass, true); assert.match(raw.findings[0], /documentation only/);
  assert.equal(gate.finalize(f.action.envelopePath).verdictExitCode, 0);
  const r = read(p); r.checks.outputsPresent = false;
  r.findings = [{level:'L1',check:'outputsPresent',requirement:'outputs[0]',location:'src/out',message:'missing required output'}]; write(p,r);
  assert.equal(gate.finalize(f.action.envelopePath).verdictExitCode, 1);
});
test('noRun preserves declared mode and never executes failing scoped command', t => {
  const f = fixture(t, 'development', 'bad', 'scoped', true);
  gate.runEvidence(f.action.envelopePath, 'baseline'); gate.runEvidence(f.action.envelopePath, 'green'); review(f);
  assert.equal(gate.finalize(f.action.envelopePath).verdictExitCode, 0);
  const r = read(path.join(f.action.artifactRoot, 'evidence/verify/receipt.json'));
  assert.equal(r.executed, false); assert.equal(r.noRun, true);
});
test('rewriting issued scope even in state cannot bypass frozen scope', t => {
  const f = fixture(t);
  const a=read(f.action.envelopePath); a.testScope.argv=[process.execPath,'-e','process.exit(0)'];
  const state=read(f.statePath); state.tasks[a.taskId].action=a; write(f.statePath,state); write(f.action.envelopePath,a);
  assert.throws(()=>gate.runEvidence(f.action.envelopePath,'baseline'), /testScope differs/);
});

test('none unit scope never skips other required checkers', t => {
  const f=fixture(t,'development','good','none',false,true);
  gate.runEvidence(f.action.envelopePath,'baseline'); gate.runEvidence(f.action.envelopePath,'green');review(f);
  const root=path.join(f.action.artifactRoot,'evidence/verify');
  assert.equal(read(path.join(root,'unit-tests.stdout.json')).pass,true);
  assert.equal(read(path.join(root,'other.stdout.json')).pass,false);
  assert.equal(gate.finalize(f.action.envelopePath).verdictExitCode,1);
});
test('non-unit failure cannot stand in for scoped unit RED', t => {
  const f=fixture(t,'development','good','scoped',false,true);
  gate.runEvidence(f.action.envelopePath,'baseline'); gate.runEvidence(f.action.envelopePath,'green');review(f,true);
  assert.equal(gate.evaluate(f.action.envelopePath).formalRedReproduced,false);
  assert.match(gate.evaluate(f.action.envelopePath).findings.join(' '), /real task-attributed RED/);
});
test('with two unit checkers a RED on the second one (C++) satisfies development and both must be GREEN', t => {
  const f = fixture(t, 'development', 'good', 'project', false, false, null, 'bad');
  gate.runEvidence(f.action.envelopePath, 'baseline');
  const baseline = path.join(f.action.artifactRoot, 'evidence/baseline');
  assert.equal(read(path.join(baseline, 'unit-tests.stdout.json')).pass, true);
  assert.equal(read(path.join(baseline, 'unit-tests-cpp.stdout.json')).pass, false, 'each checker keeps its own fragment');
  fs.writeFileSync(path.join(f.root, 'src/cpp'), 'good');
  gate.runEvidence(f.action.envelopePath, 'green'); review(f);
  assert.equal(gate.finalize(f.action.envelopePath).verdictExitCode, 0, 'C++ RED counts as the project-level RED');
  // 两边都绿才算过：Go 侧红就挡住
  const g = fixture(t, 'development', 'bad', 'project', false, false, null, 'good');
  gate.runEvidence(g.action.envelopePath, 'baseline'); gate.runEvidence(g.action.envelopePath, 'green'); review(g);
  assert.equal(gate.finalize(g.action.envelopePath).verdictExitCode, 1);
  // 冻结的 checkers 里有 gate 没要求的名字：拒绝
  const h = fixture(t, 'development', 'good', 'project', false, false, null, 'good');
  write(h.gatePath, { required: ['unit-tests'], max_rounds: 3 });
  assert.throws(() => gate.loadAction(h.action.envelopePath), /frozen gate\/checker identity mismatch|not required by gate/);
});

test('project scope still requires actual project RED in development', t => {
  const f=fixture(t,'development','good','project');
  gate.runEvidence(f.action.envelopePath,'baseline'); gate.runEvidence(f.action.envelopePath,'green'); review(f);
  assert.equal(gate.finalize(f.action.envelopePath).verdictExitCode,1);
  assert.match(gate.evaluate(f.action.envelopePath).findings.join(' '),/real project-level RED/);
});
