#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, parse, relative, resolve } from "node:path";
import { stageRootFor } from "../../../scripts/paths.mjs";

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

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsId(text, id) {
  return new RegExp(`(?<![A-Za-z0-9-])${escapeRegex(id)}(?![A-Za-z0-9-])`).test(text);
}

function briefReqIds(markdown) {
  const start = markdown.indexOf("## 1. REQ 与 TRD 承接基线");
  const end = markdown.indexOf("## 2. 设计决策门确认", start + 1);
  if (start < 0 || end < 0) return [];
  const rows = markdown.slice(start, end).split(/\r?\n/).filter((line) => /^\s*\|.*\|\s*$/.test(line));
  return [...new Set(rows.flatMap((line) => line.match(/\bREQ-[A-Za-z0-9-]+\b/g) ?? []))];
}

const projectRoot = findProjectRoot(process.cwd());
// 保留三元：本地 findProjectRoot 返回 null，直接传会抛 TypeError，破坏下面的 DESIGN-PROJECT 分支。
const stageRoot = projectRoot ? stageRootFor(projectRoot) : null;
const explicitBrief = valueAfter("--brief");
const explicitOutput = valueAfter("--output");
const issues = [];
const findings = [];
const blockingConditions = [];

function addBlocked(code, message) {
  issues.push({ code, message });
  blockingConditions.push({ code, message });
}

function addFinding(code, message, {
  owner = "execute",
  file,
  location,
  repair,
  artifactRefs = [],
  affectedReqs = [],
  authorityRefs = [],
} = {}) {
  issues.push({ code, message });
  findings.push({
    id: `OD-PRE-${String(findings.length + 1).padStart(3, "0")}`,
    checkId: code,
    blocking: true,
    owner,
    file,
    location,
    problem: message,
    repair,
    artifactRefs,
    affectedReqs,
    authorityRefs,
    evidence: `validate-overall-design-output:${code}`,
  });
}

if (!stageRoot) addBlocked("DESIGN-PROJECT", "无法定位包含 .cospowers 的项目根目录");
if (!explicitBrief || !existsSync(resolve(explicitBrief))) addBlocked("DESIGN-BRIEF", "必须显式指定可读的 design-brief.md");
if (!explicitOutput || !existsSync(resolve(explicitOutput))) addBlocked("DESIGN-OUTPUT-MISSING", "必须显式指定可读的正式输出目录");
if (blockingConditions.length > 0) {
  console.error(JSON.stringify({ status: "blocked", blockingConditions, issues }, null, 2));
  process.exit(2);
}

const boundBriefPath = resolve(explicitBrief);
const briefExists = Boolean(boundBriefPath && existsSync(boundBriefPath));
const brief = briefExists ? readFileSync(boundBriefPath, "utf8") : "";
if (briefExists && !/^review_status:\s*confirmed\s*$/m.test(brief)) {
  addFinding("DESIGN-BRIEF-STATUS", "Design Brief 状态不是 confirmed", {
    owner: "main",
    file: "design-brief.md",
    location: "frontmatter.review_status",
    repair: "由主流程完成 Design Brief 语义关闭和整体确认",
    authorityRefs: ["Design Brief frontmatter"],
  });
}

const outputDir = resolve(explicitOutput);
if (outputDir && stageRoot) {
  const outputRoot = resolve(stageRoot, "output");
  const relativePath = relative(outputRoot, outputDir);
  if (relativePath.startsWith("..") || isAbsolute(relativePath)) addBlocked("DESIGN-OUTPUT-SCOPE", "正式输出目录不在阶段 output/ 内");
}
if (outputDir && (!existsSync(outputDir) || !statSync(outputDir).isDirectory())) addBlocked("DESIGN-OUTPUT-MISSING", "正式输出目录不存在");
if (blockingConditions.length > 0) {
  console.error(JSON.stringify({ status: "blocked", outputDir, blockingConditions, issues }, null, 2));
  process.exit(2);
}

const reqIds = briefReqIds(brief);
if (reqIds.length === 0) {
  addFinding("DESIGN-REQ-EMPTY", "Design Brief §1 中没有可校验的目标 REQ", {
    owner: "main",
    file: "design-brief.md",
    location: "§1 REQ 与 TRD 承接基线",
    repair: "由主流程补齐目标 REQ 承接并重新确认 Design Brief",
    authorityRefs: ["Design Brief §1"],
  });
}

const requiredFiles = [
  "index.md",
  "ch02-系统总体架构.md",
  "ch03-硬件方案.md",
  "ch04-系统工作原理.md",
  "ch05-模块设计说明.md",
  "ch06-系统DFX特性设计.md",
  "ch07-对软件总体架构的影响.md",
];
const markdownFiles = [];
for (const name of requiredFiles) {
  const path = join(outputDir, name);
  if (!existsSync(path) || !statSync(path).isFile() || statSync(path).size === 0) {
    addFinding("DESIGN-FILE-MISSING", `缺少或为空：${name}`, {
      file: name,
      location: "文件整体",
      repair: `按 Plan 创建或补全 ${name}`,
      artifactRefs: [name],
      affectedReqs: reqIds,
      authorityRefs: ["Design Brief §1", "confirmed TRD"],
    });
  } else {
    markdownFiles.push({ name, path, content: readFileSync(path, "utf8") });
  }
}

const openapiFiles = readdirSync(outputDir, { withFileTypes: true })
  .filter((entry) => entry.isFile() && /-openapi\.ya?ml$/i.test(entry.name));
if (openapiFiles.length !== 1) addFinding("DESIGN-OPENAPI-IDENTITY", `正式输出目录必须且只能包含一个 *-openapi.yaml，实际 ${openapiFiles.length} 个`, {
  file: "*-openapi.yaml",
  location: "正式输出目录",
  repair: "按 Plan 保留或生成唯一 OpenAPI 文件",
  artifactRefs: ["*-openapi.yaml"],
  affectedReqs: reqIds,
  authorityRefs: ["Design Brief §1", "confirmed TRD"],
});
const openapiPath = openapiFiles.length === 1 ? join(outputDir, openapiFiles[0].name) : null;
const openapiName = openapiFiles.length === 1 ? openapiFiles[0].name : "*-openapi.yaml";
const openapi = openapiPath ? readFileSync(openapiPath, "utf8") : "";
if (openapiPath && !/^openapi:\s*3\.0(?:\.\d+)?\s*$/m.test(openapi)) addFinding("DESIGN-OPENAPI-VERSION", "OpenAPI 版本不是 3.0.x", {
  file: openapiName,
  location: "openapi",
  repair: "把 OpenAPI 版本修正为 3.0.x",
  artifactRefs: [openapiName],
  affectedReqs: reqIds,
  authorityRefs: ["confirmed TRD"],
});
if (openapiPath && !/^paths:\s*(?:\{\})?\s*$/m.test(openapi)) addFinding("DESIGN-OPENAPI-PATHS", "OpenAPI 缺少 paths", {
  file: openapiName,
  location: "paths",
  repair: "按 Plan 和 confirmed 权威补齐 paths",
  artifactRefs: [openapiName],
  affectedReqs: reqIds,
  authorityRefs: ["Design Brief §1", "confirmed TRD"],
});
const allFormalContent = [...markdownFiles.map((file) => file.content), openapi].join("\n");
for (const id of new Set(reqIds)) {
  if (!containsId(allFormalContent, id)) addFinding("DESIGN-REQ-MISSING", `${id} 未在总体设计或 OpenAPI 中落点`, {
    file: "由 Plan 映射",
    location: `${id} 正式设计落点`,
    repair: `按 Plan 为 ${id} 补齐总体设计、OpenAPI 或测试锚点落点`,
    affectedReqs: [id],
    authorityRefs: [`Design Brief §1 ${id}`, "confirmed TRD"],
  });
}

const index = markdownFiles.find((file) => file.name === "index.md")?.content ?? "";
for (const name of requiredFiles.slice(1)) {
  if (!index.includes(name)) addFinding("DESIGN-INDEX-LINK", `index.md 未链接 ${name}`, {
    file: "index.md",
    location: "章节导航",
    repair: `在 index.md 中补齐 ${name} 链接`,
    artifactRefs: ["index.md", name],
    affectedReqs: reqIds,
    authorityRefs: ["Plan index point"],
  });
}
if (openapiFiles.length === 1 && !index.includes(openapiFiles[0].name)) addFinding("DESIGN-INDEX-OPENAPI", "index.md 未链接 OpenAPI 文件", {
  file: "index.md",
  location: "OpenAPI 导航",
  repair: `在 index.md 中补齐 ${openapiFiles[0].name} 链接`,
  artifactRefs: ["index.md", openapiFiles[0].name],
  affectedReqs: reqIds,
  authorityRefs: ["Plan index point"],
});

for (const { name, content } of [...markdownFiles, ...(openapiPath ? [{ name: openapiFiles[0].name, content: openapi }] : [])]) {
  for (const marker of ["[用户待补充]", "[待写入]", "TODO", "TBD"]) {
    if (content.includes(marker)) addFinding("DESIGN-PLACEHOLDER", `${name} 仍含占位标记 ${marker}`, {
      file: name,
      location: `占位标记 ${marker}`,
      repair: `按 confirmed 权威完成或删除 ${marker}`,
      artifactRefs: [name],
      affectedReqs: reqIds.filter((id) => containsId(content, id)),
      authorityRefs: ["Design Brief §1", "confirmed TRD"],
    });
  }
  if (/(?<!\*)\*\[[^\r\n]*\]\*(?!\*)/.test(content)) addFinding("DESIGN-TEMPLATE-PLACEHOLDER", `${name} 仍含模板占位内容`, {
    file: name,
    location: "模板占位内容",
    repair: "按 confirmed 权威完成或删除模板占位内容",
    artifactRefs: [name],
    affectedReqs: reqIds.filter((id) => containsId(content, id)),
    authorityRefs: ["Design Brief §1", "confirmed TRD"],
  });
  if (/\[待确认(?:：|:)?[^\]]*\]/.test(content)) addFinding("DESIGN-PENDING", `${name} 仍含设计语义待确认标记`, {
    file: name,
    location: "[待确认] 标记",
    repair: "权威已有唯一答案时据此关闭；权威不能唯一决定时返回 owner: main",
    artifactRefs: [name],
    affectedReqs: reqIds.filter((id) => containsId(content, id)),
    authorityRefs: ["Design Brief §1", "confirmed TRD"],
  });
}

const result = {
  status: findings.length === 0 ? "passed" : "revision_required",
  briefPath: briefExists ? boundBriefPath : null,
  outputDir,
  openapiPath,
  checkedReqCount: new Set(reqIds).size,
  issueCount: issues.length,
  issues,
  findings,
};
console.log(JSON.stringify(result, null, 2));
process.exit(findings.length === 0 ? 0 : 2);
