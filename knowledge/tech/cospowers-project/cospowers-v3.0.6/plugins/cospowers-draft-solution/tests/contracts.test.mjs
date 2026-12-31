import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import test from "node:test";

const TEST_ROOT = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = dirname(TEST_ROOT);
const REPO_ROOT = dirname(dirname(PLUGIN_ROOT));
const read = (path) => readFileSync(path, "utf8");

function filesUnder(root) {
  return readdirSync(root).flatMap((name) => {
    const path = join(root, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

test("插件具备入口、命名 Agent、模板与规则", () => {
  for (const path of [
    ".claude-plugin/plugin.json",
    ".codex-plugin/plugin.json",
    "scripts/paths.mjs",
    "skills/cos-draft-solution/SKILL.md",
    "skills/discover-draft-solution-context/SKILL.md",
    "skills/prepare-draft-solution-brief/SKILL.md",
    "skills/execute-draft-solution/SKILL.md",
    "skills/draft-solution-evaluator/SKILL.md",
    "skills/cos-draft-solution/references/authoring-rules.md",
    "skills/cos-draft-solution/references/knowledge-base-discovery.md",
  ]) assert.equal(existsSync(join(PLUGIN_ROOT, path)), true, path);
  const config = JSON.parse(read(join(PLUGIN_ROOT, "cospowers.config.json")));
  assert.equal(
    config.rules && config.rules.knowledgeBaseDiscovery,
    "skills/cos-draft-solution/references/knowledge-base-discovery.md",
    "config.rules.knowledgeBaseDiscovery 必须指向技能名目录下的 references",
  );
  // 配置里的规则路径必须真实可达，避免实现改名后配置与测试各说各话
  for (const [key, relative] of Object.entries(config.rules)) {
    assert.equal(
      existsSync(join(PLUGIN_ROOT, relative)),
      true,
      `config.rules.${key} 不可达：${relative}`,
    );
  }
  for (const path of Object.values(config.templates)) {
    assert.ok(path.startsWith(".cospowers/templates/0-draft-solution/"), path);
    const masterPath = path.replace(".cospowers/", "plugins/cospowers-master/");
    assert.equal(existsSync(join(REPO_ROOT, masterPath)), true, masterPath);
  }
});

test("0 阶段以用户输入启动并写稳定交接", () => {
  const main = read(join(PLUGIN_ROOT, "skills/cos-draft-solution/SKILL.md"));
  assert.match(main, /取得 `projectRoot`、`docsRoot`、`stageRoot` 三个绝对路径/);
  assert.match(main, /用户直接提供的需求原文、需求文件或补充材料/);
  assert.match(main, /solution-brief\.md.*唯一方案语义权威/s);
  assert.match(main, /draft-solution-ref\.json/);
  assert.match(main, /"requirementInput"/);
  assert.match(main, /"draftSolutionPath"/);
  assert.doesNotMatch(main, /confirmed TR1|1\.5-draft-solution|agent-rules/);
});

test("用户确认阶段与 PEV 解耦", () => {
  const main = read(join(PLUGIN_ROOT, "skills/cos-draft-solution/SKILL.md"));
  assert.match(main, /进入用户确认阶段后，之前的阶段流程结束。用户要求修改时，主流程直接修改正式产物，展示修改结果并继续等待用户确认。用户确认后，阶段返回 `completed`。/);
  assert.match(main, /^allowed-tools: .*Write Edit/m);
});

test("Discovery 优先查询知识库再降级 Explore", () => {
  const skill = read(join(PLUGIN_ROOT, "skills/discover-draft-solution-context/SKILL.md"));
  assert.match(skill, /发现知识库/);
  assert.match(skill, /kb\.skill/);
  assert.match(skill, /cosknow:kb-search/);
  assert.match(skill, /kb\.localPath/);
  assert.match(skill, /knowledge-base-discovery\.md/);
  assert.match(skill, /KB 线索/);
  assert.match(skill, /DFX 基线/);
  assert.match(skill, /Skill Agent\(Explore\)/);
  const kbContract = read(join(PLUGIN_ROOT, "skills/cos-draft-solution/references/knowledge-base-discovery.md"));
  assert.match(kbContract, /kb\.skill/);
  assert.match(kbContract, /cosknow:kb-search/);
  assert.match(kbContract, /kb\.localPath/);
  assert.match(kbContract, /doc\/kb\//);
  assert.match(kbContract, /不查询也不生成.*目标实现方案/);
});

test("下游只在 PEV 前条件引用，目录缺失时跳过", () => {
  const files = [
    join(REPO_ROOT, "plugins/cospowers-system-requirements/skills/cos-system-requirement/SKILL.md"),
    join(REPO_ROOT, "plugins/cospowers-overall-design/skills/cos-overall-design/SKILL.md"),
    join(REPO_ROOT, "plugins/cospowers-module-design/skills/cos-module-design/SKILL.md"),
  ];
  for (const file of files) {
    const body = read(file);
    // 措辞由各阶段自定，只锁定语义：同一处条款必须同时声明可缺失、缺失时跳过、且不阻塞主流程
    // 根前缀不参与匹配——产物根可由 paths.docsRoot 配置，钉死 .cospowers/docs 会阻止下游迁移
    const clause = body
      .split(/\r?\n/)
      .find((line) => line.includes("0-draft-solution"));
    assert.ok(clause, `${file} 未条件引用 0-draft-solution`);
    assert.match(clause, /不存在|不可读|缺失/, `${file} 未声明方案初稿目录或引用可缺失`);
    assert.match(clause, /跳过/, `${file} 未声明缺失时跳过`);
    assert.match(clause, /不阻塞/, `${file} 未声明跳过不阻塞主流程`);
  }
});

test("master 注册 draft-incremental，原 incremental 保持存在", () => {
  const hook = read(join(REPO_ROOT, "plugins/cospowers-master/hooks/sync-template.mjs"));
  assert.match(hook, /id: 'incremental'/);
  assert.match(hook, /id: 'draft-incremental'[\s\S]*?'draft-solution'[\s\S]*?'system-requirements'[\s\S]*?'module-design'[\s\S]*?'task-decompose'[\s\S]*?'tdd-init'[\s\S]*?'tdd-coding'/);
  assert.match(hook, /'draft-solution': \{[\s\S]*?entrySkill: 'cos-draft-solution'/);
  for (const marketplacePath of [
    ".claude-plugin/marketplace.json",
    ".codex-plugin/marketplace.json",
  ]) {
    const marketplace = JSON.parse(read(join(REPO_ROOT, marketplacePath)));
    assert.ok(
      marketplace.plugins.some((plugin) => plugin.name === "cospowers-draft-solution"),
      `${marketplacePath} 缺少 cospowers-draft-solution`,
    );
  }
});

test("autorun 动态脚本只在 true 时输出覆盖规则", () => {
  const root = mkdtempSync(join(tmpdir(), "draft-solution-"));
  mkdirSync(join(root, ".cospowers"), { recursive: true });
  const script = join(PLUGIN_ROOT, "skills/cos-draft-solution/scripts/read-autorun-override.mjs");

  writeFileSync(join(root, ".cospowers/stage-config.json"), JSON.stringify({ autorun: false }));
  let result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "");

  writeFileSync(join(root, ".cospowers/stage-config.json"), JSON.stringify({ autorun: true }));
  result = spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /autorun=true/);
});

test("产物根只在 paths.mjs 拼装，其他文件不得自行拼接", () => {
  const pathModule = join(PLUGIN_ROOT, "scripts", "paths.mjs");
  const offenders = filesUnder(PLUGIN_ROOT)
    .filter((path) => !path.startsWith(TEST_ROOT))
    .filter((path) => [".mjs", ".md"].includes(extname(path)) && path !== pathModule)
    .filter((path) => /\.cospowers\/docs|"\.cospowers", "docs"/.test(read(path)));
  assert.deepEqual(offenders, []);
});

test("入口下发 projectRoot 与 stageRoot，子任务按原值使用", () => {
  const main = read(join(PLUGIN_ROOT, "skills/cos-draft-solution/SKILL.md"));
  assert.match(main, /node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/paths\.mjs"/);
  assert.match(main, /三个绝对路径[\s\S]*不自行向上查找项目根或改拼路径/);
  // 四个调度点中只有 evaluator 不读项目侧文件，其余三个都要收到两个根
  assert.match(main, /discovery`，只传绝对 `projectRoot`、`stageRoot`/);
  assert.match(main, /prepare`，传入绝对 `projectRoot` 和 `stageRoot`/);
  assert.match(main, /execute`，传入绝对 `projectRoot`、`stageRoot`/);

  const consumers = [
    "skills/discover-draft-solution-context/SKILL.md",
    "skills/prepare-draft-solution-brief/SKILL.md",
    "skills/execute-draft-solution/SKILL.md",
    "skills/cos-draft-solution/references/knowledge-base-discovery.md",
  ];
  for (const path of consumers) {
    const body = read(join(PLUGIN_ROOT, path));
    // 查消费形式而不是声明标记：只写「接收 projectRoot」却不用，等于没收到
    assert.match(body, /<projectRoot>\//, path);
    assert.doesNotMatch(body, /绑定 `\.cospowers\/docs/, path);
  }
});
