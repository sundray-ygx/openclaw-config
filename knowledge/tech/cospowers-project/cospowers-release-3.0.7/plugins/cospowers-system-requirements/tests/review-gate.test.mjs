import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const TEST_ROOT = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = dirname(TEST_ROOT);
const REPO_ROOT = dirname(dirname(PLUGIN_ROOT));
const SCRIPTS = join(PLUGIN_ROOT, "scripts");
const MASTER_RULES_ROOT = join(REPO_ROOT, "plugins", "cospowers-master", "rules", "2-system-requirements");
const RUN_ID = "2026-08-17-example-project-01";
const QUALITY = JSON.parse(readFileSync(join(MASTER_RULES_ROOT, "quality-rules.json"), "utf8"));
const PARTITIONS = JSON.parse(readFileSync(join(MASTER_RULES_ROOT, "review-partitions.json"), "utf8"));
const CHAPTERS = ["ch01-文档说明.md", "ch02-关键应用场景.md", "ch03-功能性需求.md"];
const GLOBAL_IDS = [
  ...Array.from({ length: 11 }, (_, index) => `PRE-${String(index + 1).padStart(2, "0")}`),
  ...Array.from({ length: 4 }, (_, index) => `SEM-${String(index + 1).padStart(2, "0")}`),
  ...QUALITY.redlines.map((rule) => rule.id),
];

/** 只搭 gate 需要的现场：规则目录、候选目录、本轮评审目录和一份停在 verify 的进度文件。 */
function fixture(t, { round = 1 } = {}) {
  const project = mkdtempSync(join(tmpdir(), "sysreq-gate-"));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  const rules = join(project, ".cospowers", "rules", "2-system-requirements");
  mkdirSync(rules, { recursive: true });
  writeFileSync(join(rules, "quality-rules.json"), JSON.stringify(QUALITY));
  writeFileSync(join(rules, "review-partitions.json"), JSON.stringify(PARTITIONS));
  const runRoot = join(project, ".cospowers", "docs", "2-system-requirements", "internal", RUN_ID);
  const candidate = join(runRoot, "candidate");
  const reviewRoot = join(runRoot, "reviews", `round-${round}`);
  mkdirSync(candidate, { recursive: true });
  mkdirSync(reviewRoot, { recursive: true });
  mkdirSync(join(runRoot, "..", "..", "output"), { recursive: true });
  writeFileSync(join(candidate, "index.md"), "# index\n");
  for (const name of CHAPTERS) writeFileSync(join(candidate, name), `# ${name}\n`);
  writeFileSync(join(runRoot, "run-progress.json"), `${JSON.stringify({ version: 1, runId: RUN_ID, nextAction: "verify", completedWriterTaskIds: [], repairRounds: 0 }, null, 2)}\n`);
  return { project, runRoot, candidate, reviewRoot, round };
}

/** 按契约生成一份评审文件；findings 里的规则自动在 Checklist 判 failed。 */
function review({ round, scope, partitionIndex = null, ids, findings = [], outcomeOf = () => "passed", extra = "" }) {
  const partition = partitionIndex === null ? null : PARTITIONS.partitions[partitionIndex];
  const failed = new Set(findings.map((finding) => finding.ruleId));
  const rows = ids.map((id) => `| ${id} | ${failed.has(id) ? "failed" : outcomeOf(id)} | ${CHAPTERS[0]}:L1 | 已核对 |`);
  const prefix = scope === "global" ? "G" : `P${partitionIndex + 1}`;
  const findingRows = findings.map((finding, index) => `| ${finding.id ?? `ISSUE-${prefix}-${String(index + 1).padStart(3, "0")}`} | ${finding.ruleId} | ${finding.severity ?? "Error"} | ${finding.route ?? "repair"} | ${finding.files ?? CHAPTERS[0]} | ${finding.description ?? "位置、证据、建议"} |`);
  return [
    `# 系统需求评审 — ${scope === "global" ? "global" : partition.id}`,
    "",
    `- Run ID: \`${RUN_ID}\``,
    `- Round: \`${round}\``,
    `- Scope: \`${scope}\``,
    `- Partition ID: \`${partition ? partition.id : "-"}\``,
    "- Reviewer: `cospowers-system-requirements:evaluator`",
    "",
    "## Checklist",
    "",
    "| ID | Outcome | Evidence | Details |",
    "|---|---|---|---|",
    ...rows,
    "",
    "## Findings",
    "",
    ...(findingRows.length ? ["| Finding ID | Rule ID | Severity | Route | Affected Files | Description |", "|---|---|---|---|---|---|", ...findingRows] : ["无。"]),
    "",
    "## 技术未知",
    "",
    "无。",
    extra,
  ].join("\n");
}

function writeRound(f, { global = {}, partitions = [{}, {}, {}] } = {}) {
  writeFileSync(join(f.reviewRoot, "review-global.md"), review({ round: f.round, scope: "global", ids: GLOBAL_IDS, ...global }));
  PARTITIONS.partitions.forEach((partition, index) => {
    writeFileSync(join(f.reviewRoot, `review-partition-${index + 1}.md`), review({ round: f.round, scope: "partition", partitionIndex: index, ids: partition.ruleIds, ...(partitions[index] ?? {}) }));
  });
}

function gate(f, ...args) {
  const result = spawnSync(process.execPath, [join(SCRIPTS, "review-gate.mjs"), f.runRoot, String(f.round), ...args], { encoding: "utf8" });
  return { status: result.status, out: result.stdout ? JSON.parse(result.stdout) : null, err: result.stderr };
}

function progress(f, ...args) {
  return spawnSync(process.execPath, [join(SCRIPTS, "run-progress.mjs"), f.runRoot, ...args], { encoding: "utf8" });
}

function state(f) {
  return JSON.parse(readFileSync(join(f.runRoot, "run-progress.json"), "utf8"));
}

test("all passed → finalize，进度记下 gate，repair 指回 finalize 而不报错", (t) => {
  const f = fixture(t);
  writeRound(f);
  const { status, out } = gate(f);
  assert.equal(status, 0);
  assert.equal(out.status, "ready");
  assert.equal(out.nextAction, "finalize");
  assert.deepEqual(out.incomplete, []);
  assert.deepEqual(state(f).gate, { round: 1, nextAction: "finalize", incomplete: [] });
  const redirected = progress(f, "repair");
  assert.equal(redirected.status, 0, redirected.stderr);
  const redirect = JSON.parse(redirected.stdout);
  assert.equal(redirect.nextAction, "finalize");
  assert.match(redirect.reason, /Review Gate 结论为 finalize/);
  assert.equal(state(f).nextAction, "verify"); // 没进修复
});

test("只有 Warning → finalize，不为 Warning 修复", (t) => {
  const f = fixture(t);
  writeRound(f, { partitions: [{}, { findings: [{ ruleId: "SUP-06", severity: "Warning" }] }, { findings: [{ ruleId: "AIN-08", severity: "Warning" }, { ruleId: "IA-05", severity: "Warning" }] }] });
  const { out } = gate(f);
  assert.equal(out.nextAction, "finalize");
  assert.deepEqual(out.findings, { critical: 0, error: 0, warning: 3, userDecision: 0 });
  assert.equal(JSON.parse(progress(f, "repair").stdout).nextAction, "finalize");
  assert.equal(state(f).nextAction, "verify");
});

test("有 Error repair → repair，且 repair 动作放行", (t) => {
  const f = fixture(t);
  writeRound(f, { global: { findings: [{ ruleId: "PRE-06", severity: "Error" }] }, partitions: [{ findings: [{ ruleId: "AIN-14", severity: "Error" }] }, {}, {}] });
  const { out } = gate(f);
  assert.equal(out.nextAction, "repair");
  assert.equal(out.findings.error, 2);
  const allowed = progress(f, "repair");
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.equal(state(f).nextAction, "repair");
});

test("Warning 走 user_decision → user_decision 优先", (t) => {
  const f = fixture(t);
  writeRound(f, { partitions: [{ findings: [{ ruleId: "REQ-03", severity: "Warning", route: "user_decision" }] }, {}, {}] });
  assert.equal(gate(f).out.nextAction, "user_decision");
});

test("Checklist 缺规则 → incomplete，列出缺失 ID，退出码 2，进度不改路由", (t) => {
  const f = fixture(t);
  writeRound(f, { partitions: [{ ids: PARTITIONS.partitions[0].ruleIds.slice(0, 20) }, {}, {}] });
  const { status, out } = gate(f);
  assert.equal(status, 2);
  assert.equal(out.status, "incomplete");
  assert.equal(out.nextAction, null);
  assert.equal(out.incomplete.length, 1);
  assert.equal(out.incomplete[0].file, "review-partition-1.md");
  assert.deepEqual(out.incomplete[0].missingRuleIds, PARTITIONS.partitions[0].ruleIds.slice(20));
  assert.deepEqual(state(f).gate, { round: 1, nextAction: null, incomplete: ["review-partition-1.md"] });
  assert.equal(state(f).nextAction, "verify");
});

test("Error 只写在列表里、Findings 表没有 → 不得 finalize", (t) => {
  const f = fixture(t);
  writeRound(f);
  const path = join(f.reviewRoot, "review-global.md");
  const text = readFileSync(path, "utf8")
    .replace("| PRE-06 | passed |", "| PRE-06 | failed |")
    .replace("## 技术未知", "### F-01\n\n- 规则：PRE-06\n- 严重度：Error\n\n## 技术未知");
  writeFileSync(path, text);
  const { out } = gate(f);
  assert.equal(out.status, "incomplete");
  assert.match(out.incomplete[0].reasons.join(" "), /PRE-06 判 failed 但 Findings 里没有对应条目/);
});

test("两份文件撞 Finding ID → incomplete", (t) => {
  const f = fixture(t);
  writeRound(f, { partitions: [{ findings: [{ id: "ISSUE-P1-001", ruleId: "REQ-03" }] }, {}, { findings: [{ id: "ISSUE-P1-001", ruleId: "IA-05" }] }] });
  const { out } = gate(f);
  assert.equal(out.status, "incomplete");
  assert.match(out.incomplete.map((item) => item.reasons.join(" ")).join(" "), /ISSUE-P1-001 与 review-partition-1.md 重复/);
});

test("旧格式：三列表、没有 Findings 节、带括号的结论 → incomplete", (t) => {
  const f = fixture(t);
  writeRound(f);
  writeFileSync(join(f.reviewRoot, "review-partition-2.md"), [
    `- Run ID: \`${RUN_ID}\``, "- Round: `1`", "- Scope: `partition`", "- Partition ID: `rules-dfx`", "",
    "## 逐项结论", "", "| 规则 | 结论 | 主要证据与理由 |", "|---|---|---|",
    ...PARTITIONS.partitions[1].ruleIds.map((id) => `| ${id} | passed | ch04 |`), "",
  ].join("\n"));
  const p1 = join(f.reviewRoot, "review-partition-1.md");
  writeFileSync(p1, readFileSync(p1, "utf8").replace("| AIN-01 | passed |", "| AIN-01 | passed（High→Error） |"));
  const { out } = gate(f);
  assert.equal(out.status, "incomplete");
  const byFile = Object.fromEntries(out.incomplete.map((item) => [item.file, item.reasons.join(" ")]));
  assert.match(byFile["review-partition-2.md"], /缺少唯一的 `## Checklist` 章节/);
  assert.match(byFile["review-partition-1.md"], /AIN-01 的结论不是/);
});

test("global 用 not_applicable、Affected Files 不在候选里、Round 不符 → incomplete", (t) => {
  const f = fixture(t);
  writeRound(f, { global: { outcomeOf: (id) => (id === "SEM-02" ? "not_applicable" : "passed") }, partitions: [{ findings: [{ ruleId: "REQ-03", files: "ch99-不存在.md" }] }, {}, {}] });
  const p3 = join(f.reviewRoot, "review-partition-3.md");
  writeFileSync(p3, readFileSync(p3, "utf8").replace("- Round: `1`", "- Round: `2`"));
  const { out } = gate(f);
  const byFile = Object.fromEntries(out.incomplete.map((item) => [item.file, item.reasons.join(" ")]));
  assert.match(byFile["review-global.md"], /SEM-02 不允许 not_applicable/);
  assert.match(byFile["review-partition-1.md"], /候选之外的文件：ch99-不存在.md/);
  assert.match(byFile["review-partition-3.md"], /Round 不是 1/);
});

test("--dry-run 不写进度；缺评审目录报 blocked", (t) => {
  const f = fixture(t);
  writeRound(f);
  const before = readFileSync(join(f.runRoot, "run-progress.json"), "utf8");
  assert.equal(gate(f, "--dry-run").out.nextAction, "finalize");
  assert.equal(readFileSync(join(f.runRoot, "run-progress.json"), "utf8"), before);
  const missing = spawnSync(process.execPath, [join(SCRIPTS, "review-gate.mjs"), f.runRoot, "9"], { encoding: "utf8" });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /REVIEW_PATH/);
});

test("同一分片补齐缺失规则后再跑 gate 即 ready", (t) => {
  const f = fixture(t);
  const ids = PARTITIONS.partitions[2].ruleIds;
  writeRound(f, { partitions: [{}, {}, { ids: ids.slice(0, 10) }] });
  assert.equal(gate(f).out.status, "incomplete");
  const p3 = join(f.reviewRoot, "review-partition-3.md");
  const rest = ids.slice(10).map((id) => `| ${id} | passed | ${CHAPTERS[0]}:L1 | 补核 |`).join("\n");
  writeFileSync(p3, readFileSync(p3, "utf8").replace("\n\n## Findings", `\n${rest}\n\n## Findings`));
  const { out } = gate(f);
  assert.equal(out.status, "ready");
  assert.equal(out.nextAction, "finalize");
});

