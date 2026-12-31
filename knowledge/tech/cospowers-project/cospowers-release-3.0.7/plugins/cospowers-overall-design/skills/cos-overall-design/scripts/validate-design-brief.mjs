#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, parse, resolve } from "node:path";
import { stageRootFor } from "../../../scripts/paths.mjs";

const BRIEF_HEADINGS = [
  "## 1. REQ 与 TRD 承接基线",
  "## 2. 设计决策门确认",
  "## 3. Plan 分析记录",
  "## 4. 确认摘要",
];
const MATRIX_HEADERS = [
  "REQ",
  "设计对象",
  "风险等级与依据",
  "适用设计维度及裁剪依据",
  "Plan 前必须关闭的系统级决定",
  "已确认结论、处置与依据",
  "可留给 Plan 的落实细节",
  "TRD 精确落点",
];
const GATE_HEADERS = ["权威修订", "风险与适用性矩阵落点", "覆盖的 REQ / 设计对象", "用户确认摘要", "状态"];

function valueAfter(flag) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function findProjectRoot(start) {
  let current = resolve(start);
  const root = parse(current).root;
  while (true) {
    if (existsSync(join(current, ".cospowers"))) return current;
    if (current === root) return null;
    current = dirname(current);
  }
}

function splitMarkdownRow(line) {
  const cells = [];
  let current = "";
  for (let index = 1; index < line.length - 1; index += 1) {
    const char = line[index];
    if (char === "\\" && line[index + 1] === "|") {
      current += "|";
      index += 1;
    } else if (char === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

function isSeparator(row) {
  return row.length > 0 && row.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function tableRowsByHeader(markdown, expectedHeaders, add, code) {
  const lines = markdown.split(/\r?\n/);
  const headerIndex = lines.findIndex((line) => /^\s*\|.*\|\s*$/.test(line)
    && JSON.stringify(splitMarkdownRow(line.trim())) === JSON.stringify(expectedHeaders));
  if (headerIndex < 0) {
    add(code, `缺少固定表头：${expectedHeaders.join(" | ")}`);
    return [];
  }
  const separator = splitMarkdownRow((lines[headerIndex + 1] ?? "").trim());
  if (!isSeparator(separator) || separator.length !== expectedHeaders.length) {
    add(code, "固定表头后缺少合法分隔行");
    return [];
  }
  const rows = [];
  for (let index = headerIndex + 2; index < lines.length && /^\s*\|.*\|\s*$/.test(lines[index]); index += 1) {
    const row = splitMarkdownRow(lines[index].trim());
    if (row.length !== expectedHeaders.length) add(code, `第 ${index + 1} 行必须包含 ${expectedHeaders.length} 列，实际 ${row.length} 列`);
    rows.push(row);
  }
  return rows;
}

function sectionTableRows(markdown, heading, nextHeading, expectedHeaders, add, code) {
  const start = markdown.indexOf(heading);
  if (start < 0) return [];
  const rawEnd = markdown.indexOf(nextHeading, start + heading.length);
  return tableRowsByHeader(markdown.slice(start, rawEnd < 0 ? markdown.length : rawEnd), expectedHeaders, add, code);
}

function collectTargetReqIds(tr2Path, add) {
  if (!tr2Path || !existsSync(tr2Path) || !statSync(tr2Path).isDirectory()) return new Set();
  const ch03 = readdirSync(tr2Path, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^ch03-.*\.md$/i.test(entry.name));
  if (ch03.length !== 1) {
    add("BRIEF-TR2-CH03", `绑定的 TR2 必须包含唯一 ch03-*.md，实际 ${ch03.length} 个`);
    return new Set();
  }
  const tokens = readFileSync(join(tr2Path, ch03[0].name), "utf8").match(/\bREQ-[A-Za-z0-9-]+\b/g) ?? [];
  return new Set(tokens.filter((id) => /^REQ-\d+$/.test(id)));
}

function resolveInput(raw) {
  return raw ? (isAbsolute(raw) ? resolve(raw) : resolve(raw)) : null;
}

const projectRoot = findProjectRoot(process.cwd());
const briefPath = valueAfter("--brief")
  ? resolveInput(valueAfter("--brief"))
  : projectRoot
    // 保留三元：本地 findProjectRoot 返回 null，直接传会抛 TypeError，破坏下面的 exit 2 合同。
    ? join(stageRootFor(projectRoot), "internal", "design-brief.md")
    : null;

if (!briefPath || !existsSync(briefPath)) {
  console.error(JSON.stringify({ reason: "design-brief.md 不存在", path: briefPath }, null, 2));
  process.exit(2);
}

const markdown = readFileSync(briefPath, "utf8");
const issues = [];
const add = (code, message) => issues.push({ code, message });

for (const heading of BRIEF_HEADINGS) if (!markdown.includes(heading)) add("BRIEF-SECTION", `缺少固定章节：${heading}`);
if (/## 2\. Plan 补充设计决定|\bQ-\d+\b|needs_user_decision|awaiting_user_decision|pendingItemIds/.test(markdown)) {
  add("BRIEF-OBSOLETE-CONTRACT", "Design Brief 不得保留旧的 Plan 用户决策合同");
}

const reqHeaders = ["REQ ID", "需求设计义务", "TRD 处置方式", "TRD 结论摘要", "TRD 精确落点"];
const reqRows = sectionTableRows(markdown, BRIEF_HEADINGS[0], BRIEF_HEADINGS[1], reqHeaders, add, "BRIEF-REQ-TABLE");
if (reqRows.length === 0) add("BRIEF-REQ-EMPTY", "REQ 承接表为空");
const ids = new Set();
for (const row of reqRows) {
  const [id, obligation, disposition, conclusion, trdRef] = row;
  if (!/^REQ-\d+$/.test(id ?? "")) add("BRIEF-REQ-ID", `无效 REQ ID：${id || "空"}，必须使用 REQ-数字编号`);
  if (ids.has(id)) add("BRIEF-REQ-DUPLICATE", `REQ 重复：${id}`);
  ids.add(id);
  if (!obligation || /^(?:—|-)$/.test(obligation)) add("BRIEF-REQ-OBLIGATION", `${id || "未知 REQ"} 缺少需求设计义务`);
  if (/(?:同原需求|按原需求|参见上游|参见原始需求|见上游)/.test(obligation ?? "")) add("BRIEF-REQ-NOT-SELF-CONTAINED", `${id || "未知 REQ"} 的需求设计义务包含上游转引`);
  if (/(?:未规定|后续确定|模块设计决定|按总体设计落定|Plan (?:选择|决定))/.test(obligation ?? "")) add("BRIEF-REQ-UNRESOLVED", `${id || "未知 REQ"} 的需求设计义务仍含未关闭的系统级语义，必须返回设计决策门`);
  if (!["技术决策", "既定约束", "总体设计直接落实"].includes(disposition)) add("BRIEF-REQ-DISPOSITION", `${id || "未知 REQ"} 的 TRD 处置方式无效`);
  if (!conclusion) add("BRIEF-REQ-CONCLUSION", `${id || "未知 REQ"} 缺少 TRD 结论摘要`);
  if (!trdRef) add("BRIEF-REQ-REF", `${id || "未知 REQ"} 缺少 TRD 精确落点`);
  if (disposition === "总体设计直接落实" && !/^(?:—|-)$/.test(trdRef ?? "")) add("BRIEF-DIRECT-REF", `${id} 为总体设计直接落实时，TRD 精确落点应写“—”`);
  if (["技术决策", "既定约束"].includes(disposition) && /^(?:—|-)$/.test(trdRef ?? "")) add("BRIEF-TRD-REF", `${id} 必须绑定真实 TRD 精确落点`);
}

const tr2Path = resolveInput(valueAfter("--tr2"));
if (!tr2Path) add("BRIEF-SOURCE-INPUT", "必须通过 --tr2 显式提供本次上游输出目录");
const requiredReqs = collectTargetReqIds(tr2Path, add);
if (requiredReqs.size === 0) add("BRIEF-TR2-REQ", "无法从绑定 TR2 的 ch03 枚举目标 REQ");
for (const id of requiredReqs) if (!ids.has(id)) add("BRIEF-REQ-MISSING", `缺少 TR2 目标 ${id}`);
for (const id of ids) if (!requiredReqs.has(id)) add("BRIEF-REQ-EXTRA", `存在不属于本次目标全集的 ${id}`);

const trdPath = resolveInput(valueAfter("--trd"));
if (!trdPath || !existsSync(trdPath) || !statSync(trdPath).isFile()) {
  add("BRIEF-TRD-INPUT", "必须通过 --trd 显式提供本次架构型或特性型 TRD 文件");
} else {
  const trd = readFileSync(trdPath, "utf8");
  if (!trd.includes("#### REQ 风险、适用性与设计决策矩阵")) add("TRD-MATRIX-SECTION", "TRD 缺少风险、适用性与设计决策矩阵");
  const matrixRows = tableRowsByHeader(trd, MATRIX_HEADERS, add, "TRD-MATRIX-TABLE");
  if (matrixRows.length === 0) add("TRD-MATRIX-EMPTY", "风险、适用性与设计决策矩阵为空");
  const matrixReqs = new Set();
  for (const row of matrixRows) {
    const [reqCell, designObject, risk, applicability, requiredDecision, conclusion, planDetails, trdRef] = row;
    const rowReqs = reqCell?.match(/\bREQ-[A-Za-z0-9-]+\b/g) ?? [];
    if (rowReqs.length === 0) add("TRD-MATRIX-REQ", `矩阵行缺少合法 REQ：${reqCell || "空"}`);
    for (const id of rowReqs) if (!/^REQ-\d+$/.test(id)) add("TRD-MATRIX-REQ", `矩阵行包含无效 REQ ID：${id}`);
    rowReqs.forEach((id) => matrixReqs.add(id));
    if (![designObject, applicability, requiredDecision, conclusion, planDetails, trdRef].every(Boolean)) add("TRD-MATRIX-INCOMPLETE", `${rowReqs.join(", ") || "未知 REQ"} 的矩阵行存在空单元格`);
    const riskBasis = (risk ?? "").replace(/^L[123]\b\s*[：:、\-—（(]?\s*/, "").trim();
    if (!/^L[123]\b/.test(risk ?? "") || !riskBasis) add("TRD-MATRIX-RISK", `${rowReqs.join(", ") || "未知 REQ"} 的风险等级必须以 L1、L2 或 L3 开头并给出依据`);
    if (/\[待确认|decision_required|TODO|TBD|<待写入>/.test(row.join(" "))) add("TRD-MATRIX-PENDING", `${rowReqs.join(", ") || "未知 REQ"} 的矩阵行仍有未关闭内容`);
    if (/(?:后续确定|按总体设计落定|模块设计决定|Plan (?:选择|决定))/.test(`${requiredDecision} ${conclusion}`)) add("TRD-MATRIX-UNRESOLVED", `${rowReqs.join(", ") || "未知 REQ"} 把系统级决定推迟给了 Plan`);
  }
  for (const id of requiredReqs) if (!matrixReqs.has(id)) add("TRD-MATRIX-REQ-MISSING", `风险矩阵未覆盖目标 ${id}`);
  for (const id of matrixReqs) if (!requiredReqs.has(id)) add("TRD-MATRIX-REQ-EXTRA", `风险矩阵包含非目标 ${id}`);
}

const gateRows = sectionTableRows(markdown, BRIEF_HEADINGS[1], BRIEF_HEADINGS[2], GATE_HEADERS, add, "BRIEF-GATE-TABLE");
const reviewStatus = markdown.match(/^review_status:\s*(\S+)\s*$/m)?.[1];
if (!["pending", "confirmed"].includes(reviewStatus)) add("BRIEF-STATUS", "review_status 必须是 pending 或 confirmed");
const confirmedGateReqs = new Set();
for (const row of gateRows) {
  const [revision, matrixRef, coverage, summary, status] = row;
  if (![revision, matrixRef, coverage, summary, status].every(Boolean)) add("BRIEF-GATE-INCOMPLETE", "设计决策门确认行存在空单元格");
  if (status !== "confirmed") add("BRIEF-GATE-STATUS", "设计决策门确认行状态只能是 confirmed");
  for (const id of coverage?.match(/\bREQ-[A-Za-z0-9-]+\b/g) ?? []) confirmedGateReqs.add(id);
}
if (reviewStatus === "confirmed") {
  if (gateRows.length === 0) add("BRIEF-GATE-EMPTY", "confirmed Design Brief 必须记录至少一次设计决策门确认");
  for (const id of requiredReqs) if (!confirmedGateReqs.has(id)) add("BRIEF-GATE-REQ-MISSING", `设计决策门确认记录未覆盖 ${id}`);
}

if (/\bTR[12]\b|ch0[37]-|[\\/](?:1-user-requirements|2-system-requirements)[\\/]/i.test(markdown)) add("BRIEF-UPSTREAM-LEAK", "Design Brief 不得记录或引用上游阶段、目录和位置");
if (/\bdecision_required\b/.test(markdown)) add("BRIEF-UNRESOLVED", "仍含 decision_required");
if (/\[待确认(?:：|:|\])/.test(markdown)) add("BRIEF-PENDING", "仍含设计语义 [待确认]");
for (const marker of ["[用户待补充]", "TODO", "TBD", "<待写入>"]) if (markdown.includes(marker)) add("BRIEF-PLACEHOLDER", `仍含占位标记 ${marker}`);

const result = { path: briefPath, trdPath, issueCount: issues.length, issues };
console.log(JSON.stringify(result, null, 2));
process.exit(issues.length === 0 ? 0 : 2);
