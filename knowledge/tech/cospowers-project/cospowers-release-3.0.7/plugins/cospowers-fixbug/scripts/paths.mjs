#!/usr/bin/env node

/**
 * 本插件的路径解析入口。
 *
 * 输出项目根和产物根，其余路径由调用方推导：
 *   projectRoot   项目在哪
 *   docsRoot      运行产物根在哪
 *   fixbugRoot     fixbug 在本项目下的产物根（= <docsRoot>/fixbug）
 *
 * 项目根从当前工作目录逐级向上找，命中含 `.cospowers/` 的目录即为项目根。
 * 产物根固定为 `<projectRoot>/.cospowers/docs`。
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, parse, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import context from "./feature_context.cjs";

const DEFAULT_DOCS_ROOT = [".cospowers", "docs"];

/** fixbug 各阶段在产物根下的固定子目录名(默认 outdir 的一部分)。 */
const FIXBUG_DIR = "fixbug";

/**
 * fixbug 各阶段对应的 stage-key。任一阶段配了 outdir 时该阶段输出独立，
 * 未配则回落默认 `docs/<stageDir>`。
 */
const BUG_STAGES = Object.freeze([
  { stageKey: "bug-triage",      stageDir: "bug-triage" },
  { stageKey: "bug-investigate", stageDir: "bug-investigate" },
  { stageKey: "bug-fix",         stageDir: "bug-fix" },
  { stageKey: "bug-closure",     stageDir: "bug-closure" },
]);

/**
 * 读某阶段在 stage-config.json 里配置的 outdir(相对字符串)。缺失/非法 → null。
 */
function resolveStageOutdir(projectRoot, stageKey) {
  let value;
  try {
    const config = JSON.parse(readFileSync(join(projectRoot, ".cospowers", "stage-config.json"), "utf8"));
    value = config?.stages?.[stageKey]?.outdir;
  } catch {}
  if (typeof value !== "string" || !value) return null;
  return context.candidateRoot(projectRoot, value) ? value : null;
}

/**
 * 从 `start` 逐级向上找含 `.cospowers/` 的目录。找不到返回 null。
 */
export function findProjectRoot(start = process.cwd()) {
  let current = resolve(start);
  const { root } = parse(current);
  for (;;) {
    if (existsSync(join(current, ".cospowers"))) return current;
    if (current === root) return null;
    current = resolve(current, "..");
  }
}

function absoluteProjectRoot(projectRoot) {
  if (typeof projectRoot !== "string" || !isAbsolute(projectRoot)) {
    throw new TypeError("paths: projectRoot must be an absolute path");
  }
  const normalized = resolve(projectRoot);
  if (!existsSync(normalized) || !statSync(normalized).isDirectory()) {
    throw new TypeError("paths: projectRoot must be an existing directory");
  }
  return normalized;
}

/**
 * 解析产物根基座:默认 `.cospowers`,配了 `paths.docsRoot` 用配置值。
 * 产物路径结构为 `<docsRoot 基座>/<需求名?>/<outdir>`(outdir 默认 `docs/fixbug`)。
 */
export function resolveDocsRoot(projectRoot) {
  const root = absoluteProjectRoot(projectRoot);
  let value;
  try {
    const config = JSON.parse(readFileSync(join(root, ".cospowers", "cospowers.config.json"), "utf8"));
    value = config?.paths?.docsRoot;
  } catch {}
  return context.candidateRoot(root, value) ?? join(root, ...DEFAULT_DOCS_ROOT);
}

/**
 * 按某阶段的 outdir 规则解析其产物根:
 *   - 配了 outdir → <docsRoot 基座>/<outdir>
 *   - 未配 → <docsRoot 基座>/docs/fixbug(各阶段共用默认)
 *
 * fixbug 的产物根不随需求名(feature)隔离，保持既有两段结构。
 */
export function resolveStageRoot(projectRoot, stageKey) {
  return stageRootFor(projectRoot, stageKey);
}

/**
 * 按各阶段 outdir 解析其独立产物根(供 4 阶段各自复用)：
 *   - 配了 outdir → <docsRoot 基座>/<outdir>
 *   - 未配 → <docsRoot 基座>/docs/fixbug(1021 固定默认，不随阶段分化)
 * 基座始终用 resolveDocsRootBase(读 paths.docsRoot)，不引入 feature 段。
 */
function stageRootFor(projectRoot, stageKey) {
  const root = absoluteProjectRoot(projectRoot);
  const base = context.resolveDocsRootBase(root);
  const outdir = resolveStageOutdir(root, stageKey);
  const seg = outdir ?? `docs/${FIXBUG_DIR}`;
  return join(base, seg);
}

/** bug-triage 阶段产物根。TD 驱动下含 `{TD号}/`，非 TD 驱动下不含。 */
export function triageRootFor(projectRoot) {
  return stageRootFor(projectRoot, "bug-triage");
}

/** bug-investigate 阶段产物根。 */
export function investigateRootFor(projectRoot) {
  return stageRootFor(projectRoot, "bug-investigate");
}

/** bug-fix 阶段产物根。 */
export function fixRootFor(projectRoot) {
  return stageRootFor(projectRoot, "bug-fix");
}

/** bug-closure 阶段产物根。 */
export function closureRootFor(projectRoot) {
  return stageRootFor(projectRoot, "bug-closure");
}

/**
 * 本 SOP 的产物根(默认 triage 阶段)。非 TD 驱动的报告目录与 TD 驱动的 `{TD号}/` 都从它推导。
 * 兼容名：新代码应改用各阶段 `xxxRootFor`。
 */
export function fixbugRootFor(projectRoot, { stageKey = "bug-triage" } = {}) {
  return resolveStageRoot(projectRoot, stageKey);
}

/**
 * 本次调用的三个根。找不到项目根时抛错。
 */
export function resolvePaths({ projectRoot } = {}) {
  const discovered = projectRoot ?? findProjectRoot();
  if (discovered === null || discovered === undefined) {
    throw new TypeError("paths: cannot find a parent directory containing .cospowers");
  }
  const root = absoluteProjectRoot(discovered);
  return {
    projectRoot: root,
    docsRoot: resolveDocsRoot(root),
    fixbugRoot: fixbugRootFor(root),
    triageRoot: triageRootFor(root),
    investigateRoot: investigateRootFor(root),
    fixRoot: fixRootFor(root),
    closureRoot: closureRootFor(root),
  };
}

function valueAfter(flag) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const explicit = valueAfter("--project-root");
    const paths = resolvePaths({ projectRoot: explicit ?? findProjectRoot() });
    process.stdout.write(`${JSON.stringify(paths)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
