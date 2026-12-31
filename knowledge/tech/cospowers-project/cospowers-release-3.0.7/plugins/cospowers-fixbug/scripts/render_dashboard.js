'use strict';

/**
 * 生成本地 HTML 排障看板报告（自包含单文件，无外部依赖、无网络请求）
 *
 * 用途：读取某个 TD（或非 TD 排障）各阶段产出的 Markdown 产物，
 *       渲染成一份可直接用浏览器打开的 dashboard.html，供人工快速纵览。
 *
 * 调用方式：
 *   node render_dashboard.js <stageRoot> [--title <标题>]
 *   例：node render_dashboard.js <fixbugRoot>/2026081200380
 *       node render_dashboard.js <fixbugRoot>/_reports --title 2026-08-12-tray-crash-on-stop
 *   （<fixbugRoot> = <docsRoot>/fixbug，由 scripts/paths.mjs 解析）
 *
 * 输入：stageRoot 下 output/ 与 internal/ 两个子目录中的 .md 产物（td-info / bug-analysis /
 *       kb-routing / bug-solution / fix-review / bug-closure / investigate-evaluation /
 *       image_evidence_* / troubleshooting report）；为兼容旧布局，也扫描 stageRoot 根目录
 * 输出：<stageRoot>/output/dashboard.html
 *
 * 设计原则：
 *   - 精简优先：默认只呈现「关键指标 + 总结 + 修复信息 + 验证」等摘要区，产物全文收入可折叠附录
 *   - 纯本地：不发起任何 HTTP 请求，不依赖外部 CDN/字体/脚本
 *   - 容错：缺失的产物跳过而非报错；无任何产物时仍生成可读的「未找到产物」页面
 *   - 零依赖：仅用 Node 内置模块
 *   - 防 XSS：所有产物文本经 HTML 转义后再内联
 *   - 统计提取：从产物中尽力抽取置信度/根因/验证状态/变更文件等关键字段；抽取不到显示「未登记」，绝不编造
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// 产物在附录中的展示顺序与标题（文件名 → 展示名）
const ARTIFACTS = [
  { file: 'td-info.md', label: 'TD 信息 / 5W1H', stage: 'Stage 1 · bug-triage' },
  { file: 'bug-analysis.md', label: '根因分析', stage: 'Stage 2 · bug-investigate' },
  { file: 'kb-routing.md', label: '知识库模块路由', stage: 'Stage 2 · bug-investigate' },
  { file: 'investigate-evaluation.md', label: '独立评审报告', stage: 'Stage 2 · bug-investigate' },
  { file: 'bug-solution.md', label: '修复方案', stage: 'Stage 3 · bug-fix' },
  { file: 'fix-review.md', label: '修复审查 / 验证记录', stage: 'Stage 3 · bug-fix' },
  { file: 'bug-closure.md', label: '闭环总结', stage: 'Stage 4 · bug-closure' },
];

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 产物搜索目录：正式产物在 output/、过程文件在 internal/；同时保留 stageRoot 根目录
 * 以兼容旧布局（产物未分层时的历史数据）。按此顺序查找，先命中者优先。
 */
function searchDirs(stageRoot) {
  return [path.join(stageRoot, 'output'), path.join(stageRoot, 'internal'), stageRoot];
}

/** 收集 stageRoot 下所有画像产物（含 image_evidence_N 与 troubleshooting 报告） */
function collectArtifacts(stageRoot) {
  const found = [];
  const seen = new Set();
  const dirs = searchDirs(stageRoot);
  const readFirst = (file) => {
    for (const d of dirs) {
      const p = path.join(d, file);
      if (fs.existsSync(p)) return { p, content: fs.readFileSync(p, 'utf8') };
    }
    return null;
  };
  for (const a of ARTIFACTS) {
    const hit = readFirst(a.file);
    if (hit) {
      found.push({ ...a, path: hit.p, content: hit.content });
      seen.add(a.file);
    }
  }
  // 非 TD 驱动：troubleshooting report（日期-issue 命名）
  if (!seen.has('bug-analysis.md')) {
    for (const d of dirs) {
      for (const f of safeReaddir(d)) {
        if (/-troubleshooting\.md$/u.test(f)) {
          found.push({
            file: f,
            label: '排障报告',
            stage: '非 TD 驱动',
            path: path.join(d, f),
            content: fs.readFileSync(path.join(d, f), 'utf8'),
          });
        }
      }
    }
  }
  // 图片证据附录
  for (const d of dirs) {
    for (const f of safeReaddir(d)) {
      if (/^image_evidence_\d+\.md$/u.test(f)) {
        found.push({
          file: f,
          label: `图片证据 ${f.replace(/\D+/gu, '')}`,
          stage: 'Stage 2 · bug-investigate',
          path: path.join(d, f),
          content: fs.readFileSync(path.join(d, f), 'utf8'),
        });
      }
    }
  }
  return found;
}

function safeReaddir(dir) {
  try {
    return fs.readdirSync(dir);
  } catch (_) {
    return [];
  }
}

// 行前缀：允许标题井号、列表符号、有序编号（如 "### 1. "）、粗体包裹、以及"（开发填）"之类括注
const LABEL_PREFIX = '(?:#{1,6}\\s*)?(?:[-*+]\\s+)?(?:\\d+[.、)]\\s*)?(?:\\*\\*)?';
const LABEL_SUFFIX = '(?:\\(\\s*[^)]*\\s*\\)|（[^）]*）)?\\s*(?:\\*\\*)?';

/** 按标签取“标签后的首段/首行”文本（找不到返回 null，不编造） */
function pickAfterLabel(text, labels) {
  for (const label of labels) {
    // 形式一：标签与正文同行 —— "...：正文"
    const re = new RegExp(
      `(?:^|\\n)\\s*${LABEL_PREFIX}${label}${LABEL_SUFFIX}\\s*[:：]\\s*([^\\n]+)`,
      'u',
    );
    const m = text.match(re);
    if (m && m[1].trim()) return m[1].trim();
    // 形式二：标签独占一行（或以标题形式），正文在下一非空行
    const re2 = new RegExp(
      `(?:^|\\n)\\s*${LABEL_PREFIX}${label}${LABEL_SUFFIX}\\s*[:：]?\\s*\\n+\\s*([^\\n#|][^\\n]*)`,
      'u',
    );
    const m2 = text.match(re2);
    if (m2 && m2[1].trim()) return m2[1].trim();
  }
  return null;
}

/** 按标签取该标签所属“小节”的正文（支持编号标题如 "### 1. 问题原因（开发填）"），到下一同级标题为止 */
function pickLabelSection(text, labels) {
  const lines = text.split(/\r?\n/u);
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i].match(/^(#{1,6})\s+(.*)$/u);
    const isHeading = Boolean(h);
    const raw = h ? h[2] : lines[i];
    for (const label of labels) {
      const re = new RegExp(`^\\s*(?:\\d+[.、)]\\s*)?(?:\\*\\*)?${label}${LABEL_SUFFIX}`, 'u');
      if (!re.test(raw)) continue;
      // 同行冒号后有正文
      const inline = raw.match(/[:：]\s*(.+)$/u);
      if (inline && inline[1].trim() && !/^（[^）]*）$/u.test(inline[1].trim())) {
        return inline[1].trim();
      }
      if (!isHeading) {
        // 非标题行：取紧随其后到空行/下一标题前的内容
        const buf = [];
        for (let j = i + 1; j < lines.length; j++) {
          if (/^\s*$/u.test(lines[j]) || /^#{1,6}\s/u.test(lines[j])) break;
          buf.push(lines[j]);
        }
        if (buf.join('\n').trim()) return buf.join('\n').trim();
      } else {
        const level = h[1].length;
        const buf = [];
        for (let j = i + 1; j < lines.length; j++) {
          const nh = lines[j].match(/^(#{1,6})\s+/u);
          if (nh && nh[1].length <= level) break;
          buf.push(lines[j]);
        }
        if (buf.join('\n').trim()) return buf.join('\n').trim();
      }
    }
  }
  return null;
}

/** 取某标题段落的正文（到下一个同级或更高级标题为止），找不到返回 null */
function pickSection(text, headingRe) {
  const lines = text.split(/\r?\n/u);
  let start = -1;
  let level = 0;
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i].match(/^(#{1,6})\s+(.*)$/u);
    if (h && headingRe.test(h[2])) {
      start = i + 1;
      level = h[1].length;
      break;
    }
  }
  if (start === -1) return null;
  const buf = [];
  for (let i = start; i < lines.length; i++) {
    const h = lines[i].match(/^(#{1,6})\s+/u);
    if (h && h[1].length <= level) break;
    buf.push(lines[i]);
  }
  const body = buf.join('\n').trim();
  return body || null;
}

/** 从产物中抽取修复信息：变更文件列表（找不到返回 null） */
function extractChangedFiles(artifacts) {
  // 优先 fix-review.md 的「修复记录」里的「变更文件」；否则 bug-solution 变更确认清单
  const fixReview = artifacts.find((a) => a.file === 'fix-review.md');
  if (fixReview) {
    const fromLabel = pickAfterLabel(fixReview.content, ['变更文件', 'Changed Files']);
    if (fromLabel) {
      return fromLabel
        .split(/[、,，]\s*/u)
        .map((x) => x.replace(/^[-*\s]+/u, '').trim())
        .filter(Boolean);
    }
  }
  const solution = artifacts.find((a) => a.file === 'bug-solution.md');
  if (solution) {
    // 变更确认清单表格中的「文件」列（第 2 列）
    const files = new Set();
    for (const line of solution.content.split(/\r?\n/u)) {
      if (!/^\s*\|.*\|\s*$/u.test(line)) continue;
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      if (cells.length < 2) continue;
      if (/^[\s|:-]+$/u.test(line.replace(/\|/gu, ''))) continue;
      const cand = cells[1];
      if (/^\[.*\]$/u.test(cand)) continue; // 模板占位
      if (/[/\\].*\.\w+$/u.test(cand) || /\.(c|h|cpp|cc|go|py|js|ts|java|rs|md|json|sh)$/u.test(cand)) {
        files.add(cand.replace(/`/gu, ''));
      }
    }
    if (files.size) return [...files];
  }
  return null;
}

/** 在 stageRoot 所属 git 仓库跑 git diff --stat，返回 {files, insertions, deletions} 或 null */
function gitDiffStat(stageRoot) {
  const run = (args) => {
    try {
      return execFileSync('git', args, {
        cwd: stageRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 5000,
      });
    } catch (_) {
      return null;
    }
  };
  // 确认在 git 仓库内
  if (run(['rev-parse', '--is-inside-work-tree']) === null) return null;
  const stat = run(['diff', '--numstat', 'HEAD']);
  if (stat === null) return null;
  let files = 0;
  let insertions = 0;
  let deletions = 0;
  const tally = (text) => {
    for (const line of text.trim().split(/\r?\n/u)) {
      if (!line) continue;
      const [ins, del] = line.split('\t');
      if (ins === undefined || del === undefined) continue;
      files += 1;
      insertions += Number(ins) || 0;
      deletions += Number(del) || 0;
    }
  };
  tally(stat);
  // 补上未跟踪的新增文件（git diff --numstat HEAD 不含 untracked）
  const untracked = run(['ls-files', '--others', '--exclude-standard']);
  if (untracked) {
    const newFiles = untracked.trim().split(/\r?\n/u).filter(Boolean);
    for (const f of newFiles) {
      try {
        const body = fs.readFileSync(path.join(stageRoot, f), 'utf8');
        if (body.includes('\u0000')) continue; // 跳过二进制
        files += 1;
        insertions += body.split('\n').length - 1 || 0;
      } catch (_) {
        /* ignore */
      }
    }
  }
  if (!files) return null;
  return { files, insertions, deletions };
}

/**
 * 抽取置信度（0-100 的百分比字符串，如 "85"），抽不到或越界返回 null（显示「未登记」，绝不编造）。
 *
 * 取值的严格约束（修复「评审行号被误当置信度」的历史 bug）：
 *   - 必须按「行」匹配，禁止跨行偷懒匹配到评审说明里的文件名行号（如 "bug-analysis.md:186"）
 *   - 置信度与数字之间**不得**夹带比较符（`≤`/`<`/`>`/`≥`）或逗号等间隔，
 *     借此天然排除评审行的 `置信度 ≤50% | PASS —— …bug-analysis.md:186`（其 186 无 `%`、50 前有 `≤`）
 *   - 数字后必须紧跟百分号（`%`），杜绝把任意数字当成置信度
 *   - 数值必须 0<=n<=100，>100 一律判为抽取失败
 * 优先匹配带「综合 / 整体 / 假设 / 根因」上下文的行（更贴近权威结论）。
 */
function extractConfidence(text) {
  const lines = text.split(/\r?\n/u);
  // 置信度与数字之间只允许空白、冒号、加粗星号；比较符/汉字会中断匹配
  const re = /置信度\s*(?:为|是)?\s*[:：]?\s*\**\s*(\d{1,3})\s*\**\s*%/u;
  const candidates = [];
  for (const line of lines) {
    const m = line.match(re);
    if (!m) continue;
    const n = Number(m[1]);
    if (!Number.isFinite(n) || n < 0 || n > 100) continue; // 越界即判失败
    // 带「综合/整体/假设/根因」等权威上下文的行优先级更高
    const strong = /综合|整体|总体|最终|假设|根因/u.test(line.slice(0, m.index));
    candidates.push({ n: String(n), strong });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => Number(b.strong) - Number(a.strong));
  return candidates[0].n;
}

/**
 * 抽取故障分类（如 Logic / Config / 内存越界）。抽不到或疑为 prose 返回 null（显示「未登记」）。
 *
 * 严格约束（修复「分类徽章显示整句 prose」的历史 bug）：
 *   - 只认明确标签「故障分类 / 缺陷分类 / classification」，**不认裸「类型」**
 *     （裸「类型」会命中「改动文件类型：…」等验证段文字）
 *   - 值长度 ≤ 40 字符，且不得含句末标点/换行——超出即判为 prose，判失败
 */
function extractClassification(text) {
  const re = /(?:故障分类|缺陷分类|classification)\s*[:：]\s*\**\s*([^\n|*]+)/iu;
  const m = text.match(re);
  if (!m) return null;
  const v = m[1].trim();
  if (!v || v.length > 40) return null;
  if (/[。；;，,、]$/u.test(v)) return null;
  return v;
}

/** 抽取结构化摘要与总结（找不到返回 null，不编造） */
function extractSummary(artifacts, stageRoot) {
  const byFile = (f) => artifacts.find((a) => a.file === f);
  const analysis = byFile('bug-analysis.md');
  const solution = byFile('bug-solution.md');
  const fixReview = byFile('fix-review.md');
  const closure = byFile('bug-closure.md');
  const report = artifacts.find((a) => /-troubleshooting\.md$/u.test(a.file));
  const all = artifacts.map((a) => a.content).join('\n');

  const pick = (re) => {
    const m = all.match(re);
    return m ? m[1].trim() : null;
  };
  const confidence = extractConfidence(all);
  // 只认明确标签「故障分类/缺陷分类/classification」；不得用裸「类型」——
  // 否则会误命中「改动文件类型：…」这类验证段prose，把整句话当成分类
  const classification = extractClassification(all);
  const verification = pick(/(?:状态|Status)\s*[:：]\s*(skipped[^\n]*|passed[^\n]*|PASS[^\n]*|通过[^\n]*)/u);

  // 原因：优先闭环四项「问题原因」，回退 bug-analysis「根本原因」
  const cause =
    (closure && (pickLabelSection(closure.content, ['问题原因']) || pickAfterLabel(closure.content, ['问题原因']))) ||
    (analysis && pickSection(analysis.content, /^(根本原因|根因|Root Cause)\s*$/u)) ||
    (report && pickSection(report.content, /^(根本原因|根因|Root Cause)\s*$/u)) ||
    null;

  // 解决方案：优先闭环四项「修改原理」，回退 bug-solution「修复策略」
  const fix =
    (closure && (pickLabelSection(closure.content, ['修改原理']) || pickAfterLabel(closure.content, ['修改原理']))) ||
    (solution && pickSection(solution.content, /^修复策略\s*$/u)) ||
    null;

  // 测试建议：优先闭环四项「测试建议」，回退 bug-solution「测试验证」下的单元测试要点
  const testAdvice =
    (closure &&
      (pickLabelSection(closure.content, ['测试建议']) || pickAfterLabel(closure.content, ['测试建议']))) ||
    (solution && pickSection(solution.content, /^测试验证\s*$/u)) ||
    null;

  // 影响模块：闭环四项「可能影响的模块」
  const impactModules =
    (closure && (pickLabelSection(closure.content, ['可能影响的模块']) || pickAfterLabel(closure.content, ['可能影响的模块']))) ||
    null;

  // 修复信息：变更文件列表优先取产物登记。
  // 改动量仅在「存在修复类产物」时才尝试从 git 取 —— 否则 stageRoot 只是产物目录，
  // 跑 git 会误把整个仓库的未提交改动算作本次修复量。
  const hasFixContext = artifacts.some((a) => a.file === 'fix-review.md' || a.file === 'bug-solution.md');
  const changedFiles = extractChangedFiles(artifacts);
  const diffStat = hasFixContext ? gitDiffStat(stageRoot) : null;
  const changedFilesFromGit = !changedFiles || !changedFiles.length;
  const testScenario = (fixReview && pickAfterLabel(fixReview.content, ['bug 场景测试', 'bug场景测试'])) || null;
  const regression = (fixReview && pickAfterLabel(fixReview.content, ['回归测试'])) || null;

  return {
    confidence,
    classification,
    verification,
    cause,
    fix,
    testAdvice,
    impactModules,
    changedFiles,
    changedFilesFromGit,
    diffStat,
    testScenario,
    regression,
  };
}

function renderMarkdown(md) {
  // 轻量 Markdown → HTML：仅处理标题/列表/表格/代码块/段落，够看板阅读即可
  const lines = md.split(/\r?\n/u);
  const out = [];
  let inCode = false;
  let codeBuf = [];
  let inTable = false;
  let listType = null;

  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  };
  const closeTable = () => {
    if (inTable) {
      out.push('</tbody></table>');
      inTable = false;
    }
  };

  for (const line of lines) {
    const fence = line.match(/^```/u);
    if (fence) {
      if (inCode) {
        out.push(`<pre><code>${escapeHtml(codeBuf.join('\n'))}</code></pre>`);
        codeBuf = [];
        inCode = false;
      } else {
        closeList();
        closeTable();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      continue;
    }

    const h = line.match(/^(#{1,6})\s+(.*)$/u);
    if (h) {
      closeList();
      closeTable();
      const lvl = Math.min(h[1].length + 1, 6);
      out.push(`<h${lvl}>${escapeHtml(h[2])}</h${lvl}>`);
      continue;
    }

    if (/^\s*\|.*\|\s*$/u.test(line)) {
      closeList();
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      if (/^[\s|:-]+$/u.test(line.replace(/\|/gu, ''))) continue; // 分隔行
      if (!inTable) {
        out.push('<table><tbody>');
        inTable = true;
        out.push(`<tr>${cells.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr>`);
      } else {
        out.push(`<tr>${cells.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`);
      }
      continue;
    }
    closeTable();

    const ul = line.match(/^\s*[-*]\s+(.*)$/u);
    const ol = line.match(/^\s*\d+\.\s+(.*)$/u);
    if (ul || ol) {
      const want = ul ? 'ul' : 'ol';
      if (listType !== want) {
        closeList();
        out.push(`<${want}>`);
        listType = want;
      }
      out.push(`<li>${escapeHtml((ul || ol)[1])}</li>`);
      continue;
    }
    closeList();

    if (line.trim() === '') continue;
    out.push(`<p>${escapeHtml(line)}</p>`);
  }
  if (inCode && codeBuf.length) out.push(`<pre><code>${escapeHtml(codeBuf.join('\n'))}</code></pre>`);
  closeList();
  closeTable();
  return out.join('\n');
}

/** 渲染「总结」区：原因 / 解决方案 / 测试建议 / 影响模块 */
function renderSummary(s) {
  const rows = [];
  if (s.cause) rows.push(['原因', `<div class="md">${renderMarkdown(s.cause)}</div>`]);
  if (s.fix) rows.push(['解决方案', `<div class="md">${renderMarkdown(s.fix)}</div>`]);
  if (s.impactModules) rows.push(['影响模块', `<p>${escapeHtml(s.impactModules)}</p>`]);
  if (s.testAdvice) rows.push(['测试建议', `<div class="md">${renderMarkdown(s.testAdvice)}</div>`]);
  if (!rows.length) return '';
  const body = rows
    .map(
      ([k, v]) => `<div class="kv"><div class="kv-k">${escapeHtml(k)}</div><div class="kv-v">${v}</div></div>`,
    )
    .join('\n');
  return `
  <section class="card" id="summary">
    <div class="card-head"><span class="stage">总结</span><h2>问题 · 方案 · 测试</h2></div>
    <div class="kv-list">${body}</div>
  </section>`;
}

/** 渲染「修复信息」区：变更文件 + 改动量 + 测试结果 */
function renderFixInfo(s) {
  const hasFiles = s.changedFiles && s.changedFiles.length;
  const hasStat = s.diffStat;
  const hasTest = s.testScenario || s.regression;
  if (!hasFiles && !hasStat && !hasTest) return '';

  const statLine = hasStat
    ? `<span class="diff" title="工作区未提交改动（含未跟踪文件）——可能含本次修复以外的变更"><b>+${hasStat.insertions}</b> <i>-${hasStat.deletions}</i> · ${hasStat.files} 文件</span>`
    : '';
  const fileList = hasFiles
    ? `<ul class="files">${s.changedFiles.map((f) => `<li><code>${escapeHtml(f)}</code></li>`).join('')}</ul>${
        !s.changedFilesFromGit && hasStat
          ? `<p class="muted">（总改动量 ${hasStat.files} 文件取自 git，可能含本次产物以外的变更）</p>`
          : ''
      }`
    : hasStat
      ? `<p class="muted">变更文件：产物未登记；git 工作区共 ${hasStat.files} 个文件有改动</p>`
      : '<p class="muted">变更文件：未登记</p>';
  const testRows = [];
  if (s.testScenario) testRows.push(['bug 场景测试', s.testScenario]);
  if (s.regression) testRows.push(['回归测试', s.regression]);
  const testBlock = testRows.length
    ? `<div class="kv-list">${testRows
        .map(
          ([k, v]) => `<div class="kv"><div class="kv-k">${escapeHtml(k)}</div><div class="kv-v"><p>${escapeHtml(v)}</p></div></div>`,
        )
        .join('')}</div>`
    : '';

  return `
  <section class="card" id="fix-info">
    <div class="card-head">
      <span class="stage">修复信息</span><h2>改动与验证</h2>${statLine}
    </div>
    <div class="kv-list">
      <div class="kv"><div class="kv-k">变更文件</div><div class="kv-v">${fileList}</div></div>
    </div>
    ${testBlock}
  </section>`;
}

/** 读取插件版本（用于产物版本戳）；读不到降级为「版本未登记」 */
function pluginVersion() {
  try {
    const pkg = require(path.join(__dirname, '..', '.claude-plugin', 'plugin.json'));
    return pkg && pkg.version ? pkg.version : null;
  } catch (_) {
    return null;
  }
}

/** 本地时区「YYYY-MM-DD HH:mm:ss」，与各产物 .md 版本戳口径一致（不用 toISOString，那是 UTC） */
function localStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function buildHtml(stageRoot, title, artifacts) {
  const s = extractSummary(artifacts, stageRoot);
  const now = localStamp();
  const version = pluginVersion();
  const stamp = `cospowers-fixbug ${version ? `v${version}` : '(版本未登记)'} · 生成于 ${now}`;

  const badge = (label, value, cls) =>
    value ? `<div class="metric ${cls || ''}"><span>${escapeHtml(label)}</span><b>${escapeHtml(value)}</b></div>` : '';

  const summarySection = renderSummary(s);
  const fixInfoSection = renderFixInfo(s);

  // 只对实际存在的区渲染导航，避免无效锚点
  const nav = [
    ['#summary', '总结', summarySection],
    ['#fix-info', '修复信息', fixInfoSection],
    ['#appendix', '产物全文', artifacts.length ? 'x' : ''],
  ]
    .filter(([, , present]) => present)
    .map(([href, label]) => `<a href="${href}">${escapeHtml(label)}</a>`)
    .join('');

  // 产物全文收入折叠附录（默认收起），保证首页精简
  const appendix = artifacts.length
    ? artifacts
        .map(
          (a) => `
      <details class="artifact" id="${escapeHtml(a.file)}">
        <summary><span class="stage">${escapeHtml(a.stage)}</span> <b>${escapeHtml(a.label)}</b> <code class="fname">${escapeHtml(a.file)}</code></summary>
        <div class="md">${renderMarkdown(a.content)}</div>
      </details>`,
        )
        .join('\n')
    : '<p>未找到任何排障产物（.md）。请确认 stageRoot 路径正确，或先执行 bug-triage / bug-investigate。</p>';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · 排障看板</title>
<style>
  :root { --fg:#1f2328; --muted:#656d76; --border:#d0d7de; --bg:#f6f8fa; --accent:#0969da; --ok:#1a7f37; --warn:#9a6700; --bad:#cf222e; }
  * { box-sizing: border-box; }
  body { margin:0; font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans CJK SC",sans-serif; color:var(--fg); background:var(--bg); }
  header { background:#fff; border-bottom:1px solid var(--border); padding:20px 28px; }
  header h1 { margin:0 0 4px; font-size:18px; }
  header .sub { color:var(--muted); font-size:12px; }
  .metrics { display:flex; flex-wrap:wrap; gap:12px; margin-top:14px; }
  .metric { background:var(--bg); border:1px solid var(--border); border-radius:6px; padding:8px 14px; min-width:140px; }
  .metric span { display:block; color:var(--muted); font-size:12px; }
  .metric b { font-size:15px; }
  .metric.ok b { color:var(--ok); } .metric.warn b { color:var(--warn); } .metric.bad b { color:var(--bad); }
  nav { padding:12px 28px; display:flex; flex-wrap:wrap; gap:10px; background:#fff; border-bottom:1px solid var(--border); position:sticky; top:0; z-index:10; }
  nav a { color:var(--accent); text-decoration:none; font-size:13px; }
  nav a:hover { text-decoration:underline; }
  main { max-width:960px; margin:0 auto; padding:24px 20px 60px; }
  .card { background:#fff; border:1px solid var(--border); border-radius:8px; margin-bottom:20px; overflow:hidden; }
  .card-head { padding:14px 20px; border-bottom:1px solid var(--border); background:#fff; display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
  .card-head .stage { display:inline-block; font-size:11px; color:var(--accent); background:#ddf4ff; border-radius:10px; padding:1px 8px; }
  .card-head h2 { margin:0; font-size:16px; }
  .card-head .diff { margin-left:auto; font-size:12px; color:var(--muted); }
  .card-head .diff b { color:var(--ok); } .card-head .diff i { color:var(--bad); font-style:normal; }
  .kv-list { padding:8px 20px 14px; }
  .kv { display:flex; gap:14px; padding:8px 0; border-top:1px solid var(--border); }
  .kv:first-child { border-top:none; }
  .kv-k { flex:0 0 84px; color:var(--muted); font-size:13px; }
  .kv-v { flex:1 1 auto; min-width:0; }
  .kv-v p { margin:4px 0; }
  ul.files { margin:4px 0; padding-left:18px; }
  ul.files code, .fname { font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:12px; }
  .muted { color:var(--muted); }
  .md h2,.md h3,.md h4 { margin:16px 0 8px; }
  .md table { border-collapse:collapse; width:100%; margin:8px 0; font-size:13px; }
  .md th,.md td { border:1px solid var(--border); padding:6px 10px; text-align:left; vertical-align:top; }
  .md th { background:var(--bg); }
  .md pre { background:#0d1117; color:#e6edf3; padding:12px 14px; border-radius:6px; overflow:auto; font-size:12px; }
  .md code { font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; }
  .md p { margin:8px 0; }
  .md ul, .md ol { margin:8px 0; padding-left:0; list-style-position:inside; }
  .md li { padding-left:1.2em; text-indent:-1.2em; }
  details.artifact { background:#fff; border:1px solid var(--border); border-radius:8px; margin-bottom:12px; overflow:hidden; }
  details.artifact > summary { cursor:pointer; padding:12px 18px; font-size:14px; list-style:none; display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
  details.artifact > summary::-webkit-details-marker { display:none; }
  details.artifact > summary::before { content:"▸"; color:var(--muted); }
  details.artifact[open] > summary::before { content:"▾"; }
  details.artifact > summary .stage { font-size:11px; color:var(--accent); background:#ddf4ff; border-radius:10px; padding:1px 8px; }
  details.artifact > .md { padding:0 18px 16px; }
  footer { text-align:center; color:var(--muted); font-size:12px; padding:20px; }
</style>
</head>
<body>
<header>
  <h1>排障看板 · ${escapeHtml(title)}</h1>
  <div class="sub">来源：${escapeHtml(stageRoot)} ｜ ${escapeHtml(stamp)} ｜ 本地静态报告，无外部请求</div>
  <div class="metrics">
    ${badge('置信度', s.confidence ? `${s.confidence}%` : null, s.confidence && Number(s.confidence) >= 80 ? 'ok' : 'warn')}
    ${badge('故障分类', s.classification, '')}
    ${badge('验证状态', s.verification, /skip/iu.test(s.verification || '') ? 'warn' : 'ok')}
    ${badge('改动量', s.diffStat ? `+${s.diffStat.insertions}/-${s.diffStat.deletions}` : null, '')}
  </div>
</header>
<nav>${nav}</nav>
<main>
  ${summarySection}
  ${fixInfoSection}
  <h2 id="appendix" style="font-size:15px;color:#656d76;margin:24px 0 10px;">产物全文（点击展开）</h2>
  ${appendix}
</main>
<footer>由 ${escapeHtml(stamp)} 本地生成 · 无网络上报</footer>
</body>
</html>`;
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error('用法: node render_dashboard.js <stageRoot> [--title <标题>]');
    process.exit(1);
  }
  const stageRoot = path.resolve(args[0]);
  let title = path.basename(stageRoot);
  const ti = args.indexOf('--title');
  if (ti !== -1 && args[ti + 1]) title = args[ti + 1];

  if (!fs.existsSync(stageRoot)) {
    console.error(`stageRoot 不存在: ${stageRoot}`);
    process.exit(1);
  }

  const artifacts = collectArtifacts(stageRoot);
  const html = buildHtml(stageRoot, title, artifacts);
  const outDir = path.join(stageRoot, 'output');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'dashboard.html');
  fs.writeFileSync(outPath, html, 'utf8');
  console.log(`✅ 看板已生成: ${outPath}（${artifacts.length} 份产物）`);
}

if (require.main === module) main();

module.exports = {
  collectArtifacts,
  buildHtml,
  renderMarkdown,
  extractSummary,
  extractConfidence,
  extractClassification,
  localStamp,
  extractChangedFiles,
  gitDiffStat,
  pickAfterLabel,
  pickLabelSection,
  pickSection,
  escapeHtml,
};
