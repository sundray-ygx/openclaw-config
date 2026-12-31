'use strict';

/**
 * cospowers-micro-design 契约测试。
 *
 * 用 node:test 编写，可被仓库根 `npm test`（node --test）自动发现。
 * 覆盖清单一致性、skill 集合与文体、配置可达性、schema 结构、
 * 脚本端到端行为，以及与 cospowers-master 的 stage-config 集成。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PLUGIN = path.resolve(__dirname, '..');
const REPOSITORY = path.resolve(PLUGIN, '..', '..');
const SKILLS = path.join(PLUGIN, 'skills');
const MASTER_HOOK = path.join(REPOSITORY, 'plugins', 'cospowers-master', 'hooks', 'sync-template.mjs');

const ENTRY_SKILL = 'cos-micro-design';
const EXPECTED_SKILLS = {
  'cos-micro-design': true,
  'discover-micro-design-context': false,
  'prepare-micro-design-brief': false,
  'plan-micro-design': false,
  'execute-micro-design': false,
  'micro-design-evaluator': false,
};

const read = (file) => fs.readFileSync(file, 'utf8');
const readJson = (file) => JSON.parse(read(file));

function frontmatter(file) {
  const lines = read(file).split(/\r?\n/);
  assert.equal(lines[0], '---', `${file} 必须以 frontmatter 起始`);
  const end = lines.indexOf('---', 1);
  assert.ok(end > 0, `${file} 的 frontmatter 未闭合`);
  const meta = {};
  for (const line of lines.slice(1, end)) {
    const hit = /^([A-Za-z-]+):\s*(.*)$/.exec(line);
    if (hit) meta[hit[1]] = hit[2].trim();
  }
  return meta;
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function tempProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'micro-design-'));
  fs.mkdirSync(path.join(root, '.cospowers', 'docs', '4-micro-design', 'internal'), {
    recursive: true,
  });
  return root;
}

function runScript(script, args, options = {}) {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', ...options });
  let payload = null;
  try {
    payload = JSON.parse(result.stdout);
  } catch {
    /* 非 JSON 输出时保留 null，由断言给出上下文 */
  }
  return { code: result.status, payload, stdout: result.stdout, stderr: result.stderr };
}

// --- 1. 清单与配置 ---

test('插件内全部 JSON 可解析', () => {
  const jsonFiles = walk(PLUGIN).filter((file) => file.endsWith('.json'));
  assert.ok(jsonFiles.length >= 3, '插件应至少包含 plugin.json、cospowers.config.json 与 schema');
  for (const file of jsonFiles) assert.doesNotThrow(() => readJson(file), `${file} 不是合法 JSON`);
});

test('plugin.json 字段集合恰好五项', () => {
  const manifest = readJson(path.join(PLUGIN, '.claude-plugin', 'plugin.json'));
  assert.deepEqual(Object.keys(manifest).sort(), ['author', 'description', 'keywords', 'name', 'version']);
  assert.equal(manifest.name, 'cospowers-micro-design');
  assert.deepEqual(Object.keys(manifest.author), ['name']);
  assert.ok(Array.isArray(manifest.keywords) && manifest.keywords.length > 0);
  assert.ok(manifest.description.length <= 1024);
});

test('清单、marketplace 与插件配置三方一致', () => {
  const manifest = readJson(path.join(PLUGIN, '.claude-plugin', 'plugin.json'));
  const config = readJson(path.join(PLUGIN, 'cospowers.config.json'));
  const marketplace = readJson(path.join(REPOSITORY, '.claude-plugin', 'marketplace.json'));
  const entry = marketplace.plugins.find((plugin) => plugin.name === 'cospowers-micro-design');

  assert.ok(entry, 'marketplace.json 缺少 cospowers-micro-design 条目');
  assert.equal(config._version, manifest.version, 'cospowers.config.json._version 必须随 plugin.json 同步升版');
  assert.equal(entry.version, manifest.version);
  assert.equal(manifest.description, entry.description, 'marketplace description 必须与 plugin.json 逐字一致');
  assert.equal(entry.source, './plugins/cospowers-micro-design');

  // codex marketplace 条目同样受版本一致性约束（与 module/overall-design 同款）
  const codexMarketplace = readJson(path.join(REPOSITORY, '.codex-plugin', 'marketplace.json'));
  const codexEntry = codexMarketplace.plugins.find((plugin) => plugin.name === 'cospowers-micro-design');
  assert.ok(codexEntry, 'codex marketplace 缺少 cospowers-micro-design 条目');
  assert.equal(codexEntry.version, manifest.version);
  assert.equal(codexEntry.source, './plugins/cospowers-micro-design');
});

test('cospowers.config.json 键集合精确且路径全部可达', () => {
  const config = readJson(path.join(PLUGIN, 'cospowers.config.json'));
  assert.deepEqual(Object.keys(config).sort(), [
    '_version',
    'evaluators',
    'rules',
    'templates',
  ]);
  assert.deepEqual(Object.keys(config.templates).sort(), ['micro-design', 'micro-design-brief']);
  assert.deepEqual(Object.keys(config.rules).sort(), [
    'authoring',
    'confirmedScopeContract',
    'evaluationChecklists',
    'scaleBoundary',
  ]);
  assert.equal(config.evaluators['micro-design'], 'cospowers-micro-design:micro-design-evaluator');

  // 模板与规则统一指向项目根 .cospowers/，运行时由主控从插件同步初始副本
  const masterTemplates = path.join(REPOSITORY, 'plugins', 'cospowers-master', 'templates');
  for (const relative of Object.values(config.templates)) {
    assert.match(
      relative,
      /^\.cospowers\/templates\/5-micro-design\//,
      `模板路径必须指向项目根 .cospowers/templates/5-micro-design/：${relative}`,
    );
    const seed = path.join(masterTemplates, relative.replace(/^\.cospowers\/templates\//, ''));
    assert.ok(fs.existsSync(seed), `master templates 缺少种子：${relative}`);
  }

  // 规则与清单由主控同步到项目根，运行时按项目根解析，种子随 master 插件分发
  const masterRules = path.join(REPOSITORY, 'plugins', 'cospowers-master', 'rules');
  const rulePaths = [
    config.rules.authoring,
    config.rules.confirmedScopeContract,
    config.rules.scaleBoundary,
    ...config.rules.evaluationChecklists,
  ];
  for (const relative of rulePaths) {
    assert.match(
      relative,
      /^\.cospowers\/rules\/5-micro-design\//,
      `规则路径必须指向项目根 .cospowers/rules/5-micro-design/：${relative}`,
    );
    assert.ok(fs.existsSync(path.join(masterRules, relative.replace(/^\.cospowers\/rules\//, ''))), `master rules 缺少种子：${relative}`);
  }
});

test('master rules 种子恰好包含 5-micro-design 的三份清单与三份规则', () => {
  const seed = path.join(REPOSITORY, 'plugins', 'cospowers-master', 'rules', '5-micro-design');
  const expected = [
    'checklists/design-doc-standards.md',
    'checklists/dfx-baseline.md',
    'checklists/test-case-quality.md',
    'rules/authoring-rules.md',
    'rules/confirmed-scope-contract.md',
    'rules/scale-boundary.md',
  ];
  for (const file of expected) {
    assert.ok(fs.existsSync(path.join(seed, file)), `master rules 缺少 5-micro-design/${file}`);
  }
});

test('master 规则种子与插件本地 references 逐字一致', () => {
  const seedDir = path.join(REPOSITORY, 'plugins', 'cospowers-master', 'rules', '5-micro-design');
  const localDir = path.join(SKILLS, ENTRY_SKILL, 'references');
  for (const file of [
    'checklists/design-doc-standards.md',
    'checklists/dfx-baseline.md',
    'checklists/test-case-quality.md',
    'rules/authoring-rules.md',
    'rules/confirmed-scope-contract.md',
    'rules/scale-boundary.md',
  ]) {
    assert.equal(
      read(path.join(seedDir, file)),
      read(path.join(localDir, file)),
      `master 规则种子与插件本地 references 不一致：${file}（运行时 .cospowers/rules 以 master 种子为准）`,
    );
  }
});

test('阶段插件不得携带 hooks 或 openai.yaml，并提供 Codex 元数据', () => {
  assert.equal(fs.existsSync(path.join(PLUGIN, 'hooks')), false, 'hooks 只允许 master 插件拥有');
  const claudeManifest = readJson(path.join(PLUGIN, '.claude-plugin', 'plugin.json'));
  const codexManifest = readJson(path.join(PLUGIN, '.codex-plugin', 'plugin.json'));
  assert.equal(codexManifest.name, claudeManifest.name);
  assert.equal(codexManifest.version, claudeManifest.version);
  assert.equal(codexManifest.skills, './skills/');
  assert.equal(walk(PLUGIN).filter((file) => path.basename(file) === 'openai.yaml').length, 0);
});

// --- 2. skill 集合与文体 ---

test('skill 集合精确等于六个且只有一个用户入口', () => {
  const found = {};
  for (const dir of fs.readdirSync(SKILLS)) {
    const file = path.join(SKILLS, dir, 'SKILL.md');
    assert.ok(fs.existsSync(file), `${dir} 缺少 SKILL.md`);
    const meta = frontmatter(file);
    assert.equal(meta.name, dir, `${dir} 的 frontmatter name 必须与目录名一致`);
    found[meta.name] = meta['user-invocable'] !== 'false';
  }
  assert.deepEqual(found, EXPECTED_SKILLS);
});

test('agents 目录以短名注册主流程委派的全部 subagent 类型', () => {
  const agentsDir = path.join(PLUGIN, 'agents');
  const expected = {
    discovery: 'discover-micro-design-context',
    'prepare-brief': 'prepare-micro-design-brief',
    plan: 'plan-micro-design',
    execute: 'execute-micro-design',
    evaluator: 'micro-design-evaluator',
    'knowledge-search': null,
  };
  const main = read(path.join(SKILLS, ENTRY_SKILL, 'SKILL.md'));
  for (const [agent, skill] of Object.entries(expected)) {
    const file = path.join(agentsDir, `${agent}.md`);
    assert.ok(fs.existsSync(file), `缺少 agent 文件：${agent}.md`);
    const meta = frontmatter(file);
    assert.equal(meta.name, agent, `${agent} 的 frontmatter name 必须与文件名一致`);
    if (skill === null) {
      assert.equal(meta.skills, undefined, `${agent} 不得预加载本地 skill（跨插件 skill 由 body 经 Skill 工具加载）`);
    } else {
      assert.equal(meta.skills, skill, `${agent} 必须预加载 ${skill}`);
    }
    assert.ok(main.includes(`cospowers-micro-design:${agent}`), `主流程未委派 ${agent}`);
  }

  // 任何 agent 若绑定 .cospowers/docs 阶段目录，必须使用 stageRoot 编号 4-micro-design，
  // 与主流程 stageRoot 一致；5-micro-design 仅用于规则/模板种子。
  for (const file of fs.readdirSync(agentsDir).filter((name) => name.endsWith('.md'))) {
    const body = read(path.join(agentsDir, file));
    assert.ok(!body.includes('docs/5-micro-design'), `${file} 不得绑定 docs/5-micro-design（stageRoot 为 4-micro-design）`);
  }
});

test('主流程 SKILL.md 满足文体与长度约束', () => {
  const main = read(path.join(SKILLS, ENTRY_SKILL, 'SKILL.md'));
  assert.ok(main.split(/\r?\n/).length <= 240, '主流程 SKILL.md 不得超过 240 行');
  assert.ok((main.match(/\*\*⛔ 硬关卡 ——/g) || []).length >= 3, '主流程至少需要 3 个硬关卡');
  assert.match(main, /^1\. \*\*[^*]+\*\*$/m, '主流程需使用编号步骤格式');
  for (const token of ['<HARD-GATE>', '**Core principle:**', '## Completion', '## Resources']) {
    assert.ok(!main.includes(token), `主流程不得包含旧式段落 ${token}`);
  }
});

test('主流程声明自动执行块与阶段路径', () => {
  const main = read(path.join(SKILLS, ENTRY_SKILL, 'SKILL.md'));
  assert.ok(main.includes('```!'), '主流程需包含自动执行块');
  assert.ok(
    main.includes('node "${CLAUDE_PLUGIN_ROOT}/skills/cos-micro-design/scripts/read-autorun-override.mjs"'),
    '主流程需逐字声明 autorun 覆盖脚本路径',
  );
  assert.ok(main.includes('`stageRoot = <docsRoot>/4-micro-design`'), '主流程需绑定 stageRoot');
  assert.ok(main.includes('微型设计说明书.md'), '主流程需声明正式产物路径');
});

test('主流程铸造 runId 并统一声明 output/<runId> 唯一路径', () => {
  const main = read(path.join(SKILLS, ENTRY_SKILL, 'SKILL.md'));
  assert.ok(main.includes('YYYY-MM-DD-<project>-NN'), 'runId 需采用上游 TR2 同款格式 YYYY-MM-DD-<project>-NN');
  assert.ok(main.includes('两位补零'), 'runId 序号需两位补零');
  assert.ok(main.includes('stageRoot/output/<runId>/微型设计说明书.md'), '主流程需声明 output/<runId> 唯一路径');
  assert.ok(!main.includes('output/YYYY-MM-DD-<project>/微型设计说明书.md'), '主流程不得再写无序号输出路径');

  const plan = read(path.join(SKILLS, 'plan-micro-design', 'SKILL.md'));
  assert.ok(plan.includes('output/<runId>/微型设计说明书.md'), 'Plan 需记录 output/<runId> 唯一路径');

  const authoring = read(path.join(SKILLS, ENTRY_SKILL, 'references', 'rules', 'authoring-rules.md'));
  const seed = read(path.join(REPOSITORY, 'plugins', 'cospowers-master', 'rules', '5-micro-design', 'rules', 'authoring-rules.md'));
  assert.ok(authoring.includes('stageRoot/output/<runId>/微型设计说明书.md'), '插件 authoring-rules 需声明 output/<runId>');
  assert.ok(seed.includes('stageRoot/output/<runId>/微型设计说明书.md'), 'master 种子 authoring-rules 需声明 output/<runId>');
});

test('主流程步骤顺序为 规模判定 → grilling → PEV → 阶段完成', () => {
  const main = read(path.join(SKILLS, ENTRY_SKILL, 'SKILL.md'));
  const order = ['判定规模与改动类型', 'grilling', '硬关卡 —— PEV 启动', '硬关卡 —— 阶段完成'];
  const positions = order.map((token) => main.indexOf(token));
  for (const [index, position] of positions.entries()) {
    assert.notEqual(position, -1, `主流程缺少标记：${order[index]}`);
    if (index > 0) assert.ok(position > positions[index - 1], `步骤顺序错误：${order[index]} 应在 ${order[index - 1]} 之后`);
  }
});

test('主流程对上游产物原位只读、不复制进 input/', () => {
  const main = read(path.join(SKILLS, ENTRY_SKILL, 'SKILL.md'));
  assert.ok(main.includes('原位只读'), '主流程需声明对上游产物原位只读');
  assert.ok(!main.includes('input/upstream-'), '主流程不得把上游产物复制进 input/');
  assert.ok(main.includes('resolve-upstream-input.mjs'), '主流程需声明上游解析脚本');
});

test('resolve-upstream-input.mjs 解析已发布 TR1/TR2 并拒绝符号链接', () => {
  const script = path.join(SKILLS, ENTRY_SKILL, 'scripts', 'resolve-upstream-input.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'micro-design-upstream-'));

  const make = (relative, content = '# 上游产物\n') => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, 'utf8');
    return file;
  };

  make('.cospowers/docs/2-system-requirements/output/2026-08-28-demo-01/ch01-需求.md');
  make('.cospowers/docs/2-system-requirements/output/2026-08-28-demo-02/ch01-需求.md');
  const tr2 = runScript(script, ['--project-root', root, '--stage', 'system-requirements']);
  assert.equal(tr2.code, 0, `TR2 解析应成功：${tr2.stdout}${tr2.stderr}`);
  assert.equal(tr2.payload.found, true);
  assert.equal(tr2.payload.latest.runId, '2026-08-28-demo-02');
  assert.equal(tr2.payload.runs.length, 2);
  assert.ok(tr2.payload.latest.source.startsWith(root), '绑定路径必须落在项目根内');

  make('.cospowers/docs/1-user-requirements/output/2026-08-28-demo-requirements.md');
  const tr1 = runScript(script, ['--project-root', root, '--stage', 'user-requirements']);
  assert.equal(tr1.code, 0, `TR1 解析应成功：${tr1.stdout}${tr1.stderr}`);
  assert.equal(tr1.payload.found, true);
  assert.equal(tr1.payload.latest.runId, '2026-08-28-demo-requirements.md');

  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'micro-design-bare-'));
  const none = runScript(script, ['--project-root', bare, '--stage', 'system-requirements']);
  assert.equal(none.code, 0);
  assert.equal(none.payload.found, false);

  const badStage = runScript(script, ['--project-root', root, '--stage', 'overall-design']);
  assert.equal(badStage.code, 1, '不支持的 stage 必须拒绝');

  // output 目录为符号链接时 fail-closed（Windows 无权限创建 junction 时跳过）
  const linkRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'micro-design-link-'));
  fs.mkdirSync(path.join(linkRoot, '.cospowers', 'docs', '2-system-requirements'), { recursive: true });
  const external = fs.mkdtempSync(path.join(os.tmpdir(), 'micro-design-outside-'));
  fs.writeFileSync(path.join(external, 'ch01.md'), 'x', 'utf8');
  try {
    fs.symlinkSync(external, path.join(linkRoot, '.cospowers', 'docs', '2-system-requirements', 'output'), 'junction');
  } catch {
    // 当前环境无符号链接创建权限，跳过符号链接断言
    fs.rmSync(linkRoot, { recursive: true, force: true });
    fs.rmSync(external, { recursive: true, force: true });
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(bare, { recursive: true, force: true });
    return;
  }
  const linked = runScript(script, ['--project-root', linkRoot, '--stage', 'system-requirements']);
  assert.equal(linked.code, 1, 'output 为符号链接时必须拒绝解析');
  assert.ok(linked.stderr.includes('符号链接') || linked.stderr.includes('越过项目根'), `应给出失败原因：${linked.stderr}`);

  fs.rmSync(linkRoot, { recursive: true, force: true });
  fs.rmSync(external, { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(bare, { recursive: true, force: true });
});

test('主流程不得自行加载下一阶段入口能力', () => {
  const main = read(path.join(SKILLS, ENTRY_SKILL, 'SKILL.md'));
  assert.ok(
    !main.includes('cospowers-decompose:cos-task-decompose'),
    '阶段收尾必须返回成功交由主控调度，不得直接加载下一阶段 skill',
  );
  assert.ok(main.includes('由主控写入阶段状态并调度下一阶段'), '主流程需明确交由主控调度');
});

test('最终评审保留发布流程并与 PEV 解耦', () => {
  const main = read(path.join(SKILLS, ENTRY_SKILL, 'SKILL.md'));
  const contract = '进入最终评审后，之前的阶段流程结束。用户要求修改时，主流程只澄清本次修改，直接修改正式说明书，展示修改结果并继续等待用户最终确认；不创建 finding，不修改既有 Evaluation，不更新账本修订号，不重新进入 Plan、Execute 或 Verify。用户最终确认后继续“发布确认并报告阶段完成”。';
  assert.ok(main.includes('## 评审与发布'));
  assert.ok(main.includes('10. **最终评审**'));
  assert.ok(main.includes(contract));
  assert.ok(main.includes('11. **发布确认并报告阶段完成**'));
  assert.ok(main.includes('由主控写入阶段状态并调度下一阶段'));
  assert.match(main, /^allowed-tools: .*Write Edit/m);
});

test('内部 skill 满足文体约束', () => {
  const banned = [
    '## Outcome',
    '## Input contract',
    '## Decision boundary',
    '## Procedure',
    '## Verification',
    '## Stop conditions',
    '**Core principle:**',
  ];
  for (const dir of Object.keys(EXPECTED_SKILLS).filter((name) => name !== ENTRY_SKILL)) {
    const body = read(path.join(SKILLS, dir, 'SKILL.md'));
    assert.ok(body.includes('## 目标'), `${dir} 缺少 ## 目标`);
    assert.ok(body.includes('## 返回'), `${dir} 缺少 ## 返回`);
    assert.match(body, /^1\. \*\*[^*]+\*\* ——/m, `${dir} 需使用内部 skill 的步骤格式`);
    for (const token of banned) assert.ok(!body.includes(token), `${dir} 不得包含旧式段落 ${token}`);
  }
});

test('autorun 覆盖脚本与 cospowers-requirements 逐字一致', () => {
  const mine = fs.readFileSync(path.join(SKILLS, ENTRY_SKILL, 'scripts', 'read-autorun-override.mjs'));
  const origin = fs.readFileSync(
    path.join(REPOSITORY, 'plugins', 'cospowers-requirements', 'skills', 'cos-user-requirement', 'scripts', 'read-autorun-override.mjs'),
  );
  assert.ok(mine.equals(origin), 'autorun 覆盖脚本必须与 requirements 版逐字一致');
});

// --- 3. 质量门与模板 ---

test('evaluation.schema.json 固定维度、红线与锚点格式', () => {
  const schema = readJson(path.join(SKILLS, 'micro-design-evaluator', 'references', 'evaluation.schema.json'));
  for (const key of ['status', 'score', 'grade', 'reviewRounds', 'contentRevision', 'scan', 'redlines', 'dimensions', 'findings']) {
    assert.ok(schema.required.includes(key), `schema 顶层缺少必填字段 ${key}`);
  }
  assert.deepEqual(Object.keys(schema.properties.dimensions.properties).sort(), [
    'aiNativeDocQuality',
    'anchorConservation',
    'changeDetailPrecision',
    'impactCompleteness',
    'testCaseExecutability',
  ]);
  assert.equal(schema.properties.redlines.minItems, 4);
  assert.equal(schema.properties.redlines.maxItems, 4);
  assert.deepEqual(schema.properties.redlines.items.properties.id.enum, ['R1', 'R2', 'R3', 'R4']);

  const finding = schema.properties.findings.items;
  assert.deepEqual(finding.properties.route.enum, ['execute_repair', 'user_decision']);
  assert.equal(finding.properties.id.pattern, '^ISSUE-[0-9]{3,}$');
  assert.equal(finding.properties.affectedAnchors.items.pattern, '^MD-[0-9]{3,}$');
});

test('quality-rules.json 与 quality-gate.md 常量一致', () => {
  const references = path.join(SKILLS, 'micro-design-evaluator', 'references');
  const rules = readJson(path.join(references, 'quality-rules.json'));
  const gate = read(path.join(references, 'quality-gate.md'));

  assert.deepEqual(rules.severityDeduction, { Critical: 40, Error: 20, Warning: 8 });
  assert.equal(rules.pass.minScore, 80);
  assert.deepEqual(rules.pass.allowedGrades, ['A', 'B']);
  assert.equal(rules.rules.length, rules.requiredRuleCount);
  assert.equal(rules.dimensions.reduce((sum, entry) => sum + entry.weight, 0), 1);
  assert.deepEqual(rules.redlines.map((entry) => entry.id), ['R1', 'R2', 'R3', 'R4']);

  for (const token of ['40', '20', '8', '95', '80', '65', '≥80']) {
    assert.ok(gate.includes(token), `quality-gate.md 缺少常量 ${token}`);
  }
  for (const entry of rules.dimensions) {
    assert.ok(gate.includes(entry.key), `quality-gate.md 缺少维度键 ${entry.key}`);
  }
});

test('说明书模板保留 2.x 全部章节并新增锚点映射表', () => {
  const template = read(path.join(REPOSITORY, 'plugins', 'cospowers-master', 'templates', '5-micro-design', 'micro-design-template.md'));
  for (const heading of [
    '## 高密度摘要',
    '# 1. 介绍',
    '## 1.4 需求锚点映射表',
    '# 2. 模块方案概述',
    '# 3. 模块详细设计',
    '## 3.1 补丁/移植型修改明细',
    '## 3.2 功能型改动设计',
    '# 4. 关联分析',
    '## 4.2 DFX 影响评估',
    '# 5. 关键测试用例',
    '# 6. 变更控制',
    '## 附录：文档完成自检清单',
  ]) {
    assert.ok(template.includes(heading), `模板缺少章节 ${heading}`);
  }
  assert.ok(template.includes('MD-001'), '模板需给出 MD 锚点示例');
  for (const dimension of ['安全性', '可靠性', '性能', '可运维性', '可测试性', '兼容性', '隐私/数据安全']) {
    assert.ok(template.includes(dimension), `模板 DFX 表缺少维度 ${dimension}`);
  }
});

test('Brief 模板覆盖九个章节', () => {
  const brief = read(path.join(REPOSITORY, 'plugins', 'cospowers-master', 'templates', '5-micro-design', 'micro-design-brief-template.md'));
  for (const heading of [
    '## 1. 本次改动一句话',
    '## 2. 规模判定',
    '## 3. 改动类型判定',
    '## 4. 需求锚点清单',
    '## 5. 涉及模块与文件范围',
    '## 6. 全局强约束',
    '## 7. 适用 DFX 七维结论',
    '## 8. 验收口径',
    '## 9. 外部过程证据',
  ]) {
    assert.ok(brief.includes(heading), `Brief 模板缺少章节 ${heading}`);
  }
});

// --- 4. 脚本端到端 ---

const VALID_BRIEF = `# 微设简报

## 1. 本次改动一句话

修复配置下发时文件描述符泄露问题。

## 2. 规模判定

| 判据 | 结论 | 证据 |
|---|---|---|
| 是否单模块 | 是 | 防火墙模块，属 fw-daemon 服务 |
| 是否涉及跨模块交互 | 否 | 仅改函数内部，接口契约不变 |
| 范围是否小 | 是 | Bug 修复类功能增强 |

**判定结论：** eligible

## 3. 改动类型判定

**判定结论：** patch

## 4. 需求锚点清单

### 4.1 目标项（target）

| 锚点 | 需求描述 | 改动位置（模块 + 文件 + 函数）或落点 | 可执行验证点 | status |
|---|---|---|---|---|
| MD-001 | 修复文件描述符泄露 | 防火墙模块 /daemon/fw/fwserver.c : send_rule | 下发 100 次 fd 不增长 | unmapped |

### 4.2 排除项（excluded）

| 锚点 | 需求描述 | 用户决定与原因 | status |
|---|---|---|---|
| MD-002 | 重构规则存储结构 | 用户决定不纳入本次，属独立重构需求 | excluded_confirmed |

### 4.3 延期项（deferred）

| 锚点 | 需求描述 | 用户决定与原因 | status |
|---|---|---|---|

## 5. 涉及模块与文件范围

| 模块 | 仓库/服务 | 涉及文件或目录 | 是否本次改动 |
|---|---|---|---|
| 防火墙模块 | fw-daemon | /daemon/fw/fwserver.c | 是 |

## 6. 全局强约束

不得改变配置下发的对外行为。

## 7. 适用 DFX 七维结论

| DFX 维度 | 是否适用 | 结论与依据 | 关联锚点 |
|---|---|---|---|
| 安全性 | 不适用 | 不涉及鉴权与输入来源变化 | 无 |
| 可靠性 | 适用 | 修复资源泄露 | MD-001 |
| 性能 | 不适用 | 不改变热点路径复杂度 | 无 |
| 可运维性 | 不适用 | 不新增配置项与日志 | 无 |
| 可测试性 | 适用 | 需新增 fd 计数观测手段 | MD-001 |
| 兼容性 | 不适用 | 接口契约不变 | 无 |
| 隐私/数据安全 | 不适用 | 不涉及数据采集与存储 | 无 |

## 8. 验收口径

| 验收项 | 判定标准 | 关联锚点 |
|---|---|---|
| fd 不泄露 | 下发 100 次后 fd 数量与初始一致 | MD-001 |

## 9. 外部过程证据

| 证据类型 | 状态 | 说明 |
|---|---|---|
| 客户验证 | [待确认：尚未开展] | |
| 协作共识（跨团队沟通） | 不适用：单模块内改动 | |
| 技术评审或预研 | [待确认：尚未开展] | |
| 法务或质量证明 | 不适用：不涉及合规项 | |
`;

test('validate-micro-brief.mjs 接受合法 Brief 并拒绝缺陷 Brief', () => {
  const script = path.join(SKILLS, ENTRY_SKILL, 'scripts', 'validate-micro-brief.mjs');
  const root = tempProject();
  const brief = path.join(root, '.cospowers', 'docs', '4-micro-design', 'internal', 'micro-design-brief.md');

  fs.writeFileSync(brief, VALID_BRIEF, 'utf8');
  const good = runScript(script, ['--project-root', root]);
  assert.equal(good.code, 0, `合法 Brief 应通过校验，实际输出：${good.stdout}${good.stderr}`);
  assert.equal(good.payload.status, 'passed');
  assert.equal(good.payload.anchors.target, 1);
  assert.equal(good.payload.anchors.excluded, 1);

  fs.writeFileSync(brief, VALID_BRIEF.replace('防火墙模块 /daemon/fw/fwserver.c : send_rule', ''), 'utf8');
  const unmapped = runScript(script, ['--project-root', root]);
  assert.equal(unmapped.code, 1);
  assert.ok(unmapped.payload.issues.some((issue) => issue.code === 'ANCHOR_UNMAPPED'));

  fs.writeFileSync(brief, VALID_BRIEF.replace('| 兼容性 | 不适用 | 接口契约不变 | 无 |', '| 兼容性 |  |  | 无 |'), 'utf8');
  const dfx = runScript(script, ['--project-root', root]);
  assert.equal(dfx.code, 1);
  assert.ok(dfx.payload.issues.some((issue) => issue.code === 'DFX_CONCLUSION_MISSING'));

  fs.writeFileSync(brief, VALID_BRIEF.replace('**判定结论：** eligible', ''), 'utf8');
  const verdict = runScript(script, ['--project-root', root]);
  assert.equal(verdict.code, 1);
  assert.ok(verdict.payload.issues.some((issue) => issue.code === 'SCALE_VERDICT_MISSING'));

  fs.rmSync(root, { recursive: true, force: true });
});

test('validate-micro-design-evaluation.mjs 强制结论一致性', () => {
  const script = path.join(SKILLS, 'micro-design-evaluator', 'scripts', 'validate-micro-design-evaluation.mjs');
  const rules = readJson(path.join(SKILLS, 'micro-design-evaluator', 'references', 'quality-rules.json'));
  const root = tempProject();
  const reportPath = path.join(root, '.cospowers', 'docs', '4-micro-design', 'internal', 'micro-design-evaluation.json');

  const baseline = () => ({
    status: 'passed',
    score: 100,
    grade: 'A',
    reviewRounds: 1,
    contentRevision: 1,
    scan: {
      mechanicalCheck: 'passed',
      requiredRuleCount: rules.requiredRuleCount,
      completedRuleIds: rules.rules.map((rule) => rule.id),
    },
    redlines: ['R1', 'R2', 'R3', 'R4'].map((id) => ({ id, triggered: false, evidence: `${id} 判据已核对，未触发` })),
    dimensions: Object.fromEntries(rules.dimensions.map((entry) => [entry.key, { weight: entry.weight, score: 100 }])),
    findings: [],
  });

  const check = (mutate) => {
    const report = baseline();
    mutate(report);
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
    return runScript(script, ['--project-root', root]);
  };

  const good = check(() => {});
  assert.equal(good.code, 0, `合法报告应通过，实际输出：${good.stdout}${good.stderr}`);

  const redline = check((report) => {
    report.redlines[3].triggered = true;
  });
  assert.equal(redline.code, 1);
  assert.ok(redline.payload.issues.some((issue) => issue.code === 'REDLINE_GRADE'));

  const openError = check((report) => {
    report.findings.push({
      id: 'ISSUE-001',
      severity: 'Error',
      route: 'execute_repair',
      location: '§5.1',
      summary: '用例缺少断言',
      evidence: '预期结果写“功能正常”',
    });
  });
  assert.equal(openError.code, 1);
  assert.ok(openError.payload.issues.some((issue) => issue.code === 'PASS_INCONSISTENT'));

  const partialScan = check((report) => {
    report.scan.completedRuleIds = report.scan.completedRuleIds.slice(0, 10);
  });
  assert.equal(partialScan.code, 1);
  assert.ok(partialScan.payload.issues.some((issue) => issue.code === 'RULE_SCAN_INCOMPLETE'));

  const weight = check((report) => {
    report.dimensions.anchorConservation.weight = 0.25;
  });
  assert.equal(weight.code, 1);
  assert.ok(weight.payload.issues.some((issue) => issue.code === 'DIMENSION_WEIGHT'));

  const decision = check((report) => {
    report.status = 'failed';
    report.findings.push({
      id: 'ISSUE-002',
      severity: 'Critical',
      route: 'user_decision',
      location: '§3.1',
      summary: '改动位置存在两个候选',
      evidence: 'Brief 未唯一确定修改函数',
    });
  });
  assert.equal(decision.code, 1);
  assert.ok(decision.payload.issues.some((issue) => issue.code === 'USER_DECISION_OPTIONS'));

  // schema additionalProperties:false —— 各层未知字段必须拒绝
  const extraTop = check((report) => {
    report.extraneous = true;
  });
  assert.equal(extraTop.code, 1);
  assert.ok(extraTop.payload.issues.some((issue) => issue.code === 'UNKNOWN_FIELD' && issue.location === 'report.extraneous'));

  const extraFinding = check((report) => {
    report.status = 'failed';
    report.findings.push({
      id: 'ISSUE-003',
      severity: 'Warning',
      route: 'execute_repair',
      location: '§4.2',
      summary: 'DFX 结论依据不充分',
      evidence: '结论与判据不符',
      fabricated: '未知字段',
    });
  });
  assert.equal(extraFinding.code, 1);
  assert.ok(
    extraFinding.payload.issues.some((issue) => issue.code === 'UNKNOWN_FIELD' && issue.location === 'findings[0].fabricated'),
    `应拒绝 finding 未知字段：${extraFinding.stdout}`,
  );

  const extraDimension = check((report) => {
    report.dimensions.changeDetailPrecision.note2 = '未知字段';
  });
  assert.equal(extraDimension.code, 1);
  assert.ok(
    extraDimension.payload.issues.some(
      (issue) => issue.code === 'UNKNOWN_FIELD' && issue.location === 'dimensions.changeDetailPrecision.note2',
    ),
  );

  // 报告非 JSON 对象 → 输入不可用（blocked），不裸抛异常
  fs.writeFileSync(reportPath, JSON.stringify([1, 2, 3]), 'utf8');
  const shape = runScript(script, ['--project-root', root]);
  assert.equal(shape.code, 2);
  assert.equal(shape.payload.code, 'REPORT_SHAPE');

  // 规则数据缺失/损坏 → blocked 而非裸抛异常（退出码 1 的 RETRY 语义外）
  const rulesPath = path.join(SKILLS, 'micro-design-evaluator', 'references', 'quality-rules.json');
  fs.renameSync(rulesPath, `${rulesPath}.bak`);
  try {
    fs.writeFileSync(reportPath, JSON.stringify(baseline()), 'utf8');
    const noRules = runScript(script, ['--project-root', root]);
    assert.equal(noRules.code, 2);
    assert.equal(noRules.payload.code, 'RULES_UNREADABLE');
  } finally {
    fs.renameSync(`${rulesPath}.bak`, rulesPath);
  }

  fs.rmSync(root, { recursive: true, force: true });
});

// --- 5. 与 master 的 stage-config 集成 ---

test('sync-template 本地回退注册 2 种 micro SOP 变体且不改动 incremental', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'micro-design-hook-'));
  // IPD_TOKEN_PATH 指向不存在的文件：强制 IPD 拉取失败，验证 stage-config.json 的本地创建
  // 仅在「IPD 拉取失败后」的本地回退路径中发生（sync-template.mjs 的既有规则）。
  const result = spawnSync(process.execPath, [MASTER_HOOK], {
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, IPD_TOKEN_PATH: path.join(root, 'no-such-token') },
  });
  assert.equal(result.status, 0);

  const config = readJson(path.join(root, '.cospowers', 'stage-config.json'));
  assert.equal(config.kind, 'cospowers-stage-config');

  const incremental = config.sops.find((sop) => sop.id === 'incremental');
  assert.deepEqual(incremental.stages, [
    'system-requirements',
    'module-design',
    'task-decompose',
    'tdd-init',
    'tdd-coding',
  ], 'micro SOP 的加入不得改动 incremental');

  // micro 变体共 2 种：micro（直入微设）与 micro-sysreq（系统需求上游）。
  // micro-usereq / micro-fullreq 为预留变体，需要时由用户在 stage-config 中自行开启。
  const expectedMicro = {
    'micro-sysreq': ['system-requirements', 'micro-design', 'task-decompose', 'tdd-init', 'tdd-coding'],
    micro: ['micro-design', 'task-decompose', 'tdd-init', 'tdd-coding'],
  };
  for (const [id, stages] of Object.entries(expectedMicro)) {
    const sop = config.sops.find((item) => item.id === id);
    assert.ok(sop, `stage-config 缺少 micro SOP 变体 ${id}`);
    assert.deepEqual(sop.stages, stages, `${id} 的阶段序列不符`);
  }
  assert.deepEqual(config.stages['micro-design'], {
    name: '微型设计',
    entrySkill: 'cos-micro-design',
  });

  const ids = config.sops.map((sop) => sop.id);
  assert.equal(new Set(ids).size, ids.length, 'SOP id 必须唯一');
  for (const stage of config.sops.flatMap((sop) => sop.stages)) {
    assert.ok(config.stages[stage], `SOP 引用了未定义的阶段 ${stage}`);
    assert.ok(config.stages[stage].name && config.stages[stage].entrySkill);
  }

  fs.rmSync(root, { recursive: true, force: true });
});

test('micro SOP 的入口 skill 与本插件 user-invocable 入口一致', () => {
  const entry = frontmatter(path.join(SKILLS, ENTRY_SKILL, 'SKILL.md'));
  assert.equal(entry.name, ENTRY_SKILL);
  assert.equal(entry['user-invocable'], undefined, '入口 skill 默认 user-invocable，不显式声明');
  assert.ok(read(MASTER_HOOK).includes(`entrySkill: 'cos-micro-design'`));
});

// --- 6. S3 卫生项（2026-08-26 review）---

test('主流程与账本契约将 micro-fullreq/micro-usereq 标注为预留变体', () => {
  const main = read(path.join(SKILLS, ENTRY_SKILL, 'SKILL.md'));
  assert.ok(main.includes('预留变体'), '主流程需标注未内置 SOP 为预留变体');
  assert.ok(main.includes('micro-fullreq') && main.includes('micro-usereq'), '主流程仍需覆盖预留变体的上游映射');
  assert.ok(main.includes('stage-config'), '预留变体需说明在 stage-config 自定义开启');

  const contract = read(path.join(SKILLS, ENTRY_SKILL, 'references', 'rules', 'confirmed-scope-contract.md'));
  const seed = read(path.join(REPOSITORY, 'plugins', 'cospowers-master', 'rules', '5-micro-design', 'rules', 'confirmed-scope-contract.md'));
  assert.ok(contract.includes('预留变体'), '账本契约需标注预留变体');
  assert.ok(seed.includes('预留变体'), 'master 种子账本契约需标注预留变体');
});

test('codex marketplace 的 micro-design 描述与 claude 侧一致且无 frozen 承诺', () => {
  const claude = readJson(path.join(REPOSITORY, '.claude-plugin', 'marketplace.json'));
  const codex = readJson(path.join(REPOSITORY, '.codex-plugin', 'marketplace.json'));
  const claudeEntry = claude.plugins.find((plugin) => plugin.name === 'cospowers-micro-design');
  const codexEntry = codex.plugins.find((plugin) => plugin.name === 'cospowers-micro-design');
  assert.ok(claudeEntry && codexEntry, '两份 marketplace 均应包含 cospowers-micro-design');
  assert.equal(codexEntry.description, claudeEntry.description, 'codex 描述必须与 claude 侧逐字一致');
  assert.ok(!codexEntry.description.includes('frozen'), '描述不得承诺冻结副本（实现不生成冻结副本）');
});

test('brief 模板 status 链与账本契约一致且无 frozen 终态', () => {
  const template = read(path.join(REPOSITORY, 'plugins', 'cospowers-master', 'templates', '5-micro-design', 'micro-design-brief-template.md'));
  assert.ok(
    template.includes('`unmapped` → `brief_confirmed` → `implemented` → `verified`'),
    '模板需声明账本 status 链',
  );
  assert.ok(!template.includes('frozen'), '模板不得含账本契约之外的 frozen 终态');
});

// --- 7. 产物根解析：paths.mjs 与 docsRoot ---

const PATHS_MODULE = path.join(PLUGIN, 'scripts', 'paths.mjs');
// 阶段目录以 `N-` 开头；`.cospowers/templates|rules/5-micro-design/...` 不属于产物根拼装。
const ASSEMBLED_STAGE_ROOT = /\.cospowers[\/\\"',\s]*docs[\/\\"',\s]*\d+-[a-z]/u;
const ASSEMBLED_STAGE_ROOT_SEGMENTS = /["']\.cospowers["'][\s,]*["']docs["'][\s,]*["']\d+-/u;

test('没有阶段产物根在 paths 模块之外被拼装', () => {
  const offenders = [];
  for (const file of walk(PLUGIN)) {
    if (!/\.(?:md|mjs|js)$/u.test(file) || !fs.statSync(file).isFile()) continue;
    const relative = path.relative(PLUGIN, file).split(path.sep).join('/');
    if (relative === 'scripts/paths.mjs' || relative.startsWith('tests/')) continue;
    const body = read(file);
    if (ASSEMBLED_STAGE_ROOT.test(body) || ASSEMBLED_STAGE_ROOT_SEGMENTS.test(body)) offenders.push(relative);
  }
  assert.deepEqual(offenders, [], '只有 scripts/paths.mjs 可以拼装本阶段产物根');

  const paths = read(PATHS_MODULE);
  assert.match(paths, /const STAGE_DIR = "4-micro-design";/u);
  assert.match(paths, /context\.resolveDocsRoot/u);
});

test('paths 模块以 docsRoot 配置为基座，非法配置回落默认根', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'micro-design-paths-'));
  const config = path.join(root, '.cospowers', 'cospowers.config.json');
  fs.mkdirSync(path.dirname(config), { recursive: true });
  const defaultStageRoot = path.join(root, '.cospowers', 'docs', '4-micro-design');
  const configStageRoot = path.join(root, 'artifacts', 'cospowers', 'docs', '4-micro-design');
  const resolveStageRoot = () => {
    const completed = spawnSync(process.execPath, [PATHS_MODULE, '--project-root', root], { encoding: 'utf8' });
    assert.equal(completed.status, 0, completed.stderr);
    return JSON.parse(completed.stdout);
  };
  const configure = (value) => fs.writeFileSync(config, JSON.stringify({ paths: { docsRoot: value } }));

  try {
    assert.deepEqual(resolveStageRoot(), {
      projectRoot: root,
      feature: null,
      docsRoot: path.join(root, '.cospowers', 'docs'),
      stageRoot: defaultStageRoot,
    });
    configure('artifacts/cospowers');
    assert.deepEqual(resolveStageRoot(), {
      projectRoot: root,
      feature: null,
      docsRoot: path.join(root, '.cospowers', 'docs'),
      stageRoot: configStageRoot,
    });
    for (const illegal of ['', '../outside', '/absolute', 'C:/escape', 'artifacts//cospowers', 'artifacts/cospowers/', '.', ' artifacts/cospowers', '${ROOT}/docs']) {
      configure(illegal);
      assert.equal(resolveStageRoot().stageRoot, defaultStageRoot, `docsRoot ${JSON.stringify(illegal)} 必须回落默认根`);
    }
    fs.writeFileSync(config, '{');
    assert.equal(resolveStageRoot().stageRoot, defaultStageRoot, '配置文件不可读时回落默认根');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('配置 docsRoot 时三个脚本都落在同一棵配置根', () => {
  const briefScript = path.join(SKILLS, ENTRY_SKILL, 'scripts', 'validate-micro-brief.mjs');
  const reportScript = path.join(SKILLS, 'micro-design-evaluator', 'scripts', 'validate-micro-design-evaluation.mjs');
  const upstreamScript = path.join(SKILLS, ENTRY_SKILL, 'scripts', 'resolve-upstream-input.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'micro-design-docsroot-'));
  fs.mkdirSync(path.join(root, '.cospowers'), { recursive: true });
  fs.writeFileSync(
    path.join(root, '.cospowers', 'cospowers.config.json'),
    JSON.stringify({ paths: { docsRoot: 'artifacts/cospowers' } }),
  );
  const stageRoot = path.join(root, 'artifacts', 'cospowers', 'docs', '4-micro-design');
  fs.mkdirSync(path.join(stageRoot, 'internal'), { recursive: true });

  try {
    fs.writeFileSync(path.join(stageRoot, 'internal', 'micro-design-brief.md'), VALID_BRIEF, 'utf8');
    const brief = runScript(briefScript, ['--project-root', root]);
    assert.equal(brief.code, 0, `配置根下的合法 Brief 应通过：${brief.stdout}${brief.stderr}`);
    assert.equal(brief.payload.brief, path.join(stageRoot, 'internal', 'micro-design-brief.md'));

    // 空报告本身不合格，但足以证明脚本读的是配置树里的那一份
    fs.writeFileSync(path.join(stageRoot, 'internal', 'micro-design-evaluation.json'), '{}', 'utf8');
    const report = runScript(reportScript, ['--project-root', root]);
    assert.equal(report.code, 1, `配置根下的报告应被读取并判为不合格：${report.stdout}${report.stderr}`);
    assert.equal(report.payload.report, path.join(stageRoot, 'internal', 'micro-design-evaluation.json'));

    const tr2 = path.join(root, 'artifacts', 'cospowers', 'docs', '2-system-requirements', 'output', '2026-08-28-demo-01');
    fs.mkdirSync(tr2, { recursive: true });
    fs.writeFileSync(path.join(tr2, 'ch01-需求.md'), '# 上游产物\n', 'utf8');
    const upstream = runScript(upstreamScript, ['--project-root', root, '--stage', 'system-requirements']);
    assert.equal(upstream.code, 0, `配置根下的 TR2 应解析成功：${upstream.stdout}${upstream.stderr}`);
    assert.equal(upstream.payload.found, true);
    assert.ok(
      upstream.payload.latest.source.startsWith(path.join(root, 'artifacts', 'cospowers', 'docs')),
      `上游来源必须落在配置根内：${upstream.payload.latest.source}`,
    );

    assert.ok(!fs.existsSync(path.join(root, '.cospowers', 'docs', '4-micro-design')), '写入落在配置根而非默认根');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('入口解析一次产物根并下发，子 skill 与 agent 不自行拼装阶段路径', () => {
  const main = read(path.join(SKILLS, ENTRY_SKILL, 'SKILL.md'));
  assert.ok(main.includes('node "${CLAUDE_PLUGIN_ROOT}/scripts/paths.mjs"'), '主流程需运行本插件 paths 模块');
  assert.ok(main.includes('`projectRoot`、`docsRoot`、`stageRoot`'), '主流程需取得三个根');
  assert.ok(!ASSEMBLED_STAGE_ROOT.test(main), '主流程不得再拼装阶段产物根');

  for (const file of [
    path.join(SKILLS, 'discover-micro-design-context', 'SKILL.md'),
    path.join(SKILLS, 'prepare-micro-design-brief', 'SKILL.md'),
    path.join(SKILLS, 'plan-micro-design', 'SKILL.md'),
    path.join(SKILLS, 'execute-micro-design', 'SKILL.md'),
    path.join(SKILLS, 'micro-design-evaluator', 'SKILL.md'),
    path.join(PLUGIN, 'agents', 'knowledge-search.md'),
  ]) {
    const body = read(file);
    assert.ok(body.includes('`stageRoot` 按原值使用，不重新拼接'), `${file} 需按原值使用下发的 stageRoot`);
    assert.ok(!ASSEMBLED_STAGE_ROOT.test(body), `${file} 不得拼装产物根`);
  }

  for (const script of [
    path.join(SKILLS, ENTRY_SKILL, 'scripts', 'validate-micro-brief.mjs'),
    path.join(SKILLS, ENTRY_SKILL, 'scripts', 'resolve-upstream-input.mjs'),
    path.join(SKILLS, 'micro-design-evaluator', 'scripts', 'validate-micro-design-evaluation.mjs'),
  ]) {
    const body = read(script);
    assert.ok(body.includes('../../../scripts/paths.mjs'), `${script} 需从 paths 模块解析产物根`);
    assert.ok(!ASSEMBLED_STAGE_ROOT_SEGMENTS.test(body), `${script} 不得自行拼接产物根`);
  }
});

test('项目根不可读时保持 exit 2 而不抛出', () => {
  const missing = path.join(os.tmpdir(), 'micro-design-missing-root');
  for (const script of [
    path.join(SKILLS, ENTRY_SKILL, 'scripts', 'validate-micro-brief.mjs'),
    path.join(SKILLS, 'micro-design-evaluator', 'scripts', 'validate-micro-design-evaluation.mjs'),
  ]) {
    const result = runScript(script, ['--project-root', missing]);
    assert.equal(result.code, 2, `${script} 应保持 exit 2：${result.stdout}${result.stderr}`);
    assert.equal(result.payload && result.payload.code, 'PROJECT_ROOT_NOT_FOUND', `${script} 应报告 PROJECT_ROOT_NOT_FOUND`);
  }
});

test('项目根传相对路径仍可用，传文件时干净失败', () => {
  const briefScript = path.join(SKILLS, ENTRY_SKILL, 'scripts', 'validate-micro-brief.mjs');
  const upstreamScript = path.join(SKILLS, ENTRY_SKILL, 'scripts', 'resolve-upstream-input.mjs');
  const root = tempProject();

  // 相对根与绝对根等价：产物根解析不得因为根不是绝对路径而拒绝
  fs.writeFileSync(path.join(root, '.cospowers', 'docs', '4-micro-design', 'internal', 'micro-design-brief.md'), VALID_BRIEF, 'utf8');
  const relative = runScript(briefScript, ['--project-root', '.'], { cwd: root });
  assert.equal(relative.code, 0, `相对项目根应照常解析：${relative.stdout}${relative.stderr}`);
  assert.equal(relative.payload.status, 'passed');
  assert.ok(
    relative.payload.brief.endsWith(path.join('4-micro-design', 'internal', 'micro-design-brief.md')),
    `相对根必须解析到同一棵产物树：${relative.payload.brief}`,
  );

  // 项目根指向文件：resolveDocsRoot 只接受目录，必须 fail closed 而不是抛未捕获异常
  const file = path.join(root, 'not-a-directory');
  fs.writeFileSync(file, 'x', 'utf8');
  const bad = runScript(upstreamScript, ['--project-root', file, '--stage', 'system-requirements']);
  assert.equal(bad.code, 1, `非法项目根应以 exit 1 结束：${bad.stdout}${bad.stderr}`);
  assert.equal(bad.stdout, '', '失败时不得输出半截 JSON');
  assert.ok(!bad.stderr.includes('TypeError'), `不得抛未捕获异常：${bad.stderr}`);
  assert.ok(bad.stderr.trim().length > 0, '应给出失败原因');

  fs.rmSync(root, { recursive: true, force: true });
});
