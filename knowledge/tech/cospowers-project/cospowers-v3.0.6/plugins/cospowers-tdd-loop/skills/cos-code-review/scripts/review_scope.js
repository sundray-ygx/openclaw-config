#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { resolveDocsRoot } = require('../../../scripts/tdd_paths');

const EXCLUDED_DIRECTORIES = new Set([
  '.git', '.cospowers', 'node_modules', 'vendor', '.venv', 'venv', 'target', 'dist', 'build',
  'coverage', '.cache', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache',
]);
const CODE_EXTENSIONS = new Set([
  '.c', '.cc', '.cpp', '.cs', '.css', '.go', '.h', '.hpp', '.html', '.java', '.js', '.jsx',
  '.json', '.kt', '.kts', '.mjs', '.php', '.properties', '.py', '.rb', '.rs', '.scss', '.sh',
  '.sql', '.swift', '.toml', '.ts', '.tsx', '.vue', '.xml', '.yaml', '.yml',
]);
const CODE_FILENAMES = new Set([
  'Dockerfile', 'Gemfile', 'Makefile', 'Package.swift', 'Podfile', 'Rakefile',
  'build.gradle', 'build.gradle.kts', 'go.mod', 'go.sum', 'package-lock.json', 'package.json',
  'pnpm-lock.yaml', 'pyproject.toml', 'requirements.txt', 'tsconfig.json', 'yarn.lock',
]);

function isInside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function normalizedRelative(root, candidate) {
  const absolute = path.resolve(root, candidate);
  if (!isInside(root, absolute)) throw new Error(`review scope path escapes project root: ${candidate}`);
  const relative = path.relative(root, absolute).split(path.sep).join('/');
  if (!relative) throw new Error('review scope cannot include the project root');
  return relative;
}

function isExcluded(relative) {
  return relative.split('/').some((segment) => EXCLUDED_DIRECTORIES.has(segment));
}

function isReviewable(relative) {
  if (isExcluded(relative)) return false;
  const name = path.posix.basename(relative);
  return CODE_FILENAMES.has(name) || CODE_EXTENSIONS.has(path.posix.extname(name).toLowerCase());
}

function readNulPaths(result, label) {
  if (result.error) throw new Error(`${label} unavailable: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} failed: ${(result.stderr || Buffer.alloc(0)).toString('utf8').trim()}`);
  return (result.stdout || Buffer.alloc(0)).toString('utf8').split('\0').filter(Boolean);
}

function gitPaths(root, args, label) {
  return readNulPaths(spawnSync('git', ['-C', root, ...args], { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 }), label);
}

function gitScope(root) {
  const probe = spawnSync('git', ['-C', root, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' });
  if (probe.error || probe.status !== 0 || probe.stdout.trim() !== 'true') return null;
  const changed = [
    ...gitPaths(root, ['diff', '--name-only', '-z', '--diff-filter=ACMR'], 'git diff'),
    ...gitPaths(root, ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR'], 'git diff --cached'),
    ...gitPaths(root, ['ls-files', '--others', '--exclude-standard', '-z'], 'git ls-files'),
  ];
  const deleted = [
    ...gitPaths(root, ['diff', '--name-only', '-z', '--diff-filter=D'], 'git diff deleted'),
    ...gitPaths(root, ['diff', '--cached', '--name-only', '-z', '--diff-filter=D'], 'git diff --cached deleted'),
  ];
  return { changed, deleted };
}

function existingReviewable(root, candidates, docsRoot) {
  const result = new Set();
  for (const candidate of candidates) {
    const relative = normalizedRelative(root, candidate);
    if (!isReviewable(relative)) continue;
    const absolute = path.resolve(root, ...relative.split('/'));
    if (isInside(docsRoot, absolute)) continue;
    let stat;
    try { stat = fs.statSync(absolute); } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    if (stat.isFile()) result.add(relative);
  }
  return [...result].sort();
}

function deletedReviewable(root, candidates, docsRoot) {
  return [...new Set(candidates.map((candidate) => normalizedRelative(root, candidate))
    .filter((relative) => isReviewable(relative) && !isInside(docsRoot, path.resolve(root, relative))))].sort();
}

function reviewScope(projectRoot, mode = 'incremental', explicitIncludes = []) {
  const root = fs.realpathSync(path.resolve(projectRoot));
  if (!fs.statSync(root).isDirectory()) throw new Error(`project root is not a directory: ${root}`);
  if (!['incremental', 'full'].includes(mode)) throw new Error('review mode must be incremental or full');
  const docsRoot = resolveDocsRoot(root);
  const excludedRoots = [docsRoot];
  if (mode === 'full') return { mode: 'full', source: 'repository', included: [], deleted: [], excludedRoots };

  const git = gitScope(root);
  if (!git && !explicitIncludes.length) {
    throw new Error('incremental review requires a Git worktree or explicit --include paths');
  }
  const included = existingReviewable(root, [...(git ? git.changed : []), ...explicitIncludes], docsRoot);
  const deleted = deletedReviewable(root, git ? git.deleted : [], docsRoot);
  return { mode: 'incremental', source: git ? 'git-worktree' : 'explicit', included, deleted, excludedRoots };
}

function parseArgs(argv) {
  const options = { mode: 'incremental', includes: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key.startsWith('--') || index + 1 >= argv.length) throw new Error('usage: review_scope.js --project <path> [--mode incremental|full] [--include <relative-path>]');
    const value = argv[++index];
    if (key === '--project') options.project = value;
    else if (key === '--mode') options.mode = value;
    else if (key === '--include') options.includes.push(value);
    else throw new Error(`unknown option: ${key}`);
  }
  if (!options.project) throw new Error('--project is required');
  return options;
}

function main(argv) {
  try {
    const options = parseArgs(argv);
    process.stdout.write(`${JSON.stringify(reviewScope(options.project, options.mode, options.includes))}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 3;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { reviewScope, parseArgs, isReviewable, isExcluded };
