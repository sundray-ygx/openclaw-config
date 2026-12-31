#!/usr/bin/env node

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stageRootFor } from "../../../scripts/paths.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const SCRIPT_DIR = dirname(SCRIPT_PATH);
const PARTITIONS_PATH = resolve(SCRIPT_DIR, "../references/review-partitions.json");
const CONTRACT_PATHS = [
  resolve(SCRIPT_DIR, "../SKILL.md"),
  PARTITIONS_PATH,
  resolve(SCRIPT_DIR, "manage-check-results.mjs"),
  resolve(SCRIPT_DIR, "validate-review-contract.mjs"),
  resolve(SCRIPT_DIR, "rule-refs.mjs"),
];

const RESPONSIBILITIES = {
  "SYS-ARCH-01": "按 2.0 原版检查架构差距是否使用当前值与目标值定量说明。",
  "SYS-PERFTEST-01": "按 2.0 原版检查性能测试场景、数据量、持续时间和通过标准。",
  "SYS-CAPACITY-01": "按 2.0 原版检查并发、数据量、堆积上限和超限行为。",
  "SYS-CONSISTENCY-01": "按 2.0 原版检查跨模块或跨服务数据一致性模式、边界和时间窗口。",
  "SYS-DR-01": "按 2.0 原版检查 RTO/RPO、恢复步骤、数据校验和演练频率。",
  "SYS-UPGRADE-01": "按 2.0 原版检查数据迁移、API 兼容和灰度升级。",
  "SYS-CRITICALPAT-01": "按 2.0 原版检查关键业务路径是否具有量化响应时间目标。",
  "SYS-RESILIENCE-01": "按 2.0 原版检查限流阈值、熔断条件、降级策略和配置方式。",
  "SYS-INTEGRATION-01": "按 2.0 原版检查外部集成的数据边界、权限隔离和加密传输。",
  "SYS-DEBUGGABILITY-01": "按 2.0 原版检查复杂链路的独立验证、增量验证和 TraceID 透传。",
  "SYS-MONITORING-01": "按 2.0 原版检查业务监控指标、采集方式和告警阈值。",
  "SYS-COVERAGE-01": "按 2.0 原版检查功能模块、场景和边界条件的设计覆盖。",
  R1: "按 2.0 原版检查总体设计必需章节完整性。",
  R2: "按 2.0 原版检查可靠性章节的故障容错、资源使用和业务流程可靠性。",
  R3: "按 2.0 原版检查安全章节的安全基线、威胁建模和数据保护。",
};

class ReviewPreparationError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function fail(code, message) {
  throw new ReviewPreparationError(code, message);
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
    if (existsSync(join(current, ".cospowers"))) return current;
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

function readableFile(path) {
  return existsSync(path) && statSync(path).isFile();
}

function readableDirectory(path) {
  return existsSync(path) && statSync(path).isDirectory();
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function hashFiles(paths) {
  const entries = [...new Set(paths.map((path) => resolve(path)))].sort().map((path) => ({
    path,
    digest: readableFile(path) ? sha256(readFileSync(path)) : "missing",
  }));
  return `sha256:${sha256(JSON.stringify(entries))}`;
}

function markdownFiles(directory) {
  if (!readableDirectory(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name.toLowerCase().endsWith(".md"))
    .sort((a, b) => a.localeCompare(b, "zh-CN"))
    .map((name) => join(directory, name));
}

function openapiFiles(outputDir) {
  if (!readableDirectory(outputDir)) return [];
  return readdirSync(outputDir)
    .filter((name) => /-openapi\.ya?ml$/i.test(name))
    .sort()
    .map((name) => join(outputDir, name));
}

function location(path) {
  return {
    path: resolve(path),
    sectionHints: [],
    candidateLines: [],
    status: readableFile(path) ? "available" : "missing",
  };
}

function uniqueLocations(paths) {
  return [...new Set(paths.map((path) => resolve(path)))].map(location);
}

function ruleFilesForReview(reviewId, projectRoot) {
  const root = join(projectRoot, ".cospowers", "rules", "3-overall-design");
  const design = join(root, "rules", "design-review");
  const dfx = join(root, "rules", "dfx");
  const business = join(root, "rules", "business");
  const map = {
    1: [join(design, "design-03-overall-design-checklist.md"), join(design, "模块设计规范.md")],
    2: [join(business, "OpenAPI文档规范.md"), join(business, "API开发规范.md"), join(business, "错误码规范.md")],
    3: [join(dfx, "性能.md"), join(design, "design-03-overall-design-checklist.md")],
    4: [join(design, "design-06-never-again-principles-checklist.md"), join(design, "design-03-overall-design-checklist.md")],
    5: [join(design, "design-03-overall-design-checklist.md"), join(design, "design-06-never-again-principles-checklist.md")],
    6: [join(dfx, "安全.md"), join(design, "design-03-overall-design-checklist.md")],
    7: [join(design, "design-05-i18n-design-checklist.md"), join(design, "design-03-overall-design-checklist.md")],
    8: [
      join(design, "design-01-doc-writing-standards-checklist.md"),
      join(design, "design-02-tech-requirements-design-checklist.md"),
      join(design, "design-03-overall-design-checklist.md"),
    ],
  };
  return map[reviewId] ?? [];
}

function artifactFilesForReview(reviewId, outputDir, trdDir) {
  const trd = markdownFiles(trdDir);
  const openapi = openapiFiles(outputDir);
  const index = join(outputDir, "index.md");
  const ch02 = join(outputDir, "ch02-系统总体架构.md");
  const ch03 = join(outputDir, "ch03-硬件方案.md");
  const ch04 = join(outputDir, "ch04-系统工作原理.md");
  const ch05 = join(outputDir, "ch05-模块设计说明.md");
  const ch06 = join(outputDir, "ch06-系统DFX特性设计.md");
  const ch07 = join(outputDir, "ch07-对软件总体架构的影响.md");
  const all = [...trd, index, ch02, ch03, ch04, ch05, ch06, ch07, ...openapi];
  const map = {
    1: [...trd, ch02, ch04, ch05, ch07],
    2: [ch02, ch05, ...openapi],
    3: [ch04, ch05, ch06],
    4: [ch06],
    5: [ch04, ch06],
    6: [ch04, ch05, ch06, ...openapi],
    7: [...trd, index, ch07],
    8: all,
  };
  return map[reviewId] ?? all;
}

function buildReview(partition, round, projectRoot, outputDir, trdDir) {
  const rules = ruleFilesForReview(partition.reviewId, projectRoot);
  const artifacts = artifactFilesForReview(partition.reviewId, outputDir, trdDir);
  const tasks = partition.assignedCheckIds.map((checkId, index) => ({
    groupId: partition.scopeId,
    unitId: checkId,
    checkId,
    taskKind: "check",
    responsibility: RESPONSIBILITIES[checkId],
    ruleRefs: index === 0 ? uniqueLocations(rules) : [],
    authorityRefs: [],
    artifactRefs: uniqueLocations(artifacts),
  }));
  const inputHash = hashFiles([...rules, ...artifacts, ...CONTRACT_PATHS]);
  return {
    scopeId: partition.scopeId,
    reviewId: partition.reviewId,
    round,
    reviewArea: partition.reviewArea,
    assignedCheckIds: partition.assignedCheckIds,
    inputHash,
    readmap: {
      rulePaths: rules.map((path) => resolve(path)),
      artifactPaths: artifacts.map((path) => resolve(path)),
      checkTasks: tasks,
      reviewGroups: [{ groupId: partition.scopeId, unitIds: tasks.map((task) => task.unitId) }],
    },
  };
}

function prepare({ round, trdPath, outputDir, projectRoot }) {
  if (!readableFile(trdPath)) fail("TRD_PATH", `TRD 不可读：${trdPath}`);
  if (!readableDirectory(outputDir)) fail("OUTPUT_PATH", `总体设计输出目录不可读：${outputDir}`);
  const partitions = readJson(PARTITIONS_PATH, "评审分区");
  if (!Array.isArray(partitions.reviews) || partitions.reviews.length !== 8) fail("PARTITIONS", "评审分区必须固定为 8 个");
  const stageRoot = stageRootFor(projectRoot);
  const evaluationRoot = join(stageRoot, "internal", "evaluation", `round-${round}`);
  mkdirSync(evaluationRoot, { recursive: true });
  const trdDir = dirname(trdPath);
  const results = partitions.reviews.map((partition) => buildReview(partition, round, projectRoot, outputDir, trdDir));
  for (const review of results) {
    writeFileSync(join(evaluationRoot, `mechanical-${review.reviewId}.json`), `${JSON.stringify(review, null, 2)}\n`);
  }
  return {
    status: "prepared",
    round,
    results: results.map((review) => ({
      reviewId: review.reviewId,
      scopeId: review.scopeId,
      inputHash: review.inputHash,
      checkCount: review.assignedCheckIds.length,
    })),
  };
}

function main() {
  const round = parseRound(valueAfter("--round"));
  const projectRoot = findProjectRoot();
  const trdValue = valueAfter("--trd");
  const outputValue = valueAfter("--output");
  if (!trdValue || !outputValue) fail("USAGE", "用法：mechanical-review.mjs --round <1|2|3|4> --trd <TRD路径> --output <总体设计输出目录>");
  const trdPath = resolve(projectRoot, trdValue);
  const outputDir = resolve(projectRoot, outputValue);
  process.stdout.write(`${JSON.stringify(prepare({ round, trdPath, outputDir, projectRoot }))}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH) {
  try {
    main();
  } catch (error) {
    const code = error instanceof ReviewPreparationError ? error.code : "INTERNAL_ERROR";
    process.stderr.write(`${JSON.stringify({ status: "invalid", code, message: error.message })}\n`);
    process.exitCode = 1;
  }
}

export { prepare };
