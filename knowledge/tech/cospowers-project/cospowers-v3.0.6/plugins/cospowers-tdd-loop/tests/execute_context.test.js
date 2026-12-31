'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const { validateExecuteContext } = require('../scripts/validate_execute_context');
const { validateTestExecutionResult } = require('../scripts/validate_test_execution_result');
const { validateCodingExecutionResult } = require('../scripts/validate_coding_execution_result');
const { validateExecuteResult } = require('../scripts/validate_execute_result');
const { projectLayout } = require('../scripts/tdd_paths');

function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`);
}

function projectFixture() {
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-execute-context-')));
  const cospowers = path.join(project, '.cospowers');
  const layout = projectLayout(project, 'workflow');
  const config = layout.configPath;
  const tasks = layout.tasksPath;
  const testConfig = layout.autoTestConfigPath;
  write(config, { protocolVersion: '3.0' });
  write(tasks, { protocolVersion: '3.0', immutable: true, tasks: [] });
  write(testConfig, 'framework: rf\n');
  write(layout.initReceiptPath, {
    status: 'initialized', projectRoot: project, config, tasks, testConfig, requiresTasks: false,
  });
  return { project, cospowers, tasks, testConfig };
}

function base(taskType, capability) {
  const fixture = projectFixture();
  const { project, cospowers } = fixture;
  const artifactRoot = path.join(projectLayout(project, 'workflow').runRoot, 'L2', 'attempt-1', 'round-1');
  const context = {
    protocolVersion: '3.0', workflowRunId: 'workflow', runId: 'workflow:L2:attempt-1', round: 1, level: 'L2',
    taskType, capability, artifactRoot, resultPath: path.join(artifactRoot, 'execute-result.json'),
    capabilityResultPath: path.join(artifactRoot, 'capability-result.json'),
    sourceIdentity: 'source:v1', inputs: { tasks: fixture.tasks, source: project },
  };
  if (taskType === 'testing') {
    context.framework = 'rf';
    context.skills = ['cospowers-tdd-loop:auto-test'];
    context.capabilitiesRoot = path.join(artifactRoot, 'capabilities');
    context.inputs.testConfig = fixture.testConfig;
  }
  return context;
}

function codingContext() {
  const context = base('coding', 'cos-tdd-coding');
  context.inputs.gate = path.join(projectLayout(context.inputs.source).gatesRoot, 'L2', 'gate.json');
  context.inputs.identity = path.join(context.artifactRoot, 'identity.json');
  return context;
}

function binding(context) {
  const contextPath = path.join(context.artifactRoot, 'execute-context.json');
  const envelopePath = path.join(context.artifactRoot, 'execute', 'envelope.json');
  const levelActionPath = path.join(context.artifactRoot, 'run-level-action.json');
  const identity = { tasksDigest: 'sha256:tasks', gateDigest: 'sha256:gate', checkerDigest: 'sha256:checkers' };
  if (context.taskType === 'coding') write(context.inputs.identity, identity);
  const levelAction = {
    action: 'run_level', runId: context.runId, round: context.round, level: context.level,
    artifactRoot: context.artifactRoot, envelopePath: levelActionPath,
    sourceIdentity: context.sourceIdentity,
    paths: { gate: context.inputs.gate }, identity,
    inputs: {
      tasks: context.inputs.tasks, source: context.inputs.source,
      ...Object.fromEntries(['previousFragments', 'previousAnalysis']
        .filter((key) => context.inputs[key] !== undefined).map((key) => [key, context.inputs[key]])),
    },
    execute: {
      taskType: context.taskType,
      ...(context.taskType === 'testing'
        ? { skills: context.skills, framework: context.framework, testConfig: context.inputs.testConfig }
        : {}),
    },
  };
  return {
    contextPath, envelopePath, levelActionPath, levelAction,
    envelope: {
      protocolVersion: '3.0', stage: 'tdd-L2', phase: 'execute', runId: context.runId,
      attempt: 1, round: context.round, artifactRoot: context.artifactRoot,
      inputs: { executeContext: contextPath, levelAction: levelActionPath },
      checkpointPath: path.join(context.artifactRoot, 'execute', 'checkpoint.json'),
      resultPath: path.join(context.artifactRoot, 'execute', 'result.json'),
    },
  };
}

test('dynamic Execute context accepts the configured testing skills and built-in coding capability', () => {
  const coding = codingContext();
  assert.equal(validateExecuteContext(coding).valid, true);

  const testing = base('testing', 'auto-test');
  testing.inputs.previousFragments = path.join(testing.artifactRoot, 'previous-fragments');
  testing.inputs.previousAnalysis = path.join(testing.artifactRoot, 'post-analysis.md');
  assert.equal(validateExecuteContext(testing).valid, true);

  const arbitrary = { ...testing, capability: 'team:arbitrary-skill', skills: ['team:arbitrary-skill'] };
  assert.equal(validateExecuteContext(arbitrary).valid, true);
  assert.match(validateExecuteContext({ ...testing, capability: 'not a skill name' }).errors.join(' '), /capability must be a valid skill name/);
  assert.match(validateExecuteContext({ ...testing, skills: [] }).errors.join(' '), /non-empty skills array/);
  assert.match(validateExecuteContext({ ...coding, capability: 'auto-test' }).errors.join(' '), /must use built-in capability cos-tdd-coding/);
});

test('dynamic Execute context rejects malformed or incomplete injected context', () => {
  const missingCodingIdentity = base('coding', 'cos-tdd-coding');
  assert.match(validateExecuteContext(missingCodingIdentity).errors.join(' '), /inputs.gate.*inputs.identity/);
  const codingWithTestConfig = codingContext();
  codingWithTestConfig.inputs.testConfig = projectLayout(codingWithTestConfig.inputs.source).autoTestConfigPath;
  assert.match(validateExecuteContext(codingWithTestConfig).errors.join(' '), /coding context cannot declare inputs.testConfig/);
  const wrongCodingTasks = codingContext();
  wrongCodingTasks.inputs.tasks = path.join(wrongCodingTasks.inputs.source, '.cospowers', 'other-tasks.json');
  assert.match(validateExecuteContext(wrongCodingTasks).errors.join(' '), /cos-tdd-init receipt/);
  const unknown = { ...base('testing', 'auto-test'), injectedSkill: 'team:unsafe' };
  assert.match(validateExecuteContext(unknown).errors.join(' '), /unknown keys/);
  const injectedInput = base('testing', 'auto-test');
  injectedInput.inputs.skillPath = '/tmp/team-unsafe';
  assert.match(validateExecuteContext(injectedInput).errors.join(' '), /inputs contains unknown keys/);
  for (const name of ['execute-context', 'execute-result', 'coding-execution-result', 'test-execution-result', 'post-result']) {
    const body = fs.readFileSync(path.join(ROOT, 'schemas', `${name}.schema.json`), 'utf8');
    assert.doesNotThrow(() => JSON.parse(body), `${name} schema must be valid JSON`);
  }
  const contextSchema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas', 'execute-context.schema.json'), 'utf8'));
  assert.deepEqual(contextSchema.allOf[0].then.properties.inputs.not, { required: ['testConfig'] });
  assert.deepEqual(contextSchema.properties.framework.enum, ['mcp', 'rf', 'claw']);
});

test('testing context is fixed to canonical result paths and keeps framework/testConfig optional', () => {
  const testing = base('testing', 'auto-test');
  assert.equal(validateExecuteContext(testing).valid, true);
  const outsideStage = path.join(testing.inputs.source, '.cospowers', 'other-output', 'round-1');
  assert.match(validateExecuteContext({
    ...testing, artifactRoot: outsideStage,
    resultPath: path.join(outsideStage, 'execute-result.json'),
    capabilityResultPath: path.join(outsideStage, 'capability-result.json'),
  }).errors.join(' '), /6-tdd-loop[\\/]output/);
  assert.match(validateExecuteContext({ ...testing, level: 'L5' }).errors.join(' '), /level must be/);
  assert.equal(validateExecuteContext({ ...testing, framework: undefined }).valid, true);
  assert.match(validateExecuteContext({ ...testing, framework: 'auto' }).errors.join(' '), /framework must be mcp, rf or claw when present/);
  const withoutTestConfig = { ...testing, inputs: { ...testing.inputs } };
  delete withoutTestConfig.inputs.testConfig;
  assert.equal(validateExecuteContext(withoutTestConfig).valid, true);
  const wrongTasks = { ...testing, inputs: { ...testing.inputs, tasks: path.join(testing.inputs.source, '.cospowers', 'other-tasks.json') } };
  assert.match(validateExecuteContext(wrongTasks).errors.join(' '), /cos-tdd-init receipt/);
  assert.match(validateExecuteContext({ ...testing, resultPath: path.join(testing.artifactRoot, 'other-result.json') }).errors.join(' '), /artifactRoot\/execute-result.json/);
  assert.match(validateExecuteContext({ ...testing, capabilityResultPath: path.join(testing.artifactRoot, 'nested', 'capability-result.json') }).errors.join(' '), /artifactRoot\/capability-result.json/);
});

test('Execute context file is bound to its dispatcher envelope', () => {
  const context = codingContext();
  context.inputs.previousFragments = path.join(context.artifactRoot, 'previous-fragments');
  context.inputs.previousAnalysis = path.join(context.artifactRoot, 'post-analysis.md');
  const linked = binding(context);
  assert.equal(validateExecuteContext(context, linked).valid, true);
  assert.match(validateExecuteContext(context, {
    ...linked, envelope: { ...linked.envelope, runId: 'another-workflow' },
  }).errors.join(' '), /envelope runId must match/);
  assert.match(validateExecuteContext(context, {
    ...linked, levelAction: { ...linked.levelAction, round: 2 },
  }).errors.join(' '), /Level action round must match/);
  assert.match(validateExecuteContext(context, {
    ...linked, levelAction: { ...linked.levelAction, level: 'L1' },
  }).errors.join(' '), /Level action level must match/);
  assert.match(validateExecuteContext(context, {
    ...linked, contextPath: path.join(context.inputs.source, '.cospowers', 'copied-context.json'),
  }).errors.join(' '), /artifactRoot\/execute-context.json/);
  assert.match(validateExecuteContext(context, {
    ...linked, envelopePath: path.join(context.inputs.source, 'outside-envelope.json'),
  }).errors.join(' '), /envelope path must stay inside artifactRoot/);
  assert.match(validateExecuteContext({
    ...context, inputs: { ...context.inputs, gate: path.join(context.inputs.source, '.cospowers', 'other-gate.json') },
  }, linked).errors.join(' '), /Level action gate must match/);
  assert.match(validateExecuteContext({
    ...context, inputs: { ...context.inputs, identity: path.join(context.artifactRoot, 'other-identity.json') },
  }, linked).errors.join(' '), /artifactRoot\/identity.json/);
  write(context.inputs.identity, { ...linked.levelAction.identity, gateDigest: 'sha256:other-gate' });
  assert.match(validateExecuteContext(context, linked).errors.join(' '), /identity must match the Level action identity/);
  write(context.inputs.identity, linked.levelAction.identity);
  for (const key of ['previousFragments', 'previousAnalysis']) {
    assert.match(validateExecuteContext(context, {
      ...linked,
      levelAction: {
        ...linked.levelAction,
        inputs: { ...linked.levelAction.inputs, [key]: path.join(context.artifactRoot, `other-${key}`) },
      },
    }).errors.join(' '), new RegExp(`${key} must match`));
  }
});

test('auto-test skill is a single-run test executor without repair or verdict orchestration', () => {
  const body = fs.readFileSync(path.join(ROOT, 'skills', 'auto-test', 'SKILL.md'), 'utf8');
  assert.doesNotMatch(body, /generate_dashboard\.js|update_round_stats\.js/);
  assert.match(body, /只执行测试/);
  assert.match(body, /测试失败是有效执行结果/);
  assert.match(body, /禁止调用任何代码修复能力/);
  assert.match(body, /validate_test_execution_result\.js <context\.capabilityResultPath> <execute-context\.json>/);
  assert.ok(body.split('\n').length < 120, 'auto-test should remain a concise execution-only skill');
});

test('coding capability binds its checkpoint and validator to the Execute context', () => {
  const body = fs.readFileSync(path.join(ROOT, 'skills', 'cos-tdd-coding', 'SKILL.md'), 'utf8');
  assert.match(body, /<context\.artifactRoot>\/checkpoint\.json/);
  assert.match(body, /validate_coding_execution_result\.js <context\.capabilityResultPath> <execute-context\.json>/);
  assert.match(body, /--state <action\.pevStatePath>/);
});

test('Execute dispatcher preserves isolation and never runs a capability in its own agent', () => {
  const body = fs.readFileSync(path.join(ROOT, 'skills', 'execute-tdd-loop', 'SKILL.md'), 'utf8');
  assert.match(body, /spawn 全新独立 agent 并加载 skill:`cos-tdd-coding`/);
  assert.match(body, /加载 `skill:<testingContext\.skills\[i\]>`/);
  assert.match(body, /checkpoint/);
  assert.match(body, /check-complete/);
  assert.match(body, /add-coverage/);
  assert.match(body, /add-coverage execute_context <execute-context\.json>/);
  assert.match(body, /validate_execute_context\.js <execute-context\.json> <task-envelope\.json>/);
  assert.match(body, /validate_execute_result\.js <context\.resultPath> <原 round execute-context\.json>/);
});

test('top-level and Level controllers preserve subagent boundaries', () => {
  const top = fs.readFileSync(path.join(ROOT, 'skills', 'cos-tdd-development', 'SKILL.md'), 'utf8');
  const level = fs.readFileSync(path.join(ROOT, 'skills', 'tdd-loop', 'SKILL.md'), 'utf8');
  assert.match(top, /加载 skill:`<action\.skill>`/);
  assert.match(top, /加载 skill `cospowers-tdd-loop:cos-tdd-coding`/);
  assert.match(top, /加载 skill `cospowers-tdd-loop:tdd-loop`/);
  assert.match(top, /禁止查找同名 agent/);
  assert.match(level, /spawn 独立 agent 并加载 skill:`execute-tdd-loop`/);
  assert.match(level, /spawn 独立、源码只读的 agent 并加载 skill:`verify-tdd-loop`/);
  assert.match(level, /Execute、Evidence 派发均使用 `Agent\(subagent_type="general-purpose", run_in_background=false\)`/);
  assert.match(level, /`run_in_background=false` 为必填参数，不得省略/);
  assert.match(level, /阻塞等待对应子 agent 完成后，才校验其结果并进入下一步/);
});

test('top-level controller bootstraps missing cos-tdd-init before creating workflow state', () => {
  const top = fs.readFileSync(path.join(ROOT, 'skills', 'cos-tdd-development', 'SKILL.md'), 'utf8');
  assert.match(top, /先检查 `<stageRoot>\/output\/<encoded-workflowRunId>\/init-result\.json`/);
  assert.match(top, /立即加载并执行 `skill:cos-tdd-init`/);
  assert.match(top, /plan -> 确认 -> apply -> 缺失参数补齐 -> doctor/);
  assert.match(top, /每次都运行 `node \$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/doctor\.js/);
  assert.match(top, /不得复用 `<stageRoot>\/input\/<encoded-workflowRunId>\/tasks\.json` 当作上游输入/);
  assert.match(top, /不得创建 state 或继续调度/);
});

test('L1 task agents load explicit prompt files instead of inferred agent names', () => {
  const body = fs.readFileSync(path.join(ROOT, 'skills', 'cos-tdd-coding', 'SKILL.md'), 'utf8');
  assert.match(body, /加载 prompt 文件：`agents\/l1-task-executor\.md`/);
  assert.match(body, /加载 prompt 文件：`agents\/l1-task-verifier\.md`/);
  for (const prompt of ['l1-task-executor.md', 'l1-task-verifier.md']) {
    assert.ok(fs.existsSync(path.join(ROOT, 'skills', 'cos-tdd-coding', 'agents', prompt)), `${prompt} must exist`);
  }
});

test('other subagent instructions distinguish Skill loading from prompt-file loading', () => {
  const legacy = fs.readFileSync(path.join(ROOT, 'skills', 'pev-tdd-loop', 'SKILL.md'), 'utf8');
  assert.match(legacy, /plan→skill:`plan-tdd-loop`/);
  assert.match(legacy, /execute→skill:`execute-tdd-loop`/);
  assert.match(legacy, /verify→skill:`verify-tdd-loop`/);

  const rf = fs.readFileSync(path.join(ROOT, 'skills', 'auto-test-rf', 'SKILL.md'), 'utf8');
  assert.match(rf, /加载 prompt 文件：`agents\/polling-waiter\.md`/);
});

test('auto-test engines stop after test evidence and do not build dashboards', () => {
  for (const engine of ['auto-test-mcp', 'auto-test-rf', 'auto-test-claw']) {
    const body = fs.readFileSync(path.join(ROOT, 'skills', engine, 'SKILL.md'), 'utf8');
    assert.doesNotMatch(body, /dashboard_data|gen_dashboard/i, `${engine} must not build dashboards`);
    assert.match(body, /Checker/, `${engine} should expose evidence to Checker`);
    assert.match(body, /cos-tdd-init.*receipt/, `${engine} must use the initialized project config in PEV mode`);
    assert.match(body, /context\.artifactRoot/, `${engine} must keep PEV artifacts in the action root`);
  }
});

test('test execution result distinguishes executed failures from technical failure', () => {
  const context = base('testing', 'auto-test');
  const executed = {
    protocolVersion: '3.0', runId: context.runId, round: context.round, taskType: 'testing', capability: 'auto-test',
    status: 'completed', framework: 'rf', summary: { total: 3, passed: 2, failed: 1, skipped: 0 },
    sourceIdentity: context.sourceIdentity,
    artifacts: { caseStatus: path.join(context.artifactRoot, 'case_status.json'), rawReport: path.join(context.artifactRoot, 'output.xml') },
  };
  write(executed.artifacts.caseStatus, { total: 3 });
  write(executed.artifacts.rawReport, '<testsuite/>');
  assert.equal(validateTestExecutionResult(executed, context, context.capabilityResultPath).valid, true);
  assert.equal(validateTestExecutionResult({ ...executed, summary: { total: 3, passed: 3, failed: 1, skipped: 0 } }, context, context.capabilityResultPath).valid, false);
  assert.equal(validateTestExecutionResult({ ...executed, status: 'technical_failed', artifacts: {} }, context, context.capabilityResultPath).valid, true);
  assert.match(validateTestExecutionResult({
    ...executed, artifacts: { caseStatus: path.join(context.artifactRoot, 'missing-case-status.json') },
  }, context, context.capabilityResultPath).errors.join(' '), /does not exist/);
  assert.match(validateTestExecutionResult({ ...executed, artifacts: { caseStatus: path.join(context.inputs.source, 'outside.json') } }, context, context.capabilityResultPath).errors.join(' '), /must stay inside artifactRoot/);
  assert.match(validateTestExecutionResult({ ...executed, sourceIdentity: 'source:other' }, context, context.capabilityResultPath).errors.join(' '), /must match context.sourceIdentity/);
});

test('coding and generic Execute receipts remain small and preserve source identity rules', () => {
  const context = codingContext();
  const coding = {
    protocolVersion: '3.0', runId: context.runId, round: context.round, taskType: 'coding', capability: 'cos-tdd-coding',
    status: 'completed', sourceIdentityBefore: 'source:v1', sourceIdentityAfter: 'source:v2',
    artifacts: { report: path.join(context.artifactRoot, 'coding-report.md'), changedFiles: path.join(context.artifactRoot, 'changed-files.json') },
  };
  write(coding.artifacts.report, 'coding completed\n');
  write(coding.artifacts.changedFiles, []);
  assert.equal(validateCodingExecutionResult(coding, context, context.capabilityResultPath).valid, true);
  assert.match(validateCodingExecutionResult({ ...coding, artifacts: { report: path.join(context.inputs.source, 'outside.md') } }, context, context.capabilityResultPath).errors.join(' '), /must stay inside artifactRoot/);
  const receipt = {
    protocolVersion: '3.0', runId: context.runId, round: context.round, taskType: 'coding', capability: 'cos-tdd-coding',
    status: 'completed', sourceIdentityBefore: 'source:v1', sourceIdentityAfter: 'source:v2',
    capabilityResultPath: context.capabilityResultPath,
  };
  write(context.capabilityResultPath, coding);
  assert.equal(validateExecuteResult(receipt, context, context.resultPath).valid, true);
  assert.equal(validateExecuteResult({ ...receipt, taskType: 'testing', capability: 'auto-test' }, context, context.resultPath).valid, false);
  assert.match(validateExecuteResult(receipt, context, path.join(context.artifactRoot, 'other-receipt.json')).errors.join(' '), /must equal context.resultPath/);
  assert.match(validateExecuteResult({ ...receipt, capabilityResultPath: path.join(context.inputs.source, 'outside.json') }, context, context.resultPath).errors.join(' '), /must match context.capabilityResultPath/);
});

function repairFixture() {
  const { repairContexts } = require('../scripts/validate_execute_result');
  const { sourceIdentity } = require('../skills/cos-code-review/scripts/source_identity');
  const context = base('testing', 'cospowers-tdd-loop:auto-test');
  context.round = 2;
  context.artifactRoot = context.artifactRoot.replace('round-1', 'round-2');
  context.resultPath = path.join(context.artifactRoot, 'execute-result.json');
  context.capabilityResultPath = path.join(context.artifactRoot, 'capability-result.json');
  context.capabilitiesRoot = path.join(context.artifactRoot, 'capabilities');
  const sourceFile = path.join(context.inputs.source, 'feature.js');
  write(sourceFile, 'module.exports = () => false;\n');
  context.sourceIdentity = sourceIdentity(context.inputs.source).sourceIdentity;
  const linked = binding(context);
  linked.levelAction.execute.plan = [{ type: 'coding' }];
  linked.levelAction.paths.gate = path.join(projectLayout(context.inputs.source).gatesRoot, 'L2', 'gate.json');
  write(linked.levelActionPath, linked.levelAction);
  write(sourceFile, 'module.exports = () => true;\n');
  const after = sourceIdentity(context.inputs.source).sourceIdentity;
  const derived = repairContexts(context, linked.levelAction, after);
  for (const step of Object.values(derived)) write(path.join(step.artifactRoot, 'execute-context.json'), step);
  write(derived.coding.inputs.identity, linked.levelAction.identity);
  const coding = {
    protocolVersion: '3.0', runId: context.runId, round: 2, taskType: 'coding', capability: 'cos-tdd-coding',
    status: 'completed', sourceIdentityBefore: context.sourceIdentity, sourceIdentityAfter: after,
    artifacts: { report: path.join(derived.coding.artifactRoot, 'report.md') },
  };
  write(coding.artifacts.report, 'Changed feature.js after the failing test.\n');
  write(derived.coding.capabilityResultPath, coding);
  const testing = {
    protocolVersion: '3.0', runId: context.runId, round: 2, taskType: 'testing', capability: context.skills[0],
    status: 'completed', framework: context.framework, sourceIdentity: after,
    summary: { total: 1, passed: 1, failed: 0, skipped: 0 },
    artifacts: { caseStatus: path.join(derived.testing.artifactRoot, 'case_status.json') },
  };
  const testPath = path.join(derived.testing.capabilitiesRoot, 'capability-result-1.json');
  write(testing.artifacts.caseStatus, { total: 1, passed: 1 });
  write(testPath, testing);
  write(context.capabilityResultPath, testing);
  const result = {
    protocolVersion: '3.0', runId: context.runId, round: 2, taskType: 'testing', capability: context.capability,
    status: 'completed', sourceIdentityBefore: context.sourceIdentity, sourceIdentityAfter: after,
    capabilityResultPath: context.capabilityResultPath, capabilityResults: [derived.coding.capabilityResultPath, testPath],
  };
  return { context, linked, derived, coding, testing, testPath, sourceFile, result };
}

test('L2 repair round accepts the real source transition proven by its action, coding and terminal testing', () => {
  const fixture = repairFixture();
  const checked = validateExecuteResult(fixture.result, fixture.context, fixture.context.resultPath);
  assert.equal(checked.valid, true, checked.errors.join('\n'));
  assert.notEqual(fixture.result.sourceIdentityBefore, fixture.result.sourceIdentityAfter);
});

test('pure testing, a missing coding plan, or missing coding evidence cannot authorize source changes', () => {
  for (const mutate of [
    (f) => { delete f.linked.levelAction.execute.plan; write(f.linked.levelActionPath, f.linked.levelAction); },
    (f) => fs.unlinkSync(f.derived.coding.capabilityResultPath),
    (f) => { f.coding.status = 'technical_failed'; write(f.derived.coding.capabilityResultPath, f.coding); },
    (f) => { f.result.capabilityResults = [f.testPath]; },
    (f) => { f.context.round = 1; f.result.round = 1; },
  ]) {
    const fixture = repairFixture();
    mutate(fixture);
    assert.equal(validateExecuteResult(fixture.result, fixture.context, fixture.context.resultPath).valid, false);
  }
});

test('repair receipts reject stale coding, old-source testing, foreign rounds and changes after testing', () => {
  for (const mutate of [
    (f) => { f.coding.sourceIdentityAfter = f.context.sourceIdentity; write(f.derived.coding.capabilityResultPath, f.coding); },
    (f) => { f.testing.sourceIdentity = f.context.sourceIdentity; write(f.testPath, f.testing); },
    (f) => { f.testing.round = 1; write(f.testPath, f.testing); },
    (f) => { f.testing.capability = 'another:test'; write(f.testPath, f.testing); },
    (f) => { f.linked.levelAction.inputs.tasks = '/tmp/foreign-tasks.json'; write(f.linked.levelActionPath, f.linked.levelAction); },
    (f) => write(f.derived.coding.inputs.identity, { gateDigest: 'foreign' }),
    (f) => write(f.sourceFile, 'module.exports = () => "changed after testing";\n'),
  ]) {
    const fixture = repairFixture();
    mutate(fixture);
    assert.equal(validateExecuteResult(fixture.result, fixture.context, fixture.context.resultPath).valid, false);
  }
});

test('single-skill repair accepts a direct terminal receipt and rejects a divergent round copy', (t) => {
  const f = repairFixture();
  t.after(() => fs.rmSync(f.context.inputs.source, { recursive: true, force: true }));
  const directPath = f.derived.testing.capabilityResultPath;
  fs.renameSync(f.testPath, directPath);
  f.result.capabilityResults = [f.derived.coding.capabilityResultPath, directPath];
  const checked = validateExecuteResult(f.result, f.context, f.context.resultPath);
  assert.equal(checked.valid, true, checked.errors.join('\n'));
  assert.equal(f.derived.coding.inputs.identity, path.join(f.context.artifactRoot, 'identity.json'));
  write(f.context.capabilityResultPath, { ...f.testing, summary: { total: 2, passed: 2, failed: 0, skipped: 0 } });
  assert.match(validateExecuteResult(f.result, f.context, f.context.resultPath).errors.join(' '), /must match the terminal testing result/);
});

function multiSkillRepairFixture(t) {
  const f = repairFixture();
  t.after(() => fs.rmSync(f.context.inputs.source, { recursive: true, force: true }));
  f.context.skills.push('team:integration-test');
  f.linked.levelAction.execute.skills = f.context.skills;
  write(f.linked.levelActionPath, f.linked.levelAction);
  write(path.join(f.derived.testing.artifactRoot, 'execute-context.json'), f.derived.testing);
  const second = path.join(f.derived.testing.capabilitiesRoot, 'capability-result-2.json');
  write(second, { ...f.testing, capability: f.context.skills[1] });
  f.testPaths = [f.testPath, second];
  f.result.capabilityResults.push(second);
  f.aggregate = {
    protocolVersion: '3.0', runId: f.context.runId, round: f.context.round,
    taskType: 'testing', status: 'completed', sourceIdentity: f.result.sourceIdentityAfter,
    skills: f.context.skills, results: f.testPaths,
    summary: { total: 2, passed: 2, failed: 0, skipped: 0 },
  };
  write(f.context.capabilityResultPath, f.aggregate);
  return f;
}

test('multi-skill repair accepts all configured terminal results, including executed test failures', (t) => {
  const f = multiSkillRepairFixture(t);
  const checked = validateExecuteResult(f.result, f.context, f.context.resultPath);
  assert.equal(checked.valid, true, checked.errors.join('\n'));
  write(f.testPaths[1], { ...f.testing, capability: f.context.skills[1], summary: { total: 1, passed: 0, failed: 1, skipped: 0 } });
  f.aggregate.summary = { total: 2, passed: 1, failed: 1, skipped: 0 };
  write(f.context.capabilityResultPath, f.aggregate);
  assert.equal(validateExecuteResult(f.result, f.context, f.context.resultPath).valid, true);
});

test('multi-skill repair rejects omitted, duplicated, stale and unbound terminal evidence', async (t) => {
  const cases = {
    'missing capability': (f) => { f.result.capabilityResults.pop(); },
    'duplicated result path': (f) => { f.result.capabilityResults[2] = f.testPath; },
    'duplicated skill': (f) => write(f.testPaths[1], f.testing),
    'stale round': (f) => write(f.testPaths[1], { ...f.testing, capability: f.context.skills[1], round: 1 }),
    'technical failure reported as completed': (f) => write(f.testPaths[1], { ...f.testing, capability: f.context.skills[1], status: 'technical_failed' }),
    'manifest omits a result': (f) => write(f.context.capabilityResultPath, { ...f.aggregate, results: [f.testPath] }),
    'manifest from another run': (f) => write(f.context.capabilityResultPath, { ...f.aggregate, runId: 'foreign' }),
    'testing context changed': (f) => write(path.join(f.derived.testing.artifactRoot, 'execute-context.json'), { ...f.derived.testing, sourceIdentity: f.context.sourceIdentity }),
    'action from another round': (f) => write(f.linked.levelActionPath, { ...f.linked.levelAction, round: 1 }),
    'source changed after tests': (f) => write(f.sourceFile, 'module.exports = () => "untested";\n'),
  };
  for (const [name, mutate] of Object.entries(cases)) {
    await t.test(name, (t) => {
      const f = multiSkillRepairFixture(t);
      mutate(f);
      assert.equal(validateExecuteResult(f.result, f.context, f.context.resultPath).valid, false);
    });
  }
});
