'use strict';

const fs = require('fs');
const path = require('path');

const RULES_STAGE_SEGMENTS = Object.freeze(['.cospowers', 'rules', '6-tdd-loop']);
const DEFAULT_DOCS_ROOT = Object.freeze(['.cospowers', 'docs']);

/**
 * tdd-loop 插件在 stage-config.json `stages` 下注册的两个 stage key。
 * init 与 coding 两阶段产物根彼此独立(各配各的 outdir);未配时两者都回落同一个默认根
 * `.cospowers/docs/6-tdd-loop`(与单根时代一致)。
 */
const TDD_STAGES = Object.freeze({
  init: { stageKey: 'tdd-init', stageDir: '6-tdd-loop' },
  coding: { stageKey: 'tdd-coding', stageDir: '6-tdd-loop' },
});

const { candidateRoot, resolveDocsRoot, resolveDocsRootBase, resolveFeatureContext, resolveStageOutdir, parseFeatureArgs } = require('./feature_context.cjs');

/**
 * 产物结构:`<docsRoot 基座>/<需求名?>/<outdir>`。
 * outdir 相对基座(resolveDocsRootBase 之下);配了该阶段的 outdir 用配置值,
 * 未配则回落 `docs/<stageDir>`(默认 `docs/6-tdd-loop`)。
 * 需求名(feature)经 resolveFeatureContext 解析(有则拼三段,无则两段),与其余插件一致。
 */
function resolveStageRoot(projectRoot, { stageKey, stageDir, feature } = {}) {
  const root = path.resolve(projectRoot);
  const base = resolveDocsRootBase(root);
  const selected = resolveFeatureContext(root, { feature });
  const seg = resolveStageOutdir(root, stageKey) ?? `docs/${stageDir}`;
  return selected ? path.join(base, selected, seg) : path.join(base, seg);
}

/** tdd-init 阶段产物根(默认 `docs/6-tdd-loop`,配了 outdir 则独立)。 */
function initRootFor(projectRoot, options) {
  const s = TDD_STAGES.init;
  return resolveStageRoot(projectRoot, { stageKey: s.stageKey, stageDir: s.stageDir, feature: options?.feature });
}

/** tdd-coding 阶段产物根(默认 `docs/6-tdd-loop`,配了 outdir 则独立)。 */
function codingRootFor(projectRoot, options) {
  const s = TDD_STAGES.coding;
  return resolveStageRoot(projectRoot, { stageKey: s.stageKey, stageDir: s.stageDir, feature: options?.feature });
}

function workflowDirectoryName(workflowRunId) {
  const encoded = encodeURIComponent(workflowRunId);
  if (encoded === '.') return '%2E';
  if (encoded === '..') return '%2E%2E';
  return encoded;
}

function projectLayout(projectRoot, workflowRunId = null, stage = 'coding') {
  const root = fs.realpathSync(path.resolve(projectRoot));
  const cospowersRoot = path.join(root, '.cospowers');
  const feature = resolveFeatureContext(root) || null;
  const initRoot = initRootFor(root);
  const codingRoot = codingRootFor(root);
  const stageRoot = stage === 'init' ? initRoot : codingRoot;
  const rulesRoot = path.join(root, ...RULES_STAGE_SEGMENTS);
  const docsRoot = resolveDocsRoot(root, { feature });
  const outputRoot = path.join(stageRoot, 'output');
  // input 与 init-result 物理上属于 init 根，两种布局都解析到 init 根：
  //  init-result 登记冻结 tasks 的绝对路径，coding 侧靠它跨根读，故必须取 init 根而非 coding 根。
  const inputRoot = path.join(initRoot, 'input');
  const inputRunRoot = workflowRunId === null ? inputRoot : path.join(inputRoot, workflowDirectoryName(workflowRunId));
  const outputRunRoot = workflowRunId === null ? null : path.join(outputRoot, workflowDirectoryName(workflowRunId));
  const layout = {
    projectRoot: root,
    feature,
    cospowersRoot,
    docsRoot,
    stageRoot,
    rulesRoot,
    outputRoot,
    inputRoot,
    inputRunRoot,
    outputRunRoot,
    configPath: path.join(cospowersRoot, 'tdd-loop-config.json'),
    tasksPath: path.join(inputRunRoot, 'tasks.json'),
    initReceiptPath: outputRunRoot === null ? path.join(inputRoot, 'init-result.json') : path.join(initRoot, 'output', workflowDirectoryName(workflowRunId), 'init-result.json'),
    checkerRoot: path.join(rulesRoot, 'checkers'),
    gatesRoot: path.join(rulesRoot, 'gates'),
    checkerLogRoot: path.join(outputRoot, 'checker-logs'),
    autoTestConfigPath: path.join(rulesRoot, 'auto-test', 'config.yaml'),
    autoTestTaskRoot: path.join(stageRoot, 'auto-test', 'tasks'),
    codeReviewRoot: path.join(outputRoot, 'code-review'),
    initRoot,
    codingRoot,
    upstreamInitStageRoot: initRoot,
    stage,
  };
  if (outputRunRoot !== null) {
    layout.runRoot = outputRunRoot;
    layout.statePath = path.join(outputRunRoot, 'state.json');
  }
  return layout;
}

/** tdd-init 阶段布局(input/tasks/init-result 及 init 侧产物根)。 */
function initLayoutFor(projectRoot, workflowRunId = null) {
  return projectLayout(projectRoot, workflowRunId, 'init');
}

/** tdd-coding 阶段布局(运行主产物侧,含跨根 upstreamInitStageRoot)。 */
function codingLayoutFor(projectRoot, workflowRunId = null) {
  return projectLayout(projectRoot, workflowRunId, 'coding');
}

/** tdd-loop 两个阶段产物的全部根(init/coding),供评审/清点排除用。 */
function allTddRoots(projectRoot) {
  return [initRootFor(projectRoot), codingRootFor(projectRoot)];
}

/** 兼容旧调用:单根语义时返回 coding 根的 output(同上)。 */
function stageRootFor(projectRoot, options) {
  return codingRootFor(projectRoot);
}

function main(argv) {
  try {
    const parsed = parseFeatureArgs(argv);
    argv = parsed.argv;
    const args = {};
    for (let i = 0; i < argv.length; i += 2) {
      const key = argv[i];
      if (!['--project-root', '--workflow-run-id', '--stage'].includes(key) || !argv[i + 1] || args[key] !== undefined) {
        throw new Error('usage: tdd_paths.js --project-root <project> [--workflow-run-id <id>] [--stage init|coding]');
      }
      args[key] = argv[i + 1];
    }
    if (!args['--project-root']) throw new Error('--project-root is required');
    if (args['--stage'] !== undefined && !['init', 'coding'].includes(args['--stage'])) {
      throw new Error('--stage must be init or coding');
    }
    process.stdout.write(`${JSON.stringify(projectLayout(args['--project-root'], args['--workflow-run-id'] ?? null, args['--stage'] ?? 'coding'))}\n`);
    return 0;
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ error: error.message })}\n`);
    return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = {
  RULES_STAGE_SEGMENTS, resolveStageRoot, resolveFeatureContext, resolveStageOutdir,
  initRootFor, codingRootFor, allTddRoots, workflowDirectoryName,
  projectLayout, initLayoutFor, codingLayoutFor, stageRootFor,
};
