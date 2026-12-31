#!/usr/bin/env node

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { stageRootFor } from "../../../scripts/paths.mjs";

const ID_RE = /^EV-\d{3}$/;
const REQ_RE = /^REQ-[A-Za-z0-9-]+$/;
const RISKS = new Set(["L1", "L2", "L3"]);
const PHASES = new Set(["trd", "plan"]);

class EvidenceError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

function valueAfter(flag) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function findProjectRoot(start) {
  let current = resolve(start);
  const root = parse(current).root;
  while (true) {
    if (existsSync(join(current, ".cospowers"))) return current;
    if (current === root) return null;
    current = dirname(current);
  }
}

function normalizeText(value) {
  return String(value ?? "").replace(/\r\n?/g, "\n");
}

function digest(value) {
  return `sha256:${createHash("sha256").update(normalizeText(value), "utf8").digest("hex")}`;
}

function isInside(parent, child) {
  const rel = relative(resolve(parent), resolve(child));
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel));
}

function markdownFiles(dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return markdownFiles(path);
    return entry.isFile() && entry.name.toLowerCase().endsWith(".md") ? [path] : [];
  });
}

export function collectEvidenceRefs(text) {
  return [...new Set(String(text ?? "").match(/\bEV-\d{3}\b/g) ?? [])];
}

export function loadEvidenceRegistry(registryPath, projectRoot) {
  const issues = [];
  const add = (code, message) => issues.push({ code, message });
  let data = null;
  if (!registryPath || !existsSync(registryPath) || !statSync(registryPath).isFile()) {
    add("EVIDENCE-REGISTRY-MISSING", `Evidence Registry 不可读：${registryPath ?? "<missing>"}`);
    return { registryPath, data, entries: [], byId: new Map(), freshIds: [], staleIds: [], issues };
  }
  try {
    data = JSON.parse(readFileSync(registryPath, "utf8"));
  } catch (error) {
    add("EVIDENCE-REGISTRY-JSON", `Evidence Registry JSON 无法解析：${error.message}`);
    return { registryPath, data, entries: [], byId: new Map(), freshIds: [], staleIds: [], issues };
  }
  if (data?.schemaVersion !== 1) add("EVIDENCE-SCHEMA", "schemaVersion 必须为 1");
  if (!Array.isArray(data?.entries)) add("EVIDENCE-ENTRIES", "entries 必须是数组");
  const entries = Array.isArray(data?.entries) ? data.entries : [];
  const byId = new Map();
  const freshIds = [];
  const staleIds = [];
  const stageRoot = projectRoot ? stageRootFor(projectRoot) : null;

  for (const [index, entry] of entries.entries()) {
    const at = `entries[${index}]`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      add("EVIDENCE-ENTRY", `${at} 必须是对象`);
      continue;
    }
    const id = entry.id;
    if (!ID_RE.test(id ?? "")) add("EVIDENCE-ID", `${at}.id 必须是 EV-NNN`);
    if (byId.has(id)) add("EVIDENCE-ID-DUPLICATE", `Evidence ID 重复：${id}`);
    if (id) byId.set(id, entry);
    if (typeof entry.claim !== "string" || !entry.claim.trim()) add("EVIDENCE-CLAIM", `${id ?? at} 缺少原子事实 claim`);
    if (!PHASES.has(entry.verifiedPhase)) add("EVIDENCE-PHASE", `${id ?? at}.verifiedPhase 必须是 trd 或 plan`);
    if (!RISKS.has(entry.risk)) add("EVIDENCE-RISK", `${id ?? at}.risk 必须是 L1、L2 或 L3`);
    if (!Array.isArray(entry.affectedReqs) || entry.affectedReqs.length === 0 || entry.affectedReqs.some((req) => !REQ_RE.test(req))) {
      add("EVIDENCE-REQ", `${id ?? at}.affectedReqs 必须包含至少一个合法 REQ-XXX`);
    }
    const source = entry.source;
    if (!source || typeof source !== "object" || Array.isArray(source)) {
      add("EVIDENCE-SOURCE", `${id ?? at} 缺少 source`);
      staleIds.push(id);
      continue;
    }
    if (typeof source.path !== "string" || !source.path.trim() || isAbsolute(source.path)) add("EVIDENCE-SOURCE-PATH", `${id ?? at}.source.path 必须是项目根相对路径`);
    if (typeof source.locator !== "string" || !source.locator.trim()) add("EVIDENCE-LOCATOR", `${id ?? at} 缺少 source.locator`);
    if (typeof source.excerpt !== "string" || !source.excerpt.trim()) add("EVIDENCE-EXCERPT", `${id ?? at} 缺少 source.excerpt`);
    if (!(source.digest === "pending" || /^sha256:[a-f0-9]{64}$/.test(source.digest ?? ""))) add("EVIDENCE-DIGEST", `${id ?? at}.source.digest 必须是 pending 或 sha256`);

    const sourcePath = projectRoot && typeof source.path === "string" && !isAbsolute(source.path)
      ? resolve(projectRoot, source.path)
      : null;
    let fresh = true;
    if (!sourcePath || !isInside(projectRoot, sourcePath) || (stageRoot && isInside(stageRoot, sourcePath))) {
      add("EVIDENCE-SOURCE-SCOPE", `${id ?? at} 的来源必须位于项目内且不能来自本阶段产物`);
      fresh = false;
    } else if (!existsSync(sourcePath) || !statSync(sourcePath).isFile()) {
      fresh = false;
    } else {
      const sourceText = normalizeText(readFileSync(sourcePath, "utf8"));
      const excerpt = normalizeText(source.excerpt);
      if (!excerpt || !sourceText.includes(excerpt)) fresh = false;
      if (source.digest !== digest(excerpt)) fresh = false;
    }
    (fresh ? freshIds : staleIds).push(id);
  }

  return {
    registryPath,
    data,
    entries,
    byId,
    freshIds: [...new Set(freshIds.filter(Boolean))],
    staleIds: [...new Set(staleIds.filter(Boolean))],
    issues,
  };
}

export function requireEvidenceRefs(report, ids, { requireFresh = true } = {}) {
  const issues = [];
  const fresh = new Set(report.freshIds);
  for (const id of [...new Set(ids)]) {
    if (!report.byId.has(id)) issues.push({ code: "EVIDENCE-REF-MISSING", message: `引用了不存在的 ${id}` });
    else if (requireFresh && !fresh.has(id)) issues.push({ code: "EVIDENCE-REF-STALE", message: `引用的 ${id} 来源已变化或摘要无效` });
  }
  return issues;
}

function initRegistry(path) {
  if (existsSync(path)) return false;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify({ schemaVersion: 1, entries: [] }, null, 2)}\n`);
  return true;
}

function refreshIds(path, ids, projectRoot) {
  const data = JSON.parse(readFileSync(path, "utf8"));
  const wanted = new Set(ids);
  const found = new Set();
  const invalidIds = [];
  for (const entry of data.entries ?? []) {
    if (!wanted.has(entry.id)) continue;
    found.add(entry.id);
    const sourcePath = resolve(projectRoot, entry.source?.path ?? "");
    const excerpt = normalizeText(entry.source?.excerpt);
    if (!excerpt || !isInside(projectRoot, sourcePath) || !existsSync(sourcePath) || !normalizeText(readFileSync(sourcePath, "utf8")).includes(excerpt)) {
      invalidIds.push(entry.id);
      continue;
    }
    entry.source.digest = digest(excerpt);
  }
  const missingIds = [...wanted].filter((id) => !found.has(id));
  if (missingIds.length) {
    throw new EvidenceError("EVIDENCE-REF-MISSING", `无法刷新不存在的 Evidence：${missingIds.join(", ")}`, { missingIds });
  }
  if (invalidIds.length) {
    throw new EvidenceError(
      "EVIDENCE-REFRESH-SOURCE",
      `以下 Evidence 的 excerpt 不存在于当前来源：${invalidIds.join(", ")}`,
      { invalidIds },
    );
  }
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const projectRoot = findProjectRoot(process.cwd());
    if (!projectRoot) throw new EvidenceError("PROJECT_ROOT", "无法定位包含 .cospowers 的项目根目录");
    const stageRoot = stageRootFor(projectRoot);
    const registryPath = resolve(valueAfter("--registry") ?? join(stageRoot, "internal", "evidence-registry.json"));
    const initialized = process.argv.includes("--init") ? initRegistry(registryPath) : false;
    const refresh = (valueAfter("--refresh-ids") ?? "").split(/[,，]/).map((id) => id.trim()).filter(Boolean);
    if (refresh.length) refreshIds(registryPath, refresh, projectRoot);
    const report = loadEvidenceRegistry(registryPath, projectRoot);
    const refs = new Set((valueAfter("--require-ids") ?? "").split(/[,，]/).map((id) => id.trim()).filter(Boolean));
    const refsDir = valueAfter("--refs-dir");
    if (refsDir) {
      const resolvedDir = resolve(refsDir);
      for (const path of markdownFiles(resolvedDir)) collectEvidenceRefs(readFileSync(path, "utf8")).forEach((id) => refs.add(id));
    }
    const refIssues = requireEvidenceRefs(report, [...refs]);
    const issues = [...report.issues, ...refIssues];
    const result = {
      status: issues.length ? "invalid" : "valid",
      registryPath,
      initialized,
      entryCount: report.entries.length,
      referencedIds: [...refs],
      freshIds: report.freshIds,
      staleIds: report.staleIds,
      issues,
    };
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (issues.length) process.exitCode = 1;
  } catch (error) {
    const code = error instanceof EvidenceError ? error.code : "INTERNAL_ERROR";
    const details = error instanceof EvidenceError ? error.details : {};
    process.stderr.write(`${JSON.stringify({ status: "invalid", code, message: error.message, ...details })}\n`);
    process.exitCode = 1;
  }
}
