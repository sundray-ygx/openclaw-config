#!/usr/bin/env node

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validateRuleRefs } from "./rule-refs.mjs";
import { stageRootFor } from "../../../scripts/paths.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const VALIDATE_REVIEW_PATH = resolve(dirname(SCRIPT_PATH), "validate-review-contract.mjs");
const TASK_KINDS = new Set(["check"]);
const DIMENSIONS = new Set([
  "technical_feasibility",
  "requirements_completeness",
  "testability",
  "standards_compliance",
  "architecture_quality",
]);
const SEVERITIES = new Set(["Critical", "Error", "Warning", "Info"]);
const OWNERS = new Set(["main", "execute"]);
const REQUIRED_FINDING_FIELDS = [
  "checkId", "ruleId", "severity", "blocking", "owner", "file", "location", "excerpt",
  "problem", "evidence", "dimension", "repair", "affectedReqs", "authorityRefs", "artifactRefs", "ruleRefs",
];

class CheckResultError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

function fail(code, message, details = {}) {
  throw new CheckResultError(code, message, details);
}

function valueAfter(flag) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function parseRound(value) {
  const round = Number(value);
  if (!Number.isInteger(round) || round < 1 || round > 4) fail("ROUND", "--round 必须是 1|2|3|4");
  return round;
}

function findProjectRoot(start = process.cwd()) {
  let current = resolve(start);
  while (true) {
    if (existsSync(resolve(current, ".cospowers"))) return current;
    const parent = dirname(current);
    if (parent === current) fail("PROJECT_ROOT", "无法定位包含 .cospowers 的项目根目录");
    current = parent;
  }
}

function readJson(path, label) {
  if (!existsSync(path) || !statSync(path).isFile()) fail("INPUT_PATH", `${label} 不可读：${path}`);
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    fail("INVALID_JSON", `${label} 不是合法 JSON：${path}：${error.message}`);
  }
}

function tryReadJson(path) {
  try {
    return existsSync(path) && statSync(path).isFile() ? JSON.parse(readFileSync(path, "utf8")) : null;
  } catch {
    return null;
  }
}

function pathsFor(round, projectRoot = findProjectRoot()) {
  const reviewRoot = resolve(stageRootFor(projectRoot), "internal/evaluation", `round-${round}`);
  return {
    projectRoot,
    reviewRoot,
    executionPath: resolve(reviewRoot, "review-execution.json"),
  };
}

function mechanicalPath(paths, reviewId) {
  return resolve(paths.reviewRoot, `mechanical-${reviewId}.json`);
}

function reviewPath(paths, reviewId) {
  return resolve(paths.reviewRoot, `review-${reviewId}.json`);
}

function taskResultPath(paths, reviewId, unitId) {
  return resolve(paths.reviewRoot, "check-results", `review-${reviewId}`, `${unitId}.json`);
}

function worklistPath(paths, reviewId) {
  return resolve(paths.reviewRoot, "review-worklists", `review-${reviewId}.json`);
}

function expectedTasks(round, paths) {
  const execution = readJson(paths.executionPath, "评审执行清单");
  if (execution.round !== round || !Array.isArray(execution.pendingReviewIds)) {
    fail("REVIEW_EXECUTION", "review-execution.json 与当前轮次不一致");
  }
  const tasks = [];
  for (const reviewId of execution.pendingReviewIds) {
    const mechanical = readJson(mechanicalPath(paths, reviewId), `mechanical-${reviewId}.json`);
    if (mechanical.round !== round || mechanical.reviewId !== reviewId) {
      fail("REVIEW_BINDING", `mechanical-${reviewId}.json 与当前轮次或分区不一致`);
    }
    const declared = mechanical.readmap?.checkTasks;
    if (!Array.isArray(declared)) fail("CHECK_TASK", `mechanical-${reviewId}.json 缺少位置型 checkTasks`);
    for (const task of declared) {
      if (!task || typeof task !== "object" || !TASK_KINDS.has(task.taskKind)
        || typeof task.unitId !== "string" || typeof task.checkId !== "string"
        || task.groupId !== mechanical.scopeId || !Array.isArray(task.ruleRefs)
        || !Array.isArray(task.authorityRefs) || !Array.isArray(task.artifactRefs)) {
        fail("CHECK_TASK", `mechanical-${reviewId}.json 含非法 checkTasks`);
      }
      const taskId = `R${reviewId}-${task.unitId}`;
      tasks.push({
        ...task,
        taskId,
        reviewId,
        round,
        inputHash: mechanical.inputHash,
        resultPath: taskResultPath(paths, reviewId, task.unitId),
        allowedRulePaths: mechanical.readmap.rulePaths ?? declared.flatMap((entry) => (entry.ruleRefs ?? []).map((ref) => ref.path)),
      });
    }
  }
  return { execution, tasks };
}

function addIssue(issues, task, code, message) {
  issues.push({ taskId: task.taskId, code, message });
}

function strings(value) {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function validateFinding(finding, task, scannedRuleIds, index, issues) {
  if (!finding || typeof finding !== "object" || Array.isArray(finding)) {
    addIssue(issues, task, "FINDING_FIELD", `finding[${index}] 必须是对象`);
    return;
  }
  const missing = REQUIRED_FINDING_FIELDS.filter((key) => !(key in finding));
  if (missing.length) {
    addIssue(issues, task, "FINDING_FIELD", `finding[${index}] 缺少字段：${missing.join(",")}`);
    return;
  }
  if (finding.checkId !== task.checkId) addIssue(issues, task, "FINDING_SCOPE", `finding[${index}].checkId 必须是 ${task.checkId}`);
  if (finding.ruleId !== task.checkId && !scannedRuleIds.includes(finding.ruleId)) {
    addIssue(issues, task, "FINDING_RULE", `finding[${index}].ruleId 必须等于当前 checkId 或列入 scannedRuleIds`);
  }
  if (!SEVERITIES.has(finding.severity)) addIssue(issues, task, "FINDING_SEVERITY", `finding[${index}].severity 非法`);
  if (finding.blocking === true && finding.severity !== (/^R[1-3]$/.test(finding.checkId) ? "Critical" : "Error")) {
    addIssue(issues, task, "FINDING_SEVERITY", `finding[${index}] 红线失败必须为 Critical，普通检查失败必须为 Error`);
  }
  if (typeof finding.blocking !== "boolean") addIssue(issues, task, "FINDING_BLOCKING", `finding[${index}].blocking 必须是 boolean`);
  if (finding.blocking === true && !OWNERS.has(finding.owner)) addIssue(issues, task, "FINDING_OWNER", `finding[${index}] 阻塞项 owner 必须是 main|execute`);
  if (finding.blocking === false && finding.owner !== null) addIssue(issues, task, "FINDING_OWNER", `finding[${index}] 非阻塞项 owner 必须是 null`);
  if (finding.blocking === false && !["Warning", "Info"].includes(finding.severity)) addIssue(issues, task, "FINDING_ADVISORY", `finding[${index}] 非阻塞项 severity 必须是 Warning|Info`);
  if (!DIMENSIONS.has(finding.dimension)) addIssue(issues, task, "FINDING_DIMENSION", `finding[${index}].dimension 非法`);
  for (const key of ["checkId", "ruleId", "file", "location", "excerpt", "problem", "evidence", "repair"]) {
    if (typeof finding[key] !== "string" || finding[key].trim() === "") addIssue(issues, task, "FINDING_FIELD", `finding[${index}].${key} 必须是非空字符串`);
  }
  for (const key of ["affectedReqs", "authorityRefs", "artifactRefs"]) {
    if (!strings(finding[key])) addIssue(issues, task, "FINDING_FIELD", `finding[${index}].${key} 必须是字符串数组`);
  }
  for (const message of validateRuleRefs(finding.ruleRefs, {
    required: finding.ruleId !== task.checkId, allowedPaths: task.allowedRulePaths,
  })) addIssue(issues, task, "FINDING_RULE_REFS", `finding[${index}]: ${message}`);
}

function validateTaskResult(task, result) {
  const issues = [];
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    addIssue(issues, task, "CHECK_RESULT", "结果必须是 JSON 对象");
    return issues;
  }
  for (const [key, expected] of Object.entries({
    taskId: task.taskId,
    reviewId: task.reviewId,
    round: task.round,
    checkId: task.checkId,
    unitId: task.unitId,
    taskKind: task.taskKind,
    inputHash: task.inputHash,
  })) {
    if (result[key] !== expected) addIssue(issues, task, "CHECK_BINDING", `${key} 与本次任务不一致`);
  }
  if (!strings(result.scannedRuleIds)) addIssue(issues, task, "CHECK_RULES", "scannedRuleIds 必须是字符串数组");
  if (!Array.isArray(result.findings)) addIssue(issues, task, "CHECK_FINDINGS", "findings 必须是数组");
  if (!Array.isArray(result.unverified) || result.unverified.length !== 0) addIssue(issues, task, "CHECK_INCOMPLETE", "unverified 必须为空数组");
  if (Array.isArray(result.findings)) {
    const scannedRuleIds = strings(result.scannedRuleIds) ? result.scannedRuleIds : [];
    result.findings.forEach((finding, index) => validateFinding(finding, task, scannedRuleIds, index, issues));
  }
  const check = result.check;
  const related = Array.isArray(result.findings) ? result.findings.filter((finding) => finding?.checkId === task.checkId) : [];
  if (!check || typeof check !== "object" || Array.isArray(check) || check.id !== task.checkId
    || typeof check.passed !== "boolean" || typeof check.details !== "string" || check.details.trim() === ""
    || !strings(check.evidenceRefs)) {
    addIssue(issues, task, "CHECK_FIELD", `check 必须是 ${task.checkId} 的完整结论`);
  } else {
    if (!check.passed && !related.some((finding) => finding.blocking === true)) {
      addIssue(issues, task, "FINDING_COVERAGE", "未通过的检查单元必须包含阻塞 finding");
    }
    if (check.passed && related.some((finding) => finding.blocking === true)) {
      addIssue(issues, task, "FINDING_COVERAGE", "通过的检查单元不得包含阻塞 finding");
    }
    if (/^R[1-3]$/.test(check.id) && !check.passed
      && !related.some((finding) => finding.blocking === true && finding.severity === "Critical")) {
      addIssue(issues, task, "FINDING_REDLINE", `红线检查 ${check.id} 不通过时必须至少有一条阻塞 Critical finding`);
    }
  }
  return issues;
}

function prepare(round, projectRoot) {
  const paths = pathsFor(round, projectRoot);
  const { tasks } = expectedTasks(round, paths);
  const pendingTasks = [];
  const completedTaskIds = [];
  for (const task of tasks) {
    mkdirSync(dirname(task.resultPath), { recursive: true });
    const existing = tryReadJson(task.resultPath);
    if (validateTaskResult(task, existing).length === 0) completedTaskIds.push(task.taskId);
    else pendingTasks.push(task);
  }
  const grouped = new Map();
  for (const task of pendingTasks) {
    const groupId = `R${task.reviewId}-${task.groupId}`;
    const group = grouped.get(groupId) ?? {
      groupId,
      reviewId: task.reviewId,
      round,
      inputHash: task.inputHash,
      tasks: [],
    };
    const { allowedRulePaths, ...workTask } = task;
    group.tasks.push(workTask); // Validation-only metadata does not expand the Reviewer's reading list.
    grouped.set(groupId, group);
  }
  const pendingGroups = [...grouped.values()].sort((a, b) => a.groupId.localeCompare(b.groupId));
  const pendingReviewers = pendingGroups.map((group) => {
    const path = worklistPath(paths, group.reviewId);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(group)}\n`);
    return {
      groupId: group.groupId,
      reviewId: group.reviewId,
      round,
      inputHash: group.inputHash,
      taskCount: group.tasks.length,
      worklistPath: path,
    };
  });
  return {
    status: "prepared",
    round,
    taskCount: tasks.length,
    completedTaskCount: completedTaskIds.length,
    pendingReviewerCount: pendingReviewers.length,
    pendingReviewers,
  };
}

function unique(values) {
  return [...new Set(values)];
}

function aggregateChecks(taskResults) {
  const byCheck = new Map();
  for (const { task, result } of taskResults) {
    const current = byCheck.get(task.checkId) ?? [];
    current.push(result.check);
    byCheck.set(task.checkId, current);
  }
  return [...byCheck.entries()].map(([checkId, checks]) => ({
    id: checkId,
    passed: checks.every((check) => check.passed),
    details: checks.map((check) => check.details).join("；"),
    evidenceRefs: unique(checks.flatMap((check) => check.evidenceRefs)),
  }));
}

function aggregate(round, projectRoot) {
  const paths = pathsFor(round, projectRoot);
  const { execution, tasks } = expectedTasks(round, paths);
  const issues = [];
  const taskResults = [];
  for (const task of tasks) {
    const result = tryReadJson(task.resultPath);
    issues.push(...validateTaskResult(task, result));
    if (result) taskResults.push({ task, result });
  }
  if (issues.length) {
    const invalidTaskIds = unique(issues.map((issue) => issue.taskId));
    fail("CHECK_RESULTS_INVALID", "Checklist 结果缺失或合同无效", { issueCount: issues.length, invalidTaskIds, issues });
  }

  const reviewPaths = [];
  for (const reviewId of execution.pendingReviewIds) {
    const mechanical = readJson(mechanicalPath(paths, reviewId), `mechanical-${reviewId}.json`);
    const owned = taskResults.filter(({ task }) => task.reviewId === reviewId);
    const review = {
      scopeId: mechanical.scopeId,
      reviewId,
      round,
      reviewArea: mechanical.reviewArea,
      assignedCheckIds: mechanical.assignedCheckIds,
      scannedRuleIds: unique(owned.flatMap(({ result }) => result.scannedRuleIds)),
      checks: aggregateChecks(owned),
      findings: owned.flatMap(({ result }) => result.findings),
      unverified: [],
    };
    const path = reviewPath(paths, reviewId);
    writeFileSync(path, `${JSON.stringify(review, null, 2)}\n`);
    const checked = spawnSync(process.execPath, [VALIDATE_REVIEW_PATH, "--review", path], {
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 10 * 1024 * 1024,
    });
    if (checked.error || checked.status !== 0) {
      let contractIssues = [];
      try { contractIssues = JSON.parse(checked.stdout || checked.stderr).issues ?? []; } catch { contractIssues = []; }
      fail("REVIEW_CONTRACT", `review-${reviewId}.json 聚合后合同无效`, { reviewId, issues: contractIssues });
    }
    reviewPaths.push(path);
  }
  return { status: "completed", round, reviewPaths };
}

function main() {
  const [mode] = process.argv.slice(2);
  if (!new Set(["prepare", "aggregate"]).has(mode)) fail("USAGE", "用法：manage-check-results.mjs <prepare|aggregate> --round <1|2|3|4>");
  const round = parseRound(valueAfter("--round"));
  const result = mode === "prepare" ? prepare(round) : aggregate(round);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH) {
  try {
    main();
  } catch (error) {
    const code = error instanceof CheckResultError ? error.code : "INTERNAL_ERROR";
    const details = error instanceof CheckResultError ? error.details : {};
    process.stderr.write(`${JSON.stringify({ status: "invalid", code, message: error.message, ...details })}\n`);
    process.exitCode = 1;
  }
}

export { aggregate, prepare, validateTaskResult };
