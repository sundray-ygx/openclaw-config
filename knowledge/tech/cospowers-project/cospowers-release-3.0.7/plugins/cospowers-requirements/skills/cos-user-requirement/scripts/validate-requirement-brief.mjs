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

function tableRows(markdown, heading, nextHeading) {
  const start = markdown.indexOf(heading);
  if (start < 0) return [];
  const end = nextHeading ? markdown.indexOf(nextHeading, start + heading.length) : markdown.length;
  const section = markdown.slice(start, end < 0 ? markdown.length : end);
  const firstLineNumber = markdown.slice(0, start).split(/\r?\n/).length;
  return section
    .split(/\r?\n/)
    .map((raw, index) => {
      const cells = raw.trim().slice(1, -1).split("|").map((cell) => cell.trim());
      cells.lineNumber = firstLineNumber + index;
      cells.raw = raw;
      return cells;
    })
    .filter((cells) => /^\s*\|.*\|\s*$/.test(cells.raw))
    .filter((cells) => !cells.every((cell) => /^:?-{3,}:?$/.test(cell)))
    .slice(1);
}

function lineNumber(markdown, needle) {
  const index = markdown.indexOf(needle);
  return index < 0 ? null : markdown.slice(0, index).split(/\r?\n/).length;
}

function extractL0RuleIds(markdown) {
  const ids = [];
  for (const block of markdown.split(/^### /m).slice(1)) {
    const id = block.match(/^(RULE-[A-Z0-9-]+):/)?.[1];
    const grade = block.match(/^- \*\*等级\*\*：([^\r\n]+)/m)?.[1];
    if (id && grade?.includes("L0")) ids.push(id);
  }
  return ids;
}

const projectRoot = findProjectRoot(process.cwd());
const explicitBrief = valueAfter("--brief");
const explicitBaseline = valueAfter("--dfx-baseline");
const briefPath = explicitBrief
  ? (isAbsolute(explicitBrief) ? explicitBrief : resolve(explicitBrief))
  : projectRoot
    ? join(resolveStageProductRoot(projectRoot, "user-requirements", "1-user-requirements", { feature: null }), "internal", "requirement-brief.md")
    : null;
const baselinePath = explicitBaseline
  ? (isAbsolute(explicitBaseline) ? explicitBaseline : resolve(explicitBaseline))
  : projectRoot
    ? join(projectRoot, ".cospowers", "rules", "1-user-requirements", "checklists", "dfx-baseline.md")
    : resolve(
        dirname(fileURLToPath(import.meta.url)),
        "..", "..", "..", "..",
        "cospowers-master", "rules", "1-user-requirements", "checklists", "dfx-baseline.md",
      );

if (!briefPath || !existsSync(briefPath) || !existsSync(baselinePath)) {
  console.error(JSON.stringify({ reason: "Brief 或 DFX 基线不存在", briefPath, baselinePath }, null, 2));
  process.exit(2);
}

const markdown = readFileSync(briefPath, "utf8");
const expectedL0RuleIds = new Set(extractL0RuleIds(readFileSync(baselinePath, "utf8")));
const issues = [];
const add = (code, message, location = message, details = {}) => {
  const line = Array.isArray(location)
    ? location.lineNumber ?? null
    : lineNumber(markdown, location);
  issues.push({ code, message, line, ...details });
};
const semanticEnd = markdown.indexOf("## 5. 外部过程证据");
const semanticPart = markdown.slice(0, semanticEnd < 0 ? markdown.length : semanticEnd);
for (const status of ["no_information", "explore_required", "decision_required"]) {
  if (new RegExp(`\\|\\s*${status}\\s*\\|`).test(semanticPart)) {
    add("BRIEF-UNRESOLVED", `需求语义仍含未关闭状态 ${status}`, status);
  }
}
for (const marker of ["[用户待补充]", "TODO", "TBD"]) {
  if (semanticPart.includes(marker)) add("BRIEF-PLACEHOLDER", `需求语义仍含占位标记 ${marker}`, marker);
}
if (/\[待确认(?:：|:|\])/.test(semanticPart)) {
  add("BRIEF-PENDING", "§1～§4 仍含需求语义 [待确认]", "[待确认");
}

const overviewRows = tableRows(markdown, "## 1. 需求概览", "## 2. 本次需求");
if (overviewRows.length < 8) add("BRIEF-OVERVIEW", "需求概览缺少固定维度");
for (const row of overviewRows) {
  const [dimension, content, source, status] = row;
  if (!dimension || !content || !source || !new Set(["confirmed", "not_applicable"]).has(status)) {
    add("BRIEF-OVERVIEW-ROW", `需求概览“${dimension || "未知维度"}”未完整关闭`, row);
  }
}

const functionalRows = tableRows(markdown, "### 2.1 功能与业务需求", "### 2.2 DFX 与横切需求");
const dfxRows = tableRows(markdown, "#### 2.2.1 DFX 目标 RQ", "#### 2.2.2 L0 基线处置清单");
const l0Rows = tableRows(markdown, "#### 2.2.2 L0 基线处置清单", "## 3. 现状、参考与决策");
const requiredDfxDimensions = [
  "性能",
  "可靠性",
  "安全与合规",
  "易用性",
  "兼容与迁移",
  "可运维性与可观测性",
  "可扩展性与开放性",
  "可测试性",
];
const dfxDimensionCounts = new Map(requiredDfxDimensions.map((dimension) => [dimension, 0]));
for (const row of dfxRows) {
  const dimension = row[1];
  if (dfxDimensionCounts.has(dimension)) dfxDimensionCounts.set(dimension, dfxDimensionCounts.get(dimension) + 1);
}
for (const [dimension, count] of dfxDimensionCounts) {
  if (count === 0) add("BRIEF-DFX-DIMENSION-MISSING", `DFX 固定维度缺失：${dimension}`, "### 2.2 DFX 与横切需求");
  if (count > 1) add("BRIEF-DFX-DIMENSION-DUPLICATE", `DFX 固定维度重复：${dimension}`, dimension);
}
const rqIds = new Set();
const rqDefinitions = new Map();
const registerRq = (id, section, row) => {
  if (rqDefinitions.has(id)) {
    const first = rqDefinitions.get(id);
    add("BRIEF-RQ-DUPLICATE", `RQ ID 重复：${id}；首次定义位于${first.section}第 ${first.line} 行`, row, {
      id,
      firstDefinition: first,
      duplicateDefinition: { section, line: row.lineNumber },
      suggestion: "同一 RQ 只定义一次；DFX 维度已由已有 RQ 承接时，留空 DFX RQ ID 并填写“覆盖关联 RQ”",
    });
    return false;
  }
  rqDefinitions.set(id, { section, line: row.lineNumber });
  rqIds.add(id);
  return true;
};

if (functionalRows.length === 0) add("BRIEF-RQ-EMPTY", "功能 RQ 表为空");
for (const row of functionalRows) {
  const [id, , target, source, , acceptance, status] = row;
  if (row.length !== 7) {
    add("BRIEF-RQ-COLUMN-COUNT", `功能 RQ 表应为 7 列，实际为 ${row.length} 列`, row, {
      actual: row.length,
      expected: 7,
    });
    continue;
  }
  if (status === "confirmed") {
    if (!/^RQ-\d{4}$/.test(id ?? "") || !target || !source || !acceptance) {
      add("BRIEF-RQ-INCOMPLETE", "功能 confirmed RQ 缺少合法 ID、目标、来源或验收", row);
    } else {
      registerRq(id, "§2.1 功能与业务需求", row);
    }
  } else if (status === "not_applicable") {
    if (!target || !source) add("BRIEF-NA-REASON", "功能不适用项缺少原因或依据", row);
  } else {
    add("BRIEF-RQ-STATUS", `功能 RQ 状态未关闭：${status || "空"}`, row);
  }
}

const dfxCoverageRefs = [];
if (dfxRows.length === 0) add("BRIEF-RQ-EMPTY", "DFX 目标与覆盖表为空");
for (const row of dfxRows) {
  const [id, dimension, target, acceptance, source] = row;
  const relatedRq = row.length === 7 ? row[5] : "";
  const status = row.at(-1);
  if (![6, 7].includes(row.length)) {
    add("BRIEF-DFX-COLUMN-COUNT", `DFX 目标与覆盖表应为 7 列（旧 Brief 可兼容 6 列），实际为 ${row.length} 列`, row, {
      actual: row.length,
      expected: [6, 7],
      suggestion: "列顺序应为 RQ ID、维度、目标要求、验收含义、来源、覆盖关联 RQ、状态",
    });
    continue;
  }
  const refs = relatedRq?.match(/RQ-\d{4}/g) ?? [];
  if (status === "confirmed") {
    if (!dimension || !target || !acceptance || !source) {
      add("BRIEF-DFX-INCOMPLETE", `DFX confirmed 行“${dimension || "未知维度"}”缺少目标、验收或来源`, row);
      continue;
    }
    if (id) {
      if (!/^RQ-\d{4}$/.test(id)) {
        add("BRIEF-DFX-RQ-ID-FORMAT", `DFX RQ ID 格式错误：${id}`, row, {
          field: "RQ ID",
          actual: id,
          expected: "^RQ-[0-9]{4}$",
          example: "RQ-0001",
        });
      } else {
        registerRq(id, `§2.2.1 DFX 目标与覆盖（${dimension}）`, row);
      }
    } else if (refs.length === 0) {
      add("BRIEF-DFX-COVERAGE", `DFX 维度“${dimension}”既未定义独立 RQ，也未关联已有 RQ`, row, {
        field: "覆盖关联 RQ",
        suggestion: "能由已有 RQ 承接时填写其 ID；只有独立可确认、可验收的 DFX 目标才新建 RQ",
      });
    }
    for (const ref of refs) dfxCoverageRefs.push({ ref, dimension, row });
  } else if (status === "not_applicable") {
    if (id) {
      add("BRIEF-DFX-NA-ID", `不适用的 DFX 维度“${dimension || "未知维度"}”不得定义目标 RQ ${id}`, row, {
        field: "RQ ID",
        actual: id,
        suggestion: "清空 RQ ID 并保留不适用原因和依据",
      });
    }
    if (!dimension || !target || !source) add("BRIEF-NA-REASON", `DFX 不适用项“${dimension || "未知维度"}”缺少原因或依据`, row);
    for (const ref of refs) dfxCoverageRefs.push({ ref, dimension, row });
  } else {
    add("BRIEF-RQ-STATUS", `DFX 维度“${dimension || "未知维度"}”状态未关闭：${status || "空"}`, row);
  }
}
for (const { ref, dimension, row } of dfxCoverageRefs) {
  if (!rqIds.has(ref)) {
    add("BRIEF-DFX-COVERAGE-RQ", `DFX 维度“${dimension}”关联不存在或未 confirmed 的 ${ref}`, row, {
      field: "覆盖关联 RQ",
      actual: ref,
    });
  }
}

const seenL0RuleIds = new Set();
for (const row of l0Rows) {
  const [id, summary, disposition, basis, relatedRq, status] = row;
  if (!expectedL0RuleIds.has(id)) {
    add("BRIEF-DFX-L0-UNKNOWN", `未知 L0 Rule ID：${id || "空"}`, row);
    continue;
  }
  if (seenL0RuleIds.has(id)) {
    add("BRIEF-DFX-L0-DUPLICATE", `L0 Rule ID 重复：${id}`, id);
    continue;
  }
  seenL0RuleIds.add(id);
  if (status === "confirmed") {
    const refs = relatedRq?.match(/RQ-\d{4}/g) ?? [];
    if (!summary || !/^适用(?:$|[：:])/.test(disposition ?? "") || !basis || refs.length === 0) {
      add("BRIEF-DFX-L0-APPLICABLE", `${id} 适用项缺少摘要、依据或关联 RQ`, id);
    }
    for (const ref of refs) {
      if (!rqIds.has(ref)) add("BRIEF-DFX-L0-RQ", `${id} 关联不存在或未 confirmed 的 ${ref}`, id);
    }
  } else if (status === "not_applicable") {
    if (!summary || !/^不适用[：:].+/.test(disposition ?? "") || !basis) {
      add("BRIEF-DFX-L0-NA", `${id} 不适用项缺少原因或依据`, id);
    }
  } else {
    add("BRIEF-DFX-L0-STATUS", `${id} 尚未关闭：${status || "空"}`, id);
  }
}
for (const id of expectedL0RuleIds) {
  if (!seenL0RuleIds.has(id)) add("BRIEF-DFX-L0-MISSING", `L0 Rule ID 未处置：${id}`, "#### 2.2.2 L0 基线处置清单");
}

const epicRows = tableRows(markdown, "### 4.1 Epic", "### 4.2 Feature");
const featureRows = tableRows(markdown, "### 4.2 Feature", "### 4.3 Story");
const storyRows = tableRows(markdown, "### 4.3 Story", "## 5. 外部过程证据");
if (epicRows.length === 0 || featureRows.length === 0 || storyRows.length === 0) {
  add("BRIEF-EFS-EMPTY", "E/F/S 至少各有一条记录");
}
const storyRqIds = new Set(storyRows.flatMap((row) => row.join(" ").match(/RQ-\d{4}/g) ?? []));
for (const id of rqIds) {
  if (!storyRqIds.has(id)) add("BRIEF-RQ-STORY", `${id} 未关联任何 Story`, id);
}
for (const id of storyRqIds) {
  if (!rqIds.has(id)) add("BRIEF-STORY-RQ", `Story 引用了不存在或未 confirmed 的 ${id}`, id);
}

const referenceRows = tableRows(markdown, "### 3.2 参考要求与采纳范围", "### 3.3 需求决策");
for (const row of referenceRows) {
  const status = row.at(-1);
  if (status === "confirmed") {
    if (row.slice(0, 5).some((cell) => !cell)) add("BRIEF-REFERENCE", "confirmed 参考要求缺少采纳或不采纳边界", row);
  } else if (status !== "not_applicable") {
    add("BRIEF-REFERENCE-STATUS", `参考要求状态未关闭：${status || "空"}`, row);
  }
}

const decisionRows = tableRows(markdown, "### 3.3 需求决策", "## 4. E/F/S");
const decisionColumns = ["SD ID", "待决问题", "已知事实", "候选及影响", "用户结论", "关联 RQ"];
for (const row of decisionRows) {
  if (row.length !== decisionColumns.length) {
    add("BRIEF-SD-COLUMN-COUNT", `SD 决策表应为 ${decisionColumns.length} 列，实际为 ${row.length} 列`, row, {
      actual: row.length,
      expected: decisionColumns.length,
      columns: decisionColumns,
    });
  }
  const id = row[0] ?? "";
  if (!/^SD-\d{3}$/.test(id)) {
    add("BRIEF-SD-ID-FORMAT", `SD ID 格式错误：${id || "空"}；必须为 SD-001 这种三位数字格式`, row, {
      field: "SD ID",
      actual: id,
      expected: "^SD-[0-9]{3}$",
      example: "SD-001",
      suggestion: id
        ? `将 ${id} 改为三位数字格式，并同步更新全部引用；禁止使用 SD-0001`
        : "填写三位数字格式的稳定 ID，例如 SD-001",
    });
  }
  for (let index = 0; index < Math.min(row.length, decisionColumns.length); index += 1) {
    if (!row[index]) {
      add("BRIEF-SD-EMPTY-CELL", `SD 决策 ${id || "未知 ID"} 的“${decisionColumns[index]}”为空`, row, {
        field: decisionColumns[index],
        column: index + 1,
      });
    }
  }
}

const evidenceRows = tableRows(markdown, "## 5. 外部过程证据", "## 状态枚举");
const evidenceStatus = /^(已提供|\[待确认：(尚未提供|尚未开展)\]|不适用：.+)$/;
if (evidenceRows.length < 4) add("BRIEF-EVIDENCE", "外部过程证据缺少固定类型");
for (const row of evidenceRows) {
  if (!evidenceStatus.test(row[1] ?? "")) {
    add("BRIEF-EVIDENCE-STATUS", `外部过程证据“${row[0] || "未知"}”状态不合法`, row);
  }
}

const result = { path: briefPath, issueCount: issues.length, issues };
console.log(JSON.stringify(result, null, 2));
process.exit(issues.length === 0 ? 0 : 2);
