#!/usr/bin/env node

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, parse, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEvidenceRegistry, requireEvidenceRefs } from "../../cos-overall-design/scripts/validate-evidence-registry.mjs";
import { stageRootFor } from "../../../scripts/paths.mjs";

const PLAN_HEADERS = ["规划项 ID", "关联 REQ", "写作动作", "权威引用", "正式产物落点", "依赖项", "Evidence ID", "完成条件", "状态"];
const WORK_UNIT_HEADERS = ["工作单元 ID", "规划项 ID", "关联 REQ", "写作范围", "写入位置", "权威引用", "Evidence ID", "完成条件"];
const REVISION_HEADERS = ["Revision ID", "Owner", "关联 REQ", "直接影响规划项", "传递失效规划项", "证据", "问题", "建议动作"];
const REQUIRED_MARKDOWN = [
  "index.md",
  "ch02-系统总体架构.md",
  "ch03-硬件方案.md",
  "ch04-系统工作原理.md",
  "ch05-模块设计说明.md",
  "ch06-系统DFX特性设计.md",
  "ch07-对软件总体架构的影响.md",
];
const OPENAPI_RE = /\b[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*-openapi\.ya?ml\b/gi;

class PlanError extends Error {
  constructor(code, message, issues = [{ code, message }]) {
    super(message);
    this.code = code;
    this.issues = issues;
  }
}

function fail(code, message) {
  throw new PlanError(code, message);
}

function report(issues, code, message) {
  if (!issues.some((issue) => issue.code === code && issue.message === message)) issues.push({ code, message });
}

function failReported(issues) {
  if (issues.length === 0) return;
  const [first] = issues;
  throw new PlanError(first.code, issues.map((issue) => `${issue.code}: ${issue.message}`).join("；"), issues);
}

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

function cells(line) {
  const trimmed = line.trim();
  const result = [];
  let current = "";
  for (let index = 1; index < trimmed.length - 1; index += 1) {
    const char = trimmed[index];
    if (char === "\\" && trimmed[index + 1] === "|") {
      current += "|";
      index += 1;
    } else if (char === "|") {
      result.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}

function list(value) {
  const normalized = value.trim();
  if (!normalized || normalized === "-" || normalized === "[]") return [];
  return normalized.replace(/^\[|\]$/g, "").split(/[,，、]/)
    .map((item) => item.trim().replace(/^`|`$/g, "")).filter(Boolean);
}

function parseTable(markdown, headers, code) {
  const lines = markdown.split(/\r?\n/);
  const headerIndex = lines.findIndex((line) => line.trimStart().startsWith("|")
    && JSON.stringify(cells(line)) === JSON.stringify(headers));
  if (headerIndex < 0) fail(code, `缺少固定表头：${headers.join(" | ")}`);
  if (!/^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/.test(lines[headerIndex + 1] ?? "")) fail(code, "表格缺少分隔行");
  const rows = [];
  for (let index = headerIndex + 2; index < lines.length && lines[index].trimStart().startsWith("|"); index += 1) {
    const row = cells(lines[index]);
    if (row.length !== headers.length) fail(code, `第 ${index + 1} 行必须包含 ${headers.length} 列`);
    rows.push(row);
  }
  return rows;
}

function parsePlanItems(markdown, issues) {
  const items = parseTable(markdown, PLAN_HEADERS, "PLAN_TABLE").map((row) => ({
    id: row[0],
    reqs: list(row[1]),
    action: row[2],
    authorityRefs: row[3],
    targets: row[4],
    dependencies: list(row[5]),
    evidenceIds: list(row[6]),
    conditions: row[7],
    status: row[8],
  }));
  if (items.length === 0) fail("PLAN_ITEMS", "Plan 必须包含至少一个规划项");
  const ids = items.map((item) => item.id);
  if (new Set(ids).size !== ids.length || ids.some((id) => !/^P-\d+$/.test(id))) report(issues, "PLAN_ITEMS", "规划项 ID 必须是唯一的 P-NNN");
  for (const item of items) {
    if (item.reqs.length === 0 || ![item.action, item.authorityRefs, item.targets, item.conditions, item.status].every(Boolean)) report(issues, "PLAN_ITEMS", `${item.id} 存在空的必填字段`);
    if (item.evidenceIds.some((id) => !/^EV-\d{3}$/.test(id))) report(issues, "EVIDENCE_ID", `${item.id} 的 Evidence ID 列只能填写 EV-NNN 或 -`);
    if (!(item.status === "valid" || item.status === "blocked_by_revision" || /^invalidated_by P-\d+$/.test(item.status))) report(issues, "PLAN_ITEM_STATUS", `${item.id} 状态非法：${item.status}`);
    if (new Set(item.dependencies).size !== item.dependencies.length) report(issues, "DEPENDENCY", `${item.id} 重复声明依赖`);
    for (const dependency of item.dependencies) if (!ids.includes(dependency) || dependency === item.id) report(issues, "DEPENDENCY", `${item.id} 包含非法依赖：${dependency}`);
  }
  return items;
}

function parseWorkUnits(markdown, items, issues) {
  const units = parseTable(markdown, WORK_UNIT_HEADERS, "WORK_UNIT_TABLE").map((row) => ({
    id: row[0],
    pointId: row[1],
    reqs: list(row[2]),
    scope: row[3],
    targetAnchors: list(row[4]),
    authorityRefs: row[5],
    evidenceIds: list(row[6]),
    conditions: row[7],
  }));
  if (units.length === 0) fail("WORK_UNITS", "Plan 必须包含至少一个工作单元");
  const unitIds = units.map((unit) => unit.id);
  if (new Set(unitIds).size !== unitIds.length || unitIds.some((id) => !/^WU-\d{3}$/.test(id))) report(issues, "WORK_UNITS", "工作单元 ID 必须是唯一的 WU-NNN");
  const itemById = new Map(items.map((item) => [item.id, item]));
  for (const unit of units) {
    const parent = itemById.get(unit.pointId);
    if (!parent) {
      report(issues, "WORK_UNITS", `${unit.id} 引用了不存在的规划项：${unit.pointId}`);
      continue;
    }
    if (unit.reqs.length === 0 || unit.reqs.length > 20 || unit.targetAnchors.length === 0
      || ![unit.scope, unit.authorityRefs, unit.conditions].every(Boolean)) {
      report(issues, "WORK_UNITS", `${unit.id} 必须包含 1～20 条 REQ、写作范围、写入位置、权威引用和完成条件`);
    }
    for (const req of unit.reqs) if (!parent.reqs.includes(req)) report(issues, "WORK_UNIT_COVERAGE", `${unit.id} 引用了所属 ${unit.pointId} 之外的 ${req}`);
    for (const id of unit.evidenceIds) {
      if (!/^EV-\d{3}$/.test(id)) report(issues, "EVIDENCE_ID", `${unit.id} 的 Evidence ID 列只能填写 EV-NNN 或 -`);
      if (!parent.evidenceIds.includes(id)) report(issues, "WORK_UNIT_COVERAGE", `${unit.id} 引用了所属 ${unit.pointId} 之外的 ${id}`);
    }
  }
  for (const item of items) {
    item.workUnits = units.filter((unit) => unit.pointId === item.id);
    if (item.workUnits.length === 0) report(issues, "WORK_UNIT_COVERAGE", `${item.id} 没有工作单元`);
    const unitReqs = new Set(item.workUnits.flatMap((unit) => unit.reqs));
    for (const req of item.reqs) if (!unitReqs.has(req)) report(issues, "WORK_UNIT_COVERAGE", `${item.id} 的工作单元未覆盖 ${req}`);
    const unitEvidence = new Set(item.workUnits.flatMap((unit) => unit.evidenceIds));
    for (const id of item.evidenceIds) if (!unitEvidence.has(id)) report(issues, "WORK_UNIT_COVERAGE", `${item.id} 的工作单元未覆盖 ${id}`);
  }
  return units;
}

function briefReqIds(markdown) {
  const start = markdown.indexOf("## 1. REQ 与 TRD 承接基线");
  const end = markdown.indexOf("## 2. 设计决策门确认", start + 1);
  if (start < 0 || end < 0) return [];
  const rows = parseTable(
    markdown.slice(start, end),
    ["REQ ID", "需求设计义务", "TRD 处置方式", "TRD 结论摘要", "TRD 精确落点"],
    "REQ_COVERAGE",
  );
  const ids = rows.map((row) => row[0]);
  for (const id of ids) if (!/^REQ-\d+$/.test(id)) fail("REQ_COVERAGE", `Brief §1 包含非法 REQ ID：${id}`);
  return [...new Set(ids)];
}

function dependencyWaves(items, issues) {
  const completed = new Set();
  const waves = [];
  while (completed.size < items.length) {
    const ready = items.filter((item) => !completed.has(item.id) && item.dependencies.every((id) => completed.has(id)));
    if (ready.length === 0) {
      report(issues, "DEPENDENCY_CYCLE", "规划项依赖存在循环");
      break;
    }
    waves.push(ready.map((item) => item.id));
    ready.forEach((item) => completed.add(item.id));
  }
  return waves;
}

function validateFileOwnership(items, openapiFile, issues) {
  const formalFiles = [...REQUIRED_MARKDOWN, openapiFile];
  const ownerByFile = new Map();
  for (const item of items) {
    const target = item.targets.toLocaleLowerCase("zh-CN");
    const ownedFiles = formalFiles.filter((file) => target.includes(file.toLocaleLowerCase("zh-CN")));
    if (ownedFiles.length !== 1) {
      report(issues, "FILE_OWNERSHIP", `${item.id} 必须且只能拥有一个正式文件，实际识别到：${ownedFiles.join(", ") || "无"}`);
      continue;
    }
    const [ownedFile] = ownedFiles;
    if (ownerByFile.has(ownedFile)) {
      report(issues, "FILE_OWNERSHIP", `${ownedFile} 同时由 ${ownerByFile.get(ownedFile)} 和 ${item.id} 拥有`);
      continue;
    }
    ownerByFile.set(ownedFile, item.id);
    item.ownedFile = ownedFile;
  }
  for (const file of formalFiles) {
    if (!ownerByFile.has(file)) report(issues, "FILE_OWNERSHIP", `${file} 没有唯一规划项 Owner`);
  }
  const indexOwner = items.find((item) => item.ownedFile === "index.md");
  if (!indexOwner) return ownerByFile;
  const unexpectedDependencies = items.filter((item) => item.id !== indexOwner.id && item.dependencies.length > 0);
  if (unexpectedDependencies.length) {
    report(issues, "DEPENDENCY_SCOPE", `除 index 外的规划项不得声明依赖：${unexpectedDependencies.map((item) => item.id).join(", ")}`);
  }
  const requiredDependencies = items.filter((item) => item.id !== indexOwner.id).map((item) => item.id);
  const missingDependencies = requiredDependencies.filter((id) => !indexOwner.dependencies.includes(id));
  if (missingDependencies.length) {
    report(issues, "INDEX_DEPENDENCY", `${indexOwner.id} 必须直接依赖其他全部规划项，缺少：${missingDependencies.join(", ")}`);
  }
  return ownerByFile;
}

function validateWorkUnitTargets(workUnits, items, issues) {
  const itemById = new Map(items.map((item) => [item.id, item]));
  for (const unit of workUnits) {
    const ownedFile = itemById.get(unit.pointId)?.ownedFile;
    for (const anchor of unit.targetAnchors) {
      const marker = anchor.indexOf("#");
      const targetFile = marker > 0 ? anchor.slice(0, marker).trim() : "";
      const targetLocation = marker >= 0 ? anchor.slice(marker + 1).trim() : "";
      if (!ownedFile || marker !== anchor.lastIndexOf("#")
        || targetFile.toLocaleLowerCase("zh-CN") !== ownedFile.toLocaleLowerCase("zh-CN") || !targetLocation) {
        report(issues, "WORK_UNIT_TARGET", `${unit.id} 的写入位置必须使用 ${ownedFile ?? "<当前正式文件名>"}#<精确位置>：${anchor}`);
      }
    }
  }
}

function validateTestAnchors(workUnits, items, requiredReqs, issues) {
  const itemById = new Map(items.map((item) => [item.id, item]));
  const coveredReqs = new Set();
  for (const unit of workUnits) {
    const anchors = [...unit.conditions.matchAll(/测试锚点\s*[:：]\s*([^；;\n]+)/g)]
      .map((match) => match[1].trim().replace(/^`|`$/g, ""));
    if (anchors.length === 0) continue;
    const ownedFile = itemById.get(unit.pointId)?.ownedFile;
    for (const anchor of anchors) {
      const marker = anchor.indexOf("#");
      if (!ownedFile || marker <= 0 || marker === anchor.length - 1
        || !anchor.slice(0, marker).toLocaleLowerCase("zh-CN").includes(ownedFile.toLocaleLowerCase("zh-CN"))) {
        report(issues, "TEST_ANCHOR", `${unit.id} 的测试锚点必须定位到所属 ${unit.pointId} 独占的 ${ownedFile ?? "正式文件"}：${anchor}`);
      }
    }
    unit.reqs.forEach((req) => coveredReqs.add(req));
  }
  const missing = requiredReqs.filter((req) => !coveredReqs.has(req));
  if (missing.length) report(issues, "TEST_COVERAGE", `以下 REQ 缺少工作单元测试锚点：${missing.join(",")}`);
}

function parseRevisionItems(markdown) {
  if (!/^##[ \t]+Revision Items[ \t]*$/mi.test(markdown)) return [];
  const revisionItems = parseTable(markdown, REVISION_HEADERS, "REVISION_ITEMS").map((row) => ({
    id: row[0],
    owner: row[1],
    reqs: list(row[2]),
    direct: list(row[3]),
    transitive: list(row[4]),
    evidence: row[5],
    problem: row[6],
    recommendation: row[7],
  }));
  const ids = revisionItems.map((item) => item.id);
  if (new Set(ids).size !== ids.length || ids.some((id) => !/^RI-\d+$/.test(id))) fail("REVISION_ITEMS", "Revision ID 必须是唯一的 RI-NNN");
  for (const item of revisionItems) {
    if (item.owner !== "main" || item.reqs.length === 0 || item.direct.length === 0
      || ![item.evidence, item.problem, item.recommendation].every(Boolean)) fail("REVISION_ITEMS", `${item.id} 缺少必填字段或 Owner 不是 main`);
  }
  return revisionItems;
}

function validateRevisionStates(items, revisionItems, status, issues) {
  const ids = new Set(items.map((item) => item.id));
  const retained = items.filter((item) => item.status === "valid").map((item) => item.id);
  const invalidated = items.filter((item) => item.status === "blocked_by_revision").map((item) => item.id);
  const transitive = items.filter((item) => /^invalidated_by P-\d+$/.test(item.status)).map((item) => item.id);

  for (const item of items) if (transitive.includes(item.id)) {
      const parent = item.status.match(/^invalidated_by (P-\d+)$/)?.[1];
      if (!parent || !ids.has(parent) || !item.dependencies.includes(parent)) report(issues, "PLAN_ITEM_STATUS", `${item.id} 必须用 invalidated_by P-NNN 指向自己的直接依赖`);
  }

  const revisionDirect = new Set(revisionItems.flatMap((item) => item.direct));
  const revisionTransitive = new Set(revisionItems.flatMap((item) => item.transitive));
  for (const id of revisionDirect) if (!invalidated.includes(id)) report(issues, "REVISION_ITEMS", `修订项直接影响的 ${id} 未标记 blocked_by_revision`);
  for (const id of revisionTransitive) if (!transitive.includes(id)) report(issues, "REVISION_ITEMS", `修订项传递影响的 ${id} 未标记 invalidated_by P-NNN`);
  for (const id of invalidated) if (!revisionDirect.has(id)) report(issues, "REVISION_ITEMS", `直接失效项 ${id} 没有对应修订项`);
  for (const id of transitive) if (!revisionTransitive.has(id)) report(issues, "REVISION_ITEMS", `传递失效项 ${id} 没有对应修订项映射`);

  if (status === "valid" && (invalidated.length || transitive.length || revisionItems.length || retained.length !== items.length)) report(issues, "PLAN_STATUS", "valid Plan 的全部规划项必须 valid，且不得包含 Revision Items");
  if (status === "revision_required" && (invalidated.length === 0 || revisionItems.length === 0)) report(issues, "PLAN_STATUS", "revision_required Plan 必须包含直接失效项和至少一个 Revision Item");
  return { retained, invalidated, transitive };
}

export function selfcheckOverallDesignPlan(planPath, cwd = process.cwd(), {
  includePlanItems = false,
  briefPath,
  evidencePath,
} = {}) {
  const issues = [];
  const projectRoot = findProjectRoot(cwd);
  if (!projectRoot) fail("PROJECT_ROOT", "无法定位包含 .cospowers 的项目根目录");
  const stageRoot = stageRootFor(projectRoot);
  const resolvedPlan = resolve(planPath ?? join(stageRoot, "internal", "overall-design-plan.md"));
  const expectedPlan = resolve(stageRoot, "internal", "overall-design-plan.md");
  if (resolvedPlan !== expectedPlan) fail("PLAN_PATH", `Plan 必须写入固定路径：${expectedPlan}`);
  if (!existsSync(resolvedPlan) || !statSync(resolvedPlan).isFile()) fail("PLAN_PATH", `Plan 不可读：${resolvedPlan}`);
  const plan = readFileSync(resolvedPlan, "utf8");
  const status = plan.match(/^status:\s*(\S+)\s*$/m)?.[1];
  if (!new Set(["revision_required", "valid"]).has(status)) fail("PLAN_STATUS", "Plan status 必须是 revision_required 或 valid");
  if (/\bQ-\d+\b|Plan 补充设计决定|needs_user_decision|awaiting_user_decision|pendingItemIds|retainedItemIds|invalidatedItemIds|transitiveInvalidatedItemIds/.test(plan)) {
    fail("OBSOLETE_DECISION_CONTRACT", "Plan 不得保留旧的用户决策或规划项分区合同");
  }
  if (/^##[ \t]+(?:章节蓝图|OpenAPI[ \t]*计划|OpenAPI[ \t]*摘要|REQ[^\r\n]*覆盖矩阵|closed[ \t]*证据|Closed[ \t]*Evidence|覆盖自检)[ \t]*$/mi.test(plan)) {
    fail("REDUNDANT_PLAN_SECTION", "Plan 只能保存执行规划表和 Revision Items，不得复制章节蓝图、OpenAPI 摘要、覆盖矩阵或 closed evidence");
  }

  const resolvedBrief = briefPath ? resolve(projectRoot, briefPath) : null;
  const resolvedEvidence = evidencePath ? resolve(projectRoot, evidencePath) : null;
  if (!resolvedBrief || !existsSync(resolvedBrief) || !statSync(resolvedBrief).isFile()) fail("PLAN_INPUT", `必须显式提供可读 Design Brief：${resolvedBrief ?? "<missing>"}`);
  if (!resolvedEvidence || !existsSync(resolvedEvidence) || !statSync(resolvedEvidence).isFile()) fail("PLAN_INPUT", `必须显式提供可读 Evidence Registry：${resolvedEvidence ?? "<missing>"}`);
  const brief = readFileSync(resolvedBrief, "utf8");
  if (!/^review_status:\s*confirmed\s*$/m.test(brief)) fail("BRIEF_STATUS", "Design Brief 未 confirmed");
  if (/\bTR[12]\b|[\\/](?:1-user-requirements|2-system-requirements)[\\/]/i.test(plan)) fail("UPSTREAM_LEAK", "Plan 不得记录或引用上游阶段及原始材料");

  const items = parsePlanItems(plan, issues);
  const workUnits = parseWorkUnits(plan, items, issues);
  const revisionItems = parseRevisionItems(plan);
  const itemStates = validateRevisionStates(items, revisionItems, status, issues);

  const requiredReqs = briefReqIds(brief);
  if (requiredReqs.length === 0) fail("REQ_COVERAGE", "Design Brief §1 没有可计算的 REQ");
  const plannedReqs = new Set(items.flatMap((item) => item.reqs));
  for (const req of requiredReqs) if (!plannedReqs.has(req)) report(issues, "REQ_COVERAGE", `Plan 规划项未覆盖 ${req}`);
  for (const req of plannedReqs) if (!requiredReqs.includes(req)) report(issues, "REQ_COVERAGE", `Plan 规划项引用了 Brief §1 之外的 ${req}`);

  const evidenceReport = loadEvidenceRegistry(resolvedEvidence, projectRoot);
  for (const issue of evidenceReport.issues) report(issues, "EVIDENCE_REGISTRY", `${issue.code}: ${issue.message}`);
  const evidenceIssues = requireEvidenceRefs(evidenceReport, items.flatMap((item) => item.evidenceIds));
  for (const issue of evidenceIssues) report(issues, "EVIDENCE_REGISTRY", `${issue.code}: ${issue.message}`);

  const covered = new Set();
  for (const item of items) {
    for (const token of item.targets.match(/[A-Za-z0-9][A-Za-z0-9._-]*\.ya?ml\b/gi) ?? []) covered.add(token);
    for (const token of item.targets.match(/ch0[2-7]-[^\s、|，,;`/\\]+\.md\b/g) ?? []) covered.add(token);
    if (/\bindex\.md\b/.test(item.targets)) covered.add("index.md");
  }
  for (const file of REQUIRED_MARKDOWN) if (!covered.has(file)) report(issues, "OUTPUT_COVERAGE", `Plan 未覆盖 ${file}`);
  const openapiFiles = [...new Set(plan.match(OPENAPI_RE) ?? [])];
  if (openapiFiles.length !== 1) report(issues, "OPENAPI_COVERAGE", `Plan 必须规划且仅规划一个 *-openapi.yaml，实际 ${openapiFiles.length} 个`);
  validateFileOwnership(items, openapiFiles[0] ?? "<missing-openapi>.yaml", issues);
  validateWorkUnitTargets(workUnits, items, issues);
  const waves = dependencyWaves(items, issues);
  const targetText = items.map((item) => item.targets).join("\n");
  const openapiItem = items.find((item) => item.ownedFile === openapiFiles[0]);
  const openapiPlanText = `${openapiItem?.action ?? ""}\n${openapiItem?.targets ?? ""}\n${openapiItem?.conditions ?? ""}`;
  const hasPathLocator = /#?\/paths\//i.test(openapiPlanText)
    || (/(?:\bpaths?\b|端点)/i.test(openapiPlanText) && /\/[A-Za-z0-9._~{}:-]+(?:\/[A-Za-z0-9._~{}:-]+)*/.test(openapiPlanText));
  const hasSchemaLocator = /#?\/components\/schemas\//i.test(openapiPlanText)
    || /components[./]schemas/i.test(openapiPlanText)
    || /schemas?/i.test(openapiPlanText);
  if (!hasPathLocator || !hasSchemaLocator) {
    report(issues, "OPENAPI_PLAN", "OpenAPI 规划项必须明确实际 path 与 schema 写作对象，不得只写独立摘要");
  }
  for (const [en, zh] of [["x-sf-field-constraints", "字段约束"], ["x-sf-api-dependencies", "接口依赖"], ["x-sf-data-mapping", "数据映射"]]) {
    if (!(targetText.includes(en) || targetText.includes(zh))) report(issues, "OPENAPI_PLAN", `规划项目标缺语义扩展落点：${en}`);
  }
  validateTestAnchors(workUnits, items, requiredReqs, issues);
  failReported(issues);

  return {
    status: "valid",
    checkpointStatus: status,
    planPath: resolvedPlan,
    stageRoot,
    briefPath: resolvedBrief,
    evidencePath: resolvedEvidence,
    itemCount: items.length,
    waves,
    ...(includePlanItems ? {
      planItems: items.map((item) => ({
        id: item.id,
        reqs: item.reqs,
        action: item.action,
        authorityRefs: item.authorityRefs,
        targets: item.targets,
        ownedFile: item.ownedFile,
        dependencies: item.dependencies,
        evidenceIds: item.evidenceIds,
        conditions: item.conditions,
        workUnits: item.workUnits.map((unit) => ({
          id: unit.id,
          reqs: unit.reqs,
          scope: unit.scope,
          targetAnchors: unit.targetAnchors,
          authorityRefs: unit.authorityRefs,
          evidenceIds: unit.evidenceIds,
          conditions: unit.conditions,
        })),
      })),
    } : {}),
    openapiFile: openapiFiles[0],
    validItemIds: itemStates.retained,
    blockedItemIds: itemStates.invalidated,
    dependencyBlockedItemIds: itemStates.transitive,
    revisionItemIds: revisionItems.map((item) => item.id),
    evidenceIds: [...new Set(items.flatMap((item) => item.evidenceIds))],
    workUnitCount: workUnits.length,
  };
}

export function readOverallDesignPlanForExecution(planPath, cwd = process.cwd()) {
  const issues = [];
  const projectRoot = findProjectRoot(cwd);
  if (!projectRoot) fail("PROJECT_ROOT", "无法定位包含 .cospowers 的项目根目录");
  const resolvedPlan = resolve(planPath);
  const expectedPlan = resolve(stageRootFor(projectRoot), "internal", "overall-design-plan.md");
  if (resolvedPlan !== expectedPlan) fail("PLAN_PATH", `Plan 必须位于固定路径：${expectedPlan}`);
  if (!existsSync(resolvedPlan) || !statSync(resolvedPlan).isFile()) fail("PLAN_PATH", `Plan 不可读：${resolvedPlan}`);
  const plan = readFileSync(resolvedPlan, "utf8");
  const status = plan.match(/^status:\s*(\S+)\s*$/m)?.[1];
  if (status !== "valid") fail("PLAN_STATUS", "Execute 只能读取已经由 Plan 自检通过的 valid Plan");
  const items = parsePlanItems(plan, issues);
  const workUnits = parseWorkUnits(plan, items, issues);
  const revisionItems = parseRevisionItems(plan);
  const itemStates = validateRevisionStates(items, revisionItems, status, issues);
  const openapiFiles = [...new Set(plan.match(OPENAPI_RE) ?? [])];
  if (openapiFiles.length !== 1) fail("OPENAPI_COVERAGE", `valid Plan 必须包含唯一 *-openapi.yaml，实际 ${openapiFiles.length} 个`);
  validateFileOwnership(items, openapiFiles[0], issues);
  const waves = dependencyWaves(items, issues);
  failReported(issues);
  return {
    planPath: resolvedPlan,
    planItems: items,
    waves,
    openapiFile: openapiFiles[0],
    validItemIds: itemStates.retained,
    workUnitCount: workUnits.length,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.stdout.write(`${JSON.stringify(selfcheckOverallDesignPlan(valueAfter("--plan"), process.cwd(), {
      briefPath: valueAfter("--brief"),
      evidencePath: valueAfter("--registry"),
    }))}\n`);
  } catch (error) {
    const code = error instanceof PlanError ? error.code : "INTERNAL_ERROR";
    const issues = error instanceof PlanError ? error.issues : [{ code, message: error.message }];
    process.stderr.write(`${JSON.stringify({ status: "invalid", code, message: error.message, issueCount: issues.length, issues })}\n`);
    process.exitCode = 1;
  }
}
