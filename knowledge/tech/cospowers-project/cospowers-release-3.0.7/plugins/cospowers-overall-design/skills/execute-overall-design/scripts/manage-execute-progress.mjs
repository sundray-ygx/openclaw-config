#!/usr/bin/env node

import { createHash } from "node:crypto";
import { basename, dirname, isAbsolute, join, parse, relative, resolve } from "node:path";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readOverallDesignPlanForExecution } from "../../plan-overall-design/scripts/selfcheck-overall-design-plan.mjs";
import { stageRootFor } from "../../../scripts/paths.mjs";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(SCRIPT_DIR, "../../..");
const ARTIFACTS = [
  ["ch02", "ch02-系统总体架构.md"],
  ["ch03", "ch03-硬件方案.md"],
  ["ch04", "ch04-系统工作原理.md"],
  ["ch05", "ch05-模块设计说明.md"],
  ["ch06", "ch06-系统DFX特性设计.md"],
  ["ch07", "ch07-对软件总体架构的影响.md"],
  ["openapi", null],
  ["index", "index.md"],
];

class ProgressError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function fail(code, message) {
  throw new ProgressError(code, message);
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

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function inputBinding(projectRoot, planPath, { trdPath, briefPath, evidencePath, outputDir }) {
  const resolvedTrd = trdPath ? resolve(projectRoot, trdPath) : null;
  const resolvedBrief = briefPath ? resolve(projectRoot, briefPath) : null;
  const resolvedEvidence = evidencePath ? resolve(projectRoot, evidencePath) : null;
  const resolvedOutput = outputDir ? resolve(projectRoot, outputDir) : null;
  for (const [label, path] of [["TRD", resolvedTrd], ["Design Brief", resolvedBrief], ["Evidence Registry", resolvedEvidence]]) {
    if (!path || !existsSync(path) || !statSync(path).isFile()) fail("RUN_BINDING", `${label} 路径不可读：${path ?? "<missing>"}`);
  }
  if (!resolvedOutput || !existsSync(resolvedOutput) || !statSync(resolvedOutput).isDirectory()) {
    fail("RUN_BINDING", `正式输出目录不可读：${resolvedOutput ?? "<missing>"}`);
  }
  const stageOutput = resolve(stageRootFor(projectRoot), "output");
  const relativeOutput = relative(stageOutput, resolvedOutput);
  if (relativeOutput.startsWith("..") || isAbsolute(relativeOutput)) fail("OUTPUT_SCOPE", "正式输出目录不在阶段 output/ 内");

  const checked = readOverallDesignPlanForExecution(planPath, projectRoot);
  const configPath = join(PLUGIN_ROOT, "cospowers.config.json");
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  const runtimeBindings = {
    planPath: checked.planPath,
    trdPath: resolvedTrd,
    briefPath: resolvedBrief,
    evidenceRegistryPath: resolvedEvidence,
    outputDir: resolvedOutput,
    overallDesignTemplatePath: resolve(projectRoot, config.templates["overall-design"]),
    overallDesignChaptersPath: resolve(projectRoot, config.templates["overall-design-chapters"]),
    openapiTemplatePath: resolve(projectRoot, config.templates.openapi),
    authoringRulesPath: resolve(projectRoot, config.rules.authoring),
    businessRulesPath: resolve(projectRoot, config.rules.business),
    dfxRulesPath: resolve(projectRoot, config.rules.dfx),
  };
  const artifacts = ARTIFACTS.map(([id, name]) => ({
    id,
    path: join(resolvedOutput, id === "openapi" ? checked.openapiFile : name),
  }));
  const planItems = checked.waves.flat().map((id) => checked.planItems.find((item) => item.id === id));
  return { checked, artifacts, planItems, runtimeBindings };
}

function outputDigest(path) {
  return existsSync(path) && statSync(path).isFile() && statSync(path).size > 0
    ? `sha256:${sha256(readFileSync(path))}`
    : null;
}

function outputSnapshot(artifacts) {
  return Object.fromEntries(artifacts.map(({ id, path }) => [id, outputDigest(path)]));
}

function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(temporary, path);
}

function freshProgress(binding) {
  return {
    schemaVersion: 4,
    mode: "author",
    planPath: binding.checked.planPath,
    outputDir: binding.runtimeBindings.outputDir,
    planItems: binding.planItems.map(({ id }) => ({ id, status: "pending" })),
    integration: { status: "pending" },
    artifacts: binding.artifacts.map(({ id, path }) => ({ id, path })),
    outputHashes: {},
  };
}

function reusableProgress(path, binding) {
  if (!existsSync(path)) return freshProgress(binding);
  let progress;
  try {
    progress = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return freshProgress(binding);
  }
  const identityMatches = progress.schemaVersion === 4
    && progress.mode === "author"
    && resolve(progress.planPath ?? "") === resolve(binding.checked.planPath)
    && resolve(progress.outputDir ?? "") === resolve(binding.runtimeBindings.outputDir)
    && JSON.stringify(progress.planItems?.map(({ id }) => id)) === JSON.stringify(binding.planItems.map(({ id }) => id))
    && JSON.stringify(progress.artifacts?.map(({ id, path: artifactPath }) => [id, resolve(artifactPath)]))
      === JSON.stringify(binding.artifacts.map(({ id, path: artifactPath }) => [id, resolve(artifactPath)]));
  if (!identityMatches) return freshProgress(binding);
  return progress;
}

function changedCompletedArtifactIds(progress, binding) {
  const completedIds = new Set(progress.planItems.filter(({ status }) => status === "completed").map(({ id }) => id));
  const current = outputSnapshot(binding.artifacts);
  return binding.artifacts.filter(({ id, path }) => {
    const owner = binding.planItems.find((item) => basename(item.ownedFile).toLocaleLowerCase("zh-CN")
      === basename(path).toLocaleLowerCase("zh-CN"));
    if (!owner || !completedIds.has(owner.id) || !(id in (progress.outputHashes ?? {}))) return false;
    return progress.outputHashes[id] !== current[id];
  }).map(({ id }) => id);
}

function summary(progress, progressPath, binding) {
  const completed = progress.planItems.filter(({ status }) => status === "completed");
  const pending = progress.planItems.filter(({ status }) => status !== "completed");
  const completedIds = new Set(completed.map(({ id }) => id));
  const ready = binding.planItems.filter((item) => pending.some(({ id }) => id === item.id)
    && item.dependencies.every((id) => completedIds.has(id)));
  const integrationCompleted = progress.integration.status === "completed";
  const contractFor = (item) => {
    const ownedName = basename(item.ownedFile);
    const isIndex = ownedName.toLocaleLowerCase("zh-CN") === "index.md";
    const isOpenapi = ownedName.toLocaleLowerCase("zh-CN").endsWith("-openapi.yaml");
    const isDfx = ownedName === "ch06-系统DFX特性设计.md";
    const templatePath = isIndex
      ? binding.runtimeBindings.overallDesignTemplatePath
      : isOpenapi
        ? binding.runtimeBindings.openapiTemplatePath
        : join(binding.runtimeBindings.overallDesignChaptersPath, ownedName);
    const rulePaths = isOpenapi
      ? [
          join(binding.runtimeBindings.businessRulesPath, "API开发规范.md"),
          join(binding.runtimeBindings.businessRulesPath, "OpenAPI文档规范.md"),
        ]
      : [
          binding.runtimeBindings.authoringRulesPath,
          ...(isDfx
            ? [
                join(binding.runtimeBindings.dfxRulesPath, "安全.md"),
                join(binding.runtimeBindings.dfxRulesPath, "性能.md"),
              ]
            : []),
        ];
    return {
      pointId: item.id,
      action: item.action,
      affectedReqs: item.reqs,
      authorityRefs: item.authorityRefs,
      evidenceIds: item.evidenceIds,
      workUnits: item.workUnits.map((unit) => ({
        workUnitId: unit.id,
        affectedReqs: unit.reqs,
        scope: unit.scope,
        targetAnchors: unit.targetAnchors,
        authorityRefs: unit.authorityRefs,
        evidenceIds: unit.evidenceIds,
        completion: unit.conditions,
      })),
      ownedPath: join(binding.runtimeBindings.outputDir, item.ownedFile),
      anchors: item.targets,
      dependencyInputs: item.dependencies.map((id) => {
        const dependency = binding.planItems.find((candidate) => candidate.id === id);
        return { pointId: id, path: join(binding.runtimeBindings.outputDir, dependency.ownedFile) };
      }),
      completion: item.conditions,
      runtimeBindings: {
        trdPath: binding.runtimeBindings.trdPath,
        briefPath: binding.runtimeBindings.briefPath,
        evidenceRegistryPath: binding.runtimeBindings.evidenceRegistryPath,
        templatePath,
        rulePaths,
      },
    };
  };
  return {
    status: pending.length ? "in_progress" : integrationCompleted ? "completed" : "awaiting_integration",
    progressPath,
    completedPlanItemIds: completed.map(({ id }) => id),
    pendingPlanItemIds: pending.map(({ id }) => id),
    changedCompletedArtifactIds: changedCompletedArtifactIds(progress, binding),
    readyPlanItemIds: ready.map(({ id }) => id),
    readyPlanItems: ready.map(contractFor),
    nextStep: pending.length ? "plan_item" : integrationCompleted ? null : "integration",
  };
}

function requireProjectAndBinding({ cwd, planPath, trdPath, briefPath, evidencePath, outputDir }) {
  const projectRoot = findProjectRoot(cwd);
  if (!projectRoot) fail("PROJECT_ROOT", "无法定位包含 .cospowers 的项目根目录");
  const stageRoot = stageRootFor(projectRoot);
  const binding = inputBinding(projectRoot, planPath ?? join(stageRoot, "internal", "overall-design-plan.md"), {
    trdPath, briefPath, evidencePath, outputDir,
  });
  return { stageRoot, binding };
}

export function prepareExecuteProgress({ cwd = process.cwd(), planPath, trdPath, briefPath, evidencePath, outputDir } = {}) {
  const { stageRoot, binding } = requireProjectAndBinding({ cwd, planPath, trdPath, briefPath, evidencePath, outputDir });
  const progressPath = join(stageRoot, "internal", "execute-progress.json");
  const progress = reusableProgress(progressPath, binding);
  writeJsonAtomic(progressPath, progress);
  return summary(progress, progressPath, binding);
}

function readCurrentProgress(stageRoot, binding) {
  const progressPath = join(stageRoot, "internal", "execute-progress.json");
  if (!existsSync(progressPath)) fail("PROGRESS_MISSING", "先运行 prepare 建立 Execute 检查点");
  const progress = JSON.parse(readFileSync(progressPath, "utf8"));
  const identityMatches = progress.schemaVersion === 4
    && progress.mode === "author"
    && resolve(progress.planPath ?? "") === resolve(binding.checked.planPath)
    && resolve(progress.outputDir ?? "") === resolve(binding.runtimeBindings.outputDir)
    && JSON.stringify(progress.planItems?.map(({ id }) => id)) === JSON.stringify(binding.planItems.map(({ id }) => id))
    && JSON.stringify(progress.artifacts?.map(({ id, path: artifactPath }) => [id, resolve(artifactPath)]))
      === JSON.stringify(binding.artifacts.map(({ id, path: artifactPath }) => [id, resolve(artifactPath)]));
  if (!identityMatches) {
    fail("RUN_CHANGED", "Execute 运行身份或规划项集合已变化；重新运行 prepare 建立新的检查点");
  }
  return { progressPath, progress };
}

export function invalidateExecutePlanItems({ planItemIds, cwd = process.cwd(), planPath, trdPath, briefPath, evidencePath, outputDir } = {}) {
  const requestedIds = [...new Set((planItemIds ?? []).filter(Boolean))];
  if (requestedIds.length === 0) fail("PLAN_ITEM_ID", "invalidate 必须提供 --points P-NNN,P-NNN");
  const { stageRoot, binding } = requireProjectAndBinding({ cwd, planPath, trdPath, briefPath, evidencePath, outputDir });
  const { progressPath, progress } = readCurrentProgress(stageRoot, binding);
  const knownIds = new Set(binding.planItems.map(({ id }) => id));
  const unknown = requestedIds.filter((id) => !knownIds.has(id));
  if (unknown.length) fail("PLAN_ITEM_ID", `无法失效未知规划项：${unknown.join(", ")}`);

  const invalidated = new Set(requestedIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const item of binding.planItems) {
      if (!invalidated.has(item.id) && item.dependencies.some((id) => invalidated.has(id))) {
        invalidated.add(item.id);
        changed = true;
      }
    }
  }

  for (const item of progress.planItems) {
    if (invalidated.has(item.id)) item.status = "pending";
  }
  progress.integration.status = "pending";
  for (const item of binding.planItems.filter(({ id }) => invalidated.has(id))) {
    const artifact = binding.artifacts.find(({ path }) => basename(path).toLocaleLowerCase("zh-CN")
      === basename(item.ownedFile).toLocaleLowerCase("zh-CN"));
    if (artifact) delete progress.outputHashes[artifact.id];
  }
  writeJsonAtomic(progressPath, progress);
  return { ...summary(progress, progressPath, binding), invalidatedPlanItemIds: binding.planItems.map(({ id }) => id).filter((id) => invalidated.has(id)) };
}

export function completeExecutePlanItems({ planItemIds, cwd = process.cwd(), planPath, trdPath, briefPath, evidencePath, outputDir } = {}) {
  const requestedIds = [...new Set((planItemIds ?? []).filter(Boolean))];
  if (requestedIds.length === 0) fail("PLAN_ITEM_ID", "complete 必须提供 --point P-NNN 或 --points P-NNN,P-NNN");
  const { stageRoot, binding } = requireProjectAndBinding({ cwd, planPath, trdPath, briefPath, evidencePath, outputDir });
  const { progressPath, progress } = readCurrentProgress(stageRoot, binding);
  const completedIds = new Set(progress.planItems.filter(({ status }) => status === "completed").map(({ id }) => id));
  for (const planItemId of requestedIds) {
    const pending = progress.planItems.find(({ id, status }) => id === planItemId && status !== "completed");
    if (!pending) fail("PLAN_ITEM_ORDER", `${planItemId} 不存在或已经完成`);
    const item = binding.planItems.find(({ id }) => id === planItemId);
    const missingDependencies = item.dependencies.filter((id) => !completedIds.has(id));
    if (missingDependencies.length) {
      fail("PLAN_ITEM_ORDER", `${planItemId} 的依赖尚未完成：${missingDependencies.join(", ")}`);
    }
    const normalizedTargets = item.targets.toLocaleLowerCase("zh-CN");
    const targetArtifacts = binding.artifacts.filter(({ path }) => normalizedTargets.includes(basename(path).toLocaleLowerCase("zh-CN")));
    if (targetArtifacts.length === 0) fail("PLAN_ITEM_TARGET", `${planItemId} 没有可识别的正式产物落点`);
    const missing = targetArtifacts.filter(({ path }) => !outputDigest(path));
    if (missing.length) fail("PLAN_ITEM_OUTPUT", `${planItemId} 的正式落点尚未写入：${missing.map(({ path }) => path).join("；")}`);
  }
  for (const planItemId of requestedIds) {
    progress.planItems.find(({ id }) => id === planItemId).status = "completed";
  }
  progress.outputHashes = outputSnapshot(binding.artifacts);
  writeJsonAtomic(progressPath, progress);
  return summary(progress, progressPath, binding);
}

export function completeExecutePlanItem({ planItemId, cwd = process.cwd(), planPath, trdPath, briefPath, evidencePath, outputDir } = {}) {
  return completeExecutePlanItems({ planItemIds: [planItemId], cwd, planPath, trdPath, briefPath, evidencePath, outputDir });
}

export function completeExecuteIntegration({ cwd = process.cwd(), planPath, trdPath, briefPath, evidencePath, outputDir } = {}) {
  const { stageRoot, binding } = requireProjectAndBinding({ cwd, planPath, trdPath, briefPath, evidencePath, outputDir });
  const { progressPath, progress } = readCurrentProgress(stageRoot, binding);
  const pending = progress.planItems.filter(({ status }) => status !== "completed");
  if (pending.length) fail("PLAN_ITEMS_PENDING", `仍有未完成规划项：${pending.map(({ id }) => id).join(", ")}`);
  const missing = binding.artifacts.filter(({ path }) => !outputDigest(path));
  if (missing.length) fail("ARTIFACT_EMPTY", `正式产物缺失或为空：${missing.map(({ path }) => path).join("；")}`);
  progress.integration.status = "completed";
  progress.outputHashes = outputSnapshot(binding.artifacts);
  writeJsonAtomic(progressPath, progress);
  return summary(progress, progressPath, binding);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const command = process.argv[2];
    const pointList = valueAfter("--points")?.split(/[,，、]/).map((id) => id.trim()).filter(Boolean);
    const bindings = {
      planPath: valueAfter("--plan"),
      trdPath: valueAfter("--trd"),
      briefPath: valueAfter("--brief"),
      evidencePath: valueAfter("--registry"),
      outputDir: valueAfter("--output"),
    };
    const result = command === "prepare"
      ? prepareExecuteProgress(bindings)
      : command === "invalidate" && pointList
        ? invalidateExecutePlanItems({ planItemIds: pointList, ...bindings })
        : command === "complete" && process.argv.includes("--integration")
          ? completeExecuteIntegration(bindings)
          : command === "complete" && pointList
            ? completeExecutePlanItems({ planItemIds: pointList, ...bindings })
            : command === "complete"
              ? completeExecutePlanItem({ planItemId: valueAfter("--point"), ...bindings })
              : fail("COMMAND", "命令必须是 prepare、invalidate --points P-NNN,P-NNN、complete --point P-NNN、complete --points P-NNN,P-NNN 或 complete --integration");
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ status: "invalid", code: error.code ?? "INTERNAL_ERROR", message: error.message })}\n`);
    process.exitCode = 1;
  }
}
