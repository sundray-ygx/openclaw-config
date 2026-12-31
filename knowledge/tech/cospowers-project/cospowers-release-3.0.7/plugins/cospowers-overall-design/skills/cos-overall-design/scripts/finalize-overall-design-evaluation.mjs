#!/usr/bin/env node

import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateRuleRefs } from "../../overall-design-evaluator/scripts/rule-refs.mjs";
import { stageRootFor } from "../../../scripts/paths.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const PARTITIONS_PATH = resolve(dirname(SCRIPT_PATH), "../../overall-design-evaluator/references/review-partitions.json");
const VALIDATE_REVIEW_PATH = resolve(dirname(SCRIPT_PATH), "../../overall-design-evaluator/scripts/validate-review-contract.mjs");
const INPUT_HASH_RE = /^sha256:[a-f0-9]{64}$/;
const DIMENSIONS = [
  "technical_feasibility",
  "requirements_completeness",
  "testability",
  "standards_compliance",
  "architecture_quality",
];
const OWNERS = new Set(["main", "execute"]);
const SEVERITIES = new Set(["Critical", "Error", "Warning", "Info"]);

class FinalizeError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function fail(code, message) {
  throw new FinalizeError(code, message);
}

function readJson(path, label) {
  if (!existsSync(path) || !statSync(path).isFile()) fail("INPUT_PATH", `${label} is not a readable file: ${path}`);
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    fail("INVALID_JSON", `${label} is not valid JSON: ${path}: ${error.message}`);
  }
}

function findProjectRoot(start = process.cwd()) {
  let current = resolve(start);
  while (true) {
    if (existsSync(resolve(current, ".cospowers"))) return current;
    const parent = dirname(current);
    if (parent === current) fail("PROJECT_ROOT", "cannot find a parent directory containing .cospowers");
    current = parent;
  }
}

function parseRound(value) {
  const round = Number(value);
  if (!Number.isInteger(round) || round < 1 || round > 4) fail("ROUND", "round must be 1, 2, 3, or 4");
  return round;
}

function pathsFor(round, projectRoot = findProjectRoot()) {
  const stageRoot = stageRootFor(projectRoot);
  const evaluationRoot = resolve(stageRoot, "internal/evaluation");
  const reviewRoot = resolve(evaluationRoot, `round-${round}`);
  return {
    projectRoot,
    stageRoot,
    evaluationRoot,
    reviewRoot,
    roundReportPath: resolve(reviewRoot, "evaluation-report.json"),
    reportPath: resolve(evaluationRoot, "overall-design-evaluation.json"),
  };
}

function tryReadJson(path) {
  try {
    if (!existsSync(path) || !statSync(path).isFile()) return null;
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function tryReadText(path) {
  try {
    return existsSync(path) && statSync(path).isFile() ? readFileSync(path, "utf8") : null;
  } catch {
    return null;
  }
}

function mechanicalPath(paths, reviewId) {
  return resolve(paths.reviewRoot, `mechanical-${reviewId}.json`);
}

function reviewPath(paths, reviewId) {
  return resolve(paths.reviewRoot, `review-${reviewId}.json`);
}

function validInputHash(value) {
  return typeof value === "string" && INPUT_HASH_RE.test(value);
}

function inputHashAt(paths, reviewId) {
  const mechanical = tryReadJson(mechanicalPath(paths, reviewId));
  return validInputHash(mechanical?.inputHash) ? mechanical.inputHash : null;
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function resultHash(value) {
  return `sha256:${createHash("sha256").update(canonicalJson(value)).digest("hex")}`;
}

function rawReviewHash(path) {
  const review = tryReadJson(path);
  return review && typeof review === "object" && !Array.isArray(review) ? resultHash(review) : null;
}

function completeResultHashes(report, reviewIds) {
  const hashes = report?.reviewExecution?.resultHashes;
  return hashes && typeof hashes === "object" && !Array.isArray(hashes)
    && Object.keys(hashes).length === reviewIds.length
    && reviewIds.every((id) => validInputHash(hashes[String(id)]));
}

function validateReviewContract(path) {
  const result = spawnSync(process.execPath, [VALIDATE_REVIEW_PATH, "--review", path], {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 10 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) return false;
  try {
    return JSON.parse(result.stdout).status === "valid";
  } catch {
    return false;
  }
}

function completeEvaluationReport(report, expectedRound) {
  return report !== null
    && typeof report === "object"
    && !Array.isArray(report)
    && report.round === expectedRound
    && report.mode === "full"
    && ["passed", "revision_required"].includes(report.status)
    && Array.isArray(report.redlines)
    && report.redlines.length === 3
    && Array.isArray(report.dimensions)
    && report.dimensions.length === DIMENSIONS.length
    && Array.isArray(report.findings);
}

function executionManifestPath(paths) {
  return resolve(paths.reviewRoot, "review-execution.json");
}

function writeImmutableReportSnapshot(path, report, reportText) {
  if (!existsSync(path)) {
    writeFileSync(path, reportText);
    return;
  }
  const existing = readJson(path, "evaluation round snapshot");
  if (canonicalJson(existing) !== canonicalJson(report)) {
    fail("REPORT_SNAPSHOT_CONFLICT", `evaluation round snapshot is immutable and differs from recomputed report: ${path}`);
  }
}

function restoreReview(path, previousText) {
  try {
    if (previousText === null) {
      if (existsSync(path)) unlinkSync(path);
    } else {
      writeFileSync(path, previousText);
    }
  } catch {
    // Reuse is best-effort. A later contract check/finalize will reject an invalid file.
  }
}

function discardPendingReview(path) {
  try {
    if (existsSync(path)) unlinkSync(path);
  } catch (error) {
    fail("REUSE_CLEANUP", `cannot remove stale pending review: ${path}: ${error.message}`);
  }
  if (existsSync(path)) fail("REUSE_CLEANUP", `stale pending review still exists after cleanup: ${path}`);
}

function reuse(round, projectRoot) {
  const partitions = readJson(PARTITIONS_PATH, "review partitions");
  const reviewIds = partitions.reviews.map((partition) => partition.reviewId);
  const paths = pathsFor(round, projectRoot);
  mkdirSync(paths.reviewRoot, { recursive: true });

  const baseRound = round === 1 ? null : round - 1;
  const inputHashes = Object.fromEntries(reviewIds.map((reviewId) => [String(reviewId), inputHashAt(paths, reviewId)]));
  const reusedReviewIds = [];
  const pendingReviewIds = [];
  const previousPaths = baseRound === null ? null : pathsFor(baseRound, paths.projectRoot);
  const previousReport = baseRound === null
    ? null
    : (tryReadJson(previousPaths.roundReportPath) ?? tryReadJson(paths.reportPath));
  const previousComplete = baseRound !== null
    && completeEvaluationReport(previousReport, baseRound)
    && completeResultHashes(previousReport, reviewIds);

  for (const reviewId of reviewIds) {
    if (!previousComplete) {
      pendingReviewIds.push(reviewId);
      continue;
    }
    const currentHash = inputHashes[String(reviewId)];
    const previousHash = inputHashAt(previousPaths, reviewId);
    const previousRawPath = reviewPath(previousPaths, reviewId);
    const recordedResultHash = previousReport.reviewExecution.resultHashes[String(reviewId)];
    if (!currentHash || currentHash !== previousHash
      || recordedResultHash !== rawReviewHash(previousRawPath)
      || !validateReviewContract(previousRawPath)) {
      pendingReviewIds.push(reviewId);
      continue;
    }

    const previousReview = tryReadJson(previousRawPath);
    if (!previousReview || typeof previousReview !== "object" || Array.isArray(previousReview)) {
      pendingReviewIds.push(reviewId);
      continue;
    }
    const candidate = { ...previousReview, round };
    const candidateText = `${JSON.stringify(candidate, null, 2)}\n`;
    const targetPath = reviewPath(paths, reviewId);
    const candidatePath = resolve(paths.reviewRoot, `.reuse-candidate-review-${reviewId}.json`);
    const previousTargetText = tryReadText(targetPath);
    try {
      writeFileSync(candidatePath, candidateText);
      if (!validateReviewContract(candidatePath)) {
        pendingReviewIds.push(reviewId);
        continue;
      }
      writeFileSync(targetPath, candidateText);
      if (!validateReviewContract(targetPath)) {
        restoreReview(targetPath, previousTargetText);
        pendingReviewIds.push(reviewId);
        continue;
      }
      reusedReviewIds.push(reviewId);
    } catch {
      restoreReview(targetPath, previousTargetText);
      pendingReviewIds.push(reviewId);
    } finally {
      try {
        if (existsSync(candidatePath)) unlinkSync(candidatePath);
      } catch {
        // The candidate is inside the current evaluation round and is never a reuse input.
      }
    }
  }

  // pending 表示本轮必须重新执行 Reviewer；旧的同轮文件绝不能被 finalize 当成新结果。
  for (const reviewId of pendingReviewIds) discardPendingReview(reviewPath(paths, reviewId));

  const manifest = {
    round,
    baseRound,
    strategy: reusedReviewIds.length > 0 ? "incremental" : "full",
    inputHashes,
    reusedReviewIds,
    pendingReviewIds,
  };
  const manifestPath = executionManifestPath(paths);
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return { status: "prepared", ...manifest, manifestPath };
}

function validateReviewIds(value, expectedIds, label) {
  if (!Array.isArray(value)
    || value.some((id) => !Number.isInteger(id) || !expectedIds.includes(id))
    || new Set(value).size !== value.length) {
    fail("REVIEW_EXECUTION", `${label} must contain unique configured review IDs`);
  }
}

function readReviewExecution(round, paths, partitions) {
  const ids = partitions.reviews.map((partition) => partition.reviewId);
  const manifestPath = executionManifestPath(paths);
  if (!existsSync(manifestPath)) {
    const inputHashes = Object.fromEntries(ids.map((id) => [String(id), inputHashAt(paths, id)]));
    if (Object.values(inputHashes).some((value) => value !== null)) {
      fail("REVIEW_EXECUTION", "review-execution.json is required when mechanical inputs contain inputHash");
    }
    return {
      strategy: "full",
      baseRound: null,
      inputHashes,
      reusedReviewIds: [],
      executedReviewIds: ids,
    };
  }

  const manifest = readJson(manifestPath, "review execution manifest");
  const allowed = new Set(["round", "baseRound", "strategy", "inputHashes", "reusedReviewIds", "pendingReviewIds"]);
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)
    || Object.keys(manifest).some((key) => !allowed.has(key))) {
    fail("REVIEW_EXECUTION", "review-execution.json has unsupported structure");
  }
  if (manifest.round !== round
    || manifest.baseRound !== (round === 1 ? null : round - 1)
    || !["full", "incremental"].includes(manifest.strategy)) {
    fail("REVIEW_EXECUTION", "review-execution.json round, baseRound, or strategy is invalid");
  }
  validateReviewIds(manifest.reusedReviewIds, ids, "reusedReviewIds");
  validateReviewIds(manifest.pendingReviewIds, ids, "pendingReviewIds");
  const combined = [...manifest.reusedReviewIds, ...manifest.pendingReviewIds];
  if (new Set(combined).size !== ids.length || !ids.every((id) => combined.includes(id))) {
    fail("REVIEW_EXECUTION", "reusedReviewIds and pendingReviewIds must partition all reviews");
  }
  if ((manifest.strategy === "full") !== (manifest.reusedReviewIds.length === 0)) {
    fail("REVIEW_EXECUTION", "strategy must be full exactly when no reviews were reused");
  }
  if (!manifest.inputHashes || typeof manifest.inputHashes !== "object" || Array.isArray(manifest.inputHashes)
    || Object.keys(manifest.inputHashes).length !== ids.length
    || !ids.every((id) => Object.hasOwn(manifest.inputHashes, String(id)))) {
    fail("REVIEW_EXECUTION", "inputHashes must contain every configured review ID");
  }
  for (const id of ids) {
    const recorded = manifest.inputHashes[String(id)];
    if (!(recorded === null || validInputHash(recorded))) {
      fail("REVIEW_EXECUTION", `inputHashes.${id} is invalid`);
    }
    if (recorded !== inputHashAt(paths, id)) {
      fail("REVIEW_EXECUTION", `mechanical inputHash changed after reuse preparation for review ${id}`);
    }
  }
  if (manifest.reusedReviewIds.length > 0) {
    const previousPaths = pathsFor(round - 1, paths.projectRoot);
    const previousReport = tryReadJson(previousPaths.roundReportPath) ?? tryReadJson(paths.reportPath);
    if (round === 1
      || !completeEvaluationReport(previousReport, round - 1)
      || !completeResultHashes(previousReport, ids)) {
      fail("REVIEW_EXECUTION", "reused reviews require the immediately previous complete evaluation report");
    }
    for (const id of manifest.reusedReviewIds) {
      const previousHash = inputHashAt(previousPaths, id);
      const currentHash = inputHashAt(paths, id);
      const previousRawPath = reviewPath(previousPaths, id);
      const currentRawPath = reviewPath(paths, id);
      const recordedResultHash = previousReport.reviewExecution.resultHashes[String(id)];
      if (!currentHash || currentHash !== previousHash
        || recordedResultHash !== rawReviewHash(previousRawPath)
        || !validateReviewContract(previousRawPath)
        || !validateReviewContract(currentRawPath)) {
        fail("REVIEW_EXECUTION", `review ${id} is not eligible for reuse`);
      }
      const previousReview = tryReadJson(previousRawPath);
      const currentReview = tryReadJson(currentRawPath);
      if (!previousReview || !currentReview
        || canonicalJson(currentReview) !== canonicalJson({ ...previousReview, round })) {
        fail("REVIEW_EXECUTION", `review ${id} is not an exact previous-round result with only round updated`);
      }
    }
  }
  return {
    strategy: manifest.strategy,
    baseRound: manifest.baseRound,
    inputHashes: manifest.inputHashes,
    reusedReviewIds: manifest.reusedReviewIds,
    executedReviewIds: manifest.pendingReviewIds,
  };
}

function sameStrings(actual, expected) {
  return Array.isArray(actual)
    && actual.length === expected.length
    && new Set(actual).size === actual.length
    && expected.every((value) => actual.includes(value));
}

function requireString(value, label) {
  if (typeof value !== "string" || value.trim() === "") fail("REVIEW_FIELD", `${label} must be a non-empty string`);
}

function requireStrings(value, label) {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    fail("REVIEW_FIELD", `${label} must be an array of strings`);
  }
}

function validateReview(review, partition, round, path) {
  const allowedKeys = new Set([
    "scopeId", "reviewId", "round", "reviewArea", "assignedCheckIds", "scannedRuleIds", "checks", "findings", "unverified",
  ]);
  const extra = Object.keys(review).filter((key) => !allowedKeys.has(key));
  if (extra.length) fail("REVIEW_FIELD", `${path} contains unsupported top-level fields: ${extra.join(",")}`);
  if (review.scopeId !== partition.scopeId || review.reviewId !== partition.reviewId
    || review.round !== round || review.reviewArea !== partition.reviewArea) {
    fail("REVIEW_BINDING", `${path} does not match review ${partition.reviewId} in round ${round}`);
  }
  if (!sameStrings(review.assignedCheckIds, partition.assignedCheckIds)) {
    fail("REVIEW_SCOPE", `${path} assignedCheckIds do not match ${partition.scopeId}`);
  }
  requireStrings(review.scannedRuleIds, `${path} scannedRuleIds`);
  if (new Set(review.scannedRuleIds).size !== review.scannedRuleIds.length) {
    fail("REVIEW_RULES", `${path} scannedRuleIds contain duplicates`);
  }
  if (!Array.isArray(review.unverified) || review.unverified.length !== 0) {
    fail("REVIEW_INCOMPLETE", `${path} contains unverified checks`);
  }
  if (!Array.isArray(review.checks) || !Array.isArray(review.findings)) {
    fail("REVIEW_FIELD", `${path} checks and findings must be arrays`);
  }

  const checkIds = review.checks.map((check) => check.id);
  if (!sameStrings(checkIds, partition.assignedCheckIds)) {
    fail("CHECK_COVERAGE", `${path} checks must cover assignedCheckIds exactly once`);
  }
  for (const check of review.checks) {
    if (typeof check.passed !== "boolean") fail("CHECK_FIELD", `${path} ${check.id} passed must be boolean`);
    requireString(check.details, `${path} ${check.id} details`);
    requireStrings(check.evidenceRefs, `${path} ${check.id} evidenceRefs`);
  }

  const requiredFindingFields = [
    "checkId", "ruleId", "severity", "blocking", "owner", "file", "location", "excerpt", "problem", "evidence",
    "dimension", "repair", "affectedReqs", "authorityRefs", "artifactRefs", "ruleRefs",
  ];
  for (const finding of review.findings) {
    const missing = requiredFindingFields.filter((key) => !(key in finding));
    if (missing.length) fail("FINDING_FIELD", `${path} finding is missing: ${missing.join(",")}`);
    if (!partition.assignedCheckIds.includes(finding.checkId)) {
      fail("FINDING_SCOPE", `${path} finding uses unassigned checkId ${finding.checkId}`);
    }
    if (!partition.assignedCheckIds.includes(finding.ruleId) && !review.scannedRuleIds.includes(finding.ruleId)) {
      fail("FINDING_RULE", `${path} finding uses ruleId that was not checked: ${finding.ruleId}`);
    }
    for (const key of ["checkId", "ruleId", "file", "location", "excerpt", "problem", "evidence", "repair"]) {
      requireString(finding[key], `${path} finding ${key}`);
    }
    for (const key of ["affectedReqs", "authorityRefs", "artifactRefs"]) {
      requireStrings(finding[key], `${path} finding ${key}`);
    }
    const ruleIssues = validateRuleRefs(finding.ruleRefs, { required: finding.ruleId !== finding.checkId });
    if (ruleIssues.length) fail("FINDING_RULE_REFS", `${path}: ${ruleIssues.join("；")}`);
    if (!SEVERITIES.has(finding.severity)) fail("FINDING_SEVERITY", `${path} has invalid severity ${finding.severity}`);
    if (finding.blocking === true && finding.severity !== (/^R[1-3]$/.test(finding.checkId) ? "Critical" : "Error")) {
      fail("FINDING_SEVERITY", `${path} redline failures require Critical; ordinary failures require Error`);
    }
    if (typeof finding.blocking !== "boolean") fail("FINDING_BLOCKING", `${path} finding blocking must be boolean`);
    if (finding.blocking && !OWNERS.has(finding.owner)) fail("FINDING_OWNER", `${path} blocking finding must use owner main or execute`);
    if (!finding.blocking && finding.owner !== null) fail("FINDING_OWNER", `${path} non-blocking finding must use owner null`);
    if (!DIMENSIONS.includes(finding.dimension)) fail("FINDING_DIMENSION", `${path} has invalid dimension ${finding.dimension}`);
    if (!finding.blocking && !["Warning", "Info"].includes(finding.severity)) {
      fail("FINDING_ADVISORY", `${path} non-blocking finding must use Warning or Info`);
    }
  }

  for (const check of review.checks) {
    const related = review.findings.filter((finding) => finding.checkId === check.id);
    if (!check.passed && !related.some((finding) => finding.blocking === true)) {
      fail("FINDING_COVERAGE", `${path} failed check ${check.id} needs a blocking finding`);
    }
    if (check.passed && related.some((finding) => finding.blocking === true)) {
      fail("FINDING_COVERAGE", `${path} passed check ${check.id} has a blocking finding`);
    }
    if (/^R[1-3]$/.test(check.id) && !check.passed
      && !related.some((finding) => finding.blocking === true && finding.severity === "Critical")) {
      fail("FINDING_REDLINE", `${path} failed redline ${check.id} needs a blocking Critical finding`);
    }
  }
  return review;
}

function calculate(partitions, checks, findings) {
  const dimensionScores = Object.fromEntries(DIMENSIONS.map((name) => [name, 100]));
  for (const finding of findings) {
    dimensionScores[finding.dimension] = Math.max(
      0,
      dimensionScores[finding.dimension] - partitions.deductions[finding.severity],
    );
  }
  const score = Number(DIMENSIONS.reduce(
    (sum, name) => sum + dimensionScores[name] * partitions.dimensions[name],
    0,
  ).toFixed(2));
  const redlineFailed = checks.some((check) => /^R[1-3]$/.test(check.id) && !check.passed);
  const grade = redlineFailed ? "F" : score >= 95 ? "A" : score >= 80 ? "B" : score >= 65 ? "C" : "D";
  const passed = score >= 90 && !findings.some((finding) => finding.severity === "Critical");
  return { dimensionScores, score, grade, status: passed ? "passed" : "revision_required" };
}

function prepare(round, projectRoot) {
  const partitions = readJson(PARTITIONS_PATH, "review partitions");
  const paths = pathsFor(round, projectRoot);
  mkdirSync(paths.reviewRoot, { recursive: true });
  return {
    status: "prepared",
    round,
    reviewPaths: partitions.reviews.map((partition) => ({
      reviewId: partition.reviewId,
      scopeId: partition.scopeId,
      resultPath: resolve(paths.reviewRoot, `review-${partition.reviewId}.json`),
    })),
    reportPath: paths.reportPath,
  };
}

function finalize(round, projectRoot) {
  const partitions = readJson(PARTITIONS_PATH, "review partitions");
  const paths = pathsFor(round, projectRoot);
  const reviewExecution = readReviewExecution(round, paths, partitions);
  const rawResultHashes = {};
  const reviews = partitions.reviews.map((partition) => {
    const path = resolve(paths.reviewRoot, `review-${partition.reviewId}.json`);
    if (!validateReviewContract(path)) {
      fail("REVIEW_CONTRACT", `raw review ${partition.reviewId} does not satisfy the current reviewer contract: ${path}`);
    }
    const review = readJson(path, `review ${partition.reviewId}`);
    rawResultHashes[String(partition.reviewId)] = resultHash(review);
    return validateReview(review, partition, round, path);
  });
  const assigned = partitions.reviews.flatMap((partition) => partition.assignedCheckIds);
  if (new Set(assigned).size !== assigned.length) fail("PARTITION_OVERLAP", "review partitions contain duplicate check IDs");

  const checks = reviews.flatMap((review) => review.checks);
  const sourceFindings = reviews.flatMap((review) => review.findings);
  const calculated = calculate(partitions, checks, sourceFindings);
  const byId = new Map(checks.map((check) => [check.id, check]));
  const scanIds = [...new Set([
    ...assigned.filter((id) => id.startsWith("SYS-")),
    ...reviews.flatMap((review) => review.scannedRuleIds),
  ])];
  const findings = sourceFindings.map((finding, index) => ({
    id: `F-${String(index + 1).padStart(3, "0")}`,
    checkId: finding.checkId,
    ruleId: finding.ruleId,
    ruleRefs: finding.ruleRefs,
    severity: finding.severity,
    blocking: finding.blocking,
    owner: finding.owner,
    status: "open",
    file: finding.file,
    location: finding.location,
    excerpt: finding.excerpt,
    problem: finding.problem,
    evidence: finding.evidence,
    dimension: finding.dimension,
    repair: finding.repair,
    affectedReqs: finding.affectedReqs,
    authorityRefs: finding.authorityRefs,
    artifactRefs: finding.artifactRefs,
  }));
  const report = {
    round,
    status: calculated.status,
    score: calculated.score,
    grade: calculated.grade,
    mode: "full",
    reviewExecution: { ...reviewExecution, resultHashes: rawResultHashes },
    scan: { requiredRuleIds: scanIds, completedRuleIds: scanIds },
    redlines: assigned.filter((id) => /^R[1-3]$/.test(id)).sort().map((id) => ({
      id,
      passed: byId.get(id).passed,
      details: byId.get(id).details,
    })),
    dimensions: DIMENSIONS.map((name) => ({
      name,
      weight: partitions.dimensions[name],
      score: calculated.dimensionScores[name],
      deductions: sourceFindings
        .filter((finding) => finding.dimension === name && partitions.deductions[finding.severity] > 0)
        .map((finding) => `${finding.ruleId}: -${partitions.deductions[finding.severity]}`),
    })),
    findings,
  };
  mkdirSync(paths.evaluationRoot, { recursive: true });
  const reportText = `${JSON.stringify(report, null, 2)}\n`;
  writeImmutableReportSnapshot(paths.roundReportPath, report, reportText);
  writeFileSync(paths.reportPath, reportText);
  const revisionCounts = Object.fromEntries([...OWNERS].map((owner) => [
    owner,
    findings.filter((finding) => finding.blocking && finding.owner === owner).length,
  ]));
  return {
    status: "completed",
    reportStatus: report.status,
    round,
    score: report.score,
    grade: report.grade,
    findingCount: findings.length,
    revisionCounts,
    advisoryCount: findings.filter((finding) => !finding.blocking).length,
    reportPath: paths.reportPath,
  };
}

export { calculate, finalize, prepare, reuse };

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH) {
  try {
    const [mode, roundFlag, roundValue] = process.argv.slice(2);
    if (!new Set(["prepare", "reuse", "finalize"]).has(mode) || roundFlag !== "--round" || process.argv.length !== 5) {
      fail("USAGE", "usage: finalize-overall-design-evaluation.mjs <prepare|reuse|finalize> --round <1|2|3|4>");
    }
    const round = parseRound(roundValue);
    const result = mode === "prepare" ? prepare(round) : mode === "reuse" ? reuse(round) : finalize(round);
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (error) {
    const code = error instanceof FinalizeError ? error.code : "INTERNAL_ERROR";
    process.stderr.write(`${JSON.stringify({ status: "invalid", code, message: error.message })}\n`);
    process.exitCode = 1;
  }
}
