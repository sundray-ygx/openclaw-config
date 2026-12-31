import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, symlinkSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { outputs, checkIds, bindings, validatePlan, validateReport, scoreFindings, runCheck } from '../scripts/check-design.mjs';

const plugin = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(plugin, '..', '..');
const masterTemplates = join(repoRoot, 'plugins', 'cospowers-master', 'templates', '3-feature-design');
const masterFeatureRules = join(repoRoot, 'plugins', 'cospowers-master', 'rules', '3-feature-design', 'rules');
function fixture(fn, options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'feature-design-test-'));
  const relativeBase = options.docsRoot || '.cospowers/docs';
  if (options.docsRoot) {
    mkdirSync(join(root, '.cospowers'), { recursive: true });
    writeFileSync(join(root, '.cospowers', 'cospowers.config.json'), JSON.stringify({ paths: { docsRoot: options.docsRoot } }));
  }
  const runId = '2026-09-17-test-feature-01';
  const stage = join(root, ...relativeBase.split('/'), '3-feature-design');
  const outputRoot = join(stage, 'output', runId);
  const internal = join(stage, 'internal');
  mkdirSync(internal, { recursive: true });
  mkdirSync(outputRoot, { recursive: true });
  const requirementsPath = join(root, 'requirements.md');
  writeFileSync(requirementsPath, '# 系统需求\nREQ-001\n', 'utf8');
  writeFileSync(join(outputRoot, '方案选型.md'), '---\napproval: confirmed\n---\n# 方案\n', 'utf8');
  const context = { projectRoot: root, runId, requirementsPath };
  const tasks = outputs.map((file, index) => ({
    id: `t${index}`, writer: 'writer', file: `output/${file}`,
    dependsOn: index === 0 ? ['t1', 't2', 't3', 't4', 't5'] : index === 1 ? ['t5'] : [],
    units: [{ scope: 'REQ-001', target: '对应章节', inputs: [{ path: requirementsPath, section: 'REQ-001' }] }],
    completion: '需求设计完成'
  }));
  const plan = { status: 'ready', ...context, tasks };
  try { fn({ context, plan, root, outputRoot, internal }); }
  finally { rmSync(root, { recursive: true, force: true }); }
}
function report() {
  return { runId: '2026-09-17-test-feature-01', round: 1, status: 'passed', checks: checkIds.map(id => ({ id, verdict: id === 'FD-FMEA' ? 'not_applicable' : 'pass', details: '有依据', refs: ['方案选型 §2'] })), findings: [], score: 100, grade: 'A', details: '完成评审' };
}
function finding(overrides = {}) {
  return { id: 'F-1', checkId: 'FD-API', severity: 'Error', dimension: 'standards', route: 'execute_repair', file: 'output/openapi.yaml', location: '/paths', problem: '响应缺失', evidence: '契约与方案不符', repair: '补齐响应', relatedFiles: ['output/ch02-对外接口.md'], ...overrides };
}
const has = (issues, code) => issues.some(i => i.code === code);

test('完整计划和 FMEA 依赖可通过', () => fixture(({ context, plan }) => {
  assert.deepEqual(validatePlan(plan, context), []);
  plan.tasks.push({ ...structuredClone(plan.tasks[3]), id: 'fmea', writer: 'fmea', file: 'internal/fmea-analysis.md', dependsOn: ['t3'] });
  plan.tasks[4].dependsOn = ['fmea'];
  assert.deepEqual(validatePlan(plan, context), []);
}));
test('一次返回全部机械问题', () => fixture(({ context, plan }) => {
  plan.status = 'building'; plan.tasks[1].file = plan.tasks[2].file; plan.tasks[3].completion = '';
  const errors = validatePlan(plan, context);
  for (const code of ['PLAN_STATUS', 'OWNERSHIP', 'COVERAGE', 'COMPLETION']) assert.ok(has(errors, code));
}));
test('拒绝依赖环和未知依赖', () => fixture(({ context, plan }) => {
  plan.tasks[5].dependsOn = ['t1', 'missing'];
  const errors = validatePlan(plan, context);
  assert.ok(has(errors, 'CYCLE')); assert.ok(has(errors, 'DEPENDENCY'));
}));
test('读取其他任务产物必须声明依赖，即使旧文件已存在', () => fixture(({ context, plan, outputRoot }) => {
  writeFileSync(join(outputRoot, 'ch03-结构设计.md'), '旧正文');
  plan.tasks[3].units[0].inputs = [{ path: join(outputRoot, 'ch03-结构设计.md'), section: '结构' }];
  assert.ok(has(validatePlan(plan, context), 'INPUT_DEPENDENCY'));
  plan.tasks[3].dependsOn = ['t2'];
  assert.deepEqual(validatePlan(plan, context), []);
}));
test('拒绝旧阶段写入和缺失单元输入', () => fixture(({ context, plan }) => {
  plan.tasks[2].file = '../../3-overall-design/file.md'; plan.tasks[3].units[0].inputs = [];
  assert.ok(has(validatePlan(plan, context), 'OWNERSHIP'));
  assert.ok(has(validatePlan(plan, context), 'UNIT'));
}));
test('非法 JSON 结构不抛出未处理异常', () => fixture(({ context, plan }) => {
  plan.tasks.push(null, {}, { id: 'bad', dependsOn: ['bad'], units: [null] });
  assert.ok(validatePlan(plan, context).length);
  assert.ok(validatePlan(null, context).length);
  assert.ok(bindings(undefined, undefined, undefined).length);
}));
test('方案确认不能来自正文或被复用的示例', () => fixture(({ context, plan, outputRoot, internal }) => {
  writeFileSync(join(internal, 'plan.json'), JSON.stringify(plan));
  for (const content of ['---\napproval: pending\n---\napproval: confirmed', '# 方案\napproval: confirmed']) {
    writeFileSync(join(outputRoot, '方案选型.md'), content);
    assert.ok(has(runCheck('plan', context), 'APPROVAL'));
  }
}));
test('绑定不能跨 run 或使用相对项目根', () => fixture(({ context, plan, root }) => {
  assert.ok(bindings(root, `${context.runId}/nested`, context.requirementsPath).length);
  assert.ok(bindings(root, root, context.requirementsPath).length);
  plan.runId += '-other';
  assert.ok(has(validatePlan(plan, context), 'PLAN_BINDING'));
  assert.ok(bindings('.', context.runId, context.requirementsPath).length);
}));
test('符号链接目录不能将正式产物导向外部', () => fixture(({ context, outputRoot, root }) => {
  rmSync(outputRoot, { recursive: true });
  const other = join(root, 'external'); mkdirSync(other);
  symlinkSync(other, outputRoot, process.platform === 'win32' ? 'junction' : 'dir');
  assert.ok(has(runCheck('output', context), 'OUTPUT_SCOPE'));
}));
test('完整通过报告与不适用 FMEA 合法', () => fixture(({ context }) => assert.deepEqual(validateReport(report(), context), [])));
test('跨 run 报告不得通过', () => fixture(({ context }) => {
  const stale = report(); stale.runId = '2026-09-17-other-feature-02';
  assert.ok(has(validateReport(stale, context), 'REPORT_BINDING'));
}));
test('报告缺项、重复项或无证据不能通过', () => fixture(({ context }) => {
  const r = report(); r.checks.pop(); r.checks.push(r.checks[0]); r.checks[1].refs = [];
  const errors = validateReport(r, context);
  for (const code of ['CHECK_COVERAGE', 'CHECK_ID', 'CHECK']) assert.ok(has(errors, code));
}));
test('Error 即使分数大于 80 也必须 failed', () => fixture(({ context }) => {
  const r = report(); r.findings = [finding()]; Object.assign(r, scoreFindings(r.findings)); r.checks.find(c => c.id === 'FD-API').verdict = 'fail';
  assert.ok(r.score >= 80); assert.ok(has(validateReport(r, context), 'STATUS'));
  r.status = 'failed'; assert.deepEqual(validateReport(r, context), []);
}));
test('Warning 可作为非阻塞建议', () => fixture(({ context }) => {
  const r = report(); r.findings = [finding({ severity: 'Warning' })]; Object.assign(r, scoreFindings(r.findings));
  assert.deepEqual(validateReport(r, context), []);
}));
test('修改方案不能走 E，正文关联文件不能越界', () => fixture(({ context }) => {
  const r = report(); r.findings = [finding({ file: 'output/方案选型.md', relatedFiles: ['../elsewhere.md'] })];
  const errors = validateReport(r, context); assert.ok(has(errors, 'ROUTE')); assert.ok(has(errors, 'FINDING_PATH'));
}));
test('方案问题可返回 user_decision，仍为失败评审', () => fixture(({ context }) => {
  const r = report(); r.status = 'failed'; r.findings = [finding({ route: 'user_decision', file: 'output/方案选型.md' })];
  r.checks.find(c => c.id === 'FD-API').verdict = 'fail'; Object.assign(r, scoreFindings(r.findings));
  assert.deepEqual(validateReport(r, context), []);
}));
test('技术阻塞不伪造分数，机械失败可以无语义评审', () => fixture(({ context }) => {
  const r = report(); r.status = 'blocked'; r.checks = []; r.score = null; r.grade = null;
  assert.deepEqual(validateReport(r, context), []);
  r.score = 100; assert.ok(has(validateReport(r, context), 'SCORE'));
  r.status = 'failed'; r.score = null; r.checks = [{ id: 'FD-PRE', verdict: 'fail', refs: ['output/index.md'], details: '缺正文' }];
  r.findings = [finding({ checkId: 'FD-PRE', file: 'output/index.md' })];
  assert.deepEqual(validateReport(r, context), []);
}));
test('时序图消息文本含半角分号被机械拦截', () => fixture(({ context, outputRoot }) => {
  const bad = ['```mermaid', 'sequenceDiagram', '    participant S as 配额服务', '    S->>S: raw = tokens; rounded = Ceil(raw)', '    C-->>M: modelPriceMap.ReadAll(); done', '```'].join('\n');
  writeFileSync(join(outputRoot, 'ch04-流程设计.md'), bad, 'utf8');
  const issues = runCheck('output', context);
  assert.equal(issues.filter(i => i.code === 'MERMAID_SEQ').length, 2, JSON.stringify(issues));
}));
test('时序图消息全角分号与非时序图块不误报', () => fixture(({ context, outputRoot }) => {
  const good = ['```mermaid', 'sequenceDiagram', '    participant S as 配额服务', '    S->>S: raw = tokens；rounded = Ceil(raw)', '    C-->>M: ReadAll()', '    Note over S: 计数; 阈值前缀不影响', '```', '', '```mermaid', 'flowchart TD', '    A[sql;join] --> B{检查}', '```'].join('\n');
  writeFileSync(join(outputRoot, 'ch04-流程设计.md'), good, 'utf8');
  assert.ok(!runCheck('output', context).some(i => i.code === 'MERMAID_SEQ'));
}));
test('完整 CLI 正常路径：Plan → output → report', () => fixture(({ context, plan, outputRoot, internal }) => {
  writeFileSync(join(internal, 'plan.json'), JSON.stringify(plan));
  for (const file of outputs) writeFileSync(join(outputRoot, file), file.endsWith('yaml') ? 'openapi: 3.0.3\npaths: {}' : '# 内容');
  writeFileSync(join(internal, 'evaluation.json'), JSON.stringify(report()));
  for (const command of ['plan', 'output', 'report']) {
    const result = spawnSync(process.execPath, [join(plugin, 'scripts/check-design.mjs'), command, '--run', context.runId, '--project', context.projectRoot, '--requirements', context.requirementsPath, ...(command === 'report' ? ['--round', '1'] : [])], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr); assert.equal(JSON.parse(result.stdout).status, 'valid');
  }
}));
test('CLI 对坏 JSON 返回结构化全部错误，不打印堆栈', () => fixture(({ context, internal }) => {
  writeFileSync(join(internal, 'plan.json'), '{bad');
  const result = spawnSync(process.execPath, [join(plugin, 'scripts/check-design.mjs'), 'plan', '--run', context.runId, '--project', context.projectRoot, '--requirements', context.requirementsPath], { encoding: 'utf8' });
  assert.equal(result.status, 1); assert.ok(has(JSON.parse(result.stdout).issues, 'JSON')); assert.equal(result.stderr, '');
}));
test('来源不可读时仍可校验 blocked 报告，不形成恢复死循环', () => fixture(({ context, outputRoot, internal }) => {
  rmSync(context.requirementsPath);
  const r = { runId: context.runId, round: 1, status: 'blocked', checks: [], findings: [], score: null, grade: null, details: '系统需求不可读' };
  writeFileSync(join(internal, 'evaluation.json'), JSON.stringify(r));
  writeFileSync(join(outputRoot, '方案选型.md'), '---\napproval: pending\n---\n');
  assert.deepEqual(runCheck('report', context), []);
  assert.ok(runCheck('plan', context).length);
}));
test('枚举不能使用对象原型属性绕过校验', () => fixture(({ context }) => {
  const r = report(); r.findings = [finding({ dimension: '__proto__', severity: 'constructor' })];
  assert.ok(has(validateReport(r, context), 'FINDING'));
}));
test('不能复用上一轮通过报告满足当前轮次', () => fixture(({ context, internal }) => {
  writeFileSync(join(internal, 'evaluation.json'), JSON.stringify(report()));
  assert.ok(has(runCheck('report', { ...context, round: 2 }), 'ROUND_BINDING'));
}));
function allFiles(path) { return readdirSync(path, { withFileTypes: true }).flatMap(e => e.isDirectory() ? allFiles(join(path, e.name)) : [join(path, e.name)]); }
test('全部命名 Agent 的预加载 Skill 实际存在', () => {
  const agents = readdirSync(join(plugin, 'agents'));
  assert.equal(agents.length, 7);
  for (const name of agents) {
    const body = readFileSync(join(plugin, 'agents', name), 'utf8');
    const skill = body.match(/^skills: (.+)$/m)?.[1];
    assert.ok(skill); assert.ok(readFileSync(join(plugin, 'skills', skill, 'SKILL.md'), 'utf8').startsWith('---'));
  }
});
test('Skill 和规则文档内的本地链接可以定位', () => {
  for (const file of allFiles(join(plugin, 'skills')).filter(f => f.endsWith('.md'))) {
    for (const match of readFileSync(file, 'utf8').matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
      const ref = match[1].split('#')[0];
      if (!ref || /^[a-z]+:/i.test(ref)) continue;
      const target = ref.startsWith('.cospowers/')
        ? join(repoRoot, 'plugins', 'cospowers-master', ref.replace(/^\.cospowers\//, ''))
        : resolve(dirname(file), ref);
      assert.ok(existsSync(target), `${file} → ${ref}`);
    }
  }
});
test('新模板不残留旧入口绑定与错误章节链接', () => {
  for (const file of allFiles(masterTemplates)) {
    const content = readFileSync(file, 'utf8');
    assert.doesNotMatch(content, /tr3Root|tr3_design_ref|module-design-scope|design_mode|input_mode|Ch\.4|ch03-流程设计\.md/);
  }
  assert.match(readFileSync(join(masterTemplates, 'ch02-对外接口.md'), 'utf8'), /^# 2\./);
  assert.match(readFileSync(join(masterTemplates, 'ch03-结构设计.md'), 'utf8'), /^# 3\./);
});

// ===== 仓库接入契约：清单、注册、checklist、模板与 master 集成 =====

import { existsSync } from 'node:fs';
import { validateConfig } from '../../cospowers-master/scripts/stage_lib.mjs';

const marketplacePaths = [join(repoRoot, '.claude-plugin', 'marketplace.json'), join(repoRoot, '.codex-plugin', 'marketplace.json')];
const masterHook = join(repoRoot, 'plugins', 'cospowers-master', 'hooks', 'sync-template.mjs');
const requirementTemplates = join(repoRoot, '.claude', 'requirements', 'overall-module-design', 'cospowers-feature-design', 'templates');
const templateNames = ['index.md', '方案选型.md', 'ch02-对外接口.md', 'ch03-结构设计.md', 'ch04-流程设计.md', 'ch05-DFX特性设计.md', 'openapi.yaml', 'init-feature-design-template.md'];
const skillNames = ['analyze-feature-fmea', 'cos-feature-design', 'discover-feature-design-context', 'evaluate-feature-design', 'execute-feature-design', 'plan-feature-design', 'review-feature-design', 'write-feature-design'];

function readJson(path) { return JSON.parse(readFileSync(path, 'utf8')); }
function frontmatterOf(file) { return readFileSync(file, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? ''; }

test('claude 清单字段集合恰为 5 项且形状合法', () => {
  const manifest = readJson(join(plugin, '.claude-plugin', 'plugin.json'));
  assert.deepEqual(Object.keys(manifest).sort(), ['author', 'description', 'keywords', 'name', 'version']);
  assert.equal(manifest.name, 'cospowers-feature-design');
  assert.ok(manifest.description.length > 0 && manifest.description.length <= 1024);
  assert.ok(Array.isArray(manifest.keywords) && manifest.keywords.length > 0);
  assert.equal(manifest.author.name, 'CoSpowers Team');
});

test('版本五方一致：两 manifest、config _version、两 marketplace 条目', () => {
  const claude = readJson(join(plugin, '.claude-plugin', 'plugin.json'));
  // 只校验形状与「五方一致」，不钉具体版本号：升版由 CI 的 check-plugin-versions.mjs 负责，
  // 测试钉死数字会让每次发版都要改测试（本仓库已经因为回滚吃过一次亏）
  assert.match(claude.version, /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/, '版本号要是语义化版本形状');
  const targets = [
    readJson(join(plugin, '.codex-plugin', 'plugin.json')).version,
    readJson(join(plugin, 'cospowers.config.json'))._version,
    ...marketplacePaths.map(p => readJson(p).plugins.find(e => e.name === 'cospowers-feature-design')?.version),
  ];
  for (const target of targets) assert.equal(target, claude.version);
});

test('双 marketplace 的 feature-design 条目一致且指向本插件', () => {
  const claudeManifest = readJson(join(plugin, '.claude-plugin', 'plugin.json'));
  const [claudeEntry, codexEntry] = marketplacePaths.map(p => readJson(p).plugins.find(e => e.name === 'cospowers-feature-design'));
  assert.ok(claudeEntry && codexEntry, '两份 marketplace 均应包含 cospowers-feature-design');
  assert.deepEqual(claudeEntry, codexEntry);
  assert.equal(claudeEntry.source, './plugins/cospowers-feature-design');
  assert.equal(claudeEntry.description, claudeManifest.description);
  assert.deepEqual(claudeEntry.author, claudeManifest.author);
});

test('codex 清单声明 skills 目录与 interface', () => {
  const codex = readJson(join(plugin, '.codex-plugin', 'plugin.json'));
  assert.equal(codex.name, 'cospowers-feature-design');
  assert.equal(codex.skills, './skills/');
  for (const key of ['displayName', 'category', 'capabilities', 'defaultPrompt']) assert.ok(codex.interface[key], `interface.${key}`);
});

test('插件配置声明 master 统一下发的模板、规则与评估器且种子真实存在', () => {
  const config = readJson(join(plugin, 'cospowers.config.json'));
  assert.equal(config.templates['feature-design'], '.cospowers/templates/3-feature-design/index.md');
  assert.equal(config.rules.authoring, '.cospowers/rules/3-feature-design/authoring-rules.md');
  assert.equal(config.rules['design-review'], '.cospowers/rules/3-feature-design/rules/design-review');
  assert.equal(config.rules.business, '.cospowers/rules/3-feature-design/rules/business');
  assert.equal(config.rules.dfx, '.cospowers/rules/3-feature-design/rules/dfx');
  assert.equal(config.evaluators['feature-design'], 'cospowers-feature-design:evaluate-feature-design');
  for (const target of [...Object.values(config.templates), ...Object.values(config.rules)]) {
    assert.ok(target.startsWith('.cospowers/'), `路径须为项目根相对：${target}`);
    assert.ok(existsSync(join(repoRoot, 'plugins', 'cospowers-master', target.replace(/^\.cospowers\//, ''))), target);
  }
  assert.ok(!existsSync(join(plugin, 'templates')) && !existsSync(join(plugin, 'rules')), '插件根不得残留 templates/、rules/（模板与规则统一由 master 下发）');
});

test('恰好 8 个 skill，仅入口可调用且 frontmatter name 与目录一致', () => {
  const dirs = readdirSync(join(plugin, 'skills'), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort();
  assert.deepEqual(dirs, [...skillNames].sort());
  for (const dir of dirs) {
    const fm = frontmatterOf(join(plugin, 'skills', dir, 'SKILL.md'));
    assert.equal(fm.match(/^name: (.+)$/m)?.[1], dir, dir);
    if (dir === 'cos-feature-design') assert.doesNotMatch(fm, /user-invocable:/, '入口 skill 默认可调用，不显式声明');
    else assert.match(fm, /^user-invocable: false$/m, `${dir} 必须显式 user-invocable: false`);
  }
});

test('入口与评估 skill 声明 node 执行权限', () => {
  for (const dir of ['cos-feature-design', 'evaluate-feature-design']) {
    const fm = frontmatterOf(join(plugin, 'skills', dir, 'SKILL.md'));
    assert.match(fm, /^allowed-tools: .*Bash\(node \*\)/m, dir);
  }
});

test('SKILL.md 正文不超过 300 行', () => {
  for (const dir of skillNames) {
    const lines = readFileSync(join(plugin, 'skills', dir, 'SKILL.md'), 'utf8').split(/\r?\n/).length;
    assert.ok(lines <= 300, `${dir}: ${lines} 行`);
  }
});

test('Agent 与文件名一致且前台运行', () => {
  for (const file of readdirSync(join(plugin, 'agents'))) {
    const body = readFileSync(join(plugin, 'agents', file), 'utf8');
    assert.equal(body.match(/^name: (.+)$/m)?.[1], file.replace(/\.md$/, ''), file);
    assert.match(body, /^background: false$/m, file);
  }
});

test('3-feature-design rules 种子三类文件集齐全', () => {
  // 镜像守卫已解除：3-feature-design 与 4-module-design 规则各自独立演化，
  // 不再与 4-module-design / analyze-module-fmea 逐字节锁定（原守卫为 082a69b 复制迁移的防漂移补偿）
  assert.equal(readdirSync(join(masterFeatureRules, 'design-review')).length, 7);
  assert.equal(readdirSync(join(masterFeatureRules, 'business')).length, 4);
  assert.equal(readdirSync(join(masterFeatureRules, 'dfx')).length, 3);
});

test('评审规则引用全部 checklist 且检查 ID 与计分和脚本一致', () => {
  const review = readFileSync(join(plugin, 'skills', 'evaluate-feature-design', 'references', 'review.md'), 'utf8');
  for (const file of readdirSync(join(masterFeatureRules, 'design-review'))) assert.ok(review.includes(file), file);
  for (const id of checkIds) assert.ok(review.includes(id), id);
  assert.ok(review.includes('rules/business') && review.includes('rules/dfx'));
  for (const token of ['35%', '25%', '20%', '15%', '5%', '-40', '-20', '-8', '95', '80', '65']) assert.ok(review.includes(token), token);
});

test('公共合同声明统一下发规则与 checklist 条目引用要求', () => {
  const contracts = readFileSync(join(plugin, 'skills', 'cos-feature-design', 'references', 'contracts.md'), 'utf8');
  assert.ok(contracts.includes('rules/design-review'));
  assert.ok(contracts.includes('条目号'));
});

test('模板 8 件齐全且方案选型声明 approval: pending', () => {
  // 集合守卫：模板目录须与 8 件清单完全一致，新增/删除须显式更新 templateNames
  assert.deepEqual([...readdirSync(masterTemplates)].sort(), [...templateNames].sort());
  for (const file of templateNames) assert.ok(readFileSync(join(masterTemplates, file), 'utf8').length > 0, file);
  assert.match(readFileSync(join(masterTemplates, '方案选型.md'), 'utf8'), /approval: pending/);
});

test('模板与需求源逐字节一致', { skip: !existsSync(requirementTemplates) && '需求源目录不存在（.claude 不入库，新克隆跳过）' }, () => {
  for (const file of templateNames) {
    assert.ok(readFileSync(join(masterTemplates, file)).equals(readFileSync(join(requirementTemplates, file))), file);
  }
});

test('sync-template 本地回退注册 feature-design 阶段与 feature-development SOP 且不动 incremental', () => {
  const root = mkdtempSync(join(tmpdir(), 'feature-design-hook-'));
  try {
    const result = spawnSync(process.execPath, [masterHook], {
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, IPD_TOKEN_PATH: join(root, 'no-such-token') },
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.ok(existsSync(join(root, '.cospowers', 'templates', '3-feature-design', 'index.md')), '本地兜底须补齐 3-feature-design 模板');
    assert.ok(existsSync(join(root, '.cospowers', 'rules', '3-feature-design', 'authoring-rules.md')), '本地兜底须补齐 3-feature-design 规则');
    const config = readJson(join(root, '.cospowers', 'stage-config.json'));
    assert.deepEqual(config.stages['feature-design'], { name: '特性设计', entrySkill: 'cos-feature-design' });
    assert.deepEqual(config.sops.find(s => s.id === 'feature-development')?.stages, ['system-requirements', 'feature-design', 'task-decompose', 'tdd-init', 'tdd-coding']);
    assert.deepEqual(config.sops.find(s => s.id === 'incremental').stages, ['system-requirements', 'module-design', 'task-decompose', 'tdd-init', 'tdd-coding'], '新增不得改动 incremental');
    const ids = config.sops.map(s => s.id);
    assert.equal(new Set(ids).size, ids.length, 'SOP id 必须唯一');
    for (const stage of config.sops.flatMap(s => s.stages)) assert.ok(config.stages[stage], `SOP 引用了未定义的阶段 ${stage}`);
    validateConfig(config);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('USER_MANUAL 登记新 SOP 与新阶段', () => {
  const manual = readFileSync(join(repoRoot, 'plugins', 'cospowers-master', 'USER_MANUAL.md'), 'utf8');
  assert.ok(manual.includes('feature-development'), 'USER_MANUAL 需含 feature-development');
  assert.ok(manual.includes('feature-design'), 'USER_MANUAL 需含 feature-design');
});

test('stage-flow 标准文档存在且写明关键约定', () => {
  const doc = readFileSync(join(repoRoot, 'docs', 'standards', 'feature-design-stage-flow.md'), 'utf8');
  assert.ok(doc.includes('3-feature-design'));
  assert.ok(doc.includes('方案选型.md'));
  assert.ok(doc.includes('feature-design > module-design'));
});

test('插件不带 hooks 目录', () => {
  assert.ok(!existsSync(join(plugin, 'hooks')));
});

test('用户确认阶段与 PEV 解耦', () => {
  const entry = readFileSync(join(plugin, 'skills/cos-feature-design/SKILL.md'), 'utf8');
  const flow = readFileSync(resolve(plugin, '../../docs/standards/feature-design-stage-flow.md'), 'utf8');
  const contract = '进入用户确认阶段后，之前的阶段流程结束。用户要求修改时，主流程直接修改正式产物，展示修改结果并继续等待用户确认。用户确认后，阶段返回 `completed`。';
  assert.ok(entry.includes(contract));
  assert.ok(flow.includes(contract));
  assert.match(frontmatterOf(join(plugin, 'skills/cos-feature-design/SKILL.md')), /^allowed-tools: .*Write Edit/m);
});

// ===== autorun 双分支与注入契约 =====

test('autorun 注入脚本按 stage-config 输出运行模式并 fail-closed', () => {
  const root = mkdtempSync(join(tmpdir(), 'fd-autorun-'));
  const configRoot = join(root, '.cospowers');
  const script = join(plugin, 'skills', 'cos-feature-design', 'scripts', 'read-autorun-override.mjs');
  mkdirSync(configRoot);
  try {
    const options = { cwd: tmpdir(), env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8' };
    writeFileSync(join(configRoot, 'stage-config.json'), '{"autorun":true}');
    const enabled = spawnSync(process.execPath, [script], options);
    assert.equal(enabled.status, 0);
    assert.match(enabled.stdout, /<RUN_MODE>autorun<\/RUN_MODE>[\s\S]*<OVERRIDE>[\s\S]*不得向用户提问/);
    assert.match(enabled.stdout, /下一阶段由调用方/);
    assert.match(enabled.stdout, /不得模拟整份需求/);
    assert.match(enabled.stdout, /<RUN_MODE_ROOT>/);
    writeFileSync(join(configRoot, 'stage-config.json'), '{"autorun":false}');
    const disabled = spawnSync(process.execPath, [script], options);
    assert.match(disabled.stdout, /<RUN_MODE>interactive<\/RUN_MODE>[\s\S]*grill-with-docs/);
    assert.match(disabled.stdout, /<RUN_MODE_ROOT>/);
    writeFileSync(join(configRoot, 'stage-config.json'), '{');
    const invalid = spawnSync(process.execPath, [script], options);
    assert.equal(invalid.status, 0);
    assert.match(invalid.stdout, /autorun 配置阻塞[\s\S]*不得猜测 autorun 状态或发起用户交互/);
    assert.match(spawnSync(process.execPath, [script, 'not/absolute'], options).stdout, /未提供绝对项目根目录/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('入口声明注入块、运行模式总则与全部交互点双分支', () => {
  const entry = readFileSync(join(plugin, 'skills', 'cos-feature-design', 'SKILL.md'), 'utf8');
  assert.match(entry, /node "\$\{CLAUDE_PLUGIN_ROOT\}\/skills\/cos-feature-design\/scripts\/read-autorun-override\.mjs"/);
  assert.doesNotMatch(entry, /\$\{CLAUDE_SKILL_DIR\}/);
  assert.doesNotMatch(entry, /\$\{CLAUDE_PROJECT_DIR\}/);
  assert.match(entry, /## 运行模式与授权边界/);
  assert.match(entry, /若结果为 `autorun 配置阻塞`，立即返回 `blocked`/);
  assert.match(entry, /只约束 `interactive` 分支/);
  assert.doesNotMatch(entry, /不推断 autorun 授权/);
  assert.match(entry, /`autorun=false`：加载并完整执行 `cospowers-master:grill-with-docs`/);
  assert.match(entry, /`autorun=true`：不加载 `cospowers-master:grill-with-docs`、`grilling` 或 `domain-modeling`/);
  assert.match(entry, /不输出问题、不请求确认或等待回复/);
  assert.match(entry, /写 approval: confirmed 及确认摘要/);
  assert.match(entry, /approval: autorun_simulated/);
  assert.match(entry, /needs_user_decision：`autorun=false` 回到澄清和统一确认/);
  assert.match(entry, /failed，包含 user_decision[^\n]*`autorun=true` 按覆盖规则代理完成/);
  assert.match(entry, /`autorun=true` 时不等待用户：完成同等检查后直接返回 `completed`/);
  assert.match(entry, /代理确认不能模拟或代替 V 的质量通过/);
});

test('FD-PRE 机械门接受 autorun_simulated 方案确认', () => fixture(({ context, plan, outputRoot, internal }) => {
  writeFileSync(join(internal, 'plan.json'), JSON.stringify(plan));
  writeFileSync(join(outputRoot, '方案选型.md'), '---\napproval: autorun_simulated\n---\n# 方案\n', 'utf8');
  assert.ok(!has(runCheck('plan', context), 'APPROVAL'));
  for (const file of outputs) writeFileSync(join(outputRoot, file), file.endsWith('yaml') ? 'openapi: 3.0.3\npaths: {}' : '# 内容');
  assert.ok(!has(runCheck('output', context), 'APPROVAL'));
  writeFileSync(join(outputRoot, '方案选型.md'), '---\napproval: confirmed\n---\n# 方案\n', 'utf8');
  assert.ok(!has(runCheck('plan', context), 'APPROVAL'));
  writeFileSync(join(outputRoot, '方案选型.md'), '---\napproval: pending\n---\n# 方案\n', 'utf8');
  assert.ok(has(runCheck('plan', context), 'APPROVAL'));
}));

test('模板、公共合同、P 前置与标准文档声明 autorun 确认枚举', () => {
  const template = readFileSync(join(masterTemplates, '方案选型.md'), 'utf8');
  assert.match(template, /approval: pending/);
  assert.match(template, /`autorun_simulated`/);
  const contracts = readFileSync(join(plugin, 'skills', 'cos-feature-design', 'references', 'contracts.md'), 'utf8');
  assert.match(contracts, /approval: pending \/ confirmed \/ autorun_simulated/);
  assert.match(contracts, /代理确认后同样更新/);
  assert.match(readFileSync(join(plugin, 'skills', 'plan-feature-design', 'SKILL.md'), 'utf8'), /confirmed 或 autorun_simulated/);
  const flow = readFileSync(join(repoRoot, 'docs', 'standards', 'feature-design-stage-flow.md'), 'utf8');
  assert.doesNotMatch(flow, /不读取 `stage-config\.json` 的 `autorun`/);
  assert.match(flow, /autorun_simulated/);
  assert.match(flow, /用户决策代理/);
});

// ===== 执行验证修复项的合同 token（desk-check 报告 P1-P4/M1-M9）=====

test('P1/P2/P3/P4b/M3-M9 修复 token 全部落位', () => {
  const contracts = readFileSync(join(plugin, 'skills/cos-feature-design/references/contracts.md'), 'utf8');
  const entry = readFileSync(join(plugin, 'skills/cos-feature-design/SKILL.md'), 'utf8');
  const review = readFileSync(join(plugin, 'skills/evaluate-feature-design/references/review.md'), 'utf8');
  const evaluate = readFileSync(join(plugin, 'skills/evaluate-feature-design/SKILL.md'), 'utf8');
  const reviewer = readFileSync(join(plugin, 'skills/review-feature-design/SKILL.md'), 'utf8');
  const fmea = readFileSync(join(plugin, 'skills/analyze-feature-fmea/SKILL.md'), 'utf8');
  const discover = readFileSync(join(plugin, 'skills/discover-feature-design-context/SKILL.md'), 'utf8');
  // P1：index 批准例外
  assert.ok(contracts.includes('用户确认后由主流程更新'), 'P1 写者表须声明 index 状态字段例外');
  assert.ok(entry.includes('写者表的唯一例外'), 'P1 入口须呼应例外');
  // P2：分片命名
  for (const body of [contracts, evaluate, reviewer]) assert.ok(body.includes('review-<checkId>.md'), 'P2 三处须定义 checkId 命名');
  // P3：user_decision 不得低于 Error
  assert.ok(review.includes('至少为 Error'), 'P3 须规定 user_decision severity 下限');
  assert.ok(review.includes('user_decision'));
  // P4(b)：AP 以查表为准
  assert.ok(fmea.includes('以查表结果为准') || fmea.includes('以查表为准'), 'P4b FMEA 须声明以查表为准');
  // M4：Explore 不可用分支
  for (const body of [entry, evaluate, discover]) assert.ok(body.includes('Explore 不可用'), 'M4 三处须有不可用处置');
  // M5：evaluate 写入落点
  assert.ok(evaluate.includes('internal/reviews/round-N/'), 'M5 evaluate 写入须有落点');
  // M6：I18N 规范引用与 MySQL 适用范围
  assert.ok(review.includes('I18N_规范.md'), 'M6 评审须引用 I18N_规范');
  assert.ok(review.includes('仅 MySQL 引擎适用'), 'M6 MySQL 规范须标注适用范围');
  // M7：runId 字符集
  assert.ok(contracts.includes('仅限字母、数字、连字符与下划线'), 'M7 runId 须约束字符集');
  // M3：invalid 分支
  assert.ok(entry.includes('invalid'), 'M3 入口结果表须覆盖 invalid');
  // M8：措辞
  assert.ok(!entry.includes('暂停该批'), 'M8 应为「本轮」而非「该批」');
  // M9：FD-PRE failed 轮计入预算
  assert.match(entry, /FD-PRE[^\n]*计入|计入[^\n]*FD-PRE/u, 'M9 须注明 FD-PRE failed 轮计入预算');
});

test('四个运行脚本的 skill 全部声明 node 执行权限（M2 对称）', () => {
  for (const dir of ['cos-feature-design', 'evaluate-feature-design', 'plan-feature-design', 'execute-feature-design']) {
    const fm = frontmatterOf(join(plugin, 'skills', dir, 'SKILL.md'));
    assert.match(fm, /^allowed-tools: .*Bash\(node \*\)/m, dir);
  }
});

test('qianliu-ipd 交付物目录表登记 3-feature-design（M1）', () => {
  const skill = readFileSync(join(repoRoot, 'plugins/cospowers-qianliu-ipd/skills/cos-qianliu-ipd/SKILL.md'), 'utf8');
  assert.ok(skill.includes('3-feature-design'), 'M1 目录表须含 3-feature-design');
});

// ===== 产物根解析：paths.mjs 与 docsRoot =====

const pathsModule = join(plugin, 'scripts', 'paths.mjs');

test('没有阶段产物根在 paths 模块之外被拼装', () => {
  // 阶段目录以 `N-` 开头；`.cospowers/templates|rules/3-feature-design/...` 不属于产物根拼装。
  const assembled = [
    /\.cospowers[\/\\"',\s]*docs[\/\\"',\s]*\d+-[a-z]/u,
    /["']\.cospowers["'][\s,]*["']docs["'][\s,]*["']\d+-/u
  ];
  const offenders = [];
  for (const entry of readdirSync(plugin, { recursive: true })) {
    const file = join(plugin, entry);
    if (!/\.(?:md|mjs|js)$/u.test(entry) || !statSync(file).isFile()) continue;
    const relative = entry.split(/[\\/]/).join('/');
    if (relative === 'scripts/paths.mjs' || relative.startsWith('tests/')) continue;
    if (assembled.some(pattern => pattern.test(readFileSync(file, 'utf8')))) offenders.push(relative);
  }
  assert.deepEqual(offenders, [], '只有 scripts/paths.mjs 可以拼装本阶段产物根');

  const paths = readFileSync(pathsModule, 'utf8');
  assert.match(paths, /const STAGE_DIR = "3-feature-design";/u);
  assert.match(paths, /const DEFAULT_DOCS_ROOT = \["\.cospowers", "docs"\];/u);
});

test('paths 模块按项目配置解析产物根，非法值回落默认根', () => {
  const root = mkdtempSync(join(tmpdir(), 'feature-design-paths-'));
  const config = join(root, '.cospowers', 'cospowers.config.json');
  mkdirSync(dirname(config), { recursive: true });
  const defaultStageRoot = join(root, '.cospowers', 'docs', '3-feature-design');
  const resolveStageRoot = () => {
    const completed = spawnSync(process.execPath, [pathsModule, '--project-root', root], { encoding: 'utf8' });
    assert.equal(completed.status, 0, completed.stderr);
    return JSON.parse(completed.stdout);
  };
  const configure = value => writeFileSync(config, JSON.stringify({ paths: { docsRoot: value } }));
  try {
    assert.deepEqual(resolveStageRoot(), {
      projectRoot: root,
      docsRoot: join(root, '.cospowers', 'docs'),
      stageRoot: defaultStageRoot
    });
    configure('artifacts/cospowers');
    assert.deepEqual(resolveStageRoot(), {
      projectRoot: root,
      docsRoot: join(root, 'artifacts', 'cospowers'),
      stageRoot: join(root, 'artifacts', 'cospowers', '3-feature-design')
    });
    for (const illegal of ['', '../outside', '/absolute', 'C:/escape', 'artifacts//cospowers', 'artifacts/cospowers/', '.', ' artifacts/cospowers', '${ROOT}/docs']) {
      configure(illegal);
      assert.equal(resolveStageRoot().stageRoot, defaultStageRoot, `docsRoot ${JSON.stringify(illegal)} 必须回落默认根`);
    }
    writeFileSync(config, '{');
    assert.equal(resolveStageRoot().stageRoot, defaultStageRoot, '配置文件不可读时回落默认根');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('自定义 docsRoot 下三条机械命令使用 stage-first 布局', () => fixture(({ context, plan, outputRoot, internal, root }) => {
  writeFileSync(join(internal, 'plan.json'), JSON.stringify(plan));
  for (const file of outputs) writeFileSync(join(outputRoot, file), file.endsWith('yaml') ? 'openapi: 3.0.3\npaths: {}' : '# 内容');
  writeFileSync(join(internal, 'evaluation.json'), JSON.stringify(report()));
  for (const command of ['plan', 'output', 'report']) {
    const result = spawnSync(process.execPath, [join(plugin, 'scripts/check-design.mjs'), command, '--run', context.runId, '--project', context.projectRoot, '--requirements', context.requirementsPath, ...(command === 'report' ? ['--round', '1'] : [])], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(JSON.parse(result.stdout).status, 'valid');
  }
  assert.equal(outputRoot, join(root, 'artifacts', 'cospowers', '3-feature-design', 'output', context.runId));
  assert.equal(internal, join(root, 'artifacts', 'cospowers', '3-feature-design', 'internal'));
  assert.ok(!existsSync(join(root, '.cospowers', 'docs')), '自定义产物根下不得创建默认产物根');

  const legacyInternal = join(root, '.cospowers', 'docs', '3-feature-design', 'internal');
  mkdirSync(legacyInternal, { recursive: true });
  writeFileSync(join(legacyInternal, 'plan.json'), JSON.stringify(plan));
  rmSync(join(internal, 'plan.json'));
  const rejected = spawnSync(process.execPath, [join(plugin, 'scripts/check-design.mjs'), 'plan', '--run', context.runId, '--project', context.projectRoot, '--requirements', context.requirementsPath], { encoding: 'utf8' });
  assert.equal(rejected.status, 1);
  assert.ok(has(JSON.parse(rejected.stdout).issues, 'JSON'), '不能回查默认根下的 Plan');
}, { docsRoot: 'artifacts/cospowers' }));

test('入口下发解析后的产物根，脚本自行解析而不接收路径参数', () => {
  const entry = readFileSync(join(plugin, 'skills', 'cos-feature-design', 'SKILL.md'), 'utf8');
  const contracts = readFileSync(join(plugin, 'skills', 'cos-feature-design', 'references', 'contracts.md'), 'utf8');
  assert.match(entry, /`node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/paths\.mjs"`/u);
  assert.match(entry, /取得 `projectRoot`、`docsRoot`、`stageRoot` 三个绝对路径/u);
  assert.match(entry, /本次调用全程复用，不重新解析/u);
  assert.match(entry, /output\/<runId>\//u);
  assert.match(entry, /<docsRoot>\/2-system-requirements\/output\//u);
  assert.match(contracts, /output\/<runId>\//u);
  assert.match(contracts, /`stageRoot = <docsRoot>\/3-feature-design`/u);
  assert.doesNotMatch(`${entry}\n${contracts}`, /--stage-root|--docs-root/u);

  const script = readFileSync(join(plugin, 'scripts', 'check-design.mjs'), 'utf8');
  assert.match(script, /import \{ stageRootFor \} from '\.\/paths\.mjs';/u);
  assert.match(script, /stageRootFor\(projectRoot\)/u);
  assert.doesNotMatch(script, /\.cospowers/u);

  const standard = readFileSync(join(repoRoot, 'docs', 'standards', 'feature-design-stage-flow.md'), 'utf8');
  assert.match(standard, /^outputRoot = <stageRoot>\/output\/<runId>\/$/mu);
  assert.match(standard, /`stageRoot = <docsRoot>\/3-feature-design`/u);
  assert.doesNotMatch(standard, /\.cospowers\/docs\/3-feature-design/u);
});

test('项目根不可读时报告 PROJECT 而不抛出', () => fixture(({ context }) => {
  const missing = join(context.projectRoot, 'no-such-root');
  assert.equal(bindings(missing, context.runId, context.requirementsPath)[0]?.code, 'PROJECT');
  for (const command of ['plan', 'output', 'report']) {
    assert.equal(runCheck(command, { ...context, projectRoot: missing })[0]?.code, 'PROJECT');
  }
  assert.ok(bindings(undefined, undefined, undefined).length);
}));
