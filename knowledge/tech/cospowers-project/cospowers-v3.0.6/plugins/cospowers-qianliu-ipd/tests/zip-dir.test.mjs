import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { crc32, listZip, packDir } from "../skills/cos-qianliu-ipd/scripts/zip-dir.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "..", "skills", "cos-qianliu-ipd", "scripts", "zip-dir.mjs");

const root = mkdtempSync(join(tmpdir(), "zip-dir-test-"));
test.after(() => rmSync(root, { recursive: true, force: true }));

function buildSample(src) {
  const files = {
    "系统需求规格说明书.md": Buffer.from("# 系统需求\n中文内容 UTF-8。", "utf8"),
    "readme 说明.txt": Buffer.from("说明文件", "utf8"),
    "附录/需求追踪矩阵.bin": Buffer.from(Array.from({ length: 4096 }, (_, i) => i % 251)),
  };
  for (const rel of Object.keys(files)) {
    const full = join(src, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, files[rel]);
  }
  return files;
}

function extractAll(zipBuf) {
  let eocd = -1;
  for (let i = zipBuf.length - 22; i >= 0; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  assert.ok(eocd >= 0, "EOCD found");
  const count = zipBuf.readUInt16LE(eocd + 10);
  const cdStart = zipBuf.readUInt32LE(eocd + 16);
  const out = {};
  let p = cdStart;
  for (let k = 0; k < count; k++) {
    assert.equal(zipBuf.readUInt32LE(p), 0x02014b50, "central dir signature");
    const flags = zipBuf.readUInt16LE(p + 8);
    const nameLen = zipBuf.readUInt16LE(p + 28);
    const extraLen = zipBuf.readUInt16LE(p + 30);
    const commentLen = zipBuf.readUInt16LE(p + 32);
    const localOff = zipBuf.readUInt32LE(p + 42);
    const name = zipBuf.toString("utf8", p + 46, p + 46 + nameLen);
    assert.ok(flags & 0x0800, `UTF-8 flag set for ${name}`);

    assert.equal(zipBuf.readUInt32LE(localOff), 0x04034b50, "local header signature");
    const lfNameLen = zipBuf.readUInt16LE(localOff + 26);
    const lfExtraLen = zipBuf.readUInt16LE(localOff + 28);
    assert.equal(zipBuf.toString("utf8", localOff + 30, localOff + 30 + lfNameLen), name, "LFH name matches CDH");
    const compSize = zipBuf.readUInt32LE(localOff + 18);
    const dataStart = localOff + 30 + lfNameLen + lfExtraLen;
    const compressed = zipBuf.subarray(dataStart, dataStart + compSize);
    const content = inflateRawSync(compressed);
    assert.equal(crc32(content), zipBuf.readUInt32LE(localOff + 14), `crc matches for ${name}`);
    out[name] = content;
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

test("packs nested utf-8 files and round-trips content", async () => {
  const src = join(root, "sample");
  mkdirSync(src, { recursive: true });
  const files = buildSample(src);
  const outZip = join(root, "sample.zip");

  const result = await packDir(src, outZip);
  assert.equal(result.count, Object.keys(files).length);

  const entries = listZip(outZip);
  assert.deepEqual(entries.map((e) => e.name).sort(), Object.keys(files).sort());
  for (const e of entries) assert.equal(e.utf8, true);

  const extracted = extractAll(readFileSync(outZip));
  for (const [rel, content] of Object.entries(files)) {
    assert.ok(extracted[rel], `entry exists: ${rel}`);
    assert.deepEqual(extracted[rel], content, `content matches: ${rel}`);
  }
});

test("excludes an output zip placed inside the source directory", async () => {
  const src = join(root, "selfzip");
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, "a.txt"), "A", "utf8");
  const outZip = join(src, "out.zip");
  writeFileSync(outZip, "stale", "utf8");

  const result = await packDir(src, outZip);
  assert.equal(result.count, 1);
  assert.deepEqual(listZip(outZip).map((e) => e.name), ["a.txt"]);
});

test("empty directory yields a valid empty zip", async () => {
  const src = join(root, "empty");
  mkdirSync(src, { recursive: true });
  const outZip = join(root, "empty.zip");

  const result = await packDir(src, outZip);
  assert.equal(result.count, 0);
  assert.deepEqual(listZip(outZip), []);
});

test("CLI packs and --list prints entry names", async () => {
  const src = join(root, "cli");
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, "系统需求.md"), "内容", "utf8");
  const outZip = join(root, "cli.zip");

  execFileSync(process.execPath, [script, src, outZip], { encoding: "utf8" });
  const listed = execFileSync(process.execPath, [script, "--list", outZip], { encoding: "utf8" })
    .trim()
    .split(/\r?\n/)
    .filter(Boolean);
  assert.deepEqual(listed, ["系统需求.md"]);
});
