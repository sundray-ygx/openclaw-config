'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FIXTURE_TASKS = path.join(__dirname, 'fixtures', 'tasks.json');
const setup = require('../skills/cos-tdd-init/scripts/init_project');
const manager = require('../scripts/level_manager');

function tempDir() { return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-brief-e2e-'))); }
function read(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function hasSh() { return spawnSync('sh', ['-c', ':'], { encoding: 'utf8' }).status === 0; }
function write(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8'); }

function briefDoc(executionStatus, analysis, round = 1) {
  return {
    protocolVersion: '3.0', level: 'L2', runId: 'e2e:L2:attempt-1', round, taskType: 'testing',
    capability: 'team:run-tests', sourceIdentity: 'source:v1', executionStatus,
    summary: executionStatus === 'succeeded' ? { total: 3, passed: 3, failed: 0, skipped: 0 } : { total: 3, passed: 1, failed: 2, skipped: 0 },
    analysis: Array.isArray(analysis) ? analysis : [analysis],
    caseStatusPath: null, generatedAt: new Date().toISOString(),
  };
}

function materializeProject(project) {
  fs.copyFileSync(FIXTURE_TASKS, path.join(project, 'tasks.json'));
  fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ scripts: { 'test:unit': 'node -e "process.exit(0)"' } }, null, 2)}\n`);
  const plan = setup.buildPlan({ workflowRunId: 'e2e', project, levels: 'L2', tasks: path.join(project, 'tasks.json'), checkerCommands: [], skillOverrides: { 'test-L2': 'team:run-tests' } });
  const receipt = setup.applyPlan(plan, { confirm: plan.planDigest, force: false });
  const layout = manager.projectLayout(project, 'e2e');
  manager.initState({
    statePath: layout.statePath, configPath: receipt.config, tasksPath: receipt.tasks,
    projectRoot: project, pluginRoot: ROOT, workflowRunId: 'e2e', sourceIdentity: 'source:v1',
  });
  const action = manager.nextAction(layout.statePath);
  return { project, layout, statePath: layout.statePath, action, gateScript: receipt.generatedCheckers[0] };
}

function runGate(project, action, gateScript, briefPath) {
  const out = spawnSync('sh', [gateScript, project, path.join(action.artifactRoot, 'capability-result.json'), path.join(action.artifactRoot, 'execute-result.json'), briefPath], { encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  return JSON.parse(out.stdout);
}

function recordRound(statePath, action, verdictExitCode) {
  const state = read(statePath);
  const item = state.levels[action.level];
  const progress = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'level_state.js'), 'progress', action.envelopePath], { encoding: 'utf8' });
  const result = {
    workflowRunId: state.workflowRunId, level: action.level, runId: item.runId, round: item.round,
    verdictExitCode, sourceIdentity: state.sourceIdentity, identity: item.expectedIdentity,
    progressDigest: progress.status === 0 ? progress.stdout.trim() : `${action.level}:round-${item.round}`,
    fragmentsPath: action.fragmentsPath,
  };
  if (verdictExitCode === 0) result.verdictProofPath = action.verdictProofPath;
  write(action.resultPath, result);
  manager.recordResult(statePath, action.resultPath);
}

test('E2E: green L2 testing round drives the brief gate to a pev PASS', () => {
  if (!hasSh()) return;
  const { project, statePath, action, gateScript } = materializeProject(tempDir());
  assert.equal(action.level, 'L2');
  assert.equal(action.execute.taskType, 'testing');

  const briefPath = path.join(action.artifactRoot, 'execute-brief.json');
  write(briefPath, briefDoc('succeeded', '所有用例通过 (passed=3)'));

  // Evidence 用第 4 参跑 brief 型 functional-tests.sh，产物即本轮 fragment
  const gate = runGate(project, action, gateScript, briefPath);
  assert.equal(gate.pass, true);
  write(path.join(action.fragmentsPath, `round-${action.round}`, 'functional-tests.json'), { checker: 'functional-tests', pass: gate.pass, findings: gate.findings, briefPath, logPath: gate.logPath, runId: action.runId, round: action.round });

  const item = read(statePath).levels.L2;
  const init = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'level_state.js'), 'init', action.envelopePath], { encoding: 'utf8' });
  assert.equal(init.status, 0, init.stderr);
  const verdict = spawnSync(process.execPath, [path.join(ROOT, 'framework', 'bin', 'pev'), 'verdict',
    '--gate', item.paths.gate, '--fragments-dir', action.fragmentsPath,
    '--state', action.pevStatePath, '--proof-out', action.verdictProofPath], { encoding: 'utf8' });
  assert.equal(verdict.status, 0, verdict.stderr);

  recordRound(statePath, action, 0);
  const promoted = read(statePath);
  assert.equal(promoted.levels.L2.status, 'passed');
  assert.ok(['finally', 'complete'].includes(promoted.levels.L2.phase));
});

test('E2E: red testing then each RETRY is one coding+testing fix round that gates strictly without a brief', () => {
  if (!hasSh()) return;
  const { project, statePath, action, gateScript } = materializeProject(tempDir());
  assert.equal(action.execute.taskType, 'testing');

  // Round 1 = pure testing, red brief -> gate pass=false -> RETRY
  const redBrief = path.join(action.artifactRoot, 'execute-brief.json');
  write(redBrief, briefDoc('failed', '2/3 用例失败 (passed=1)'));
  const redGate = runGate(project, action, gateScript, redBrief);
  assert.equal(redGate.pass, false);
  write(path.join(action.fragmentsPath, `round-${action.round}`, 'functional-tests.json'), { checker: 'functional-tests', pass: redGate.pass, findings: redGate.findings, briefPath: redBrief, logPath: redGate.logPath, runId: action.runId, round: action.round });
  recordRound(statePath, action, 1);

  // Round 2 = coding+testing fix round (one round, not a standalone coding round). Without a dispatcher-derived
  // testing brief the strict gate fails -> RETRY; the next round is again a fix round (round +1 only).
  const fixRound = manager.nextAction(statePath);
  assert.equal(fixRound.action, 'run_level');
  assert.equal(fixRound.round, 2);
  assert.equal(fixRound.execute.taskType, 'testing', 'fix round still gates on its terminal testing step');
  assert.deepEqual(fixRound.execute.plan, [{ type: 'coding' }], 'RETRY bundles a coding pre-step into the same testing round');
  const missingGate = runGate(project, fixRound, gateScript, path.join(fixRound.artifactRoot, 'execute-brief.json'));
  assert.equal(missingGate.pass, false, 'fix round without a derived terminal-testing brief strictly fails');
  write(path.join(fixRound.fragmentsPath, `round-${fixRound.round}`, 'functional-tests.json'), { checker: 'functional-tests', pass: missingGate.pass, findings: missingGate.findings, briefPath: null, logPath: missingGate.logPath, runId: fixRound.runId, round: fixRound.round });
  recordRound(statePath, fixRound, 1);

  const round3 = manager.nextAction(statePath);
  assert.equal(round3.action, 'run_level');
  assert.equal(round3.round, 3);
  assert.deepEqual(round3.execute.plan, [{ type: 'coding' }], 'every subsequent RETRY is again one coding+testing fix round');
});
