#!/usr/bin/env node

/**
 * 文档版本号盖印 hook（Claude Code / Codex 通用入口）。
 *
 * 注册模型：**只有 cospowers-master 带这个 hook**，其余插件一律不带（唯一性是静态事实，
 * 与市场形态、启用子集、安装脚本都无关）。代价：不装 master 就没有盖印。
 *
 * 归属识别：阶段目录 → 归属插件的映射在下方 STAGES 表里（8 行静态数据）；
 * 契约测试用各插件 paths 模块的 stageRootFor 真值动态比对这张表，阶段改名/漏登记立即转红。
 * 版本从归属插件自己的清单读取（源 / git 克隆 / 安装缓存三种布局都支持）。
 *
 * 事件分派（Host 通过 stdin 送 JSON）：
 *   - PostToolUse + Write/Edit      → 精确盖本次写入的那个文件（按路径判定阶段）
 *   - PostToolUse + Bash/apply_patch → 扫本轮活动目录补盖（codex 的写入都走 shell）
 *   - Stop                          → 同上，回合结束兜底
 *
 * 「本轮活动目录」= 本会话内（transcript 创建时间起）被改写过文档的、相对某阶段 output 的
 * 一级子目录；output 根下直接散文件属于「output 根」活动位，只盖根下直接文件。
 * 窗口之外的目录整棵不扫 → 历史产物严格不碰。
 *
 * 判据：只认**合法标识**（`plugin=<名>@<版本>`，版本至少两段数字，大小写不敏感）；
 * 畸形标识（缺版本 / 假版本 / 自创字段）在活动范围内**原位替换**为正确标识。
 *
 * verify/ 子目录永不盖：tdd 的证据目录被 treeDigest 整体哈希并用于停滞判定
 * （level_state.js treeDigest / level_manager.js stagnantRounds），盖印会削弱该保护。
 *
 * 协议：fail-open——任何异常都 `exit 0` 且 stdout 恰为 `{}`；诊断只写 stderr（COSPOWERS_HOOK_DEBUG=1）。
 * 资源：单进程、无子进程、无锁；内置看门狗（8s，小于宿主 10s timeout）防 stdin 挂起。
 */

import { existsSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** 阶段 stageKey → 默认目录 → 归属插件名（stageKey 与各插件 paths.mjs 的 STAGE_KEY 一致；契约测试动态比对）。 */
const STAGES = [
  // [阶段目录, ownerPluginName] ：契约测试（tests/doc-version-hooks.test.mjs）按此二元组解析，勿加第三段。
  ["0-draft-solution", "cospowers-draft-solution"],
  ["2-system-requirements", "cospowers-system-requirements"],
  ["3-overall-design", "cospowers-overall-design"],
  ["3-feature-design", "cospowers-feature-design"],
  ["4-module-design", "cospowers-module-design"],
  ["4-micro-design", "cospowers-micro-design"],
  ["5-task-decompose", "cospowers-decompose"],
  ["6-tdd-loop", "cospowers-tdd-loop"],
];

/** 阶段目录 → stageKey（用于 resolveStageProductRoot 查 outdir）。与 STAGES 首列一一对应。 */
const STAGE_KEY_BY_DIR = new Map([
  ["0-draft-solution", "draft-solution"],
  ["2-system-requirements", "system-requirements"],
  ["3-overall-design", "overall-design"],
  ["3-feature-design", "feature-design"],
  ["4-module-design", "module-design"],
  ["4-micro-design", "micro-design"],
  ["5-task-decompose", "task-decompose"],
  ["6-tdd-loop", "tdd-coding"],
]);

const STAMPABLE_EXT = [".md", ".yaml", ".yml"];
const STAMP_MARKER = "cospowers:doc";
const MAX_DEPTH = 20;
const MAX_FILES = 2000;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_STDIN_BYTES = 8 * 1024 * 1024;
const SESSION_SKEW_MS = 2 * 60 * 1000;
const FUTURE_SKEW_MS = 5 * 60 * 1000;
const WATCHDOG_MS = 8000;
const BOM_CHAR = String.fromCharCode(0xFEFF);
const CASE_INSENSITIVE_PATHS = process.platform === "win32";
const DEBUG = process.env.COSPOWERS_HOOK_DEBUG === "1";
const SKIPPED_DIRS = new Set(["verify"]);

// docsRoot 解析复用本插件的 scripts/paths.mjs（单一数据源：特性与遗留布局由解析器统一决定）。
// 动态 import：模块缺失（异常安装）时脚本仍能加载并按协议退出（放弃盖印，绝不自造产物根）。
let pathsLib = null;
try { pathsLib = await import("../scripts/paths.mjs"); } catch (error) { debug(`paths module unavailable: ${error?.message}`); }

function debug(message) {
  if (DEBUG) process.stderr.write(`[doc-version] ${message}\n`);
}

// ---------- 路径工具 ----------

function compareKey(path) {
  return CASE_INSENSITIVE_PATHS ? path.toLowerCase() : path;
}

function realIfPossible(path) {
  try { return realpathSync(path); } catch { return path; }
}

function isInside(parent, child) {
  const rel = relative(compareKey(resolve(parent)), compareKey(resolve(child)));
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function isStampable(file) {
  const lower = file.toLowerCase();
  return STAMPABLE_EXT.some((ext) => lower.endsWith(ext));
}

function readdirSafe(dir) {
  try { return readdirSync(dir, { withFileTypes: true }); } catch { return []; }
}

/** 从 start 向上找含 .cospowers/ 的目录（paths.mjs 未导出时的内置同款规则）；找不到返回 null。 */
function findProjectRoot(start) {
  let current = resolve(start);
  for (;;) {
    if (existsSync(join(current, ".cospowers"))) return current;
    const parent = resolve(current, "..");
    if (parent === current) return null;
    current = parent;
  }
}

/**
 * 解析某个阶段的 product output 根(含各阶段 outdir 配置 / feature / docsRoot 基座)。
 * 一律由本插件 paths.mjs 解析(契约：产物根只在 paths 模块里拼装，其它文件不得自行拼接)。
 * 模块不可用（异常安装）或解析失败时返回 null → 调用方放弃盖印（fail-open；绝不自造产物根）。
 */
function stageOutputRootFor(projectRoot, stageKey, defaultDir) {
  if (pathsLib === null || typeof pathsLib.resolveStageProductRoot !== "function") return null;
  try {
    return join(pathsLib.resolveStageProductRoot(projectRoot, stageKey, defaultDir), "output");
  } catch (error) {
    debug(`stageOutputRootFor ${stageKey} failed: ${error?.message}`);
    return null;
  }
}

// ---------- 归属插件的名称与版本 ----------

const OWN_PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OWN_META = readManifest(OWN_PLUGIN_ROOT);
const versionCache = new Map();

function readManifest(pluginDir) {
  for (const manifest of [".claude-plugin/plugin.json", ".codex-plugin/plugin.json"]) {
    try {
      const meta = JSON.parse(readFileSync(join(pluginDir, manifest), "utf8"));
      if (meta?.name && meta?.version) return meta;
    } catch { /* 试下一个清单 */ }
  }
  return null;
}

/** 同市场里版本目录名排序用：数字段逐段比较，非数字段按字典序。 */
function compareVersionDir(left, right) {
  const a = left.split(/[.\-+]/);
  const b = right.split(/[.\-+]/);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i] ?? "";
    const y = b[i] ?? "";
    const nx = Number(x);
    const ny = Number(y);
    if (Number.isFinite(nx) && Number.isFinite(ny) && x !== "" && y !== "") {
      if (nx !== ny) return nx - ny;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

/**
 * 解析某阶段归属插件的清单（名称+版本）。解析不到返回 null（调用方跳过该阶段）。
 * 三种布局都支持：
 *   - 安装缓存：<marketplace>/<插件名>/<版本>/（归属根 = 本插件根的同级同名目录）；
 *   - 开发形态：<repo>/plugins/<插件名>/（归属根 = 本插件根的同级同名目录）；
 *   - 归属插件就是自己 → 直接用自身安装根。
 */
function ownerMeta(ownerName) {
  if (versionCache.has(ownerName)) return versionCache.get(ownerName);
  let meta = null;
  if (OWN_META !== null && OWN_META.name === ownerName) {
    meta = OWN_META; // 自己盖自己的印：自身安装根就是归属根
  } else {
    // 两种候选基目录：本插件根的上级（缓存的市场目录 或 仓库的 plugins 目录）
    for (const base of [dirname(OWN_PLUGIN_ROOT), dirname(dirname(OWN_PLUGIN_ROOT))]) {
      const pluginDir = join(base, ownerName);
      if (!existsSync(pluginDir)) continue;
      meta = readManifest(pluginDir); // 开发形态（无版本目录）
      if (meta === null) {
        const versions = readdirSafe(pluginDir)
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
          .sort(compareVersionDir);
        for (let i = versions.length - 1; i >= 0 && meta === null; i -= 1) {
          meta = readManifest(join(pluginDir, versions[i]));
        }
      }
      if (meta !== null) break;
    }
  }
  if (meta === null) debug(`owner manifest unresolved: ${ownerName} (own root ${OWN_PLUGIN_ROOT})`);
  versionCache.set(ownerName, meta);
  return meta;
}

// ---------- 盖印 ----------

/**
 * 标识行的严格形态：HTML 注释独占整行、且含完整 `plugin=<名>@<版本>` 结构。
 * `cospowers:doc` 字面太通用，AI 可能在正文或说明注释里随手写到它——只有形态完整的才当作标识，
 * 其余一律当正文，绝不触碰（避免误删/误替）。yaml 用 `#` 前缀的同一形态。
 */
function stampLineRe(isYaml) {
  return isYaml
    ? /^#\s*cospowers:doc\s+plugin=[\w.-]+@[\w.+-]+\s*$/
    : /^<!--\s*cospowers:doc\s+plugin=[\w.-]+@[\w.+-]+\s*-->$/;
}
const STAMP_FIELD_RE = /cospowers:doc\s+plugin=([\w.-]+)@([\w.+-]+)/i;

/** 头部位置：frontmatter 之后（`---\n…\n---\n`）首个非空行的下标；无 frontmatter 则第 0 行。 */
function headLineIndex(lines) {
  if (lines[0]?.trim() !== "---") return 0;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === "---") {
      for (let j = i + 1; j < lines.length; j += 1) {
        if (lines[j].trim() !== "") return j;
      }
      return lines.length; // 全是空行：追加到末尾
    }
  }
  return 0; // frontmatter 未闭合：按无 frontmatter 处理
}

/** 头部标识是否已是本插件的正确标识（形态完整、名字符、版本符）。只看头部，正文一概不管。 */
function isCorrectHeadStamp(line, meta) {
  const match = STAMP_FIELD_RE.exec(line);
  return match !== null && match[1] === meta.name && match[2] === meta.version;
}

/** 清掉同目录里我们自己留下的临时文件（写盘中断的惰性残留；后缀非 md/yaml，不影响判定）。 */
function cleanStaleTemporaries(file) {
  const dir = dirname(file);
  const prefix = `${file.slice(dir.length + 1)}.tmp-`;
  for (const entry of readdirSafe(dir)) {
    if (entry.isFile() && entry.name.startsWith(prefix)) {
      try { unlinkSync(join(dir, entry.name)); } catch { /* 清理失败不影响主流程 */ }
    }
  }
}

/** 原子写（同目录临时文件 + rename）；失败清理临时文件后抛错，由调用方决定重试或跳过。 */
function writeFileAtomic(file, content) {
  const temporary = `${file}.tmp-${process.pid}`;
  try {
    writeFileSync(temporary, content, "utf8");
    renameSync(temporary, file);
  } catch (error) {
    try { unlinkSync(temporary); } catch { /* 清理失败不影响主流程 */ }
    throw error;
  }
}

/**
 * 给单个文件盖印（用给定插件清单的 tag）。
 * 只看头部：头部已带正确标识 → 幂等跳过（不写盘）；头部是形态完整的标识但名/版本不符 → 替换该行；
 * 头部非标识（无标识、伪标识、其它注释）→ 插入一行标识，其余内容逐字节保留。
 * 空文件跳过；保留 BOM 与行尾；写回前复核 mtime+size 防并发覆盖；写盘失败重试一次后跳过。
 * @returns {boolean} 是否写盘
 */
function stampOne(meta, file) {
  let before;
  try { before = statSync(file); } catch { return false; }
  if (!before.isFile() || before.size > MAX_FILE_BYTES) {
    if (before.size > MAX_FILE_BYTES) debug(`skip oversized ${before.size}B: ${file}`);
    return false;
  }
  let raw;
  try { raw = readFileSync(file, "utf8"); } catch { return false; }
  if (raw.trim() === "") return false;

  const bom = raw.startsWith(BOM_CHAR);
  const body = bom ? raw.slice(1) : raw;
  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  const isYaml = /\.ya?ml$/i.test(file);
  const lines = body.split(/\r?\n/);
  const at = headLineIndex(lines);
  const head = lines[at] ?? "";
  const isStampLine = stampLineRe(isYaml).test(head);
  if (isStampLine && isCorrectHeadStamp(head, meta)) return false; // 头部已是正确标识：幂等跳过

  const tag = isYaml
    ? `# ${STAMP_MARKER} plugin=${meta.name}@${meta.version}`
    : `<!-- ${STAMP_MARKER} plugin=${meta.name}@${meta.version} -->`;
  // 头部是形态完整的标识行 → 替换该行；否则在头部插入标识行（原有内容一律保留，含伪标识与其它注释）。
  // 插入时补一个空行作视觉分隔。
  if (isStampLine) lines[at] = tag;
  else lines.splice(at, 0, tag, "");
  const content = (bom ? BOM_CHAR : "") + lines.join(eol);

  let after;
  try { after = statSync(file); } catch { return false; }
  if (after.mtimeMs !== before.mtimeMs || after.size !== before.size) return false;

  cleanStaleTemporaries(file);
  try {
    writeFileAtomic(file, content);
    return true;
  } catch (error) {
    try {
      writeFileAtomic(file, content); // 重试一次：编辑器/杀软的瞬时占用通常已释放
      return true;
    } catch (retryError) {
      debug(`write failed, skipped this round: ${file} (${retryError?.message ?? error?.message})`);
      return false;
    }
  }
}

// ---------- 遍历 ----------

/** 递归盖目录下全部 md/yaml（深度/数量上限，不跟随符号链接，跳过 verify/）。 */
function stampTree(meta, root, budget) {
  const queue = [[root, 0]];
  while (queue.length > 0 && budget.seen < MAX_FILES) {
    const [dir, depth] = queue.shift();
    if (depth > MAX_DEPTH) continue;
    for (const entry of readdirSafe(dir)) {
      if (budget.seen >= MAX_FILES) { debug(`file cap ${MAX_FILES} reached, rest skipped`); break; }
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIPPED_DIRS.has(entry.name.toLowerCase())) continue;
        queue.push([path, depth + 1]);
        continue;
      }
      if (!entry.isFile() || !isStampable(entry.name)) continue;
      budget.seen += 1;
      try { stampOne(meta, path); } catch (error) { debug(`stamp failed ${path}: ${error?.message}`); }
    }
  }
}

/** 只盖目录直置的 md/yaml（不递归）：output 根直置散文件的兜底场景。 */
function stampFlat(meta, root, budget) {
  for (const entry of readdirSafe(root)) {
    if (budget.seen >= MAX_FILES) { debug(`file cap ${MAX_FILES} reached, rest skipped`); break; }
    if (!entry.isFile() || !isStampable(entry.name)) continue;
    budget.seen += 1;
    try { stampOne(meta, join(root, entry.name)); } catch (error) { debug(`stamp failed ${entry.name}: ${error?.message}`); }
  }
}

/**
 * 某阶段 output 下的「本轮活动目录」：本会话窗口内被改写过文档的、相对 output 的一级子目录。
 * 返回 { rootFiles, dirs }；rootFiles 表示 output 根下有本会话改写的散文件。
 */
function activeDirsFor(outputRoot, sessionStartMs, budget) {
  const cutoff = sessionStartMs - SESSION_SKEW_MS;
  const rootFiles = { value: false };
  const dirs = new Set();
  const queue = [[outputRoot, 0, null]];
  while (queue.length > 0 && budget.seen < MAX_FILES) {
    const [dir, depth, first] = queue.shift();
    if (depth > MAX_DEPTH) continue;
    for (const entry of readdirSafe(dir)) {
      if (budget.seen >= MAX_FILES) { debug(`sweep: file cap ${MAX_FILES} reached, 活动目录判定可能不全`); break; }
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIPPED_DIRS.has(entry.name.toLowerCase())) continue;
        queue.push([path, depth + 1, first ?? entry.name]);
        continue;
      }
      if (!entry.isFile() || !isStampable(entry.name)) continue;
      budget.seen += 1;
      let mtimeMs = 0;
      try { mtimeMs = statSync(path).mtimeMs; } catch { continue; }
      if (mtimeMs < cutoff) continue;
      if (first === null) rootFiles.value = true;
      else dirs.add(first);
    }
  }
  return { rootFiles: rootFiles.value, dirs: [...dirs] };
}

/** 退化路径（拿不到会话起点）：只处理"最近被改动的 run 目录"整体，不碰其余历史。 */
function newestRunTarget(outputRoot, budget) {
  let newest = null;
  const queue = [[outputRoot, 0, null]];
  while (queue.length > 0 && budget.seen < MAX_FILES) {
    const [dir, depth, first] = queue.shift();
    if (depth > MAX_DEPTH) continue;
    for (const entry of readdirSafe(dir)) {
      if (budget.seen >= MAX_FILES) break;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIPPED_DIRS.has(entry.name.toLowerCase())) continue;
        queue.push([path, depth + 1, first ?? entry.name]);
        continue;
      }
      if (!entry.isFile() || !isStampable(entry.name)) continue;
      budget.seen += 1;
      let mtimeMs = 0;
      try { mtimeMs = statSync(path).mtimeMs; } catch { continue; }
      if (newest === null || mtimeMs > newest.mtimeMs) {
        newest = { mtimeMs, first, looseRoot: first === null };
      }
    }
  }
  if (newest === null) return null;
  return newest.looseRoot ? { rootFiles: true, dirs: [] } : { rootFiles: false, dirs: [newest.first] };
}

// ---------- 事件处理 ----------

/** 会话起点：transcript 文件的创建时间；拿不到（缺失/不可信）返回 null 走退化路径。 */
function sessionStartFrom(payload) {
  const transcript = typeof payload?.transcript_path === "string" && payload.transcript_path !== ""
    ? payload.transcript_path
    : null;
  if (transcript === null) return null;
  let stat;
  try { stat = statSync(transcript); } catch { return null; }
  const birth = stat.birthtimeMs;
  if (!birth || birth <= 0 || birth > Date.now() + FUTURE_SKEW_MS) return null;
  return birth;
}

/** Write/Edit：按落在哪个阶段的 product output 根之下来判定阶段。 */
function stageOfFile(projectRoot, filePath) {
  const absolute = realIfPossible(filePath);
  for (const [defaultDir] of STAGES) {
    const stageKey = STAGE_KEY_BY_DIR.get(defaultDir);
    if (stageKey === undefined) continue;
    const outputRoot = realIfPossible(stageOutputRootFor(projectRoot, stageKey, defaultDir) ?? "");
    if (outputRoot && isInside(outputRoot, absolute)) return stageKey;
  }
  return null;
}

function handleWrittenFile(payload, cwd) {
  const filePath = payload?.tool_input?.file_path;
  if (typeof filePath !== "string" || filePath === "") return;
  if (!isStampable(filePath)) return;
  const projectRoot = findProjectRoot(cwd);
  if (projectRoot === null || pathsLib === null) return;
  const absolute = isAbsolute(filePath) ? resolve(filePath) : resolve(cwd, filePath);
  const stageKey = stageOfFile(projectRoot, absolute);
  if (stageKey === null) return;
  const dir = [...STAGE_KEY_BY_DIR].find(([, s]) => s === stageKey)?.[0];
  const entry = dir ? STAGES.find(([d]) => d === dir) : undefined;
  if (!entry) return;
  const ownerName = entry[1];
  const meta = ownerMeta(ownerName);
  if (meta === null) return; // 归属插件未安装 → 跳过（宁缺勿错）
  try { stampOne(meta, absolute); } catch (error) { debug(`stamp failed ${absolute}: ${error?.message}`); }
}

function handleSweep(payload, cwd) {
  const projectRoot = findProjectRoot(cwd);
  if (projectRoot === null || pathsLib === null) return;
  const sessionStart = sessionStartFrom(payload);
  const budget = { seen: 0 };
  for (const [defaultDir, ownerName] of STAGES) {
    const stageKey = STAGE_KEY_BY_DIR.get(defaultDir);
    if (stageKey === undefined) continue;
    const outputRoot = stageOutputRootFor(projectRoot, stageKey, defaultDir);
    if (outputRoot === null) continue;
    const realOutput = realIfPossible(outputRoot);
    if (!existsSync(realOutput)) continue;
    const plan = sessionStart === null
      ? newestRunTarget(realOutput, budget)
      : activeDirsFor(realOutput, sessionStart, budget);
    if (plan === null) continue;
    const meta = ownerMeta(ownerName);
    if (meta === null) { debug(`owner not installed, skip stage ${stageKey}`); continue; }
    if (plan.rootFiles) stampFlat(meta, realOutput, budget); // 根散文件只盖根直置，不递归
    for (const dir of plan.dirs) stampTree(meta, join(realOutput, dir), budget);
  }
}

// ---------- 入口 ----------

function run(raw) {
  let payload = null;
  try { payload = JSON.parse(raw); } catch { return; }
  if (payload === null || typeof payload !== "object") return;
  const cwd = typeof payload.cwd === "string" && payload.cwd !== "" ? payload.cwd : process.cwd();
  const event = payload.hook_event_name;
  const tool = typeof payload.tool_name === "string" ? payload.tool_name : "";
  if (event === "PostToolUse" && /^(write|edit)$/i.test(tool)) {
    handleWrittenFile(payload, cwd);
    return;
  }
  if (event === "Stop" || (event === "PostToolUse" && /^(bash|shell|apply_patch)$/i.test(tool))) {
    handleSweep(payload, cwd);
  }
}

/** 按协议回 `{}` 并退出：写完再退（避免管道未刷新即被杀）；另有兜底定时器强制退出。 */
function finish() {
  try {
    process.stdout.write("{}", () => process.exit(0));
  } catch {
    process.exit(0);
  }
  setTimeout(() => process.exit(0), 500).unref();
}

function main() {
  // 看门狗：小于宿主 timeout（10s）。触发时也要按协议回 `{}`（例如宿主迟迟不关 stdin 的病态场景）。
  // COSPOWERS_HOOK_WATCHDOG_MS 仅供诊断/测试覆盖（生产不设即用默认 8s）。
  const watchdogMs = Number(process.env.COSPOWERS_HOOK_WATCHDOG_MS) || WATCHDOG_MS;
  const watchdog = setTimeout(() => {
    debug("watchdog fired, exiting");
    try { process.stdout.write("{}"); } catch { /* 宿主已关闭 stdout */ }
    process.exit(0);
  }, watchdogMs);
  watchdog.unref();

  if (process.stdin.isTTY) return finish();
  let text = "";
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    try {
      if (text !== "") run(text);
    } catch (error) {
      debug(`unexpected failure: ${error?.stack ?? error}`);
    } finally {
      finish();
    }
  };
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    if (text.length < MAX_STDIN_BYTES) text += chunk;
  });
  process.stdin.on("end", settle);
  process.stdin.on("error", settle);
  process.stdin.on("close", settle);
}

main();
