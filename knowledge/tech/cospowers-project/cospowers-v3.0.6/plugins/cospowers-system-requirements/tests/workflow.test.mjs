import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const TEST_ROOT = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = dirname(TEST_ROOT);
const REPO_ROOT = dirname(dirname(PLUGIN_ROOT));
const SCRIPTS = join(PLUGIN_ROOT, "scripts");
const MASTER_RULES_ROOT = join(REPO_ROOT, "plugins", "cospowers-master", "rules", "2-system-requirements");
const RUN_ID = "2026-08-17-example-project-01";
const QUALITY = JSON.parse(readFileSync(join(MASTER_RULES_ROOT, "quality-rules.json"), "utf8"));
const CHAPTER_FILES = [
  "ch01-文档说明.md",
  "ch02-关键应用场景.md",
  "ch03-功能性需求.md",
  "ch04-非功能性需求DFX.md",
  "ch05-关键测试点.md",
  "ch06-平台约束需求.md",
  "ch07-设计任务书.md",
];
const CHAPTER_TITLES = ["1. 文档说明", "2. 关键应用场景", "3. 功能性需求", "4. 非功能性需求（DFX）", "5. 关键测试点", "6. 平台约束需求", "7. 设计任务书"];
const expectedIds = [
  ...Array.from({ length: 11 }, (_, index) => `PRE-${String(index + 1).padStart(2, "0")}`),
  ...QUALITY.rules.map((rule) => rule.id),
  ...Array.from({ length: 4 }, (_, index) => `SEM-${String(index + 1).padStart(2, "0")}`),
  ...QUALITY.redlines.map((rule) => rule.id),
];

const DEFAULT_DOCS_ROOT = ".cospowers/docs";

function createFixture(runId = RUN_ID, { chapters = CHAPTER_FILES, titles = CHAPTER_TITLES, requirementChapter = 2, docsRoot = DEFAULT_DOCS_ROOT } = {}) {
  const project = mkdtempSync(join(tmpdir(), "sysreq-workflow-"));
  if (docsRoot !== DEFAULT_DOCS_ROOT) {
    mkdirSync(join(project, ".cospowers"), { recursive: true });
    writeFileSync(join(project, ".cospowers", "cospowers.config.json"),
      JSON.stringify({ version: "1.0", kind: "cospowers-config", paths: { docsRoot } }, null, 2));
  }
  const stage = join(project, ...docsRoot.split("/"), "2-system-requirements");
  const runRoot = join(stage, "internal", runId);
  const candidate = join(runRoot, "candidate");
  const context = join(runRoot, "requirements-context.md");
  const plan = join(runRoot, "plan.md");
  const evaluation = join(runRoot, "system-requirement-evaluation.md");
  const formal = join(stage, "output", runId);
  const requirementInput = join(stage, "input/requirement-input.md");
  const templatePath = join(stage, "input/system-requirement-template.md");
  const qualityPath = join(project, ".cospowers/rules/2-system-requirements/quality-rules.json");
  mkdirSync(candidate, { recursive: true });
  mkdirSync(dirname(requirementInput), { recursive: true });
  mkdirSync(dirname(qualityPath), { recursive: true });
  mkdirSync(join(stage, "output"), { recursive: true });
  writeFileSync(qualityPath, JSON.stringify(QUALITY, null, 2));
  writeFileSync(requirementInput, "# Requirement Input\n\n为当前项目形成可验证的系统需求。\n");
  writeFileSync(templatePath, ["# 系统需求规格说明书", "", "## 摘要", "", "填写摘要。", "", ...titles.flatMap((title) => [`# ${title}`, "", `填写${title}。`, ""])].join("\n"));
  writeFileSync(context, [
    "# Requirements Context",
    `runId: ${runId}`,
    "runMode: interactive",
    `requirementInput: ${requirementInput}`,
    `templatePath: ${templatePath}`,
    `candidateRoot: ${candidate}`,
    `outputRoot: ${formal}`,
    "frontier: none",
    "grillResult: user_confirmed",
    "authorability: passed",
    "",
    "## 已确认目标",
    "形成可验证的系统需求。",
    "",
  ].join("\n"));
  chapters = [...chapters];
  const split = Math.ceil(chapters.length / 2);
  writeFileSync(plan, [
    "# Plan",
    `Run ID: ${runId}`,
    `Candidate Root: ${candidate}`,
    "",
    "| Task ID | 负责文件 | 依赖 Task | 写作目标 | Context/Evidence | 完成条件 | 跨章交接 |",
    "|---|---|---|---|---|---|---|",
    `| W1 | index.md, ${chapters.slice(0, split).join(", ")} | - | 完成首组文件 | 已确认目标 | 文件完整 | 统一术语 |`,
    `| W2 | ${chapters.slice(split).join(", ")} | - | 完成后组文件 | 已确认目标 | 文件完整 | 统一术语 |`,
    "",
  ].join("\n"));
  writeFileSync(join(candidate, "index.md"), ["# 系统需求规格说明书", "", ...chapters.map((name, index) => `- [第${index + 1}章](${name})`), ""].join("\n"));
  for (const [index, name] of chapters.entries()) {
    const heading = index === requirementChapter ? "## REQ-001 核心能力" : `## 内容 ${index + 1}`;
    writeFileSync(join(candidate, name), `# ${titles[index]}\n\n${heading}\n\n这是完整且可验证的系统需求内容。\n`);
  }
  return { project, stage, runId, runRoot, candidate, context, plan, evaluation, formal, requirementInput, templatePath, qualityPath, chapters };
}

function bindEvaluation(fixture) {
  return JSON.parse(execFileSync(process.execPath, [
    join(SCRIPTS, "check-evaluation.mjs"),
    fixture.evaluation,
    fixture.candidate,
    "--bind",
  ], { encoding: "utf8" }));
}

function progress(fixture, ...args) {
  return JSON.parse(execFileSync(process.execPath, [join(SCRIPTS, "run-progress.mjs"), fixture.runRoot, ...args], { encoding: "utf8" }));
}

function checkpointFixture(t) {
  const titles = ["需求边界", "约束与验收"];
  const chapters = titles.map((title, i) => `ch${String(i + 1).padStart(2, "0")}-${title}.md`);
  const fixture = createFixture(RUN_ID, { titles, chapters, requirementChapter: 0 });
  writeFileSync(join(dirname(fixture.qualityPath), "review-partitions.json"), readFileSync(join(MASTER_RULES_ROOT, "review-partitions.json")));
  t.after(() => rmSync(fixture.project, { recursive: true, force: true }));
  return fixture;
}

function report(fixture, rows = expectedIds) {
  return [
    "# 系统需求质量评估报告",
    "",
    "Status: passed",
    "Score: 100",
    "Grade: A",
    `Run ID: ${fixture.runId}`,
    "Round: 1",
    "",
    "## Checklist",
    "",
    "| ID | Outcome | Evidence | Details |",
    "|---|---|---|---|",
    ...rows.map((id) => `| ${id} | passed | candidate | 已核验并满足规则 |`),
    "",
    "## Open Findings",
    "",
    "无。",
    "",
  ].join("\n");
}

test("lean workflow validates a Writer DAG, binds the evaluated version, and publishes", () => {
  const fixture = createFixture();
  const plan = JSON.parse(execFileSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), fixture.plan, fixture.context, fixture.candidate], { encoding: "utf8" }));
  assert.equal(plan.writerCount, 2);
  assert.deepEqual(plan.tasks, [
    { id: "W1", files: ["index.md", ...fixture.chapters.slice(0, 4)], dependencies: [] },
    { id: "W2", files: fixture.chapters.slice(4), dependencies: [] },
  ]);
  assert.deepEqual(plan.waves, [["W1", "W2"]]);
  writeFileSync(fixture.evaluation, report(fixture));
  assert.doesNotMatch(readFileSync(fixture.evaluation, "utf8"), /Context Hash|TR2 Hash/);
  const evaluated = bindEvaluation(fixture);
  assert.equal(evaluated.checklistCount, expectedIds.length);
  assert.match(readFileSync(fixture.evaluation, "utf8"), new RegExp(`<!-- evaluation-binding: run=${RUN_ID};`));
  const wrongOutput = spawnSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), fixture.candidate, fixture.evaluation, `${fixture.formal}-wrong`], { encoding: "utf8" });
  assert.notEqual(wrongOutput.status, 0);
  assert.match(wrongOutput.stderr, /FORMAL_PATH/);
  const published = JSON.parse(execFileSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), fixture.candidate, fixture.evaluation, fixture.formal], { encoding: "utf8" }));
  assert.equal(published.status, "published");
});

test("legacy confirmedTr1 contexts remain recoverable", () => {
  const fixture = createFixture("2026-08-17-example-project-03");
  writeFileSync(fixture.context, readFileSync(fixture.context, "utf8")
    .replace("requirementInput:", "confirmedTr1:"));
  assert.doesNotThrow(() => execFileSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), fixture.plan, fixture.context, fixture.candidate]));
  writeFileSync(fixture.evaluation, report(fixture));
  assert.equal(bindEvaluation(fixture).status, "valid");
});

test("checks reject invalid plans, incomplete reports, placeholders, and stale bindings", () => {
  const fixture = createFixture();
  const autorunContext = readFileSync(fixture.context, "utf8")
    .replace("runMode: interactive", "runMode: autorun")
    .replace("grillResult: user_confirmed", "grillResult: autorun_proxy");
  writeFileSync(fixture.context, autorunContext);
  assert.doesNotThrow(() => execFileSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), fixture.plan, fixture.context, fixture.candidate]));
  const relativePaths = spawnSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), `internal/${RUN_ID}/plan.md`, `internal/${RUN_ID}/requirements-context.md`, `internal/${RUN_ID}/candidate`], { cwd: fixture.stage, encoding: "utf8" });
  assert.notEqual(relativePaths.status, 0);
  assert.match(relativePaths.stderr, /ABSOLUTE_PATH/);
  const legacyFixture = createFixture("run-1");
  const legacyRun = spawnSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), legacyFixture.plan, legacyFixture.context, legacyFixture.candidate], { encoding: "utf8" });
  assert.notEqual(legacyRun.status, 0);
  assert.match(legacyRun.stderr, /RUN_ID/);
  const unnumberedFixture = createFixture("2026-08-17-example-project");
  const unnumberedRun = spawnSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), unnumberedFixture.plan, unnumberedFixture.context, unnumberedFixture.candidate], { encoding: "utf8" });
  assert.notEqual(unnumberedRun.status, 0);
  assert.match(unnumberedRun.stderr, /RUN_ID/);
  const nextRunFixture = createFixture("2026-08-17-example-project-02");
  assert.doesNotThrow(() => execFileSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), nextRunFixture.plan, nextRunFixture.context, nextRunFixture.candidate]));
  writeFileSync(nextRunFixture.evaluation, report(nextRunFixture));
  bindEvaluation(nextRunFixture);
  const nextPublished = JSON.parse(execFileSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), nextRunFixture.candidate, nextRunFixture.evaluation, nextRunFixture.formal], { encoding: "utf8" }));
  assert.equal(nextPublished.status, "published");
  const zeroRunFixture = createFixture("2026-08-17-example-project-00");
  const zeroRun = spawnSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), zeroRunFixture.plan, zeroRunFixture.context, zeroRunFixture.candidate], { encoding: "utf8" });
  assert.notEqual(zeroRun.status, 0);
  assert.match(zeroRun.stderr, /RUN_ID/);
  const wrongOutputRoot = join(fixture.stage, "output/other-run");
  writeFileSync(fixture.context, autorunContext.replace(`outputRoot: ${fixture.formal}`, `outputRoot: ${wrongOutputRoot}`));
  const mismatchedOutput = spawnSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), fixture.plan, fixture.context, fixture.candidate], { encoding: "utf8" });
  assert.notEqual(mismatchedOutput.status, 0);
  assert.match(mismatchedOutput.stderr, /OUTPUT_PATH/);
  writeFileSync(fixture.context, autorunContext);
  const wrongCandidate = resolve(fixture.runRoot, "different-candidate");
  writeFileSync(fixture.context, autorunContext.replace(`candidateRoot: ${fixture.candidate}`, `candidateRoot: ${wrongCandidate}`));
  const mismatchedCandidate = spawnSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), fixture.plan, fixture.context, fixture.candidate], { encoding: "utf8" });
  assert.notEqual(mismatchedCandidate.status, 0);
  assert.match(mismatchedCandidate.stderr, /CONTEXT_PATH/);
  writeFileSync(fixture.context, autorunContext
    .replace("runMode: autorun", "runMode: interactive")
    .replace("grillResult: autorun_proxy", "grillResult: user_confirmed"));

  const openFrontier = readFileSync(fixture.context, "utf8").replace("frontier: none", "frontier: open");
  writeFileSync(fixture.context, openFrontier);
  const unclosedGrill = spawnSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), fixture.plan, fixture.context, fixture.candidate], { encoding: "utf8" });
  assert.notEqual(unclosedGrill.status, 0);
  assert.match(unclosedGrill.stderr, /GRILL_STATE/);
  writeFileSync(fixture.context, openFrontier.replace("frontier: open", "frontier: none"));

  writeFileSync(fixture.plan, readFileSync(fixture.plan, "utf8").replace("| W1 |", "| W5 |"));
  const invalidPlan = spawnSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), fixture.plan, fixture.context, fixture.candidate], { encoding: "utf8" });
  assert.notEqual(invalidPlan.status, 0);
  assert.match(invalidPlan.stderr, /TASK_ID/);
  writeFileSync(fixture.plan, readFileSync(fixture.plan, "utf8").replace("| W5 |", "| W1 |"));

  writeFileSync(fixture.evaluation, report(fixture, expectedIds.slice(1)));
  const incomplete = spawnSync(process.execPath, [join(SCRIPTS, "check-evaluation.mjs"), fixture.evaluation, fixture.candidate], { encoding: "utf8" });
  assert.notEqual(incomplete.status, 0);
  assert.match(incomplete.stderr, /CHECKLIST_COVERAGE/);

  writeFileSync(fixture.evaluation, report(fixture));
  bindEvaluation(fixture);
  const originalRequirementInput = readFileSync(fixture.requirementInput, "utf8");
  writeFileSync(fixture.requirementInput, `${originalRequirementInput}\n输入在评审后发生变更。\n`);
  const staleInput = spawnSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), fixture.candidate, fixture.evaluation, fixture.formal], { encoding: "utf8" });
  assert.notEqual(staleInput.status, 0);
  assert.match(staleInput.stderr, /EVALUATION_STALE/);
  writeFileSync(fixture.requirementInput, originalRequirementInput);

  const originalTemplate = readFileSync(fixture.templatePath, "utf8");
  writeFileSync(fixture.templatePath, `${originalTemplate}\n模板在评审后发生变更。\n`);
  const staleTemplate = spawnSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), fixture.candidate, fixture.evaluation, fixture.formal], { encoding: "utf8" });
  assert.notEqual(staleTemplate.status, 0);
  assert.match(staleTemplate.stderr, /EVALUATION_STALE/);
  writeFileSync(fixture.templatePath, originalTemplate);

  writeFileSync(fixture.context, `${readFileSync(fixture.context, "utf8")}\n补充上下文。\n`);
  const staleContext = spawnSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), fixture.candidate, fixture.evaluation, fixture.formal], { encoding: "utf8" });
  assert.notEqual(staleContext.status, 0);
  assert.match(staleContext.stderr, /EVALUATION_STALE/);

  writeFileSync(fixture.context, readFileSync(fixture.context, "utf8").replace("\n补充上下文。\n", ""));
  const chapter = resolve(fixture.candidate, CHAPTER_FILES[1]);
  writeFileSync(chapter, `${readFileSync(chapter, "utf8")}\n候选内容变化。\n`);
  const staleCandidate = spawnSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), fixture.candidate, fixture.evaluation, fixture.formal], { encoding: "utf8" });
  assert.notEqual(staleCandidate.status, 0);
  assert.match(staleCandidate.stderr, /EVALUATION_STALE/);

  writeFileSync(chapter, `${readFileSync(chapter, "utf8")}\nTODO\n`);
  const placeholder = spawnSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), fixture.candidate], { encoding: "utf8" });
  assert.notEqual(placeholder.status, 0);
  assert.match(placeholder.stderr, /PLACEHOLDER/);

  const labelFixture = createFixture("2026-08-17-example-project-04");
  writeFileSync(join(labelFixture.candidate, "index.md"), `${readFileSync(join(labelFixture.candidate, "index.md"), "utf8")}\n> **[AI读取引导]** 固定阅读引导。\n> **[本章要点]** 固定章节说明。\n`);
  assert.doesNotThrow(() => execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), labelFixture.candidate]));
  writeFileSync(join(labelFixture.candidate, labelFixture.chapters[0]), `${readFileSync(join(labelFixture.candidate, labelFixture.chapters[0]), "utf8")}\n*[待填写内容]*\n`);
  const unresolved = spawnSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), labelFixture.candidate], { encoding: "utf8" });
  assert.notEqual(unresolved.status, 0);
  assert.match(unresolved.stderr, /PLACEHOLDER/);

});

test("findings are executable and Critical, Error, or user decisions cannot pass", () => {
  const fixture = createFixture();
  const warningReport = report(fixture)
    .replace("Score: 100", "Score: 98.8")
    .replace("| REQ-24 | passed |", "| REQ-24 | failed |")
    .replace("无。", `| Finding ID | Rule ID | Severity | Route | Affected Files | Description |\n|---|---|---|---|---|---|\n| ISSUE-001 | REQ-24 | Warning | repair | ${fixture.chapters[2]} | 一项功能约束缺少明确强度标记 |`);
  writeFileSync(fixture.evaluation, warningReport);
  const checked = bindEvaluation(fixture);
  assert.equal(checked.reportStatus, "passed");
  const warningPublished = JSON.parse(execFileSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), fixture.candidate, fixture.evaluation, fixture.formal], { encoding: "utf8" }));
  assert.equal(warningPublished.status, "published");

  const userDecisionReport = warningReport
    .replace("Status: passed", "Status: failed")
    .replace("| Warning | repair |", "| Warning | user_decision |");
  writeFileSync(fixture.evaluation, userDecisionReport.replace("Status: failed", "Status: passed"));
  const falsePass = spawnSync(process.execPath, [join(SCRIPTS, "check-evaluation.mjs"), fixture.evaluation, fixture.candidate], { encoding: "utf8" });
  assert.notEqual(falsePass.status, 0);
  assert.match(falsePass.stderr, /STATUS/);
  writeFileSync(fixture.evaluation, userDecisionReport);
  const userDecision = bindEvaluation(fixture);
  assert.equal(userDecision.reportStatus, "failed");
  const unpublished = spawnSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), fixture.candidate, fixture.evaluation, fixture.formal], { encoding: "utf8" });
  assert.notEqual(unpublished.status, 0);
  assert.match(unpublished.stderr, /QUALITY_GATE/);

  const criticalReport = report(fixture)
    .replace("Status: passed", "Status: failed")
    .replace("Score: 100", "Score: 86")
    .replace("Grade: A", "Grade: B")
    .replace("| REQ-05 | passed |", "| REQ-05 | failed |")
    .replace("无。", `| Finding ID | Rule ID | Severity | Route | Affected Files | Description |\n|---|---|---|---|---|---|\n| ISSUE-001 | REQ-05 | Critical | repair | ${fixture.chapters[2]} | ch03 缺少完整需求；补齐需求正文 |`);
  writeFileSync(fixture.evaluation, criticalReport);
  const critical = JSON.parse(execFileSync(process.execPath, [join(SCRIPTS, "check-evaluation.mjs"), fixture.evaluation, fixture.candidate], { encoding: "utf8" }));
  assert.equal(critical.reportStatus, "failed");

  writeFileSync(fixture.evaluation, report(fixture).replace("无。", `| Finding ID | Rule ID | Severity | Route | Affected Files | Description |\n|---|---|---|---|---|---|\n| ISSUE-999 | REQ-05 | Critical | repair | ${fixture.chapters[2]} | 未关联 failed 条目的严重问题 |`));
  const unlinked = spawnSync(process.execPath, [join(SCRIPTS, "check-evaluation.mjs"), fixture.evaluation, fixture.candidate], { encoding: "utf8" });
  assert.notEqual(unlinked.status, 0);
  assert.match(unlinked.stderr, /FINDING_COVERAGE/);
});

test("candidate files and chapter names follow the current template instead of a built-in list", () => {
  const titles = Array.from({ length: 3 }, (_, index) => `模板章节${index + 1}`);
  const chapters = titles.map((title, index) => `ch${String(index + 1).padStart(2, "0")}-${title}.md`);
  const fixture = createFixture(RUN_ID, {
    chapters,
    titles,
    requirementChapter: 1,
  });
  const checkedPlan = JSON.parse(execFileSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), fixture.plan, fixture.context, fixture.candidate], { encoding: "utf8" }));
  assert.deepEqual(new Set(checkedPlan.files), new Set(["index.md", ...chapters]));
  assert.doesNotThrow(() => execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), fixture.candidate]));

  writeFileSync(fixture.plan, readFileSync(fixture.plan, "utf8").replace(chapters[0], chapters[0].slice(2)));
  const unprefixedPlan = spawnSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), fixture.plan, fixture.context, fixture.candidate], { encoding: "utf8" });
  assert.notEqual(unprefixedPlan.status, 0);
  assert.match(unprefixedPlan.stderr, /CHAPTER_FILE_NAME/);

  const baseline = createFixture();
  const index = resolve(baseline.candidate, "index.md");
  writeFileSync(index, readFileSync(index, "utf8").replace("[第3章]", "[功能需求]"));
  assert.doesNotThrow(() => execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), baseline.candidate]));
  renameSync(resolve(baseline.candidate, CHAPTER_FILES[3]), resolve(baseline.candidate, "ch04.md"));
  const checked = spawnSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), baseline.candidate], { encoding: "utf8" });
  assert.notEqual(checked.status, 0);
  assert.match(checked.stderr, /UNEXPECTED_FILE/);
});

test("parenthesized chapter links pass through publication while missing targets still fail", t => {
  const titles = ["约束(DFX)", "边界(扩展(V2))"];
  const chapters = titles.map((title, index) => `ch${String(index + 1).padStart(2, "0")}-${title}.md`);
  const fixture = createFixture(RUN_ID, { chapters, titles, requirementChapter: 0 });
  t.after(() => rmSync(fixture.project, { recursive: true, force: true }));
  execFileSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), fixture.plan, fixture.context, fixture.candidate]);
  const indexPath = join(fixture.candidate, "index.md");
  for (const escaped of [false, true]) {
    const links = chapters.map(name => {
      const target = escaped ? name.replace(/[()]/g, "\\$&") : name;
      return `[章节](${target}#内容)`;
    });
    writeFileSync(indexPath, `# 系统需求\r\n${links.join("\r\n")}\r\n`);
    assert.doesNotThrow(() => execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), fixture.candidate]));
  }
  writeFileSync(fixture.evaluation, report(fixture));
  bindEvaluation(fixture);
  const published = JSON.parse(execFileSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), fixture.candidate, fixture.evaluation, fixture.formal], { encoding: "utf8" }));
  assert.equal(published.status, "published");

  const chapterPath = join(fixture.candidate, chapters[0]);
  const original = readFileSync(chapterPath, "utf8");
  writeFileSync(chapterPath, `${original}\n[缺失引用](不存在(DFX).md)\n`);
  const broken = spawnSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), fixture.candidate], { encoding: "utf8" });
  assert.notEqual(broken.status, 0);
  assert.match(broken.stderr, /BROKEN_LINK/);
  writeFileSync(chapterPath, original);
  writeFileSync(indexPath, `# 系统需求\n[唯一链接](${chapters[0]})\n`);
  const incomplete = spawnSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), fixture.candidate], { encoding: "utf8" });
  assert.notEqual(incomplete.status, 0);
  assert.match(incomplete.stderr, /INDEX_COVERAGE/);
});

test("cold processes resume only acknowledged Writers and then continue assembly", t => {
  const f = checkpointFixture(t);
  assert.equal(progress(f).nextAction, "context");
  assert.equal(progress(f, "plan").nextAction, "plan");
  const plan = JSON.parse(execFileSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), f.plan, f.context, f.candidate], { encoding: "utf8" }));
  for (const task of plan.tasks) {
    const root = join(f.runRoot, "writers", task.id);
    mkdirSync(root, { recursive: true });
    for (const file of task.files) renameSync(join(f.candidate, file), join(root, file));
  }
  assert.deepEqual(progress(f).remainingWriterTaskIds, ["W1", "W2"]);
  progress(f, "writers", "W1");
  assert.deepEqual(progress(f).remainingWriterTaskIds, ["W2"]);
  const lastFile = join(f.runRoot, "writers", "W2", plan.tasks[1].files[0]);
  const original = readFileSync(lastFile, "utf8");
  writeFileSync(lastFile, " ");
  const incomplete = spawnSync(process.execPath, [join(SCRIPTS, "run-progress.mjs"), f.runRoot, "writers", "W2"], { encoding: "utf8" });
  assert.notEqual(incomplete.status, 0);
  assert.deepEqual(progress(f).completedWriterTaskIds, ["W1"]);
  writeFileSync(lastFile, original);
  progress(f, "writers", "W2");
  assert.equal(progress(f).nextAction, "integrate");
  assert.equal(progress(f, "writers", "W2").nextAction, "integrate");
  execFileSync(process.execPath, [join(SCRIPTS, "assemble-candidate.mjs"), f.candidate]);
  assert.equal(progress(f).nextAction, "integrate"); // 复制不是整合完成。
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  assert.equal(progress(f).nextAction, "verify");
  assert.equal("verifyRound" in JSON.parse(readFileSync(join(f.runRoot, "run-progress.json"), "utf8")), false);
});

test("review interruptions reserve new directories and repair progress does not reset its budget", t => {
  const f = checkpointFixture(t);
  progress(f);
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  const first = progress(f, "review");
  assert.equal(first.round, 1);
  writeFileSync(first.reviewPaths[0], "第一轮未完成的报告");
  assert.equal(progress(f).nextAction, "verify");
  const second = progress(f, "review");
  assert.equal(second.round, 2);
  assert.equal(readFileSync(first.reviewPaths[0], "utf8"), "第一轮未完成的报告");
  for (const file of second.reviewPaths) writeFileSync(file, `Run ID: ${f.runId}\nRound: 2\n待定点修复的问题。`);
  progress(f, "repair");
  assert.equal(progress(f).nextAction, "repair");
  assert.deepEqual(progress(f).repairSource, second.reviewPaths);
  assert.equal(progress(f, "repair").repairRounds, 0);
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  assert.equal(progress(f).repairRounds, 1);
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  assert.equal(progress(f).repairRounds, 1);
  progress(f, "review");
  progress(f, "repair");
  progress(f, "needs_finalize");
  assert.equal(progress(f).repairRounds, 1);
  progress(f, "repair");
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  assert.equal(progress(f).repairRounds, 2);
  assert.equal(progress(f, "repair").nextAction, "finalize");
  const failed = report(f).replace("Status: passed", "Status: failed").replace("Round: 1", "Round: 3")
    .replace("| PRE-01 | passed |", "| PRE-01 | failed |")
    .replace("无。", "| Finding ID | Rule ID | Severity | Route | Affected Files | Description |\n|---|---|---|---|---|---|\n| ISSUE-001 | PRE-01 | Error | repair | index.md | 摘要内容缺失，需要补齐 |\n");
  writeFileSync(f.evaluation, failed);
  bindEvaluation(f);
  assert.equal(progress(f).nextAction, "blocked");
  assert.equal(progress(f).repairRounds, 2);
  writeFileSync(f.evaluation, failed.replace("| Error | repair |", "| Error | user_decision |"));
  bindEvaluation(f);
  assert.equal(progress(f).nextAction, "grill");
});

test("bound report and preview choice survive restart without authorizing publication", t => {
  const f = checkpointFixture(t);
  progress(f, "--preview");
  writeFileSync(f.evaluation, report(f));
  bindEvaluation(f);
  assert.equal(progress(f).nextAction, "preview");
  const denied = spawnSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), f.candidate, f.evaluation, f.formal], { encoding: "utf8" });
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /PREVIEW_ONLY/);
  progress(f, "--publish");
  const published = JSON.parse(execFileSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), f.candidate, f.evaluation, f.formal], { encoding: "utf8" }));
  assert.equal(published.status, "published");
  assert.equal(progress(f).nextAction, "publish");
  const repeated = JSON.parse(execFileSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), f.candidate, f.evaluation, f.formal], { encoding: "utf8" }));
  assert.equal(repeated.status, "unchanged");
  writeFileSync(f.context, readFileSync(f.context, "utf8") + "\n补充了事实。\n");
  assert.equal(progress(f).nextAction, "verify");
});

test("read-only checks do not advance progress and reopened decisions return to Context", async t => {
  const f = checkpointFixture(t);
  progress(f);
  const file = join(f.runRoot, "run-progress.json");
  const before = readFileSync(file, "utf8");
  const { checkPlan } = await import("../scripts/check-plan.mjs");
  const { inspectTr2 } = await import("../scripts/check-tr2.mjs");
  checkPlan(f.plan, f.context, f.candidate);
  inspectTr2(f.candidate);
  assert.equal(readFileSync(file, "utf8"), before);
  execFileSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), f.plan, f.context, f.candidate]);
  writeFileSync(f.context, readFileSync(f.context, "utf8").replace("frontier: none", "frontier: open"));
  assert.equal(progress(f).nextAction, "context");
  assert.equal(JSON.parse(readFileSync(file, "utf8")).nextAction, "execute");
  writeFileSync(f.context, readFileSync(f.context, "utf8").replace("frontier: open", "frontier: none"));
  assert.equal(progress(f, "plan").nextAction, "execute");
  writeFileSync(file, "{ interrupted JSON");
  const broken = spawnSync(process.execPath, [join(SCRIPTS, "run-progress.mjs"), f.runRoot], { encoding: "utf8" });
  assert.notEqual(broken.status, 0);
  assert.equal(readFileSync(file, "utf8"), "{ interrupted JSON");
});

test("project-side quality rules are the only evaluation source", () => {
  const fixture = createFixture();
  const projectQuality = fixture.qualityPath;

  writeFileSync(fixture.evaluation, report(fixture));
  const bound = bindEvaluation(fixture);
  assert.equal(bound.qualityPath, projectQuality);

  const relaxed = { ...QUALITY, vNextScoring: { ...QUALITY.vNextScoring, gradeBoundaries: { ...QUALITY.vNextScoring.gradeBoundaries, A: 101 } } };
  writeFileSync(projectQuality, JSON.stringify(relaxed, null, 2));
  writeFileSync(fixture.evaluation, report(fixture));
  const graded = spawnSync(process.execPath, [join(SCRIPTS, "check-evaluation.mjs"), fixture.evaluation, fixture.candidate], { encoding: "utf8" });
  assert.notEqual(graded.status, 0);
  assert.match(graded.stderr, /GRADE/);

  writeFileSync(projectQuality, "{");
  writeFileSync(fixture.evaluation, report(fixture));
  const malformed = spawnSync(process.execPath, [join(SCRIPTS, "check-evaluation.mjs"), fixture.evaluation, fixture.candidate], { encoding: "utf8" });
  assert.notEqual(malformed.status, 0);
  assert.match(malformed.stderr, /QUALITY_RULES/);
});

test("stage artifacts follow paths.docsRoot while project-side rules stay at projectRoot", t => {
  // 三段深的 docsRoot：stageRoot 到 projectRoot 不再是固定层数，规则定位必须靠向上查找。
  const fixture = createFixture(RUN_ID, { docsRoot: "build/out/cospowers" });
  t.after(() => rmSync(fixture.project, { recursive: true, force: true }));

  assert.equal(fixture.stage, join(fixture.project, "build/out/cospowers/2-system-requirements"));
  assert.equal(existsSync(join(fixture.project, ".cospowers", "docs")), false);

  writeFileSync(fixture.evaluation, report(fixture));
  const bound = bindEvaluation(fixture);
  assert.equal(bound.qualityPath, fixture.qualityPath);
});

test("Markdown display formatting survives plan, failed evaluation recovery, and publication", t => {
  const f = checkpointFixture(t);
  const decorate = text => text.split("\n").map(line => {
    const item = line.match(/^([A-Za-z][A-Za-z ]*): (.+)$/);
    if (item) return `- **${item[1]}：** \`${item[2]}\``;
    if (line.startsWith("| ")) return line.split("|").map((cell, i, cells) => i > 0 && i < cells.length - 1 ? ` \`${cell.trim()}\` ` : cell).join("|");
    return line;
  }).join("\r\n");
  writeFileSync(f.context, decorate(readFileSync(f.context, "utf8")));
  const formattedPlan = decorate(readFileSync(f.plan, "utf8"))
    .replace(`\`index.md, ${f.chapters[0]}\``, `\`index.md\`, \`${f.chapters[0]}\``);
  writeFileSync(f.plan, formattedPlan);
  progress(f);
  const plan = JSON.parse(execFileSync(process.execPath, [join(SCRIPTS, "check-plan.mjs"), f.plan, f.context, f.candidate], { encoding: "utf8" }));
  assert.equal(plan.tasks[0].id, "W1");
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  progress(f, "review");
  const failed = report(f).replace("Status: passed", "Status: failed")
    .replace("| PRE-01 | passed |", "| PRE-01 | failed |")
    .replace("无。", "| Finding ID | Rule ID | Severity | Route | Affected Files | Description |\n|---|---|---|---|---|---|\n| ISSUE-001 | PRE-01 | Error | repair | index.md | 摘要缺失，应补齐 |\n");
  writeFileSync(f.evaluation, decorate(failed));
  assert.equal(bindEvaluation(f).reportStatus, "failed");
  assert.equal(progress(f).repairSource, f.evaluation);
  const denied = spawnSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), f.candidate, f.evaluation, f.formal], { encoding: "utf8" });
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /QUALITY_GATE/);
  progress(f, "repair");
  const index = join(f.candidate, "index.md");
  writeFileSync(index, readFileSync(index, "utf8") + "\n本轮目标：形成可验证的系统需求；范围以 Context 为准。\n");
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  assert.equal(progress(f).repairRounds, 1);
  const nextReview = progress(f, "review");
  assert.equal(nextReview.round, 2);
  writeFileSync(f.evaluation, decorate(report(f).replace("Round: 1", "Round: 2")).replace("## Checklist", "## **Checklist**"));
  assert.equal(bindEvaluation(f).reportStatus, "passed");
  assert.equal(progress(f).nextAction, "publish");
  const published = JSON.parse(execFileSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), f.candidate, f.evaluation, f.formal], { encoding: "utf8" }));
  assert.equal(published.status, "published");
});

test("encoded and titled chapter links and descriptive labels do not block; real defects do", t => {
  const f = checkpointFixture(t);
  const index = join(f.candidate, "index.md");
  const link = name => `[章节](<${encodeURI(name)}> "章节说明")`;
  const content = `# 系统需求\n*[本章要点]*\n${f.chapters.map(link).join("\n")}\n`;
  writeFileSync(index, content);
  assert.doesNotThrow(() => execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]));
  writeFileSync(f.evaluation, report(f));
  bindEvaluation(f);
  assert.doesNotThrow(() => execFileSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), f.candidate, f.evaluation, f.formal]));
  for (const [addition, code] of [["[缺失](%E4%B8%8D%E5%AD%98%E5%9C%A8.md)", "BROKEN_LINK"], ["[越界](%2e%2e/plan.md)", "BROKEN_LINK"], ["*[待填写内容]*", "PLACEHOLDER"]]) {
    writeFileSync(index, content + addition);
    const checked = spawnSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate], { encoding: "utf8" });
    assert.notEqual(checked.status, 0);
    assert.match(checked.stderr, new RegExp(code));
  }
});

test("repair limit: evaluation event blocks at the cap, needs_finalize needs repair state, extend --by user reopens one round", t => {
  const f = checkpointFixture(t);
  progress(f);
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  const file = join(f.runRoot, "run-progress.json");
  // needs_finalize 不许从 verify 洗状态
  const denied = spawnSync(process.execPath, [join(SCRIPTS, "run-progress.mjs"), f.runRoot, "needs_finalize"], { encoding: "utf8" });
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /needs_finalize 只在修复进行中使用/);
  // 两次修复用完
  for (const round of [1, 2]) {
    const review = progress(f, "review");
    for (const path of review.reviewPaths) writeFileSync(path, `Run ID: ${f.runId}\nRound: ${round}\n阻断项待修。`);
    progress(f, "repair");
    execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  }
  assert.equal(progress(f).repairRounds, 2);
  const third = progress(f, "review");
  for (const path of third.reviewPaths) writeFileSync(path, `Run ID: ${f.runId}\nRound: 3\n仍有阻断项。`);
  // 到上限：repair 只给建议，状态不变
  assert.equal(progress(f, "repair").nextAction, "finalize");
  assert.equal(JSON.parse(readFileSync(file, "utf8")).nextAction, "verify");
  // 报告不通过 → evaluation 事件直接落盘 blocked（第一道门），候选没被改脏
  const failed = report(f).replace("Status: passed", "Status: failed").replace("Round: 1", "Round: 3")
    .replace("| PRE-01 | passed |", "| PRE-01 | failed |")
    .replace("无。", "| Finding ID | Rule ID | Severity | Route | Affected Files | Description |\n|---|---|---|---|---|---|\n| ISSUE-001 | PRE-01 | Error | repair | index.md | 摘要内容缺失，需要补齐 |\n");
  writeFileSync(f.evaluation, failed);
  bindEvaluation(f);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).nextAction, "blocked");
  assert.match(progress(f).reason, /extend --by user/);
  for (const action of [["repair"], ["review"], ["needs_finalize"]]) {
    assert.notEqual(spawnSync(process.execPath, [join(SCRIPTS, "run-progress.mjs"), f.runRoot, ...action], { encoding: "utf8" }).status, 0, action.join(" "));
  }
  // candidate 事件在 blocked 下不递增、不改状态（第二道门）
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).nextAction, "blocked");
  assert.equal(JSON.parse(readFileSync(file, "utf8")).repairRounds, 2);
  // extend 必须带 --by
  assert.notEqual(spawnSync(process.execPath, [join(SCRIPTS, "run-progress.mjs"), f.runRoot, "extend"], { encoding: "utf8" }).status, 0);
  const extended = progress(f, "extend", "--by", "user");
  assert.equal(extended.nextAction, "repair");
  assert.equal(extended.repairLimit, 3);
  assert.equal(extended.extensions.length, 1);
  assert.equal(extended.extensions[0].by, "user");
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  assert.equal(progress(f).repairRounds, 3);
  assert.equal(progress(f).nextAction, "verify");
  // 再次到上限：第四轮 failed 报告仍 blocked
  progress(f, "review");
  assert.equal(progress(f, "repair").nextAction, "finalize");
});

test("gate=finalize redirects repair to finalize until a bound failed evaluation reopens it; old progress files still load", t => {
  const f = checkpointFixture(t);
  progress(f);
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  const file = join(f.runRoot, "run-progress.json");
  // 3.2.14 进度文件：没有 repairLimit/extensions/gate
  const legacy = JSON.parse(readFileSync(file, "utf8"));
  delete legacy.repairLimit; delete legacy.extensions; delete legacy.gate;
  writeFileSync(file, JSON.stringify(legacy, null, 2));
  assert.equal(progress(f).nextAction, "verify");
  const review = progress(f, "review");
  for (const path of review.reviewPaths) writeFileSync(path, `Run ID: ${f.runId}\nRound: 1\n只有 Warning。`);
  // 模拟 gate 结论 finalize
  const state = JSON.parse(readFileSync(file, "utf8"));
  state.gate = { round: 1, nextAction: "finalize", incomplete: [] };
  writeFileSync(file, JSON.stringify(state, null, 2));
  const redirected = progress(f, "repair");
  assert.equal(redirected.nextAction, "finalize");
  assert.match(redirected.reason, /Review Gate 结论为 finalize/);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).nextAction, "verify");
  // 正式报告绑定后 failed（例如 Warning 累计跌破 80）→ 允许修复
  const failed = report(f).replace("Status: passed", "Status: failed")
    .replace("| PRE-01 | passed |", "| PRE-01 | failed |")
    .replace("无。", "| Finding ID | Rule ID | Severity | Route | Affected Files | Description |\n|---|---|---|---|---|---|\n| ISSUE-001 | PRE-01 | Error | repair | index.md | 摘要内容缺失 |\n");
  writeFileSync(f.evaluation, failed);
  bindEvaluation(f);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).nextAction, "repair");
  assert.equal(progress(f, "repair").nextAction, "repair");
  // 修复后新候选清掉 gate
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  assert.equal("gate" in JSON.parse(readFileSync(file, "utf8")), false);
  assert.equal(progress(f).repairRounds, 1);
});

// 发布到 completed 的公共起点：结构检查 → 通过报告绑定 → publish-tr2 published。
function publishedFixture(t) {
  const f = checkpointFixture(t);
  progress(f);
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  writeFileSync(f.evaluation, report(f));
  bindEvaluation(f);
  const published = JSON.parse(execFileSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), f.candidate, f.evaluation, f.formal], { encoding: "utf8" }));
  assert.equal(published.status, "published");
  f.publishedHash = published.tr2Hash;
  f.progressFile = join(f.runRoot, "run-progress.json");
  f.raw = () => JSON.parse(readFileSync(f.progressFile, "utf8"));
  f.publish = () => spawnSync(process.execPath, [join(SCRIPTS, "publish-tr2.mjs"), f.candidate, f.evaluation, f.formal], { encoding: "utf8" });
  return f;
}

test("amend: published run enters amending with the formal copied back; unpublished run is refused readably", t => {
  const f = publishedFixture(t);
  // 候选先被改脏，amend 要把正式目录拷回来覆盖它
  const chapter = join(f.candidate, f.chapters[0]);
  writeFileSync(chapter, `${readFileSync(chapter, "utf8")}\n候选上的野改动。\n`);
  const denied = spawnSync(process.execPath, [join(SCRIPTS, "run-progress.mjs"), f.runRoot, "amend", "--by", "user"], { encoding: "utf8" });
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /amend --by <who> <要求原文>/);
  const amended = progress(f, "amend", "--by", "user", "分页每页上限", "100", "改成", "200");
  assert.equal(amended.nextAction, "amending");
  assert.deepEqual({ n: amended.amendment.n, by: amended.amendment.by, request: amended.amendment.request, baseTr2Hash: amended.amendment.baseTr2Hash },
    { n: 1, by: "user", request: "分页每页上限 100 改成 200", baseTr2Hash: f.publishedHash });
  assert.equal(readFileSync(chapter, "utf8"), readFileSync(join(f.formal, f.chapters[0]), "utf8"));
  // open 不重算 amending，且带回 amendment
  const reopened = progress(f);
  assert.equal(reopened.nextAction, "amending");
  assert.equal(reopened.amendment.request, "分页每页上限 100 改成 200");
  // 修订没发布前再 amend：幂等，不拷正式目录、不动改到一半的候选，新要求并入
  writeFileSync(chapter, `${readFileSync(chapter, "utf8")}\n改到一半。\n`);
  const twice = progress(f, "amend", "--by", "user", "再改一处");
  assert.equal(twice.nextAction, "amending");
  assert.equal(twice.amendment.n, 1);
  assert.equal(twice.amendment.request, "分页每页上限 100 改成 200 / 再改一处");
  assert.match(twice.reason, /并入了当前修订/);
  assert.equal(twice.amendment.baseTr2Hash, f.publishedHash);
  assert.match(readFileSync(chapter, "utf8"), /改到一半。/);
  assert.equal(progress(f, "amend", "--by", "user", "再改一处").amendment.request, "分页每页上限 100 改成 200 / 再改一处", "同一要求不重复追加");
  // 没发布过的 run
  const fresh = checkpointFixture(t);
  progress(fresh);
  const unpublished = spawnSync(process.execPath, [join(SCRIPTS, "run-progress.mjs"), fresh.runRoot, "amend", "--by", "user", "改一处"], { encoding: "utf8" });
  assert.notEqual(unpublished.status, 0);
  assert.match(unpublished.stderr, /还没发布过/);
  assert.equal(progress(fresh).nextAction, "context");
});

test("amend: direct mode republishes the edited candidate over the formal and records the amendment", t => {
  const f = publishedFixture(t);
  progress(f, "amend", "--by", "user", "分页上限 100 改 200");
  const chapter = join(f.candidate, f.chapters[1]);
  writeFileSync(chapter, readFileSync(chapter, "utf8").replace("这是完整且可验证的系统需求内容。", "分页每页上限为 200 条。"));
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  assert.equal(f.raw().nextAction, "amending", "修订中改候选不进 Verify");
  assert.equal(f.raw().repairRounds, 0);
  const result = f.publish();
  assert.equal(result.status, 0, result.stderr);
  const amended = JSON.parse(result.stdout);
  assert.equal(amended.status, "amended");
  assert.equal(amended.mode, "direct");
  assert.equal(amended.amendment, 1);
  assert.deepEqual(amended.changedFiles, [f.chapters[1]]);
  assert.equal(amended.previousTr2Hash, f.publishedHash);
  assert.notEqual(amended.tr2Hash, f.publishedHash);
  // output == candidate，过程目录无残留
  for (const name of ["index.md", ...f.chapters]) assert.equal(readFileSync(join(f.formal, name), "utf8"), readFileSync(join(f.candidate, name), "utf8"), name);
  assert.deepEqual(readdirSync(dirname(f.formal)).filter(name => name.startsWith(".")), []);
  // 进度：历史一条、进行中清空、completed；open 不因报告绑旧候选而重开 Verify
  const state = f.raw();
  assert.equal("amendment" in state, false);
  assert.equal(state.amendments.length, 1);
  assert.equal(state.amendments[0].mode, "direct");
  assert.equal(state.amendments[0].baseTr2Hash, f.publishedHash);
  assert.equal(state.amendments[0].tr2Hash, amended.tr2Hash);
  assert.equal(state.nextAction, "completed");
  assert.equal(progress(f).nextAction, "completed");
  const log = readFileSync(join(f.runRoot, "amendments.md"), "utf8");
  assert.match(log, /^# 修订记录\n/);
  assert.equal(log.match(/^## 修订 1 · /mg).length, 1);
  assert.match(log, /要求：分页上限 100 改 200/);
  assert.match(log, new RegExp(`变更文件：${f.chapters[1]}`));
  assert.match(log, /方式：direct/);
  // 评估报告没被改写，仍绑修订前的候选
  assert.match(readFileSync(f.evaluation, "utf8"), new RegExp(`tr2=${f.publishedHash}`));
  // 再发一次：候选没变 → unchanged
  assert.equal(JSON.parse(f.publish().stdout).status, "unchanged");
  // 第二次修订序号递增，记录两段
  progress(f, "amend", "--by", "user", "再补一条验收");
  writeFileSync(join(f.candidate, "index.md"), `${readFileSync(join(f.candidate, "index.md"), "utf8")}\n补充说明。\n`);
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  const second = JSON.parse(f.publish().stdout);
  assert.equal(second.amendment, 2);
  assert.deepEqual(second.changedFiles, ["index.md"]);
  assert.equal(f.raw().amendments.length, 2);
  assert.equal(readFileSync(join(f.runRoot, "amendments.md"), "utf8").match(/^## 修订 [12] · /mg).length, 2);
});

test("amend: choosing re-review opens a new round and publishes in verify mode once the report binds the amended candidate", t => {
  const f = publishedFixture(t);
  progress(f, "amend", "--by", "user", "改一处并重新评审");
  const chapter = join(f.candidate, f.chapters[0]);
  writeFileSync(chapter, `${readFileSync(chapter, "utf8")}\n修订后的内容。\n`);
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  const review = progress(f, "review");
  assert.equal(review.round, 1);
  assert.equal(review.nextAction, "verify");
  assert.equal(f.raw().nextAction, "verify");
  assert.equal(f.raw().amendment.n, 1, "重新评审期间修订记录留着");
  for (const path of review.reviewPaths) writeFileSync(path, `Run ID: ${f.runId}\nRound: 1\n无阻断项。`);
  writeFileSync(f.evaluation, report(f));
  assert.equal(bindEvaluation(f).reportStatus, "passed");
  assert.equal(progress(f).nextAction, "publish");
  const amended = JSON.parse(f.publish().stdout);
  assert.equal(amended.status, "amended");
  assert.equal(amended.mode, "verify");
  assert.deepEqual(amended.changedFiles, [f.chapters[0]]);
  assert.equal(f.raw().amendments[0].mode, "verify");
  assert.equal("amendment" in f.raw(), false);
  assert.match(readFileSync(join(f.runRoot, "amendments.md"), "utf8"), /方式：verify/);
  // 报告绑定当前候选，open 照常算到 publish → 再发布 unchanged
  assert.equal(progress(f).nextAction, "publish");
  assert.equal(JSON.parse(f.publish().stdout).status, "unchanged");
});

test("amend: without a pending amendment a differing formal still fails FORMAL_EXISTS, and 3.2.15 progress files still open", t => {
  const f = publishedFixture(t);
  const chapter = join(f.candidate, f.chapters[0]);
  writeFileSync(chapter, `${readFileSync(chapter, "utf8")}\n绕过修订的改动。\n`);
  bindEvaluation(f); // 报告重绑到新候选，只剩正式目录不同这一道门
  const denied = f.publish();
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /FORMAL_EXISTS/);
  assert.equal(readFileSync(join(f.formal, f.chapters[0]), "utf8").includes("绕过修订的改动"), false);
  // 3.2.15 进度文件：没有 amendment / amendments
  const legacy = f.raw();
  delete legacy.amendments; delete legacy.amendment;
  writeFileSync(f.progressFile, JSON.stringify(legacy, null, 2));
  assert.equal("amendments" in JSON.parse(readFileSync(f.progressFile, "utf8")), false);
  assert.equal(progress(f).nextAction, "publish");
  assert.deepEqual(progress(f).amendments, []);
  // 老文件上直接 amend 也行
  assert.equal(progress(f, "amend", "--by", "user", "老 run 上的修订").amendment.n, 1);
  assert.equal(readFileSync(chapter, "utf8").includes("绕过修订的改动"), false, "amend 用正式目录覆盖候选");
});

test("amend: a stray file in the formal directory refuses the amend without touching the candidate", t => {
  const f = publishedFixture(t);
  writeFileSync(join(f.formal, ".DS_Store"), "finder junk");
  const before = Object.fromEntries(["index.md", ...f.chapters].map(name => [name, readFileSync(join(f.candidate, name), "utf8")]));
  const denied = spawnSync(process.execPath, [join(SCRIPTS, "run-progress.mjs"), f.runRoot, "amend", "--by", "user", "改一处"], { encoding: "utf8" });
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /正式目录里有计划外的文件 \.DS_Store，先删掉它再修订；候选没有动/);
  assert.deepEqual(readdirSync(f.candidate).sort(), Object.keys(before).sort());
  for (const [name, text] of Object.entries(before)) assert.equal(readFileSync(join(f.candidate, name), "utf8"), text, name);
  assert.equal("amendment" in f.raw(), false);
  assert.equal(progress(f).nextAction, "publish", "候选没脏，open 不落到 integrate");
  rmSync(join(f.formal, ".DS_Store"));
  assert.equal(progress(f, "amend", "--by", "user", "改一处").nextAction, "amending");
});

test("amend: a failed report bound to the amended candidate blocks publication instead of falling back to direct", t => {
  const f = publishedFixture(t);
  progress(f, "amend", "--by", "user", "改一处并重新评审");
  const chapter = join(f.candidate, f.chapters[0]);
  writeFileSync(chapter, `${readFileSync(chapter, "utf8")}\n修订后的内容。\n`);
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  const review = progress(f, "review");
  for (const path of review.reviewPaths) writeFileSync(path, `Run ID: ${f.runId}\nRound: 1\n有阻断项。`);
  const failed = report(f).replace("Status: passed", "Status: failed")
    .replace("| PRE-01 | passed |", "| PRE-01 | failed |")
    .replace("无。", "| Finding ID | Rule ID | Severity | Route | Affected Files | Description |\n|---|---|---|---|---|---|\n| ISSUE-001 | PRE-01 | Error | repair | index.md | 摘要缺失 |\n");
  writeFileSync(f.evaluation, failed);
  assert.equal(bindEvaluation(f).reportStatus, "failed");
  assert.equal(f.raw().nextAction, "repair");
  const denied = f.publish();
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /QUALITY_GATE/);
  assert.match(denied.stderr, /重新评审没有通过（报告绑定的就是这份候选）/);
  assert.equal(readFileSync(join(f.formal, f.chapters[0]), "utf8").includes("修订后的内容"), false, "正式目录不变");
  assert.equal(f.raw().amendment.n, 1, "修订仍在进行中");
  assert.deepEqual(f.raw().amendments, []);
});

test("amend: an overwrite that landed without being recorded is backfilled on the next unchanged publish", t => {
  const f = publishedFixture(t);
  progress(f, "amend", "--by", "user", "改一处");
  const chapter = join(f.candidate, f.chapters[0]);
  writeFileSync(chapter, `${readFileSync(chapter, "utf8")}\n落地但没记账的改动。\n`);
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  // 模拟"覆盖已落地、进度没记"：手工把候选拷进正式目录
  for (const name of readdirSync(f.candidate)) writeFileSync(join(f.formal, name), readFileSync(join(f.candidate, name)));
  const result = JSON.parse(f.publish().stdout);
  assert.equal(result.status, "unchanged");
  assert.notEqual(result.tr2Hash, f.publishedHash);
  const state = f.raw();
  assert.equal("amendment" in state, false);
  assert.equal(state.amendments.length, 1);
  assert.equal(state.amendments[0].mode, "direct");
  assert.equal(state.amendments[0].tr2Hash, result.tr2Hash);
  assert.deepEqual(state.amendments[0].changedFiles, []);
  assert.match(readFileSync(join(f.runRoot, "amendments.md"), "utf8"), /变更文件：未知（发布已落地但当时没记进度/);
  assert.equal(progress(f).nextAction, "completed");
});

test("amend: a new amendment restarts the repair budget so re-review can still repair once", t => {
  const f = publishedFixture(t);
  // 0920 那种 run：发布时修复次数已经超过上限
  const exhausted = f.raw();
  exhausted.repairRounds = 4;
  writeFileSync(f.progressFile, JSON.stringify(exhausted, null, 2));
  const amended = progress(f, "amend", "--by", "user", "改一处并重新评审");
  assert.equal(amended.repairRounds, 0);
  assert.equal(amended.repairLimit, 2, "上限不动");
  assert.equal(amended.amendment.repairRoundsBefore, 4);
  assert.equal(progress(f, "amend", "--by", "user", "再改一处").amendment.repairRoundsBefore, 4, "幂等分支不动计数");
  const chapter = join(f.candidate, f.chapters[0]);
  writeFileSync(chapter, `${readFileSync(chapter, "utf8")}\n修订后的内容。\n`);
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  const review = progress(f, "review");
  for (const path of review.reviewPaths) writeFileSync(path, `Run ID: ${f.runId}\nRound: 1\n有阻断项。`);
  const failed = report(f).replace("Status: passed", "Status: failed")
    .replace("| PRE-01 | passed |", "| PRE-01 | failed |")
    .replace("无。", "| Finding ID | Rule ID | Severity | Route | Affected Files | Description |\n|---|---|---|---|---|---|\n| ISSUE-001 | PRE-01 | Error | repair | index.md | 摘要缺失 |\n");
  writeFileSync(f.evaluation, failed);
  assert.equal(bindEvaluation(f).reportStatus, "failed");
  assert.equal(f.raw().nextAction, "repair", "不是 blocked");
  assert.equal(progress(f, "repair").nextAction, "repair");
  execFileSync(process.execPath, [join(SCRIPTS, "check-tr2.mjs"), f.candidate]);
  assert.equal(f.raw().repairRounds, 1);
  assert.equal(f.raw().nextAction, "verify");
});
