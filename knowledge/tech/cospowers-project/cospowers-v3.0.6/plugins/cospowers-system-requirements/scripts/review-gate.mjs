#!/usr/bin/env node

/**
 * Review Gate：读本轮全部评审文件，校验它们符合评审文件契约，再算出唯一的后继动作。
 *
 * 路由由脚本算，不由调度方从 Reviewer 的完成消息里猜。规则与 Verify 协议一致：
 *   任一 finding route=user_decision            → user_decision
 *   否则任一 Critical/Error 且 route=repair      → repair
 *   否则                                         → finalize（含只有 Warning）
 *
 * 任一评审文件不符合契约（缺 Checklist、规则覆盖不全、failed 与 Findings 对不上……）时不算路由，
 * 返回 incomplete 并列出每份文件缺什么；调度方按缺失的 ruleIds 重派同一分片补齐，再跑本脚本。
 *
 * 用法：node review-gate.mjs <runRoot> <round> [--dry-run]
 *   --dry-run 只校验和计算，不写进度文件。
 */

import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { markdownSection, resultRows } from "./check-evaluation.mjs";
import { field, tableCells } from "./markdown.mjs";
import { findProjectRoot } from "./paths.mjs";
import { recordProgress } from "./run-progress.mjs";

const RULES_DIR = ".cospowers/rules/2-system-requirements";
const OUTCOMES = new Set(["passed", "failed", "not_applicable"]);
const SEVERITIES = new Set(["Critical", "Error", "Warning"]);
const ROUTES = new Set(["repair", "user_decision"]);
const FINDING_ID = /^ISSUE-(?:G|P[0-9]+)-[0-9]{3}$/;

class GateError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function fail(code, message) {
  throw new GateError(code, message);
}

function readJson(path, label) {
  if (!existsSync(path) || !statSync(path).isFile() || lstatSync(path).isSymbolicLink()) fail("RULES", `${label} must be a readable regular file: ${path}`);
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    fail("RULES", `${label} must be readable JSON: ${path}`);
  }
}

/** 全局 Reviewer 的应评集合：PRE、SEM 与红线。与 check-evaluation 的 expectedIds 同源，但不含质量规则。 */
function globalIds(quality) {
  return [
    ...Array.from({ length: 11 }, (_, index) => `PRE-${String(index + 1).padStart(2, "0")}`),
    ...Array.from({ length: 4 }, (_, index) => `SEM-${String(index + 1).padStart(2, "0")}`),
    ...quality.redlines.map((rule) => rule.id),
  ];
}

/** 评审文件里的 Findings 行：ID 带 scope 前缀，其余六列与正式报告同款。 */
function reviewFindingRows(text) {
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line.trimStart().startsWith("|")) continue;
    const cells = tableCells(line);
    if (cells.length < 6 || !FINDING_ID.test(cells[0])) continue;
    rows.push({ id: cells[0], ruleId: cells[1], severity: cells[2], route: cells[3], affectedFiles: cells[4].split(/[,，]/).map((value) => value.trim()).filter(Boolean), description: cells.slice(5).join(" | ") });
  }
  return rows;
}

function section(text, title) {
  try {
    return markdownSection(text, title);
  } catch {
    return null;
  }
}

/**
 * 校验一份评审文件。返回 { ok, reasons, missingRuleIds, findings, rows }。
 * 只判形状与覆盖，不判评审内容对不对。
 */
export function inspectReview({ path, runId, round, scope, partitionId, expectedIds, candidateFiles, strictNotApplicable }) {
  const reasons = [];
  if (!existsSync(path) || !statSync(path).isFile() || lstatSync(path).isSymbolicLink()) {
    return { ok: false, reasons: ["评审文件不存在"], missingRuleIds: [...expectedIds], findings: [], rows: [] };
  }
  const text = readFileSync(path, "utf8");
  if (text.trim() === "") return { ok: false, reasons: ["评审文件为空"], missingRuleIds: [...expectedIds], findings: [], rows: [] };

  if (field(text, "Run ID") !== runId) reasons.push(`文件头 Run ID 不是 ${runId}`);
  if (Number(field(text, "Round")) !== round) reasons.push(`文件头 Round 不是 ${round}`);
  if (field(text, "Scope") !== scope) reasons.push(`文件头 Scope 不是 ${scope}`);
  if (scope === "partition" && field(text, "Partition ID") !== partitionId) reasons.push(`文件头 Partition ID 不是 ${partitionId}`);

  const checklistText = section(text, "Checklist");
  const rows = checklistText === null ? [] : resultRows(checklistText);
  if (checklistText === null) reasons.push("缺少唯一的 `## Checklist` 章节");
  const expected = new Set(expectedIds);
  const ids = rows.map((row) => row.id);
  const missingRuleIds = expectedIds.filter((id) => !ids.includes(id));
  const unexpected = ids.filter((id) => !expected.has(id));
  const duplicates = [...new Set(ids)].filter((id) => ids.filter((value) => value === id).length > 1);
  if (missingRuleIds.length) reasons.push(`Checklist 缺少 ${missingRuleIds.length} 条规则：${missingRuleIds.join(",")}`);
  if (unexpected.length) reasons.push(`Checklist 含本任务之外的规则：${unexpected.join(",")}`);
  if (duplicates.length) reasons.push(`Checklist 规则重复：${duplicates.join(",")}`);
  for (const row of rows) {
    if (!OUTCOMES.has(row.outcome)) reasons.push(`${row.id} 的结论不是 passed|failed|not_applicable：${row.outcome}`);
    if (!row.evidence || row.evidence === "-") reasons.push(`${row.id} 缺少证据位置`);
    if (strictNotApplicable && row.outcome === "not_applicable") reasons.push(`${row.id} 不允许 not_applicable`);
  }

  const findingsText = section(text, "Findings");
  const findings = findingsText === null ? [] : reviewFindingRows(findingsText);
  if (findingsText === null) reasons.push("缺少唯一的 `## Findings` 章节");
  const failedIds = new Set(rows.filter((row) => row.outcome === "failed").map((row) => row.id));
  const findingRuleIds = new Set(findings.map((finding) => finding.ruleId));
  for (const id of failedIds) if (!findingRuleIds.has(id)) reasons.push(`${id} 判 failed 但 Findings 里没有对应条目`);
  for (const finding of findings) {
    if (!expected.has(finding.ruleId)) reasons.push(`${finding.id} 引用了本任务之外的规则 ${finding.ruleId}`);
    else if (!failedIds.has(finding.ruleId)) reasons.push(`${finding.id} 对应的 ${finding.ruleId} 在 Checklist 里不是 failed`);
    if (!SEVERITIES.has(finding.severity)) reasons.push(`${finding.id} 的严重度不是 Critical|Error|Warning：${finding.severity}`);
    if (!ROUTES.has(finding.route)) reasons.push(`${finding.id} 的路由不是 repair|user_decision：${finding.route}`);
    for (const file of finding.affectedFiles) {
      if (!candidateFiles.has(file)) reasons.push(`${finding.id} 的 Affected Files 含候选之外的文件：${file}`);
    }
  }
  return { ok: reasons.length === 0, reasons, missingRuleIds, findings, rows };
}

export function reviewGate(runRoot, round, { dryRun = false } = {}) {
  if (!isAbsolute(runRoot)) fail("RUN_PATH", "使用调用方明确提供的绝对 runRoot。");
  runRoot = resolve(runRoot);
  if (!Number.isInteger(round) || round < 1) fail("USAGE", "round 必须是正整数");
  const runId = basename(runRoot);
  const stageRoot = dirname(dirname(runRoot));
  const projectRoot = findProjectRoot(stageRoot);
  if (projectRoot === null) fail("PROJECT_ROOT", `无法从 stageRoot 定位项目根：${stageRoot}`);
  const partitions = readJson(resolve(projectRoot, RULES_DIR, "review-partitions.json"), "review partitions");
  const quality = readJson(resolve(projectRoot, RULES_DIR, "quality-rules.json"), "quality rules");
  const reviewRoot = join(runRoot, "reviews", `round-${round}`);
  if (!existsSync(reviewRoot) || !statSync(reviewRoot).isDirectory()) fail("REVIEW_PATH", `本轮评审目录不存在：${reviewRoot}`);
  const candidateRoot = join(runRoot, "candidate");
  if (!existsSync(candidateRoot)) fail("REVIEW_PATH", `候选目录不存在：${candidateRoot}`);
  const candidateFiles = new Set(readdirSync(candidateRoot));

  const tasks = [
    { file: "review-global.md", scope: "global", partitionId: null, expectedIds: globalIds(quality), strictNotApplicable: true },
    ...partitions.partitions.map((partition, index) => ({
      file: `review-partition-${index + 1}.md`, scope: "partition", partitionId: partition.id, expectedIds: [...partition.ruleIds], strictNotApplicable: false,
    })),
  ];

  const reviews = [];
  const incomplete = [];
  const allFindings = [];
  const seenFindingIds = new Map();
  for (const task of tasks) {
    const path = join(reviewRoot, task.file);
    const result = inspectReview({ path, runId, round, ...task, candidateFiles });
    for (const finding of result.findings) {
      const owner = seenFindingIds.get(finding.id);
      if (owner) result.reasons.push(`Finding ID ${finding.id} 与 ${owner} 重复`);
      else seenFindingIds.set(finding.id, task.file);
    }
    const ok = result.reasons.length === 0;
    reviews.push({ file: task.file, scope: task.scope, partitionId: task.partitionId, ok, checked: result.rows.length, failed: result.rows.filter((row) => row.outcome === "failed").length, findings: result.findings.length });
    if (ok) allFindings.push(...result.findings);
    else incomplete.push({ file: task.file, partitionId: task.partitionId, reasons: result.reasons, missingRuleIds: result.missingRuleIds });
  }

  let nextAction = null;
  const counts = { critical: 0, error: 0, warning: 0, userDecision: 0 };
  if (!incomplete.length) {
    for (const finding of allFindings) {
      if (finding.route === "user_decision") counts.userDecision += 1;
      if (finding.severity === "Critical") counts.critical += 1;
      else if (finding.severity === "Error") counts.error += 1;
      else counts.warning += 1;
    }
    const blocking = allFindings.some((finding) => finding.route === "repair" && (finding.severity === "Critical" || finding.severity === "Error"));
    nextAction = counts.userDecision ? "user_decision" : blocking ? "repair" : "finalize";
  }

  const result = {
    status: incomplete.length ? "incomplete" : "ready",
    runRoot, round, nextAction, findings: counts, reviews, incomplete,
    reviewPaths: tasks.map((task) => join(reviewRoot, task.file)),
  };
  if (!dryRun) recordProgress(runRoot, "gate", { round, nextAction, incomplete: incomplete.map((item) => item.file) });
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const dryRun = args.includes("--dry-run");
    const positional = args.filter((arg) => arg !== "--dry-run");
    if (positional.length !== 2) fail("USAGE", "usage: review-gate.mjs <runRoot> <round> [--dry-run]");
    const result = reviewGate(positional[0], Number(positional[1]), { dryRun });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (result.status === "incomplete") process.exitCode = 2;
  } catch (error) {
    const code = error instanceof GateError ? error.code : "INTERNAL_ERROR";
    process.stderr.write(`${JSON.stringify({ status: "blocked", code, message: error.message })}\n`);
    process.exitCode = 1;
  }
}
