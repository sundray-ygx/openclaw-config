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
 * 产物根读取项目配置，缺失或非法时静默回落到 `<projectRoot>/.cospowers/docs`。
 */

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, parse, posix, relative, resolve, sep, win32 } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_DOCS_ROOT = [".cospowers", "docs"];

/** fixbug SOP 在产物根下的固定子目录名。 */
const FIXBUG_DIR = "fixbug";

function isInside(parent, child) {
  const rel = relative(resolve(parent), resolve(child));
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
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

function candidateDocsRoot(projectRoot, value) {
  if (typeof value !== "string" || !value || /\s/u.test(value)) return null;
  if (isAbsolute(value) || posix.isAbsolute(value) || win32.isAbsolute(value) || /^[A-Za-z]:/.test(value)) return null;
  if (/[$%{}]/.test(value)) return null;

  const segments = value.split(/[\\/]/);
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) return null;

  const candidate = resolve(projectRoot, ...segments);
  if (!isInside(projectRoot, candidate)) return null;

  const realProjectRoot = realpathSync(projectRoot);
  let current = projectRoot;
  for (const segment of segments) {
    current = join(current, segment);
    if (!existsSync(current)) break;
    if (!isInside(realProjectRoot, realpathSync(current))) return null;
  }
  return candidate;
}

/**
 * 解析本次调用的产物根。配置缺失、不可读或非法时静默回落默认根。
 * 只有 `projectRoot` 缺失或不是已存在的绝对目录时才抛错。
 */
export function resolveDocsRoot(projectRoot) {
  const root = absoluteProjectRoot(projectRoot);
  const fallback = join(root, ...DEFAULT_DOCS_ROOT);
  try {
    const config = JSON.parse(readFileSync(join(root, ".cospowers", "cospowers.config.json"), "utf8"));
    return candidateDocsRoot(root, config?.paths?.docsRoot) ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * 本 SOP 的产物根。非 TD 驱动的报告目录与 TD 驱动的 `{TD号}/` 都从它推导。
 */
export function fixbugRootFor(projectRoot) {
  return join(resolveDocsRoot(projectRoot), FIXBUG_DIR);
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
