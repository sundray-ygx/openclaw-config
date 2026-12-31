import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { assembleCandidate } from "../scripts/assemble-candidate.mjs";
import { inspectTr2 } from "../scripts/check-tr2.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "../scripts/assemble-candidate.mjs");

function fixture(t, chapterCount = 3) {
  const project = fs.mkdtempSync(join(tmpdir(), "sysreq-assembly-"));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const stage = join(project, ".cospowers/docs/2-system-requirements");
  const id = "2026-09-05-assembly-01";
  const run = join(stage, "internal", id);
  const candidate = join(run, "candidate");
  const writers = join(run, "writers");
  for (const path of [candidate, join(writers, "W1"), join(writers, "W2"), join(stage, "output")]) fs.mkdirSync(path, { recursive: true });
  const titles = Array.from({ length: chapterCount }, (_, i) => `测试主题${i + 1}`);
  const files = ["index.md", ...titles.map((title, i) => `ch${String(i + 1).padStart(2, "0")}-${title}.md`)];
  const input = join(project, "需求输入.md"), template = join(project, "模板.md");
  fs.writeFileSync(input, "这是用于验证装配行为的需求输入。");
  fs.writeFileSync(template, titles.map(title => `# ${title}`).join("\n"));
  fs.writeFileSync(join(run, "requirements-context.md"), [
    `runId: ${id}`, "runMode: interactive", `requirementInput: ${input}`, `templatePath: ${template}`,
    `candidateRoot: ${candidate}`, `outputRoot: ${join(stage, "output", id)}`,
    "frontier: none", "grillResult: user_confirmed", "authorability: passed",
  ].join("\r\n"));
  const split = Math.ceil(files.length / 2);
  const assignments = { W1: files.slice(0, split), W2: files.slice(split) };
  fs.writeFileSync(join(run, "plan.md"), [
    `Run ID: ${id}`, `Candidate Root: ${candidate}`,
    "| Task ID | 负责文件 | 依赖 Task | 写作目标 | Context/Evidence | 完成条件 | 跨章交接 |",
    "|---|---|---|---|---|---|---|",
    ...Object.entries(assignments).map(([task, names]) => `| ${task} | ${names.join(", ")} | - | 编写正文 | 目标 | 完整 | 引用 |`),
  ].join("\r\n"));
  const sources = new Map();
  for (const [task, names] of Object.entries(assignments)) {
    for (const name of names) {
      const source = join(writers, task, name);
      const content = name === "index.md"
        ? `# 文档\r\n${files.slice(1).map(name => `[章节](${name})`).join("\r\n")}\r\n`
        : `\uFEFF# ${name}\r\n\r\n含中文、Given / When / Then 和原始换行的正文。\r\n`;
      fs.writeFileSync(source, content);
      sources.set(name, source);
    }
  }
  return { project, run, candidate, writers, files, sources };
}

test("CLI copies Plan-derived files byte for byte and downstream structural checks accept them", t => {
  for (const count of [2, 5]) {
    const f = fixture(t, count);
    const result = spawnSync(process.execPath, [script, f.candidate], { cwd: tmpdir(), encoding: "utf8" });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.status, "assembled");
    assert.equal(output.fileCount, f.files.length);
    for (const [name, source] of f.sources) assert.deepEqual(fs.readFileSync(join(f.candidate, name)), fs.readFileSync(source));
    assert.equal(inspectTr2(f.candidate).fileCount, f.files.length);
  }
});

test("repeated assembly preserves integrated and incomplete files and only fills missing files", t => {
  const f = fixture(t);
  const modified = f.files[0], incomplete = f.files[1];
  fs.writeFileSync(join(f.candidate, modified), "已经整合的内容，不应被旧草稿覆盖。\n");
  fs.writeFileSync(join(f.candidate, incomplete), "");
  const result = assembleCandidate(f.candidate);
  assert.deepEqual(new Set(result.preservedFiles), new Set([modified, incomplete]));
  assert.equal(result.copiedFiles.length, f.files.length - 2);
  assert.equal(fs.readFileSync(join(f.candidate, modified), "utf8"), "已经整合的内容，不应被旧草稿覆盖。\n");
  assert.equal(fs.statSync(join(f.candidate, incomplete)).size, 0);
  assert.deepEqual(assembleCandidate(f.candidate).copiedFiles, []);
  assert.throws(() => inspectTr2(f.candidate), { code: "EMPTY_FILE" });
});

test("invalid source or candidate input fails before any copying", t => {
  const f = fixture(t);
  const lateSource = f.sources.get(f.files.at(-1));
  const original = fs.readFileSync(lateSource);
  fs.writeFileSync(lateSource, "\r\n ");
  const failure = spawnSync(process.execPath, [script, f.candidate], { encoding: "utf8" });
  assert.equal(failure.status, 1);
  assert.equal(JSON.parse(failure.stdout).code, "EMPTY_DRAFT");
  assert.deepEqual(fs.readdirSync(f.candidate), []);
  fs.writeFileSync(lateSource, original);
  fs.writeFileSync(join(f.candidate, "用户文件.md"), "保留用户文件");
  assert.throws(() => assembleCandidate(f.candidate), { code: "CANDIDATE_FILES" });
  assert.deepEqual(fs.readdirSync(f.candidate), ["用户文件.md"]);
  assert.throws(() => assembleCandidate("relative/candidate"), { code: "ABSOLUTE_PATH" });
});

test("filesystem interruption leaves complete copied files and a retry fills the remainder", t => {
  const f = fixture(t);
  const rename = fs.renameSync;
  let count = 0;
  const mock = t.mock.method(fs, "renameSync", (...args) => {
    if (++count === 2) throw Object.assign(new Error("simulated disk error"), { code: "EIO" });
    return rename(...args);
  });
  syncBuiltinESMExports();
  try {
    assert.throws(() => assembleCandidate(f.candidate), { code: "EIO" });
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(fs.readdirSync(f.candidate).length, 1);
  assert.deepEqual(fs.readFileSync(join(f.candidate, f.files[0])), fs.readFileSync(f.sources.get(f.files[0])));
  assert.equal(fs.readdirSync(f.run).some(name => name.startsWith(".assemble-")), false);
  assert.equal(assembleCandidate(f.candidate).copiedFiles.length, f.files.length - 1);
  for (const [name, source] of f.sources) assert.deepEqual(fs.readFileSync(join(f.candidate, name)), fs.readFileSync(source));
});

test("symbolic-link sources and targets are rejected without modifying their referents", t => {
  const f = fixture(t);
  const outside = join(f.project, "outside.md");
  fs.writeFileSync(outside, "不可修改");
  try {
    fs.symlinkSync(outside, join(f.candidate, f.files[0]));
  } catch (error) {
    if (["EPERM", "EACCES"].includes(error.code)) return t.skip("当前环境不允许创建符号链接");
    throw error;
  }
  assert.throws(() => assembleCandidate(f.candidate), { code: "FILE_TYPE" });
  fs.unlinkSync(join(f.candidate, f.files[0]));
  const source = f.sources.get(f.files.at(-1));
  fs.unlinkSync(source);
  fs.symlinkSync(outside, source);
  assert.throws(() => assembleCandidate(f.candidate), { code: "FILE_TYPE" });
  assert.deepEqual(fs.readdirSync(f.candidate), []);
  assert.equal(fs.readFileSync(outside, "utf8"), "不可修改");
});
