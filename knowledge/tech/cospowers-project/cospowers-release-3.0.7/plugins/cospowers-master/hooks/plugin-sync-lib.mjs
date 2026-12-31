/**
 * 插件同步助手：市场克隆定位、市场来源读取、fetch/show 命令构造、清单解析、黑名单合并。
 *
 * 纯逻辑与 IO 分离、可注入，便于单测：
 *  - 本模块只做「文本 → 数据」的解析与「参数 → 命令数组」的构造，不触发 git、不读家目录。
 *  - 「期望全集 = 市场清单 − 黑名单」由 plugin-self-heal.mjs 编排落地。
 */

import { join } from "node:path";

/** 目标市场名（与 .claude-plugin/marketplace.json 的 name 一致）。 */
export const MARKETPLACE_NAME = "cospowers-v3";

/** 市场默认引用（来源里取不到 ref 时兜底）。 */
export const DEFAULT_REF = "v3";

/**
 * 宿主 → 其配置目录下市场克隆的相对根。
 * 实测：csc/claude 在 plugins/marketplaces，codex 在 .tmp/marketplaces。
 */
const MARKETPLACES_SUBDIR = {
  costrict: "plugins/marketplaces",
  claude: "plugins/marketplaces",
  codex: ".tmp/marketplaces",
};

/**
 * 市场克隆目录。
 * @param {"costrict"|"claude"|"codex"} host
 * @param {string} configDir 宿主配置目录（如 ~/.claude）
 * @returns {string}
 */
export function marketplaceCloneDir(host, configDir) {
  return join(configDir, MARKETPLACES_SUBDIR[host] ?? "plugins/marketplaces", MARKETPLACE_NAME);
}

/** 取非空字符串，否则 null。 */
const pickStr = (v) => (typeof v === "string" && v ? v : null);

/** 去掉 TOML 值两侧的引号（' 或 "），其余原样。 */
function unquote(v) {
  const s = String(v).trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

/** 规范化本地目录路径：去掉 Windows `\\?\` 长路径前缀（引号已由 unquote 处理）。 */
function normalizeDirPath(v) {
  return String(v ?? "").replace(/^\\\\\?\\/, "");
}

/**
 * 解析 codex config.toml 的 `[marketplaces."cospowers-v3"]` 段（字段名 source/source_type/ref）。
 * source_type = "local" → `source` 为本地目录路径（dir）；否则 `source` 视为 git url。
 * 简单按行扫描，不引入 TOML 依赖；容忍引号/裸段名两种写法。
 * @param {string} text
 * @returns {{ref: string|null, url: string|null, dir: string|null}}
 */
function readCodexMarketSource(text) {
  const fields = {};
  const header = /^\s*\[marketplaces\."?cospowers-v3"?\]\s*$/;
  let inSection = false;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) {
      inSection = header.test(line);
      continue;
    }
    if (!inSection) continue;
    const m = line.match(/^\s*([A-Za-z_][\w-]*)\s*=\s*(.+?)\s*$/);
    if (m) fields[m[1]] = unquote(m[2]);
  }
  const src = pickStr(fields.source);
  return {
    ref: pickStr(fields.ref) ?? null,
    url: src && fields.source_type !== "local" ? src : null,
    dir: src && fields.source_type === "local" ? normalizeDirPath(src) : null,
  };
}

/**
 * 读市场来源：ref + url + dir（本地目录路径）。解析失败 / 缺字段 → 对应值为 null。
 * costrict/claude：known_marketplaces.json 的 `<market>.source.{ref,url,source,path}`；
 *   source === "directory" → dir = path，否则 dir = null。
 * codex：config.toml 的 `[marketplaces."cospowers-v3"]` 段（字段名 source/source_type/ref）；
 *   source_type === "local" → dir，否则 url。
 * @param {"costrict"|"claude"|"codex"} host
 * @param {string} text
 * @returns {{ref: string|null, url: string|null, dir: string|null}}
 */
export function readMarketSource(host, text) {
  try {
    if (host === "codex") return readCodexMarketSource(text);
    const d = JSON.parse(text);
    const s = d?.[MARKETPLACE_NAME]?.source ?? {};
    const path = pickStr(s.path);
    return {
      ref: pickStr(s.ref),
      url: pickStr(s.url),
      dir: s.source === "directory" && path ? normalizeDirPath(path) : null,
    };
  } catch {
    return { ref: null, url: null, dir: null };
  }
}

/**
 * 判断市场来源协议：`git@…` / `ssh://…` 视为 ssh，其余（含空）视为 https。
 * @param {string|null|undefined} url
 * @returns {"ssh"|"https"}
 */
export function detectProtocol(url) {
  return /^(git@|ssh:\/\/)/.test(String(url ?? "")) ? "ssh" : "https";
}

/**
 * 构造 `git fetch` 参数。
 * https 时禁用 credential helper（`-c credential.helper=`），避免弹凭据框挂住 hook；
 * ssh 走密钥，不加该参数。ref 为空兜底 v3。
 * @param {string} cloneDir
 * @param {string|null|undefined} ref
 * @param {"ssh"|"https"} protocol
 * @returns {string[]}
 */
export function buildFetchArgs(cloneDir, ref, protocol) {
  const creds = protocol === "ssh" ? [] : ["-c", "credential.helper="];
  return ["git", ...creds, "-C", cloneDir, "fetch", "origin", ref || DEFAULT_REF];
}

/**
 * 构造 `git show` 参数：读 FETCH_HEAD 上的市场清单。
 * @param {string} cloneDir
 * @returns {string[]}
 */
export function buildShowArgs(cloneDir) {
  return ["git", "-C", cloneDir, "show", "FETCH_HEAD:.claude-plugin/marketplace.json"];
}

/**
 * 解析市场清单文本 → Map<插件名, 版本>。解析失败 / 缺 plugins → 空 Map。
 * @param {string} text
 * @returns {Map<string, string>}
 */
export function parseMarketSet(text) {
  const out = new Map();
  try {
    const d = JSON.parse(text);
    for (const p of d?.plugins ?? []) if (p?.name) out.set(String(p.name), String(p.version ?? ""));
  } catch {
    /* 解析失败 → 空 */
  }
  return out;
}

/** 内置默认黑名单：与市场清单重复但装不上 / 属独立闭环，默认不装。 */
export const DEFAULT_DISABLED = new Set(["superuedc", "cospowers-tdd-loop", "cosknow"]);

/**
 * 合并黑名单：内置默认 ∪ 用户级 `{"disabled":[…]}`。
 * 语义为并集（用户只能加、不能移除内置默认）；用户文本读不到 / 格式错 → 只内置默认。
 * @param {string|null|undefined} userText
 * @returns {Set<string>}
 */
export function mergeBlacklist(userText) {
  // 【覆盖语义】用户文件为准：只要给了 `disabled` 数组（哪怕空数组），就以它为准 ——
  // 用户因此**可以放开**内置默认（例如删掉 superuedc 就会去装它）。
  // 文件缺失 / 读不到 / 解析失败 / 没有 disabled 数组 → 回退内置默认，
  // 避免"文件坏了/写错"被当成"用户要全装"。
  if (typeof userText !== "string") return new Set(DEFAULT_DISABLED);
  let d;
  try {
    d = JSON.parse(userText);
  } catch {
    return new Set(DEFAULT_DISABLED);
  }
  if (!d || !Array.isArray(d.disabled)) return new Set(DEFAULT_DISABLED);
  const out = new Set();
  for (const n of d.disabled) if (n) out.add(String(n));
  return out;
}
