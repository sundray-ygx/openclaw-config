/**
 * 候选目录盖印的契约测试：盖印必须发生在算哈希之前，
 * 否则评估绑定行里记的哈希描述的不是交付出去的那份字节。
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { assembleCandidate } from "../scripts/assemble-candidate.mjs";
import { inspectTr2 } from "../scripts/check-tr2.mjs";

const PLUGIN_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const meta = JSON.parse(fs.readFileSync(join(PLUGIN_ROOT, ".claude-plugin", "plugin.json"), "utf8"));
const BOM = String.fromCharCode(0xFEFF);
const MD_STAMP = `<!-- cospowers:doc plugin=${meta.name}@${meta.version} -->`;

/** 造一个能通过结构校验的候选目录（沿用 assembly 测试的 fixture 形态）。 */
function fixture(t, chapterCount = 2) {
  const project = fs.mkdtempSync(join(tmpdir(), "sysreq-stamp-"));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const stage = join(project, ".cospowers/docs/2-system-requirements");
  const id = "2026-09-23-stamp-01";
  const run = join(stage, "internal", id);
  const candidate = join(run, "candidate");
  const writers = join(run, "writers");
  for (const path of [candidate, join(writers, "W1"), join(stage, "output")]) fs.mkdirSync(path, { recursive: true });
  const titles = Array.from({ length: chapterCount }, (_, i) => `测试主题${i + 1}`);
  const files = ["index.md", ...titles.map((title, i) => `ch${String(i + 1).padStart(2, "0")}-${title}.md`)];
  const input = join(project, "需求输入.md"), template = join(project, "模板.md");
  fs.writeFileSync(input, "这是用于验证盖印行为的需求输入。");
  fs.writeFileSync(template, titles.map((title) => `# ${title}`).join("\n"));
  fs.writeFileSync(join(run, "requirements-context.md"), [
    `runId: ${id}`, "runMode: interactive", `requirementInput: ${input}`, `templatePath: ${template}`,
    `candidateRoot: ${candidate}`, `outputRoot: ${join(stage, "output", id)}`,
    "frontier: none", "grillResult: user_confirmed", "authorability: passed",
  ].join("\r\n"));
  fs.writeFileSync(join(run, "plan.md"), [
    `Run ID: ${id}`, `Candidate Root: ${candidate}`,
    "| Task ID | 负责文件 | 依赖 Task | 写作目标 | Context/Evidence | 完成条件 | 跨章交接 |",
    "|---|---|---|---|---|---|---|",
    `| W1 | ${files.join(", ")} | - | 编写正文 | 目标 | 完整 | 引用 |`,
  ].join("\r\n"));
  for (const name of files) {
    const source = join(writers, "W1", name);
    const content = name === "index.md"
      ? `# 文档\r\n${files.slice(1).map((n) => `[章节](${n})`).join("\r\n")}\r\n`
      : `${BOM}# ${name}\r\n\r\n含中文、Given / When / Then 和原始换行的正文。\r\n`;
    fs.writeFileSync(source, content);
  }
  assembleCandidate(candidate);
  return { project, run, candidate, files };
}

/** 头部位置：frontmatter 之后首个非空行；无 frontmatter 则第 0 行。 */
function headLineIndex(lines) {
  if (lines[0]?.trim() !== "---") return 0;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === "---") {
      for (let j = i + 1; j < lines.length; j += 1) {
        if (lines[j].trim() !== "") return j;
      }
      return lines.length;
    }
  }
  return 0;
}

/** 手工把标识行插到与实现一致的位置（有 frontmatter 插其后，否则插首行；标识后留一空行）。 */
function stampByHand(file) {
  const raw = fs.readFileSync(file, "utf8");
  const bom = raw.startsWith(BOM);
  const body = bom ? raw.slice(1) : raw;
  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  const lines = body.split(/\r?\n/);
  const at = headLineIndex(lines);
  lines.splice(at, 0, MD_STAMP, "");
  fs.writeFileSync(file, (bom ? BOM : "") + lines.join(eol), "utf8");
}

test("校验候选目录时先盖印，哈希按盖印后内容计算", (t) => {
  const fresh = fixture(t);
  const preStamped = fixture(t);
  for (const name of preStamped.files) stampByHand(join(preStamped.candidate, name));

  const freshResult = inspectTr2(fresh.candidate);
  const preStampedResult = inspectTr2(preStamped.candidate);

  for (const name of fresh.files) {
    const text = fs.readFileSync(join(fresh.candidate, name), "utf8");
    assert.ok(text.includes(MD_STAMP), `${name} 应被盖印`);
  }
  for (const name of fresh.files) {
    assert.deepEqual(
      fs.readFileSync(join(fresh.candidate, name)),
      fs.readFileSync(join(preStamped.candidate, name)),
      `${name} 盖印结果应与手工盖印逐字节一致`,
    );
  }
  assert.equal(freshResult.tr2Hash, preStampedResult.tr2Hash, "哈希应描述盖印后的字节");
});

test("重复校验幂等：字节与 tr2Hash 都不变", (t) => {
  const f = fixture(t);
  const first = inspectTr2(f.candidate);
  const snapshot = f.files.map((name) => [name, fs.readFileSync(join(f.candidate, name)), fs.statSync(join(f.candidate, name)).mtimeMs]);

  const second = inspectTr2(f.candidate);

  assert.equal(second.tr2Hash, first.tr2Hash);
  for (const [name, bytes, mtimeMs] of snapshot) {
    assert.deepEqual(fs.readFileSync(join(f.candidate, name)), bytes, `${name} 字节不应再变`);
    assert.equal(fs.statSync(join(f.candidate, name)).mtimeMs, mtimeMs, `${name} 不应被重写`);
  }
});

test("头部标识版本不符 → 原位修正为真实版本（只看头部）", (t) => {
  const f = fixture(t);
  const target = join(f.candidate, f.files[1]);
  const raw = fs.readFileSync(target, "utf8"); // 保留原正文，避免破坏结构校验
  // 伪标识：形态完整但版本错误，置于头部
  fs.writeFileSync(target, `<!-- cospowers:doc plugin=${meta.name}@1.0.0 -->\r\n\r\n${raw}`, "utf8");

  inspectTr2(f.candidate);

  const text = fs.readFileSync(target, "utf8");
  assert.ok(text.includes(MD_STAMP), "应被修正为真实版本标识");
  assert.ok(!text.includes("@1.0.0"), "错误版本不应残留");
  assert.equal((text.match(/cospowers:doc/gi) || []).length, 1, "修正后只应有一处标识");
});

test("正文里的 cospowers:doc 与其它注释一律当正文保留", (t) => {
  const f = fixture(t);
  const target = join(f.candidate, f.files[1]);
  const raw = fs.readFileSync(target, "utf8");
  const extra = [
    "<!-- cospowers:task-facts:start -->",
    "| 事实 |",
    "<!-- cospowers:task-facts:end -->",
    "",
    "<!-- cospowers:doc plugin=别的@9.9.9 -->",
    "",
  ].join("\r\n");
  fs.writeFileSync(target, `${raw}${extra}`, "utf8");

  inspectTr2(f.candidate);

  const text = fs.readFileSync(target, "utf8");
  const lines = text.split(/\r?\n/);
  assert.equal(lines[0].trim(), MD_STAMP, "头部应插入规范标识");
  assert.ok(text.includes("<!-- cospowers:task-facts:start -->"), "task-facts 注释不得被删");
  assert.ok(text.includes("<!-- cospowers:doc plugin=别的@9.9.9 -->"), "正文伪标识当正文保留");
});

test("盖印失败时整体失败（fail-closed），不让哈希静默漂移", (t) => {
  const f = fixture(t);
  const locked = join(f.candidate, f.files[1]);
  fs.chmodSync(locked, 0o444); // 模拟权限/占用导致写失败
  try {
    assert.throws(() => inspectTr2(f.candidate), (error) => error.code === "STAMP_FAILED");
  } finally {
    fs.chmodSync(locked, 0o644);
  }

  // 解除后重跑：盖印补齐，随后两次校验哈希一致
  const first = inspectTr2(f.candidate);
  const second = inspectTr2(f.candidate);
  assert.equal(second.tr2Hash, first.tr2Hash);
  assert.ok(fs.readFileSync(locked, "utf8").includes(MD_STAMP), "解除后应补齐盖印");
});
