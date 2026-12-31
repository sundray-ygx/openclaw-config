import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const PLUGIN_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SCRIPTS = join(PLUGIN_ROOT, "scripts");

const CONFIG = {
  version: "1.0",
  kind: "cospowers-stage-config",
  autorun: false,
  default: "agile-iteration",
  sops: [{ id: "agile-iteration", name: "敏捷迭代", stages: ["align", "spec", "implement"] }],
  stages: {
    align: { name: "需求对齐", entrySkill: "wayfinder" },
    spec: { name: "规格与场景", entrySkill: "to-spec" },
    implement: { name: "实现", entrySkill: "implement" },
  },
};

function project(config = CONFIG) {
  const dir = mkdtempSync(join(tmpdir(), "cos-master-"));
  mkdirSync(join(dir, ".cospowers"), { recursive: true });
  writeFileSync(join(dir, ".cospowers", "stage-config.json"), JSON.stringify(config, null, 2));
  // 预置 rules/templates：模拟真实项目 SessionStart 已初始化后的状态，
  // 使 pilot 的环境自举检查通过（sync-template.mjs 只补缺失文件，不覆盖已有内容）
  cpSync(join(PLUGIN_ROOT, "rules"), join(dir, ".cospowers", "rules"), { recursive: true });
  cpSync(join(PLUGIN_ROOT, "templates"), join(dir, ".cospowers", "templates"), { recursive: true });
  return dir;
}

/** 预置状态文件到固定路径 `.cospowers/stage-state.json`（模拟上游或已立项场景）。 */
function seedState(dir, sopId = "agile-iteration", stages) {
  const defaultStages = {
    align: { status: "pending", entrySkill: "wayfinder" },
    spec: { status: "pending", entrySkill: "to-spec" },
    implement: { status: "pending", entrySkill: "implement" },
  };
  const state = {
    version: "1.0", kind: "cospowers-stage-state", sopId,
    stages: stages ?? defaultStages,
  };
  writeFileSync(join(dir, ".cospowers", "stage-state.json"), JSON.stringify(state, null, 2));
  return state;
}

function run(dir, script, args = [], input = "") {
  if (script === "pilot.mjs" && !/(?:^|\s)(?:-f|--feature)(?:\s|=)/.test(input)) input = `--feature none ${input}`;
  const r = spawnSync(process.execPath, [join(SCRIPTS, script), ...args], {
    cwd: dir,
    input,
    encoding: "utf8",
    // pilot 会经 ensureEnvironment 跑 sync-template.mjs：把 http 代理指向一个没人监听的端口，让 IPD 探测立刻失败、
    // 走「只补缺失」的本地回退，测试才离线且确定（不设代理时它会真的去连 ipd.sangfor.com）
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT, http_proxy: "http://127.0.0.1:1", no_proxy: "", NO_PROXY: "" },
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const state = (dir) => JSON.parse(readFileSync(join(dir, ".cospowers", "stage-state.json"), "utf8"));
const statuses = (dir) => Object.values(state(dir).stages).map((s) => s.status);

test("IPD 交接命令通过 stdin 将含空格的实际路径识别为需求文档", (t) => {
  const dir = project();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const requirementPath = join(dir, "requirement with spaces.md");
  writeFileSync(requirementPath, "actual requirement body");
  // 仓库级交接测试依赖相邻 IPD 插件；执行文档中的命令参数，不经过 Shell 拆词。
  const handoff = readFileSync(join(PLUGIN_ROOT, "..", "cospowers-qianliu-ipd", "skills", "cos-qianliu-ipd", "references", "cos-master-handoff.md"), "utf8");
  const command = handoff.match(/^\s*\/cos-master (.+<requirementPath>.*|<requirementPath>.*)$/m);
  assert.ok(command, "交接文档提供立项命令");
  const input = command[1].trim().replace("<requirementPath>", requirementPath).replace("{sopId}", "agile-iteration").replace("<sopId>", "agile-iteration").replace("<feature>", "ipd-feature");
  const result = run(dir, "pilot.mjs", [], input);
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /已提供需求文档/);
  assert.match(result.out, /23 字符/);
  assert.equal(JSON.parse(readFileSync(join(dir, ".cospowers/ipd-feature/stage-state.json"), "utf8")).sopId, "agile-iteration");
});

test("stage_state 直接读固定状态文件：start/done/fail/reset 与不变量", () => {
  const dir = project();
  seedState(dir);

  let r = run(dir, "stage_state.mjs", ["done", "align"]);
  assert.equal(r.code, 1);
  assert.match(r.err, /不允许 `done`/);

  r = run(dir, "stage_state.mjs", ["start", "spec"]);
  assert.equal(r.code, 1);
  assert.match(r.err, /尚未 `done`/);

  assert.equal(run(dir, "stage_state.mjs", ["start", "align"]).code, 0);
  assert.deepEqual(statuses(dir), ["running", "pending", "pending"]);
  r = run(dir, "stage_state.mjs", ["start", "align"]);
  assert.equal(r.code, 1);

  assert.equal(run(dir, "stage_state.mjs", ["fail", "align", "入口 Skill 返回失败"]).code, 0);
  assert.equal(state(dir).stages.align.error, "入口 Skill 返回失败");
  assert.deepEqual(statuses(dir), ["failed", "pending", "pending"]);

  r = run(dir, "stage_state.mjs", ["next"]);
  assert.equal(JSON.parse(r.out).kind, "failed");

  assert.equal(run(dir, "stage_state.mjs", ["reset", "align"]).code, 0);
  assert.equal(state(dir).stages.align.error, undefined);
  assert.equal(run(dir, "stage_state.mjs", ["start", "align"]).code, 0);
  assert.equal(run(dir, "stage_state.mjs", ["done", "align"]).code, 0);
  assert.deepEqual(statuses(dir), ["done", "pending", "pending"]);
  assert.equal(JSON.parse(run(dir, "stage_state.mjs", ["next"]).out).stageId, "spec");

  r = run(dir, "stage_state.mjs", ["reset", "spec"]);
  assert.equal(r.code, 1, "pending 不可 reset");

  r = run(dir, "stage_state.mjs", ["resume", "spec"]);
  assert.equal(r.code, 1, "pending 不可 resume");

  for (const id of ["spec", "implement"]) {
    run(dir, "stage_state.mjs", ["start", id]);
    run(dir, "stage_state.mjs", ["done", id]);
  }
  assert.equal(JSON.parse(run(dir, "stage_state.mjs", ["next"]).out).kind, "all-done");
  assert.ok(!readdirSync(join(dir, ".cospowers")).some((f) => f.endsWith(".tmp")), "原子写不留临时文件");
  rmSync(dir, { recursive: true, force: true });
});

test("stage_state list 读取固定状态文件（输出 SOP 与进度，不含 feature）", () => {
  const dir = project();
  let r = run(dir, "stage_state.mjs", ["list"]);
  assert.match(r.out, /未发现状态文件/);

  seedState(dir);
  r = run(dir, "stage_state.mjs", ["list"]);
  assert.match(r.out, /SOP `agile-iteration`，进度 0\/3/);
  assert.doesNotMatch(r.out, /feature/);
  rmSync(dir, { recursive: true, force: true });
});

test("损坏的状态顺序被拒绝，不自动修复", () => {
  const dir = project();
  seedState(dir);
  const p = join(dir, ".cospowers", "stage-state.json");
  const s = JSON.parse(readFileSync(p, "utf8"));
  s.stages.spec.status = "done";
  writeFileSync(p, JSON.stringify(s));
  const r = run(dir, "stage_state.mjs", ["next"]);
  assert.equal(r.code, 1);
  assert.match(r.err, /连续前缀/);
  assert.match(run(dir, "pilot.mjs", [], "").out, /主控阻塞[\s\S]*连续前缀/);
  rmSync(dir, { recursive: true, force: true });
});

test("配置校验列出全部问题（含 default 校验）", () => {
  const bad = structuredClone(CONFIG);
  bad.sops.push({ id: "agile-iteration", name: "重复", stages: ["align", "ghost", "align"] });
  bad.stages.spec.entrySkill = "";
  bad.default = "nope";
  const dir = project(bad);
  const r = run(dir, "stage_state.mjs", ["next"]);
  assert.equal(r.code, 1);
  for (const needle of ["id 重复", "`ghost` 不存在", "`align` 重复", "`entrySkill` 必须为非空字符串", "`default` 指向的 SOP `nope` 不存在"]) assert.match(r.err, new RegExp(needle));
  rmSync(dir, { recursive: true, force: true });
});

test("pilot：状态缺失且提供需求时，按 config.default 自动立项并推进第一格", () => {
  const dir = project();
  const r = run(dir, "pilot.mjs", [], "给登录页加上验证码");
  assert.equal(r.code, 0);
  assert.match(r.out, /已立项[\s\S]*SOP `agile-iteration`/);
  assert.match(r.out, /当前阶段：`align`（需求对齐）/);
  assert.ok(existsSync(join(dir, ".cospowers", "stage-state.json")));
  const s = state(dir);
  assert.equal(s.sopId, "agile-iteration");
  assert.deepEqual(Object.values(s.stages).map((x) => x.status), ["pending", "pending", "pending"]);
  assert.equal("feature" in s, false, "状态文件不再包含 feature 字段");
  assert.ok(!existsSync(join(dir, ".cospowers", "request.md")), "不落盘 request.md");
  rmSync(dir, { recursive: true, force: true });
});

test("pilot：状态缺失 + -sop 指定时按该 SOP 立项", () => {
  const cfg = structuredClone(CONFIG);
  cfg.sops.push({ id: "micro", name: "小微", stages: ["implement"] });
  const dir = project(cfg);
  const r = run(dir, "pilot.mjs", [], "-sop micro 需求原文");
  assert.match(r.out, /已立项[\s\S]*SOP `micro`/);
  assert.equal(state(dir).sopId, "micro");
  assert.deepEqual(Object.keys(state(dir).stages), ["implement"]);
  rmSync(dir, { recursive: true, force: true });
});

test("pilot：状态缺失且无需求时阻塞，提示提供需求立项", () => {
  const dir = project();
  const r = run(dir, "pilot.mjs", [], "");
  assert.equal(r.code, 0);
  assert.match(r.out, /主控阻塞[\s\S]*阶段状态文件不存在/);
  assert.match(r.out, /请提供需求立项/);
  assert.ok(!existsSync(join(dir, ".cospowers", "stage-state.json")));
  rmSync(dir, { recursive: true, force: true });
});

test("pilot：状态已存在时提供需求不覆盖，直接按状态推进", () => {
  const dir = project();
  seedState(dir, "agile-iteration", {
    align: { status: "done", entrySkill: "wayfinder" },
    spec: { status: "pending", entrySkill: "to-spec" },
    implement: { status: "pending", entrySkill: "implement" },
  });
  const r = run(dir, "pilot.mjs", [], "需求原文");
  assert.match(r.out, /当前阶段：`spec`/);
  assert.doesNotMatch(r.out, /已立项/);
  assert.equal(state(dir).stages.align.status, "done", "已有进度不被覆盖");
  rmSync(dir, { recursive: true, force: true });
});

test("pilot：提供需求原文时推进，并把需求作为入口 Skill 参数（不落盘 request.md）", () => {
  const dir = project();
  seedState(dir);

  let r = run(dir, "pilot.mjs", [], "给登录页加上验证码\n第二行细节");
  assert.match(r.out, /当前阶段：`align`（需求对齐）/);
  assert.match(r.out, /入口 Skill：`wayfinder`/);
  assert.match(r.out, /stage_state\.mjs" start align/);
  assert.match(r.out, /stage_state\.mjs" done align/);
  assert.match(r.out, /需求：已提供需求原文（\d+ 字符）/);
  assert.match(r.out, /主动向用户问询下一步操作/);
  assert.match(r.out, /进入下一阶段[\s\S]*推进 `spec`/);
  assert.doesNotMatch(r.out, /修改当前阶段/);
  assert.match(r.out, /停止/);
  assert.match(r.out, /超时、被取消/);
  assert.match(r.out, /会进入续跑确认/);
  assert.ok(!existsSync(join(dir, ".cospowers", "request.md")), "不再落盘 request.md");
  assert.ok(existsSync(join(dir, ".cospowers", "rules")) && existsSync(join(dir, ".cospowers", "templates")), "自举补齐 rules/templates");
  assert.ok(r.out.length < 2800, `手动模式提示词应显著缩短，当前 ${r.out.length}`);

  // 断点续跑：无参数直接推进
  // 断点续跑：无参数直接推进
  r = run(dir, "pilot.mjs", [], "");
  assert.match(r.out, /当前阶段：`align`/);
  assert.match(r.out, /需求：未提供/);
  rmSync(dir, { recursive: true, force: true });
});
test("pilot：需求文档路径（文本格式读取；非文本格式阻塞）", () => {
  const dir = project();
  seedState(dir);
  const doc = join(dir, "需求文档.md");
  writeFileSync(doc, "# 需求标题\n\n给登录页加图形验证码\n", "utf8");

  let r = run(dir, "pilot.mjs", [], doc);
  assert.match(r.out, /当前阶段：`align`/);
  assert.match(r.out, /需求：已提供需求文档 `.*需求文档\.md`（\d+ 字符）/);
  assert.ok(!existsSync(join(dir, ".cospowers", "request.md")));

  // 非文本格式文档：阻塞
  const bin = join(dir, "需求.docx");
  writeFileSync(bin, "PK\x03\x04fake", "utf8");
  r = run(dir, "pilot.mjs", [], bin);
  assert.match(r.out, /主控阻塞[\s\S]*不是文本格式/);
  rmSync(dir, { recursive: true, force: true });
});

test("pilot：-sop 与状态文件不一致时阻塞，一致时正常推进", () => {
  const dir = project();
  seedState(dir);

  let r = run(dir, "pilot.mjs", [], "-sop nope 需求原文");
  assert.match(r.out, /主控阻塞[\s\S]*`-sop nope` 与状态文件中的 SOP `agile-iteration` 不一致/);

  r = run(dir, "pilot.mjs", [], "-sop agile-iteration 需求原文");
  assert.match(r.out, /当前阶段：`align`/);
  rmSync(dir, { recursive: true, force: true });
});

test("pilot：推进状态机（续跑确认 / 失败恢复 / 完成报告）", () => {
  const dir = project();
  seedState(dir);

  // running：上次执行未完成，直接续调（不再进入续跑确认）
  run(dir, "stage_state.mjs", ["start", "align"]);
  let r = run(dir, "pilot.mjs", [], "");
  assert.match(r.out, /当前阶段：`align`/);
  assert.match(r.out, /已处于 `running`[\s\S]*续做/);
  assert.doesNotMatch(r.out, /start align/);

  // failed：进入续跑确认，提供「继续执行 / 停止」
  run(dir, "stage_state.mjs", ["fail", "align", "网络不可用"]);
  r = run(dir, "pilot.mjs", [], "");
  assert.match(r.out, /需要用户确认续跑[\s\S]*处于 `failed`[\s\S]*网络不可用/);
  assert.match(r.out, /继续执行该阶段[\s\S]*resume align/);
  assert.match(r.out, /停止/);

  // 继续执行：resume 置回 running 后，pilot 输出续做指令
  run(dir, "stage_state.mjs", ["resume", "align"]);
  assert.equal(state(dir).stages.align.status, "running");
  assert.equal(state(dir).stages.align.error, undefined);
  r = run(dir, "pilot.mjs", [], "");
  assert.match(r.out, /当前阶段：`align`/);
  assert.match(r.out, /已处于 `running`[\s\S]*续做/);

  run(dir, "stage_state.mjs", ["done", "align"]);
  r = run(dir, "pilot.mjs", [], "");
  assert.match(r.out, /当前阶段：`spec`/);
  assert.match(r.out, /align ✅ → spec ○/);

  for (const id of ["spec", "implement"]) {
    run(dir, "stage_state.mjs", ["start", id]);
    run(dir, "stage_state.mjs", ["done", id]);
  }
  r = run(dir, "pilot.mjs", [], "");
  assert.match(r.out, /流程已完成/);
  assert.match(r.out, /SOP `agile-iteration`（敏捷迭代）/);
  assert.match(r.out, /主动向用户问询下一步操作/);
  assert.match(r.out, /开启新流程/);
  assert.doesNotMatch(r.out, /start align/);
  rmSync(dir, { recursive: true, force: true });
});

test("pilot：自动模式输出子 Agent 调度指令并自行续调", () => {
  const auto = structuredClone(CONFIG);
  auto.autorun = true;
  const dir = project(auto);
  seedState(dir);
  const r = run(dir, "pilot.mjs", [], "");
  assert.match(r.out, /模式：自动/);
  assert.match(r.out, /Agent\(subagent_type="general-purpose", run_in_background=false\)/);
  assert.match(r.out, /`run_in_background=false` 为必填参数，不得省略/);
  assert.match(r.out, /无需询问用户/);
  assert.doesNotMatch(r.out, /主动向用户问询下一步操作/);
  rmSync(dir, { recursive: true, force: true });
});

test("SKILL.md 通过带引号 heredoc 把 $ARGUMENTS 交给脚本；cos-setup 已合入删除", () => {
  const md = readFileSync(join(PLUGIN_ROOT, "skills", "cos-master", "SKILL.md"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(md.includes("```!\nnode \"${CLAUDE_PLUGIN_ROOT}/scripts/pilot.mjs\" <<'COS_ARGS_END'\n$ARGUMENTS\nCOS_ARGS_END\n```"), "cos-master 动态块格式");
  assert.match(md, /^name: /m);
  assert.match(md, /allowed-tools: Bash\(node \*\)/);
  assert.ok(!existsSync(join(PLUGIN_ROOT, "skills", "cos-setup")), "cos-setup 已合入 cos-master，不应再存在");
  assert.ok(!existsSync(join(SCRIPTS, "setup.mjs")), "setup.mjs 已合入 pilot.mjs，不应再存在");
});
test("状态文件已存在（外部写入）时 pilot 仍可读取（无 request.md）", () => {
  const dir = project();
  seedState(dir, "agile-iteration");
  const r = run(dir, "pilot.mjs", [], "");
  assert.match(r.out, /当前阶段：`align`/);
  assert.match(r.out, /需求：未提供/);
  rmSync(dir, { recursive: true, force: true });
});

test("环境自举失败时 pilot 阻塞且不创建状态文件", () => {
  // 不用 project()（会预置 rules/templates），构造一个缺 rules/templates 的项目目录
  const dir = mkdtempSync(join(tmpdir(), "cos-master-noplugin-project-"));
  mkdirSync(join(dir, ".cospowers"), { recursive: true });
  const fakePlugin = mkdtempSync(join(tmpdir(), "cos-master-noplugin-"));
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, CLAUDE_PLUGIN_ROOT: fakePlugin };
  const r = spawnSync(process.execPath, [join(SCRIPTS, "pilot.mjs")], { cwd: dir, input: "", encoding: "utf8", env });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /环境自举失败[\s\S]*rules/);
  assert.ok(!existsSync(join(dir, ".cospowers", "stage-state.json")), "阻塞时不创建状态文件");
  rmSync(dir, { recursive: true, force: true });
  rmSync(fakePlugin, { recursive: true, force: true });
});

test("reopen：done → running 记 reopenedAt；非 done 不可 reopen；下游已 done 时状态仍合法", () => {
  const dir = project();
  seedState(dir, "agile-iteration", {
    align: { status: "done", entrySkill: "wayfinder" },
    spec: { status: "done", entrySkill: "to-spec" },
    implement: { status: "pending", entrySkill: "implement" },
  });
  let r = run(dir, "stage_state.mjs", ["reopen", "implement"]);
  assert.equal(r.code, 1, "pending 不可 reopen");
  assert.match(r.err, /不允许 `reopen`/);

  r = run(dir, "stage_state.mjs", ["reopen", "align"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(state(dir).stages.align.status, "running");
  assert.match(state(dir).stages.align.reopenedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(state(dir).stages.spec.status, "done", "下游不动");
  // 修订中的阶段按 done 计入顺序不变量：next 与 pilot 都不阻塞，且下一步就是它
  r = run(dir, "stage_state.mjs", ["next"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(r.out).stageId, "align");
  r = run(dir, "pilot.mjs", [], "");
  assert.match(r.out, /当前阶段：`align`/);
  assert.match(r.out, /修订：阶段已重新打开/);
  assert.doesNotMatch(r.out, /主控阻塞/);
  // 修订完成 → done，回到原来的进度
  assert.equal(run(dir, "stage_state.mjs", ["done", "align"]).code, 0);
  assert.deepEqual(statuses(dir), ["done", "done", "pending"]);
  assert.equal(JSON.parse(run(dir, "stage_state.mjs", ["next"]).out).stageId, "implement");
  rmSync(dir, { recursive: true, force: true });
});

test("pilot -revise：阶段未 done 阻塞；done 时输出修订确认并列出已消费的下游；reopen 后参数区带修订要求", () => {
  const dir = project();
  seedState(dir, "agile-iteration", {
    align: { status: "done", entrySkill: "wayfinder" },
    spec: { status: "running", entrySkill: "to-spec" },
    implement: { status: "pending", entrySkill: "implement" },
  });
  // 没 done 的阶段：说清是什么状态、为什么不能修订、现在该做什么
  let r = run(dir, "pilot.mjs", [], "-revise spec 分页上限 100 改 200");
  assert.match(r.out, /主控阻塞[\s\S]*阶段 `spec`（规格与场景）还在进行，修订只针对已发布产物[^\n]*直接运行 `\/cos-master` 会继续做它/);
  assert.doesNotMatch(r.out, /reopen/);
  r = run(dir, "pilot.mjs", [], "-revise implement 补一条");
  assert.match(r.out, /阶段 `implement`（实现）还没开始/);

  r = run(dir, "pilot.mjs", [], "-revise ghost 改点什么");
  assert.match(r.out, /主控阻塞[\s\S]*没有叫 `ghost` 的阶段[\s\S]*`align`、`spec`、`implement`/);

  r = run(dir, "pilot.mjs", [], "-revise align");
  assert.match(r.out, /主控阻塞[\s\S]*没有写要改什么[\s\S]*-revise align <改动要求>/);

  r = run(dir, "pilot.mjs", [], "-revise align 分页上限 100 改 200");
  assert.match(r.out, /需要用户确认修订[\s\S]*阶段 `align`（需求对齐）已经发布过产物/);
  assert.match(r.out, /修订要求：分页上限 100 改 200/);
  assert.match(r.out, /需求对齐已发布过。你要改的是它的正式产物吗？确认后会重新打开该阶段做修订[^”]*不重跑流程；下游阶段 规格与场景（spec） 已完成，不会重跑/);
  assert.match(r.out, /没有改动任何东西/);
  assert.match(r.out, /stage_state\.mjs" reopen align/);
  assert.match(r.out, /-revise align '分页上限 100 改 200'/);
  assert.match(r.out, /取消/);
  assert.equal(state(dir).stages.align.status, "done", "确认前不改状态");
  assert.doesNotMatch(r.out, /已立项/);

  // 用户确认 → reopen → 再调 -revise：进入阶段指令，参数区首行是修订要求，需求行不被改动要求冒充
  assert.equal(run(dir, "stage_state.mjs", ["reopen", "align"]).code, 0);
  r = run(dir, "pilot.mjs", [], "-revise align 分页上限 100 改 200");
  assert.match(r.out, /当前阶段：`align`/);
  assert.match(r.out, /## 传给入口 Skill 的参数\n- 修订要求：分页上限 100 改 200（对已发布产物的修订[^\n]*不新建 run）/);
  assert.match(r.out, /需求：未提供/);
  assert.match(r.out, /修订：阶段已重新打开/);
  assert.doesNotMatch(r.out, /start align/);
  assert.match(r.out, /-revise <阶段> <改动要求>/);
  rmSync(dir, { recursive: true, force: true });
});

test("pilot 全部 done：带不带文本都只给完成报告与三选项，修订只认 -revise；下游全 pending 不列下游；无状态文件不拿改动要求立项", () => {
  const dir = project();
  seedState(dir, "agile-iteration", {
    align: { status: "done", entrySkill: "wayfinder" },
    spec: { status: "done", entrySkill: "to-spec" },
    implement: { status: "done", entrySkill: "implement" },
  });
  const expectDoneReport = (out) => {
    assert.match(out, /^\*\*✅ 流程已完成\*\*/m);
    // 修订入口是给模型的语义指令：按用户说的产物定阶段，不默认最后一格
    assert.match(out, /修订已发布产物[^\n]*\/cos-master -revise <阶段> <改动要求> -f none[^\n]*不默认最后一个阶段/);
    // 文本是谁带的、想干什么交给模型判断：用户亲口说的改动要求走 -revise，自己续跑带回来的立项需求不提
    assert.match(out, /本次调用带的文本（如有）脚本不当修订要求处理[^\n]*用户刚才亲口说的改动要求[^\n]*自己推进流程时带回来的立项需求/);
    assert.match(out, /开启新流程/);
    assert.doesNotMatch(out, /需要用户确认修订|流程已全部完成|reopen|已立项/);
  };
  expectDoneReport(run(dir, "pilot.mjs", [], "").out);

  // autorun 闭环最后一次自递归、用户流程结束后重敲原命令：都带着立项需求回来。
  // 09-21 曾把「全部 done + 带文本」当修订并默认最后一格（feature-billing-design-auto 轨迹误触），现在一律完成报告
  expectDoneReport(run(dir, "pilot.mjs", [], "我要小调整：分页上限 100 改 200").out);
  const doc = join(dir, "requirement.md");
  writeFileSync(doc, "# 需求\n分页每页上限 100");
  expectDoneReport(run(dir, "pilot.mjs", [], `${doc} -sop agile-iteration`).out);
  assert.deepEqual(statuses(dir), ["done", "done", "done"], "完成报告不改状态");

  // 0920 的真实时点由模型翻译成显式 -revise 进来，阶段由它按用户的话选定，不一定是最后一格
  let r = run(dir, "pilot.mjs", [], "-revise implement 补一条验收");
  assert.match(r.out, /需要用户确认修订[\s\S]*阶段 `implement`（实现）已经发布过产物/);
  assert.doesNotMatch(r.out, /下游阶段|流程已全部完成|流程已完成/);
  r = run(dir, "pilot.mjs", [], "-revise align 我要小调整：分页上限 100 改 200");
  assert.match(r.out, /需要用户确认修订[\s\S]*阶段 `align`（需求对齐）已经发布过产物/);
  assert.match(r.out, /reopen align[\s\S]*-revise align '我要小调整：分页上限 100 改 200'/);
  assert.deepEqual(statuses(dir), ["done", "done", "done"], "确认前不改状态");

  rmSync(join(dir, ".cospowers", "stage-state.json"));
  r = run(dir, "pilot.mjs", [], "-revise align 补一条验收");
  assert.match(r.out, /主控阻塞[\s\S]*还没有流程状态文件[\s\S]*没有任何已发布的阶段可以修订/);
  assert.ok(!existsSync(join(dir, ".cospowers", "stage-state.json")), "改动要求不能拿去立项");
  rmSync(dir, { recursive: true, force: true });
});
