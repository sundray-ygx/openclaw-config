/**
 * 插件自动自愈（SessionStart Hook）：检测宿主已装插件与期望清单的差集，
 * 只对缺失/需更新的插件用**宿主原生命令**静默安装/更新，装完后输出提示。
 *
 * 设计要点：
 *  - 纯逻辑（detectHost / readInstalledSet / diff）与薄 main 分离，便于单测。
 *  - 宿主识别：从本脚本所在路径推导宿主（路径含 .claude/.costrict/.codex 的 plugins 目录）；
 *    claude 从「源目录」跑（directory 类市场）时路径不含 .claude，用 CLAUDECODE 环境变量兜底。
 *  - 已装集合：claude/csc 读 installed_plugins.json（按 scope 收敛）；codex 解析 config.toml。
 *  - 期望全集：git 市场走 `git fetch` + `git show FETCH_HEAD:.claude-plugin/marketplace.json` 取最新清单；
 *    目录（directory）市场直读 `<dir>/.claude-plugin/marketplace.json`（零网络，不触发 git）；再减去黑名单
 *    （用户级 `~/.cospowers/plugins-disabled.json`，**覆盖语义**：文件说了算，缺失才回退内置默认）。清单与解析见 plugin-sync-lib.mjs。
 *  - 安装/更新：直接用宿主原生命令（csc/claude 用 `plugin install|uninstall`，codex 用 `plugin add`），
 *    不经 cospowers-cli——后者的 install 会强制把市场重注册成 git，破坏用户的本地目录市场。
 *  - 只补缺：install/update 仅对差异名单逐个执行，不重装已齐全的。
 *  - 失败不阻断会话启动（fail-open）：取不到市场最新 / 读不到已装集合时只提示、不装，
 *    绝不用旧清单假装「无缺失」；齐全时静默退出 0（天然防循环）。
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_DISABLED,
  DEFAULT_REF,
  buildFetchArgs,
  buildShowArgs,
  detectProtocol,
  marketplaceCloneDir,
  mergeBlacklist,
  parseMarketSet,
  readMarketSource,
} from "./plugin-sync-lib.mjs";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));

/** 宿主 → 其家目录下插件目录子路径 */
export const HOST_DIRS = {
  claude: ".claude",
  costrict: ".costrict",
  codex: ".codex",
};

/** 宿主 → agent 键（用于查 HOST_PLUGIN_CMD 命令表） */
export const HOST_TO_AGENT = {
  claude: "claude-code",
  costrict: "costrict",
  codex: "codex",
};

const toPosix = (p) => p.split(sep).join("/");

/**
 * 从插件缓存路径推导当前宿主。
 * 识别顺序：
 *  1. 宿主注入的环境变量（csc 会注入 CLAUDE_CODE_USE_COSTRICT=1，最权威）。
 *  2. 脚本所在路径里的宿主目录名 + `/plugins/`（cache 或 marketplaces 均命中）。
 * @param {string} [ownDir=THIS_DIR] 脚本所在目录（便于测试注入）
 * @returns {string|null} claude / costrict / codex，无法识别返回 null
 */
export function detectHost(ownDir = THIS_DIR) {
  if (process.env.CLAUDE_CODE_USE_COSTRICT === "1") return "costrict";
  const posix = toPosix(resolve(ownDir));
  for (const [host, dir] of Object.entries(HOST_DIRS)) {
    // 命中 `.../<dir>/plugins/(cache|marketplaces)/...` 即认为属于该宿主
    if (posix.includes(`/${dir}/plugins/`)) return host;
  }
  // claude 从「源目录」跑（directory 类市场）时，脚本路径不含 /.claude/plugins/。
  // 用 claude 注入的 CLAUDECODE / CLAUDE_CODE_ENTRYPOINT 兜底识别；放在路径检查之后，
  // 让路径命中优先。仅当 ownDir 就是本脚本目录（真实调用）时生效——
  // 单测注入 ownDir 时不受进程环境干扰。
  const isRealInvocation = resolve(ownDir) === resolve(THIS_DIR);
  if (isRealInvocation && (process.env.CLAUDECODE || process.env.CLAUDE_CODE_ENTRYPOINT)) {
    return "claude";
  }
  return null;
}

/** 宿主对应的家目录插件根（user 级）。 */
export function hostPluginsDir(host) {
  return join(homedir(), HOST_DIRS[host], "plugins");
}

/** 归一化 scope 列表：解析 installed_plugins.json 内容，返回「按 scope 收敛后的插件名集合」。 */
export function parseInstalledJson(data, cwd = process.cwd()) {
  const out = new Set();
  const cwdNorm = cwd ? resolve(cwd) : "";
  for (const [key, recs] of Object.entries(data.plugins || {})) {
    const name = baseName(key);
    if (!name) continue;
    for (const rec of Array.isArray(recs) ? recs : [recs]) {
      const scope = rec?.scope;
      if (scope === "user") {
        out.add(name);
        break;
      }
      // project / local：仅当作用域指向当前会话所在项目才算
      if ((scope === "project" || scope === "local") && rec?.projectPath && cwdNorm) {
        if (toPosix(resolve(rec.projectPath)) === toPosix(cwdNorm)) {
          out.add(name);
          break;
        }
      }
    }
  }
  return out;
}

/** 解析 codex config.toml 里的 [plugins."<name>@<market>"] 段，返回插件名集合。 */
export function parseCodexTomlPlugins(toml) {
  const names = new Set();
  for (const line of toml.split(/\r?\n/)) {
    const m = line.match(/^\s*\[plugins\.\"([^@\"]+)(@[^\"]+)?\"\]\s*$/);
    if (m) names.add(m[1]);
  }
  return names;
}

/** 归一化插件 key：`name@market` 或 `name` → 返回去掉 @market 后的 name。 */
export function baseName(key) {
  return String(key).split("@")[0];
}

/**
 * 读宿主已装插件集合（严格版）：区分「读不到」与「为空」。
 * 读不到 / 解析失败时返回 `{ok:false, reason}`，调用方据此报错、跳过，
 * 绝不当作「全没装」（否则会误触全量重装）。
 * @param {string} host
 * @param {string} [cwd] 当前项目目录，用于 project/local scope 收敛
 * @param {string} [pluginsRoot] 宿主插件根（测试注入）
 * @returns {{ok: true, set: Set<string>} | {ok: false, reason: string}}
 */
function readInstalledSetStrict(host, cwd = process.cwd(), pluginsRoot) {
  if (host === "codex") {
    const tomlPath = join(pluginsRoot ?? homedir(), ".codex", "config.toml");
    if (!existsSync(tomlPath)) return { ok: false, reason: `未找到 ${tomlPath}` };
    try {
      return { ok: true, set: parseCodexTomlPlugins(readFileSync(tomlPath, "utf8")) };
    } catch (e) {
      return { ok: false, reason: String(e?.message || e) };
    }
  }
  const jsonPath = join(pluginsRoot ?? hostPluginsDir(host), "installed_plugins.json");
  if (!existsSync(jsonPath)) return { ok: false, reason: `未找到 ${jsonPath}` };
  try {
    return { ok: true, set: parseInstalledJson(JSON.parse(readFileSync(jsonPath, "utf8")), cwd) };
  } catch (e) {
    return { ok: false, reason: String(e?.message || e) };
  }
}

/**
 * 读宿主已装插件集合（按当前会话生效 scope 收敛）。
 * claude/csc：installed_plugins.json；codex：config.toml。
 * 名称取自 `plugin@market` key 的 baseName（记录里没有 name 字段）。
 * 读不到 / 解析失败 → 空集（纯逻辑用；编排请用 readInstalledSetStrict 区分「读不到」）。
 * @param {string} host
 * @param {string} [cwd] 当前项目目录，用于 project/local scope 收敛
 * @param {string} [pluginsRoot] 宿主插件根（测试注入）
 * @returns {Set<string>} 插件名集合
 */
export function readInstalledSet(host, cwd = process.cwd(), pluginsRoot) {
  const r = readInstalledSetStrict(host, cwd, pluginsRoot);
  return r.ok ? r.set : new Set();
}

/** 读某插件已装版本（user scope 记录）。找不到返回 ""。 */
export function readInstalledVersion(host, pluginName, pluginsRoot) {
  if (host === "codex") return ""; // codex 版本信息不在此结构，暂不判更新
  const jsonPath = join(pluginsRoot ?? hostPluginsDir(host), "installed_plugins.json");
  if (!existsSync(jsonPath)) return "";
  let data;
  try {
    data = JSON.parse(readFileSync(jsonPath, "utf8"));
  } catch {
    return "";
  }
  for (const [key, recs] of Object.entries(data.plugins || {})) {
    if (baseName(key) !== pluginName) continue;
    for (const rec of Array.isArray(recs) ? recs : [recs]) {
      if (rec?.scope === "user") return String(rec.version ?? "");
    }
  }
  return "";
}

/** 读已装记录的原始 `plugins` 表；读不到 / codex（无此结构）→ null。 */
function readInstalledRecords(host, pluginsRoot) {
  if (host === "codex") return null;
  const jsonPath = join(pluginsRoot ?? hostPluginsDir(host), "installed_plugins.json");
  if (!existsSync(jsonPath)) return null;
  try {
    return JSON.parse(readFileSync(jsonPath, "utf8")).plugins ?? null;
  } catch {
    return null;
  }
}

/** 一组记录里推断该插件的 scope：有 `user` 就用 `user`；否则第一条 `project`/`local`；都没有 → undefined。 */
function scopeOf(recs) {
  let fallback;
  for (const rec of Array.isArray(recs) ? recs : [recs]) {
    const s = rec?.scope;
    if (typeof s !== "string" || !s) continue;
    if (s === "user") return "user";
    if (!fallback) fallback = s;
  }
  return fallback;
}

/**
 * **新增**插件装到哪个 scope：参照 **cospowers-master** 自己的记录。
 * 因为"master 的 scope + projectPath 决定了哪些目录能触发本 hook"，新插件要装到
 * master 生效的那一层，才能跟 master 一起被加载：
 *  - master 是 `user`            → 装 `user`（全局）；
 *  - master 是 `project`/`local`（某项目 P）→ 装同名 scope。`--scope project|local`
 *    总是装到"当前 cwd 所在的项目"，而 hook 只在 P 能跑 ⇒ cwd 就是 P ⇒ 正好装回 P ✅；
 *  - 读不到 master 记录           → `user`。
 */
export function resolveScope(host, pluginsRoot) {
  const plugins = readInstalledRecords(host, pluginsRoot);
  if (!plugins) return "user";
  for (const [key, recs] of Object.entries(plugins)) {
    if (!key.endsWith("@cospowers-v3") || baseName(key) !== "cospowers-master") continue; // 只看 master
    const s = scopeOf(recs);
    if (s) return s;
  }
  return "user";
}

/**
 * **更新**插件时沿用它**自己原来**的 scope（谁原来在哪，就更新回哪）；
 * 查不到 → 回退 `resolveScope`（新增口径）。
 */
export function resolveScopeFor(host, pluginName, pluginsRoot) {
  const plugins = readInstalledRecords(host, pluginsRoot);
  if (plugins) {
    for (const [key, recs] of Object.entries(plugins)) {
      if (!key.endsWith("@cospowers-v3") || baseName(key) !== pluginName) continue;
      const s = scopeOf(recs);
      if (s) return s;
    }
  }
  return resolveScope(host, pluginsRoot);
}

/** 简单语义版本比较（仅数字段），返回 <0 / 0 / >0。解析失败视为相等（不过度要求更新）。 */
export function compareVersion(a, b) {
  const pa = String(a ?? "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = String(b ?? "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * 判断版本号是否为可参与「更新比较」的标准点分数字格式。
 * 匹配规则：`数字.数字[.digital[...]]`，至少两段、每段纯数字，可多段
 * （如 `2.5.3`、`3.2`、`1.2.3.4` 均算标准格式）。
 * 某些插件的「版本」实际是 git 哈希 / 非语义串（如 cosknow），数值化会比较出错误结论、
 * 导致每次启动都误判需更新。非标准格式（哈希、带 v 前缀、含字母等）→ 视为不可比较，跳过更新判断。
 * @param {string|null|undefined} v
 * @returns {boolean}
 */
export function isSemverishVersion(v) {
  return /^\d+\.\d+(\.\d+)*$/.test(String(v ?? ""));
}

/**
 * 求差集：期望里有、已装没有 → install；已装有但版本低于期望 → update。
 * @param {Set<string>} installedSet
 * @param {Map<string,string>} expected name->version
 * @param {(name:string)=>string} [versionOf] 已装版本查询（仅判断需更新用；默认未知→不判更新）
 * @returns {{ install: string[], update: string[] }}
 */
export function diff(installedSet, expected, versionOf = () => "") {
  const install = [];
  const update = [];
  for (const [name, expVer] of expected) {
    if (!installedSet.has(name)) {
      install.push(name);
      continue;
    }
    const local = versionOf(name);
    // 仅当两端都是标准点分数字版本（如 2.5.3）才判更新；任一为非语义格式
    // （git 哈希等，如 cosknow 的版本）→ 不做版本比较，视为就绪，避免每次启动误更新。
    if (local && expVer && isSemverishVersion(local) && isSemverishVersion(expVer) && compareVersion(local, expVer) < 0)
      update.push(name);
  }
  return { install, update };
}

// ─────────────────────────────────────────────────────────────────────────────
// 安装/更新：直接用宿主原生命令，不走 cospowers-cli
// （cospowers-cli 的 install 会先 `marketplace add <git地址>` 把市场重注册成 git，
//   破坏用户已注册的本地目录市场；而 hook 运行时市场早已注册，无需也不应再注册。）
//
// 说明：
//  - `{plugin}` / `{scope}` 是占位符，运行时分别替换为 `<插件名>@cospowers-v3` 与解析出的 scope。
//  - csc/claude 的 `plugin update` 是"搜索插件"语义、非真更新；要拿最新版本只能「先 uninstall 再 install」。
//  - 显式带 `--scope`：不带 scope 可能进交互提示、挂住无人值守的 hook。
// ─────────────────────────────────────────────────────────────────────────────
const PLUGIN_ARG = "{plugin}";
const SCOPE_ARG = "{scope}";
const HOST_PLUGIN_CMD = {
  costrict: {
    install: [["csc", "plugin", "install", PLUGIN_ARG, "--scope", SCOPE_ARG]],
    update: [["csc", "plugin", "uninstall", PLUGIN_ARG], ["csc", "plugin", "install", PLUGIN_ARG, "--scope", SCOPE_ARG]],
  },
  "claude-code": {
    install: [["claude", "plugin", "install", PLUGIN_ARG, "--scope", SCOPE_ARG]],
    update: [["claude", "plugin", "uninstall", PLUGIN_ARG], ["claude", "plugin", "install", PLUGIN_ARG, "--scope", SCOPE_ARG]],
  },
  codex: {
    install: [["codex", "plugin", "add", PLUGIN_ARG]],
  },
};

/** 调宿主原生命令装/更新单个插件。失败不抛出，返回错误串；成功返回 null。 */
function runHostPluginCmd(agent, subcmd, plugin, scope = "user") {
  const steps = HOST_PLUGIN_CMD[agent]?.[subcmd];
  if (!steps) return `宿主 ${agent} 不支持 ${subcmd}`;
  const spec = `${plugin}@cospowers-v3`;
  const errors = [];
  for (const step of steps) {
    const [cmd, ...rest] = step.map((arg) => {
      if (arg === PLUGIN_ARG) return spec;
      if (arg === SCOPE_ARG) return scope;
      return arg;
    });
    try {
      execFileSync(cmd, rest, {
        stdio: "pipe",
        encoding: "utf8",
        // Windows 上 csc/claude/codex 是 .cmd/.bat shim，Node 的 execFileSync 默认不解析 .cmd（会 ENOENT），
        // 必须走 shell 才能调起。插件名（字母数字+-@）无注入风险。
        shell: process.platform === "win32",
      });
    } catch (e) {
      // update = 先 uninstall 再 install：uninstall 报"未安装"属正常，不视为失败
      const msg = String(e?.stderr || e?.message || e);
      if (!(subcmd === "update" && rest[0] === "uninstall")) errors.push(msg);
    }
  }
  return errors.length ? errors.join(" | ") : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 市场清单：从市场克隆 git fetch 最新清单 → git show FETCH_HEAD 读市场清单 → 减黑名单 = 期望全集
// （纪律：取不到远端最新时 fail-open，只提示、不装；绝不用旧清单假装「无缺失」。）
// ─────────────────────────────────────────────────────────────────────────────

const FETCH_RETRIES = 3;
const FETCH_TIMEOUT_MS = 15000;
const SHOW_TIMEOUT_MS = 15000;

/**
 * 用户级黑名单文件路径：**`~/.cospowers/plugins-disabled.json`**（固定，三宿主共用一份）。
 * 从家目录读，所以始终是同一个文件、与当前项目无关。
 * 注：`~/.cospowers/` 也可能被 sync-template.mjs 当作"家目录这个项目"的运行目录占用——
 * 只是目录里混放，功能无影响。
 */
export function userBlacklistFile() {
  return join(homedir(), ".cospowers", "plugins-disabled.json");
}

/** 用户级黑名单模板：严格合法 JSON（不得含 `//` 注释，否则 JSON.parse 会失败）。
 * 默认把内置排除项**写进文件**（既让用户一眼看到系统默认排除了谁，也是生效值本身——
 * mergeBlacklist 是「用户文件覆盖」语义，删掉某条即恢复安装它）。 */
const BLACKLIST_TEMPLATE = {
  _comment:
    "这些插件不会被自动安装。默认排除 superuedc（部分环境老 Git 装不上）、cospowers-tdd-loop 与 cosknow；" +
    "删掉某条即恢复安装它，把别的插件名加进来即可额外排除。",
  disabled: [...DEFAULT_DISABLED],
};

/**
 * 首次运行时确保用户级黑名单文件存在（best-effort、静默）。
 * 写在「已就绪静默退出」之前调用，保证即使用户无需装任何插件也能拿到可编辑的模板。
 * 写入的是合法 JSON，读取侧仍用严格 `JSON.parse`。
 *
 * 语义：
 *  - 文件不存在 → 建全新模板（含全部内置默认）。
 *  - 文件已存在 → 做**最小迁移**：把缺失的内置默认项**追加**进 `disabled` 数组，
 *    保留用户自定义项与其它字段，绝不覆盖/删减/重排。这样新增默认排除项（如 cosknow）
 *    对已有 `plugins-disabled.json` 的老用户同样生效；文件损坏/结构不符 → 不碰（fail-open 纪律）。
 * @param {{ exists?: (p:string)=>boolean, read?: (p:string)=>string,
 *   mkdir?: (p:string)=>void, write?: (p:string,s:string)=>void }=} [io]
 *   FS 操作可注入（便于单测不触碰真实家目录）。
 * @returns {boolean} 是否新建（非新建或失败 → false）
 */
export function ensureBlacklistFile(io = {}) {
  const {
    exists = existsSync,
    read = (p) => readFileSync(p, "utf8"),
    mkdir = (p) => mkdirSync(p, { recursive: true }),
    write = (p, s) => writeFileSync(p, s),
  } = io;
  try {
    const file = userBlacklistFile();
    // ① 不存在 → 建全新模板
    if (!exists(file)) {
      mkdir(dirname(file));
      write(file, `${JSON.stringify(BLACKLIST_TEMPLATE, null, 2)}\n`);
      return true;
    }
    // ② 已存在 → 最小迁移：补齐缺失的内置默认项，不覆盖用户自定义
    let data;
    try {
      data = JSON.parse(read(file));
    } catch {
      return false; // 文件损坏：不碰（保持 fail-open 纪律），留给用户处理
    }
    if (!data || !Array.isArray(data.disabled)) return false; // 结构不符：不碰
    const disabled = new Set(data.disabled.map(String).filter(Boolean));
    const missing = [...DEFAULT_DISABLED].filter((n) => !disabled.has(n));
    if (missing.length === 0) return false; // 已齐 → 不写（幂等）
    const migrated = {
      ...data, // 保留用户的 _comment 及其它未知字段
      disabled: [...data.disabled, ...missing], // 追加缺失项，不动用户已有的
    };
    write(file, `${JSON.stringify(migrated, null, 2)}\n`);
    return false; // 未新建，但发生了迁移
  } catch {
    return false; // 任何失败都不阻断 hook
  }
}

/** 读文本；不存在或读失败 → null。 */
function readTextIfExists(path) {
  try {
    return existsSync(path) ? readFileSync(path, "utf8") : null;
  } catch {
    return null;
  }
}

/** 取 stderr/message 的首个非空行，截断为一行摘要。 */
function summarize(text, max = 200) {
  const line = String(text ?? "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .find(Boolean) ?? "";
  return line.slice(0, max) || "未知错误";
}

/** 市场来源登记文件：csc/claude 为 known_marketplaces.json，codex 为 config.toml。 */
function marketSourceFile(host, configDir) {
  return host === "codex"
    ? join(configDir, "config.toml")
    : join(configDir, "plugins", "known_marketplaces.json");
}

/** 调 git fetch（重试 + 超时）；不抛，返回 {ok:true} 或 {ok:false, stderr, attempts}。 */
function gitFetch(cloneDir, ref, protocol) {
  const [cmd, ...rest] = buildFetchArgs(cloneDir, ref, protocol);
  let lastError = "";
  for (let attempt = 1; attempt <= FETCH_RETRIES; attempt++) {
    try {
      execFileSync(cmd, rest, { stdio: "pipe", encoding: "utf8", timeout: FETCH_TIMEOUT_MS });
      return { ok: true };
    } catch (e) {
      lastError = String(e?.stderr || e?.message || e);
    }
  }
  return { ok: false, stderr: lastError, attempts: FETCH_RETRIES };
}

/** 调 git show 读 FETCH_HEAD 上的市场清单；不抛，返回 {ok:true, stdout} 或 {ok:false, stderr}。 */
function gitShow(cloneDir) {
  const [cmd, ...rest] = buildShowArgs(cloneDir);
  try {
    return {
      ok: true,
      stdout: execFileSync(cmd, rest, { stdio: "pipe", encoding: "utf8", timeout: SHOW_TIMEOUT_MS }),
    };
  } catch (e) {
    return { ok: false, stderr: String(e?.stderr || e?.message || e) };
  }
}

/** 默认的 git 取清单：fetch（重试/超时）+ show FETCH_HEAD，返回清单文本；失败抛带原因的 Error。 */
function fetchMarketTextViaGit(cloneDir, ref, protocol) {
  const fetched = gitFetch(cloneDir, ref, protocol);
  if (!fetched.ok) {
    throw new Error(`git fetch 重试 ${fetched.attempts} 次仍失败：${summarize(fetched.stderr)}`);
  }
  const shown = gitShow(cloneDir);
  if (!shown.ok) {
    throw new Error(`git show 失败：${summarize(shown.stderr)}`);
  }
  return shown.stdout;
}

/**
 * 解析「期望全集」：市场清单 − 黑名单。按市场来源分派：
 *  ① 有 url（git 市场）→ git fetch + git show FETCH_HEAD（重试/超时）；
 *  ② 无 url 但有目录路径（directory 市场）→ 直读 `<dir>/.claude-plugin/marketplace.json`（零网络，不触发 git）；
 *  ③ 两者皆无 → fail-open。
 * 任一步失败（读不到来源 / fetch/show 失败 / 读不到本地清单 / 清单为空）→ `{ok:false, note}`，
 * 由调用方提示并跳过，绝不返回旧清单凑数。
 * @param {string} host
 * @param {{ configDir?: string, readText?: (p:string)=>string|null,
 *   fetchMarketText?: (cloneDir:string, ref:string|null, protocol:string)=>string }=} [deps]
 *   依赖可注入（读文本 / 取远端清单），便于单测不触碰真实 git 与家目录。
 * @returns {{ok: true, expected: Map<string,string>} | {ok: false, note: string}}
 */
export function resolveMarketExpected(host, deps = {}) {
  const {
    configDir = join(homedir(), HOST_DIRS[host]),
    readText = readTextIfExists,
    fetchMarketText = fetchMarketTextViaGit,
  } = deps;
  const cloneDir = marketplaceCloneDir(host, configDir);
  const gitHint = `可手动执行：git -C "${cloneDir}" fetch origin ${DEFAULT_REF}`;

  const sourceFile = marketSourceFile(host, configDir);
  const sourceText = readText(sourceFile);
  if (sourceText === null) {
    return { ok: false, note: `无法确认市场最新（读不到市场来源：${sourceFile}）。${gitHint}` };
  }
  const { ref, url, dir } = readMarketSource(host, sourceText);

  let marketText;
  let detail; // 空清单提示里用于定位来源
  // 本地清单位置：目录源用它的目录；git 市场用本地克隆（两者布局都是 <root>/.claude-plugin/marketplace.json）
  const localFile = join(dir || cloneDir, ".claude-plugin", "marketplace.json");

  // ① 先读本地清单（零网络、快；git 市场的本地克隆由宿主 autoUpdate 刷新）
  marketText = readText(localFile);
  detail = localFile;

  if (marketText === null) {
    // ② 本地读不到：git 市场再 fetch 远端；目录源/无 url 则只能失败
    if (!url) {
      return { ok: false, note: `无法确认市场最新（读不到本地市场清单：${localFile}）。` };
    }
    const manual = `可手动执行：git -C "${cloneDir}" fetch origin ${ref || DEFAULT_REF}`;
    detail = `git fetch ${ref || DEFAULT_REF}`;
    try {
      marketText = fetchMarketText(cloneDir, ref, detectProtocol(url));
    } catch (e) {
      return { ok: false, note: `无法确认市场最新（${e?.message || e}）。${manual}` };
    }
  }

  const marketSet = parseMarketSet(marketText);
  if (marketSet.size === 0) {
    return { ok: false, note: `无法确认市场最新（市场清单为空或无法解析）：${detail}` };
  }
  const disabled = mergeBlacklist(readText(userBlacklistFile()));
  const expected = new Map();
  for (const [name, version] of marketSet) if (!disabled.has(name)) expected.set(name, version);
  return { ok: true, expected };
}

/**
 * 主自愈逻辑：求差集，只对差异调用宿主原生命令安装/更新。
 * @param {string} host
 * @param {string} [cwd]
 * @param {{ dryRun?: boolean, versionOf?: (name:string)=>string,
 *   installedSet?: Set<string>, resolveExpected?: ()=>({ok:boolean, expected?:Map, note?:string}) }=} [opts]
 *   installedSet / resolveExpected 仅供单测注入（默认读真实宿主 / 走市场 git fetch）。
 * @returns {{ changed: boolean, note: string, install: string[], update: string[], errors: string[] }}
 */
export function selfHeal(
  host,
  cwd = process.cwd(),
  { dryRun = false, versionOf = () => "", installedSet, resolveExpected = () => resolveMarketExpected(host) } = {},
) {
  // 已装集合：读不到 → 报错跳过（绝不当成「全没装」，否则会全量重装）。
  let installed;
  if (installedSet) {
    installed = installedSet;
  } else {
    const r = readInstalledSetStrict(host, cwd);
    if (!r.ok) {
      return {
        changed: false,
        note: `插件自愈已跳过：无法读取已装插件信息（${r.reason}）。为避免误判为「全部未安装」而误装，本次不处理。`,
        install: [],
        update: [],
        errors: [r.reason],
      };
    }
    installed = r.set;
  }

  // 期望全集：市场最新 − 黑名单。取不到 → fail-open 提示，不装。
  const resolved = resolveExpected();
  if (!resolved?.ok) {
    return { changed: false, note: resolved?.note || "无法确认市场最新。", install: [], update: [], errors: [] };
  }
  const expected = resolved.expected;

  const { install, update } = diff(installed, expected, versionOf);
  const agent = HOST_TO_AGENT[host];

  if (install.length === 0 && update.length === 0) {
    return { changed: false, note: "", install: [], update: [], errors: [] };
  }

  const errors = [];
  if (dryRun) {
    return {
      changed: true,
      note: "",
      install,
      update,
      errors,
    };
  }

  // 只对差异名单逐个用宿主原生命令装/更新；单个插件失败不阻断其余。
  // scope：**新增** → 继承「本机已装 cospowers 插件的 scope」；**更新** → 沿用「它自己原来的 scope」。
  const scope = resolveScope(host);
  if (install.length) {
    const err = install.map((p) => runHostPluginCmd(agent, "install", p, scope)).filter(Boolean).join(" | ");
    if (err) errors.push(`install(${install.join(",")}): ${err}`);
  }
  if (update.length) {
    const err = update
      .map((p) => runHostPluginCmd(agent, "update", p, resolveScopeFor(host, p)))
      .filter(Boolean)
      .join(" | ");
    if (err) errors.push(`update(${update.join(",")}): ${err}`);
  }

  const changedNames = [...install, ...update];
  // 宿主可执行文件名（给「请重开会话」的提示用；csc 用户输的是 `csc` 而非 `costrict`）
  const bin = HOST_PLUGIN_CMD[agent]?.install?.[0]?.[0] ?? "csc";
  let note;
  if (errors.length) {
    // 失败：逐条列出原因 + 给出可手动补齐的命令（原先的「详见日志」是空话，已去掉）
    const manual = (HOST_PLUGIN_CMD[agent]?.install?.[0] ?? [])
      .map((a) => (a === PLUGIN_ARG ? "<插件名>@cospowers-v3" : a))
      .join(" ");
    note = [
      `检测到需自动安装/更新插件：${changedNames.join("、")}，但部分执行失败：`,
      ...errors.map((e) => `- ${e}`),
      `可手动补齐：${manual}`,
    ].join("\n");
  } else {
    note = `已自动安装/更新插件：${changedNames.join("、")}。为使新插件生效，请重开会话（退出后重新输入 ${bin}）。`;
  }
  return { changed: true, note, install, update, errors };
}

/** 把 hook 结果写成宿主可注入会话上下文的 hookSpecificOutput JSON。
 * 注：hookSpecificOutput 必须带 hookEventName，否则宿主校验不通过、判为「SessionStart 钩子错误」，
 * 我们的提示也就无法显示。additionalContext 进模型上下文，systemMessage 直接呈现给用户——
 * 「已装成功，请重开」/「安装失败，请手动处理」都需要用户行动，故两者都传。 */
function hookOutput(result) {
  if (!result.note) return; // 无内容可注入时不写 stdout（与 sync-template.mjs 一致）
  const payload = {
    hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: result.note },
    systemMessage: result.note,
  };
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

// ---- 薄 main ----
if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const dryRun = process.argv.includes("--dry-run");
  const host = detectHost();
  if (host === null) {
    // 无法识别宿主：静默放行，不阻塞
    process.exit(0);
  }
  // 首次运行即确保用户级黑名单文件存在（best-effort、静默；失败不阻断）。
  // 放在 selfHeal 之前，保证「已就绪静默退出」时用户也能拿到可编辑的模板。
  ensureBlacklistFile();
  const result = selfHeal(host, process.cwd(), {
    dryRun,
    versionOf: (name) => readInstalledVersion(host, name),
  });
  if (dryRun) {
    process.stdout.write(`${JSON.stringify({ host, ...result })}\n`);
  } else {
    hookOutput(result);
  }
  process.exit(0);
}
