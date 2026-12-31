#!/usr/bin/env node

import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { plannedFiles } from "./check-plan.mjs";
import { recordProgress } from "./run-progress.mjs";

class CheckError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const PLACEHOLDERS = [
  /\[待确认\]/g,
  /\[用户待补充\]/g,
  /\[待完善\]/g,
  /\bTODO\b/gi,
  /\bTBD\b/gi,
  /\[待填写(?:内容)?\]/g,
];

function fail(code, message) {
  throw new CheckError(code, message);
}

function digest(bytes) {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function lineNumber(text, index) {
  return text.slice(0, index).split("\n").length;
}

// 按括号配对读取内联链接，避免文件名中的括号被误当作链接结尾。
function* inlineLinks(text) {
  for (const match of text.matchAll(/\[[^\]]+\]\(/g)) {
    const start = match.index + match[0].length;
    let depth = 1;
    for (let index = start; index < text.length; index += 1) {
      const char = text[index];
      if (char === "\\") {
        index += 1;
      } else if (char === "(") {
        depth += 1;
      } else if (char === ")" && --depth === 0) {
        const raw = text.slice(start, index).trim();
        const destination = raw.match(/^<([^>]*)>(?:\s+["'][\s\S]*["'])?$/)
          ?? raw.match(/^(\S+)(?:\s+["'][\s\S]*["'])?$/);
        yield { index: match.index, target: (destination?.[1] ?? raw).replace(/\\([\\()])/g, "$1") };
        break;
      }
    }
  }
}

function linkPath(target) {
  const path = target.split("#", 1)[0];
  try { return decodeURIComponent(path); }
  catch { return path; } // 无效编码仍按原目标检查，报告具体坏链接。
}

function inside(parent, child) {
  const path = relative(parent, child);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}

export function expectedFiles(root, declaredFiles) {
  root = resolve(root);
  if (!existsSync(root) || !statSync(root).isDirectory() || lstatSync(root).isSymbolicLink()) {
    fail("INVALID_DIRECTORY", `TR2 candidate must be a real directory: ${root}`);
  }
  if (!Array.isArray(declaredFiles)) {
    const planPath = resolve(root, "../plan.md");
    if (!existsSync(planPath)) fail("PLAN_PATH", `candidate plan is missing: ${planPath}`);
    declaredFiles = plannedFiles(planPath);
  }
  const expected = [...declaredFiles];
  const expectedSet = new Set(expected);
  if (expected.length === 0 || expectedSet.size !== expected.length || !expectedSet.has("index.md")) {
    fail("PLAN_FILE_SET", "plan must declare a unique Markdown file set containing index.md");
  }
  const names = readdirSync(root).sort();
  for (const name of names) {
    const path = resolve(root, name);
    const info = lstatSync(path);
    if (!info.isFile() || info.isSymbolicLink()) fail("UNEXPECTED_FILE", `candidate contains a non-regular file: ${name}`);
    if (!expectedSet.has(name)) {
      fail("UNEXPECTED_FILE", `candidate contains an unexpected file: ${name}`);
    }
  }
  const missing = expected.filter((name) => !names.includes(name));
  if (names.length !== expected.length || missing.length > 0) {
    fail("TR2_FILE_SET", `candidate must contain exactly the files declared by Plan; missing: ${missing.join(", ") || "none"}`);
  }
  return names;
}

// ---------- 生产者版本标识（doc-version） ----------
// 盖印必须发生在算哈希之前：评估报告的绑定行记 tr2Hash，后续 verify/amend 都按它复检候选，
// 绑定描述的必须是交付出去的那份字节。幂等：已带标识的文件不写盘，正式目录复检时是空操作。
// 盖印失败（权限、并发写入、目录不可读）一律让校验失败，不静默放过：
// 漏盖会让同一候选两次校验得到不同的 tr2Hash，绑定随之漂移。

const STAMP_MAX_DEPTH = 20;
const STAMP_MAX_FILES = 2000;

/**
 * 标识行的严格形态：注释独占整行、含完整 `plugin=<名>@<版本>` 结构。
 * `cospowers:doc` 字面太通用，AI 可能在正文或说明注释里随手写到它——只有形态完整的才当标识，
 * 其余一律当正文（避免误删/误替）。规则与 master 盖印 hook 保持一致。
 */
function stampLineRe(isYaml) {
  return isYaml
    ? /^#\s*cospowers:doc\s+plugin=[\w.-]+@[\w.+-]+\s*$/
    : /^<!--\s*cospowers:doc\s+plugin=[\w.-]+@[\w.+-]+\s*-->$/;
}
const STAMP_FIELD_RE = /cospowers:doc\s+plugin=([\w.-]+)@([\w.+-]+)/i;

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

function stampOne(pluginMeta, path) {
  const before = statSync(path);
  if (!before.isFile()) return;
  const raw = readFileSync(path, "utf8");
  if (raw.trim() === "") return; // 空产物不盖印：避免把"文件为空"洗白成有内容（trim 同时覆盖仅 BOM 的情况）
  const bom = raw.startsWith(String.fromCharCode(0xFEFF));
  const body = bom ? raw.slice(1) : raw;
  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  const isYaml = /\.ya?ml$/i.test(path);
  const lines = body.split(/\r?\n/);
  const at = headLineIndex(lines);
  const head = lines[at] ?? "";
  const isStampLine = stampLineRe(isYaml).test(head);
  if (isStampLine) {
    const match = STAMP_FIELD_RE.exec(head);
    if (match && match[1] === pluginMeta.name && match[2] === pluginMeta.version) return; // 头部已是正确标识
  }
  const tag = isYaml
    ? `# cospowers:doc plugin=${pluginMeta.name}@${pluginMeta.version}`
    : `<!-- cospowers:doc plugin=${pluginMeta.name}@${pluginMeta.version} -->`;
  // 头部是形态完整的标识行 → 替换该行；否则在头部插入（其余内容一律保留，含伪标识与其它注释）
  if (isStampLine) lines[at] = tag;
  else lines.splice(at, 0, tag, "");
  const stamped = lines.join(eol);
  const after = statSync(path);
  if (after.mtimeMs !== before.mtimeMs || after.size !== before.size) {
    throw new Error("file changed while stamping");
  }
  writeFileSync(path, (bom ? String.fromCharCode(0xFEFF) : "") + stamped, "utf8");
}

function stampOutputTree(root) {
  let pluginMeta;
  try {
    pluginMeta = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", ".claude-plugin", "plugin.json"), "utf8"));
  } catch (error) {
    fail("STAMP_FAILED", `producer manifest unreadable: ${error.message}`);
  }
  const failures = [];
  const queue = [[root, 0]];
  let seen = 0;
  while (queue.length > 0 && seen < STAMP_MAX_FILES) {
    const [dir, depth] = queue.shift();
    if (depth > STAMP_MAX_DEPTH) continue;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); }
    catch (error) { failures.push(`${dir}: ${error.message}`); continue; }
    for (const entry of entries) {
      if (seen >= STAMP_MAX_FILES) { failures.push(`file cap ${STAMP_MAX_FILES} reached`); break; }
      if (entry.isDirectory()) { queue.push([join(dir, entry.name), depth + 1]); continue; }
      if (!entry.isFile() || !/\.(?:md|ya?ml)$/i.test(entry.name)) continue;
      seen += 1;
      const path = join(dir, entry.name);
      try { stampOne(pluginMeta, path); } catch (error) { failures.push(`${entry.name}: ${error.message}`); }
    }
  }
  if (failures.length > 0) fail("STAMP_FAILED", `cannot stamp candidate documents: ${failures.join("; ")}`);
}

export function inspectTr2(root, { declaredFiles } = {}) {
  root = resolve(root);
  // 与产物清单解耦：进入校验前递归盖印目录下全部文档（下方哈希按盖印后内容计算）。
  stampOutputTree(root);
  const names = expectedFiles(root, declaredFiles);
  const known = new Set(names);
  const hashes = [];
  const placeholders = [];
  const brokenLinks = [];
  const contents = new Map();

  for (const name of names) {
    const path = resolve(root, name);
    const bytes = readFileSync(path);
    const text = bytes.toString("utf8");
    if (text.trim() === "") fail("EMPTY_FILE", `candidate file is empty: ${name}`);
    contents.set(name, text);
    hashes.push([name, digest(bytes)]);

    for (const pattern of PLACEHOLDERS) {
      for (const match of text.matchAll(pattern)) placeholders.push(`${name}:${lineNumber(text, match.index)}:${match[0]}`);
    }

    for (const match of inlineLinks(text)) {
      const target = match.target;
      if (/^(?:https?:|mailto:|#)/i.test(target)) continue;
      const withoutAnchor = linkPath(target);
      const resolved = resolve(root, withoutAnchor);
      if (!inside(root, resolved) || !known.has(basename(withoutAnchor)) || !existsSync(resolved)) {
        brokenLinks.push(`${name}:${lineNumber(text, match.index)}:${target}`);
      }
    }

  }

  if (placeholders.length > 0) fail("PLACEHOLDER", `candidate contains unresolved placeholders: ${placeholders.join(", ")}`);
  if (brokenLinks.length > 0) fail("BROKEN_LINK", `candidate contains broken local links: ${brokenLinks.join(", ")}`);

  const chapterFiles = names.filter((name) => name !== "index.md");
  const linked = [];
  for (const match of inlineLinks(contents.get("index.md"))) {
    const target = basename(linkPath(match.target));
    if (chapterFiles.includes(target) && !linked.includes(target)) linked.push(target);
  }
  if (linked.length !== chapterFiles.length) {
    fail("INDEX_COVERAGE", "index.md must link every Plan-declared content file");
  }

  hashes.sort(([left], [right]) => left.localeCompare(right));
  const tr2Hash = digest(JSON.stringify(hashes));
  return { status: "valid", root, files: names, fileCount: names.length, tr2Hash };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) fail("USAGE", "usage: check-tr2.mjs <candidate-root>");
    const result = inspectTr2(process.argv[2]);
    recordProgress(dirname(resolve(process.argv[2])), "candidate");
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (error) {
    const code = error instanceof CheckError ? error.code : "INTERNAL_ERROR";
    process.stderr.write(`${JSON.stringify({ status: "invalid", code, message: error.message })}\n`);
    process.exitCode = 1;
  }
}
