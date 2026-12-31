#!/usr/bin/env node

/**
 * 微设简报机械校验。
 *
 * 校验 internal/micro-design-brief.md 的结构、MD 锚点格式与唯一性、
 * 目标锚点的改动位置与验证点、排除与延期项的用户决定，以及 DFX 七维覆盖。
 *
 * 退出码：0 = 通过；1 = 存在问题（stdout 输出 JSON 问题清单）；2 = 输入不可用。
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, parse, resolve } from "node:path";

import { stageRootFor } from "../../../scripts/paths.mjs";

const BRIEF_RELATIVE = join("internal", "micro-design-brief.md");
const ANCHOR = /^MD-[0-9]{3,}$/;
const DFX_DIMENSIONS = [
  "安全性",
  "可靠性",
  "性能",
  "可运维性",
  "可测试性",
  "兼容性",
  "隐私/数据安全",
];

function findProjectRoot(start) {
  let current = start;
  const root = parse(current).root;
  while (true) {
    if (existsSync(join(current, ".cospowers"))) return current;
    if (current === root) return null;
    current = dirname(current);
  }
}

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? null : process.argv[index + 1] ?? null;
}

function fail(code, message) {
  process.stdout.write(JSON.stringify({ status: "blocked", code, message }, null, 2) + "\n");
  process.exit(2);
}

/** 取出 `## N. 标题` 到下一个同级标题之间的正文。 */
function section(body, number) {
  const start = new RegExp(`^##\\s+${number}\\.[^\\n]*$`, "m").exec(body);
  if (!start) return null;
  const from = start.index + start[0].length;
  const rest = body.slice(from);
  const next = /^##\s+\d+\./m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

/** 解析 Markdown 表格为对象数组；忽略分隔行与模板示例行。 */
function tableRows(text) {
  if (!text) return [];
  const lines = text.split(/\r?\n/).filter((line) => line.trim().startsWith("|"));
  if (lines.length < 2) return [];
  const header = lines[0].split("|").slice(1, -1).map((cell) => cell.trim());
  return lines
    .slice(2)
    .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()))
    .filter((cells) => cells.some((cell) => cell.length > 0))
    .map((cells) => Object.fromEntries(header.map((key, index) => [key, cells[index] ?? ""])));
}

/** 模板占位符：星号包裹、方括号包裹，或纯破折号。 */
function isPlaceholder(value) {
  const trimmed = (value ?? "").trim();
  if (trimmed === "" || trimmed === "—" || trimmed === "-") return true;
  return /^\*?\[.*\]\*?$/.test(trimmed) || /^\*.*\*$/.test(trimmed);
}

const projectRoot = argValue("--project-root") ?? findProjectRoot(process.cwd());
if (!projectRoot) fail("PROJECT_ROOT_NOT_FOUND", "未能从当前工作区向上定位到包含 .cospowers/ 的项目根。");

// 产物根只为缺省 --brief 解析。stageRootFor 只接受已存在的绝对目录，所以先把项目根
// 规范成绝对路径；它不可读时保持 exit 2，不落到未捕获的 TypeError。
const explicitBrief = argValue("--brief");
let briefPath = explicitBrief;
if (!briefPath) {
  const root = resolve(projectRoot);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    fail("PROJECT_ROOT_NOT_FOUND", `项目根不是已存在的目录：${projectRoot}`);
  }
  briefPath = join(stageRootFor(root), BRIEF_RELATIVE);
}
if (!existsSync(briefPath)) fail("BRIEF_NOT_FOUND", `微设简报不存在：${briefPath}`);

let body;
try {
  body = readFileSync(briefPath, "utf8");
} catch (error) {
  fail("BRIEF_UNREADABLE", `无法读取微设简报：${error.message}`);
}

const issues = [];
const add = (code, location, message) => issues.push({ code, location, message });

// --- 结构 ---
for (const [number, title] of [
  [1, "本次改动一句话"],
  [2, "规模判定"],
  [3, "改动类型判定"],
  [4, "需求锚点清单"],
  [5, "涉及模块与文件范围"],
  [6, "全局强约束"],
  [7, "适用 DFX 七维结论"],
  [8, "验收口径"],
  [9, "外部过程证据"],
]) {
  if (section(body, number) === null) add("SECTION_MISSING", `§${number}`, `缺少章节 §${number} ${title}`);
}

// --- §2 规模判定 ---
const scaleText = section(body, 2) ?? "";
const verdictDeclared = (value) =>
  new RegExp(`(☑|\\[x\\])\\s*\\**\\s*${value}`, "i").test(scaleText) ||
  new RegExp(`判定结论：\\s*\\**\\s*${value}\\b`, "i").test(scaleText);
const scaleEligible = verdictDeclared("eligible");
const scaleRejected = verdictDeclared("rejected");
if (!scaleEligible && !scaleRejected) {
  add("SCALE_VERDICT_MISSING", "§2", "规模判定结论未勾选，eligible 与 rejected 必须且只能选一个。");
} else if (scaleEligible && scaleRejected) {
  add("SCALE_VERDICT_AMBIGUOUS", "§2", "规模判定同时勾选了 eligible 与 rejected。");
}
for (const row of tableRows(scaleText)) {
  const verdict = row["结论"] ?? "";
  if (isPlaceholder(verdict) || !/是|否/.test(verdict)) {
    add("SCALE_CRITERION_UNFILLED", "§2", `规模判据「${row["判据"] ?? "?"}」的结论列未填写。`);
  }
}

// --- §3 改动类型 ---
const typeText = section(body, 3) ?? "";
const types = ["patch", "feature", "mixed"].filter(
  (t) =>
    new RegExp(`(☑|\\[x\\])\\s*\\**\\s*${t}\\b`, "i").test(typeText) ||
    new RegExp(`判定结论：\\s*\\**\\s*${t}\\b`, "i").test(typeText),
);
if (types.length === 0) add("CHANGE_TYPE_MISSING", "§3", "改动类型未判定，须为 patch、feature、mixed 之一。");
if (types.length > 1) add("CHANGE_TYPE_AMBIGUOUS", "§3", `改动类型判定不唯一：${types.join(", ")}`);

// --- §4 锚点 ---
const anchorText = section(body, 4) ?? "";
const subsection = (heading) => {
  const start = new RegExp(`^###\\s+${heading}[^\\n]*$`, "m").exec(anchorText);
  if (!start) return "";
  const rest = anchorText.slice(start.index + start[0].length);
  const next = /^###\s/m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
};

const targets = tableRows(subsection("4\\.1"));
const excluded = tableRows(subsection("4\\.2"));
const deferred = tableRows(subsection("4\\.3"));

if (targets.length === 0) add("NO_TARGET_ANCHOR", "§4.1", "目标项为空，至少需要一个 target 锚点。");

const seen = new Map();
for (const [group, rows] of [["§4.1", targets], ["§4.2", excluded], ["§4.3", deferred]]) {
  for (const row of rows) {
    const id = (row["锚点"] ?? "").trim();
    if (!ANCHOR.test(id)) {
      add("ANCHOR_FORMAT", group, `锚点编号格式非法：「${id}」，须匹配 MD-NNN（至少三位数字）。`);
      continue;
    }
    if (seen.has(id)) add("ANCHOR_DUPLICATE", group, `锚点 ${id} 重复出现（已在 ${seen.get(id)} 出现）。`);
    else seen.set(id, group);
  }
}

for (const row of targets) {
  const id = (row["锚点"] ?? "").trim();
  if (!ANCHOR.test(id)) continue;
  const location = Object.entries(row).find(([key]) => key.includes("改动位置"))?.[1] ?? "";
  const verification = Object.entries(row).find(([key]) => key.includes("验证点"))?.[1] ?? "";
  const description = row["需求描述"] ?? "";
  if (isPlaceholder(description)) add("ANCHOR_NO_DESCRIPTION", `§4.1 ${id}`, `${id} 缺少需求描述。`);
  if (isPlaceholder(location)) add("ANCHOR_UNMAPPED", `§4.1 ${id}`, `${id} 缺少改动位置或落点。`);
  if (isPlaceholder(verification)) add("ANCHOR_NO_VERIFICATION", `§4.1 ${id}`, `${id} 缺少可执行验证点。`);
}

for (const [group, rows, expected] of [
  ["§4.2", excluded, "excluded_confirmed"],
  ["§4.3", deferred, "deferred_confirmed"],
]) {
  for (const row of rows) {
    const id = (row["锚点"] ?? "").trim();
    if (!ANCHOR.test(id)) continue;
    const decision = Object.entries(row).find(([key]) => key.includes("用户决定"))?.[1] ?? "";
    if (isPlaceholder(decision)) add("DISPOSITION_NO_DECISION", `${group} ${id}`, `${id} 缺少用户明确决定与原因。`);
    if ((row["status"] ?? "").trim() !== expected) {
      add("DISPOSITION_STATUS", `${group} ${id}`, `${id} 的 status 应为 ${expected}。`);
    }
  }
}

// --- §7 DFX 七维 ---
const dfxRows = tableRows(section(body, 7) ?? "");
for (const dimension of DFX_DIMENSIONS) {
  const row = dfxRows.find((candidate) => (candidate["DFX 维度"] ?? "").includes(dimension));
  if (!row) {
    add("DFX_DIMENSION_MISSING", "§7", `DFX 维度「${dimension}」缺失，七个维度一个都不得省略。`);
    continue;
  }
  const applicable = row["是否适用"] ?? "";
  const conclusion = Object.entries(row).find(([key]) => key.includes("结论"))?.[1] ?? "";
  if (isPlaceholder(applicable)) add("DFX_APPLICABILITY_MISSING", "§7", `DFX 维度「${dimension}」未判定是否适用。`);
  if (isPlaceholder(conclusion)) add("DFX_CONCLUSION_MISSING", "§7", `DFX 维度「${dimension}」缺少结论与依据。`);
}

// --- 需求语义占位符 ---
for (const match of body.matchAll(/\[待确认(?:[:：]\s*([^\]]*))?\]/g)) {
  const note = (match[1] ?? "").trim();
  if (note !== "尚未提供" && note !== "尚未开展") {
    const line = body.slice(0, match.index).split(/\r?\n/).length;
    add("SEMANTIC_UNRESOLVED", `line ${line}`, `存在未关闭的需求语义标记 ${match[0]}；仅外部过程证据可写为 [待确认：尚未提供] 或 [待确认：尚未开展]。`);
  }
}

const result = {
  status: issues.length === 0 ? "passed" : "failed",
  brief: briefPath,
  anchors: { target: targets.length, excluded: excluded.length, deferred: deferred.length },
  issues,
};
process.stdout.write(JSON.stringify(result, null, 2) + "\n");
process.exit(issues.length === 0 ? 0 : 1);
