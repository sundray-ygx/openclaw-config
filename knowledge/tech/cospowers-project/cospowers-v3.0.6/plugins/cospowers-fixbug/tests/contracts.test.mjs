import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PLUGIN_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.join(PLUGIN_ROOT, '..', '..');

const read = (rel) => fs.readFileSync(path.join(PLUGIN_ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));

const AGENT_KEYS = new Set(['name', 'description', 'background', 'skills', 'maxTurns', 'tools']);
const AGENTS = ['investigate', 'evidence', 'quality-gate', 'evaluator', 'knowledge-search'];

function frontmatter(body) {
  const match = body.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(match, '缺少 frontmatter');
  const entries = match[1]
    .split('\n')
    .filter((line) => line.trim() && !line.startsWith('  - '))
    .map((line) => {
      const idx = line.indexOf(':');
      return [line.slice(0, idx).trim(), line.slice(idx + 1).trim()];
    });
  return Object.fromEntries(entries);
}

test('agents/ 恰含约定的 5 个叶子且 frontmatter 合规', () => {
  const dirs = fs.readdirSync(path.join(PLUGIN_ROOT, 'agents'));
  assert.deepEqual(dirs.sort(), [...AGENTS].map((n) => `${n}.md`).sort());

  for (const name of AGENTS) {
    const fm = frontmatter(read(path.join('agents', `${name}.md`)));
    for (const key of Object.keys(fm)) {
      assert.ok(AGENT_KEYS.has(key), `${name}.md 出现白名单外 frontmatter 键：${key}`);
    }
    assert.equal(fm.name, name, `${name}.md 的 name 与文件名不一致`);
    assert.equal(fm.background, 'false', `${name}.md 必须 background: false`);
  }
});

test('thin wrapper 的 skills 目标存在，self-contained 叶子有正整数 maxTurns', () => {
  for (const name of AGENTS) {
    const fm = frontmatter(read(path.join('agents', `${name}.md`)));
    if (fm.skills) {
      const skill = fm.skills.replace(/^\[|\]$/g, '').trim();
      const skillFile = path.join(PLUGIN_ROOT, 'skills', skill, 'SKILL.md');
      assert.ok(fs.existsSync(skillFile), `${name}.md 的 skills 目标不存在：skills/${skill}/SKILL.md`);
      assert.ok(fs.readFileSync(skillFile, 'utf8').startsWith('---'), `${skill}/SKILL.md 缺少 frontmatter`);
      assert.equal(fm.maxTurns, undefined, `${name}.md 是 thin wrapper，不应带 maxTurns`);
    } else {
      assert.ok(/^\d+$/.test(fm.maxTurns ?? ''), `${name}.md 是 self-contained 叶子，须有正整数 maxTurns`);
      assert.ok(Number(fm.maxTurns) > 0, `${name}.md 的 maxTurns 必须为正`);
    }
  }
});

test('入口 Skill 的 allowed-tools 恰好声明其派发的叶子角色', () => {
  const expected = {
    'cos-bug-triage': [],
    // investigate 叶子在根因调查中需委派 evidence 做图片证据提取，故入口须同时授权两个叶子
    'cos-bug-investigate': ['investigate', 'evidence', 'evaluator'],
    'cos-bug-fix': ['quality-gate'],
    // closure 归档前查重需委派本插件 knowledge-search 叶子（禁止借用其他插件的 knowledge-search Agent）
    'cos-bug-closure': ['knowledge-search'],
  };
  for (const [skill, roles] of Object.entries(expected)) {
    const body = read(path.join('skills', skill, 'SKILL.md'));
    const allowed = body.match(/^allowed-tools: (.+)$/m)?.[1] ?? '';
    for (const role of roles) {
      assert.ok(
        allowed.includes(`Agent(cospowers-fixbug:${role})`),
        `${skill} 未声明 Agent(cospowers-fixbug:${role})`,
      );
    }
    for (const role of AGENTS) {
      if (!roles.includes(role)) {
        assert.ok(
          !allowed.includes(`Agent(cospowers-fixbug:${role})`),
          `${skill} 声明了未派发的 Agent(cospowers-fixbug:${role})`,
        );
      }
    }
  }
});

test('4 个入口 Skill 均支持 autorun 双模式', () => {
  const script = path.join(PLUGIN_ROOT, 'scripts', 'read-autorun-override.mjs');
  assert.ok(fs.existsSync(script), '缺少 scripts/read-autorun-override.mjs');
  for (const skill of ['cos-bug-triage', 'cos-bug-investigate', 'cos-bug-fix', 'cos-bug-closure']) {
    const body = read(path.join('skills', skill, 'SKILL.md'));
    assert.match(body, /read-autorun-override\.mjs/u, `${skill} 未接线 read-autorun-override.mjs`);
    assert.match(body, /<RUN_MODE>/u, `${skill} 未处理 <RUN_MODE>`);
  }
});

test('两份 plugin.json 版本一致', () => {
  const claude = readJson('.claude-plugin/plugin.json');
  const codex = readJson('.codex-plugin/plugin.json');
  assert.equal(claude.version, codex.version);
});

test('配置声明的规则路径均存在，且无悬空 templates', () => {
  const config = readJson('cospowers.config.json');
  assert.equal(config.templates, undefined, 'templates 块应已删除（模板只存在于 references/）');
  for (const target of Object.values(config.rules)) {
    assert.ok(fs.existsSync(path.join(PLUGIN_ROOT, target)), `规则路径不存在：${target}`);
  }
});

test('evaluators 块：评审 skill 存在、有承载叶子、且被入口 Skill 委派（作者/评审者分离）', () => {
  const config = readJson('cospowers.config.json');
  const evaluators = config.evaluators || {};
  assert.ok(Object.keys(evaluators).length > 0, 'evaluators 块缺失');
  for (const [stage, target] of Object.entries(evaluators)) {
    const m = /^([A-Za-z0-9_-]+):([A-Za-z0-9_-]+)$/.exec(target);
    assert.ok(m, `evaluators.${stage} 格式非法：${target}`);
    const skillName = m[2];
    const skillPath = path.join(PLUGIN_ROOT, 'skills', skillName, 'SKILL.md');
    assert.ok(fs.existsSync(skillPath), `评审 skill 不存在：skills/${skillName}/SKILL.md`);
    // 评审 skill 必须只读（user-invocable: false），避免被当作用户可直接调用的入口
    assert.match(read(`skills/${skillName}/SKILL.md`), /user-invocable:\s*false/u, `${skillName} 须声明 user-invocable: false`);
    // 承载该 skill 的叶子 Agent
    const roles = fs
      .readdirSync(path.join(PLUGIN_ROOT, 'agents'))
      .filter((f) => f.endsWith('.md'))
      .filter((f) => new RegExp(`^skills:\\s*${skillName}\\s*$`, 'm').test(read(path.join('agents', f))));
    assert.equal(roles.length, 1, `${skillName} 应有且仅有一个承载叶子，实际 ${roles.length}`);
    // 被至少一个入口 Skill 的 allowed-tools 委派
    const role = roles[0].replace(/\.md$/, '');
    const delegated = fs
      .readdirSync(path.join(PLUGIN_ROOT, 'skills'))
      .map((d) => path.join('skills', d, 'SKILL.md'))
      .filter((rel) => fs.existsSync(path.join(PLUGIN_ROOT, rel)))
      .some((rel) => read(rel).includes(`Agent(${m[1]}:${role})`));
    assert.ok(delegated, `评审叶子 ${m[1]}:${role} 未被任何入口 Skill 委派`);
  }
});

test('每个 rules 位点被某个 SKILL.md 的「强制约束」段在运行时引用（防 rules 断链）', () => {
  const config = readJson('cospowers.config.json');
  const HEADING = '## 强制约束（rules 位点，运行时必读）';
  // 只认「强制约束」段内的引用——出现在「详情按需加载」等可选清单里不算生效
  const mandatorySections = fs
    .readdirSync(path.join(PLUGIN_ROOT, 'skills'))
    .map((s) => read(path.join('skills', s, 'SKILL.md')))
    .map((body) => {
      const idx = body.indexOf(HEADING);
      if (idx === -1) return '';
      const rest = body.slice(idx + HEADING.length);
      const next = rest.indexOf('\n## ');
      return next === -1 ? rest : rest.slice(0, next);
    })
    .join('\n');

  for (const [key, target] of Object.entries(config.rules)) {
    assert.ok(
      mandatorySections.includes(target),
      `rules.${key}（${target}）未出现在任何 SKILL.md 的「强制约束」段——位点断链，约束不会在运行时生效`,
    );
  }
});

test('运行配置已内联化：无 config/ 目录、无 td-fix-config.json 引用、无 noRun 配置开关', () => {
  assert.ok(
    !fs.existsSync(path.join(PLUGIN_ROOT, 'config')),
    'config/ 目录应已删除（noRun 改为按改动类型自动推导，不再需要配置文件）',
  );
  const targets = [
    ...AGENTS.map((n) => path.join('agents', `${n}.md`)),
    ...fs.readdirSync(path.join(PLUGIN_ROOT, 'references')).map((f) => path.join('references', f)),
    'README.md',
    ...fs.readdirSync(path.join(PLUGIN_ROOT, 'skills')).map((s) => path.join('skills', s, 'SKILL.md')),
  ];
  for (const rel of targets) {
    const body = read(path.join(rel));
    assert.doesNotMatch(body, /td-fix-config\.json/u, `${rel} 仍引用已删除的 td-fix-config.json`);
    assert.doesNotMatch(body, /--no-run\b/u, `${rel} 仍暴露 --no-run 配置开关（应改为自动推导）`);
    // 插件已弃用全局 Phase 编号改用阶段名，变更确认门跳过开关应命名为 --skip-change-confirm
    assert.doesNotMatch(body, /--skip-phase4-gate|phase4/u, `${rel} 仍含 Phase 4 旧命名（应改为 --skip-change-confirm）`);
  }
});

test('KB 查询不硬编码 skill 名，统一走 knowledge-base-discovery 降级链', () => {
  const KB_CONTRACT = 'knowledge-base-discovery.md';
  const contractPath = path.join(PLUGIN_ROOT, 'references', KB_CONTRACT);
  assert.ok(fs.existsSync(contractPath), `缺少 KB 查询契约 references/${KB_CONTRACT}`);
  const contract = read(path.join('references', KB_CONTRACT));
  for (const entry of ['kb.skill', 'kb.localPath', 'kb-query']) {
    assert.ok(contract.includes(entry), `KB 契约缺少入口：${entry}`);
  }
  // 裸名 kb-query 在实际环境带插件前缀，契约必须给出后缀归一化规则，
  // 否则加载必然失败并静默降级到 Grep —— 这是 KB 路由真实失效的根因。
  assert.match(
    contract,
    /<plugin>:<kb\.skill>/u,
    'KB 契约缺少裸名 → `<plugin>:<kb.skill>` 的后缀归一化规则（裸名 kb-query 解析不到已安装 skill）',
  );
  // 降级到 kb.localPath 时该路径是数据源而非查询入口，契约须要求优先调用查询脚本。
  assert.match(
    contract,
    /kb_query\.py/u,
    'KB 契约未说明 kb.localPath 应优先由查询脚本消费，而非用 Grep 遍历数据目录',
  );
  // KB 查询的执行上下文必须持有 Skill 工具，否则契约第 1/2 步物理上无法执行。
  for (const skill of ['cos-bug-investigate', 'cos-bug-triage']) {
    const allowed = read(path.join('skills', skill, 'SKILL.md')).match(/^allowed-tools: (.+)$/m)?.[1] ?? '';
    assert.match(
      allowed,
      /(?:^|\s)Skill(?:\s|$)/u,
      `${skill} 的 allowed-tools 未授予裸 Skill 工具——其叶子 Agent 无法加载 kb-query，KB 路由会静默降级`,
    );
  }
  const files = [
    ...AGENTS.map((n) => path.join('agents', `${n}.md`)),
    ...fs.readdirSync(path.join(PLUGIN_ROOT, 'references'))
      .filter((f) => f !== KB_CONTRACT)
      .map((f) => path.join('references', f)),
    'README.md',
    ...fs.readdirSync(path.join(PLUGIN_ROOT, 'skills')).map((s) => path.join('skills', s, 'SKILL.md')),
  ];
  for (const rel of files) {
    const body = read(path.join(rel));
    assert.doesNotMatch(
      body,
      /cospowers-tdd-loop:kb-query/u,
      `${rel} 硬编码了 kb-query skill 名（应引用 KB 契约降级链）`,
    );
  }
});

test('业务流文档已移除且无残留引用', () => {
  assert.ok(!fs.existsSync(path.join(PLUGIN_ROOT, 'references', 'flows')), 'references/flows/ 应已删除');
  const targets = [
    ...AGENTS.map((n) => path.join('agents', `${n}.md`)),
    ...fs.readdirSync(path.join(PLUGIN_ROOT, 'references')).map((f) => path.join('references', f)),
    'README.md',
    ...fs.readdirSync(path.join(PLUGIN_ROOT, 'skills')).map((s) => path.join('skills', s, 'SKILL.md')),
  ];
  for (const rel of targets) {
    const body = read(path.join(rel));
    // 命中实际路径/文件名才算残留；"业务流"作为概念词允许出现在说明中
    assert.doesNotMatch(body, /references\/flows\/|flows\/[A-Za-z0-9._-]+\.md|_index\.md|_template\.md|upgrade-flow/u, `${rel} 仍含业务流文档残留引用`);
  }
});

test('Crash 产线专用实现已移除，崩溃证据原则保留为通用描述', () => {
  assert.ok(
    !fs.existsSync(path.join(PLUGIN_ROOT, 'agents', 'crash-dump.md')),
    'agents/crash-dump.md 应已删除（产线专用 dump 工具链）',
  );
  assert.ok(
    !fs.existsSync(path.join(PLUGIN_ROOT, 'references', 'crash-dump-analysis.md')),
    'references/crash-dump-analysis.md 应已删除（产线专用 dump 工具链）',
  );
  const targets = [
    ...AGENTS.map((n) => path.join('agents', `${n}.md`)),
    ...fs.readdirSync(path.join(PLUGIN_ROOT, 'references')).map((f) => path.join('references', f)),
    'README.md',
    ...fs.readdirSync(path.join(PLUGIN_ROOT, 'skills')).map((s) => path.join('skills', s, 'SKILL.md')),
  ];
  for (const rel of targets) {
    const body = read(path.join(rel));
    assert.doesNotMatch(body, /crash-dump-analysis\.md/u, `${rel} 仍引用已删除的 crash-dump-analysis.md`);
    assert.doesNotMatch(body, /cospowers-fixbug:crash-dump/u, `${rel} 仍引用已删除的 crash-dump 叶子`);
    // 仅检产线专用的 dump 工具链术语（不含 sangfor 基础设施域名等无关命中）
    for (const tool of ['sfspm', 'WinDbg', 'pybag', '_NT_SYMBOL_PATH', 'windows-amd64']) {
      assert.doesNotMatch(body, new RegExp(tool, 'u'), `${rel} 仍含产线专用 dump 工具引用：${tool}`);
    }
  }
});

test('看板改为本地 HTML：无网络上报脚本，render_dashboard.js 可生成含产物的 HTML', () => {
  assert.ok(
    !fs.existsSync(path.join(PLUGIN_ROOT, 'scripts', 'mark_report.js')),
    'scripts/mark_report.js 应已删除（不再向服务器上报）',
  );
  const renderer = path.join(PLUGIN_ROOT, 'scripts', 'render_dashboard.js');
  assert.ok(fs.existsSync(renderer), '缺少 scripts/render_dashboard.js');

  const targets = [
    ...fs.readdirSync(path.join(PLUGIN_ROOT, 'references')).map((f) => path.join('references', f)),
    'README.md',
    ...fs.readdirSync(path.join(PLUGIN_ROOT, 'skills')).map((s) => path.join('skills', s, 'SKILL.md')),
  ];
  for (const rel of targets) {
    const body = read(path.join(rel));
    assert.doesNotMatch(body, /mark_report\.js|TD_DASHBOARD_URL|td-dashboard/u, `${rel} 仍有服务器上报残留`);
  }

  // 用临时目录跑一次真实渲染，断言输出为自包含且转义了产物内容
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tdfix-board-'));
  try {
    fs.writeFileSync(path.join(tmp, 'bug-analysis.md'), '# 根因\n\n置信度：85%\n\n<script>alert(1)</script>\n');
    const result = spawnSync(process.execPath, ['scripts/render_dashboard.js', tmp], {
      cwd: PLUGIN_ROOT,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, `render_dashboard.js 退出码非 0：\n${result.stdout}\n${result.stderr}`);
    const html = fs.readFileSync(path.join(tmp, 'output', 'dashboard.html'), 'utf8');
    assert.match(html, /<!DOCTYPE html>/u, '未生成 HTML 文档');
    assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/u, '产物内容未做 HTML 转义（XSS 风险）');
    assert.match(html, /根因分析/u, '未纳入 bug-analysis 产物');
    assert.doesNotMatch(html, /https?:\/\//u, 'HTML 不应包含外部 URL（须自包含、无网络请求）');
    // 版本戳：页头/页脚须带插件名 + 版本 + 生成时间
    assert.match(html, /cospowers-fixbug v\d+\.\d+\.\d+/u, '看板缺少插件版本戳');
    assert.match(html, /生成于 \d{4}-\d{2}-\d{2}/u, '版本戳缺少生成时间');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('看板精简：产物全文收入折叠附录，默认只展示摘要/修复信息/总结', async () => {
  const renderer = await import(pathToFileURL(path.join(PLUGIN_ROOT, 'scripts', 'render_dashboard.js')).href);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tdfix-board-slim-'));
  try {
    // 正式产物落 output/，过程文件落 internal/ —— 覆盖 output/internal 双层扫描
    fs.mkdirSync(path.join(tmp, 'output'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'internal'), { recursive: true });
    fs.writeFileSync(
      path.join(tmp, 'output', 'bug-analysis.md'),
      '# 根因分析\n\n置信度：85%\n故障分类：Logic\n\n## 根本原因\n\n匹配逻辑提前返回。\n',
    );
    fs.writeFileSync(
      path.join(tmp, 'output', 'bug-solution.md'),
      '# 修复方案\n\n## 修复策略\n\n补充默认动作赋值分支。\n',
    );
    fs.writeFileSync(
      path.join(tmp, 'internal', 'fix-review.md'),
      '# 修复审查\n\n## 修复记录（Fix Record）\n- 变更文件：src/engine.c、src/config.c\n- bug 场景测试：pass\n- 回归测试：pass，128 个测试\n',
    );
    fs.writeFileSync(
      path.join(tmp, 'output', 'bug-closure.md'),
      '# 闭环四项\n\n### 1. 问题原因（开发填）\n规则数为 0 时返回空结果\n\n### 2. 修改原理（开发填）\n补充默认动作赋值\n\n### 3. 可能影响的模块（开发填）\n策略引擎、流量调度\n\n### 4. 测试建议（开发填）\n1. 规则数为 0 时返回默认动作\n2. 规则数正常时行为不变\n',
    );
    const outPath = path.join(tmp, 'output', 'dashboard.html');
    renderer.buildHtml(tmp, 'demo', renderer.collectArtifacts(tmp));
    const result = spawnSync(process.execPath, ['scripts/render_dashboard.js', tmp, '--title', 'demo'], {
      cwd: PLUGIN_ROOT,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, `render_dashboard.js 退出码非 0：\n${result.stderr}`);
    const html = fs.readFileSync(outPath, 'utf8');

    // 内容精简：产物全文必须落在 <details> 折叠块内，而非直接铺开
    assert.match(html, /<details class="artifact"/u, '产物全文应收入可折叠附录');
    const detailsCount = (html.match(/<details class="artifact"/gu) || []).length;
    assert.ok(detailsCount >= 4, `折叠附录应包含 4 份产物，实际 ${detailsCount}`);

    // 新增：总结区（原因 / 解决方案 / 测试建议 / 影响模块）
    assert.match(html, /id="summary"/u, '缺少「总结」区');
    assert.match(html, /规则数为 0 时返回空结果/u, '总结区应含原因');
    assert.match(html, /补充默认动作赋值/u, '总结区应含解决方案');
    assert.match(html, /测试建议/u, '总结区应含测试建议');
    assert.match(html, /策略引擎、流量调度/u, '总结区应含影响模块');

    // 新增：修复信息区（变更文件 + 改动量 + 测试结果）
    assert.match(html, /id="fix-info"/u, '缺少「修复信息」区');
    assert.match(html, /src\/engine\.c/u, '修复信息应含变更文件');
    assert.match(html, /src\/config\.c/u, '修复信息应含变更文件');
    assert.match(html, /bug 场景测试/u, '修复信息应含测试结果');
    assert.match(html, /回归测试/u, '修复信息应含回归测试结果');

    // 关键指标
    assert.match(html, /置信度/u, '缺少置信度指标');
    assert.match(html, /85%/u, '置信度取值未呈现');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('看板在产物未登记变更文件时回退 git diff --numstat 统计改动量', async () => {
  const renderer = await import(pathToFileURL(path.join(PLUGIN_ROOT, 'scripts', 'render_dashboard.js')).href);
  assert.equal(typeof renderer.gitDiffStat, 'function', 'render_dashboard.js 未导出 gitDiffStat');
  // 非 git 目录应安全返回 null 而非抛错
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tdfix-board-git-'));
  try {
    assert.doesNotThrow(() => renderer.gitDiffStat(tmp), 'gitDiffStat 在非仓库目录应容错');
    assert.equal(renderer.gitDiffStat(tmp), null, '非仓库目录应返回 null');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('看板无修复类产物时不误用 git 统计（避免把全仓未提交改动当本次修复量）', async () => {
  const renderer = await import(pathToFileURL(path.join(PLUGIN_ROOT, 'scripts', 'render_dashboard.js')).href);
  // 仅调查阶段产物、无 bug-solution / fix-review → 不应出现改动量指标
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tdfix-board-nocontext-'));
  try {
    fs.writeFileSync(path.join(tmp, 'bug-analysis.md'), '# 根因分析\n\n置信度：60%\n\n## 根本原因\n\n某处提前返回。\n');
    const s = renderer.extractSummary(renderer.collectArtifacts(tmp), tmp);
    assert.equal(s.diffStat, null, '无修复类产物时不应回退 git 统计改动量');
    const html = renderer.buildHtml(tmp, 'demo', renderer.collectArtifacts(tmp));
    assert.doesNotMatch(html, /工作区未提交改动/u, '无修复上下文时不应展示 git 改动量');
    assert.doesNotMatch(html, /href="#fix-info"/u, '无修复信息时不应渲染其导航锚点');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('search 不预设 productId 默认值（防静默搜错产品线缺陷库）', () => {
  const api = read(path.join('scripts', 'td_api.js'));
  assert.doesNotMatch(
    api,
    /productId\s*=\s*\d+/u,
    'td_api.js 的 search 不得给 productId 设默认值——不同产品线缺陷库不同，默认值会静默搜错',
  );

  // 行为验证：缺 productId 时必须直接报错，不得静默发起请求
  const missing = spawnSync(process.execPath, ['scripts/search.js', 'probe'], {
    cwd: PLUGIN_ROOT,
    encoding: 'utf8',
  });
  assert.notEqual(missing.status, 0, '缺少 productId 时 search.js 应非零退出');
  assert.match(missing.stderr, /productId/u, '缺少 productId 时应有明确报错');
});

test('编排器契约未被改动（4 个 stage 与其 entrySkill）', () => {
  const sync = fs.readFileSync(
    path.join(REPO_ROOT, 'plugins', 'cospowers-master', 'hooks', 'sync-template.mjs'),
    'utf8',
  );
  for (const [stage, skill] of [
    ['bug-triage', 'cos-bug-triage'],
    ['bug-investigate', 'cos-bug-investigate'],
    ['bug-fix', 'cos-bug-fix'],
    ['bug-closure', 'cos-bug-closure'],
  ]) {
    assert.match(sync, new RegExp(`'${stage}'`, 'u'), `编排器缺少 stage ${stage}`);
    assert.match(sync, new RegExp(`entrySkill: '${skill}'`, 'u'), `编排器缺少 ${stage} → ${skill}`);
  }
});

test('结构校验脚本通过', () => {
  const result = spawnSync(process.execPath, ['scripts/validate-structure.js'], {
    cwd: PLUGIN_ROOT,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, `validate-structure.js 退出码非 0：\n${result.stdout}\n${result.stderr}`);
});

test('paths.mjs 解析产物根：默认 .cospowers/docs，paths.docsRoot 覆盖，fixbugRoot 随 docsRoot 移动', () => {
  const script = path.join(PLUGIN_ROOT, 'scripts', 'paths.mjs');
  assert.ok(fs.existsSync(script), '缺少 scripts/paths.mjs');

  const run = (root) => {
    const r = spawnSync(process.execPath, [script, '--project-root', root], { encoding: 'utf8' });
    assert.equal(r.status, 0, `paths.mjs 退出码非 0：\n${r.stdout}\n${r.stderr}`);
    return JSON.parse(r.stdout);
  };

  // 默认：无配置 → <root>/.cospowers/docs/fixbug
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'tdfix-paths-'));
  try {
    fs.mkdirSync(path.join(plain, '.cospowers'), { recursive: true });
    const p = run(plain);
    assert.equal(path.normalize(p.docsRoot), path.normalize(path.join(plain, '.cospowers', 'docs')));
    assert.equal(path.normalize(p.fixbugRoot), path.normalize(path.join(plain, '.cospowers', 'docs', 'fixbug')));
  } finally {
    fs.rmSync(plain, { recursive: true, force: true });
  }

  // 覆盖：paths.docsRoot 生效且 fixbugRoot 跟随（值不含空白）
  const custom = fs.mkdtempSync(path.join(os.tmpdir(), 'tdfix-paths-'));
  try {
    fs.mkdirSync(path.join(custom, '.cospowers'), { recursive: true });
    fs.writeFileSync(
      path.join(custom, '.cospowers', 'cospowers.config.json'),
      JSON.stringify({ paths: { docsRoot: 'artifacts-ok/design' } }),
    );
    const p = run(custom);
    assert.equal(p.docsRoot, path.join(custom, 'artifacts-ok', 'design'));
    assert.equal(p.fixbugRoot, path.join(custom, 'artifacts-ok', 'design', 'fixbug'));
  } finally {
    fs.rmSync(custom, { recursive: true, force: true });
  }

  // 非法（含空白）→ 静默回落默认根，不报错
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'tdfix-paths-'));
  try {
    fs.mkdirSync(path.join(ws, '.cospowers'), { recursive: true });
    fs.writeFileSync(
      path.join(ws, '.cospowers', 'cospowers.config.json'),
      JSON.stringify({ paths: { docsRoot: 'design docs' } }),
    );
    const p = run(ws);
    assert.equal(path.normalize(p.docsRoot), path.normalize(path.join(ws, '.cospowers', 'docs')));
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }

  // 非法（绝对路径穿越）→ 静默回落默认根，不报错
  const bad = fs.mkdtempSync(path.join(os.tmpdir(), 'tdfix-paths-'));
  try {
    fs.mkdirSync(path.join(bad, '.cospowers'), { recursive: true });
    fs.writeFileSync(
      path.join(bad, '.cospowers', 'cospowers.config.json'),
      JSON.stringify({ paths: { docsRoot: '../outside' } }),
    );
    const p = run(bad);
    assert.equal(path.normalize(p.docsRoot), path.normalize(path.join(bad, '.cospowers', 'docs')));
  } finally {
    fs.rmSync(bad, { recursive: true, force: true });
  }
});

test('evidence 委派参数顺序与白名单一致（含 pluginRoot）', () => {
  const expected = ['tdRoot', 'imagePaths', 'logPaths', 'dumpAnalysisPath', 'outputDir', 'pluginRoot'];

  // evidence agent 自身的参数白名单（权威顺序）
  const evidence = read(path.join('agents', 'evidence.md'));
  const whitelist = evidence.match(/白名单与顺序：([^\n]+)/u);
  assert.ok(whitelist, 'evidence.md 未声明参数白名单');
  const listed = [...whitelist[1].matchAll(/`([a-zA-Z]+)`/gu)].map((m) => m[1]);
  assert.deepEqual(listed, expected, 'evidence.md 参数白名单顺序漂移');

  // investigate agent 委派时的传参顺序必须与之一致
  const investigate = read(path.join('agents', 'investigate.md'));
  // 只取「按此顺序」之前那一段，避免把括号内补充说明里的 dumpAnalysisPath 也算进来
  const delegation = investigate.match(/走 `cospowers-fixbug:evidence`，传([^（\n]+)/u);
  assert.ok(delegation, 'investigate.md 未描述 evidence 委派传参');
  const passed = [...delegation[1].matchAll(/`([a-zA-Z]+)`/gu)].map((m) => m[1]);
  assert.deepEqual(passed, expected, 'investigate.md 委派传参顺序与 evidence 白名单不一致');
});

test('探测契约：图片解析能力按 模型视觉 → 已装 skill → 不处理 三级判定', () => {
  const script = path.join(PLUGIN_ROOT, 'scripts', 'probe-image-capability.mjs');
  assert.ok(fs.existsSync(script), '缺少 scripts/probe-image-capability.mjs');

  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tdfix-probe-'));
  const skillsDir = path.join(home, 'superuedc', 'skills');
  fs.mkdirSync(path.join(skillsDir, 'pic-to-code'), { recursive: true });
  fs.mkdirSync(path.join(home, '.costrict', 'plugins'), { recursive: true });
  fs.writeFileSync(
    path.join(home, '.costrict', 'plugins', 'installed_plugins.json'),
    JSON.stringify({
      version: 2,
      plugins: {
        'superuedc@cospowers-v3': [{ scope: 'user', installPath: path.join(home, 'superuedc') }],
      },
    }),
  );

  try {
    const run = (env) => {
      const r = spawnSync(process.execPath, [script], { encoding: 'utf8', env: { ...process.env, ...env } });
      assert.equal(r.status, 0, `probe 退出码非 0：\n${r.stdout}\n${r.stderr}`);
      return JSON.parse(r.stdout);
    };
    // 目标 tier 通过 env 驱动；HOME 覆盖让 skill 扫描指向临时清单
    const base = { HOME: home, USERPROFILE: home };

    // ① 模型视觉优先
    const vision = run({ ...base, COSPOWERS_MODEL: 'claude-opus-4-7' });
    assert.equal(vision.tier, 'host-vision');

    // ② 无视觉 + 已装 pic-to-code → 委托该 skill，且首选为 pic-to-code
    const helper = run({ ...base, COSPOWERS_MODEL: 'glm-5.2' });
    assert.equal(helper.tier, 'skill-helper');
    assert.ok(helper.imageSkills.strong.length > 0, '应发现图片解析 skill');
    assert.equal(helper.imageSkills.strong[0].skill, 'pic-to-code', '首选应为 pic-to-code');

    // ③ 无视觉 + 无任何 skill → 不处理图片
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'tdfix-probe-bare-'));
    try {
      const none = run({ HOME: bare, USERPROFILE: bare, COSPOWERS_MODEL: 'glm-5.2' });
      assert.equal(none.tier, 'unavailable');
      assert.equal(none.imageSkills.available, false);
    } finally {
      fs.rmSync(bare, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('图片解析链路可执行：evidence 叶子持有 Skill（委托 pic-to-code），且其派发链已授权', () => {
  // 探测会把无视觉环境判到 skill-helper 档，要求「委托已安装的图片解析 skill 读图」。
  // 委托需要 Skill 工具；若 evidence 叶子未声明 tools 或漏了 Skill，该档物理上无法执行，
  // 图片必然落进 unavailable 留档 —— 这正是「TD 图片没被解析」的根因。
  // 公用 frontmatter() 会滤掉 `  - ` 列表项（其它用例依赖该行为），此处直接读原始块取 tools。
  const evidenceFmBlock = read(path.join('agents', 'evidence.md')).match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
  const toolList = [...evidenceFmBlock.matchAll(/^\s*-\s*(\S+)\s*$/gmu)].map((m) => m[1]);
  assert.ok(
    toolList.includes('Skill'),
    'evidence.md 未在 tools 中授予 Skill —— skill-helper 档无法委托 pic-to-code，图片只会被留档',
  );
  assert.ok(
    toolList.includes('Grep') && toolList.includes('Read'),
    'evidence.md 的 tools 缺少 Read/Grep —— 场景 A 日志交叉验证无法执行',
  );

  // 派发链：入口 Skill 须授权 Agent(evidence)，investigate 叶子须被允许委派 evidence。
  const allowed = read(path.join('skills', 'cos-bug-investigate', 'SKILL.md'))
    .match(/^allowed-tools: (.+)$/m)?.[1] ?? '';
  assert.match(
    allowed,
    /Agent\(cospowers-fixbug:evidence\)/u,
    'cos-bug-investigate 未授权 Agent(cospowers-fixbug:evidence) —— evidence 叶子无人可派，第 8 项整块不会执行',
  );
  assert.match(
    read(path.join('agents', 'investigate.md')),
    /cospowers-fixbug:evidence/u,
    'investigate.md 未描述怎样委派 evidence（图片证据提取入口）',
  );
});

test('声明了产物写入职责的叶子必须具备 Write 能力', () => {
  // 叶子的有效工具集有两条来源：self-contained 叶子看自身 frontmatter 的 tools；
  // thin wrapper 看预加载 Skill 的 allowed-tools。二者都要解析，任一漏配 Write，
  // 契约要求的产物就物理上写不出来（典型故障：evidence 无法落盘 image_evidence_N.md、
  // quality-gate 无法写 fix-review.md，整条链路只能 blocked 或由编排者越界代写）。
  const toolListOf = (block) => [...block.matchAll(/^\s*-\s*(\S+)\s*$/gmu)].map((m) => m[1]);
  const allowedToolsOf = (skill) =>
    read(path.join('skills', skill, 'SKILL.md')).match(/^allowed-tools: (.+)$/m)?.[1] ?? '';

  // 写入职责锚点：正文对具体产物路径（.md/.json）的写入声明。用产物名而非宽泛的“写入”，
  // 避免把“只读返回”误判为写盘职责。
  const WRITE_DUTY = /写入[^。\n]*\.(?:md|json)|产出：[^\n]*\.(?:md|json)|写 .*\.(?:md|json)/u;

  for (const name of AGENTS) {
    const body = read(path.join('agents', `${name}.md`));
    if (!WRITE_DUTY.test(body)) continue;
    const fm = frontmatter(body);
    const block = body.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
    const effective = fm.skills
      ? allowedToolsOf(fm.skills.replace(/^\[|\]$/g, '').trim())
      : toolListOf(block).join(' ');
    assert.match(
      effective,
      /\bWrite\b/u,
      `${name}.md 声明了产物写入职责，但有效工具集不含 Write（tools/skills 两路均未授予）—— 产物物理上写不出来`,
    );
  }
});

test('图片证据契约：协议文档不再断言"模型不支持视觉/不可读取"', () => {
  const bodies = [
    read(path.join('references', 'image-evidence-protocol.md')),
    read(path.join('references', 'td-auto-fetch.md')),
    read(path.join('references', 'investigate-root-cause.md')),
    read(path.join('agents', 'evidence.md')),
  ];
  for (const body of bodies) {
    assert.doesNotMatch(
      body,
      /不要尝试用 Read 读取或解析图片|当前模型不支持多模态|调用方模型不支持视觉输入/u,
      '仍存在"图片不可解析"的绝对化断言（应改为按探测分级）',
    );
  }
  // 探测脚本与三级档位必须被协议文档引用
  const protocol = read(path.join('references', 'image-evidence-protocol.md'));
  assert.match(protocol, /probe-image-capability\.mjs/u, '图片证据协议未引用能力探测脚本');
  for (const tier of ['host-vision', 'skill-helper', 'unavailable']) {
    assert.match(protocol, new RegExp(tier, 'u'), `图片证据协议缺少档位 ${tier}`);
  }
});

test('修复方案模板含候选对比 / DFX 影响 / 主要取舍三块，且变更确认门引用它们', () => {
  const template = read(path.join('references', 'td-solution-template.md'));
  // 候选对比：约束在「覆盖同一根因的修复手段」，与最小必要修改原则一致
  assert.match(template, /候选修复手段对比/u, '模板缺少「候选修复手段对比」块');
  assert.match(template, /覆盖同一根因/u, '候选对比未限定在覆盖同一根因的修复手段（会与最小改动原则冲突）');
  assert.match(template, /根因覆盖性质/u, '候选对比缺少根因覆盖性质维度');
  // DFX 维度
  assert.match(template, /### DFX 影响/u, '模板缺少「DFX 影响」块');
  for (const dim of ['可靠性', '安全', '性能/资源', '可观测性']) {
    assert.match(template, new RegExp(dim, 'u'), `DFX 影响缺少维度：${dim}`);
  }
  // 取舍陈述
  assert.match(template, /### 主要取舍/u, '模板缺少「主要取舍」块');
  for (const tension of ['最小改动 vs 根治', '短期 vs 长期', '局部 vs 全局']) {
    assert.match(template, new RegExp(tension, 'u'), `主要取舍缺少张力维度：${tension}`);
  }
  // 不可验证表述禁令应随之出现，配合候选对比的结论栏
  assert.match(template, /不可验证表述/u, '候选对比/取舍未禁止不可验证表述');

  // 变更确认门须把候选对比作为选定手段的前置动作引用，否则模板写了也不执行
  const changeGate = read(path.join('references', 'fix-change-localization.md'));
  assert.match(changeGate, /候选修复手段/u, '变更确认门未引用候选修复手段对比');
  assert.match(changeGate, /最小必要修改/u, '变更确认门未声明候选对比服从最小必要修改原则');
});

test('产物路径契约：合同文档不硬编码 docs/td 或 docs/agent-rules', () => {
  const targets = [
    ...AGENTS.map((n) => path.join('agents', `${n}.md`)),
    ...fs.readdirSync(path.join(PLUGIN_ROOT, 'references')).map((f) => path.join('references', f)),
    'README.md',
    ...fs.readdirSync(path.join(PLUGIN_ROOT, 'skills')).map((s) => path.join('skills', s, 'SKILL.md')),
  ];
  for (const rel of targets) {
    const body = read(path.join(rel));
    // `docs/fixbug/` 是合法新路径；故 td 后必须紧跟 / 或行尾
    assert.doesNotMatch(
      body,
      /docs\/(?:td|agent-rules)(?:\/|$)/u,
      `${rel} 仍含硬编码产物路径 docs/td 或 docs/agent-rules（应统一走 {fixbugRoot}）`,
    );
  }
});
test('叶子预加载的执行契约 Skill 不得自我指涉（不得委派同名叶子）', () => {
  // 故障复盘：investigate 叶子曾 `skills: cos-bug-investigate`，而该 Skill 正文
  // 「以编排者身份运行，委派 cospowers-fixbug:investigate」。harness 解析
  // subagent_type:<plugin>:investigate 时落到该 Skill，立刻进入
  // 叶子→编排 Skill→委派同名叶子 的自指环：叶子拿不到 Agent 工具却必须委派，
  // 死锁 blocked，图片/证据链全部不执行（实测复现）。
  // 约定（与 overall-design 等插件一致）：叶子只预加载「执行契约 Skill」，
  // 编排 Skill 由主 agent 加载，两者不得同名也不得互相委派。
  for (const role of AGENTS) {
    const fm = frontmatter(read(path.join('agents', `${role}.md`)));
    if (!fm.skills) continue;
    // 扫整份 SKILL.md（含 frontmatter 的 allowed-tools 行）：委派既可写在正文，
    // 也可只出现在 allowed-tools 里 —— 两者都构成自指环。
    const skillText = read(path.join('skills', fm.skills, 'SKILL.md'));
    assert.doesNotMatch(
      skillText,
      new RegExp(`Agent\\(cospowers-fixbug:${role}\\)`, 'u'),
      `${role}.md 预加载的 ${fm.skills} 委派了同名叶子 cospowers-fixbug:${role} —— 形成自指环，叶子将死锁 blocked`,
    );
  }
});

test('叶子执行契约声明的委派，必须在该叶子自身 tools 中授予 Agent(...)', () => {
  // 故障复盘：investigate 叶子的执行契约要求它委派 evidence，但该授权只写在
  // 入口 Skill 的 allowed-tools 里。叶子运行在独立上下文，入口授权不随之传递，
  // 叶子的 Agent 工具实际缺失 —— 契约要求委派、工具集却没有，只能死锁/空转。
  // 正确模式见 cospowers-requirements/agents/discovery.md：委派权限写在叶子自身 tools。
  for (const role of AGENTS) {
    const body = read(path.join('agents', `${role}.md`));
    const fm = frontmatter(body);
    if (!fm.skills) continue;
    const block = body.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
    const tools = [...block.matchAll(/^\s*-\s*(\S+)\s*$/gmu)].map((m) => m[1]);
    const contract = read(path.join('skills', fm.skills, 'SKILL.md'));
    for (const m of contract.matchAll(/Agent\(cospowers-fixbug:([a-z-]+)\)/gu)) {
      const target = m[1];
      assert.ok(
        tools.includes(`Agent(cospowers-fixbug:${target})`),
        `${role}.md 的执行契约 ${fm.skills} 声明委派 ${target}，但叶子自身 tools 未授予 Agent(cospowers-fixbug:${target}) —— 叶子上下文中该委派物理不可用`,
      );
    }
  }
});

test('self-contained 叶子的 maxTurns 预算须足够完成其契约', () => {
  // 故障复盘：quality-gate 叶子 maxTurns=20，但 6 维度逐文件核对实测需 100+ turns，
  // 叶子被截断后"exit without verdict"，调用方只能反复 resume，浪费轮次。
  // self-contained 叶子（无预加载 skill，靠自身 frontmatter 的 tools/maxTurns 运行）
  // 必须给出与其契约复杂度相称的预算，不得使用明显偏小的值。
  const MIN = { 'quality-gate': 100, evidence: 40 };
  for (const [role, floor] of Object.entries(MIN)) {
    const body = read(path.join('agents', `${role}.md`));
    const fm = frontmatter(body);
    assert.ok(!fm.skills, `${role}.md 应为 self-contained 叶子（本用例前提）`);
    const turns = Number(body.match(/^maxTurns:\s*(\d+)/mu)?.[1]);
    assert.ok(Number.isFinite(turns), `${role}.md 缺少 maxTurns 声明`);
    assert.ok(
      turns >= floor,
      `${role}.md maxTurns=${turns} 偏小（应 ≥${floor}）：契约复杂度下会在跑满前被截断，导致空返回`,
    );
  }
});

test('看板置信度抽取：评审行号（如 bug-analysis.md:186）不被误当置信度，且永不 >100%', async () => {
  const renderer = await import(pathToFileURL(path.join(PLUGIN_ROOT, 'scripts', 'render_dashboard.js')).href);
  assert.equal(typeof renderer.extractConfidence, 'function', 'render_dashboard.js 未导出 extractConfidence');

  // 历史故障：评审行 "置信度 ≤50% | PASS —— ... bug-analysis.md:186" 中的行号 186 曾被
  // 跨行偷懒正则当成置信度，页面显示 186%。此类行必须被跳过。
  const reviewer = '评审：置信度 ≤50% | PASS —— 与证据一致，见 bug-analysis.md:186';
  assert.equal(renderer.extractConfidence(reviewer), null, '评审表格/说明行不应产出置信度');

  // 限于「表格评审行」格式（真实产物中不产出置信度）
  // 权威根因行（真实产物 §6 格式：`综合置信度 **85%（High）**`）应被正确抽取
  assert.equal(
    renderer.extractConfidence('**决策**：综合置信度 **85%（High）** → 满足阈值'),
    '85',
    '应从综合置信度行抽出 85',
  );
  // 越界值一律判为抽取失败
  assert.equal(renderer.extractConfidence('置信度：186%'), null, '>100 的置信度应判为抽取失败');

  // 混排：评审行在前、权威行在后，取权威行
  const mixed = `${reviewer}\n**决策**：综合置信度 **88%** → 满足阈值`;
  assert.equal(renderer.extractConfidence(mixed), '88', '应优先取带「综合」上下文的权威行');

  // 端到端：把评审行与权威行写进产物，渲染后页面不得出现 186%
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tdfix-board-conf-'));
  try {
    fs.mkdirSync(path.join(tmp, 'output'), { recursive: true });
    fs.writeFileSync(
      path.join(tmp, 'output', 'bug-analysis.md'),
      `# 根因分析\n\n**决策**：综合置信度 **85%（High）**\n\n${reviewer}\n`,
    );
    const html = renderer.buildHtml(tmp, 'demo', renderer.collectArtifacts(tmp));
    assert.doesNotMatch(html, /186%/u, '看板出现了 >100% 的失真置信度');
    assert.match(html, /85%/u, '看板未取到权威置信度 85%');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('README 记录 output/internal 分层与闭环必做重跑（防文档漂移）', () => {
  const readme = read('README.md');
  assert.match(readme, /output\//u, 'README 未说明 output/ 正式产物目录');
  assert.match(readme, /internal\//u, 'README 未说明 internal/ 过程文件目录');
  assert.match(readme, /闭环阶段必做重跑/u, 'README 未声明看板在闭环阶段必做重跑');
});

test('评审报告写入路径必须落在 internal/（防与 internal 平级）', () => {
  // 故障复盘：bug-investigate-evaluator 曾把评审报告写成 {stageRoot}/investigate-evaluation.md，
  // 漏掉 internal/ 前缀，导致产物与 internal/ 平级。
  const skill = read(path.join('skills', 'bug-investigate-evaluator', 'SKILL.md'));
  assert.match(
    skill,
    /`\{stageRoot\}\/internal\/investigate-evaluation\.md`/u,
    '评审报告写入路径未指向 internal/',
  );
  assert.doesNotMatch(
    skill,
    /`\{stageRoot\}\/investigate-evaluation\.md`/u,
    '评审报告写入路径漏了 internal/（与 internal 平级）',
  );
  // 读取侧同样须带子目录前缀
  assert.match(skill, /`\{stageRoot\}\/output\/bug-analysis\.md`/u, '评审读取 bug-analysis 未带 output/ 前缀');
  assert.match(skill, /`\{stageRoot\}\/internal\/kb-routing\.md`/u, '评审读取 kb-routing 未带 internal/ 前缀');
});

test('bug-analysis 写入契约必须声明 output 版本戳（防叶子漏戳）', () => {
  // 故障复盘：版本戳规范只下沉到主 skill 直写的三阶段，写 bug-analysis.md 的叶子契约未声明，
  // 导致该产物缺失首行版本戳。
  const skill = read(path.join('skills', 'bug-investigate-root-cause', 'SKILL.md'));
  assert.match(
    skill,
    /由 cospowers-fixbug v\{X\.Y\.Z\} 生成于/u,
    '写 bug-analysis.md 的叶子契约未声明版本戳格式',
  );
  // 产物路径须带子目录前缀（正式产物 output/、过程文件 internal/）
  assert.match(skill, /`\{stageRoot\}\/output\/bug-analysis\.md`/u, 'leaf 未把 bug-analysis 指向 output/');
  assert.match(skill, /`\{stageRoot\}\/internal\/kb-routing\.md`/u, 'leaf 未把 kb-routing 指向 internal/');
  assert.match(skill, /`<stageRoot>\/output\/dashboard\.html`/u, 'leaf 未把 dashboard 指向 output/');
  assert.doesNotMatch(skill, /`<stageRoot>\/dashboard\.html`/u, 'leaf 把 dashboard 写到了 stageRoot 根（漏 output/）');
});

test('闭环知识检索禁止借用其他插件的 knowledge-search Agent（防越界写目录）', () => {
  // 故障复盘：closure 归档时擅自借用 cospowers-overall-design:knowledge-search，
  // 该 Agent 自跑 paths.mjs、stage 目录硬编码为 3-overall-design，于是在 fixbug SOP 下
  // 凭空生成 docs/3-overall-design/internal/team-knowledge-context.md。
  // fixbug 必须使用本插件自有的 knowledge-search 叶子（目标目录由调用方显式传入）。
  const targets = [
    path.join('skills', 'cos-bug-closure', 'SKILL.md'),
    path.join('references', 'knowledge-archival.md'),
    path.join('README.md'),
  ];
  for (const rel of targets) {
    const body = read(rel);
    // 逐行检查：禁止把其他插件的 knowledge-search 当作**调用目标**；
    // 但"禁止借用"的告警行（含 禁止/不得/如/其他插件 等反例语）不算违规。
    for (const line of body.split(/\r?\n/u)) {
      if (/cospowers-(?:overall-design|micro-design|system-requirements|requirements):knowledge-search/u.test(line)) {
        assert.match(
          line,
          /禁止|不得|如|其他插件|会写错|污染/u,
          `${rel} 把其他插件的 knowledge-search Agent 当成了调用目标：${line.trim()}`,
        );
      }
    }
  }
  // closure 入口必须授权且点名本插件自有 Agent
  const closure = read(path.join('skills', 'cos-bug-closure', 'SKILL.md'));
  assert.match(
    closure,
    /Agent\(cospowers-fixbug:knowledge-search\)/u,
    'cos-bug-closure 的 allowed-tools 未授权 Agent(cospowers-fixbug:knowledge-search)',
  );
  assert.match(
    closure,
    /cospowers-fixbug:knowledge-search/u,
    'cos-bug-closure 未点名本插件 knowledge-search 叶子',
  );
  // 本插件 knowledge-search 叶子必须把 stageRoot 作为显式入参，不自行拼路径
  const agent = read(path.join('agents', 'knowledge-search.md'));
  assert.match(agent, /stageRoot/u, 'knowledge-search.md 未声明接收 stageRoot 入参');
  assert.match(agent, /stageRoot\/internal\/team-knowledge-context\.md/u, 'knowledge-search.md 写入目标不明确');
  assert.doesNotMatch(
    agent,
    /paths\.mjs|3-overall-design/u,
    'knowledge-search.md 不应自跑 paths.mjs 或引用其他插件 stage（须按传入 stageRoot 使用）',
  );
});

test('看板时间戳用本地时区（不得用 toISOString/UTC），且与产物戳口径一致', async () => {
  const renderer = await import(pathToFileURL(path.join(PLUGIN_ROOT, 'scripts', 'render_dashboard.js')).href);
  assert.equal(typeof renderer.localStamp, 'function', 'render_dashboard.js 未导出 localStamp');

  // localStamp 输出「YYYY-MM-DD HH:mm:ss」且为本地时间
  const now = new Date();
  const s = renderer.localStamp(now);
  assert.match(s, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/u, 'localStamp 格式应为 YYYY-MM-DD HH:mm:ss');
  const p = (n) => String(n).padStart(2, '0');
  const expect = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}`;
  assert.equal(s, expect, 'localStamp 应为本地时间（非 UTC）');

  // 源码不得再用 toISOString 生成时间戳
  const src = read(path.join('scripts', 'render_dashboard.js'));
  assert.doesNotMatch(src, /new Date\(\)\.toISOString/u, 'render_dashboard.js 仍在用 toISOString（UTC）生成时间戳');
});

test('看板故障分类抽取：裸「类型」不误命中，且拒绝 prose', async () => {
  const renderer = await import(pathToFileURL(path.join(PLUGIN_ROOT, 'scripts', 'render_dashboard.js')).href);
  assert.equal(typeof renderer.extractClassification, 'function', 'render_dashboard.js 未导出 extractClassification');

  // 历史故障：分类正则里的裸「类型」命中了「改动文件类型：…」验证段 prose
  assert.equal(
    renderer.extractClassification('改动文件类型：`.yml`（i18n 资源）+ `.js`（mock 数据），属前端资源与模拟数据；'),
    null,
    '裸「类型」不应被当作故障分类',
  );
  // 明确标签应被正确抽取
  assert.equal(renderer.extractClassification('故障分类：文案错误'), '文案错误', '应从「故障分类：」抽出分类');
  assert.equal(renderer.extractClassification('classification: Logic'), 'Logic', '应支持英文 classification 标签');
  // 超长/open 句子判为 prose
  assert.equal(
    renderer.extractClassification('故障分类：这是一个非常长的描述性句子，远超四十个字符的分类名上限，应当被判为无效。'),
    null,
    '超长分类应判为 prose 并返回 null',
  );
});


