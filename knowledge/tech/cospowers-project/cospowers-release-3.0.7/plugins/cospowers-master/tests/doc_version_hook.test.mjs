/**
 * doc-version hook（stamp-doc-version.mjs）行为测试 —— 唯一实现由 cospowers-master 持有。
 *
 * 断言产物本身：盖印位置/内容、归属插件的 tag、范围、窗口、幂等、原子写、看门狗、协议。
 * 归属与版本由各插件清单的 `stageRoot` 声明驱动（运行时动态扫描，实现里无阶段名硬编码）；
 * 版本期望值全部来自各插件清单的权威位点，不写版本字面量。
 */

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import test from "node:test";

const TEST_ROOT = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = dirname(TEST_ROOT);
const REPO_ROOT = dirname(dirname(PLUGIN_ROOT));
const HOOK = join(PLUGIN_ROOT, "hooks", "stamp-doc-version.mjs");

function pluginMeta(name) {
  const meta = JSON.parse(readFileSync(join(REPO_ROOT, "plugins", name, ".claude-plugin", "plugin.json"), "utf8"));
  return { name: meta.name, version: meta.version };
}
const DRAFT = pluginMeta("cospowers-draft-solution");
const MODULE = pluginMeta("cospowers-module-design");
const stampOf = (meta) => `<!-- cospowers:doc plugin=${meta.name}@${meta.version} -->`;

/** 造一个含 .cospowers 的项目根 + transcript 文件（会话起点=现在）。 */
function makeProject(t) {
  const root = mkdtempSync(join(tmpdir(), "docver-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const docsRoot = join(root, ".cospowers", "docs");
  mkdirSync(join(docsRoot, "0-draft-solution", "output"), { recursive: true });
  mkdirSync(join(docsRoot, "4-module-design", "output"), { recursive: true });
  mkdirSync(join(root, ".cospowers", "rules"), { recursive: true });
  const transcript = join(root, "session.jsonl");
  writeFileSync(transcript, "");
  return { root, docsRoot, transcript };
}

function runHook(payload, { cwd, env } = {}) {
  return spawnSync(process.execPath, [HOOK], {
    input: typeof payload === "string" ? payload : JSON.stringify(payload),
    cwd: cwd ?? process.cwd(),
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

const silentOk = (result) => {
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "{}");
};

const writePayload = (project, filePath, tool = "Write") => ({
  hook_event_name: "PostToolUse",
  tool_name: tool,
  cwd: project.root,
  transcript_path: project.transcript,
  tool_input: { file_path: filePath },
});
const stopPayload = (project) => ({ hook_event_name: "Stop", cwd: project.root, transcript_path: project.transcript });

/** 造历史内容：写好后把 mtime 压到 3 小时前。 */
function writeHistorical(file, content) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  const old = new Date(Date.now() - 3 * 60 * 60 * 1000);
  utimesSync(file, old, old);
}

// ---------- 盖印位置与内容 ----------

test("Write：标识行插在 frontmatter 之后，并用归属插件的 tag", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "0-draft-solution", "output", "run", "draft-solution.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "---\nstatus: draft\n---\n# 标题\n正文\n");

  silentOk(runHook(writePayload(project, file)));

  assert.equal(readFileSync(file, "utf8"), `---\nstatus: draft\n---\n${stampOf(DRAFT)}\n\n# 标题\n正文\n`);
});

test("Write：无 frontmatter 的 md 插首行；yaml 用 # 注释", (t) => {
  const project = makeProject(t);
  const md = join(project.docsRoot, "0-draft-solution", "output", "run", "index.md");
  const yaml = join(project.docsRoot, "0-draft-solution", "output", "run", "openapi.yaml");
  mkdirSync(dirname(md), { recursive: true });
  writeFileSync(md, "# 标题\n正文\n");
  writeFileSync(yaml, "openapi: 3.0.0\n");

  silentOk(runHook(writePayload(project, md)));
  silentOk(runHook(writePayload(project, yaml)));

  assert.equal(readFileSync(md, "utf8"), `${stampOf(DRAFT)}\n\n# 标题\n正文\n`);
  assert.equal(readFileSync(yaml, "utf8"), `# cospowers:doc plugin=${DRAFT.name}@${DRAFT.version}\n\nopenapi: 3.0.0\n`);
});

test("跨阶段归属：4-module-design 的产物用 module-design 的 tag（通用实现的核心）", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "4-module-design", "output", "run", "core", "ch02.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "# 模块职责\n");

  silentOk(runHook(writePayload(project, file)));

  const text = readFileSync(file, "utf8");
  assert.ok(text.includes(stampOf(MODULE)), `应使用 module-design 的 tag，实际：${text.split("\n")[0]}`);
  assert.ok(!text.includes(`@${DRAFT.version} `), "不应误用 draft-solution 的版本");
});

test("幂等：合法印不写盘（字节与 mtime 都不变）", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "0-draft-solution", "output", "run", "index.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "# 标题\n");
  runHook(writePayload(project, file));
  const before = statSync(file);

  silentOk(runHook(writePayload(project, file)));

  assert.equal(statSync(file).mtimeMs, before.mtimeMs);
});

test("头部标识的插件名不符（别的插件名）→ 替换为归属插件的标识", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "0-draft-solution", "output", "run", "index.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "<!-- cospowers:doc plugin=cospowers-other@1.2.3 -->\n\n# 标题\n");

  silentOk(runHook(writePayload(project, file)));

  assert.equal(readFileSync(file, "utf8"), `${stampOf(DRAFT)}\n\n# 标题\n`);
});

test("头部标识版本不符（真实版本号但非本次发布版本）→ 替换", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "4-module-design", "output", "run", "ch06.md");
  mkdirSync(dirname(file), { recursive: true });
  // 格式完全合法，但版本不是归属插件的真实版本
  writeFileSync(file, "<!-- cospowers:doc plugin=cospowers-module-design@1.0.0 -->\n\n# 标题\n");

  silentOk(runHook(writePayload(project, file)));

  assert.equal(readFileSync(file, "utf8"), `${stampOf(MODULE)}\n\n# 标题\n`);
});

// ---------- 头部标识：缺失插入 / 不符替换 / 形态不符视为正文 ----------

test("头部缺版本（plugin=X 无 @版本）→ 视为正文保留，另插入规范标识", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "0-draft-solution", "output", "run", "index.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `<!-- cospowers:doc plugin=${DRAFT.name} -->\n\n# 标题\n正文\n`);

  silentOk(runHook(writePayload(project, file)));

  const text = readFileSync(file, "utf8");
  assert.equal(text, `${stampOf(DRAFT)}\n\n<!-- cospowers:doc plugin=${DRAFT.name} -->\n\n# 标题\n正文\n`);
});

test("头部假版本 3.2.x → 形态完整，按不符替换", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "4-module-design", "output", "run", "ch04.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "<!-- cospowers:doc plugin=cospowers-module-design@3.2.x -->\n\n# 标题\n");

  silentOk(runHook(writePayload(project, file)));

  assert.equal(readFileSync(file, "utf8"), `${stampOf(MODULE)}\n\n# 标题\n`);
});

test("头部自创字段（module=/type=/scope=）→ 视为正文保留，另插入规范标识", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "4-module-design", "output", "run", "ch05.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "<!-- cospowers:doc module=MoveValidator type=module-design scope=ch05 -->\n\n# 标题\n");

  silentOk(runHook(writePayload(project, file)));

  const text = readFileSync(file, "utf8");
  assert.equal(text, `${stampOf(MODULE)}\n\n<!-- cospowers:doc module=MoveValidator type=module-design scope=ch05 -->\n\n# 标题\n`);
});

test("头部大小写变体且缺版本（COSCOWERS:DOC plugin=x）→ 视为正文保留，另插入规范标识", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "0-draft-solution", "output", "run", "index.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "<!-- COSPOWERS:DOC plugin=x -->\n\n# 标题\n");

  silentOk(runHook(writePayload(project, file)));

  const text = readFileSync(file, "utf8");
  assert.equal(text, `${stampOf(DRAFT)}\n\n<!-- COSPOWERS:DOC plugin=x -->\n\n# 标题\n`);
});

test("正文/中部/尾部的伪标识与堆叠：一律当正文，逐字节保留（只审头部）", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "0-draft-solution", "output", "run", "index.md");
  mkdirSync(dirname(file), { recursive: true });
  const body = [
    "# 标题",
    "",
    "<!-- cospowers:doc plugin=cospowers-other@9.9.9 -->",
    "",
    "正文里提到 `<!-- cospowers:doc plugin=...@... -->` 的写法。",
    "",
    "<!-- cospowers:task-facts:start -->",
    "| 事实 |",
    "<!-- cospowers:task-facts:end -->",
    "",
  ].join("\n");
  writeFileSync(file, body);

  silentOk(runHook(writePayload(project, file)));

  // 头部插入一行标识；其余内容（含中部伪标识、task-facts 注释）逐字节保留
  assert.equal(readFileSync(file, "utf8"), `${stampOf(DRAFT)}\n\n${body}`);
});

test("头部已有合法标识、正文另有伪标识：跳过不写盘（只审头部，幂等）", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "0-draft-solution", "output", "run", "index.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${stampOf(DRAFT)}\n\n正文\n\n<!-- cospowers:doc plugin=cospowers-other@9.9.9 -->\n`);
  const before = statSync(file);

  silentOk(runHook(writePayload(project, file)));

  assert.equal(statSync(file).mtimeMs, before.mtimeMs);
});

test("头部堆叠两行标识（含一行合法）：只审头部首行标识，行为确定且不误伤正文", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "0-draft-solution", "output", "run", "index.md");
  mkdirSync(dirname(file), { recursive: true });
  // 头部第一行是合法标识 → 跳过；第二行另一标识当正文保留
  const content = `${stampOf(DRAFT)}\n<!-- cospowers:doc plugin=cospowers-other@1.2.3 -->\n\n正文\n`;
  writeFileSync(file, content);
  const before = statSync(file);

  silentOk(runHook(writePayload(project, file)));

  assert.equal(readFileSync(file, "utf8"), content);
  assert.equal(statSync(file).mtimeMs, before.mtimeMs);
});

test("正文提到标识格式的说明文字不受影响", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "0-draft-solution", "output", "run", "index.md");
  mkdirSync(dirname(file), { recursive: true });
  const body = "# 规范\n\n产物首行应形如 `<!-- cospowers:doc plugin=...@... -->`。\n";
  writeFileSync(file, body);

  silentOk(runHook(writePayload(project, file)));

  const text = readFileSync(file, "utf8");
  assert.ok(text.startsWith(stampOf(DRAFT)));
  assert.ok(text.includes("`<!-- cospowers:doc plugin=...@... -->`"), "正文说明不应被删除");
});

test("md 里的 # cospowers:doc 标题行不被误删；yaml 形态按 yaml 处理", (t) => {
  const project = makeProject(t);
  const md = join(project.docsRoot, "0-draft-solution", "output", "run", "index.md");
  mkdirSync(dirname(md), { recursive: true });
  writeFileSync(md, "# cospowers:doc 是标识格式\n\n正文\n");

  silentOk(runHook(writePayload(project, md)));

  const text = readFileSync(md, "utf8");
  assert.ok(text.startsWith(stampOf(DRAFT)), "应补上合法标识");
  assert.ok(text.includes("# cospowers:doc 是标识格式"), "标题行不应被当成畸形标识删除");
});

// ---------- 保留与跳过 ----------

test("BOM 与 CRLF 保留", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "0-draft-solution", "output", "run", "index.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "\uFEFF# 标题\r\n正文\r\n");

  silentOk(runHook(writePayload(project, file)));

  const text = readFileSync(file, "utf8");
  assert.ok(text.startsWith("\uFEFF"));
  assert.ok(text.includes(`${stampOf(DRAFT)}\r\n`));
  assert.ok(text.includes("\r\n正文\r\n"));
});

test("空文件与超大文件跳过", (t) => {
  const project = makeProject(t);
  const empty = join(project.docsRoot, "0-draft-solution", "output", "run", "empty.md");
  const huge = join(project.docsRoot, "0-draft-solution", "output", "run", "huge.md");
  mkdirSync(dirname(empty), { recursive: true });
  writeFileSync(empty, "");
  let buffer = "";
  const filler = "# 章节\n\n用于撑大体量的正文。\n".repeat(40);
  while (buffer.length < 11 * 1024 * 1024) buffer += filler;
  writeFileSync(huge, buffer);

  silentOk(runHook(stopPayload(project)));

  assert.equal(readFileSync(empty, "utf8"), "");
  assert.equal(readFileSync(huge, "utf8"), buffer, "超大文档不应被改动");
});

// ---------- 范围 ----------

test("范围外零触碰：input/、internal/、JSON、业务代码、项目 README", (t) => {
  const project = makeProject(t);
  const targets = [
    join(project.docsRoot, "0-draft-solution", "input", "upstream.md"),
    join(project.docsRoot, "0-draft-solution", "internal", "plan.md"),
    join(project.docsRoot, "0-draft-solution", "output", "run", "tasks.json"),
    join(project.root, "src", "game.js"),
    join(project.root, "README.md"),
  ];
  for (const path of targets) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, "# 原文\n"); }

  for (const path of targets) silentOk(runHook(writePayload(project, path)));

  for (const path of targets) assert.equal(readFileSync(path, "utf8"), "# 原文\n", `${path} 不应被触碰`);
});

test("相对路径按 payload.cwd 解析（不依赖 hook 进程 cwd）", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "0-draft-solution", "output", "run", "index.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "# 标题\n");

  silentOk(runHook({
    hook_event_name: "PostToolUse", tool_name: "Write", cwd: project.root, transcript_path: project.transcript,
    tool_input: { file_path: join(".cospowers", "docs", "0-draft-solution", "output", "run", "index.md") },
  }, { cwd: tmpdir() }));

  assert.ok(readFileSync(file, "utf8").includes(stampOf(DRAFT)));
});

test("安装缓存布局：自我与同级归属插件都能解析出版本（含自我场景）", (t) => {
  const project = makeProject(t);
  // 假安装缓存：<cache>/<marketplace>/<plugin>/<version>/{hooks,scripts,.claude-plugin}
  const cache = mkdtempSync(join(tmpdir(), "docver-cache-"));
  t.after(() => rmSync(cache, { recursive: true, force: true }));
  const put = (plugin, version, meta) => {
    const root = join(cache, "cospowers-v3", plugin, version);
    mkdirSync(join(root, "hooks"), { recursive: true });
    mkdirSync(join(root, "scripts"), { recursive: true });
    mkdirSync(join(root, ".claude-plugin"), { recursive: true });
    writeFileSync(join(root, "hooks", "stamp-doc-version.mjs"), readFileSync(HOOK));
    writeFileSync(join(root, "scripts", "paths.mjs"), readFileSync(join(PLUGIN_ROOT, "scripts", "paths.mjs")));
    writeFileSync(join(root, "scripts", "feature_context.cjs"), readFileSync(join(PLUGIN_ROOT, "scripts", "feature_context.cjs")));
    writeFileSync(join(root, ".claude-plugin", "plugin.json"), JSON.stringify(meta));
    return join(root, "hooks", "stamp-doc-version.mjs");
  };
  const selfScript = put("cospowers-draft-solution", "3.0.4", { name: "cospowers-draft-solution", version: "3.0.4" });
  put("cospowers-module-design", "9.9.9", { name: "cospowers-module-design", version: "9.9.9" });

  const selfFile = join(project.docsRoot, "0-draft-solution", "output", "run", "self.md");
  const siblingFile = join(project.docsRoot, "4-module-design", "output", "run", "sibling.md");
  mkdirSync(dirname(selfFile), { recursive: true });
  mkdirSync(dirname(siblingFile), { recursive: true });
  writeFileSync(selfFile, "# 自己\n");
  writeFileSync(siblingFile, "# 同级\n");

  const run = (file) => spawnSync(process.execPath, [selfScript], {
    input: JSON.stringify(writePayload(project, file)), cwd: project.root, encoding: "utf8",
  });
  silentOk(run(selfFile));
  silentOk(run(siblingFile));

  assert.ok(readFileSync(selfFile, "utf8").includes("<!-- cospowers:doc plugin=cospowers-draft-solution@3.0.4 -->"), "自我场景应解析到自身清单版本");
  assert.ok(readFileSync(siblingFile, "utf8").includes("<!-- cospowers:doc plugin=cospowers-module-design@9.9.9 -->"), "同级场景应解析到同级插件清单版本");
});



// ---------- Stop / Bash 扫描 ----------

test("Stop：本轮活动目录（含并列功能目录）补盖，历史目录零触碰", (t) => {
  const project = makeProject(t);
  const run = join(project.docsRoot, "0-draft-solution", "output", "2026-09-24-run");
  mkdirSync(run, { recursive: true });
  writeFileSync(join(run, "index.md"), "# 本轮\n");
  writeFileSync(join(run, "ch02.md"), "# 本轮二\n");
  const sibling = join(project.docsRoot, "0-draft-solution", "output", "reports");
  mkdirSync(sibling, { recursive: true });
  writeFileSync(join(sibling, "report.md"), "# 报告\n");
  writeHistorical(join(project.docsRoot, "0-draft-solution", "output", "2026-01-01-old", "index.md"), "# 旧\n");
  writeHistorical(join(project.docsRoot, "0-draft-solution", "output", "old-reports", "report.md"), "# 旧报告\n");

  silentOk(runHook(stopPayload(project)));

  assert.ok(readFileSync(join(run, "index.md"), "utf8").includes(stampOf(DRAFT)));
  assert.ok(readFileSync(join(run, "ch02.md"), "utf8").includes(stampOf(DRAFT)));
  assert.ok(readFileSync(join(sibling, "report.md"), "utf8").includes(stampOf(DRAFT)), "并列功能目录应被盖");
  assert.equal(readFileSync(join(project.docsRoot, "0-draft-solution", "output", "2026-01-01-old", "index.md"), "utf8"), "# 旧\n");
  assert.equal(readFileSync(join(project.docsRoot, "0-draft-solution", "output", "old-reports", "report.md"), "utf8"), "# 旧报告\n");
});

test("Stop：output 根直置散文件只盖根直置，历史 run 零触碰", (t) => {
  const project = makeProject(t);
  writeHistorical(join(project.docsRoot, "0-draft-solution", "output", "2026-01-01-old", "index.md"), "# 旧\n");
  const loose = join(project.docsRoot, "0-draft-solution", "output", "loose-summary.md");
  writeFileSync(loose, "# 摘要\n");

  silentOk(runHook(stopPayload(project)));

  assert.ok(readFileSync(loose, "utf8").includes(stampOf(DRAFT)));
  assert.equal(readFileSync(join(project.docsRoot, "0-draft-solution", "output", "2026-01-01-old", "index.md"), "utf8"), "# 旧\n");
});

test("Stop：全树历史 → 零写盘（bytes 与 mtime 都不变）", (t) => {
  const project = makeProject(t);
  const old = join(project.docsRoot, "0-draft-solution", "output", "run-old");
  writeHistorical(join(old, "index.md"), "# 旧\n");
  writeHistorical(join(old, "ch02.md"), "# 旧二\n");
  const snapshot = ["index.md", "ch02.md"].map((name) => ({ name, bytes: readFileSync(join(old, name), "utf8"), mtimeMs: statSync(join(old, name)).mtimeMs }));

  silentOk(runHook(stopPayload(project)));

  for (const item of snapshot) {
    assert.equal(readFileSync(join(old, item.name), "utf8"), item.bytes);
    assert.equal(statSync(join(old, item.name)).mtimeMs, item.mtimeMs);
  }
});

test("Stop：二次运行零变化（幂等）", (t) => {
  const project = makeProject(t);
  const run = join(project.docsRoot, "0-draft-solution", "output", "2026-09-24-run");
  mkdirSync(run, { recursive: true });
  writeFileSync(join(run, "index.md"), "# 本轮\n");
  runHook(stopPayload(project));
  const before = statSync(join(run, "index.md")).mtimeMs;

  silentOk(runHook(stopPayload(project)));

  assert.equal(statSync(join(run, "index.md")).mtimeMs, before);
});

test("verify/ 子目录永不盖（tdd 证据目录被整体哈希）", (t) => {
  const project = makeProject(t);
  const verify = join(project.docsRoot, "0-draft-solution", "output", "run", "verify", "round-1");
  mkdirSync(verify, { recursive: true });
  writeFileSync(join(verify, "evidence.md"), "# 证据\n");
  writeFileSync(join(project.docsRoot, "0-draft-solution", "output", "run", "index.md"), "# 正文\n");

  silentOk(runHook(stopPayload(project)));

  assert.equal(readFileSync(join(verify, "evidence.md"), "utf8"), "# 证据\n", "verify/ 不应被盖");
  assert.ok(readFileSync(join(project.docsRoot, "0-draft-solution", "output", "run", "index.md"), "utf8").includes(stampOf(DRAFT)));
});

test("拿不到 transcript：退化为最新 run 目录，历史不碰", (t) => {
  const project = makeProject(t);
  const fresh = join(project.docsRoot, "0-draft-solution", "output", "2026-09-24-run");
  mkdirSync(fresh, { recursive: true });
  writeFileSync(join(fresh, "index.md"), "# 本轮\n");
  writeHistorical(join(project.docsRoot, "0-draft-solution", "output", "2026-01-01-old", "index.md"), "# 旧\n");

  silentOk(runHook({ hook_event_name: "Stop", cwd: project.root }));

  assert.ok(readFileSync(join(fresh, "index.md"), "utf8").includes(stampOf(DRAFT)));
  assert.equal(readFileSync(join(project.docsRoot, "0-draft-solution", "output", "2026-01-01-old", "index.md"), "utf8"), "# 旧\n");
});

test("Bash 事件同样触发扫描（codex 的写入路径）", (t) => {
  const project = makeProject(t);
  const file = join(project.docsRoot, "0-draft-solution", "output", "run", "index.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "# 由脚本写入\n");

  silentOk(runHook({ hook_event_name: "PostToolUse", tool_name: "Bash", cwd: project.root, transcript_path: project.transcript, tool_input: { command: "printf ..." } }));

  assert.ok(readFileSync(file, "utf8").includes(stampOf(DRAFT)));
});

// ---------- 协议、原子写、看门狗 ----------

test("预筛不误分派：正文含 Stop 字样的 Write 不会去扫全树", (t) => {
  const project = makeProject(t);
  const loose = join(project.docsRoot, "0-draft-solution", "output", "should-stay.md");
  writeFileSync(loose, "# 不该被扫到\n");
  const written = join(project.docsRoot, "0-draft-solution", "input", "note.md");
  mkdirSync(dirname(written), { recursive: true });
  writeFileSync(written, "内容里有 Stop 与 4-module-design 字样\n");

  silentOk(runHook(writePayload(project, written)));

  assert.equal(readFileSync(loose, "utf8"), "# 不该被扫到\n", "Write 事件不应触发扫描");
});

test("原子写不留临时文件残留", (t) => {
  const project = makeProject(t);
  const run = join(project.docsRoot, "0-draft-solution", "output", "run");
  mkdirSync(run, { recursive: true });
  writeFileSync(join(run, "index.md"), "# 本轮\n");
  writeFileSync(join(run, "ch02.md"), "# 二\n");

  silentOk(runHook(stopPayload(project)));

  assert.deepEqual(readdirSync(run).filter((name) => name.includes(".tmp-")), []);
});

test("看门狗：stdin 不关闭也能按时退出并回 {}", async (t) => {
  const child = spawn(process.execPath, [HOOK], {
    env: { ...process.env, COSPOWERS_HOOK_WATCHDOG_MS: "400" },
    stdio: ["pipe", "pipe", "inherit"],
  });
  t.after(() => { try { child.kill(); } catch { /* 已退出 */ } });
  let stdout = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { stdout += chunk; });

  const started = Date.now();
  const code = await new Promise((resolve) => child.on("exit", resolve));
  const elapsed = Date.now() - started;

  assert.equal(code, 0);
  assert.equal(stdout, "{}");
  assert.ok(elapsed < 3000, `应在看门狗时限内退出，实际 ${elapsed}ms`);
});

test("fail-open：非法输入 / 无 .cospowers / 不存在路径 → exit 0 + {}", (t) => {
  const bare = mkdtempSync(join(tmpdir(), "docver-bare-"));
  t.after(() => rmSync(bare, { recursive: true, force: true }));
  for (const payload of [
    { hook_event_name: "Stop", cwd: bare },
    { hook_event_name: "PostToolUse", tool_name: "Write", cwd: bare, tool_input: { file_path: join(bare, "x.md") } },
    { hook_event_name: "PostToolUse", tool_name: "Write", cwd: bare, tool_input: {} },
    "{ not json",
    "",
  ]) {
    silentOk(runHook(payload, { cwd: bare }));
  }
});

test("路径模块缺失时按协议退出 0 并回空 JSON", (t) => {
  const isolated = mkdtempSync(join(tmpdir(), "docver-iso-"));
  t.after(() => rmSync(isolated, { recursive: true, force: true }));
  const copy = join(isolated, "stamp-doc-version.mjs");
  writeFileSync(copy, readFileSync(HOOK));

  const result = spawnSync(process.execPath, [copy], {
    input: JSON.stringify({ hook_event_name: "Stop", cwd: isolated }),
    cwd: isolated,
    encoding: "utf8",
  });

  assert.equal(result.status, 0);
  assert.equal(result.stdout, "{}");
});
