#!/usr/bin/env node

/**
 * 本插件的路径解析入口。
 *
 * 输出本次调用的三个根，其余路径由调用方从这三个根推导：
 *   projectRoot   项目在哪
 *   docsRoot      运行产物根在哪
 *   stageRoot     本阶段在产物根下的位置
 *
 * 项目根从当前工作目录逐级向上找，命中含 `.cospowers/` 的目录即为项目根。
 * 特性文档固定在 `.cospowers/<feature>/docs`；遗留文档固定在 `.cospowers/docs`。
 */

import { existsSync, statSync } from "node:fs";
import { isAbsolute, join, parse, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import context from "./feature_context.cjs";

export const { resolveFeatureContext, resolveFeaturesRoot, resolveDocsRootBase, resolveStageOutdir, featureWorkspace, validateFeature, parseFeatureArgs } = context;

/** 本阶段在产物根下的固定子目录名(默认 outdir 的一部分)。 */
const STAGE_DIR = "5-task-decompose";
/** stage-config.json 中本阶段的 key(snake 短名)。 */
const STAGE_KEY = "task-decompose";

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
 * 本阶段的产物目录。脚本用它取代自行拼接的 `.cospowers/docs/<stage>`。
 */
/**
 * 本阶段的产物目录。结构:`<docsRoot 基座>/<需求名>/<outdir>`。
 * outdir 默认 `docs/<STAGE_DIR>`,配了 stage-config 的 `stages.<STAGE_KEY>.outdir` 则用配置值。
 */
export function stageRootFor(projectRoot, options) {
  const base = resolveDocsRootBase(projectRoot);
  const feature = resolveFeatureContext(projectRoot, options);
  const outdir = resolveStageOutdir(projectRoot, STAGE_KEY) ?? `docs/${STAGE_DIR}`;
  return feature ? join(base, feature, outdir) : join(base, outdir);
}

/**
 * 本次调用的三个根。找不到项目根时抛错。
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
    stageRoot: stageRootFor(root, { feature }),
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
