#!/usr/bin/env node

import { existsSync, readFileSync } from "node:fs";
import { resolveStageProductRoot } from "../../../scripts/paths.mjs";
import { dirname, isAbsolute, join, parse, relative, resolve } from "node:path";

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

function tableRows(markdown, heading, nextHeading) {
  const start = markdown.indexOf(heading);
  if (start < 0) return [];
  const end = nextHeading ? markdown.indexOf(nextHeading, start + heading.length) : markdown.length;
  return markdown
    .slice(start, end < 0 ? markdown.length : end)
    .split(/\r?\n/)
    .filter((line) => /^\s*\|.*\|\s*$/.test(line))
    .map((line) => line.trim().slice(1, -1).split("|").map((cell) => cell.trim()))
    .filter((cells) => !cells.every((cell) => /^:?-{3,}:?$/.test(cell)))
    .slice(1);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsId(markdown, id) {
  return new RegExp(`(?<![A-Za-z0-9-])${escapeRegex(id)}(?![A-Za-z0-9-])`).test(markdown);
}

const projectRoot = findProjectRoot(process.cwd());
const stageRoot = projectRoot
  ? resolveStageProductRoot(projectRoot, "user-requirements", "1-user-requirements", { feature: null })
  : null;
const planPath = valueAfter("--plan") ?? (stageRoot ? join(stageRoot, "internal", "requirements-plan.md") : null);
const briefPath = valueAfter("--brief") ?? (stageRoot ? join(stageRoot, "internal", "requirement-brief.md") : null);
const issues = [];
const add = (code, message) => issues.push({ code, message });

if (!stageRoot && (!planPath || !briefPath)) {
  console.error(JSON.stringify({ status: "failed", issues: [{ code: "TR1-PROJECT", message: "无法定位包含 .cospowers 的项目根目录" }] }, null, 2));
  process.exit(2);
}
if (!planPath || !existsSync(planPath)) add("TR1-PLAN", "requirements-plan.md 不存在");
if (!briefPath || !existsSync(briefPath)) add("TR1-BRIEF", "requirement-brief.md 不存在");
if (issues.length > 0) {
  console.error(JSON.stringify({ status: "failed", issues }, null, 2));
  process.exit(2);
}

const plan = readFileSync(planPath, "utf8");
const brief = readFileSync(briefPath, "utf8");
if (!/^status:\s*valid\s*$/m.test(plan)) add("TR1-PLAN-STATUS", "Plan 状态不是 valid");
if (!/^review_status:\s*confirmed\s*$/m.test(brief)) add("TR1-BRIEF-STATUS", "Brief 状态不是 confirmed");

const explicitTr1 = valueAfter("--tr1");
const plannedTr1 = plan.match(/(?:唯一目标 TR1|TR1 目标路径)[^`\r\n]*`([^`]+)`/)?.[1];
const tr1Path = explicitTr1
  ? resolve(explicitTr1)
  : plannedTr1
    ? (isAbsolute(plannedTr1) ? plannedTr1 : stageRoot ? resolve(stageRoot, plannedTr1) : null)
    : null;
if (!tr1Path) add("TR1-PATH", "Plan 未记录唯一目标 TR1 路径");
if (tr1Path && stageRoot) {
  const outputRoot = resolve(stageRoot, "output");
  const relativePath = relative(outputRoot, resolve(tr1Path));
  if (relativePath.startsWith("..") || isAbsolute(relativePath)) add("TR1-PATH-SCOPE", "目标 TR1 不在阶段 output/ 内");
}
if (tr1Path && !existsSync(tr1Path)) add("TR1-MISSING", "目标 TR1 不存在");
if (issues.length > 0) {
  console.error(JSON.stringify({ status: "failed", tr1Path, issues }, null, 2));
  process.exit(2);
}

const tr1 = readFileSync(tr1Path, "utf8");
const functionalRows = tableRows(brief, "### 2.1 功能与业务需求", "### 2.2 DFX 与横切需求");
const dfxRows = tableRows(brief, "#### 2.2.1 DFX 目标 RQ", "#### 2.2.2 L0 基线处置清单");
const targetRqIds = [...functionalRows, ...dfxRows]
  .filter((row) => row.at(-1) === "confirmed" && /^RQ-\d{4}$/.test(row[0] ?? ""))
  .map((row) => row[0]);
const storyIds = tableRows(brief, "### 4.3 Story", "## 5. 外部过程证据")
  .map((row) => row[0])
  .filter((id) => /^S-\d+$/.test(id ?? ""));

if (targetRqIds.length === 0) add("TR1-RQ-EMPTY", "Brief 中没有可校验的 confirmed 目标 RQ");
if (storyIds.length === 0) add("TR1-STORY-EMPTY", "Brief 中没有可校验的 Story");
for (const id of new Set(targetRqIds)) {
  if (!containsId(tr1, id)) add("TR1-RQ-MISSING", `${id} 未在 TR1 中落点`);
}
for (const id of new Set(storyIds)) {
  if (!containsId(tr1, id)) add("TR1-STORY-MISSING", `${id} 未在 TR1 中落点`);
}

const requiredHeadings = [
  ["高密度摘要", /^## 高密度摘要\s*$/m],
  ["文档基本信息", /^## 文档基本信息\s*$/m],
  ["详细用户需求规格", /^## 1\s+详细用户需求规格\s*$/m],
  ["客户验证结论", /^## 客户验证结论\s*$/m],
  ["质量需求", /^## 质量需求\s*$/m],
  ["非功能性需求", /^## 2\s+非功能性需求\s*$/m],
  ["产品规格汇总", /^### 2\.1\s+产品规格汇总\s*$/m],
  ["DFX 需求基线", /^### 2\.2\s+DFX 需求基线\s*$/m],
  ["国际化支持", /^### 2\.3\s+国际化支持/m],
  ["NFV 支持", /^### 2\.4\s+NFV 支持\s*$/m],
  ["XAAS 客户成功相关需求", /^## XAAS 客户成功相关需求\s*$/m],
  ["附录", /^## 3\s+附录\s*$/m],
  ["文档完成自检清单", /^## 文档完成自检清单\s*$/m],
];
for (const [label, pattern] of requiredHeadings) {
  if (!pattern.test(tr1)) add("TR1-SECTION-MISSING", `缺少模板结构：${label}`);
}

for (const marker of ["[用户待补充]", "TODO", "TBD"]) {
  if (tr1.includes(marker)) add("TR1-PLACEHOLDER", `TR1 仍含占位标记 ${marker}`);
}
if (/(?<!\*)\*\[[^\r\n]*\]\*(?!\*)/.test(tr1)) add("TR1-TEMPLATE-PLACEHOLDER", "TR1 仍含模板占位内容");
for (const match of tr1.matchAll(/\[待确认(?:：|:)?[^\]]*\]/g)) {
  const lineStart = tr1.lastIndexOf("\n", match.index) + 1;
  const lineEnd = tr1.indexOf("\n", match.index);
  const line = tr1.slice(lineStart, lineEnd < 0 ? tr1.length : lineEnd);
  if (match[0] === "[待确认]" && /(?:不含|不得|禁止)[^\r\n]*\[待确认\]/.test(line)) continue;
  if (!["[待确认：尚未提供]", "[待确认：尚未开展]"].includes(match[0])) {
    add("TR1-PENDING", `TR1 含不允许的待确认标记 ${match[0]}`);
  }
}

const result = {
  status: issues.length === 0 ? "passed" : "failed",
  tr1Path,
  checkedTargetRqCount: new Set(targetRqIds).size,
  checkedStoryCount: new Set(storyIds).size,
  issueCount: issues.length,
  issues,
};
console.log(JSON.stringify(result, null, 2));
process.exit(issues.length === 0 ? 0 : 2);
