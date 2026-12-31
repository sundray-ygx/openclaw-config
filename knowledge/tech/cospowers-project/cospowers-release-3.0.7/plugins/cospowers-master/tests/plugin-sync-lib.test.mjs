/**
 * plugin-sync-lib.mjs 纯逻辑单测：市场克隆定位、市场来源读取（json / codex toml）、
 * 协议分派、fetch/show 命令构造、清单解析、黑名单合并。
 * 不触碰真实 git / 家目录，全部注入文本构造。
 */

import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import {
  DEFAULT_DISABLED,
  MARKETPLACE_NAME,
  buildFetchArgs,
  buildShowArgs,
  detectProtocol,
  marketplaceCloneDir,
  mergeBlacklist,
  parseMarketSet,
  readMarketSource,
} from "../hooks/plugin-sync-lib.mjs";

test("marketplaceCloneDir 按宿主给出克隆路径（codex 走 .tmp）", () => {
  assert.equal(marketplaceCloneDir("claude", "C:/u/.claude"), join("C:/u/.claude", "plugins/marketplaces", MARKETPLACE_NAME));
  assert.equal(
    marketplaceCloneDir("costrict", "C:/u/.costrict"),
    join("C:/u/.costrict", "plugins/marketplaces", MARKETPLACE_NAME),
  );
  const codex = marketplaceCloneDir("codex", "C:/u/.codex");
  assert.ok(codex.includes(".tmp"), "codex 应在 .tmp/marketplaces 下");
  assert.equal(codex, join("C:/u/.codex", ".tmp/marketplaces", MARKETPLACE_NAME));
});

test("readMarketSource 从 known_marketplaces.json 读 ref+url", () => {
  const json = JSON.stringify({
    "cospowers-v3": { source: { source: "git", url: "git@h:r.git", ref: "v3" } },
  });
  assert.deepEqual(readMarketSource("costrict", json), { ref: "v3", url: "git@h:r.git", dir: null });
});

test("readMarketSource：缺市场 / 格式错 / 缺字段 → null", () => {
  assert.deepEqual(readMarketSource("claude", "{}"), { ref: null, url: null, dir: null });
  assert.deepEqual(readMarketSource("claude", "not json"), { ref: null, url: null, dir: null });
  assert.deepEqual(readMarketSource("claude", undefined), { ref: null, url: null, dir: null });
  const noRef = JSON.stringify({ "cospowers-v3": { source: { url: "https://h/r.git" } } });
  assert.deepEqual(readMarketSource("claude", noRef), { ref: null, url: "https://h/r.git", dir: null });
});

test("readMarketSource：directory 来源 → dir=path（url/ref 为 null）", () => {
  const json = JSON.stringify({
    "cospowers-v3": { source: { source: "directory", path: "C:/repo/cospowers" } },
  });
  assert.deepEqual(readMarketSource("claude", json), { ref: null, url: null, dir: "C:/repo/cospowers" });
});

test("readMarketSource 从 codex config.toml 的 marketplaces 段读 source/ref（git）", () => {
  const toml = `
[model_providers.primary]
name = "y"

[marketplaces."cospowers-v3"]
source_type = "git"
source = "git@h:r.git"
ref = "v3"

[plugins."cospowers-master@cospowers-v3"]
enabled = true
`;
  assert.deepEqual(readMarketSource("codex", toml), { ref: "v3", url: "git@h:r.git", dir: null });
});

test("readMarketSource codex 本地来源：source_type=local → dir（剥离 \\\\?\\ 前缀）", () => {
  const localPath = "\\\\?\\D:\\Users\\User\\Desktop\\cospowers\\cospowers";
  const toml = `[marketplaces.cospowers-v3]\nsource_type = "local"\nsource = '${localPath}'\n`;
  assert.deepEqual(readMarketSource("codex", toml), {
    ref: null,
    url: null,
    dir: "D:\\Users\\User\\Desktop\\cospowers\\cospowers",
  });
});

test("readMarketSource codex：段缺失 / 无 ref → 对应 null", () => {
  assert.deepEqual(readMarketSource("codex", "[plugins.foo]\nenabled = true\n"), { ref: null, url: null, dir: null });
  const noRef = `[marketplaces."cospowers-v3"]\nsource = 'https://h/r.git'\n`;
  assert.deepEqual(readMarketSource("codex", noRef), { ref: null, url: "https://h/r.git", dir: null });
  assert.deepEqual(readMarketSource("codex", "bad"), { ref: null, url: null, dir: null });
});

test("detectProtocol 区分 ssh/https", () => {
  assert.equal(detectProtocol("git@h:r.git"), "ssh");
  assert.equal(detectProtocol("ssh://h/r.git"), "ssh");
  assert.equal(detectProtocol("https://h/r.git"), "https");
  assert.equal(detectProtocol(null), "https");
  assert.equal(detectProtocol(undefined), "https");
});

test("buildFetchArgs：https 禁用 credential helper；ref 空时兜底 v3", () => {
  const https = buildFetchArgs("/clone", null, "https");
  assert.deepEqual(https.slice(0, 3), ["git", "-c", "credential.helper="]);
  assert.deepEqual(https.slice(3, 5), ["-C", "/clone"]);
  assert.deepEqual(https.slice(5), ["fetch", "origin", "v3"]); // 空 ref → 兜底 v3
  // ssh：不加 credential 参数
  assert.deepEqual(buildFetchArgs("/c", "v3", "ssh").slice(0, 2), ["git", "-C"]);
  assert.deepEqual(buildFetchArgs("/c", "release", "ssh"), ["git", "-C", "/c", "fetch", "origin", "release"]);
});

test("buildShowArgs 读 FETCH_HEAD 的清单", () => {
  assert.ok(buildShowArgs("/clone").join(" ").includes("FETCH_HEAD:.claude-plugin/marketplace.json"));
  assert.deepEqual(buildShowArgs("/clone"), ["git", "-C", "/clone", "show", "FETCH_HEAD:.claude-plugin/marketplace.json"]);
});

test("parseMarketSet 解析 marketplace.json 的 name→version", () => {
  const m = parseMarketSet(
    JSON.stringify({ plugins: [{ name: "a", version: "1.0.0" }, { name: "b", version: "2.0.0" }] }),
  );
  assert.equal(m.get("a"), "1.0.0");
  assert.equal(m.get("b"), "2.0.0");
  assert.equal(parseMarketSet("not json").size, 0);
  assert.equal(parseMarketSet("{}").size, 0); // 缺 plugins → 空
  assert.equal(parseMarketSet(JSON.stringify({ plugins: [] })).size, 0);
});

test("mergeBlacklist 覆盖语义：文件给了 disabled 就以它为准；缺失/坏 → 内置默认", () => {
  assert.ok(DEFAULT_DISABLED.has("superuedc"));
  assert.ok(DEFAULT_DISABLED.has("cospowers-tdd-loop"));
  assert.ok(DEFAULT_DISABLED.has("cosknow"));
  // 覆盖：只保留用户列出的（因此可放开内置默认）
  assert.deepEqual([...mergeBlacklist('{"disabled":["cosknow"]}')], ["cosknow"]);
  // 显式空数组 → 一个都不排除（用户放开全部内置默认）
  assert.deepEqual([...mergeBlacklist('{"disabled":[]}')], []);
  // 缺失 / 解析失败 / 无 disabled 数组 → 内置默认
  assert.deepEqual([...mergeBlacklist("bad json")].sort(), [...DEFAULT_DISABLED].sort());
  assert.deepEqual([...mergeBlacklist(undefined)].sort(), [...DEFAULT_DISABLED].sort());
  assert.deepEqual([...mergeBlacklist('{"x":1}')].sort(), [...DEFAULT_DISABLED].sort());
});
