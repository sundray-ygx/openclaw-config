#!/usr/bin/env node

import { existsSync, readFileSync } from "node:fs";
import { resolveStageProductRoot } from "../../../scripts/paths.mjs";
import { dirname, isAbsolute, join, parse, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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

function resolveRef(rootSchema, reference) {
  if (!reference.startsWith("#/")) throw new Error(`仅支持本地 schema 引用：${reference}`);
  return reference.slice(2).split("/").reduce((value, key) => value?.[key.replace(/~1/g, "/").replace(/~0/g, "~")], rootSchema);
}

function validateSchema(value, schema, rootSchema, path, issues) {
  if (!schema || typeof schema !== "object") return;
  if (schema.$ref) validateSchema(value, resolveRef(rootSchema, schema.$ref), rootSchema, path, issues);
  for (const part of schema.allOf ?? []) validateSchema(value, part, rootSchema, path, issues);

  if (schema.const !== undefined && JSON.stringify(value) !== JSON.stringify(schema.const)) {
    issues.push(`${path} 必须为 ${JSON.stringify(schema.const)}`);
  }
  if (schema.enum && !schema.enum.some((item) => JSON.stringify(item) === JSON.stringify(value))) {
    issues.push(`${path} 不在允许枚举中`);
  }

  const typeMatches = !schema.type
    || (schema.type === "object" && value !== null && typeof value === "object" && !Array.isArray(value))
    || (schema.type === "array" && Array.isArray(value))
    || (schema.type === "string" && typeof value === "string")
    || (schema.type === "number" && typeof value === "number" && Number.isFinite(value))
    || (schema.type === "integer" && Number.isInteger(value))
    || (schema.type === "boolean" && typeof value === "boolean");
  if (!typeMatches) {
    issues.push(`${path} 类型必须为 ${schema.type}`);
    return;
  }

  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) issues.push(`${path} 长度不足`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) issues.push(`${path} 格式不匹配 ${schema.pattern}`);
  }
  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) issues.push(`${path} 小于 ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) issues.push(`${path} 大于 ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) issues.push(`${path} 项数少于 ${schema.minItems}`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) issues.push(`${path} 项数多于 ${schema.maxItems}`);
    if (schema.uniqueItems && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) issues.push(`${path} 含重复项`);
    if (schema.contains) {
      let matches = 0;
      for (let index = 0; index < value.length; index += 1) {
        const candidateIssues = [];
        validateSchema(value[index], schema.contains, rootSchema, `${path}[${index}]`, candidateIssues);
        if (candidateIssues.length === 0) matches += 1;
      }
      const minimum = schema.minContains ?? 1;
      if (matches < minimum) issues.push(`${path} 匹配项少于 ${minimum}`);
      if (schema.maxContains !== undefined && matches > schema.maxContains) issues.push(`${path} 匹配项多于 ${schema.maxContains}`);
    }
    for (let index = 0; index < value.length; index += 1) {
      const itemSchema = schema.prefixItems?.[index] ?? (schema.items === false ? null : schema.items);
      if (schema.items === false && index >= (schema.prefixItems?.length ?? 0)) issues.push(`${path}[${index}] 不允许存在`);
      else if (itemSchema) validateSchema(value[index], itemSchema, rootSchema, `${path}[${index}]`, issues);
    }
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    for (const key of schema.required ?? []) {
      if (!(key in value)) issues.push(`${path}.${key} 缺失`);
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!(key in (schema.properties ?? {}))) issues.push(`${path}.${key} 不允许存在`);
      }
    }
    for (const [key, propertySchema] of Object.entries(schema.properties ?? {})) {
      if (key in value) validateSchema(value[key], propertySchema, rootSchema, `${path}.${key}`, issues);
    }
  }
}

function checkExactIds(actual, expected, label, issues) {
  const ids = Array.isArray(actual) ? actual.map((item) => typeof item === "string" ? item : item?.id) : [];
  if (ids.length !== expected.length || new Set(ids).size !== expected.length || expected.some((id) => !ids.includes(id))) {
    issues.push(`${label} 必须且只能包含 ${expected.join("、")}`);
  }
}

const scriptRoot = dirname(fileURLToPath(import.meta.url));
const schemaPath = join(scriptRoot, "..", "references", "evaluation.schema.json");
const explicitReport = valueAfter("--report");
const projectRoot = findProjectRoot(process.cwd());
const reportPath = explicitReport
  ? (isAbsolute(explicitReport) ? explicitReport : resolve(explicitReport))
  : projectRoot
    ? join(resolveStageProductRoot(projectRoot, "user-requirements", "1-user-requirements", { feature: null }), "internal", "requirement-evaluation.json")
    : null;

if (!reportPath || !existsSync(reportPath)) {
  console.error(JSON.stringify({ status: "blocked", reason: "requirement-evaluation.json 不存在", path: reportPath }, null, 2));
  process.exit(2);
}

let report;
let schema;
try {
  report = JSON.parse(readFileSync(reportPath, "utf8"));
  schema = JSON.parse(readFileSync(schemaPath, "utf8"));
} catch (error) {
  console.error(JSON.stringify({ status: "failed", path: reportPath, issues: [`JSON 读取失败：${error.message}`] }, null, 2));
  process.exit(2);
}

const issues = [];
validateSchema(report, schema, schema, "$", issues);
checkExactIds(report.semanticGate, ["SEM-01", "SEM-02", "SEM-03", "SEM-04"], "semanticGate", issues);
checkExactIds(report.redlines, ["R1", "R2", "R3", "R4"], "redlines", issues);
checkExactIds(report.scan?.completedRuleIds, Array.from({ length: 34 }, (_, index) => `REQ-AI-${String(index + 1).padStart(2, "0")}`), "completedRuleIds", issues);

for (let index = 0; index < (report.findings?.length ?? 0); index += 1) {
  const finding = report.findings[index];
  if (finding.route !== "user_decision") continue;
  if (!Array.isArray(finding.decisionOptions) || finding.decisionOptions.length < 2) {
    issues.push(`$.findings[${index}].decisionOptions 在 route=user_decision 时至少需要两个候选`);
  }
  if (typeof finding.recommendation !== "string" || finding.recommendation.length === 0) {
    issues.push(`$.findings[${index}].recommendation 在 route=user_decision 时必填`);
  }
  if (typeof finding.choiceImpact !== "string" || finding.choiceImpact.length === 0) {
    issues.push(`$.findings[${index}].choiceImpact 在 route=user_decision 时必填`);
  }
}

if (report.status === "passed") {
  if (report.score < 80 || !["A", "B"].includes(report.grade)) issues.push("status=passed 时分数必须至少 80 且等级为 A/B");
  if (report.semanticGate?.some((item) => item.passed !== true)) issues.push("status=passed 时全部语义门必须通过");
  if (report.redlines?.some((item) => item.passed !== true)) issues.push("status=passed 时全部红线必须未触发");
  if (report.findings?.some((item) => item.status === "open" && ["critical", "error"].includes(item.severity))) {
    issues.push("status=passed 时不得存在 open Critical/Error finding");
  }
}

const redlineTriggered = report.redlines?.some((item) => item.passed !== true) ?? true;
const expectedGrade = redlineTriggered ? "F" : report.score >= 95 ? "A" : report.score >= 80 ? "B" : report.score >= 65 ? "C" : "D";
if (report.grade !== expectedGrade) issues.push(`grade 与 score/redlines 不一致，应为 ${expectedGrade}`);
const shouldPass = !redlineTriggered
  && report.score >= 80
  && report.semanticGate?.every((item) => item.passed === true)
  && !report.findings?.some((item) => item.status === "open" && ["critical", "error"].includes(item.severity));
if ((report.status === "passed") !== shouldPass) issues.push(`status 与质量门不一致，应为 ${shouldPass ? "passed" : "failed"}`);

const result = { status: issues.length === 0 ? "passed" : "failed", path: reportPath, issueCount: issues.length, issues };
console.log(JSON.stringify(result, null, 2));
process.exit(issues.length === 0 ? 0 : 2);
