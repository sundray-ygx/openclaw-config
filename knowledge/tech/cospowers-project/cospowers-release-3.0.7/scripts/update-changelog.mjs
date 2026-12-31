#!/usr/bin/env node

/**
 * update-changelog.mjs —— 从 git 历史按 Conventional Commits 生成 CHANGELOG 条目。
 *
 * 背景：合并门禁要求提交信息符合 Conventional Commits，发版时就不该再人工抄一遍 git log。
 * 本脚本零依赖（仓库里 scripts/ 下的脚本都不引 npm 包，CI 直接 node 跑）。
 *
 * 认得的提交信息形状（历史里三种都有，按顺序匹配）：
 *   1. Conventional Commits —— `feat(tdd-loop): 阶段间交接加证据门禁 (#12)`
 *      （本仓库的 type：feat / fix / perf / refactor / **remove**（下架）/ docs / test /
 *        build / ci / chore / style / revert，见下面的 SECTIONS）
 *   2. AI 提交工具 —— `[AI-COMMIT][FIX] cospowers-requirements 升版 3.0.3 → 3.0.4`
 *      （也认光一个方括号 tag 的 `[FIX] …`：ADD→feat / FIX→fix / DOC→docs /
 *        REVERT→revert / REFACTOR→refactor / PERF→perf / TEST→test / CHORE→chore；
 *        认不出的 tag 归「其它」）
 *   3. 格式同步提交 —— `sync (SHA-1: 40ab…) fix(design): xxx`，剥掉前缀再按 1 解析
 * 合并提交（--no-merges）与认不出的提交不静默丢弃：默认不写入，但会在结尾报出条数，
 * 想连它们一起列出来就加 --include-other（会写进「其它」小节）。
 *
 * 用法：
 *   node scripts/update-changelog.mjs [--since <ref>] [--until <ref>] [--version x.y.z]
 *                                     [--date YYYY-MM-DD] [--write] [--include-other] [--json]
 *
 *   不带 --version 时只把区间内的条目打到 stdout（dry-run），供发版前过目；
 *   带 --write 时把 `--version` 那一节写进 CHANGELOG.md（替换「未发布」小节，
 *   并在顶部补一个空的「未发布」）。版本号建议与 package.json / tag 一致。
 *
 *   --since 不给时取最近一个 v* 标签；没有标签则从第一个提交开始并告警。
 * 退出码：0 成功 / 1 用法或环境错误 / 2 找不到提交区间
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHANGELOG = join(ROOT, 'CHANGELOG.md');
const UNRELEASED = '## [未发布]';

// 小节顺序 = 渲染顺序；type 取自 Conventional Commits 前缀（remove 是本仓库自定的「下架」）
const SECTIONS = [
  ['feat', '✨ 新特性'],
  ['fix', '🐛 缺陷修复'],
  ['perf', '⚡ 性能'],
  ['refactor', '♻️ 重构'],
  ['remove', '🗑 移除'],
  ['docs', '📝 文档'],
  ['test', '✅ 测试'],
  ['build', '📦 构建'],
  ['ci', '🤖 CI'],
  ['chore', '🔧 杂项'],
  ['style', '💄 代码风格'],
  ['revert', '⏪ 回退'],
];
const SECTION_OF = new Map(SECTIONS);
const OTHER = 'other';

// [AI-COMMIT][XXX] 的 tag -> Conventional 的 type
const AI_TAGS = {
  ADD: 'feat', FEAT: 'feat', FIX: 'fix', DOC: 'docs', DOCS: 'docs',
  REFACTOR: 'refactor', PERF: 'perf', TEST: 'test', CHORE: 'chore',
  REVERT: 'revert', STYLE: 'style', BUILD: 'build', CI: 'ci',
  REMOVE: 'remove', DELETE: 'remove',
};

const TYPES = SECTIONS.map(([t]) => t).join('|');
const CC_RE = new RegExp(`^(${TYPES})(?:\\(([^)]+)\\))?(!)?:\\s*(.+)$`);
const AI_RE = /^\[AI-COMMIT\]\[([A-Z]+)\]\s*(.+)$/;
const TAG_RE = /^\[([A-Z]+)\]\s*(.+)$/;
const SYNC_RE = /^sync \(SHA-1: [0-9a-f]+\)\s*(.*)$/i;
const REVERT_RE = /^revert\b|^Revert "/i;
const MAX_SUBJECT = 160;               // 同步导入的提交标题可能很长, 截断免得一行糊满整篇

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function parseArgs(argv) {
  const o = { write: false, includeOther: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--write') o.write = true;
    else if (a === '--include-other') o.includeOther = true;
    else if (a === '--json') o.json = true;
    else if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--since' || a === '--until' || a === '--version' || a === '--date') {
      const v = argv[++i];
      if (v === undefined) throw usageError(`${a} 后面要跟一个值`);
      o[a.slice(2)] = v;
    } else throw usageError(`认不出的参数: ${a}`);
  }
  return o;
}

function usageError(msg) {
  const e = new Error(msg);
  e.usage = true;
  return e;
}

const HELP = `用法: node scripts/update-changelog.mjs [选项]

  --since <ref>       区间起点（不含），默认取最近一个 v* 标签
  --until <ref>       区间终点（含），默认 HEAD
  --version <x.y.z>   写入哪个版本的小节（不给则只打印，不落盘）
  --date <YYYY-MM-DD> 发布/落款日期，默认今天
  --write             写进 CHANGELOG.md（替换「未发布」小节）
  --include-other     不符合规范的提交也列进「其它」小节
  --json              以 JSON 输出（给 CI 或其它脚本用）
  -h, --help          看这页`;

// 一条提交标题 -> {type, scope, subject, breaking} 或 null（认不出来）
function parseSubject(raw) {
  let s = String(raw || '').trim();
  if (!s || /^Merge (branch|remote-tracking|tag)/i.test(s)) return null;

  let breaking = false;
  const trim = (t) => (t.length > MAX_SUBJECT ? t.slice(0, MAX_SUBJECT) + '…' : t);
  const m = s.match(AI_RE) || s.match(TAG_RE);
  if (m) {
    const type = AI_TAGS[m[1]] || OTHER;
    return { type, scope: '', subject: trim(m[2].trim()), breaking: false };
  }
  const sy = s.match(SYNC_RE);          // 格式同步提交: 剥掉前缀后按规范再解析一次
  if (sy) s = sy[1].trim();
  if (REVERT_RE.test(s)) {
    return { type: 'revert', scope: '', subject: trim(s.replace(REVERT_RE, '').trim() || s), breaking: false };
  }
  const cc = s.match(CC_RE);
  if (cc) {
    if (cc[3]) breaking = true;
    return { type: cc[1], scope: (cc[2] || '').trim(), subject: trim(cc[4].trim()), breaking };
  }
  return null;
}

// 提交正文里的 BREAKING CHANGE / BREAKING-CHANGE 也算破坏性变更
const hasBreakingBody = (body) => /^BREAKING[ -]CHANGE:/m.test(body || '');

function collect(since, until) {
  const range = since ? `${since}..${until}` : until;
  const fmt = '%H%x1f%ad%x1f%s%x1f%b%x1e';
  const out = git(['log', '--no-merges', `--format=${fmt}`, '--date=short', range, '--']);
  const kept = [];
  const skipped = [];
  const seen = new Set();
  for (const chunk of out.split('\x1e')) {
    const line = chunk.replace(/^\n+/, '');
    if (!line.trim()) continue;
    const [sha, date, subject, body] = line.split('\x1f');
    const parsed = parseSubject(subject);
    if (!parsed) {
      skipped.push({ sha: (sha || '').slice(0, 8), subject: (subject || '').trim() });
      continue;
    }
    if (hasBreakingBody(body)) parsed.breaking = true;
    const key = `${parsed.type}|${parsed.scope}|${parsed.subject}`;   // 同步导入会重复, 同题只留一条
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push({ ...parsed, sha: (sha || '').slice(0, 8), date: (date || '').trim() });
  }
  return { kept, skipped };
}

function renderBody(commits, includeOther) {
  const byType = new Map();
  for (const c of commits) {
    const type = SECTION_OF.has(c.type) ? c.type : OTHER;
    if (!byType.has(type)) byType.set(type, []);
    byType.get(type).push(c);
  }
  const lines = [];
  const emit = (type, title) => {
    const list = byType.get(type);
    if (!list || !list.length) return;
    lines.push(`### ${title}`, '');
    for (const c of list) {
      const scope = c.scope ? `**${c.scope}**: ` : '';
      const brk = c.breaking ? '**⚠️ 破坏性变更** — ' : '';
      lines.push(`- ${brk}${scope}${c.subject}`);
    }
    lines.push('');
    byType.delete(type);
  };
  for (const [type, title] of SECTIONS) emit(type, title);
  if (includeOther) emit(OTHER, '其它');
  return lines.join('\n').trimEnd();
}

function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// 把「未发布」小节的正文换成新版本小节, 并在文件顶部保留一个空的「未发布」
function writeIntoChangelog(text, version, date, body) {
  const section = `${UNRELEASED}\n\n<!-- 未发布的改动攒在这里；发版时由 scripts/update-changelog.mjs 生成新小节 -->`;
  const released = `## [${version}] - ${date}\n\n${body}`;
  const i = text.indexOf(UNRELEASED);
  if (i < 0) {
    throw usageError(`CHANGELOG.md 里找不到「${UNRELEASED}」小节，先手工补一个再跑 --write`);
  }
  // 「未发布」小节的结束位置 = 下一个二级标题
  const after = text.indexOf('\n## ', i + UNRELEASED.length);
  const head = text.slice(0, i);
  const tail = after < 0 ? '' : text.slice(after + 1);
  return `${head}${section}\n\n${released}\n\n${tail}`.replace(/\n{4,}/g, '\n\n\n');
}

function lastTag() {
  try {
    return git(['describe', '--tags', '--abbrev=0', '--match', 'v*']).trim();
  } catch {
    return '';
  }
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`✗ ${e.message}\n\n${HELP}`);
    return 1;
  }
  if (opts.help) {
    console.log(HELP);
    return 0;
  }
  if (!existsSync(join(ROOT, '.git'))) {
    console.error(`✗ ${ROOT} 不是 git 仓库根目录`);
    return 1;
  }

  const until = opts.until || 'HEAD';
  let since = opts.since;
  if (!since) {
    since = lastTag();
    if (since) console.error(`· 区间起点取最近标签 ${since}`);
    else console.error('· 没有 v* 标签，从第一个提交开始（建议后续发版都打 tag）');
  }

  let kept;
  let skipped;
  try {
    ({ kept, skipped } = collect(since, until));
  } catch (e) {
    console.error(`✗ 读 git 历史失败: ${e.message}`);
    return 2;
  }

  const body = renderBody(kept, opts.includeOther);
  const warn = skipped.length
    ? `· ${skipped.length} 条提交不符合 Conventional Commits，未收录（要一并列出加 --include-other）：\n` +
      skipped.slice(0, 10).map((s) => `    ${s.sha} ${s.subject.slice(0, 72)}`).join('\n') +
      (skipped.length > 10 ? `\n    … 还有 ${skipped.length - 10} 条` : '')
    : '';
  const counted = SECTIONS.map(([t, title]) =>
    `${title.replace(/^\S+\s/, '')} ${kept.filter((c) => c.type === t).length}`).join(' · ');

  if (opts.json) {
    console.log(JSON.stringify({ since, until, version: opts.version || null, body, kept, skipped }, null, 2));
    return 0;
  }
  if (!body) {
    console.error(`✗ ${since}..${until} 区间内没有可收录的提交`);
    if (warn) console.error(warn);
    return 2;
  }
  console.error(`· 区间 ${since}..${until}：收录 ${kept.length} 条（${counted}）`);
  if (warn) console.error(warn);

  if (!opts.write) {
    console.log(body);
    return 0;
  }
  if (!opts.version) {
    console.error('✗ --write 必须同时给 --version（要写哪个版本的小节）');
    return 1;
  }
  const date = opts.date || today();
  const next = writeIntoChangelog(readFileSync(CHANGELOG, 'utf8'), opts.version, date, body);
  writeFileSync(CHANGELOG, next, 'utf8');
  console.error(`✓ 已写入 CHANGELOG.md: ## [${opts.version}] - ${date}`);
  return 0;
}

process.exit(main());
