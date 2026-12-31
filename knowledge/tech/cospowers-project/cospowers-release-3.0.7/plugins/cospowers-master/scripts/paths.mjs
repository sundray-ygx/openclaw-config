#!/usr/bin/env node

/**
 * 本插件的路径解析入口。
 *
 * 输出项目根和产物根，其余路径由调用方推导：
 *   projectRoot   项目在哪
 *   docsRoot      运行产物根在哪
 *
 * 项目根从当前工作目录逐级向上找，命中含 `.cospowers/` 的目录即为项目根。
 * 特性文档固定在 `.cospowers/<feature>/docs`；遗留文档固定在 `.cospowers/docs`。
 */

import { existsSync, statSync } from "node:fs";
import { isAbsolute, join, parse, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import context from "./feature_context.cjs";

export const { resolveFeatureContext, resolveFeaturesRoot, resolveDocsRootBase, resolveStageOutdir, resolveStageProductRoot, featureWorkspace, validateFeature, parseFeatureArgs, takeConfigWarnings } = context;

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
 * 解析本次调用的特性产物根或遗留产物根。
 * 只有 `projectRoot` 缺失或不是已存在的绝对目录时才抛错。
 */
export function resolveDocsRoot(projectRoot, options) {
  return context.resolveDocsRoot(absoluteProjectRoot(projectRoot), options);
}

/**
 * 本次调用的两个根。找不到项目根时抛错。
 */
export function resolvePaths({ projectRoot, feature: requestedFeature } = {}) {
  const discovered = projectRoot ?? findProjectRoot();
  if (discovered === null || discovered === undefined) {
    throw new TypeError("paths: cannot find a parent directory containing .cospowers");
  }
  const root = absoluteProjectRoot(discovered);
  const feature = resolveFeatureContext(root, { feature: requestedFeature });
  return {
    projectRoot: root,
    feature,
    docsRoot: resolveDocsRoot(root, { feature }),
  };
}

function valueAfter(flag) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const explicit = valueAfter("--project-root");
    const { feature } = parseFeatureArgs(process.argv.slice(2));
    const paths = resolvePaths({ projectRoot: explicit ?? findProjectRoot(), feature });
    process.stdout.write(`${JSON.stringify(paths)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
