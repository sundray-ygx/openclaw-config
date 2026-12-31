'use strict';

const fs = require('fs');
const path = require('path');

const RULES_STAGE_SEGMENTS = Object.freeze(['.cospowers', 'rules', '6-tdd-loop']);
/** 本阶段在产物根下的固定子目录名。 */
const STAGE_DIR = '6-tdd-loop';
const DEFAULT_DOCS_ROOT = Object.freeze(['.cospowers', 'docs']);

function isInside(parent, child) {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function candidateDocsRoot(projectRoot, value) {
  if (typeof value !== 'string' || !value || /\s/u.test(value)) return null;
  if (path.isAbsolute(value) || path.posix.isAbsolute(value) || path.win32.isAbsolute(value) || /^[A-Za-z]:/.test(value)) return null;
  if (/[$%{}]/.test(value)) return null;

  const segments = value.split(/[\\/]/);
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return null;

  const candidate = path.resolve(projectRoot, ...segments);
  if (!isInside(projectRoot, candidate)) return null;

  // 逐段确认真实路径仍在项目根内，挡掉经符号链接指向项目外的配置值
  const realProjectRoot = fs.realpathSync(projectRoot);
  let current = projectRoot;
  for (const segment of segments) {
    current = path.join(current, segment);
    if (!fs.existsSync(current)) break;
    if (!isInside(realProjectRoot, fs.realpathSync(current))) return null;
  }
  return candidate;
}

/**
 * 解析运行产物根：读项目配置 `paths.docsRoot`，缺失、不可读或非法时回落
 * `<projectRoot>/.cospowers/docs`。
 *
 * 本插件保留同步 CommonJS API。对已存在的绝对目录根，行为与其它插件的 paths.mjs
 * 一致；相对、不存在或文件根保留兼容行为，由调用方报告项目输入错误。
 */
function resolveDocsRoot(projectRoot) {
  const root = path.resolve(projectRoot);
  const fallback = path.join(root, ...DEFAULT_DOCS_ROOT);
  try {
    const config = JSON.parse(fs.readFileSync(path.join(root, '.cospowers', 'cospowers.config.json'), 'utf8'));
    return candidateDocsRoot(root, config && config.paths ? config.paths.docsRoot : undefined) ?? fallback;
  } catch {
    return fallback;
  }
}

/** 本阶段的产物目录，等于 `<docsRoot>/6-tdd-loop`。 */
function stageRootFor(projectRoot) {
  return path.join(resolveDocsRoot(projectRoot), STAGE_DIR);
}

function workflowDirectoryName(workflowRunId) {
  const encoded = encodeURIComponent(workflowRunId);
  if (encoded === '.') return '%2E';
  if (encoded === '..') return '%2E%2E';
  return encoded;
}

function projectLayout(projectRoot, workflowRunId = null) {
  const root = fs.realpathSync(path.resolve(projectRoot));
  const cospowersRoot = path.join(root, '.cospowers');
  const docsRoot = resolveDocsRoot(root);
  const stageRoot = path.join(docsRoot, STAGE_DIR);
  const rulesRoot = path.join(root, ...RULES_STAGE_SEGMENTS);
  const outputRoot = path.join(stageRoot, 'output');
  const inputRoot = path.join(stageRoot, 'input');
  const inputRunRoot = workflowRunId === null ? inputRoot : path.join(inputRoot, workflowDirectoryName(workflowRunId));
  const outputRunRoot = workflowRunId === null ? null : path.join(outputRoot, workflowDirectoryName(workflowRunId));
  const layout = {
    projectRoot: root,
    docsRoot,
    cospowersRoot,
    stageRoot,
    rulesRoot,
    outputRoot,
    inputRoot,
    inputRunRoot,
    outputRunRoot,
    configPath: path.join(cospowersRoot, 'tdd-loop-config.json'),
    tasksPath: path.join(inputRunRoot, 'tasks.json'),
    initReceiptPath: outputRunRoot === null ? path.join(inputRoot, 'init-result.json') : path.join(outputRunRoot, 'init-result.json'),
    checkerRoot: path.join(rulesRoot, 'checkers'),
    gatesRoot: path.join(rulesRoot, 'gates'),
    checkerLogRoot: path.join(outputRoot, 'checker-logs'),
    autoTestConfigPath: path.join(rulesRoot, 'auto-test', 'config.yaml'),
    autoTestTaskRoot: path.join(stageRoot, 'auto-test', 'tasks'),
    codeReviewRoot: path.join(outputRoot, 'code-review'),
  };
  if (outputRunRoot !== null) {
    layout.runRoot = outputRunRoot;
    layout.statePath = path.join(outputRunRoot, 'state.json');
  }
  return layout;
}

function main(argv) {
  try {
    const args = {};
    for (let i = 0; i < argv.length; i += 2) {
      const key = argv[i];
      if (!['--project-root', '--workflow-run-id'].includes(key) || !argv[i + 1] || args[key] !== undefined) {
        throw new Error('usage: tdd_paths.js --project-root <project> [--workflow-run-id <id>]');
      }
      args[key] = argv[i + 1];
    }
    if (!args['--project-root']) throw new Error('--project-root is required');
    process.stdout.write(`${JSON.stringify(projectLayout(args['--project-root'], args['--workflow-run-id'] ?? null))}\n`);
    return 0;
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ error: error.message })}\n`);
    return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { RULES_STAGE_SEGMENTS, resolveDocsRoot, stageRootFor, workflowDirectoryName, projectLayout };
