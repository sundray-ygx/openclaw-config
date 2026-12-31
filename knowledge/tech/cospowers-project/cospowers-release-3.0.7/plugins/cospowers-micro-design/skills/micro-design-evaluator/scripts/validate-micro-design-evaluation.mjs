#!/usr/bin/env node

/**
 * 微设评估报告机械校验。
 *
 * 校验 internal/micro-design-evaluation.json 是否满足 evaluation.schema.json 的结构，
 * 以及 passed 结论与分数、等级、红线、未关闭 Critical/Error 之间的一致性。
 *
 * 零依赖：不引入 JSON Schema 库，按 schema 的约束逐项手工校验。
 *
 * 退出码：0 = 通过；1 = 报告不合格；2 = 输入不可用。
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, parse, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { stageRootFor } from "../../../scripts/paths.mjs";

const REPORT_RELATIVE = join("internal", "micro-design-evaluation.json");
const HERE = dirname(fileURLToPath(import.meta.url));
const RULES_PATH = join(HERE, "..", "references", "quality-rules.json");

const DIMENSION_KEYS = [
  "changeDetailPrecision",
  "impactCompleteness",
  "testCaseExecutability",
  "anchorConservation",
  "aiNativeDocQuality",
];
const REDLINE_IDS = ["R1", "R2", "R3", "R4"];
const ROUTES = ["execute_repair", "user_decision"];
const SEVERITIES = ["Critical", "Error", "Warning"];
const RULE_ID = /^MD-RULE-(0[1-9]|1[0-8])$/;
const ISSUE_ID = /^ISSUE-[0-9]{3,}$/;
const ANCHOR_ID = /^MD-[0-9]{3,}$/;

// schema（evaluation.schema.json）声明 additionalProperties:false 的各层合法键集合
const TOP_LEVEL_KEYS = [
  "status",
  "score",
  "grade",
  "reviewRounds",
  "contentRevision",
  "specPath",
  "scan",
  "redlines",
  "dimensions",
  "findings",
];
const SCAN_KEYS = ["mechanicalCheck", "requiredRuleCount", "completedRuleIds"];
const REDLINE_KEYS = ["id", "triggered", "evidence"];
const DIMENSION_ITEM_KEYS = ["weight", "score", "note"];
const FINDING_KEYS = [
  "id",
  "severity",
  "route",
  "dimension",
  "ruleId",
  "location",
  "summary",
  "evidence",
  "affectedAnchors",
  "decisionOptions",
  "recommendation",
  "choiceImpact",
];

/** 按 schema 的 additionalProperties:false 拒绝未知字段。 */
function unknownKeys(obj, allowed, at) {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) add("UNKNOWN_FIELD", `${at}.${key}`, `schema 不允许的字段：${key}`);
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? null : process.argv[index + 1] ?? null;
}

function findProjectRoot(start) {
  let current = start;
  const root = parse(current).root;
  while (true) {
    if (existsSync(join(current, ".cospowers"))) return current;
    if (current === root) return null;
    current = dirname(current);
  }
}

function bail(code, message) {
  process.stdout.write(JSON.stringify({ status: "blocked", code, message }, null, 2) + "\n");
  process.exit(2);
}

let rules;
try {
  rules = JSON.parse(readFileSync(RULES_PATH, "utf8"));
} catch (error) {
  bail("RULES_UNREADABLE", `规则数据不可读：${RULES_PATH}（${error.message}）`);
}
const projectRoot = argValue("--project-root") ?? findProjectRoot(process.cwd());
if (!projectRoot) bail("PROJECT_ROOT_NOT_FOUND", "未能定位到包含 .cospowers/ 的项目根。");

// 产物根只为缺省 --report 解析。stageRootFor 只接受已存在的绝对目录，所以先把项目根
// 规范成绝对路径；它不可读时保持 exit 2，不落到未捕获的 TypeError。
const explicitReport = argValue("--report");
let reportPath = explicitReport;
if (!reportPath) {
  const root = resolve(projectRoot);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    bail("PROJECT_ROOT_NOT_FOUND", `项目根不是已存在的目录：${projectRoot}`);
  }
  reportPath = join(stageRootFor(root), REPORT_RELATIVE);
}
if (!existsSync(reportPath)) bail("REPORT_NOT_FOUND", `评估报告不存在：${reportPath}`);

let report;
try {
  report = JSON.parse(readFileSync(reportPath, "utf8"));
} catch (error) {
  bail("REPORT_NOT_JSON", `评估报告不是合法 JSON：${error.message}`);
}
if (!isPlainObject(report)) bail("REPORT_SHAPE", "评估报告必须是 JSON 对象。");

const issues = [];
const add = (code, location, message) => issues.push({ code, location, message });

// --- 顶层必填 ---
for (const key of ["status", "score", "grade", "reviewRounds", "contentRevision", "scan", "redlines", "dimensions", "findings"]) {
  if (report[key] === undefined) add("FIELD_MISSING", key, `缺少顶层字段 ${key}。`);
}
unknownKeys(report, TOP_LEVEL_KEYS, "report");
if (issues.length > 0) {
  process.stdout.write(JSON.stringify({ status: "failed", report: reportPath, issues }, null, 2) + "\n");
  process.exit(1);
}

if (!["passed", "failed"].includes(report.status)) add("STATUS_INVALID", "status", "status 必须是 passed 或 failed。");
if (typeof report.score !== "number" || report.score < 0 || report.score > 100) {
  add("SCORE_INVALID", "score", "score 必须是 0～100 的数字。");
}
if (!["A", "B", "C", "D", "F"].includes(report.grade)) add("GRADE_INVALID", "grade", "grade 必须是 A、B、C、D、F 之一。");
if (!Number.isInteger(report.reviewRounds) || report.reviewRounds < 1 || report.reviewRounds > 3) {
  add("ROUNDS_INVALID", "reviewRounds", "reviewRounds 必须是 1～3 的整数。");
}
if (!Number.isInteger(report.contentRevision) || report.contentRevision < 0) {
  add("CONTENT_REVISION_INVALID", "contentRevision", "contentRevision 必须是非负整数。");
}

// --- scan ---
const scan = report.scan ?? {};
if (!isPlainObject(scan)) {
  add("SCAN_SHAPE", "scan", "scan 必须是 JSON 对象。");
} else {
  unknownKeys(scan, SCAN_KEYS, "scan");
  if (!["passed", "failed"].includes(scan.mechanicalCheck)) {
    add("MECHANICAL_INVALID", "scan.mechanicalCheck", "scan.mechanicalCheck 必须是 passed 或 failed。");
  }
  if (scan.requiredRuleCount !== rules.requiredRuleCount) {
    add("RULE_COUNT_MISMATCH", "scan.requiredRuleCount", `scan.requiredRuleCount 必须等于 ${rules.requiredRuleCount}。`);
  }
  const completed = Array.isArray(scan.completedRuleIds) ? scan.completedRuleIds : [];
  if (completed.length !== rules.requiredRuleCount) {
    add("RULE_SCAN_INCOMPLETE", "scan.completedRuleIds", `必须完整扫描 ${rules.requiredRuleCount} 条规则，当前 ${completed.length} 条。`);
  }
  if (new Set(completed).size !== completed.length) {
    add("RULE_ID_DUPLICATE", "scan.completedRuleIds", "completedRuleIds 存在重复。");
  }
  for (const id of completed) {
    if (!RULE_ID.test(id)) add("RULE_ID_INVALID", "scan.completedRuleIds", `规则 ID 非法：${id}`);
  }
}

// --- redlines ---
const redlines = Array.isArray(report.redlines) ? report.redlines : [];
if (redlines.length !== 4) add("REDLINE_COUNT", "redlines", "redlines 必须恰好 4 项。");
for (const [index, entry] of redlines.entries()) {
  if (isPlainObject(entry)) unknownKeys(entry, REDLINE_KEYS, `redlines[${index}]`);
}
for (const id of REDLINE_IDS) {
  const hit = redlines.filter((entry) => entry?.id === id);
  if (hit.length !== 1) {
    add("REDLINE_MISSING", "redlines", `红线 ${id} 必须且只能出现一次，当前 ${hit.length} 次。`);
    continue;
  }
  if (typeof hit[0].triggered !== "boolean") add("REDLINE_TRIGGERED", `redlines.${id}`, `${id}.triggered 必须是布尔值。`);
  if (typeof hit[0].evidence !== "string" || hit[0].evidence.trim() === "") {
    add("REDLINE_NO_EVIDENCE", `redlines.${id}`, `${id} 必须给出判定依据，未触发也要写明判据结论。`);
  }
}

// --- dimensions ---
const dimensions = report.dimensions ?? {};
let weightSum = 0;
let weighted = 0;
if (!isPlainObject(dimensions)) {
  add("DIMENSION_SHAPE", "dimensions", "dimensions 必须是 JSON 对象。");
} else {
  const dimensionKeys = Object.keys(dimensions);
  if (dimensionKeys.length !== DIMENSION_KEYS.length || !DIMENSION_KEYS.every((key) => dimensionKeys.includes(key))) {
    add("DIMENSION_SET", "dimensions", `dimensions 必须恰好包含五个固定键：${DIMENSION_KEYS.join(", ")}。`);
  }
  for (const key of DIMENSION_KEYS) {
    const dimension = dimensions[key];
    if (isPlainObject(dimension)) unknownKeys(dimension, DIMENSION_ITEM_KEYS, `dimensions.${key}`);
    if (!dimension) continue;
    const expected = rules.dimensions.find((entry) => entry.key === key)?.weight;
    if (dimension.weight !== expected) {
      add("DIMENSION_WEIGHT", `dimensions.${key}.weight`, `权重必须为 ${expected}，当前 ${dimension.weight}。`);
    }
    if (typeof dimension.score !== "number" || dimension.score < 0 || dimension.score > 100) {
      add("DIMENSION_SCORE", `dimensions.${key}.score`, "维度分数必须是 0～100 的数字。");
      continue;
    }
    weightSum += dimension.weight ?? 0;
    weighted += dimension.score * (dimension.weight ?? 0);
  }
  if (Math.abs(weightSum - 1) > 1e-9) add("WEIGHT_SUM", "dimensions", `权重之和必须为 1，当前 ${weightSum}。`);
  if (report.grade !== "F" && Math.abs(weighted - report.score) > 0.5) {
    add("SCORE_MISMATCH", "score", `score=${report.score} 与五维加权结果 ${weighted.toFixed(2)} 不一致。`);
  }
}

// --- findings ---
const findings = Array.isArray(report.findings) ? report.findings : [];
const seenIds = new Set();
for (const [index, finding] of findings.entries()) {
  const at = `findings[${index}]`;
  if (isPlainObject(finding)) unknownKeys(finding, FINDING_KEYS, at);
  if (!ISSUE_ID.test(finding?.id ?? "")) add("FINDING_ID", at, `finding.id 必须匹配 ^ISSUE-[0-9]{3,}$，当前 ${finding?.id}。`);
  else if (seenIds.has(finding.id)) add("FINDING_ID_DUPLICATE", at, `finding.id 重复：${finding.id}`);
  else seenIds.add(finding.id);

  if (!SEVERITIES.includes(finding?.severity)) add("FINDING_SEVERITY", at, `severity 必须是 ${SEVERITIES.join(" / ")}。`);
  if (!ROUTES.includes(finding?.route)) add("FINDING_ROUTE", at, `route 必须是 ${ROUTES.join(" / ")}。`);
  for (const key of ["location", "summary", "evidence"]) {
    if (typeof finding?.[key] !== "string" || finding[key].trim() === "") {
      add("FINDING_FIELD", `${at}.${key}`, `${key} 必须是非空字符串。`);
    }
  }
  if (finding?.dimension !== undefined && !DIMENSION_KEYS.includes(finding.dimension)) {
    add("FINDING_DIMENSION", `${at}.dimension`, `dimension 非法：${finding.dimension}`);
  }
  if (finding?.ruleId !== undefined && !RULE_ID.test(finding.ruleId)) {
    add("FINDING_RULE_ID", `${at}.ruleId`, `ruleId 非法：${finding.ruleId}`);
  }
  for (const anchor of finding?.affectedAnchors ?? []) {
    if (!ANCHOR_ID.test(anchor)) add("FINDING_ANCHOR", `${at}.affectedAnchors`, `锚点格式非法：${anchor}`);
  }
  if (finding?.route === "user_decision") {
    if (!Array.isArray(finding.decisionOptions) || finding.decisionOptions.length < 2) {
      add("USER_DECISION_OPTIONS", at, "route=user_decision 必须给出至少两个 decisionOptions。");
    }
    for (const key of ["recommendation", "choiceImpact"]) {
      if (typeof finding[key] !== "string" || finding[key].trim() === "") {
        add("USER_DECISION_FIELD", `${at}.${key}`, `route=user_decision 必须给出 ${key}。`);
      }
    }
  }
}

// --- 结论一致性 ---
const triggered = redlines.filter((entry) => entry?.triggered === true).map((entry) => entry.id);
const openCritical = findings.filter((finding) => finding?.severity === "Critical").length;
const openError = findings.filter((finding) => finding?.severity === "Error").length;

if (triggered.length > 0 && report.grade !== "F") {
  add("REDLINE_GRADE", "grade", `红线 ${triggered.join(", ")} 已触发，grade 必须为 F。`);
}
if (triggered.length === 0 && report.grade === "F") {
  add("GRADE_F_WITHOUT_REDLINE", "grade", "grade=F 但没有任何红线触发。");
}
if (report.grade !== "F") {
  const band = rules.grades.find((entry) => report.score >= entry.min && report.score <= entry.max);
  if (band && band.grade !== report.grade) {
    add("GRADE_BAND", "grade", `score=${report.score} 应对应等级 ${band.grade}，当前 ${report.grade}。`);
  }
}
if (scan.mechanicalCheck === "failed" && report.status === "passed") {
  add("MECHANICAL_PASSED", "status", "机械检查失败时不得返回 passed。");
}

const shouldPass =
  report.score >= rules.pass.minScore &&
  rules.pass.allowedGrades.includes(report.grade) &&
  triggered.length === 0 &&
  openCritical === 0 &&
  openError === 0 &&
  scan.mechanicalCheck === "passed";

if (report.status === "passed" && !shouldPass) {
  add(
    "PASS_INCONSISTENT",
    "status",
    `status=passed 但未同时满足通过条件：score=${report.score}、grade=${report.grade}、红线=${triggered.length}、Critical=${openCritical}、Error=${openError}、机械检查=${scan.mechanicalCheck}。`,
  );
}
if (report.status === "failed" && shouldPass) {
  add("FAIL_INCONSISTENT", "status", "全部通过条件均已满足，status 不应为 failed。");
}

const result = {
  status: issues.length === 0 ? "passed" : "failed",
  report: reportPath,
  summary: { score: report.score, grade: report.grade, redlines: triggered, openCritical, openError },
  issues,
};
process.stdout.write(JSON.stringify(result, null, 2) + "\n");
process.exit(issues.length === 0 ? 0 : 1);
