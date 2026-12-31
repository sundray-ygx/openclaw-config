/**
 * sync-template.mjs 的纯逻辑部分：受管文件哈希、逐文件同步计划、同步清单读写。无网络、无宿主依赖，便于离线单测。
 *
 * 同步清单 `.cospowers/.ipd-sync/manifest.json` 记「上次从 IPD 拿的是哪个 commit、给了哪些文件（sha256）」。
 * 哈希只用来跳过相同文件和找出上游删掉的文件；上游有的文件一律以上游为准。不保留 .git。
 */

import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

export const MANIFEST_VERSION = 1;
/** 参与同步的目录（相对 .cospowers）。 */
export const SYNC_DIRS = ['rules', 'templates'];
/** 参与同步的顶层配置文件（相对 .cospowers）；tdd-loop-config.json 只有模板仓库提供时才会出现。 */
export const JSON_FILES = ['stage-config.json', 'cospowers.config.json', 'tdd-loop-config.json'];
/** 本地已存在时以本地为准、不随上游覆盖/删除的顶层文件。 */
export const KEEP_LOCAL_FILES = ['cospowers.config.json'];
export const META_DIR = '.ipd-sync';
export const MANIFEST_FILE = 'manifest.json';

const toPosix = (p) => p.split(sep).join('/');

export function hashFile(path) {
  return `sha256:${createHash('sha256').update(readFileSync(path)).digest('hex')}`;
}

/** 递归枚举 root 下 dirs 里的常规文件，返回 { 'rules/x.md': 'sha256:…' }。符号链接跳过，目录不存在视为空。 */
export function hashTree(root, dirs = SYNC_DIRS) {
  const files = {};
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      const st = lstatSync(full);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) walk(full);
      else if (st.isFile()) files[toPosix(relative(root, full))] = hashFile(full);
    }
  };
  for (const d of dirs) {
    const full = join(root, d);
    if (existsSync(full) && lstatSync(full).isDirectory()) walk(full);
  }
  return files;
}

/** 受管文件全集：rules/**、templates/** 加两份顶层 JSON（只算常规文件）。 */
export function hashManaged(root) {
  const files = hashTree(root, SYNC_DIRS);
  for (const name of JSON_FILES) {
    const path = join(root, name);
    if (existsSync(path) && lstatSync(path).isFile()) files[name] = hashFile(path);
  }
  return files;
}

/**
 * 逐文件同步计划（上游优先）：
 * - 上游有、本地无 → write；上游有、本地相同 → unchanged；上游有、本地不同 → overwrite（不管是谁改的）
 * - 上游无、本地有、清单有（上次是上游给的） → remove；清单也没有（用户自建） → 不碰
 * - keepLocal 里的文件：本地已存在 → kept（保留本地版本，不覆盖也不删除）；本地不存在仍按 write 从上游拉取。
 */
export function planFiles({ upstream, local, base, keepLocal = [] }) {
  const keep = new Set(keepLocal);
  const plan = { write: [], overwrite: [], remove: [], unchanged: [], kept: [] };
  for (const path of Object.keys(upstream).sort()) {
    const l = local[path];
    if (l === undefined) plan.write.push(path);
    else if (keep.has(path)) plan.kept.push(path);
    else if (l === upstream[path]) plan.unchanged.push(path);
    else plan.overwrite.push(path);
  }
  for (const path of Object.keys(base || {}).sort()) {
    if (!(path in upstream) && path in local && !keep.has(path)) plan.remove.push(path);
  }
  return plan;
}

export const planHasChanges = (plan) => plan.write.length + plan.overwrite.length + plan.remove.length > 0;

export const manifestPath = (cospowersDir) => join(cospowersDir, META_DIR, MANIFEST_FILE);

/** 读同步清单；不存在、坏 JSON 或版本不识别 → null（当作没有基线）。 */
export function readManifest(cospowersDir) {
  const path = manifestPath(cospowersDir);
  if (!existsSync(path)) return null;
  try {
    const m = JSON.parse(readFileSync(path, 'utf8'));
    if (!m || typeof m !== 'object' || m.version !== MANIFEST_VERSION) return null;
    if (!m.files || typeof m.files !== 'object') m.files = {};
    return m;
  } catch {
    return null;
  }
}

export function writeManifest(cospowersDir, manifest) {
  const path = manifestPath(cospowersDir);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

/** 删文件后顺手删掉变空的父目录，直到 stopAt（不含）。 */
export function removeWithEmptyParents(file, stopAt) {
  rmSync(file, { force: true });
  let dir = dirname(file);
  while (dir !== stopAt && dir.startsWith(stopAt)) {
    if (!existsSync(dir) || readdirSync(dir).length > 0) break;
    rmSync(dir, { recursive: true, force: true });
    dir = dirname(dir);
  }
}
