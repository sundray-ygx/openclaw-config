#!/usr/bin/env node

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateRuleRefs } from "./rule-refs.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const PARTITIONS_PATH = resolve(dirname(SCRIPT_PATH), "../references/review-partitions.json");
const REVIEW_KEYS = ["scopeId", "reviewId", "round", "reviewArea", "assignedCheckIds", "scannedRuleIds", "checks", "findings", "unverified"];
const FINDING_KEYS = [
  "checkId", "ruleId", "severity", "blocking", "owner", "file", "location", "excerpt",
  "problem", "evidence", "dimension", "repair", "affectedReqs", "authorityRefs", "artifactRefs", "ruleRefs",
];
const DIMENSIONS = new Set(["technical_feasibility", "requirements_completeness", "testability", "standards_compliance", "architecture_quality"]);
const SEVERITIES = new Set(["Critical", "Error", "Warning", "Info"]);

function valueAfter(flag) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function readJson(path) {
  if (!path || !existsSync(path) || !statSync(path).isFile()) throw new Error(`JSON 不可读：${path}`);
  return JSON.parse(readFileSync(path, "utf8"));
}

function sameStrings(actual, expected) {
  return Array.isArray(actual) && actual.length === expected.length
    && new Set(actual).size === actual.length
    && expected.every((item) => actual.includes(item));
}

function strings(value) {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function add(issues, code, message) {
  issues.push({ code, message });
}

function validateFinding(finding, partition, scannedRuleIds, index, issues) {
  if (!finding || typeof finding !== "object" || Array.isArray(finding)) {
    add(issues, "FINDING_FIELD", `finding[${index}] 必须是对象`);
    return;
  }
  const missing = FINDING_KEYS.filter((key) => !(key in finding));
  if (missing.length) add(issues, "FINDING_FIELD", `finding[${index}] 缺少字段：${missing.join(",")}`);
  if (!partition.assignedCheckIds.includes(finding.checkId)) add(issues, "FINDING_SCOPE", `finding[${index}].checkId 不属于当前分区`);
  if (!partition.assignedCheckIds.includes(finding.ruleId) && !scannedRuleIds.includes(finding.ruleId)) {
    add(issues, "FINDING_RULE", `finding[${index}].ruleId 未列入当前分区规则扫描`);
  }
  if (!SEVERITIES.has(finding.severity)) add(issues, "FINDING_SEVERITY", `finding[${index}].severity 非法`);
  if (finding.blocking === true && finding.severity !== (/^R[1-3]$/.test(finding.checkId) ? "Critical" : "Error")) {
    add(issues, "FINDING_SEVERITY", `finding[${index}] 红线失败必须为 Critical，普通检查失败必须为 Error`);
  }
  if (typeof finding.blocking !== "boolean") add(issues, "FINDING_BLOCKING", `finding[${index}].blocking 必须是 boolean`);
  if (finding.blocking && !new Set(["main", "execute"]).has(finding.owner)) add(issues, "FINDING_OWNER", `finding[${index}] 阻塞项 owner 必须是 main|execute`);
  if (!finding.blocking && finding.owner !== null) add(issues, "FINDING_OWNER", `finding[${index}] 非阻塞项 owner 必须是 null`);
  if (!finding.blocking && !new Set(["Warning", "Info"]).has(finding.severity)) add(issues, "FINDING_ADVISORY", `finding[${index}] 非阻塞项 severity 必须是 Warning|Info`);
  if (!DIMENSIONS.has(finding.dimension)) add(issues, "FINDING_DIMENSION", `finding[${index}].dimension 非法`);
  for (const key of ["checkId", "ruleId", "file", "location", "excerpt", "problem", "evidence", "repair"]) {
    if (typeof finding[key] !== "string" || finding[key].trim() === "") add(issues, "FINDING_FIELD", `finding[${index}].${key} 必须是非空字符串`);
  }
  for (const key of ["affectedReqs", "authorityRefs", "artifactRefs"]) {
    if (!strings(finding[key])) add(issues, "FINDING_FIELD", `finding[${index}].${key} 必须是字符串数组`);
  }
  for (const message of validateRuleRefs(finding.ruleRefs, { required: finding.ruleId !== finding.checkId })) {
    add(issues, "FINDING_RULE_REFS", `finding[${index}]: ${message}`);
  }
}

function validate(path) {
  const review = readJson(path);
  const partitions = readJson(PARTITIONS_PATH);
  if (!review || typeof review !== "object" || Array.isArray(review)) {
    return [{ code: "REVIEW_FIELD", message: "Reviewer 结果必须是 JSON 对象" }];
  }
  const partition = partitions.reviews.find((item) => item.reviewId === review.reviewId);
  const issues = [];
  if (!partition) return [{ code: "REVIEW_ID", message: "reviewId 不属于固定八分区" }];
  const keys = Object.keys(review).sort();
  if (JSON.stringify(keys) !== JSON.stringify([...REVIEW_KEYS].sort())) add(issues, "REVIEW_FIELDS", "Reviewer 结果字段不符合固定合同");
  if (review.scopeId !== partition.scopeId || review.reviewArea !== partition.reviewArea) add(issues, "REVIEW_SCOPE", "Reviewer 分区身份不匹配");
  if (!Number.isInteger(review.round) || review.round < 1 || review.round > 4) add(issues, "ROUND", "round 必须是 1|2|3|4");
  if (!sameStrings(review.assignedCheckIds, partition.assignedCheckIds)) add(issues, "CHECK_SCOPE", "assignedCheckIds 与固定分区不一致");
  if (!strings(review.scannedRuleIds) || new Set(review.scannedRuleIds ?? []).size !== (review.scannedRuleIds ?? []).length) add(issues, "RULE_SCAN", "scannedRuleIds 必须是无重复字符串数组");
  if (!Array.isArray(review.checks)) add(issues, "CHECK_FIELD", "checks 必须是数组");
  else {
    const ids = review.checks.map((check) => check?.id);
    if (!sameStrings(ids, partition.assignedCheckIds)) add(issues, "CHECK_COVERAGE", "checks 必须且只能覆盖本分区固定检查项一次");
    review.checks.forEach((check, index) => {
      if (!check || typeof check !== "object" || typeof check.passed !== "boolean"
        || typeof check.details !== "string" || check.details.trim() === "" || !strings(check.evidenceRefs)) {
        add(issues, "CHECK_FIELD", `check[${index}] 不是完整结论`);
      }
    });
  }
  if (!Array.isArray(review.findings)) add(issues, "FINDING_FIELD", "findings 必须是数组");
  else {
    review.findings.forEach((finding, index) => validateFinding(finding, partition, review.scannedRuleIds ?? [], index, issues));
    if (Array.isArray(review.checks)) {
      for (const check of review.checks) {
        const related = review.findings.filter((finding) => finding?.checkId === check?.id);
        if (check?.passed === false && !related.some((finding) => finding.blocking === true)) {
          add(issues, "FINDING_COVERAGE", `检查 ${check?.id} 不通过时必须至少有一条阻塞 finding`);
        }
        if (check?.passed === true && related.some((finding) => finding.blocking === true)) {
          add(issues, "FINDING_COVERAGE", `检查 ${check?.id} 通过时不得存在阻塞 finding`);
        }
        if (/^R[1-3]$/.test(check?.id) && check?.passed === false
          && !related.some((finding) => finding.blocking === true && finding.severity === "Critical")) {
          add(issues, "FINDING_REDLINE", `红线检查 ${check.id} 不通过时必须至少有一条阻塞 Critical finding`);
        }
      }
    }
  }
  if (!Array.isArray(review.unverified) || review.unverified.length !== 0) add(issues, "UNVERIFIED", "unverified 必须为空数组");
  return issues;
}

function main() {
  const path = valueAfter("--review");
  const issues = validate(path);
  process.stdout.write(`${JSON.stringify({ status: issues.length ? "invalid" : "valid", path: resolve(path), issues })}\n`);
  if (issues.length) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ status: "invalid", code: "INTERNAL_ERROR", message: error.message })}\n`);
    process.exitCode = 1;
  }
}

export { validate };
