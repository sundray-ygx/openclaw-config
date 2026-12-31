import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const TEST_ROOT = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = dirname(TEST_ROOT);
const REPO_ROOT = dirname(dirname(PLUGIN_ROOT));
const SKILLS_ROOT = join(PLUGIN_ROOT, "skills");
const AGENTS_ROOT = join(PLUGIN_ROOT, "agents");
const MASTER_SYSREQ_ROOT = join(REPO_ROOT, "plugins", "cospowers-master", "rules", "2-system-requirements");
const MASTER_TEMPLATE = join(REPO_ROOT, "plugins", "cospowers-master", "templates", "2-system-requirements", "system-requirement-template.md");
const read = (path) => readFileSync(path, "utf8");
const json = (path) => JSON.parse(read(path));

function filesUnder(root) {
  return readdirSync(root).flatMap((name) => {
    const path = join(root, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

test("plugin publishes only the lean runtime contract", () => {
  const manifest = json(join(PLUGIN_ROOT, ".claude-plugin", "plugin.json"));
  const marketplace = json(join(REPO_ROOT, ".claude-plugin", "marketplace.json"));
  const config = json(join(PLUGIN_ROOT, "cospowers.config.json"));
  // 只校验形状与各位点一致，不钉具体版本号（升版由 CI 的 check-plugin-versions.mjs 负责）
  assert.match(manifest.version, /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/, "版本号要是语义化版本形状");
  assert.equal(config._version, manifest.version);
  assert.equal("integrations" in config, false);
  assert.equal("grillProtocol" in config.rules, false);
  assert.equal(marketplace.plugins.find((item) => item.name === manifest.name).version, manifest.version);
  for (const name of ["paths.mjs", "assemble-candidate.mjs", "run-progress.mjs", "check-evaluation.mjs", "check-plan.mjs", "check-tr2.mjs", "publish-tr2.mjs"]) {
    assert.equal(existsSync(join(PLUGIN_ROOT, "scripts", name)), true);
  }
  assert.deepEqual(readdirSync(AGENTS_ROOT).sort(), ["evaluator.md", "integrator.md", "knowledge-search.md", "plan.md", "writer.md"]);
  assert.equal(existsSync(join(SKILLS_ROOT, "cos-system-requirement", "references", "context-contract.md")), true);
  assert.equal(existsSync(join(SKILLS_ROOT, "system-requirement-evaluator", "references")), false);
  assert.equal(config.templates["system-requirement"], ".cospowers/templates/2-system-requirements/system-requirement-template.md");
  assert.deepEqual(config.review, {
    mechanicalChecks: ".cospowers/rules/2-system-requirements/mechanical-checks.md",
    qualityRules: ".cospowers/rules/2-system-requirements/quality-rules.json",
    partitions: ".cospowers/rules/2-system-requirements/review-partitions.json",
  });
  assert.equal(existsSync(MASTER_TEMPLATE), true);
  assert.deepEqual(readdirSync(MASTER_SYSREQ_ROOT).sort(), ["mechanical-checks.md", "quality-rules.json", "review-partitions.json"]);
  assert.equal(existsSync(join(MASTER_SYSREQ_ROOT, "evaluation")), false);
});

test("runtime instructions have portable names and only Node scripts", () => {
  const runtime = [...filesUnder(SKILLS_ROOT), ...filesUnder(AGENTS_ROOT)].filter((path) => [".md", ".json", ".mjs"].includes(extname(path))).map(read).join("\n");
  assert.doesNotMatch(runtime, /Claude[ -]?Code|Codex/i);
  assert.doesNotMatch(runtime, /\p{Extended_Pictographic}/u);
  assert.doesNotMatch(runtime, /\.cospowers\/rules\/2-system-requirements\/evaluation\//);
  assert.deepEqual(filesUnder(PLUGIN_ROOT).filter((path) => [".py", ".sh", ".ts"].includes(extname(path))), []);
  for (const script of filesUnder(join(PLUGIN_ROOT, "scripts"))) assert.match(read(script), /^#!\/usr\/bin\/env node\n/);
});

test("entry delegates every child phase through one named Agent", () => {
  const entry = read(join(SKILLS_ROOT, "cos-system-requirement", "SKILL.md"));
  for (const name of ["plan", "writer", "integrator", "evaluator"]) {
    assert.match(entry, new RegExp(`Agent\\(cospowers-system-requirements:${name}\\)`));
    assert.match(read(join(AGENTS_ROOT, `${name}.md`)), /^---[\s\S]*skills:\n  - [a-z-]+[\s\S]*完整执行预加载/m);
  }
  assert.match(entry, /Plan、Writer、Integrator 和 Evaluator 始终通过对应的命名 Agent 执行/);
});

test("global and configured partition Reviewers cover every rule once", () => {
  const quality = json(join(MASTER_SYSREQ_ROOT, "quality-rules.json"));
  const partitions = json(join(MASTER_SYSREQ_ROOT, "review-partitions.json")).partitions;
  const evaluator = read(join(SKILLS_ROOT, "system-requirement-evaluator", "SKILL.md"));
  const verify = read(join(SKILLS_ROOT, "cos-system-requirement", "references", "verify-protocol.md"));
  const assigned = partitions.flatMap((item) => item.ruleIds);
  assert.deepEqual(new Set(assigned), new Set(quality.rules.map((rule) => rule.id)));
  assert.equal(new Set(assigned).size, assigned.length);
  assert.match(evaluator, /`global`[^\n]+PRE-01～PRE-11[^\n]+SEM-01～SEM-04[^\n]+全部红线/);
  assert.match(evaluator, /`partition`[^\n]+`review-partitions\.json`[^\n]+全部 `ruleIds`/);
  assert.match(verify, /`scope=global`[\s\S]*`scope=partition`/);
  assert.match(evaluator, /Finalize 模式[\s\S]*不常态通读 `requirementInput` 或其他候选文件/);
  // 3.2.15：路由由 review-gate.mjs 从评审文件计算，Reviewer 不再回传 nextAction。
  assert.match(evaluator, /后继动作由调度方运行 `review-gate\.mjs` 计算/);
  assert.doesNotMatch(evaluator, /并确定 `nextAction`/);
  assert.match(verify, /review-gate\.mjs[\s\S]*`user_decision`[\s\S]*`repair`[\s\S]*`finalize`/);
});

test("template structure is the runtime source of truth", () => {
  const template = read(MASTER_TEMPLATE);
  assert.doesNotMatch(template, /^## 文档元信息\s*$/m);
  assert.doesNotMatch(template, /^## 1\.4\b/m);
  assert.doesNotMatch(template, /^# 8\./m);
  assert.doesNotMatch(template, /^# 9\./m);

  const runtimeInstructions = [...filesUnder(SKILLS_ROOT), ...filesUnder(AGENTS_ROOT)]
    .filter((path) => [".md", ".json"].includes(extname(path)) && !path.includes("/templates/"))
    .map(read)
    .join("\n");
  assert.doesNotMatch(runtimeInstructions, /ch0[1-9]|十文件|十个 Markdown|九个章节|§[0-9]/);
  assert.match(read(join(SKILLS_ROOT, "plan-system-requirements", "SKILL.md")), /文件集只由当前模板推导/);
  assert.match(read(join(SKILLS_ROOT, "cos-system-requirement", "references", "context-contract.md")), /templatePath:/);
});

test("autorun mode remains non-interactive and explicit", () => {
  const root = mkdtempSync(join(tmpdir(), "sysreq-autorun-"));
  const configRoot = join(root, ".cospowers");
  const script = join(SKILLS_ROOT, "cos-system-requirement", "scripts", "read-autorun-override.mjs");
  const entry = read(join(SKILLS_ROOT, "cos-system-requirement", "SKILL.md"));
  mkdirSync(configRoot);
  try {
    assert.doesNotMatch(entry, /\$\{CLAUDE_PROJECT_DIR\}/);
    assert.doesNotMatch(entry, /执行上方脚本|无输出使用交互模式/);
    const options = { cwd: tmpdir(), env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: "utf8" };
    writeFileSync(join(configRoot, "stage-config.json"), '{"autorun":true}');
    const enabled = spawnSync(process.execPath, [script], options);
    assert.equal(enabled.status, 0);
    assert.match(enabled.stdout, /<RUN_MODE>autorun<\/RUN_MODE>[\s\S]*<OVERRIDE>[\s\S]*不得向用户提问/);
    assert.match(enabled.stdout, /下一阶段由调用方/);
    assert.match(enabled.stdout, /完全没有可识别的产品目标时不得模拟需求/);
    writeFileSync(join(configRoot, "stage-config.json"), '{"autorun":false}');
    assert.match(spawnSync(process.execPath, [script], options).stdout, /<RUN_MODE>interactive<\/RUN_MODE>/);
    writeFileSync(join(configRoot, "stage-config.json"), "{");
    const invalid = spawnSync(process.execPath, [script], options);
    assert.equal(invalid.status, 0);
    assert.match(invalid.stdout, /autorun 配置阻塞[\s\S]*不得猜测 autorun 状态或发起用户交互/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("interactive discovery uses the shared grill-with-docs composition", () => {
  const entry = read(join(SKILLS_ROOT, "cos-system-requirement", "SKILL.md"));
  const context = read(join(SKILLS_ROOT, "cos-system-requirement", "references", "context-contract.md"));
  assert.equal(existsSync(join(SKILLS_ROOT, "cos-system-requirement", "references", "grill-protocol.md")), false);
  assert.match(entry, /Skill\(cospowers-master:grill-with-docs\)/);
  assert.match(entry, /Skill\(cospowers-master:grilling\)/);
  assert.match(entry, /Skill\(cospowers-master:domain-modeling\)/);
  assert.match(entry, /`autorun=false`[^\n]+加载并完整执行 `cospowers-master:grill-with-docs`/);
  assert.match(entry, /`autorun=true`[^\n]+不加载 `cospowers-master:grill-with-docs`、`grilling` 或 `domain-modeling`/);
  assert.doesNotMatch(entry, /references\/grill-protocol\.md/);
  assert.match(entry, /使用 `AskUserQuestion`/);
  assert.match(entry, /第一批问题输出前创建或更新 `contextPath`/);
  assert.match(entry, /已加载的 `grill-with-docs`[^。]*确认[\s\S]*`grillResult: user_confirmed`/);
  assert.match(context, /`grill-with-docs` 第一批问题输出前落盘/);
});

test("published output keeps its finish flow and amends through the candidate, never outputRoot directly", () => {
  const entry = read(join(SKILLS_ROOT, "cos-system-requirement", "SKILL.md"));
  const execute = read(join(SKILLS_ROOT, "cos-system-requirement", "references", "execute-protocol.md"));
  const verify = read(join(SKILLS_ROOT, "cos-system-requirement", "references", "verify-protocol.md"));
  const flow = read(join(REPO_ROOT, "docs", "standards", "system-requirements-stage-flow.md"));
  assert.doesNotMatch(entry, /交互模式请求最终确认|确认完成后运行/);
  assert.match(entry, /Evaluation 通过后[\s\S]*直接运行/);
  assert.match(entry, /再按运行模式结束/);
  assert.match(entry, /^allowed-tools: .*Write Edit/m);
  // 3.2.16：发布后修改走脚本承接的修订流程，不再有脚本走不通的"直接修改 outputRoot"。
  assert.match(entry, /^## 修订已发布产物$/m);
  assert.match(entry, /run-progress\.mjs" <runRoot> amend --by user <要求原文>/);
  assert.match(entry, /直接提出修改意见时，按下节「修订已发布产物」处理[^。]*不将修改意见视为确认/);
  assert.match(entry, /\*\*重新评审一轮再发布\*\*/);
  assert.doesNotMatch(entry, /直接修改 `outputRoot`|不支持发布后修订/);
  // 用户不能"一脸蒙"：脚本失败要说做到哪一步、为什么停、下一步能做什么；修订发布后要报改了什么、记在哪、评没评审。
  assert.match(entry, /本节任何脚本失败，都用一段中文告诉用户做到了哪一步、为什么停、现在能做什么，不把 JSON 原样给用户/);
  assert.match(entry, /`check-tr2` 不通过[^\n]*`AskUserQuestion`[^\n]*清空该文件内容但保留文件[^\n]*撤销本次改动/);
  assert.match(entry, /已改 N 个文件[^\n]*已重新发布到[^\n]*amendments\.md[^\n]*本次没有重新评审[^\n]*已通过第 k 轮评审/);
  assert.match(execute, /`amending`[^\n]*修订已发布产物/);
  assert.match(verify, /已发布产物的修订不走本协议的修复路径/);
  assert.match(flow, /发布成功后，以精确 `tr2Path` 路由到总体设计/);
  assert.match(flow, /^### 修订已发布产物$/m);
  assert.match(flow, /amend --by user/);
  assert.doesNotMatch(flow, /直接修改 `outputRoot`/);
  assert.match(verify, /没有 open Critical、Error 或任何 `user_decision`/);
  assert.match(verify, /`reportStatus`[^。]+`passed`[^。]+Warning[^。]+不触发修复或下一轮 Verify[^。]+直接进入发布/);
});

test("runtime never assembles the artifact root outside the path module", () => {
  const pathModule = join(PLUGIN_ROOT, "scripts", "paths.mjs");
  const offenders = filesUnder(PLUGIN_ROOT)
    .filter((path) => !path.startsWith(TEST_ROOT))
    .filter((path) => [".mjs", ".md"].includes(extname(path)) && path !== pathModule)
    .filter((path) => /\.cospowers\/docs|"\.cospowers", "docs"/.test(read(path)));
  assert.deepEqual(offenders, []);
});

test("entry resolves the artifact root and dispatches projectRoot to every child", () => {
  const entry = read(join(SKILLS_ROOT, "cos-system-requirement", "SKILL.md"));
  const pathsCommand = /node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/paths\.mjs"/;
  assert.match(entry, pathsCommand);
  assert.match(entry, /三个绝对路径[\s\S]*不自行向上查找项目根或改拼路径/);

  // 调度面：协议文本漏传 projectRoot 时，子任务只能自己找根，与入口冻结的值分叉。
  for (const name of ["SKILL.md", "references/execute-protocol.md", "references/verify-protocol.md"]) {
    assert.match(read(join(SKILLS_ROOT, "cos-system-requirement", name)), /`projectRoot`/, name);
  }

  // 子 Skill 与 Agent 只消费下发的 projectRoot，不自行解析。
  const children = [
    join(SKILLS_ROOT, "plan-system-requirements", "SKILL.md"),
    join(SKILLS_ROOT, "execute-system-requirements", "SKILL.md"),
    join(SKILLS_ROOT, "integrate-system-requirements", "SKILL.md"),
    join(SKILLS_ROOT, "system-requirement-evaluator", "SKILL.md"),
    join(AGENTS_ROOT, "knowledge-search.md"),
  ];
  for (const path of children) {
    assert.doesNotMatch(read(path), pathsCommand, path);
    assert.match(read(path), /调度方传入[^。]*`projectRoot`/, path);
  }

  // 声明接收不等于真的用上。Evaluator 两种模式各自读规则文件：共享段落声明
  // 根适用于两种模式，Finalize 再在读取处写出字面路径。少任一处，自定义
  // docsRoot 下就有一半流程拿不到根。
  const evaluator = read(join(SKILLS_ROOT, "system-requirement-evaluator", "SKILL.md"));
  assert.match(evaluator, /两种模式的规则文件都从 `<projectRoot>\/\.cospowers\/rules\/2-system-requirements\/` 读取/);
  const finalize = evaluator.slice(evaluator.indexOf("## Finalize 模式"));
  assert.ok(finalize.length > 0, "Finalize 模式");
  assert.match(finalize, /<projectRoot>\//);
});

test("paths.mjs resolves the stage root from paths.docsRoot and falls back silently", t => {
  const cli = join(PLUGIN_ROOT, "scripts", "paths.mjs");
  const configPath = (project) => join(project, ".cospowers", "cospowers.config.json");
  const defaultStage = (project) => join(project, ".cospowers", "docs", "2-system-requirements");
  const run = (project) => JSON.parse(spawnSync(process.execPath, [cli, "--project-root", project], { encoding: "utf8" }).stdout);

  const plain = mkdtempSync(join(tmpdir(), "sysreq-paths-"));
  const custom = mkdtempSync(join(tmpdir(), "sysreq-paths-"));
  t.after(() => {
    rmSync(plain, { recursive: true, force: true });
    rmSync(custom, { recursive: true, force: true });
  });

  mkdirSync(join(plain, ".cospowers"), { recursive: true });
  assert.deepEqual(run(plain), {
    projectRoot: plain,
    docsRoot: join(plain, ".cospowers", "docs"),
    stageRoot: defaultStage(plain),
  });

  mkdirSync(join(custom, ".cospowers"), { recursive: true });
  writeFileSync(configPath(custom), JSON.stringify({ version: "1.0", paths: { docsRoot: "build/out/cospowers" } }));
  const customPaths = run(custom);
  assert.equal(customPaths.docsRoot, join(custom, "build", "out", "cospowers"));
  assert.equal(customPaths.stageRoot, join(custom, "build", "out", "cospowers", "2-system-requirements"));

  for (const docsRoot of ["", "../escape", "/absolute/path", "build//out", ".", " build/out", "C:/escape"]) {
    writeFileSync(configPath(custom), JSON.stringify({ paths: { docsRoot } }));
    assert.equal(run(custom).stageRoot, defaultStage(custom), `docsRoot=${JSON.stringify(docsRoot)}`);
  }

  writeFileSync(configPath(custom), "{");
  assert.equal(run(custom).stageRoot, defaultStage(custom), "malformed config");
});
