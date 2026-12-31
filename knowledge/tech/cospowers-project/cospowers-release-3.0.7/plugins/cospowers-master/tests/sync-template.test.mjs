/**
 * sync-template.mjs 离线测试：
 * - 单测 hooks/sync-lib.mjs 的逐文件计划；
 * - 集成：临时目录里建一个 bare git 仓当 IPD 模板仓库，node:http 起一个假 IPD 接口，
 *   通过 http_proxy 把 hook 对 ipd.sangfor.com 的请求引到假接口（产品代码里没有任何测试开关），全程不碰真实网络。
 * hook 用异步 spawn 跑：假接口跑在本进程事件循环里，spawnSync 会把它卡死。
 */

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { planFiles } from "../hooks/sync-lib.mjs";

const PLUGIN_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HOOK = join(PLUGIN_ROOT, "hooks", "sync-template.mjs");
const PILOT = join(PLUGIN_ROOT, "scripts", "pilot.mjs");

const GIT_ENV = {
  ...process.env, GIT_TERMINAL_PROMPT: "0",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid",
};
const git = (cwd, ...args) => execFileSync("git", args, { cwd, env: GIT_ENV, encoding: "utf8", stdio: "pipe" }).trim();

const RULE_A = "rules/1-user-requirements/a.md";
const RULE_B = "rules/2-system-requirements/b.md";
const TEMPLATE_T = "templates/1-user-requirements/t.md";

const STAGE_CONFIG = {
  version: "1.0", kind: "cospowers-stage-config", autorun: false, default: "micro",
  sops: [{ id: "micro", name: "小微需求", stages: ["micro-design"] }],
  stages: { "micro-design": { name: "微型设计", entrySkill: "cos-micro-design" } },
};
const COS_CONFIG = {
  version: "1.0", kind: "cospowers-config",
  knowledgeArchive: { url: null, apiKey: null },
  env: { GITLAB_TOKEN: "", GITLAB_TOKEN_PATH: "" },
};

const write = (root, rel, content) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
};
const read = (root, rel) => readFileSync(join(root, rel), "utf8");
const readJson = (root, rel) => JSON.parse(read(root, rel));
const manifestPath = (project) => join(project, ".cospowers", ".ipd-sync", "manifest.json");
const manifestOf = (project) => JSON.parse(readFileSync(manifestPath(project), "utf8"));

/** 模板仓库：工作副本 src 提交后推到 bare，hook 只看得到 bare（file:// 才支持 --depth 1）。 */
function templateRepo(root) {
  const src = join(root, "template-src");
  mkdirSync(src);
  git(src, "init", "-q", "-b", "main");
  write(src, RULE_A, "rule A v1\n");
  write(src, RULE_B, "rule B v1\n");
  write(src, TEMPLATE_T, "template T v1\n");
  write(src, "stage-config.json", STAGE_CONFIG);
  write(src, "cospowers.config.json", COS_CONFIG);
  write(src, "tdd-loop-config.json", { version: "1.0", kind: "tdd-loop-config", maxRounds: 3 });
  write(src, "README.md", "not synced\n");
  git(src, "add", "-A");
  git(src, "commit", "-q", "-m", "v1");
  const bare = join(root, "template.git");
  git(root, "clone", "-q", "--bare", src, bare);
  return {
    src,
    url: pathToFileURL(bare).href,
    head: () => git(bare, "rev-parse", "HEAD"),
    push(mutate) {
      mutate(src);
      git(src, "add", "-A");
      git(src, "commit", "-q", "--allow-empty", "-m", "update");
      git(src, "push", "-q", bare, "main");
    },
  };
}

/**
 * 假 IPD：以 HTTP 代理身份收下 hook 发往 ipd.sangfor.com 的请求；get_template 回模板仓库地址，统计命中次数。
 * opts.staleToken：非空时，凡是带该 token 的 get_template 一律回 401（模拟缓存 token 失效）；
 * 换新（session）成功后发新 token，用新 token 的 get_template 才放行。
 * opts.sessionToken：session 接口下发的 IPD token（默认 "ipd-token"）。
 * opts.sessionFails：true 时 session 接口回 401（模拟 access_token 也失效，换新链彻底失败）。
 * opts.templateStatus：get_template 的非 401 状态码（如 403/500），用于验证错误语义细分。
 * opts.templateBody：get_template 的原始响应体（配合 status 200 验证非法 JSON / 空 body）。
 * opts.rejectAllTokens：true 时任何 token 的 get_template 都回 401（模拟换新成功但新 token 仍被拒）。
 */
async function fakeIpd(repo, opts = {}) {
  const hits = { template: 0, session: 0 };
  const freshToken = opts.sessionToken || "ipd-token";
  const server = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    const token = req.headers.token;
    if (req.url.includes("/get_template")) {
      hits.template += 1;
      if ((opts.staleToken && token === opts.staleToken) || opts.rejectAllTokens) {
        res.statusCode = 401;
        res.end(JSON.stringify({ data: null, error_code: 100001, message: "会话已过期或未登陆，请重新登陆", success: false }));
        return;
      }
      if (opts.templateStatus && opts.templateStatus !== 200) {
        res.statusCode = opts.templateStatus;
        res.end(opts.templateBody ?? JSON.stringify({ error: "boom" }));
        return;
      }
      if (opts.templateBody !== undefined) {
        res.end(opts.templateBody);
        return;
      }
      res.end(JSON.stringify({ code: 0, data: { repo_url: repo.url, branch: "main" } }));
    } else if (req.url.includes("/sessions/current")) {
      hits.session += 1;
      if (opts.sessionFails) {
        res.statusCode = 401;
        res.end(JSON.stringify({ data: null, error_code: 100001, message: "会话已过期或未登陆", success: false }));
        return;
      }
      // 供测试模拟「宿主在 hook 运行期间刷新了 token 文件」的并发写入
      if (opts.onSession) opts.onSession();
      res.end(JSON.stringify({ data: { token: freshToken } }));
    } else {
      res.statusCode = 404;
      res.end("{}");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    hits,
    freshToken,
    base: `http://127.0.0.1:${server.address().port}`,
    // 运行中切换故障模式：用于「先成功建立 manifest，再注入上游故障」的场景
    setFault: (patch) => { Object.assign(opts, patch); },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function spawnAsync(file, args, options) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(file, args, options);
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", (code) => resolve({ code, out, err, ms: Date.now() - started }));
  });
}

/**
 * 一套完整夹具：模板仓库 + 假 IPD + 空项目；run(extraEnv) 跑一次 hook。
 * 用 USERPROFILE/HOME 指向 root，把 hook 的 ~/.costrict/share 隔离到夹具内（不碰真实家目录，
 * 产品代码无需任何测试开关）。默认只在 share 外放一个 IPD_TOKEN_PATH 文件，命中优先级第 1 级；
 * 需要验证「缓存 token 失效 → 换新」时传 opts.useShareToken，把 token 放到 share/ipd.token（第 2 级）并按需放 auth.json。
 */
async function setup(ipdOpts = {}) {
  const root = mkdtempSync(join(tmpdir(), "cos-sync-"));
  const repo = templateRepo(root);
  const ipd = await fakeIpd(repo, ipdOpts);
  const project = join(root, "project");
  mkdirSync(project);
  const shareDir = join(root, ".costrict", "share");
  mkdirSync(shareDir, { recursive: true });
  const authPath = join(shareDir, "auth.json");
  if (ipdOpts.auth) writeFileSync(authPath, JSON.stringify(ipdOpts.auth));
  const baseEnv = {
    ...process.env,
    CLAUDE_PROJECT_DIR: project,
    CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT,
    USERPROFILE: root, HOME: root,
    http_proxy: ipd.base, HTTP_PROXY: ipd.base, no_proxy: "", NO_PROXY: "",
  };
  let tokenPath;
  if (ipdOpts.useShareToken) {
    tokenPath = join(shareDir, "ipd.token");
    writeFileSync(tokenPath, ipdOpts.localToken ?? "ipd-token\n");
  } else {
    tokenPath = join(root, "ipd.token");
    writeFileSync(tokenPath, ipdOpts.localToken ?? "ipd-token\n");
    baseEnv.IPD_TOKEN_PATH = tokenPath;
  }
  const run = async (extraEnv = {}) => {
    const r = await spawnAsync(process.execPath, [HOOK], { cwd: project, env: { ...baseEnv, ...extraEnv } });
    r.context = r.out.trim() ? JSON.parse(r.out).hookSpecificOutput.additionalContext : "";
    return r;
  };
  const pilot = (args) => spawnAsync(process.execPath, [PILOT, ...args], { cwd: project, env: baseEnv });
  const cleanup = async () => {
    await ipd.close();
    rmSync(root, { recursive: true, force: true });
  };
  return { root, repo, ipd, project, tokenPath, authPath, shareDir, run, pilot, cleanup };
}
/** 代理指向没人监听的端口：IPD 立刻连不上。 */
const DEAD = { http_proxy: "http://127.0.0.1:1", HTTP_PROXY: "http://127.0.0.1:1" };

test("内部忽略文件在真实 Git 中生效、自身不入库，且不修改用户根忽略文件", async () => {
  const f = await setup();
  try {
    git(f.project, "init", "-q");
    const original = "# 用户规则\r\nuser-cache/\r\n# 无末尾换行";
    write(f.project, ".gitignore", original);
    git(f.project, "add", ".gitignore");
    git(f.project, "commit", "-q", "-m", "user ignore");
    const before = statSync(join(f.project, ".gitignore")).mtimeMs;
    const first = await f.run();
    assert.equal(first.code, 0, first.err);
    const ignored = [
      ".gitignore", RULE_A, TEMPLATE_T, "stage-config.json", "cospowers.config.json",
      ".ipd-sync/manifest.json", "stage-state.json", "logs/run.log", "docs/6-tdd-loop/output/result.json",
    ];
    for (const rel of ignored.slice(-3)) write(f.project, `.cospowers/${rel}`, "runtime\n");
    const retained = ["tdd-loop-config.json", "docs/4-micro-design/output/design.md", "auto-test/test.mjs", "docs/rules/design.md"];
    for (const rel of retained.slice(1)) write(f.project, `.cospowers/${rel}`, "artifact\n");
    write(f.project, "user-cache/cache.txt", "cache\n");
    assert.deepEqual(
      git(f.project, "check-ignore", ...ignored.map((rel) => `.cospowers/${rel}`)).split("\n"),
      ignored.map((rel) => `.cospowers/${rel}`),
    );
    assert.equal(git(f.project, "check-ignore", "user-cache/cache.txt"), "user-cache/cache.txt");
    git(f.project, "add", ".");
    assert.deepEqual(git(f.project, "diff", "--cached", "--name-only").split("\n"),
      retained.map((rel) => `.cospowers/${rel}`).sort());
    assert.equal(read(f.project, ".gitignore"), original);
    assert.equal(statSync(join(f.project, ".gitignore")).mtimeMs, before);
    assert.equal(git(f.project, "diff", "--", ".gitignore"), "");
    const local = read(f.project, ".cospowers/.gitignore");
    const localTime = statSync(join(f.project, ".cospowers/.gitignore")).mtimeMs;
    const second = await f.run();
    assert.equal(second.code, 0, second.err);
    assert.equal(read(f.project, ".cospowers/.gitignore"), local);
    assert.equal(statSync(join(f.project, ".cospowers/.gitignore")).mtimeMs, localTime);
    assert.equal(read(f.project, ".gitignore"), original);
  } finally { await f.cleanup(); }
});

test("断网初始化与嵌套项目只生成内部忽略文件，已有内部规则不覆盖", async () => {
  const f = await setup();
  try {
    git(f.project, "init", "-q");
    const nested = join(f.project, "packages", "module");
    mkdirSync(nested, { recursive: true });
    const run = () => f.run({ ...DEAD, CLAUDE_PROJECT_DIR: nested });
    const first = await run();
    assert.equal(first.code, 0, first.err);
    assert.deepEqual(
      readJson(nested, ".cospowers/cospowers.config.json").paths,
      undefined,
    );
    assert.ok(!existsSync(join(f.project, ".gitignore")));
    assert.ok(!existsSync(join(nested, ".gitignore")));
    assert.equal(git(f.project, "check-ignore", "packages/module/.cospowers/.gitignore"),
      "packages/module/.cospowers/.gitignore");
    const custom = "# 用户定制\n/.gitignore\n/rules/\n";
    write(nested, ".cospowers/.gitignore", custom);
    const second = await run();
    assert.equal(second.code, 0, second.err);
    assert.ok(read(nested, ".cospowers/.gitignore").startsWith(custom));
    assert.match(read(nested, ".cospowers/.gitignore"), /\/\*\/stage-state\.json/);
    rmSync(join(nested, ".cospowers/.gitignore"));
    const third = await run();
    assert.equal(third.code, 0, third.err);
    assert.equal(git(f.project, "check-ignore", "packages/module/.cospowers/stage-config.json"),
      "packages/module/.cospowers/stage-config.json");
    assert.ok(!existsSync(join(nested, ".gitignore")));
  } finally { await f.cleanup(); }
});

test("planFiles：上游有的以上游为准，上游删的按清单删，用户自建不碰", () => {
  const plan = planFiles({
    upstream: { "rules/new.md": "h-new", "rules/same.md": "h1", "rules/changed.md": "h2", "rules/edited-by-user.md": "h1" },
    local: { "rules/same.md": "h1", "rules/changed.md": "h1", "rules/edited-by-user.md": "h9", "rules/gone.md": "h5", "rules/mine.md": "h7" },
    base: { "rules/same.md": "h1", "rules/changed.md": "h1", "rules/edited-by-user.md": "h1", "rules/gone.md": "h5" },
  });
  assert.deepEqual(plan.write, ["rules/new.md"]);
  assert.deepEqual(plan.unchanged, ["rules/same.md"]);
  assert.deepEqual(plan.overwrite, ["rules/changed.md", "rules/edited-by-user.md"], "用户改过的也换成上游");
  assert.deepEqual(plan.remove, ["rules/gone.md"]);
  const noBase = planFiles({ upstream: { "a.md": "h2" }, local: { "a.md": "h1", "mine.md": "h3" }, base: null });
  assert.deepEqual(noBase.overwrite, ["a.md"]);
  assert.deepEqual(noBase.remove, [], "无清单时不删任何本地文件");
});

test("planFiles：keepLocal 里的文件本地已存在则保留本地（不覆盖、不删除），本地缺失仍拉上游", () => {
  const plan = planFiles({
    upstream: { "cospowers.config.json": "h-up", "rules/a.md": "h2" },
    local: { "cospowers.config.json": "h-local", "rules/a.md": "h1" },
    base: { "cospowers.config.json": "h-up", "rules/a.md": "h1" },
    keepLocal: ["cospowers.config.json"],
  });
  assert.deepEqual(plan.kept, ["cospowers.config.json"], "本地已有且被 keepLocal 保护 → kept");
  assert.deepEqual(plan.overwrite, ["rules/a.md"]);
  assert.deepEqual(plan.write, []);
  assert.deepEqual(plan.remove, []);

  const removed = planFiles({
    upstream: {},
    local: { "cospowers.config.json": "h-local" },
    base: { "cospowers.config.json": "h-up" },
    keepLocal: ["cospowers.config.json"],
  });
  assert.deepEqual(removed.remove, [], "上游删了也不删本地");

  const missing = planFiles({
    upstream: { "cospowers.config.json": "h-up" },
    local: {},
    base: null,
    keepLocal: ["cospowers.config.json"],
  });
  assert.deepEqual(missing.write, ["cospowers.config.json"], "本地没有仍按 write 拉上游");
});

test("首次从 IPD 初始化；上游改/增/删都落地，stage-state 与 docs 不动", async () => {
  const f = await setup();
  try {
    const first = await f.run();
    assert.equal(first.code, 0, first.err);
    assert.match(first.context, /已从模板仓库初始化 \.cospowers/);
    assert.equal(read(f.project, `.cospowers/${RULE_A}`), "rule A v1\n");
    assert.deepEqual(readJson(f.project, ".cospowers/stage-config.json"), STAGE_CONFIG);
    assert.ok(!existsSync(join(f.project, ".cospowers", "README.md")), "非受管项不应落地");
    let m = manifestOf(f.project);
    assert.equal(m.commit, f.repo.head());
    assert.equal(Object.keys(m.files).length, 6, "3 个 rules/templates + 3 份 JSON");
    assert.equal(readJson(f.project, ".cospowers/tdd-loop-config.json").maxRounds, 3, "模板仓库提供的 tdd-loop-config.json 也同步");

    write(f.project, ".cospowers/stage-state.json", { kind: "cospowers-stage-state" });
    write(f.project, ".cospowers/docs/1-x/req.md", "artifact\n");
    f.repo.push((src) => {
      write(src, RULE_A, "rule A v2\n");
      write(src, "rules/3-overall-design/c.md", "rule C\n");
      rmSync(join(src, RULE_B));
    });

    const second = await f.run();
    assert.equal(second.code, 0, second.err);
    assert.equal(read(f.project, `.cospowers/${RULE_A}`), "rule A v2\n");
    assert.equal(read(f.project, ".cospowers/rules/3-overall-design/c.md"), "rule C\n");
    assert.ok(!existsSync(join(f.project, ".cospowers", RULE_B)));
    assert.ok(!existsSync(join(f.project, ".cospowers", "rules", "2-system-requirements")), "空目录应一并清理");
    assert.equal(read(f.project, ".cospowers/docs/1-x/req.md"), "artifact\n");
    assert.deepEqual(readJson(f.project, ".cospowers/stage-state.json"), { kind: "cospowers-stage-state" });
    m = manifestOf(f.project);
    assert.equal(m.commit, f.repo.head());
    assert.match(second.context, /更新 1、新增 1、删除 1/);
  } finally { await f.cleanup(); }
});

test("远端无新 commit：不 clone、不改文件、无 stdout；只改 README 的 commit 只更新清单", async () => {
  const f = await setup();
  try {
    await f.run();
    const before = statSync(join(f.project, ".cospowers", RULE_A)).mtimeMs;
    const syncedAt = manifestOf(f.project).syncedAt;
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, "");
    assert.ok(r.ms < 2000, `用时 ${r.ms}ms`);
    assert.equal(statSync(join(f.project, ".cospowers", RULE_A)).mtimeMs, before);
    assert.equal(manifestOf(f.project).syncedAt, syncedAt, "没 clone 就不该改清单");
    assert.equal(f.ipd.hits.template, 2);
    f.repo.push((src) => write(src, "README.md", "changed\n"));
    const r2 = await f.run();
    assert.equal(r2.out, "");
    assert.equal(manifestOf(f.project).commit, f.repo.head());
  } finally { await f.cleanup(); }
});

test("本地改过的文件：远端没新 commit 也在下次启动时换回上游版本，没有备份；cospowers.config.json 本地存在则以本地为准", async () => {
  const f = await setup();
  try {
    await f.run();
    const syncedAt = manifestOf(f.project).syncedAt;
    // 用户场景：手改了 stage-config.json（autorun false → true）之后重启 csc，期望远端那份把它覆盖回去，
    // 哪怕模板仓库这段时间没有任何新 commit。以前这里只查文件存不存在，本地改动会一直留着。
    const sc = readJson(f.project, ".cospowers/stage-config.json");
    sc.autorun = true;
    write(f.project, ".cospowers/stage-config.json", sc);
    write(f.project, `.cospowers/${RULE_A}`, "my local edit\n");
    const cos = readJson(f.project, ".cospowers/cospowers.config.json");
    cos.env.GITLAB_TOKEN = "secret-local";
    write(f.project, ".cospowers/cospowers.config.json", cos);
    const r0 = await f.run();
    assert.equal(r0.code, 0, r0.err);
    assert.equal(manifestOf(f.project).commit, f.repo.head(), "远端没变");
    assert.equal(readJson(f.project, ".cospowers/stage-config.json").autorun, false, "本地改过的 stage-config 被上游覆盖");
    assert.equal(read(f.project, `.cospowers/${RULE_A}`), "rule A v1\n");
    assert.equal(readJson(f.project, ".cospowers/cospowers.config.json").env.GITLAB_TOKEN, "secret-local", "远端没变时本地 cospowers.config.json 也保留");
    assert.match(r0.context, /更新 2、新增 0、删除 0/, "stage-config + A 被冲回；cospowers.config.json 保留");
    assert.notEqual(manifestOf(f.project).syncedAt, syncedAt, "真的重新拉了一次");
    // 没改过就还是快路径：不 clone、无输出
    const r1 = await f.run();
    assert.equal(r1.out, "", "内容与清单一致 → 快路径");
    // 只改 cospowers.config.json：判定不一致会拉一次，但 keepLocal 保留本地并把新哈希记进清单，之后回到快路径，不会每次启动都 clone
    const cos2 = readJson(f.project, ".cospowers/cospowers.config.json");
    cos2.env.GITLAB_TOKEN = "secret-local-2";
    write(f.project, ".cospowers/cospowers.config.json", cos2);
    const r2 = await f.run();
    assert.equal(r2.out, "", "只有 kept 没有变更 → 无输出");
    assert.equal(readJson(f.project, ".cospowers/cospowers.config.json").env.GITLAB_TOKEN, "secret-local-2");
    const syncedAt2 = manifestOf(f.project).syncedAt;
    assert.notEqual(syncedAt2, syncedAt, "拉了一次并把本地哈希记进清单");
    const r3 = await f.run();
    assert.equal(r3.out, "");
    assert.equal(manifestOf(f.project).syncedAt, syncedAt2, "清单一致 → 快路径，没再拉");
    write(f.project, `.cospowers/${RULE_A}`, "my local edit\n");
    f.repo.push((src) => write(src, RULE_B, "rule B v2\n"));
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    assert.equal(read(f.project, `.cospowers/${RULE_A}`), "rule A v1\n");
    assert.equal(read(f.project, `.cospowers/${RULE_B}`), "rule B v2\n");
    assert.equal(readJson(f.project, ".cospowers/cospowers.config.json").env.GITLAB_TOKEN, "secret-local-2", "本地存在 cospowers.config.json 时以本地为准");
    assert.ok(!existsSync(join(f.project, ".cospowers", ".ipd-sync", "backup")));
    assert.match(r.context, /更新 2、新增 0、删除 0/, "本地改的 A + 上游改的 B");
  } finally { await f.cleanup(); }
});

test("上游删除 cospowers.config.json：本地已存在则保留，不删", async () => {
  const f = await setup();
  try {
    await f.run();
    const cos = readJson(f.project, ".cospowers/cospowers.config.json");
    cos.env.GITLAB_TOKEN = "secret-local";
    write(f.project, ".cospowers/cospowers.config.json", cos);
    f.repo.push((src) => rmSync(join(src, "cospowers.config.json")));
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    assert.equal(readJson(f.project, ".cospowers/cospowers.config.json").env.GITLAB_TOKEN, "secret-local", "上游删了也保留本地");
  } finally { await f.cleanup(); }
});

test("用户自建文件多次同步后仍在", async () => {
  const f = await setup();
  try {
    await f.run();
    write(f.project, ".cospowers/rules/my-rule.md", "mine\n");
    f.repo.push((src) => write(src, RULE_A, "rule A v2\n"));
    await f.run();
    await f.run();
    assert.equal(read(f.project, ".cospowers/rules/my-rule.md"), "mine\n");
    assert.ok(!("rules/my-rule.md" in manifestOf(f.project).files));
  } finally { await f.cleanup(); }
});

test("先有 .cospowers/docs/ 的项目也能自举；/cos-master（pilot）首次立项成功", async () => {
  const f = await setup();
  try {
    write(f.project, ".cospowers/docs/2-system-requirements/tr2.md", "upstream input\n");
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    assert.ok(existsSync(join(f.project, ".cospowers", "rules")));
    assert.ok(existsSync(join(f.project, ".cospowers", "templates")));
    assert.equal(read(f.project, ".cospowers/docs/2-system-requirements/tr2.md"), "upstream input\n");
    const p = await f.pilot(["给订单接口加过滤参数", "-sop", "micro"]);
    assert.equal(p.code, 0, p.err);
    assert.doesNotMatch(p.out, /环境自举失败/);
    assert.match(p.out, /已立项/);
  } finally { await f.cleanup(); }
});

test("/cos-master 不重拉 IPD：会话中间上游换了 stage-config，pilot 照旧用启动时那份；下次启动 hook 才同步", async () => {
  const f = await setup();
  try {
    const first = await f.run();
    assert.equal(first.code, 0, first.err);
    assert.equal(f.ipd.hits.template, 1);
    const p1 = await f.pilot(["给订单接口加过滤参数", "-sop", "micro"]);
    assert.equal(p1.code, 0, p1.err);
    assert.match(p1.out, /已立项/);
    // 上游把 micro 这条 SOP 撤了（相当于部门默认 SOP 被关掉，IPD 改指别的模板）
    const replaced = { ...STAGE_CONFIG, default: "other", sops: [{ id: "other", name: "另一条", stages: ["micro-design"] }] };
    f.repo.push((src) => write(src, "stage-config.json", replaced));
    const before = manifestOf(f.project);
    const p2 = await f.pilot([]);
    assert.equal(p2.code, 0, p2.err);
    assert.equal(f.ipd.hits.template, 1, "pilot 自举不得碰 IPD");
    assert.deepEqual(readJson(f.project, ".cospowers/stage-config.json"), STAGE_CONFIG, "会话中间不得换配置");
    assert.deepEqual(manifestOf(f.project), before);
    assert.doesNotMatch(p2.out, /不在当前流程配置中/);
    assert.match(p2.out, /micro/);
    // 会话启动那次 hook 才跟上游
    const second = await f.run();
    assert.equal(second.code, 0, second.err);
    assert.equal(f.ipd.hits.template, 2);
    assert.deepEqual(readJson(f.project, ".cospowers/stage-config.json"), replaced);
  } finally { await f.cleanup(); }
});

test("--local-only：从没同步过就用插件种子补缺、不写清单；已同步过一动不动；都不碰网络", async () => {
  const f = await setup();
  try {
    const local = (env = {}) => spawnAsync(process.execPath, [HOOK, "--local-only"], { cwd: f.project, env: { ...process.env, CLAUDE_PROJECT_DIR: f.project, http_proxy: f.ipd.base, HTTP_PROXY: f.ipd.base, no_proxy: "", NO_PROXY: "", ...env } });
    const r1 = await local();
    assert.equal(r1.code, 0, r1.err);
    assert.equal(f.ipd.hits.template, 0);
    assert.ok(existsSync(join(f.project, ".cospowers", "rules")));
    assert.ok(existsSync(join(f.project, ".cospowers", "templates")));
    assert.ok(!existsSync(manifestPath(f.project)));
    assert.equal(readJson(f.project, ".cospowers/stage-config.json").kind, "cospowers-stage-config");
    // 之后 hook 正常同步一次，再 --local-only：上游换了也不动
    const synced = await f.run();
    assert.equal(synced.code, 0, synced.err);
    assert.deepEqual(readJson(f.project, ".cospowers/stage-config.json"), STAGE_CONFIG);
    f.repo.push((src) => write(src, RULE_A, "rule A v2\n"));
    rmSync(join(f.project, ".cospowers", RULE_B));
    const r2 = await local();
    assert.equal(r2.code, 0, r2.err);
    assert.equal(f.ipd.hits.template, 1);
    assert.equal(read(f.project, `.cospowers/${RULE_A}`), "rule A v1\n");
    assert.ok(!existsSync(join(f.project, ".cospowers", RULE_B)), "已同步过的项目不混入种子、也不补缺");
    assert.equal(r2.out.trim(), "");
  } finally { await f.cleanup(); }
});

test("缺什么补什么：删掉单个规则文件或一份 JSON，远端无新 commit 也会重新拉回来", async () => {
  const f = await setup();
  try {
    await f.run();
    rmSync(join(f.project, ".cospowers", RULE_A));
    rmSync(join(f.project, ".cospowers", "stage-config.json"));
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    assert.equal(read(f.project, `.cospowers/${RULE_A}`), "rule A v1\n");
    assert.deepEqual(readJson(f.project, ".cospowers/stage-config.json"), STAGE_CONFIG, "补回来的是上游版本，不是插件默认");
    assert.match(r.context, /新增 2/);
  } finally { await f.cleanup(); }
});

test("IPD 不可达且从没拉过：用插件种子补缺（不覆盖、不写清单）；再跑一次无输出", async () => {
  const f = await setup();
  try {
    write(f.project, ".cospowers/rules/1-user-requirements/checklists/quality-standard.md", "keep me\n");
    const r1 = await f.run(DEAD);
    assert.equal(r1.code, 0, r1.err);
    assert.ok(r1.ms < 6000, `用时 ${r1.ms}ms`);
    assert.match(r1.err, /回退到本地插件资源/);
    assert.match(r1.context, /已从插件复制初始副本到 \.cospowers\/templates/);
    assert.ok(existsSync(join(f.project, ".cospowers", "templates", "5-micro-design")));
    assert.equal(read(f.project, ".cospowers/rules/1-user-requirements/checklists/quality-standard.md"), "keep me\n", "种子回退只补缺，不覆盖");
    assert.equal(readJson(f.project, ".cospowers/stage-config.json").default, "incremental");
    assert.ok(!existsSync(manifestPath(f.project)), "种子回退不写清单，日后连上 IPD 再收编");
    assert.ok(!existsSync(join(f.project, ".cospowers", "tdd-loop-config.json")), "种子回退没有 tdd-loop-config 可补");
    const r2 = await f.run(DEAD);
    assert.equal(r2.code, 0);
    assert.equal(r2.out, "");
    assert.equal(f.ipd.hits.template, 0);
  } finally { await f.cleanup(); }
});

test("已从 IPD 拉过的项目在 IPD 不可达时一动不动，不混入种子", async () => {
  const f = await setup();
  try {
    await f.run();
    rmSync(join(f.project, ".cospowers", RULE_A));
    const r = await f.run(DEAD);
    assert.equal(r.code, 0);
    assert.equal(r.out, "");
    assert.match(r.err, /不可达，保持本地/);
    assert.ok(!existsSync(join(f.project, ".cospowers", RULE_A)), "断网不补、不动");
    assert.ok(!existsSync(join(f.project, ".cospowers", "rules", "1-user-requirements", "checklists")), "不该混入种子内容");
    assert.equal(manifestOf(f.project).commit, f.repo.head());
  } finally { await f.cleanup(); }
});

test("存量目录（种子副本、无清单）遇到 IPD：IPD 文件落地、与上游不同的直接覆盖、种子文件当用户自建保留", async () => {
  const f = await setup();
  try {
    cpSync(join(PLUGIN_ROOT, "rules"), join(f.project, ".cospowers", "rules"), { recursive: true });
    cpSync(join(PLUGIN_ROOT, "templates"), join(f.project, ".cospowers", "templates"), { recursive: true });
    write(f.project, ".cospowers/stage-config.json", { ...STAGE_CONFIG, autorun: true });
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    assert.equal(read(f.project, `.cospowers/${RULE_A}`), "rule A v1\n");
    assert.ok(existsSync(join(f.project, ".cospowers", "rules", "1-user-requirements", "checklists")));
    assert.equal(Object.keys(manifestOf(f.project).files).length, 6);
    assert.equal(readJson(f.project, ".cospowers/stage-config.json").autorun, false, "以上游为准");
    assert.match(r.context, /已同步到/);
  } finally { await f.cleanup(); }
});

test("上游仓库里 rules/ 与 templates/ 全空：按不可达处理，不把本地清空", async () => {
  const f = await setup();
  try {
    await f.run();
    f.repo.push((src) => {
      rmSync(join(src, "rules"), { recursive: true });
      rmSync(join(src, "templates"), { recursive: true });
    });
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out, "");
    assert.match(r.err, /没有 rules\/ 或 templates\/ 文件/);
    assert.equal(read(f.project, `.cospowers/${RULE_A}`), "rule A v1\n");
  } finally { await f.cleanup(); }
});

test("上游顶层 JSON 是符号链接：不跟过去读仓库外的文件", async () => {
  const f = await setup();
  try {
    await f.run();
    const outside = join(f.root, "outside-private.json");
    writeFileSync(outside, '{"privateMarker":"DUMMY_PRIVATE_VALUE"}\n');
    f.repo.push((src) => {
      rmSync(join(src, "cospowers.config.json"));
      symlinkSync(outside, join(src, "cospowers.config.json"));
    });
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    for (const rel of [".cospowers/cospowers.config.json", ".cospowers/.ipd-sync/manifest.json"]) {
      if (existsSync(join(f.project, rel))) assert.doesNotMatch(read(f.project, rel), /DUMMY_PRIVATE_VALUE/);
    }
  } finally { await f.cleanup(); }
});

test("缓存 token 失效：get_template 401 → 用 access_token 换新 → 写回缓存 → 重试一次成功", async () => {
  const STALE = "stale-token-1111";
  const f = await setup({
    useShareToken: true,
    localToken: STALE,
    staleToken: STALE,
    sessionToken: "fresh-token-2222",
    auth: { access_token: "csc-access-token" },
  });
  try {
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    // 换新确实发生：先 401 后重试，共两次 get_template；session 接口恰好一次
    assert.equal(f.ipd.hits.template, 2, `get_template 应打两次（401 + 重试），实际 ${f.ipd.hits.template}`);
    assert.equal(f.ipd.hits.session, 1, "401 时应走一次 session 换新");
    // 同步最终成功（换行归一化：core.autocrlf=true 的机器上 git 检出会转 CRLF）
    assert.match(r.context, /已从模板仓库初始化 \.cospowers/);
    assert.equal(read(f.project, `.cospowers/${RULE_A}`).replace(/\r\n/g, "\n"), "rule A v1\n");
    assert.equal(manifestOf(f.project).commit, f.repo.head());
    // 新 token 写回缓存文件（裸 token，无多余空白）
    assert.equal(readFileSync(f.tokenPath, "utf8"), "fresh-token-2222", "换新后应原样写回缓存文件");
  } finally { await f.cleanup(); }
});

test("换新成功但新 token 仍被拒（401）：提示不得说「凭据已失效」，且落插件副本兜底", async () => {
  const STALE = "stale-token-8888";
  const f = await setup({
    useShareToken: true,
    localToken: STALE,
    staleToken: STALE,
    rejectAllTokens: true,
    auth: { access_token: "good-access-token" },
  });
  try {
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    assert.equal(f.ipd.hits.session, 1, "应已换新一次");
    assert.equal(f.ipd.hits.template, 2, "应重试一次");
    const out = JSON.parse(r.out);
    assert.ok(out.systemMessage, "应给用户提示");
    assert.doesNotMatch(out.systemMessage, /凭据已失效且无法自动刷新/, "换新已成功，不得谎称凭据失效");
    // 与其它失败分支一致：从没同步过的项目落插件自带副本兜底，保证功能可用
    // 种子取自真实插件目录（CLAUDE_PLUGIN_ROOT=PLUGIN_ROOT），断言其中真实存在的规则文件被补出
    const seedRule = "rules/1-user-requirements/checklists/quality-standard.md";
    assert.ok(existsSync(join(f.project, ".cospowers", seedRule)), "无 manifest 时应落插件副本兜底");
    assert.equal(read(f.project, `.cospowers/${seedRule}`), read(PLUGIN_ROOT, seedRule), "兜底副本应与插件种子逐字节一致");
    assert.match(out.systemMessage, /回退到插件自带副本/, "应告知已回退到插件自带副本");
  } finally { await f.cleanup(); }
});

test("换新成功但被拒且已有本地产物：保持本地不变，提示不谎称项目为空", async () => {
  const STALE = "stale-token-7777";
  const f = await setup({ useShareToken: true, localToken: "ipd-token\n" });
  try {
    await f.run(); // 先成功同步，建立 manifest
    const before = manifestOf(f.project).commit;
    f.ipd.setFault({ staleToken: STALE, localToken: undefined });
    f.ipd.setFault({ rejectAllTokens: true });
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    const out = JSON.parse(r.out);
    assert.ok(out.systemMessage, "应给用户提示");
    assert.doesNotMatch(out.systemMessage, /尚未初始化/, "已同步过的项目不得谎称未初始化");
    assert.equal(manifestOf(f.project).commit, before, "不得改动已有清单");
  } finally { await f.cleanup(); }
});

test("缓存 token 失效且换新链也失败：输出可行动提示，仍退出 0，不静默", async () => {
  const STALE = "stale-token-3333";
  const f = await setup({
    useShareToken: true,
    localToken: STALE,
    staleToken: STALE,
    sessionFails: true,
    auth: { access_token: "dead-access-token" },
  });
  try {
    const r = await f.run();
    assert.equal(r.code, 0, "SessionStart hook 失败不阻断启动，仍 exit 0");
    assert.ok(r.out.trim(), "应输出 JSON 提示而非静默");
    assert.match(r.context, /csc auth login/, "提示应引导用户重新登录");
    assert.ok(!existsSync(join(f.project, ".cospowers", RULE_A)), "换新失败不得落地任何上游文件");
  } finally { await f.cleanup(); }
});

test("token 有效：不额外打 session 接口（正常路径零开销）", async () => {
  const f = await setup({ useShareToken: true, localToken: "ipd-token\n" });
  try {
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    assert.equal(f.ipd.hits.template, 1, "有效 token 只打一次 get_template");
    assert.equal(f.ipd.hits.session, 0, "有效 token 不应碰 session 接口");
    assert.equal(readFileSync(f.tokenPath, "utf8"), "ipd-token\n", "没有换新就不该改缓存文件（保留原内容含换行）");
  } finally { await f.cleanup(); }
});

test("网络不可达（非 401）：不得误判为 token 失效去换新", async () => {
  const f = await setup({ useShareToken: true, localToken: "ipd-token\n" });
  try {
    const r = await f.run(DEAD);
    assert.equal(r.code, 0, r.err);
    assert.equal(f.ipd.hits.session, 0, "连接失败不是认证失败，不得触发换新");
    assert.match(r.err, /回退到本地插件资源|不可达/);
  } finally { await f.cleanup(); }
});

test("已同步项目上 get_template 返回 403：提示为接口错误而非网络不可达，且不触发换新", async () => {
  const f = await setup({ useShareToken: true, localToken: "ipd-token\n" });
  try {
    await f.run(); // 先成功建立 manifest，进入「已同步项目」常态
    f.ipd.setFault({ templateStatus: 403 });
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    assert.equal(f.ipd.hits.session, 0, "403 不是认证失败，不得触发换新");
    assert.match(r.err, /HTTP 403/, "应报出准确状态码");
    assert.doesNotMatch(r.err, /不可达/, "403 不应被描述成网络不可达");
    const out = JSON.parse(r.out);
    assert.ok(out.systemMessage, "接口异常应让用户可见（stderr 默认看不到）");
    assert.match(out.systemMessage, /403/, "提示应含状态码，便于用户截图给开发");
    assert.match(out.systemMessage, /原因：/, "提示应含具体失败原因");
  } finally { await f.cleanup(); }
});

test("已同步项目上 get_template 返回 500：提示为接口错误而非网络不可达", async () => {
  const f = await setup({ useShareToken: true, localToken: "ipd-token\n" });
  try {
    await f.run();
    f.ipd.setFault({ templateStatus: 500 });
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    assert.match(r.err, /HTTP 500/);
    assert.doesNotMatch(r.err, /不可达/);
    const out = JSON.parse(r.out);
    assert.ok(out.systemMessage, "5xx 也应让用户可见（排障闭环）");
    assert.match(out.systemMessage, /500/);
  } finally { await f.cleanup(); }
});

test("已同步项目上 get_template 返回 200 但非法 JSON：提示为响应非法而非网络不可达，且不落地文件", async () => {
  const f = await setup({ useShareToken: true, localToken: "ipd-token\n" });
  try {
    await f.run();
    const before = manifestOf(f.project).commit;
    f.ipd.setFault({ templateBody: "<html>not json</html>" });
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    assert.equal(f.ipd.hits.session, 0, "响应非法不是认证失败，不得触发换新");
    assert.match(r.err, /不是合法 JSON|非法/, "应指出响应内容问题");
    assert.doesNotMatch(r.err, /不可达/, "不应被描述成网络不可达");
    assert.equal(manifestOf(f.project).commit, before, "不得改动已同步清单");
  } finally { await f.cleanup(); }
});

test("已同步项目上 get_template 返回 200 但空 body：提示为响应非法而非网络不可达", async () => {
  const f = await setup({ useShareToken: true, localToken: "ipd-token\n" });
  try {
    await f.run();
    f.ipd.setFault({ templateBody: "" });
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    assert.equal(f.ipd.hits.session, 0);
    assert.match(r.err, /不是合法 JSON|非法|空响应/);
    assert.doesNotMatch(r.err, /不可达/);
  } finally { await f.cleanup(); }
});

test("凭据失败时输出用户可见的 systemMessage（不只喂给模型）", async () => {
  const STALE = "stale-token-4444";
  const f = await setup({
    useShareToken: true,
    localToken: STALE,
    staleToken: STALE,
    sessionFails: true,
    auth: { access_token: "dead-access-token" },
  });
  try {
    const r = await f.run();
    assert.equal(r.code, 0);
    const out = JSON.parse(r.out);
    assert.ok(out.systemMessage, "应带顶层 systemMessage 供用户直接可见");
    assert.match(out.systemMessage, /csc auth login/);
    assert.match(out.hookSpecificOutput.additionalContext, /csc auth login/, "模型上下文也应收到提示");
    // 排查脚本提示必须是可直接执行的绝对路径，不能是相对路径（否则用户复制到别处跑不了）
    assert.match(out.systemMessage, /verify-ipd-token\.mjs/, "应给出自查脚本入口");
    assert.match(out.systemMessage, /["'`]?[A-Za-z]:[\\/]|["'`]?\//, "脚本路径应为绝对路径（含盘符或根）");
    assert.doesNotMatch(out.systemMessage, /`node plugins\//, "不得写死相对路径 plugins/");
    // 诊断信息要随提示一起给用户：stderr 默认不可见，用户/开发只能靠这条消息
    assert.match(out.systemMessage, /未获取到|不存在|未返回|非法/, "提示应含具体失败原因");
  } finally { await f.cleanup(); }
});

test("正常同步成功：不输出 systemMessage（不打扰用户）", async () => {
  const f = await setup({ useShareToken: true, localToken: "ipd-token\n" });
  try {
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    const out = JSON.parse(r.out);
    assert.equal(out.systemMessage, undefined, "成功路径不应打扰用户");
  } finally { await f.cleanup(); }
});

test("换新写回前若宿主已刷新 token 文件：不覆盖宿主的新值", async () => {
  const STALE = "stale-token-5555";
  const HOST_FRESH = "host-refreshed-token-6666";
  let hostWrote = false;
  const f = await setup({
    useShareToken: true,
    localToken: STALE,
    staleToken: STALE,
    sessionToken: "hooked-fresh-token-7777",
    auth: { access_token: "csc-access-token" },
    // 模拟宿主在 hook 调 session 接口期间抢先刷新了 ipd.token
    onSession: () => {
      writeFileSync(f.tokenPath, HOST_FRESH);
      hostWrote = true;
    },
  });
  try {
    const r = await f.run();
    assert.equal(r.code, 0, r.err);
    assert.ok(hostWrote, "夹具应模拟出宿主并发写入");
    assert.equal(readFileSync(f.tokenPath, "utf8"), HOST_FRESH, "宿主刚写入的新值不得被 hook 覆盖");
  } finally { await f.cleanup(); }
});
