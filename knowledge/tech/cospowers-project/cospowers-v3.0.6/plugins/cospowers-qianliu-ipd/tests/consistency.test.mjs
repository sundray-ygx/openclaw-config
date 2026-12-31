import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pluginRoot = join(here, "..");
const skillDir = join(pluginRoot, "skills", "cos-qianliu-ipd");
const skill = readFileSync(join(skillDir, "SKILL.md"), "utf8");
const refs = readFileSync(join(skillDir, "references", "mcp-tools.md"), "utf8");
const conv = readFileSync(join(skillDir, "references", "conventions.md"), "utf8");

// cosworkflow MCP 实际暴露的工具全集（与 .mcp.json 的 @costrict/cosworkflow@0.2.2 对应）
const TOOLS = [
  "list_issues",
  "handle_issues",
  "get_issue_detail",
  "get_cospowers_template",
  "list_requirement_sops",
  "create_subissue",
  "update_subissue",
  "update_requirement_sop",
  "transition_state",
  "upload_artifacts",
  "upload_deliverable",
  "download_deliverable",
  "download_attachment",
  "download_issue_markdown",
];
const sorted = (xs) => [...xs].sort();

function indexTools(text) {
  // SKILL「工具速览」表行：| `list_issues` | …（场景表首列不含反引号，不会误匹配）
  return [...text.matchAll(/^\| `([a-z_]+)` \|/gm)].map((m) => m[1]);
}

function refTools(text) {
  // references 中每个工具小节标题形如：### 1. 列出工作项 —— `list_issues`
  return [...text.matchAll(/^#{2,3} .*`([a-z_]+)`/gm)].map((m) => m[1]);
}

test("SKILL 工具速览表与工具全集一致", () => {
  assert.deepEqual(sorted(indexTools(skill)), sorted(TOOLS));
});

test("references/mcp-tools.md 工具分节与工具全集一致", () => {
  assert.deepEqual(sorted(refTools(refs)), sorted(TOOLS));
});

test("references 分节与 SKILL 速览表互不漂移", () => {
  assert.deepEqual(sorted(refTools(refs)), sorted(indexTools(skill)));
});

test("SKILL 引用的脚本与 references 文件真实存在", () => {
  assert.ok((skill + conv).includes("scripts/zip-dir.mjs"), "zip-dir.mjs 被 SKILL 或 conventions 引用");
  assert.ok(existsSync(join(skillDir, "scripts", "zip-dir.mjs")));
  assert.ok(skill.includes("references/mcp-tools.md"), "SKILL 引用工具手册");
  assert.ok(existsSync(join(skillDir, "references", "mcp-tools.md")));
  assert.ok(skill.includes("references/conventions.md"), "SKILL 引用约定细则");
  assert.ok(existsSync(join(skillDir, "references", "conventions.md")));
  assert.ok(skill.includes("references/cos-master-handoff.md"), "SKILL 引用推进选项手册");
  assert.ok(existsSync(join(skillDir, "references", "cos-master-handoff.md")));
});

test("四个场景化标题在位（锚点健康）", () => {
  for (const anchor of ["查看我的待办", "场景化上传", "场景化下载", "按需求 ID 获取需求内容"]) {
    assert.ok(skill.includes(anchor), `SKILL 含场景锚点：${anchor}`);
  }
});

test("交付物固定目录表与各阶段真实布局一致", () => {
  // 解析三列交付物表行：| 对象 | `name` | `固定目录` |（两列的工具速览表不会误匹配）
  const deliverables = {};
  for (const m of skill.matchAll(/^\| [^|]+ \| `([^`]+)` \| `([^`]+)` \|$/gm)) deliverables[m[1]] = m[2];
  assert.deepEqual(deliverables, {
    系统需求: "<docsRoot>/2-system-requirements/output",
    特性总设: "<docsRoot>/3-overall-design/output",
    模块设计: "<docsRoot>/4-module-design/output",
    特性设计: "<docsRoot>/3-feature-design/output",
  });
  // 结构断言：四行均指向稳定 output 根（无 run 占位），run 层在各阶段 output/ 内部
  for (const [name, path] of Object.entries(deliverables)) {
    assert.ok(!path.includes("<runId>") && path.endsWith("/output"), `${name} 行应为稳定 output 根`);
  }
  // 防漂移：各阶段布局声明仍在其源文件（声明变更 → 此处红 → 须同步本表）
  // 仓库级自测依赖相邻阶段插件；不属于独立安装包运行依赖。
  const repoRoot = join(pluginRoot, "..", "..");
  const featureContracts = readFileSync(join(repoRoot, "plugins", "cospowers-feature-design", "skills", "cos-feature-design", "references", "contracts.md"), "utf8");
  const sysSkill = readFileSync(join(repoRoot, "plugins", "cospowers-system-requirements", "skills", "cos-system-requirement", "SKILL.md"), "utf8");
  const overallSkill = readFileSync(join(repoRoot, "plugins", "cospowers-overall-design", "skills", "cos-overall-design", "SKILL.md"), "utf8");
  const moduleSkill = readFileSync(join(repoRoot, "plugins", "cospowers-module-design", "skills", "cos-module-design", "SKILL.md"), "utf8");
  assert.ok(featureContracts.includes("output/<runId>/"), "feature-design stage-first 布局声明在位");
  assert.ok(sysSkill.includes("outputRoot=<stageRoot>/output/<runId>"), "system-requirements output 布局声明在位");
  assert.ok(overallSkill.includes("stageRoot/output/YYYY-MM-DD-<project>/"), "overall-design output 布局声明在位");
  assert.ok(moduleSkill.includes("outputRoot = stageRoot/output/<outputRunId>/<module>"), "module-design output 布局声明在位");
  // 场景 2/3 对特性设计均须先确认本次 run
  assert.equal([...skill.matchAll(/确认本次 run/g)].length, 2);
});
