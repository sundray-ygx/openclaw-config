#!/usr/bin/env node

/**
 * 图片解析能力探测（用户零配置）。
 *
 * 按固定优先级自动判定当前环境能用哪一档图片解析能力，供 evidence 叶子 Agent
 * 决定「如何读图」而非「要不要读图」：
 *
 *   1. host-vision   宿主模型自身支持图片输入（多模态）→ 直接 Read 图片
 *   2. skill-helper  当前已安装的 skill 中存在图片解析能力（如 pic-to-code）→ 委托该 skill
 *   3. unavailable   都没有 → 图片仅留档（image_type=unreadable），不处理
 *
 * 全部依据运行时已有信号自动判定，不要求用户配置任何东西，不读图、不联网。
 * 判定不确定时一律保守回落到下一档（宁可降级留档，也不臆测能力）。
 *
 * 退出码：始终 0（探测非门禁）。结果以 JSON 打印到 stdout。
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

// ── 宿主模型视觉能力 ─────────────────────────────────────────

/** 宿主 CLI 可能注入模型名的环境变量，按优先级排列。 */
const MODEL_ENV_KEYS = [
  "COSPOWERS_MODEL",
  "ANTHROPIC_MODEL",
  "CLAUDE_MODEL",
  "OPENAI_MODEL",
  "MODEL",
];

/** 已知的多模态模型标识（小写子串匹配）。 */
const VISION_MODEL_MARKERS = [
  "claude",
  "gpt-4",
  "gpt-5",
  "gemini",
  "qwen-vl",
  "qwen2-vl",
  "qwen2.5-vl",
  "glm-4v",
  "glm-4.5v",
  "vision",
  "-vl",
];

/** 明确的非多模态模型标识（命中即判定无视觉，避免 GLM 等同时误命中 "-vl"）。 */
const NON_VISION_MODEL_MARKERS = ["glm-4", "glm-5", "glm-4.5", "glm-4.6"];

// ── 已安装 skill 的图片解析能力 ──────────────────────────────

/**
 * 已知具备「读图 / 图片理解」能力的 skill 名，按适用优先级排列（大小写不敏感）。
 * pic-to-code 做通用图片需求理解与真实读图，最对口 TD 截图解析；
 * pic-audit 仅做 UI 保真度对比，作为次选。
 */
const KNOWN_IMAGE_SKILLS = ["pic-to-code", "pic-audit"];

/** skill 名兜底匹配：命中任一关键字即视为候选图片解析 skill。 */
const IMAGE_SKILL_NAME_RE = /(pic|image|img|ocr|screenshot|vision)/i;

/** 已安装插件清单的可能位置（按优先级）。 */
function installedPluginManifestCandidates() {
  const home = homedir();
  return [
    join(home, ".costrict", "plugins", "installed_plugins.json"),
    join(home, ".claude", "plugins", "installed_plugins.json"),
  ];
}

function readJsonSafe(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/**
 * 扫描已安装插件，找出具备图片解析能力的 skill。
 * 只读清单 + 目录名，不解析 skill 内容、不执行 skill。
 */
function detectImageSkills() {
  const manifestFile = installedPluginManifestCandidates().find((f) => existsSync(f));
  if (!manifestFile) {
    return { available: false, found: [], source: "manifest-not-found", manifestFile: "" };
  }
  const manifest = readJsonSafe(manifestFile);
  const plugins = manifest && typeof manifest === "object" && manifest.plugins ? manifest.plugins : null;
  if (!plugins) {
    return { available: false, found: [], source: "manifest-unreadable", manifestFile };
  }

  const found = [];
  const seen = new Set();
  for (const [pluginName, installs] of Object.entries(plugins)) {
    if (!Array.isArray(installs)) continue;
    for (const inst of installs) {
      const installPath = inst && typeof inst.installPath === "string" ? inst.installPath : "";
      if (!installPath) continue;
      const skillsDir = join(installPath, "skills");
      if (!existsSync(skillsDir)) continue;
      let entries;
      try {
        entries = readdirSync(skillsDir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (!e.isDirectory()) continue;
        const name = e.name;
        if (seen.has(name)) continue;
        const known = KNOWN_IMAGE_SKILLS.includes(name.toLowerCase());
        const fuzzy = IMAGE_SKILL_NAME_RE.test(name);
        if (!known && !fuzzy) continue;
        seen.add(name);
        found.push({
          skill: name,
          plugin: pluginName,
          ref: `${pluginName.split("@")[0]}:${name}`,
          match: known ? "known" : "name-hint",
        });
      }
    }
  }

  // 按 KNOWN_IMAGE_SKILLS 的适用优先级排序，最对口的排最前
  const rank = (name) => {
    const i = KNOWN_IMAGE_SKILLS.indexOf(name.toLowerCase());
    return i === -1 ? KNOWN_IMAGE_SKILLS.length : i;
  };
  const strong = found
    .filter((f) => f.match === "known")
    .sort((a, b) => rank(a.skill) - rank(b.skill));
  return {
    available: strong.length > 0,
    found,
    strong,
    source: "installed-plugins-manifest",
    manifestFile,
  };
}

// ── 判定 ────────────────────────────────────────────────────

function firstEnv(keys) {
  for (const key of keys) {
    const raw = process.env[key];
    if (typeof raw === "string" && raw.trim()) return { key, value: raw.trim() };
  }
  return null;
}

function detectHostVision() {
  const found = firstEnv(MODEL_ENV_KEYS);
  if (!found) return { supported: false, basis: "no-model-signal", model: "" };
  const model = found.value.toLowerCase();
  const nonVision = NON_VISION_MODEL_MARKERS.find((m) => model.includes(m));
  if (nonVision) return { supported: false, basis: `model-name-non-vision:${nonVision}`, model: found.value };
  const hit = VISION_MODEL_MARKERS.find((m) => model.includes(m));
  return hit
    ? { supported: true, basis: `${found.key}=model-name-vision:${hit}`, model: found.value }
    : { supported: false, basis: `model-name-unmatched:${found.value}`, model: found.value };
}

function decide() {
  const hostVision = detectHostVision();
  const imageSkills = detectImageSkills();

  if (hostVision.supported) {
    return {
      tier: "host-vision",
      action: "宿主模型直接读取图片（Read 图片路径 / 原生视觉输入），按提取契约产出结构化证据",
      hostVision,
      imageSkills,
      guidance: "解析后仍须遵守「不编造 / 保留原文 / 限制透明」三条提取契约。",
    };
  }
  if (imageSkills.available) {
    const primary = imageSkills.strong[0];
    return {
      tier: "skill-helper",
      action: `逐个实际调用候选图片解析 skill（按 imageSkills 的 ref 顺序，从 ${primary.ref} 开始）读取图片，再按提取契约产出结构化证据`,
      hostVision,
      imageSkills,
      guidance:
        "候选 ref 仅证明磁盘上存在该 skill，不保证可被 Skill 工具直接调用；" +
        "必须实际调用验证，返回 Unknown skill/报错/超时即视为该 ref 不可用并尝试下一个，" +
        "全部不可用则降级 unavailable（留档 + 记 limitations + 不阻塞），不得反复重试同一 ref 或误判为图片损坏。" +
        "被委托 skill 的输入接口以该 skill 自身文档为准；解析结果仍须遵守三条提取契约。",
    };
  }
  return {
    tier: "unavailable",
    action: "模型无视觉能力且未发现图片解析 skill：图片仅留档（image_type=unreadable），不处理，不阻塞主流程",
    hostVision,
    imageSkills,
    guidance: "不得编造图中内容；在 limitations 如实记录「无可用解析能力」。",
  };
}

function invokedDirectly() {
  try {
    const entry = process.argv[1] || "";
    if (!isAbsolute(entry)) return false;
    return import.meta.url === new URL(`file://${entry.replace(/\\/g, "/")}`).href;
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  process.stdout.write(`${JSON.stringify(decide(), null, 2)}\n`);
}