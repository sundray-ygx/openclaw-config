/**
 * plugin-self-heal.mjs 纯逻辑单测：宿主识别、已装集合（scope 收敛）、差集、版本比较、codex toml 解析，
 * 以及编排入口 selfHeal 的注入（已装集合 / 期望全集）行为。
 * 不跑 cospowers-cli（不装真插件）、不联网（期望全集注入）；scope/结构用构造的 installed_plugins.json 验证。
 */

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import {
  compareVersion,
  detectHost,
  diff,
  ensureBlacklistFile,
  isSemverishVersion,
  parseCodexTomlPlugins,
  parseInstalledJson,
  readInstalledSet,
  resolveMarketExpected,
  resolveScope,
  resolveScopeFor,
  selfHeal,
  userBlacklistFile,
} from "../hooks/plugin-self-heal.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "selfheal-"));
const write = (root, rel, content) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
};

test("detectHost 从插件缓存路径推导宿主", () => {
  assert.equal(detectHost("C:/Users/u/.claude/plugins/cache/cospowers-v3/cospowers-master/3.2.9/hooks"), "claude");
  assert.equal(detectHost("C:/Users/u/.costrict/plugins/cache/cospowers-v3/cospowers-master/3.2.9/hooks"), "costrict");
  assert.equal(detectHost("C:/Users/u/.codex/plugins/cache/cospowers-v3/cospowers-master/3.2.9/hooks"), "codex");
  assert.equal(detectHost("D:/repo/plugins/cospowers-master/hooks"), null); // 非宿主缓存 → 放行
});

test("compareVersion 比较数字段", () => {
  assert.ok(compareVersion("3.2.9", "3.2.9") === 0);
  assert.ok(compareVersion("3.2.9", "3.2.10") < 0);
  assert.ok(compareVersion("3.10.0", "3.9.0") > 0);
  assert.ok(compareVersion("2.5.2", "2.10.0") < 0); // 多段位正确按位比较
});

test("isSemverishVersion：只认标准点分数字版本（哈希等非语义串不算）", () => {
  assert.equal(isSemverishVersion("2.5.3"), true);
  assert.equal(isSemverishVersion("3.2"), true);
  assert.equal(isSemverishVersion("1.2.3.4"), true);
  // 非语义 / 哈希 / 带前缀后缀 → 不可比较
  assert.equal(isSemverishVersion("d4dd360704e4218fe4027bc2babc57238dbd5135"), false);
  assert.equal(isSemverishVersion("v2.5.3"), false);
  assert.equal(isSemverishVersion("2"), false);
  assert.equal(isSemverishVersion("2.5.3-beta"), false);
  assert.equal(isSemverishVersion(""), false);
  assert.equal(isSemverishVersion(undefined), false);
  assert.equal(isSemverishVersion(null), false);
});

test("parseCodexTomlPlugins 解析 [plugins.\"name@market\"]", () => {
  const toml = `
[model_providers.primary]
name = "y"

[plugins."cospowers-master@cospowers-v3"]
enabled = true

[plugins."cosknow@cospowers-v3"]
enabled = true

[plugins."foo"]
enabled = true
`;
  const names = parseCodexTomlPlugins(toml);
  assert.deepEqual([...names].sort(), ["cosknow", "cospowers-master", "foo"]);
});

test("parseInstalledJson 按 scope 收敛", () => {
  const data = {
    plugins: {
      "cospowers-master@cospowers-v3": [{ scope: "user", version: "3.2.9" }],
      "cosknow@cospowers-v3": [{ scope: "user", version: "2.5.2" }],
      // project 级：只对匹配当前项目的会话算已装
      "superuedc@cospowers-v3": [{ scope: "project", projectPath: "D:/proj/a", version: "3.0.2" }],
      "cospowers-tdd-loop@cospowers-v3": [{ scope: "local", projectPath: "D:/proj/b", version: "3.3.9" }],
    },
  };
  // 在 D:/proj/a 打开 → superuedc 算，tdd-loop 不算
  const inA = parseInstalledJson(data, "D:/proj/a");
  assert.ok(inA.has("cospowers-master"));
  assert.ok(inA.has("superuedc"));
  assert.ok(!inA.has("cospowers-tdd-loop"));
  // 在 D:/proj/b 打开 → 反过来
  const inB = parseInstalledJson(data, "D:/proj/b");
  assert.ok(inB.has("cospowers-tdd-loop"));
  assert.ok(!inB.has("superuedc"));
});

test("selfHeal 注入已装集合与期望全集：只补缺（dryRun 不执行安装）", () => {
  const expected = new Map([
    ["a", "1.0.0"],
    ["b", "2.0.0"],
  ]);
  const r = selfHeal("claude", "D:/proj", {
    dryRun: true,
    installedSet: new Set(["a"]),
    resolveExpected: () => ({ ok: true, expected }),
  });
  assert.equal(r.changed, true);
  assert.deepEqual(r.install, ["b"]);
  assert.deepEqual(r.update, []);
  // 全就绪 → 无差异
  const ready = selfHeal("claude", "D:/proj", {
    dryRun: true,
    installedSet: new Set(["a", "b"]),
    resolveExpected: () => ({ ok: true, expected }),
  });
  assert.equal(ready.changed, false);
});

test("selfHeal 取不到市场最新 → fail-open：不装、带提示", () => {
  const r = selfHeal("claude", "D:/proj", {
    installedSet: new Set(),
    resolveExpected: () => ({ ok: false, note: "无法确认市场最新（git fetch 重试 3 次仍失败）：x。可手动执行：git -C \"/c\" fetch origin v3" }),
  });
  assert.equal(r.changed, false);
  assert.equal(r.install.length, 0);
  assert.equal(r.update.length, 0);
  assert.ok(r.note.includes("无法确认市场最新"));
  assert.ok(r.note.includes("可手动执行"));
});

test("readInstalledSet 读真实结构 json（user + scope 收敛）", () => {
  const root = tmp();
  const pluginsRoot = join(root, "plugins");
  try {
    write(pluginsRoot, "installed_plugins.json", {
      plugins: {
        "cospowers-master@cospowers-v3": [{ scope: "user", version: "3.2.9" }],
        "superuedc@cospowers-v3": [{ scope: "project", projectPath: "D:/proj/a", version: "3.0.2" }],
      },
    });
    const set = readInstalledSet("claude", "D:/proj/a", pluginsRoot);
    assert.ok(set.has("cospowers-master"));
    assert.ok(set.has("superuedc"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("diff 三态：只补缺、需更新、全就绪", () => {
  const expected = new Map([
    ["a", "1.0.0"],
    ["b", "2.0.0"],
    ["c", "3.0.0"],
  ]);
  // 已装：a(1.0.0 就绪)、b(旧 1.0.0 需更新)、缺 c → install c、update b
  const installed = new Set(["a", "b"]);
  const versionOf = (name) => ({ a: "1.0.0", b: "1.0.0" }[name] || "");
  const { install, update } = diff(installed, expected, versionOf);
  assert.deepEqual(install, ["c"]);
  assert.deepEqual(update, ["b"]);
  // 全就绪（版本全匹配）→ 空
  const ready = diff(
    new Set(["a", "b", "c"]),
    expected,
    (name) => ({ a: "1.0.0", b: "2.0.0", c: "3.0.0" }[name] || ""),
  );
  assert.deepEqual(ready, { install: [], update: [] });
  // 只补缺：不重装齐全的 a
  const onlyMissing = diff(new Set(["a", "b"]), expected, versionOf);
  assert.deepEqual(onlyMissing.install, ["c"]);
});

test("diff：非标准格式版本（如 git 哈希）不判更新，视为就绪", () => {
  const expected = new Map([
    ["cosknow", "d4dd360704e4218fe4027bc2babc57238dbd5135"], // 市场给的是哈希
    ["master", "3.2.9"],
    ["tdd", "abc123"], // 已装是哈希
  ]);
  // cosknow 已装且两端都非标准 → 不 update；master 版本就绪不 update
  const installed = new Set(["cosknow", "master", "tdd"]);
  const versionOf = (name) =>
    ({ cosknow: "2.5.3", master: "3.2.9", tdd: "d4dd360704e4218fe4027bc2babc57238dbd5135" }[name] || "");
  const { install, update } = diff(installed, expected, versionOf);
  assert.deepEqual(install, []);
  // cosknow 市场是哈希、tdd 已装是哈希 → 都不能比较，不能进 update
  assert.deepEqual(update, []);
});

// ── resolveMarketExpected：按市场来源分派（git / 目录 / 皆无），全部注入、不触碰真实 git 与家目录 ──

const readFrom = (files) => (p) => (p in files ? files[p] : null);

test("resolveMarketExpected 目录市场：直读本地清单、不触发 git、减默认黑名单", () => {
  const configDir = "C:/u/.claude";
  const dir = "C:/repo/cospowers";
  const files = {
    [join(configDir, "plugins", "known_marketplaces.json")]: JSON.stringify({
      "cospowers-v3": { source: { source: "directory", path: dir } },
    }),
    [join(dir, ".claude-plugin", "marketplace.json")]: JSON.stringify({
      plugins: [
        { name: "a", version: "1.0.0" },
        { name: "superuedc", version: "9.9.9" },
      ],
    }),
  };
  let gitCalled = false;
  const r = resolveMarketExpected("claude", {
    configDir,
    readText: readFrom(files),
    fetchMarketText: () => {
      gitCalled = true;
      throw new Error("目录市场不应触发 git");
    },
  });
  assert.equal(gitCalled, false, "目录市场不得调用 git");
  assert.equal(r.ok, true);
  assert.equal(r.expected.get("a"), "1.0.0");
  assert.ok(!r.expected.has("superuedc"), "默认黑名单应排除 superuedc");
});

test("resolveMarketExpected git 市场：走注入的 fetch（url/ref 正确）", () => {
  const configDir = "C:/u/.claude";
  const files = {
    [join(configDir, "plugins", "known_marketplaces.json")]: JSON.stringify({
      "cospowers-v3": { source: { source: "git", url: "https://h/r.git", ref: "v3" } },
    }),
  };
  const calls = [];
  const r = resolveMarketExpected("claude", {
    configDir,
    readText: readFrom(files),
    fetchMarketText: (cloneDir, ref, protocol) => {
      calls.push({ cloneDir, ref, protocol });
      return JSON.stringify({ plugins: [{ name: "b", version: "2.0.0" }] });
    },
  });
  assert.equal(r.ok, true);
  assert.equal(r.expected.get("b"), "2.0.0");
  assert.equal(calls.length, 1, "git 市场应调用一次 fetch");
  assert.equal(calls[0].ref, "v3");
  assert.equal(calls[0].protocol, "https");
});

test("resolveMarketExpected git 市场：本地克隆有清单 → 只读本地、不 fetch", () => {
  const configDir = "C:/u/.claude";
  const cloneDir = join(configDir, "plugins", "marketplaces", "cospowers-v3");
  const files = {
    [join(configDir, "plugins", "known_marketplaces.json")]: JSON.stringify({
      "cospowers-v3": { source: { source: "git", url: "https://h/r.git", ref: "v3" } },
    }),
    [join(cloneDir, ".claude-plugin", "marketplace.json")]: JSON.stringify({
      plugins: [{ name: "localonly", version: "9.9.9" }],
    }),
  };
  let gitCalled = false;
  const r = resolveMarketExpected("claude", {
    configDir,
    readText: readFrom(files),
    fetchMarketText: () => {
      gitCalled = true;
      throw new Error("本地清单可用时不应 fetch");
    },
  });
  assert.equal(r.ok, true);
  assert.equal(r.expected.get("localonly"), "9.9.9");
  assert.equal(gitCalled, false, "本地清单可用时不应触发 git fetch");
});

test("resolveMarketExpected 既无 url 也无目录 → fail-open（不触发 git）", () => {
  const configDir = "C:/u/.claude";
  const files = {
    [join(configDir, "plugins", "known_marketplaces.json")]: JSON.stringify({
      "cospowers-v3": { source: { source: "weird" } },
    }),
  };
  let gitCalled = false;
  const r = resolveMarketExpected("claude", {
    configDir,
    readText: readFrom(files),
    fetchMarketText: () => {
      gitCalled = true;
      throw new Error("不应触发 git");
    },
  });
  assert.equal(r.ok, false);
  assert.ok(r.note.includes("无法确认市场最新"));
  assert.equal(gitCalled, false);
});

test("resolveMarketExpected 目录市场读不到本地清单 → fail-open", () => {
  const configDir = "C:/u/.claude";
  const files = {
    [join(configDir, "plugins", "known_marketplaces.json")]: JSON.stringify({
      "cospowers-v3": { source: { source: "directory", path: "C:/repo/gone" } },
    }),
  };
  const r = resolveMarketExpected("claude", { configDir, readText: readFrom(files) });
  assert.equal(r.ok, false);
  assert.ok(r.note.includes("读不到本地市场清单"));
});

// ── 用户级黑名单：路径 + 首次自动创建（注入 FS，不触碰真实家目录） ──

test("userBlacklistFile 指向 ~/.cospowers/plugins-disabled.json", () => {
  assert.equal(userBlacklistFile(), join(homedir(), ".cospowers", "plugins-disabled.json"));
});

test("ensureBlacklistFile：文件不存在 → 创建合法 JSON 模板（disabled 带内置默认）", () => {
  const store = new Map();
  const mkdirs = [];
  const io = {
    exists: (p) => store.has(p),
    mkdir: (p) => mkdirs.push(p),
    write: (p, s) => store.set(p, s),
  };
  assert.equal(ensureBlacklistFile(io), true);
  const file = userBlacklistFile();
  assert.deepEqual(mkdirs, [dirname(file)], "应创建父目录");
  const parsed = JSON.parse(store.get(file)); // 必须能被严格 JSON.parse 解析
  assert.deepEqual(parsed.disabled, ["superuedc", "cospowers-tdd-loop", "cosknow"]);
  assert.equal(typeof parsed._comment, "string");
});

test("ensureBlacklistFile：已存在文件缺内置默认项 → 补齐但不删用户自定义", () => {
  const file = userBlacklistFile();
  const store = new Map([
    [file, JSON.stringify({ _comment: "用户自写说明", disabled: ["superuedc"] })],
  ]);
  const io = {
    exists: (p) => store.has(p),
    read: (p) => store.get(p),
    mkdir: () => {},
    write: (p, s) => store.set(p, s),
  };
  assert.equal(ensureBlacklistFile(io), false, "非新建 → false");
  const parsed = JSON.parse(store.get(file));
  // 补齐了 tdd-loop + cosknow，且保留了用户已有的 superuedc 与 _comment
  assert.deepEqual(parsed.disabled, ["superuedc", "cospowers-tdd-loop", "cosknow"]);
  assert.equal(parsed._comment, "用户自写说明");
});

test("ensureBlacklistFile：已存在文件已含全部内置默认 → 幂等不写回", () => {
  const file = userBlacklistFile();
  const orig = JSON.stringify({
    disabled: ["superuedc", "cospowers-tdd-loop", "cosknow", "user-extra"],
  });
  const store = new Map([[file, orig]]);
  let writes = 0;
  const io = {
    exists: (p) => store.has(p),
    read: (p) => store.get(p),
    mkdir: () => {},
    write: () => {
      writes++;
    },
  };
  assert.equal(ensureBlacklistFile(io), false);
  assert.equal(writes, 0, "已齐则幂等不写");
  assert.equal(store.get(file), orig, "文件内容保持不变");
});

test("ensureBlacklistFile：已存在文件损坏/缺 disabled 数组 → 不碰（fail-open）", () => {
  const file = userBlacklistFile();
  // 结构不符（缺 disabled 数组）
  const badStruct = new Map([[file, '{"_comment":"坏了"}']]);
  let writesBad = 0;
  let r1 = ensureBlacklistFile({
    exists: (p) => badStruct.has(p),
    read: (p) => badStruct.get(p),
    mkdir: () => {},
    write: () => {
      writesBad++;
    },
  });
  assert.equal(r1, false);
  assert.equal(writesBad, 0, "结构不符不得写回");
  // 非法 JSON
  const badJson = new Map([[file, "not-json{"]]);
  let writesJson = 0;
  let r2 = ensureBlacklistFile({
    exists: (p) => badJson.has(p),
    read: (p) => badJson.get(p),
    mkdir: () => {},
    write: () => {
      writesJson++;
    },
  });
  assert.equal(r2, false);
  assert.equal(writesJson, 0, "非法 JSON 不得写回");
});

test("ensureBlacklistFile：写失败不抛出（失败返回 false）", () => {
  const io = {
    exists: () => false,
    mkdir: () => {},
    write: () => {
      throw new Error("disk full");
    },
  };
  assert.equal(ensureBlacklistFile(io), false);
});

test("resolveScope：参照 cospowers-master 的记录推断新增 scope", () => {
  const cases = [
    [{ "cospowers-master@cospowers-v3": [{ scope: "user" }] }, "user"],
    [
      { "cospowers-master@cospowers-v3": [{ scope: "project", projectPath: "P1" }, { scope: "project", projectPath: "P2" }] },
      "project",
    ],
    [{ "cospowers-master@cospowers-v3": [{ scope: "project", projectPath: "P" }] }, "project"],
    [{ "cospowers-master@cospowers-v3": [{ scope: "local", projectPath: "P" }] }, "local"],
    // 多条记录：优先 user
    [{ "cospowers-master@cospowers-v3": [{ scope: "project" }, { scope: "user" }] }, "user"],
    // 只认 master：别家的 project 记录不参与
    [{ "other@m": [{ scope: "project", projectPath: "X" }] }, "user"],
    [{}, "user"],
  ];
  for (const [plugins, want] of cases) {
    const root = tmp();
    const pluginsRoot = join(root, "plugins");
    try {
      write(pluginsRoot, "installed_plugins.json", { plugins });
      assert.equal(resolveScope("claude", pluginsRoot), want, JSON.stringify(plugins));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
  assert.equal(resolveScope("codex", undefined), "user"); // codex 恒 user
});

test("resolveScopeFor：沿用该插件自己原来的 scope；查不到回退新增口径", () => {
  const root = tmp();
  const pluginsRoot = join(root, "plugins");
  try {
    write(pluginsRoot, "installed_plugins.json", {
      plugins: {
        "cospowers-master@cospowers-v3": [{ scope: "project", projectPath: "P" }],
        "cospowers-decompose@cospowers-v3": [{ scope: "user" }],
        "cospowers-other@cospowers-v3": [{ scope: "local", projectPath: "P" }],
      },
    });
    assert.equal(resolveScopeFor("claude", "cospowers-decompose", pluginsRoot), "user");
    assert.equal(resolveScopeFor("claude", "cospowers-other", pluginsRoot), "local");
    assert.equal(resolveScopeFor("claude", "cospowers-master", pluginsRoot), "project");
    // 查不到该插件 → 回退新增口径（master = project）
    assert.equal(resolveScopeFor("claude", "cospowers-unknown", pluginsRoot), "project");
    // codex 恒 user
    assert.equal(resolveScopeFor("codex", "cospowers-master", pluginsRoot), "user");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
