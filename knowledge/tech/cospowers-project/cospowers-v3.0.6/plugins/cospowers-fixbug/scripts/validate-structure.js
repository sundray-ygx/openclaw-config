#!/usr/bin/env node
'use strict';
/**
 * fixbug 插件结构校验器
 *
 * 校验不变量（这些是手工维护容易漂移的点）：
 *  1. 每个 SKILL.md 有合法 frontmatter（name / description / allowed-tools）
 *  2. SKILL.md 引用的 references/xxx.md 相对路径都存在（防悬空引用）
 *  3. references/ 下每个 .md 至少被一处引用（防孤儿文档）
 *  4. 四个 SOP stage 与 sync-template.mjs 注册一致
 *  5. cospowers.config.json 的模板/规则位点指向存在的文件
 *
 * 用法：node scripts/validate-structure.js [--plugin-root <dir>]
 * 退出码：0=全部通过；1=有校验失败
 */

const fs   = require('fs');
const path = require('path');

const PLUGIN_ROOT = (() => {
  const i = process.argv.indexOf('--plugin-root');
  if (i !== -1 && process.argv[i + 1]) return path.resolve(process.argv[i + 1]);
  return path.resolve(__dirname, '..');
})();

const SKILLS_DIR  = path.join(PLUGIN_ROOT, 'skills');
const REF_DIR     = path.join(PLUGIN_ROOT, 'references');
const CONFIG_FILE = path.join(PLUGIN_ROOT, 'cospowers.config.json');

const errors   = [];
const warnings = [];
const fail = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

// ── 1. frontmatter ───────────────────────────────────────────
function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return null;
  const fields = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_-]+):\s*(.*)$/.exec(line);
    if (kv) fields[kv[1]] = kv[2].trim();
  }
  return fields;
}

function readSkills() {
  if (!fs.existsSync(SKILLS_DIR)) { fail(`skills/ 目录不存在: ${SKILLS_DIR}`); return []; }
  return fs.readdirSync(SKILLS_DIR)
    .filter(d => fs.existsSync(path.join(SKILLS_DIR, d, 'SKILL.md')))
    .map(d => {
      const p = path.join(SKILLS_DIR, d, 'SKILL.md');
      return { name: d, path: p, text: fs.readFileSync(p, 'utf8') };
    });
}

const skills = readSkills();

for (const s of skills) {
  const fm = parseFrontmatter(s.text);
  if (!fm) { fail(`${s.name}: SKILL.md 缺少 frontmatter`); continue; }
  if (!fm.name) fail(`${s.name}: frontmatter 缺少 name`);
  if (!fm.description) fail(`${s.name}: frontmatter 缺少 description`);
  if (!fm['allowed-tools']) warn(`${s.name}: frontmatter 未声明 allowed-tools`);
  if (fm.name && fm.name !== s.name) {
    fail(`${s.name}: frontmatter name="${fm.name}" 与目录名不一致`);
  }
}

// ── 2 & 3. 引用完整性 ────────────────────────────────────────
// 只识别两类真实引用锚点，避免把产物名（bug-solution.md 等阶段输出文件）
// 误判为 reference 引用：
//   (a) 显式带 references/ 前缀的路径
//   (b) `references/` 语境下的裸文件名——即反引号包裹且不含路径分隔符的 .md
//       （仅当它出现在"references/"字样附近，或位于 references/ 目录内的文档中时才算）
const KNOWN_OUTPUT_ARTIFACTS = new Set([
  'bug-solution.md', 'bug-analysis.md', 'fix-review.md', 'kb-routing.md',
  'td-info.md', 'bug-closure.md', 'dashboard.html', 'team-knowledge-context.md',
]);

// 产物名可能是带占位符的模板（如 image_evidence_N.md，N 为序号）——含 _N / { } / < > 视为产物模式，非引用
function isArtifactPattern(name) {
  return /[_<>{}]N\b/.test(name) || /[_<>{}][Nn]\d*\.md$/.test(name) || /[{}<>]/.test(name);
}

function collectReferenceMentions(text, { insideRefDir }) {
  const mentions = new Set();
  // (a) 显式 references/ 前缀
  const re = /\breferences\/([A-Za-z0-9._-]+\.md)\b/g;
  let m;
  while ((m = re.exec(text)) !== null) mentions.add(m[1]);
  // (b) references/ 语境内的裸 .md（含反引号链接与 markdown 链接）
  if (insideRefDir) {
    const bare = /`([A-Za-z0-9._-]+\.md)`|\[[^\]]*\]\(\.?\/?([A-Za-z0-9._-]+\.md)\)/g;
    while ((m = bare.exec(text)) !== null) {
      const name = m[1] || m[2];
      if (name && !KNOWN_OUTPUT_ARTIFACTS.has(name) && !isArtifactPattern(name)) mentions.add(name);
    }
  }
  return mentions;
}

const allRefFiles = (() => {
  if (!fs.existsSync(REF_DIR)) { fail(`references/ 目录不存在: ${REF_DIR}`); return []; }
  const out = [];
  for (const f of fs.readdirSync(REF_DIR)) {
    if (f.endsWith('.md')) out.push(f);
  }
  return out;
})();

// 引用来源集合 = 所有 SKILL.md + cospowers.config.json + 所有 reference 文档
// insideRefDir=true 的源允许裸文件名引用（同目录互引）
const referringTexts = [];
for (const s of skills) referringTexts.push({ label: s.name, text: s.text, insideRefDir: false });
if (fs.existsSync(CONFIG_FILE)) {
  referringTexts.push({ label: 'cospowers.config.json', text: fs.readFileSync(CONFIG_FILE, 'utf8'), insideRefDir: false });
}
for (const rel of allRefFiles) {
  const p = path.join(REF_DIR, rel);
  if (fs.existsSync(p)) referringTexts.push({ label: `references/${rel}`, text: fs.readFileSync(p, 'utf8'), insideRefDir: true });
}

// 2. 悬空引用：被提到但文件不存在
for (const src of referringTexts) {
  for (const mention of collectReferenceMentions(src.text, src)) {
    const candidates = [
      path.join(REF_DIR, mention),
    ];
    if (!candidates.some(c => fs.existsSync(c))) {
      fail(`${src.label}: 引用 "references/${mention}" 不存在（悬空引用）`);
    }
  }
}

// 3. 孤儿文档：存在但从未被任何来源提到
for (const rel of allRefFiles) {
  const base = path.basename(rel);
  const mentioned = referringTexts.some(src => {
    if (src.label === `references/${rel}`) return false;   // 自身不算
    const mentions = collectReferenceMentions(src.text, src);
    return mentions.has(rel) || mentions.has(base);
  });
  if (!mentioned) {
    fail(`references/${rel} 是孤儿文档：未被任何 SKILL.md / config / 其它 reference 引用`);
  }
}

// ── 4. SOP stage 一致性（与 sync-template.mjs 对照）───────────
const SYNC_TEMPLATE = path.resolve(PLUGIN_ROOT, '..', 'cospowers-master', 'hooks', 'sync-template.mjs');
const EXPECTED_STAGES = ['bug-triage', 'bug-investigate', 'bug-fix', 'bug-closure'];
if (fs.existsSync(SYNC_TEMPLATE)) {
  const sync = fs.readFileSync(SYNC_TEMPLATE, 'utf8');
  for (const st of EXPECTED_STAGES) {
    if (!sync.includes(`'${st}'`)) {
      fail(`sync-template.mjs 未注册 stage "${st}"（SOP 定义漂移）`);
    }
  }
  // entrySkill 与目录名对照
  const entryMap = {
    'bug-triage': 'cos-bug-triage',
    'bug-investigate': 'cos-bug-investigate',
    'bug-fix': 'cos-bug-fix',
    'bug-closure': 'cos-bug-closure',
  };
  for (const [stage, entry] of Object.entries(entryMap)) {
    if (sync.includes(`entrySkill: '${entry}'`)) {
      if (!skills.some(s => s.name === entry)) {
        fail(`sync-template.mjs 声明 entrySkill "${entry}"，但 skills/${entry}/SKILL.md 不存在`);
      }
    }
  }
} else {
  warn(`未找到 sync-template.mjs（${SYNC_TEMPLATE}），跳过 SOP 一致性校验`);
}

// ── 4b. 产物路径契约（防回退到硬编码 docs/）──────────────────
// 所有产物路径必须走 paths.mjs 解析出的 {fixbugRoot}；禁止再出现硬编码的
// docs/td/ 与 docs/agent-rules/reports/（那是本插件被重构掉的历史布局）。
const PATH_CONTRACT_FILES = [
  ...skills.map(s => ({ label: s.name, text: s.text })),
  ...allRefFiles.map(f => ({ label: `references/${f}`, text: fs.readFileSync(path.join(REF_DIR, f), 'utf8') })),
  { label: 'agents/investigate.md', text: fs.readFileSync(path.join(PLUGIN_ROOT, 'agents', 'investigate.md'), 'utf8') },
  { label: 'agents/evidence.md', text: fs.readFileSync(path.join(PLUGIN_ROOT, 'agents', 'evidence.md'), 'utf8') },
  { label: 'agents/quality-gate.md', text: fs.readFileSync(path.join(PLUGIN_ROOT, 'agents', 'quality-gate.md'), 'utf8') },
  { label: 'agents/evaluator.md', text: fs.readFileSync(path.join(PLUGIN_ROOT, 'agents', 'evaluator.md'), 'utf8') },
];
// 注意：`docs/fixbug/` 是合法新路径；此处只拦截历史硬编码路径 `docs/td/` 与 `docs/agent-rules/`，
// 故 `td` / `agent-rules` 后必须紧跟 `/` 或行尾，避免误伤 `docs/fixbug/`。
const LEGACY_PATH_RE = /docs\/(?:td|agent-rules)(?:\/|$)/;
for (const src of PATH_CONTRACT_FILES) {
  const hit = src.text.match(LEGACY_PATH_RE);
  if (hit) {
    fail(`${src.label}: 仍含硬编码产物路径 "${hit[0]}"（应统一走 {fixbugRoot}，由 scripts/paths.mjs 解析）`);
  }
}
// paths.mjs 必须存在且暴露 fixbugRoot（产物根唯一来源）
const PATHS_MJS = path.join(PLUGIN_ROOT, 'scripts', 'paths.mjs');
if (!fs.existsSync(PATHS_MJS)) {
  fail(`缺少 scripts/paths.mjs（产物根解析入口）`);
} else if (!fs.readFileSync(PATHS_MJS, 'utf8').includes('fixbugRoot')) {
  fail(`scripts/paths.mjs 未导出 fixbugRoot（产物根解析契约漂移）`);
}

// ── 4c. 图片解析能力探测契约 ─────────────────────────────────
// 图片证据协议依赖 probe-image-capability.mjs 输出三档 tier；脚本缺失或档位漂移
// 会导致 evidence agent 的 8.0 探测失效（要么报错、要么落不到对应分支）。
const PROBE_MJS = path.join(PLUGIN_ROOT, 'scripts', 'probe-image-capability.mjs');
if (!fs.existsSync(PROBE_MJS)) {
  fail(`缺少 scripts/probe-image-capability.mjs（图片解析能力探测入口）`);
} else {
  const probeSrc = fs.readFileSync(PROBE_MJS, 'utf8');
  for (const tier of ['host-vision', 'skill-helper', 'unavailable']) {
    if (!probeSrc.includes(tier)) {
      fail(`scripts/probe-image-capability.mjs 缺少能力档位 "${tier}"（探测契约漂移）`);
    }
  }
}

// ── 5. config 位点存在性 ─────────────────────────────────────
if (fs.existsSync(CONFIG_FILE)) {
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch (e) {
    fail(`cospowers.config.json 解析失败: ${e.message}`);
  }
  if (cfg) {
    for (const [key, p] of Object.entries(cfg.rules || {})) {
      // rules 是相对插件根的路径
      if (!fs.existsSync(path.join(PLUGIN_ROOT, p))) {
        fail(`cospowers.config.json rules.${key} 指向不存在的文件: ${p}`);
      }
    }
    for (const [key, p] of Object.entries(cfg.templates || {})) {
      // templates 指向项目 .cospowers/ 下的运行期路径，只需确保插件内同模板存在
      const base = path.basename(p);
      if (!fs.existsSync(path.join(REF_DIR, base))) {
        warn(`cospowers.config.json templates.${key} 的目标 "${base}" 在 references/ 中无对应模板`);
      }
    }
    // evaluators: { <stage-id>: "<plugin>:<skill>" } —— 目标 skill 必须存在，且绑定的叶子 Agent 被某 SKILL.md 委派
    // 注意：config 值是评审 skill 名（<plugin>:<skill>），而 allowed-tools 的 Agent(...) 用的是 agent 角色名；
    // 两者经 agents/<role>.md 的 `skills:` 字段关联（skill 的 thin wrapper 叶子承载委派）。
    for (const [stage, target] of Object.entries(cfg.evaluators || {})) {
      const m = /^([A-Za-z0-9_-]+):([A-Za-z0-9_-]+)$/.exec(String(target));
      if (!m) {
        fail(`cospowers.config.json evaluators.${stage} 格式非法（应为 "<plugin>:<skill>"）：${target}`);
        continue;
      }
      const skillName = m[2];
      if (!fs.existsSync(path.join(SKILLS_DIR, skillName, 'SKILL.md'))) {
        fail(`cospowers.config.json evaluators.${stage} 指向不存在的 skill：skills/${skillName}/SKILL.md`);
        continue;
      }
      // 找到承载该 skill 的叶子 Agent（agents/<role>.md 的 skills: <skillName>）
      const agentsDir = path.join(PLUGIN_ROOT, 'agents');
      const roles = fs.existsSync(agentsDir)
        ? fs.readdirSync(agentsDir).filter(f => f.endsWith('.md')).filter(f => {
            const t = fs.readFileSync(path.join(agentsDir, f), 'utf8');
            return new RegExp(`^skills:\\s*${skillName}\\s*$`, 'm').test(t);
          }).map(f => f.replace(/\.md$/, ''))
        : [];
      if (roles.length === 0) {
        fail(`evaluators.${stage} 的评审 skill ${skillName} 无对应叶子 Agent（agents/<role>.md 需声明 skills: ${skillName}）`);
        continue;
      }
      // 该叶子须被至少一个 SKILL.md 的 allowed-tools 委派
      const delegated = roles.some(role => skills.some(s => s.text.includes(`Agent(${m[1]}:${role})`)));
      if (!delegated) {
        fail(`evaluators.${stage} 的评审叶子 ${m[1]}:${roles.join('/')} 未被任何 SKILL.md 的 allowed-tools 委派`);
      }
    }
  }
} else {
  fail(`cospowers.config.json 不存在: ${CONFIG_FILE}`);
}

// ── 输出 ─────────────────────────────────────────────────────
console.log(`fixbug 结构校验 (${PLUGIN_ROOT})`);
console.log(`  skills: ${skills.length} | references: ${allRefFiles.length}`);
for (const w of warnings) console.log(`  ⚠️  ${w}`);
for (const e of errors)   console.log(`  ❌ ${e}`);
if (errors.length === 0) {
  console.log(`  ✅ 全部通过${warnings.length ? `（${warnings.length} 条告警）` : ''}`);
  process.exit(0);
} else {
  console.log(`  ✗ ${errors.length} 项失败${warnings.length ? `，${warnings.length} 条告警` : ''}`);
  process.exit(1);
}