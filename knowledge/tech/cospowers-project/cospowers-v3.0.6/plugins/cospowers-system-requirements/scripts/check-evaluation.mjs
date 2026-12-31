#!/usr/bin/env node

import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectTr2 } from "./check-tr2.mjs";
import { recordProgress } from "./run-progress.mjs";
import { field, inlineValue, tableCells } from "./markdown.mjs";
import { findProjectRoot } from "./paths.mjs";

class EvaluationError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const PROJECT_QUALITY_PATH = ".cospowers/rules/2-system-requirements/quality-rules.json";

// 质量规则锚在项目根，与 docsRoot 无关。从 stageRoot 向上找含 `.cospowers/` 的目录定位项目根，
// 不按固定层数回退：层数写法只在 docsRoot 恰好两段深时成立，换深度就读到别处。
function qualityRulesPath(stageRoot) {
  const projectRoot = findProjectRoot(stageRoot);
  if (projectRoot === null) fail("PROJECT_ROOT", `无法从 stageRoot 定位项目根：${stageRoot}`);
  const path = resolve(projectRoot, PROJECT_QUALITY_PATH);
  if (!existsSync(path) || !statSync(path).isFile() || lstatSync(path).isSymbolicLink()) {
    fail("QUALITY_RULES", `project quality rules must be a readable regular file: ${path}`);
  }
  return path;
}

const BINDING_LINE = /\n?<!--\s*evaluation-binding:\s*run=[^;]+;\s*round=[0-9]+;\s*context=sha256:[a-f0-9]{64};\s*tr2=sha256:[a-f0-9]{64}\s*-->\s*$/i;
const RUN_ID_PATTERN = /^\d{4}-\d{2}-\d{2}-[A-Za-z0-9][A-Za-z0-9._-]*-(?:0[1-9]|[1-9][0-9])$/;

function fail(code, message) {
  throw new EvaluationError(code, message);
}

function digest(...chunks) {
  const hash = createHash("sha256");
  for (const chunk of chunks) hash.update(chunk);
  return `sha256:${hash.digest("hex")}`;
}

function regularFile(path, label) {
  if (!existsSync(path) || !statSync(path).isFile() || lstatSync(path).isSymbolicLink()) {
    fail("INPUT_PATH", `${label} must be a readable regular file: ${path}`);
  }
}

function scalar(text, name) {
  const value = field(text, name);
  if (!value) fail("REPORT_METADATA", `missing ${name}`);
  return value;
}

function scalarPath(text, name) {
  const value = scalar(text, name);
  if (!isAbsolute(value)) fail("ABSOLUTE_PATH", `${name} must be an absolute path: ${value}`);
  return resolve(value);
}

function requirementInputPath(text) {
  const name = field(text, "requirementInput") !== undefined ? "requirementInput"
    : field(text, "confirmedTr1") !== undefined ? "confirmedTr1" : null;
  if (!name) fail("REPORT_METADATA", "missing requirementInput");
  return scalarPath(text, name);
}

function metadata(text, name, pattern) {
  const value = field(text, name);
  const match = value === undefined ? null : `${name}: ${value}`.match(pattern);
  if (!match) fail("REPORT_METADATA", `evaluation report is missing ${name}`);
  return match[1];
}

function qualityMetadata(quality) {
  const ainDimensions = new Map();
  for (const [dimension, ids] of Object.entries(quality.vNextScoring.ainDimensions)) {
    for (const id of ids) ainDimensions.set(id, dimension);
  }
  return new Map(quality.rules.map((rule) => [rule.id, rule.id.startsWith("AIN-")
    ? { severity: quality.vNextScoring.ainPrioritySeverity[rule.severity], dimension: ainDimensions.get(rule.id) }
    : { severity: rule.severity, dimension: rule.dimension }]));
}

export function expectedIds(quality) {
  return [
    ...Array.from({ length: 11 }, (_, index) => `PRE-${String(index + 1).padStart(2, "0")}`),
    ...quality.rules.map((rule) => rule.id),
    ...Array.from({ length: 4 }, (_, index) => `SEM-${String(index + 1).padStart(2, "0")}`),
    ...quality.redlines.map((rule) => rule.id),
  ];
}

export function markdownSection(text, title) {
  const lines = text.split("\n");
  const headings = [];
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(/^(#{1,6})\s+(.+?)\s*$/);
    if (match && inlineValue(match[2]).toLowerCase() === title.toLowerCase()) headings.push({ index, level: match[1].length });
  }
  if (headings.length !== 1) fail("REPORT_SECTION", `evaluation report must contain exactly one ${title} section`);
  const heading = headings[0];
  let end = lines.length;
  for (let index = heading.index + 1; index < lines.length; index += 1) {
    const match = lines[index].match(/^(#{1,6})\s+/);
    if (match && match[1].length <= heading.level) {
      end = index;
      break;
    }
  }
  return lines.slice(heading.index + 1, end).join("\n");
}

export function resultRows(text) {
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line.trimStart().startsWith("|")) continue;
    const cells = tableCells(line);
    if (cells.length < 4 || !/^(?:[A-Z]+-[0-9]+|R[0-9]+)$/.test(cells[0])) continue;
    rows.push({ id: cells[0], outcome: cells[1], evidence: cells[2], details: cells.slice(3).join(" | ") });
  }
  return rows;
}

export function findingRows(text) {
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line.trimStart().startsWith("|")) continue;
    const cells = tableCells(line);
    if (cells.length < 6 || !/^ISSUE-[0-9]{3,}$/.test(cells[0])) continue;
    rows.push({ id: cells[0], ruleId: cells[1], severity: cells[2], route: cells[3], affectedFiles: cells[4].split(/[,，]/).map(inlineValue).filter(Boolean), description: cells.slice(5).join(" | ") });
  }
  return rows;
}

function calculate(quality, byId, findings) {
  const dimensions = Object.keys(quality.weights);
  const scores = Object.fromEntries(dimensions.map((name) => [name, 100]));
  const metadataByRule = qualityMetadata(quality);
  for (const rule of quality.rules) {
    if (byId.get(rule.id).outcome !== "failed") continue;
    const item = metadataByRule.get(rule.id);
    scores[item.dimension] = Math.max(0, scores[item.dimension] - quality.deductions[item.severity]);
  }
  const score = Number(dimensions.reduce((sum, name) => sum + scores[name] * quality.weights[name], 0).toFixed(2));
  const redlineFailed = quality.redlines.some((rule) => byId.get(rule.id).outcome === "failed");
  const boundaries = quality.vNextScoring.gradeBoundaries;
  const grade = redlineFailed ? boundaries.redlineGrade
    : score >= boundaries.A ? "A" : score >= boundaries.B ? "B" : score >= boundaries.C ? "C" : "D";
  const blockingIds = [
    ...Array.from({ length: 11 }, (_, index) => `PRE-${String(index + 1).padStart(2, "0")}`),
    ...Array.from({ length: 4 }, (_, index) => `SEM-${String(index + 1).padStart(2, "0")}`),
    ...quality.redlines.map((rule) => rule.id),
  ];
  const blockingRuleFailure = quality.rules.some((rule) => {
    const item = metadataByRule.get(rule.id);
    return byId.get(rule.id).outcome === "failed" && ["Critical", "Error"].includes(item.severity);
  });
  const openBlocking = findings.some((finding) => ["Critical", "Error"].includes(finding.severity) || finding.route === "user_decision");
  const passed = blockingIds.every((id) => byId.get(id).outcome === "passed")
    && !blockingRuleFailure && !openBlocking && score >= quality.pass.minimumScore && ["A", "B"].includes(grade);
  return { scores, score, grade, status: passed ? "passed" : "failed" };
}

function bindReport(path, text, binding) {
  const body = text.replace(BINDING_LINE, "").trimEnd();
  const temporary = resolve(dirname(path), `.evaluation.${process.pid}.tmp`);
  writeFileSync(temporary, `${body}\n\n<!-- evaluation-binding: run=${binding.runId}; round=${binding.round}; context=${binding.contextHash}; tr2=${binding.tr2Hash} -->\n`, { flag: "wx" });
  renameSync(temporary, path);
}

export function checkEvaluation(reportPath, candidateRoot, { bind = false } = {}) {
  for (const [value, label] of [[reportPath, "evaluation report"], [candidateRoot, "candidate root"]]) {
    if (!isAbsolute(value)) fail("ABSOLUTE_PATH", `${label} argument must be absolute: ${value}`);
  }
  reportPath = resolve(reportPath);
  candidateRoot = resolve(candidateRoot);
  const runRoot = dirname(candidateRoot);
  const runId = basename(runRoot);
  if (!RUN_ID_PATTERN.test(runId)) fail("RUN_ID", `runId must match YYYY-MM-DD-<project>-NN: ${runId}`);
  const internalRoot = dirname(runRoot);
  const stageRoot = dirname(internalRoot);
  const contextPath = resolve(runRoot, "requirements-context.md");
  if (basename(internalRoot) !== "internal" || basename(candidateRoot) !== "candidate"
    || reportPath !== resolve(runRoot, "system-requirement-evaluation.md")
    || !existsSync(contextPath) || !statSync(contextPath).isFile() || lstatSync(contextPath).isSymbolicLink()) {
    fail("RUN_PATH", "evaluation, candidate, and requirements-context.md must share internal/<runId>");
  }
  regularFile(reportPath, "evaluation report");
  const text = readFileSync(reportPath, "utf8");
  const context = readFileSync(contextPath);
  const contextText = context.toString("utf8");
  if (scalarPath(contextText, "candidateRoot") !== candidateRoot) fail("CONTEXT_PATH", "candidate must match Context candidateRoot");
  const expectedOutputRoot = resolve(stageRoot, "output", runId);
  if (scalarPath(contextText, "outputRoot") !== expectedOutputRoot) fail("OUTPUT_PATH", `context outputRoot must be ${expectedOutputRoot}`);
  const requirementInput = requirementInputPath(contextText);
  regularFile(requirementInput, "requirement input");
  if (statSync(requirementInput).size === 0) fail("INPUT_PATH", `requirement input must be non-empty: ${requirementInput}`);
  const templatePath = scalarPath(contextText, "templatePath");
  regularFile(templatePath, "system requirement template");
  const contextHash = digest(context, Buffer.from([0]), readFileSync(requirementInput), Buffer.from([0]), readFileSync(templatePath));
  const candidateCheck = inspectTr2(candidateRoot);
  const declaredRunId = metadata(text, "Run ID", /^\s*(?:[-*]\s*)?Run ID:\s*(\S+)\s*$/im);
  const round = Number(metadata(text, "Round", /^\s*(?:[-*]\s*)?Round:\s*([0-9]+)\s*$/im));
  if (declaredRunId !== runId || !Number.isInteger(round) || round < 1) fail("RUN_BINDING", "evaluation Run ID or Round does not match the current run");

  const qualityPath = qualityRulesPath(stageRoot);
  let quality;
  try {
    quality = JSON.parse(readFileSync(qualityPath, "utf8"));
  } catch {
    fail("QUALITY_RULES", `quality rules must be readable JSON: ${qualityPath}`);
  }
  const expected = expectedIds(quality);
  const expectedSet = new Set(expected);
  const rows = resultRows(markdownSection(text, "Checklist"));
  const findings = findingRows(markdownSection(text, "Open Findings"));
  const ids = rows.map((row) => row.id);
  const duplicates = [...new Set(ids)].filter((id) => ids.filter((value) => value === id).length > 1);
  const missing = expected.filter((id) => !ids.includes(id));
  const unexpected = ids.filter((id) => !expectedSet.has(id));
  if (duplicates.length || missing.length || unexpected.length || rows.length !== expected.length) {
    fail("CHECKLIST_COVERAGE", `evaluation must contain ${expected.length} unique checklist rows; missing=${missing.join(",") || "none"}; duplicate=${duplicates.join(",") || "none"}; unexpected=${unexpected.join(",") || "none"}`);
  }
  const allowedOutcomes = new Set(["passed", "failed", "not_applicable"]);
  const notApplicable = new Set(quality.rules.map((rule) => rule.id));
  for (const row of rows) {
    if (!allowedOutcomes.has(row.outcome)) fail("OUTCOME", `${row.id} has invalid outcome ${row.outcome}`);
    if (row.outcome === "not_applicable" && !notApplicable.has(row.id)) fail("NOT_APPLICABLE", `${row.id} cannot be not_applicable`);
    if (!row.evidence || !row.details) fail("CHECKLIST_DETAILS", `${row.id} must include evidence and details`);
  }

  const knownFiles = new Set(candidateCheck.files ?? []);
  const ruleMetadata = qualityMetadata(quality);
  const findingIds = new Set();
  for (const finding of findings) {
    if (findingIds.has(finding.id)) fail("FINDING_ID", `duplicate finding ID ${finding.id}`);
    findingIds.add(finding.id);
    if (!expectedSet.has(finding.ruleId)) fail("FINDING_RULE", `${finding.id} refers to unknown rule ${finding.ruleId}`);
    if (!["Critical", "Error", "Warning"].includes(finding.severity)) fail("FINDING_SEVERITY", `${finding.id} has invalid severity`);
    if (!["repair", "user_decision"].includes(finding.route)) fail("FINDING_ROUTE", `${finding.id} has invalid route`);
    if (finding.affectedFiles.length === 0 || !finding.description) fail("FINDING_DETAILS", `${finding.id} is incomplete`);
    if (finding.route === "repair" && finding.affectedFiles.some((file) => !knownFiles.has(file))) fail("FINDING_SCOPE", `${finding.id} repair files must belong to the candidate`);
    const expectedSeverity = ruleMetadata.get(finding.ruleId)?.severity ?? (finding.ruleId.startsWith("R") ? "Critical" : "Error");
    if (finding.severity !== expectedSeverity) fail("FINDING_SEVERITY", `${finding.id} severity must be ${expectedSeverity}`);
  }
  for (const row of rows) {
    const count = findings.filter((finding) => finding.ruleId === row.id).length;
    if (row.outcome === "failed" && count !== 1) fail("FINDING_COVERAGE", `failed checklist item ${row.id} must have exactly one finding`);
    if (row.outcome !== "failed" && count !== 0) fail("FINDING_COVERAGE", `${row.id} has a finding but is not failed`);
  }

  const byId = new Map(rows.map((row) => [row.id, row]));
  const calculated = calculate(quality, byId, findings);
  const declaredStatus = metadata(text, "Status", /^\s*(?:[-*]\s*)?Status:\s*(passed|failed)\s*$/im);
  const declaredScore = Number(metadata(text, "Score", /^\s*(?:[-*]\s*)?Score:\s*([0-9]+(?:\.[0-9]+)?)\s*$/im));
  const declaredGrade = metadata(text, "Grade", /^\s*(?:[-*]\s*)?Grade:\s*([A-F])\s*$/im);
  if (declaredStatus !== calculated.status) fail("STATUS", `declared status ${declaredStatus} must be ${calculated.status}`);
  if (Math.abs(declaredScore - calculated.score) > 0.01) fail("SCORE", `declared score ${declaredScore} must be ${calculated.score}`);
  if (declaredGrade !== calculated.grade) fail("GRADE", `declared grade ${declaredGrade} must be ${calculated.grade}`);
  const binding = { runId, round, contextHash, tr2Hash: candidateCheck.tr2Hash };
  if (bind) bindReport(reportPath, text, binding);
  return { status: "valid", reportStatus: calculated.status, score: calculated.score, grade: calculated.grade, checklistCount: rows.length, findingCount: findings.length, hasUserDecision: findings.some(finding => finding.route === "user_decision"), qualityPath, ...binding, bound: bind };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 2 && !(args.length === 3 && args[2] === "--bind")) {
      fail("USAGE", "usage: check-evaluation.mjs <evaluation.md> <candidate-root> [--bind]");
    }
    const result = checkEvaluation(args[0], args[1], {
      bind: args[2] === "--bind",
    });
    if (result.bound) recordProgress(dirname(resolve(args[1])), "evaluation", result);
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (error) {
    const code = error instanceof EvaluationError ? error.code : "INTERNAL_ERROR";
    process.stderr.write(`${JSON.stringify({ status: "invalid", code, message: error.message })}\n`);
    process.exitCode = 1;
  }
}
