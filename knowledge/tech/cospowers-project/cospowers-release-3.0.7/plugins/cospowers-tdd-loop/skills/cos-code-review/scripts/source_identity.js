#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { artifactRootsFor } = require('../../../scripts/tdd_paths');
const { listSubrepos } = require('./subrepos');

const ALGORITHM = 'cos-source-manifest-v1';
const ALWAYS_EXCLUDED = new Set(['.git', '.cospowers']);
const FALLBACK_EXCLUDED = new Set([
  ...ALWAYS_EXCLUDED,
  'node_modules', 'vendor', '.venv', 'venv', 'target', 'dist', 'build',
  'coverage', '.cache', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache',
]);

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function excluded(relative, names) {
  return relative.split(/[\\/]/).some((segment) => names.has(segment));
}

function gitFiles(root) {
  const probe = spawnSync('git', ['-C', root, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' });
  if (probe.status !== 0 || probe.stdout.trim() !== 'true') return null;
  // 大仓库（AD、SangforOS）的文件清单就有 1.6~2.6 MB，Node 默认 maxBuffer 只有 1 MiB，超了会被 ENOBUFS 杀掉。
  const listed = spawnSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.'], { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
  if (listed.error) throw new Error(`git ls-files unavailable: ${listed.error.message}`);
  if (listed.status !== 0) throw new Error(`git ls-files failed: ${(listed.stderr || Buffer.alloc(0)).toString('utf8').trim()}`);
  const files = listed.stdout.toString('utf8').split('\0').filter(Boolean);
  // 子仓在清单里只是一行目录条目（fileRecord 会跳过）：已初始化的换成子仓自己的清单，路径拼回前缀；没初始化的原样留着
  const expanded = new Map();
  for (const sub of listSubrepos(root).filter((item) => item.initialized)) {
    const inner = gitFiles(path.join(root, ...sub.path.split('/')));
    if (inner === null) throw new Error(`submodule is not a readable Git worktree: ${sub.path}`);
    expanded.set(sub.path, inner.map((relative) => `${sub.path}/${relative}`));
  }
  return expanded.size ? files.flatMap((relative) => expanded.get(relative) || [relative]) : files;
}

function filesystemFiles(root, artifactRoots) {
  const files = [];
  function visit(directory) {
    const entries = fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute);
      if (artifactRoots.some((directory) => inside(directory, absolute)) || excluded(relative, FALLBACK_EXCLUDED)) continue;
      if (entry.isDirectory()) visit(absolute);
      else files.push(relative);
    }
  }
  visit(root);
  return files;
}

function normalizeFiles(root, candidates, mode, artifactRoots) {
  const seen = new Set();
  const files = [];
  for (const raw of candidates) {
    const absolute = path.resolve(root, raw);
    if (!inside(root, absolute)) throw new Error(`source manifest path escapes project root: ${raw}`);
    const relative = path.relative(root, absolute).split(path.sep).join('/');
    if (!relative || artifactRoots.some((directory) => inside(directory, absolute)) || excluded(relative, ALWAYS_EXCLUDED)) continue;
    if (mode === 'filesystem' && excluded(relative, FALLBACK_EXCLUDED)) continue;
    if (!seen.has(relative)) {
      seen.add(relative);
      files.push(relative);
    }
  }
  return files.sort();
}

function fileRecord(root, relative) {
  const absolute = path.resolve(root, ...relative.split('/'));
  let before;
  try { before = fs.lstatSync(absolute); }
  catch (error) {
    if (error.code === 'ENOENT') return { relative, kind: 'missing', executable: false, content: Buffer.alloc(0) };
    throw error;
  }
  if (before.isDirectory()) return null;
  const kind = before.isSymbolicLink() ? 'symlink' : before.isFile() ? 'file' : 'other';
  const content = before.isSymbolicLink() ? Buffer.from(fs.readlinkSync(absolute), 'utf8') : fs.readFileSync(absolute);
  const after = fs.lstatSync(absolute);
  if (before.mode !== after.mode || before.size !== after.size || before.mtimeMs !== after.mtimeMs) throw new Error(`source changed while hashing: ${relative}`);
  return { relative, kind, executable: Boolean(before.mode & 0o111), content };
}

// 把清单收窄到 scope 内：scope 是项目相对路径，指向文件或目录。清单里落在目录下或与文件路径相等的条目保留；
// scope 里明确列出但当前不存在的文件也进清单（fileRecord 记为 missing），这样新建/删除同样改变身份。
function scopeFiles(root, files, scope, artifactRoots) {
  const isDirectory = (relative) => {
    try { return fs.statSync(path.resolve(root, ...relative.split('/'))).isDirectory(); } catch (_) { return false; }
  };
  const normalized = normalizeFiles(root, scope, 'git', artifactRoots);
  const dirs = normalized.filter(isDirectory);
  const plain = normalized.filter((entry) => !dirs.includes(entry));
  const within = (relative) => plain.includes(relative) || dirs.some((dir) => relative.startsWith(`${dir}/`));
  return [...new Set([...files.filter(within), ...plain])].sort();
}

// scope 给了就只算这些路径下的文件（task 级证据绑定用：兄弟 task 改别的文件不影响本 task 的身份）；
// 不给就是整棵树（manager 判 stale、外层 Level 用）。两种算法标签不同，摘要不可互相冒充。
function sourceIdentity(projectRoot, { scope } = {}) {
  const root = fs.realpathSync(path.resolve(projectRoot));
  const stat = fs.statSync(root);
  if (!stat.isDirectory()) throw new Error(`project root is not a directory: ${root}`);
  const fromGit = gitFiles(root);
  const mode = fromGit === null ? 'filesystem' : 'git';
  const artifactRoots = artifactRootsFor(root);
  const scoped = Array.isArray(scope) && scope.length > 0;
  const all = normalizeFiles(root, fromGit === null ? filesystemFiles(root, artifactRoots) : fromGit, mode, artifactRoots);
  const files = scoped ? scopeFiles(root, all, scope, artifactRoots) : all;
  const hash = crypto.createHash('sha256');
  hash.update(`${ALGORITHM}${scoped ? '/scoped' : ''}\0`);
  if (scoped) hash.update(`${[...new Set(scope)].sort().join('\0')}\0\0`);
  let fileCount = 0;
  for (const relative of files) {
    const record = fileRecord(root, relative);
    if (!record) continue;
    hash.update(`${record.relative}\0${record.kind}\0${record.executable ? 'x' : '-'}\0${record.content.length}\0`);
    hash.update(record.content);
    hash.update('\0');
    fileCount += 1;
  }
  return {
    sourceIdentity: `sha256:${hash.digest('hex')}`,
    algorithm: ALGORITHM,
    mode,
    projectRoot: root,
    fileCount,
    excluded: [...(mode === 'git' ? ALWAYS_EXCLUDED : FALLBACK_EXCLUDED)].sort(),
    ...(scoped ? { scope: [...new Set(scope)].sort() } : {}),
  };
}

function main(argv) {
  try {
    if (argv.length !== 1) throw new Error('usage: source_identity.js <project-root>');
    process.stdout.write(`${JSON.stringify(sourceIdentity(argv[0]))}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 3;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { ALGORITHM, sourceIdentity };
