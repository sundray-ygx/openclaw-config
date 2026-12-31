#!/usr/bin/env node

import { createHash } from "node:crypto";
import { dirname, isAbsolute, join, parse, relative, resolve } from "node:path";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stageRootFor } from "../../../scripts/paths.mjs";

const TEXT_EXTENSIONS = new Set([".md", ".txt", ".json", ".yaml", ".yml", ".csv", ".log"]);
const CLOSURE_TYPES = new Set(["provided_evidence", "not_applicable", "allowed_alternative"]);

class ExternalEvidenceError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function fail(code, message) {
  throw new ExternalEvidenceError(code, message);
}

function valueAfter(flag) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function listAfter(flag) {
  const value = valueAfter(flag);
  return value ? [...new Set(value.split(/[,，]/).map((item) => item.trim()).filter(Boolean))] : [];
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

function sha256File(path) {
  return `sha256:${createHash("sha256").update(readFileSync(path)).digest("hex")}`;
}

function inside(parent, child) {
  const rel = relative(resolve(parent), resolve(child));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function resolveInputPath(value, projectRoot, stageRoot) {
  if (!value) return null;
  const path = isAbsolute(value) ? resolve(value) : resolve(stageRoot, value);
  const inputRoot = join(stageRoot, "input");
  if (!inside(inputRoot, path)) fail("SOURCE_SCOPE", `外部证据必须位于本阶段 input/：${path}`);
  if (!existsSync(path) || !statSync(path).isFile() || statSync(path).size === 0) fail("SOURCE_FILE", `外部证据不可读或为空：${path}`);
  return path;
}

function stableStagePath(path, stageRoot) {
  return relative(stageRoot, path).replaceAll("\\", "/");
}

function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}

function nextId(root) {
  const ids = existsSync(root)
    ? readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).filter((id) => /^EX-\d{3}$/.test(id))
    : [];
  const next = Math.max(0, ...ids.map((id) => Number(id.slice(3)))) + 1;
  return `EX-${String(next).padStart(3, "0")}`;
}

function effectiveCheckId(stageRoot, round, finding) {
  if (finding.checkId) return finding.checkId;
  const reviewRoot = join(stageRoot, "internal", "evaluation", `round-${round}`);
  const candidates = existsSync(reviewRoot)
    ? readdirSync(reviewRoot)
      .filter((name) => /^review-\d+\.json$/.test(name))
      .flatMap((name) => {
        try {
          return JSON.parse(readFileSync(join(reviewRoot, name), "utf8")).findings ?? [];
        } catch {
          return [];
        }
      })
      .filter((raw) => ["ruleId", "blocking", "owner", "file", "location", "problem"].every((field) => raw[field] === finding[field]))
    : [];
  const checkIds = [...new Set(candidates.map((candidate) => candidate.checkId).filter(Boolean))];
  return checkIds.length === 1 ? checkIds[0] : null;
}

function bindFindings(stageRoot, findingIds, checkId, ruleId) {
  const latestPath = join(stageRoot, "internal", "evaluation", "overall-design-evaluation.json");
  if (!existsSync(latestPath)) fail("FINDING_REPORT", "登记 EX 前必须存在最新正式 evaluation report");
  const latest = JSON.parse(readFileSync(latestPath, "utf8"));
  if (!Number.isInteger(latest.round)) fail("FINDING_REPORT", "最新 evaluation report 缺少合法 round");
  const snapshotPath = join(stageRoot, "internal", "evaluation", `round-${latest.round}`, "evaluation-report.json");
  if (!existsSync(snapshotPath)) fail("FINDING_REPORT", `缺少不可变评估快照：${snapshotPath}`);
  const report = JSON.parse(readFileSync(snapshotPath, "utf8"));
  const byId = new Map((report.findings ?? []).map((finding) => [finding.id, finding]));
  const selected = findingIds.map((id) => {
    const finding = byId.get(id);
    if (!finding) fail("FINDING_BINDING", `${id} 不存在于 round-${report.round} 正式报告`);
    if (finding.blocking !== true || finding.owner !== "main" || finding.status !== "open") fail("FINDING_BINDING", `${id} 不是 open、owner=main 的阻塞 finding`);
    if (effectiveCheckId(stageRoot, report.round, finding) !== checkId || finding.ruleId !== ruleId) fail("FINDING_BINDING", `${id} 的 checkId/ruleId 与登记参数不一致`);
    return { id, digest: `sha256:${createHash("sha256").update(JSON.stringify(finding)).digest("hex")}` };
  });
  return {
    round: report.round,
    reportPath: stableStagePath(snapshotPath, stageRoot),
    findings: selected,
  };
}

function validateManifest(manifest, manifestPath, stageRoot) {
  const issues = [];
  const add = (code, message) => issues.push({ code, message, manifestPath });
  if (manifest.schemaVersion !== 1 || !/^EX-\d{3}$/.test(manifest.externalEvidenceId ?? "")) add("MANIFEST_ID", "schemaVersion 或 EX ID 非法");
  if (!Array.isArray(manifest.findingIds) || !manifest.findingIds.length || manifest.findingIds.some((id) => !/^F-\d{3,}$/.test(id))) add("FINDING_IDS", "findingIds 必须是非空 F-NNN 列表");
  if (!manifest.checkId || !manifest.ruleId) add("CHECK_BINDING", "checkId 与 ruleId 必填");
  if (!CLOSURE_TYPES.has(manifest.closureType)) add("CLOSURE_TYPE", "closureType 非法");
  if (!manifest.rationale?.trim()) add("RATIONALE", "rationale 必填");
  if (!Array.isArray(manifest.affectedReqs) || manifest.affectedReqs.some((id) => !/^REQ-[A-Za-z0-9-]+$/.test(id))) add("AFFECTED_REQS", "affectedReqs 非法");
  if (typeof manifest.changesDesignSemantics !== "boolean") add("SEMANTICS_FLAG", "changesDesignSemantics 必须是布尔值");
  if (!Number.isInteger(manifest.findingSource?.round) || !manifest.findingSource?.reportPath || !Array.isArray(manifest.findingSource?.findings)) {
    add("FINDING_SOURCE", "findingSource 绑定不完整");
  } else {
    const boundIds = manifest.findingSource.findings.map((binding) => binding.id);
    if (boundIds.length !== manifest.findingIds?.length || manifest.findingIds?.some((id) => !boundIds.includes(id))) {
      add("FINDING_SOURCE", "findingSource 未精确覆盖 findingIds");
    }
    const reportPath = resolve(stageRoot, manifest.findingSource.reportPath);
    if (!inside(join(stageRoot, "internal", "evaluation"), reportPath) || !existsSync(reportPath)) {
      add("FINDING_SOURCE", "findingSource report 越界或缺失");
    } else {
      const report = JSON.parse(readFileSync(reportPath, "utf8"));
      if (report.round !== manifest.findingSource.round) add("FINDING_SOURCE", "findingSource round 与快照不一致");
      const byId = new Map((report.findings ?? []).map((finding) => [finding.id, finding]));
      for (const binding of manifest.findingSource.findings) {
        const finding = byId.get(binding.id);
        const digest = finding ? `sha256:${createHash("sha256").update(JSON.stringify(finding)).digest("hex")}` : null;
        if (!finding || digest !== binding.digest || effectiveCheckId(stageRoot, report.round, finding) !== manifest.checkId || finding.ruleId !== manifest.ruleId) {
          add("FINDING_SOURCE", `${binding.id} 的不可变 finding 绑定失效`);
        }
      }
    }
  }

  if (manifest.closureType === "provided_evidence") {
    for (const field of ["path", "digest", "normalizedTextPath", "normalizedTextDigest"]) {
      if (!manifest.source?.[field]) add("SOURCE_FIELDS", `source.${field} 必填`);
    }
    if (manifest.source) {
      const sourcePath = resolve(stageRoot, manifest.source.path ?? "");
      const normalizedPath = resolve(stageRoot, manifest.source.normalizedTextPath ?? "");
      for (const [label, path, digest] of [["source", sourcePath, manifest.source.digest], ["normalized", normalizedPath, manifest.source.normalizedTextDigest]]) {
        if (!inside(join(stageRoot, "input"), path) || !existsSync(path) || !statSync(path).isFile() || statSync(path).size === 0) add("SOURCE_FILE", `${label} 文件越界、缺失或为空`);
        else if (sha256File(path) !== digest) add("SOURCE_DIGEST", `${label} 文件哈希已变化`);
      }
      if (!TEXT_EXTENSIONS.has(parse(normalizedPath).ext.toLowerCase())) add("NORMALIZED_TEXT", "normalizedTextPath 必须是可读文本格式");
    }
  } else if (manifest.source !== null) {
    add("SOURCE_FORBIDDEN", `${manifest.closureType} 不得携带 source`);
  }
  return issues;
}

export function loadExternalEvidence(stageRoot) {
  const root = join(stageRoot, "internal", "external-evidence");
  const entries = [];
  const issues = [];
  if (!existsSync(root)) return { root, entries, issues };
  for (const entry of readdirSync(root, { withFileTypes: true }).filter((item) => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const manifestPath = join(root, entry.name, "manifest.json");
    if (!existsSync(manifestPath)) {
      issues.push({ code: "MANIFEST_MISSING", message: `${entry.name} 缺少 manifest.json`, manifestPath });
      continue;
    }
    let manifest;
    try {
      manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    } catch (error) {
      issues.push({ code: "MANIFEST_JSON", message: error.message, manifestPath });
      continue;
    }
    const manifestIssues = validateManifest(manifest, manifestPath, stageRoot);
    issues.push(...manifestIssues);
    entries.push({ ...manifest, manifestPath, valid: manifestIssues.length === 0 });
  }
  return { root, entries, issues };
}

export function recordExternalEvidence(args = {}) {
  const projectRoot = findProjectRoot(args.cwd ?? process.cwd());
  if (!projectRoot) fail("PROJECT_ROOT", "无法定位包含 .cospowers 的项目根目录");
  const stageRoot = stageRootFor(projectRoot);
  const findingIds = args.findingIds ?? [];
  if (!findingIds.length || findingIds.some((id) => !/^F-\d{3,}$/.test(id))) fail("FINDING_IDS", "--finding-ids 必须是非空 F-NNN 列表");
  if (!args.checkId || !args.ruleId || !args.rationale?.trim()) fail("BINDING", "--check-id、--rule-id 与 --rationale 必填");
  if (!CLOSURE_TYPES.has(args.closureType)) fail("CLOSURE_TYPE", "--closure-type 非法");
  if (typeof args.changesDesignSemantics !== "boolean") fail("SEMANTICS_FLAG", "--changes-design-semantics 必须是 true 或 false");
  const affectedReqs = args.affectedReqs ?? [];
  if (affectedReqs.some((id) => !/^REQ-[A-Za-z0-9-]+$/.test(id))) fail("AFFECTED_REQS", "--affected-reqs 只能包含 REQ ID");
  const existing = loadExternalEvidence(stageRoot);
  const duplicateFinding = existing.entries.find((entry) => entry.findingIds?.some((id) => findingIds.includes(id)));
  if (duplicateFinding) fail("FINDING_ALREADY_BOUND", `${duplicateFinding.externalEvidenceId} 已绑定本次 finding`);
  const findingSource = bindFindings(stageRoot, findingIds, args.checkId, args.ruleId);

  let source = null;
  if (args.closureType === "provided_evidence") {
    const sourcePath = resolveInputPath(args.source, projectRoot, stageRoot);
    const normalizedPath = args.normalizedText
      ? resolveInputPath(args.normalizedText, projectRoot, stageRoot)
      : sourcePath;
    if (!sourcePath) fail("SOURCE_REQUIRED", "provided_evidence 必须提供 --source");
    if (!TEXT_EXTENSIONS.has(parse(normalizedPath).ext.toLowerCase())) fail("NORMALIZED_TEXT", "非文本来源必须另给 --normalized-text 文本提取件");
    source = {
      path: stableStagePath(sourcePath, stageRoot),
      digest: sha256File(sourcePath),
      normalizedTextPath: stableStagePath(normalizedPath, stageRoot),
      normalizedTextDigest: sha256File(normalizedPath),
    };
  } else if (args.source || args.normalizedText) {
    fail("SOURCE_FORBIDDEN", `${args.closureType} 不得提供 source`);
  }

  const root = join(stageRoot, "internal", "external-evidence");
  const externalEvidenceId = nextId(root);
  const manifestPath = join(root, externalEvidenceId, "manifest.json");
  const manifest = {
    schemaVersion: 1,
    externalEvidenceId,
    findingIds,
    checkId: args.checkId,
    ruleId: args.ruleId,
    closureType: args.closureType,
    source,
    rationale: args.rationale.trim(),
    affectedReqs,
    changesDesignSemantics: args.changesDesignSemantics,
    findingSource,
  };
  writeJsonAtomic(manifestPath, manifest);
  return { status: "recorded", externalEvidenceId, manifestPath };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const command = process.argv[2];
    if (command === "record") {
      const rawSemantics = valueAfter("--changes-design-semantics");
      const result = recordExternalEvidence({
        findingIds: listAfter("--finding-ids"),
        checkId: valueAfter("--check-id"),
        ruleId: valueAfter("--rule-id"),
        closureType: valueAfter("--closure-type"),
        source: valueAfter("--source"),
        normalizedText: valueAfter("--normalized-text"),
        rationale: valueAfter("--rationale"),
        affectedReqs: listAfter("--affected-reqs"),
        changesDesignSemantics: rawSemantics === "true" ? true : rawSemantics === "false" ? false : undefined,
      });
      process.stdout.write(`${JSON.stringify(result)}\n`);
    } else if (command === "validate") {
      const projectRoot = findProjectRoot(process.cwd());
      if (!projectRoot) fail("PROJECT_ROOT", "无法定位包含 .cospowers 的项目根目录");
      const report = loadExternalEvidence(stageRootFor(projectRoot));
      process.stdout.write(`${JSON.stringify({ status: report.issues.length ? "invalid" : "valid", entryCount: report.entries.length, issues: report.issues })}\n`);
      if (report.issues.length) process.exitCode = 1;
    } else {
      fail("COMMAND", "命令必须是 record 或 validate");
    }
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ status: "invalid", code: error.code ?? "INTERNAL_ERROR", message: error.message })}\n`);
    process.exitCode = 1;
  }
}
