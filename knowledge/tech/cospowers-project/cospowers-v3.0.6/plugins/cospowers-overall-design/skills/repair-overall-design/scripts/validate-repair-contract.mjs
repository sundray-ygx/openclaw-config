#!/usr/bin/env node
import { readFileSync, existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateRuleRefs, rulePathKey } from "../../overall-design-evaluator/scripts/rule-refs.mjs";

const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value) => typeof value === "string" && value.trim().length > 0;
const strings = (value) => Array.isArray(value) && value.every(text);
const sameSet = (a, b) => a.length === b.length && a.every((value) => b.includes(value));

// Validate coordinates, not document contents. Resolve existing native paths to detect symlink escapes.
function coordinates(outputDir) {
  const windows = /^[A-Za-z]:[\\/]|^\\\\/.test(outputDir ?? "");
  const api = windows ? path.win32 : path.posix;
  const absolute = (value) => text(value) && api.isAbsolute(value)
    && (!windows || /^[A-Za-z]:[\\/]|^\\\\[^\\]+\\[^\\]+/.test(value));
  const normalize = (value) => windows ? api.normalize(value).toLowerCase() : api.normalize(value);
  const native = windows === (process.platform === "win32");
  const key = (value) => normalize(native && existsSync(value) ? realpathSync(value) : value);
  const same = (a, b) => absolute(a) && absolute(b) && key(a) === key(b);
  const formal = (value) => absolute(outputDir) && absolute(value)
    && key(api.dirname(value)) === key(outputDir)
    && (!native || !existsSync(value) || key(api.dirname(realpathSync(value))) === key(outputDir))
    && /^(index\.md|ch0[2-7]-.+\.md|.+-openapi\.ya?ml)$/i.test(api.basename(value));
  return { absolute, same, formal, key, api };
}

export function validateRepairContract(mode, input) {
  const issues = [];
  const add = (code, field, message) => issues.push({ code, field, message });
  if (!["dispatch", "results"].includes(mode)) return [{ code: "MODE", field: "mode", message: "使用 dispatch 或 results" }];
  if (!object(input)) return [{ code: "INPUT", field: "$", message: "输入必须是 JSON 对象" }];
  const c = coordinates(input.outputDir);
  if (!c.absolute(input.outputDir)) add("PATH", "outputDir", "必须是本轮正式输出目录的绝对路径");
  function required(record, keys, field) {
    for (const key of keys) if (!text(record[key])) add("FIELD", `${field}.${key}`, "必须是非空字符串");
  }
  function array(value, field, nonempty = false) {
    if (!strings(value) || (nonempty && !value.length)) {
      add("FIELD", field, nonempty ? "必须是非空字符串数组" : "必须是字符串数组");
      return [];
    }
    if (new Set(value).size !== value.length) add("DUPLICATE", field, "不得重复");
    return value;
  }
  function qualifiedLocation(value, field, ownedPath) {
    const split = typeof value === "string" ? value.indexOf("#") : -1;
    const file = split >= 0 ? value.slice(0, split) : "";
    if (split < 0 || !text(value.slice(split + 1)) || !c.formal(file)) {
      add("LOCATION", field, "使用正式文件绝对路径#具体位置");
    } else if (ownedPath && !c.same(file, ownedPath)) {
      add("SCOPE", field, "修改位置必须属于原派发组的 ownedPath");
    }
  }
  let findings = new Map();
  if (mode === "dispatch") {
    if (!Array.isArray(input.findings)) add("FIELD", "findings", "必须提供本次收到的原始 findings 数组");
    for (const [i, finding] of (Array.isArray(input.findings) ? input.findings : []).entries()) {
      if (!object(finding) || !text(finding.id)) { add("FIELD", `findings[${i}]`, "必须有 finding id"); continue; }
      if (findings.has(finding.id)) add("DUPLICATE", `findings[${i}].id`, "finding ID 重复");
      findings.set(finding.id, finding);
    }
  }
  if (!Array.isArray(input.groups) || input.groups.length < 1 || input.groups.length > 8) {
    add("GROUPS", "groups", "每批必须包含 1～8 个原派发组");
  }
  const groups = new Map();
  const files = new Set();
  for (const [i, group] of (Array.isArray(input.groups) ? input.groups : []).entries()) {
    const field = `groups[${i}]`;
    if (!object(group)) { add("FIELD", field, "必须是对象"); continue; }
    required(group, ["repairGroupId", "sharedCause", "ownedPath", "repairAction"], field);
    if (groups.has(group.repairGroupId)) add("DUPLICATE", `${field}.repairGroupId`, "组 ID 重复");
    groups.set(group.repairGroupId, group);
    if (!c.formal(group.ownedPath)) add("SCOPE", `${field}.ownedPath`, "必须是 outputDir 直属的总体设计章节、index 或 OpenAPI 文件");
    if (c.absolute(group.ownedPath)) {
      const key = c.key(group.ownedPath);
      if (files.has(key)) add("DUPLICATE", `${field}.ownedPath`, "同批不得重复写同一文件");
      files.add(key);
    }
    const ids = array(group.findingIds, `${field}.findingIds`, true);
    array(group.affectedReqs, `${field}.affectedReqs`);
    if (mode === "dispatch") for (const id of ids) if (!findings.has(id)) add("FINDING", `${field}.findingIds`, `未知 finding：${id}`);
    const bindings = group.runtimeBindings;
    if (!object(bindings)) add("FIELD", `${field}.runtimeBindings`, "必须提供运行路径");
    else {
      for (const key of ["trdPath", "briefPath", "evidenceRegistryPath", ...(bindings.templatePath === undefined ? [] : ["templatePath"])]) {
        if (!c.absolute(bindings[key])) add("PATH", `${field}.runtimeBindings.${key}`, "必须是绝对路径");
      }
      if (bindings.rulePaths !== undefined) for (const rulePath of array(bindings.rulePaths, `${field}.runtimeBindings.rulePaths`)) {
        if (!c.absolute(rulePath)) add("PATH", `${field}.runtimeBindings.rulePaths`, "规则路径必须是绝对路径");
      }
    }
    const itemIds = new Set();
    const covered = new Set();
    const locations = new Set();
    const rulePaths = new Set();
    if (!Array.isArray(group.repairItems) || !group.repairItems.length) add("FIELD", `${field}.repairItems`, "必须包含修复项");
    for (const [j, item] of (Array.isArray(group.repairItems) ? group.repairItems : []).entries()) {
      const at = `${field}.repairItems[${j}]`;
      if (!object(item)) { add("FIELD", at, "必须是对象"); continue; }
      required(item, ["repairItemId", "findingId", "problem", "repairAction", "completion"], at);
      for (const key of ["excerpt", "ruleId"]) if (typeof item[key] !== "string") add("FIELD", `${at}.${key}`, "必须是字符串，未提供时用空字符串");
      const ruleIssues = validateRuleRefs(item.ruleRefs);
      for (const message of ruleIssues) add("RULE_REFS", `${at}.ruleRefs`, message);
      if (ruleIssues.length === 0) for (const ref of item.ruleRefs) rulePaths.add(rulePathKey(ref.path));
      if (itemIds.has(item.repairItemId)) add("DUPLICATE", `${at}.repairItemId`, "组内修复项 ID 重复");
      itemIds.add(item.repairItemId);
      covered.add(item.findingId);
      if (!ids.includes(item.findingId)) add("FINDING", `${at}.findingId`, "未列入组级 findingIds");
      const source = findings.get(item.findingId);
      if (mode === "dispatch" && source) {
        for (const key of ["problem", "excerpt", "ruleId"]) if (item[key] !== (source[key] ?? "")) add("SOURCE", `${at}.${key}`, "必须保留原 finding 对应字段");
        const refs = source.ruleRefs ?? [];
        for (const message of validateRuleRefs(refs, { required: text(source.checkId) && text(source.ruleId) && source.ruleId !== source.checkId })) add("RULE_REFS", `${at}.ruleRefs`, message);
        const positions = (value) => Array.isArray(value) ? value.map((ref) => [ref?.path, ref?.section]) : value;
        if (JSON.stringify(positions(item.ruleRefs)) !== JSON.stringify(positions(refs))) add("SOURCE", `${at}.ruleRefs`, "必须保留原 finding 的规则路径和章节");
      }
      const local = array(item.locations, `${at}.locations`, true);
      if (local.length > 8) add("ITEM_SIZE", `${at}.locations`, "每项最多 8 个位置");
      for (const loc of local) {
        // Local anchors are allowed; a file-qualified anchor must name the owned file.
        const prefix = loc.split("#", 1)[0];
        if (c.absolute(prefix) || /\.(md|ya?ml)$/i.test(prefix)) {
          const file = c.absolute(prefix) ? prefix : c.api.join(input.outputDir ?? "", prefix);
          qualifiedLocation(`${file}${loc.slice(prefix.length)}`, `${at}.locations`, group.ownedPath);
        }
        locations.add(loc);
      }
      array(item.authorityRefs, `${at}.authorityRefs`);
      array(item.evidenceIds, `${at}.evidenceIds`);
    }
    const suppliedRulePaths = strings(bindings?.rulePaths) ? bindings.rulePaths.map(rulePathKey) : [];
    if (!sameSet([...rulePaths], [...new Set(suppliedRulePaths)])) add("RULE_PATH", `${field}.runtimeBindings.rulePaths`, "必须且只能包含本组 item 的 ruleRefs.path 去重汇总");
    if (!sameSet([...covered], ids)) add("COVERAGE", `${field}.findingIds`, "每个 finding 必须由 repairItems 承接");
    const targets = group.filesAndLocations;
    if (!Array.isArray(targets) || targets.length !== 1 || !object(targets[0])) add("SCOPE", `${field}.filesAndLocations`, "必须且只能有一个文件");
    else {
      if (!c.same(targets[0].file, group.ownedPath)) add("SCOPE", `${field}.filesAndLocations[0].file`, "必须等于 ownedPath");
      if (!sameSet(array(targets[0].locations, `${field}.filesAndLocations[0].locations`, true), [...locations])) add("COVERAGE", `${field}.filesAndLocations`, "位置必须是本组 item 位置的去重汇总");
    }
    const dependencies = array(group.dependencyInputs, `${field}.dependencyInputs`);
    const index = c.absolute(group.ownedPath) && c.api.basename(group.ownedPath).toLowerCase() === "index.md";
    if (!index && dependencies.length) add("DEPENDENCY", `${field}.dependencyInputs`, "仅 index 组可以有只读依赖");
    for (const loc of dependencies) qualifiedLocation(loc, `${field}.dependencyInputs`);
  }
  if (mode === "results") {
    if (!Array.isArray(input.results)) add("FIELD", "results", "必须提供 Execute 原始返回数组");
    const seen = new Set();
    for (const [i, result] of (Array.isArray(input.results) ? input.results : []).entries()) {
      const field = `results[${i}]`;
      if (!object(result)) { add("FIELD", field, "必须是对象"); continue; }
      required(result, ["repairGroupId", "details", "indexImpactReason"], field);
      const group = groups.get(result.repairGroupId);
      if (!group) add("GROUP_ID", `${field}.repairGroupId`, "不是本批原派发组");
      if (seen.has(result.repairGroupId)) add("DUPLICATE", `${field}.repairGroupId`, "每组只允许一个返回");
      seen.add(result.repairGroupId);
      if (result.mode !== "repair") add("MODE", `${field}.mode`, "必须是 repair");
      if (!["passed", "revision_required", "blocked"].includes(result.status)) add("STATUS", `${field}.status`, "非法执行状态");
      const ids = array(result.findingIds, `${field}.findingIds`, true);
      const completed = array(result.completedRepairItemIds, `${field}.completedRepairItemIds`);
      const expected = Array.isArray(group?.repairItems) ? group.repairItems.filter(object).map((item) => item.repairItemId) : [];
      if (group && !sameSet(ids, Array.isArray(group.findingIds) ? group.findingIds : [])) add("FINDING", `${field}.findingIds`, "必须与原派发组一致");
      if (completed.some((id) => !expected.includes(id))) add("ITEM_ID", `${field}.completedRepairItemIds`, "包含未派发的修复项");
      if (result.status === "passed" && !sameSet(completed, expected)) add("COMPLETION", `${field}.completedRepairItemIds`, "passed 必须完成全部修复项");
      for (const key of ["revisionItems", "advisories"]) if (!Array.isArray(result[key])) add("FIELD", `${field}.${key}`, "必须是数组");
      if (result.status === "passed" && result.revisionItems?.length) add("STATUS", `${field}.revisionItems`, "passed 不得含修订项");
      if (result.status === "revision_required" && !result.revisionItems?.length) add("STATUS", `${field}.revisionItems`, "revision_required 必须含修订项");
      for (const [j, revision] of (Array.isArray(result.revisionItems) ? result.revisionItems : []).entries()) {
        const at = `${field}.revisionItems[${j}]`;
        if (!object(revision)) { add("FIELD", at, "修订项必须是对象"); continue; }
        required(revision, ["id", "problem", "evidence", "recommendation"], at);
        if (!["main", "plan"].includes(revision.owner)) add("OWNER", `${at}.owner`, "Execute 修订项 owner 必须是 main 或 plan");
        array(revision.affectedRefs, `${at}.affectedRefs`);
      }
      const modified = array(result.modifiedLocations, `${field}.modifiedLocations`);
      for (const loc of modified) qualifiedLocation(loc, `${field}.modifiedLocations`, group?.ownedPath);
      if (typeof result.unchanged !== "boolean") add("FIELD", `${field}.unchanged`, "必须是 boolean");
      if (result.unchanged === true && modified.length) add("UNCHANGED", `${field}.modifiedLocations`, "unchanged=true 时必须为空");
      if (result.unchanged === false && !modified.length) add("UNCHANGED", `${field}.modifiedLocations`, "有实际修改时必须列出位置");
      if (!["required", "none"].includes(result.indexImpact)) add("FIELD", `${field}.indexImpact`, "必须是 required 或 none");
      if (result.unchanged === true && result.indexImpact !== "none") add("UNCHANGED", `${field}.indexImpact`, "无修改时必须为 none");
    }
    for (const id of groups.keys()) if (!seen.has(id)) add("RESULT_MISSING", "results", `缺少组 ${id} 的返回`);
  }
  return issues;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(3);
    if (args.length && (args.length !== 2 || args[0] !== "--input" || !args[1])) {
      throw new Error("使用 dispatch|results [--input <JSON文件路径>]");
    }
    const input = readFileSync(args.length ? args[1] : 0, "utf8").replace(/^\uFEFF/, "");
    const issues = validateRepairContract(process.argv[2], JSON.parse(input));
    process.stdout.write(`${JSON.stringify({ status: issues.length ? "invalid" : "valid", issueCount: issues.length, issues })}\n`);
    process.exitCode = issues.length ? 1 : 0;
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ status: "invalid", issueCount: 1, issues: [{ code: "INPUT", field: "$", message: error.message }] })}\n`);
    process.exitCode = 1;
  }
}
