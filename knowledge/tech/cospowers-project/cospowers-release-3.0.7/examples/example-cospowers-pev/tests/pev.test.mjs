import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pluginName = path.basename(pluginRoot);
const cli = path.join(pluginRoot, 'framework', 'pev.mjs');
const exampleStageConfig = path.join(pluginRoot, 'stage', 'stage.json');

function invoke(args, expectedCode = 0) {
  const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  assert.equal(result.status, expectedCode, `command: ${args.join(' ')}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`);
  return JSON.parse(result.stdout);
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`, 'utf8');
}

function newProject() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-pev-'));
}

function createFixtureStage(overrides = {}) {
  const stageDir = path.join(newProject(), 'stage');
  const config = {
    protocolVersion: '1.0',
    id: overrides.id || 'fixture-stage',
    name: '测试阶段',
    mode: 'interactive',
    delivery: overrides.delivery || 'artifact',
    maxRepairRounds: overrides.maxRepairRounds ?? 2,
    inputs: { request: '测试输入' },
    outputs: overrides.outputs || { result: 'result.md' },
    execution: { parallel: true, integration: 'auto' },
    quality: {
      checklist: 'checklist.md',
      blockingSeverities: ['critical', 'error'],
      checks: ['checks/output-readable.mjs'],
    },
  };
  write(path.join(stageDir, 'checklist.md'), '- [FIX-Q-001] 目标完整。\n- [FIX-Q-002] 结果可验收。\n');
  write(path.join(stageDir, 'checks', 'output-readable.mjs'), overrides.checker || `
import fs from 'node:fs';
import path from 'node:path';
const [root, , configPath] = process.argv.slice(2);
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const missing = Object.entries(config.outputs).filter(([, rel]) => {
  try { return fs.statSync(path.join(root, rel)).size === 0; } catch { return true; }
});
process.stdout.write(JSON.stringify({
  id: 'output-readable',
  passed: missing.length === 0,
  findings: missing.map(([key]) => ({ id: 'OUTPUT-' + key, severity: 'error', route: 'repair', message: key + ' 缺失' }))
}));
`);
  const configPath = path.join(stageDir, 'stage.json');
  write(configPath, config);
  return configPath;
}

function checklistIdsFor(configPath) {
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const checklist = fs.readFileSync(path.join(path.dirname(configPath), config.quality.checklist), 'utf8');
  return [...checklist.matchAll(/^\s*[-*]\s*\[([A-Za-z0-9][A-Za-z0-9._-]*)\]\s+/gm)].map((match) => match[1]);
}

function prepareCandidate(projectRoot, feature, configPath) {
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const init = invoke(['init', '--project-root', projectRoot, '--feature', feature, '--stage-config', configPath]);
  write(init.paths.contextPath, '# Context\n\n目标：生成一份高质量结果。\n');
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'plan']);
  write(init.paths.planPath, '# Plan\n\n| 任务 ID | 目标 | 依赖 | 独占所有权 | 验收方式 |\n| --- | --- | --- | --- | --- |\n| TASK-01 | 生成结果 | - | 声明输出 | 文件非空 |\n');
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'execute']);
  for (const [key, relative] of Object.entries(config.outputs)) {
    write(path.join(init.paths.candidateRoot, relative), `# ${key}\n\n初版内容。\n`);
  }
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'verify']);
  invoke(['checks', '--run-root', init.paths.runRoot]);
  return invoke(['status', '--run-root', init.paths.runRoot]);
}

function writeEvaluation(status, findings) {
  const ids = checklistIdsFor(status.state.stageConfigPath);
  write(status.paths.evaluationPath, { round: status.state.round, checkedRuleIds: ids, findings });
  write(status.paths.evaluationReportPath, `# Evaluation round ${status.state.round}\n\n完整执行质量清单。\n`);
}

test('doctor validates the bundled example stage', () => {
  const config = JSON.parse(fs.readFileSync(exampleStageConfig, 'utf8'));
  const result = invoke(['doctor', '--stage-config', exampleStageConfig]);
  assert.equal(result.stageId, config.id);
});

test('plugin manifests and discoverable components are aligned', () => {
  const claudeManifest = JSON.parse(fs.readFileSync(path.join(pluginRoot, '.claude-plugin', 'plugin.json'), 'utf8'));
  const codexManifest = JSON.parse(fs.readFileSync(path.join(pluginRoot, '.codex-plugin', 'plugin.json'), 'utf8'));
  assert.equal(claudeManifest.name, pluginName);
  assert.equal(codexManifest.name, pluginName);
  assert.equal(codexManifest.skills, './skills/');
  const skill = fs.readFileSync(path.join(pluginRoot, 'skills', 'pev', 'SKILL.md'), 'utf8');
  assert.match(skill, /^---\nname: pev\n/);
  for (const agent of ['plan', 'execute', 'integrate', 'verify', 'repair']) {
    const definition = fs.readFileSync(path.join(pluginRoot, 'agents', `${agent}.md`), 'utf8');
    assert.match(definition, new RegExp('^---\\nname: pev-' + agent + '\\n'));
  }
});

test('artifact flow repairs once and then publishes atomically', () => {
  const projectRoot = newProject();
  const configPath = createFixtureStage();
  const init = invoke(['init', '--project-root', projectRoot, '--feature', 'demo', '--stage-config', configPath]);
  assert.equal(init.resumed, false);

  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'plan'], 3);
  write(init.paths.contextPath, '# Context\n\n目标：生成结果。\n');
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'plan']);
  write(init.paths.planPath, '# Plan\n\nTASK-01 生成 result.md。\n');
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'execute']);
  write(path.join(init.paths.candidateRoot, 'result.md'), '# Result\n\n初版内容。\n');
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'verify']);
  invoke(['checks', '--run-root', init.paths.runRoot]);

  let status = invoke(['status', '--run-root', init.paths.runRoot]);
  writeEvaluation(status, [{ id: 'F-001', severity: 'error', route: 'repair', message: '缺少验收说明', location: 'result.md' }]);
  const retry = invoke(['verdict', '--run-root', init.paths.runRoot]);
  assert.equal(retry.action, 'repair');
  assert.equal(retry.repairRound, 1);

  write(path.join(init.paths.candidateRoot, 'result.md'), '# Result\n\n完整内容。\n\n## 验收\n\n文件非空且内容可读。\n');
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'verify']);
  status = invoke(['status', '--run-root', init.paths.runRoot]);
  assert.equal(status.state.round, 2);
  invoke(['checks', '--run-root', init.paths.runRoot]);
  status = invoke(['status', '--run-root', init.paths.runRoot]);
  writeEvaluation(status, []);
  const completed = invoke(['verdict', '--run-root', init.paths.runRoot]);

  assert.equal(completed.action, 'complete');
  assert.equal(fs.readFileSync(path.join(completed.outputRoot, 'result.md'), 'utf8').includes('验收'), true);
  assert.equal(invoke(['status', '--run-root', init.paths.runRoot]).state.status, 'completed');
  assert.equal(invoke(['init', '--project-root', projectRoot, '--feature', 'demo', '--stage-config', configPath]).resumed, true);
});

test('user decision pauses the run and resumes into repair', () => {
  const projectRoot = newProject();
  let status = prepareCandidate(projectRoot, 'decision', createFixtureStage());
  writeEvaluation(status, [{ id: 'D-001', severity: 'error', route: 'user_decision', message: '需要确认目标范围' }]);
  const decision = invoke(['verdict', '--run-root', status.paths.runRoot]);
  assert.equal(decision.action, 'user_decision');
  assert.equal(invoke(['status', '--run-root', status.paths.runRoot]).state.status, 'waiting-user');

  const resumed = invoke(['resume', '--run-root', status.paths.runRoot, '--phase', 'repair']);
  assert.equal(resumed.state.status, 'running');
  assert.equal(resumed.state.phase, 'repair');
});

test('evaluation must cover the complete checklist', () => {
  const projectRoot = newProject();
  const status = prepareCandidate(projectRoot, 'coverage', createFixtureStage());
  write(status.paths.evaluationPath, { round: 1, checkedRuleIds: ['FIX-Q-001'], findings: [] });
  write(status.paths.evaluationReportPath, '# Evaluation\n');
  const invalid = invoke(['verdict', '--run-root', status.paths.runRoot], 3);
  assert.equal(invalid.status, 'invalid');
  assert.match(invalid.message, /未覆盖质量规则/);
});

test('repair can return to plan without reusing the old DAG', () => {
  const projectRoot = newProject();
  let status = prepareCandidate(projectRoot, 'replan', createFixtureStage());
  writeEvaluation(status, [{ id: 'F-PLAN', severity: 'error', route: 'repair', message: '核心任务边界需要重新规划' }]);
  invoke(['verdict', '--run-root', status.paths.runRoot]);

  const replanned = invoke(['phase', '--run-root', status.paths.runRoot, '--name', 'plan']);
  assert.equal(replanned.state.phase, 'plan');
  assert.equal(replanned.state.round, 2);
  assert.equal(fs.existsSync(path.join(status.paths.workRoot, 'plan-before-replan-round-1.md')), true);
});

test('objective check findings participate in verdict routing', () => {
  const projectRoot = newProject();
  const checker = `
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2];
const content = fs.readFileSync(path.join(root, 'result.md'), 'utf8');
const passed = content.includes('required-marker');
process.stdout.write(JSON.stringify({
  id: 'content-check',
  passed,
  findings: passed ? [] : [{ id: 'OBJECTIVE-001', severity: 'error', route: 'repair', message: '缺少 required-marker' }]
}));
`;
  const configPath = createFixtureStage({ id: 'objective-stage', checker });
  const status = prepareCandidate(projectRoot, 'objective', configPath);
  writeEvaluation(status, []);
  const retry = invoke(['verdict', '--run-root', status.paths.runRoot]);
  assert.equal(retry.action, 'repair');
  assert.equal(retry.findings[0].id, 'OBJECTIVE-001');
});

test('workspace delivery and integration use the project as target root', () => {
  const projectRoot = newProject();
  const configPath = createFixtureStage({
    id: 'workspace-stage',
    delivery: 'workspace',
    outputs: { result: 'workspace-result.md' },
  });
  const init = invoke(['init', '--project-root', projectRoot, '--feature', 'workspace', '--stage-config', configPath]);
  write(init.paths.contextPath, '# Context\n');
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'plan']);
  write(init.paths.planPath, '# Plan\n');
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'execute']);
  write(path.join(projectRoot, 'workspace-result.md'), '# Workspace result\n');
  const integration = invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'integrate']);
  assert.equal(integration.state.phase, 'integrate');
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'verify']);
  invoke(['checks', '--run-root', init.paths.runRoot]);
  const status = invoke(['status', '--run-root', init.paths.runRoot]);
  writeEvaluation(status, []);
  const complete = invoke(['verdict', '--run-root', init.paths.runRoot]);
  assert.equal(complete.outputRoot, fs.realpathSync(projectRoot));
  assert.equal(fs.existsSync(path.join(init.paths.runRoot, 'output')), false);
});

test('integration can assemble declared outputs before verify', () => {
  const projectRoot = newProject();
  const configPath = createFixtureStage({ id: 'integration-stage' });
  const init = invoke(['init', '--project-root', projectRoot, '--feature', 'integration', '--stage-config', configPath]);
  write(init.paths.contextPath, '# Context\n');
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'plan']);
  write(init.paths.planPath, '# Plan\n\nIntegration 负责装配 result.md。\n');
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'execute']);

  const integration = invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'integrate']);
  assert.equal(integration.state.phase, 'integrate');
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'verify'], 3);

  write(path.join(init.paths.candidateRoot, 'result.md'), '# Integrated result\n');
  const verify = invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'verify']);
  assert.equal(verify.state.phase, 'verify');
});

test('stage config rejects unsafe output paths', () => {
  const configPath = createFixtureStage({ outputs: { result: '../outside.md' } });
  const invalid = invoke(['doctor', '--stage-config', configPath], 11);
  assert.equal(invalid.status, 'invalid');
  assert.match(invalid.message, /允许目录|目标根目录/);
});

test('stage config rejects duplicate or nested output paths', () => {
  const configPath = createFixtureStage({ outputs: { bundle: 'docs', document: 'docs/result.md' } });
  const invalid = invoke(['doctor', '--stage-config', configPath], 11);
  assert.equal(invalid.status, 'invalid');
  assert.match(invalid.message, /路径重复或相互包含/);
});

test('blocking findings cannot use route none', () => {
  const status = prepareCandidate(newProject(), 'invalid-route', createFixtureStage());
  writeEvaluation(status, [{ id: 'F-NONE', severity: 'error', route: 'none', message: '阻断问题缺少修复路由' }]);
  const invalid = invoke(['verdict', '--run-root', status.paths.runRoot], 3);
  assert.equal(invalid.status, 'invalid');
  assert.match(invalid.message, /阻断 finding 不能使用 route none/);
});

test('checker findings are not hidden by an inconsistent passed flag', () => {
  const checker = `
process.stdout.write(JSON.stringify({
  id: 'inconsistent-check',
  passed: true,
  findings: [{ id: 'CHECK-ERROR', severity: 'error', route: 'repair', message: '客观问题仍然存在' }]
}));
`;
  const configPath = createFixtureStage({ id: 'checker-findings-stage', checker });
  const status = prepareCandidate(newProject(), 'checker-findings', configPath);
  writeEvaluation(status, []);
  const retry = invoke(['verdict', '--run-root', status.paths.runRoot]);
  assert.equal(retry.action, 'repair');
  assert.equal(retry.findings[0].id, 'CHECK-ERROR');
});

test('checker rejects blocking findings without a route before review', () => {
  const checker = `
process.stdout.write(JSON.stringify({
  id: 'invalid-route-check',
  passed: false,
  findings: [{ id: 'CHECK-NONE', severity: 'error', route: 'none', message: '阻断问题没有路由' }]
}));
`;
  const projectRoot = newProject();
  const configPath = createFixtureStage({ id: 'checker-route-stage', checker });
  const init = invoke(['init', '--project-root', projectRoot, '--feature', 'checker-route', '--stage-config', configPath]);
  write(init.paths.contextPath, '# Context\n');
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'plan']);
  write(init.paths.planPath, '# Plan\n');
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'execute']);
  write(path.join(init.paths.candidateRoot, 'result.md'), '# Result\n');
  invoke(['phase', '--run-root', init.paths.runRoot, '--name', 'verify']);
  const invalid = invoke(['checks', '--run-root', init.paths.runRoot], 10);
  assert.equal(invalid.status, 'invalid');
  assert.match(invalid.message, /阻断 finding 不能使用 route none/);
});
