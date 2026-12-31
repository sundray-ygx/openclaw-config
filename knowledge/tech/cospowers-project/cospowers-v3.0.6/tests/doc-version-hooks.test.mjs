/**
 * doc-version hook 的仓库级契约测试。
 *
 * 注册模型：**仅 cospowers-master 持有盖印 hook**（其余插件零残留）；归属与版本由各阶段插件
 * 清单里的 `stageRoot` 声明驱动（实现里无阶段名硬编码），声明必须与该插件 paths 模块的
 * 权威阶段目录一致（改名/漏声明立即转红）。改这些约定时同步改本文件。
 *
 * 行为断言见 plugins/cospowers-master/tests/doc_version_hook.test.mjs（唯一实现，一份套件全覆盖）。
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import test from "node:test";

const REPO_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SCRIPT_REL = "hooks/stamp-doc-version.mjs";
const MATCHER = "Write|Edit|Bash|apply_patch";
const HOLDER = "cospowers-master";

const STAGE_PLUGINS = [
  "cospowers-draft-solution",
  "cospowers-system-requirements",
  "cospowers-overall-design",
  "cospowers-feature-design",
  "cospowers-module-design",
  "cospowers-micro-design",
  "cospowers-decompose",
  "cospowers-tdd-loop",
];

const read = (path) => readFileSync(path, "utf8");
const pluginPath = (plugin, ...segments) => join(REPO_ROOT, "plugins", plugin, ...segments);

test("仅 cospowers-master 带盖印 hook 三件套，事件与 matcher 符合规格", () => {
  for (const file of [SCRIPT_REL, "hooks/hooks.json", "hooks/codex-hooks.json"]) {
    assert.ok(existsSync(pluginPath(HOLDER, file)), `${HOLDER}/${file} 缺失`);
  }
  for (const [host, config, variable] of [
    ["cc", JSON.parse(read(pluginPath(HOLDER, "hooks/hooks.json"))), "CLAUDE_PLUGIN_ROOT"],
    ["codex", JSON.parse(read(pluginPath(HOLDER, "hooks/codex-hooks.json"))), "PLUGIN_ROOT"],
  ]) {
    const command = `node "\${${variable}}/hooks/stamp-doc-version.mjs"`;
    assert.equal(config.hooks.PostToolUse?.[0]?.matcher, MATCHER, `${host} PostToolUse matcher 不符`);
    assert.equal(config.hooks.PostToolUse[0].hooks[0].command, command, `${host} PostToolUse 命令不符`);
    assert.equal(config.hooks.Stop?.[0]?.hooks?.[0]?.command, command, `${host} Stop 命令不符`);
    assert.equal(config.hooks.Stop[0].hooks[0].timeout, 10, `${host} Stop 应有超时`);
    assert.equal(config.hooks.PostToolUse[0].hooks[0].timeout, 10, `${host} PostToolUse 应有超时`);
  }
  // master 原有的 SessionStart 模板同步必须保留（合并不等于覆盖）
  assert.ok(
    JSON.parse(read(pluginPath(HOLDER, "hooks/hooks.json"))).hooks.SessionStart?.length > 0,
    "master 的 SessionStart（sync-template）不得被盖印 hook 挤掉",
  );
});

test("master SessionStart 含插件自愈且模板同步保留；codex 清单同样挂自愈", async () => {
  const cc = JSON.parse(read(pluginPath(HOLDER, "hooks/hooks.json")));
  const codex = JSON.parse(read(pluginPath(HOLDER, "hooks/codex-hooks.json")));
  const ccSelfHeal = `node "\${CLAUDE_PLUGIN_ROOT}/hooks/plugin-self-heal.mjs"`;
  const ccSync = `node "\${CLAUDE_PLUGIN_ROOT}/hooks/sync-template.mjs"`;
  const codexSelfHeal = `node "\${PLUGIN_ROOT}/hooks/plugin-self-heal.mjs"`;

  // claude/csc 的 SessionStart 同时含 sync-template 与 plugin-self-heal
  const ccCmds = cc.hooks.SessionStart.map((e) => e.hooks[0].command);
  assert.ok(ccCmds.includes(ccSync), "hooks.json SessionStart 应保留 sync-template");
  assert.ok(ccCmds.includes(ccSelfHeal), "hooks.json SessionStart 应含 plugin-self-heal");
  assert.equal(new Set(ccCmds).size, ccCmds.length, "SessionStart 命令不应重复");

  // codex 的 codex-hooks.json 应含 plugin-self-heal
  const codexCmds = codex.hooks.SessionStart.map((e) => e.hooks[0].command);
  assert.ok(codexCmds.includes(codexSelfHeal), "codex-hooks.json SessionStart 应含 plugin-self-heal");

  // 两处 hook 命令指向的脚本都存在
  for (const script of ["plugin-self-heal.mjs", "sync-template.mjs"]) {
    assert.ok(existsSync(pluginPath(HOLDER, "hooks", script)), `hooks/${script} 缺失`);
  }
});

test("自愈脚本语法有效，且不再依赖 expected-plugins.json（全集改为运行时取自市场清单）", () => {
  // 期望全集改为运行时从市场清单派生（git fetch + marketplace.json），静态清单已删除。
  assert.ok(
    !existsSync(pluginPath(HOLDER, "hooks", "expected-plugins.json")),
    "expected-plugins.json 应已删除（全集改为市场清单）",
  );
  const source = read(pluginPath(HOLDER, "hooks", "plugin-self-heal.mjs"));
  assert.ok(
    !source.includes("expected-plugins.json") && !source.includes("readExpectedSet"),
    "plugin-self-heal.mjs 不应再引用 expected-plugins.json / readExpectedSet",
  );
  // 市场清单仍应含插件名与版本（运行时据此构造期望全集，不再与静态清单比对）
  const market = JSON.parse(read(join(REPO_ROOT, ".claude-plugin", "marketplace.json")));
  assert.ok((market.plugins || []).length > 0, "marketplace.json 应有插件");
  for (const p of market.plugins || []) assert.ok(p?.name && p.version, `市场清单 ${p?.name} 缺名称或版本`);
  // 脚本语法有效
  execFileSync(process.execPath, ["--check", pluginPath(HOLDER, "hooks", "plugin-self-heal.mjs")]);
});

test("阶段插件零残留：不携带 hooks 目录、清单无 hooks 字段", () => {
  for (const plugin of STAGE_PLUGINS) {
    assert.ok(!existsSync(pluginPath(plugin, "hooks")), `${plugin} 不应再有 hooks/ 目录`);
    const codex = JSON.parse(read(pluginPath(plugin, ".codex-plugin", "plugin.json")));
    assert.equal(codex.hooks, undefined, `${plugin} 的 codex 清单不应声明 hooks`);
  }
});

test("实现里的阶段映射表与各插件 paths.mjs 的权威阶段目录一致", async (t) => {
  const source = read(pluginPath(HOLDER, SCRIPT_REL));
  const block = source.match(/const STAGES = \[([\s\S]*?)\];/);
  assert.ok(block, "实现里应有 STAGES 映射表");
  const table = new Map([...block[1].matchAll(/\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\]/g)].map((m) => [m[1], m[2]]));
  const project = mkdtempSync(join(tmpdir(), "docver-contract-"));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  const require_ = createRequire(import.meta.url);
  for (const plugin of STAGE_PLUGINS) {
    // 7 个插件是 ESM 的 scripts/paths.mjs；tdd-loop 是 CJS 的 scripts/tdd_paths.js（同样导出 stageRootFor）。
    const esm = pluginPath(plugin, "scripts", "paths.mjs");
    const paths = existsSync(esm)
      ? await import(new URL(`../plugins/${plugin}/scripts/paths.mjs`, import.meta.url).href)
      : require_(pluginPath(plugin, "scripts", "tdd_paths.js"));
    const stageDir = basename(paths.stageRootFor(project));
    assert.equal(table.get(stageDir), plugin, `${plugin} 的权威阶段目录 ${stageDir} 未（或错误地）登记在实现映射表里`);
  }
  assert.equal(table.size, STAGE_PLUGINS.length, "映射表条目数应与插件数一致");
});

test("master 的 codex 清单声明 hooks 指向存在的脚本；阶段插件实现已收敛为零份", () => {
  const codex = JSON.parse(read(pluginPath(HOLDER, ".codex-plugin", "plugin.json")));
  assert.equal(codex.hooks, "./hooks/codex-hooks.json", "master 的 codex 清单缺少 hooks 声明");
  for (const plugin of STAGE_PLUGINS) {
    assert.ok(!existsSync(pluginPath(plugin, SCRIPT_REL)), `${plugin} 不应再保留盖印脚本副本`);
  }
});

test("实现语法有效", () => {
  execFileSync(process.execPath, ["--check", pluginPath(HOLDER, SCRIPT_REL)]);
});
