import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

// 仓库级自测覆盖各插件独立发布的解析器，不属于 Master 的运行依赖。
const pluginsRoot = fileURLToPath(new URL("../../", import.meta.url));
const plugins = ["decompose", "draft-solution", "feature-design", "master", "micro-design",
  "module-design", "overall-design", "qianliu-ipd", "system-requirements", "tdd-loop"];
const cases = [
  ["内部空格", "design docs", ".cospowers/docs"],
  ["首空格", " docs", ".cospowers/docs"],
  ["尾空格", "docs ", ".cospowers/docs"],
  ["制表符", "design\tdocs", ".cospowers/docs"],
  ["换行", "design\ndocs", ".cospowers/docs"],
  ["回车", "design\rdocs", ".cospowers/docs"],
  ["全角空格", "design\u3000docs", ".cospowers/docs"],
  ["旧中文目录", "artifacts/设计-docs", ".cospowers/docs"],
];

for (const plugin of plugins) {
  test(`${plugin}: 旧 docsRoot 配置无论合法或非法均不影响固定根`, (t) => {
    // 项目根自身可以包含空格。
    const root = mkdtempSync(join(tmpdir(), "cos paths-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, ".cospowers"));
    const script = join(pluginsRoot, `cospowers-${plugin}`, "scripts", plugin === "tdd-loop" ? "tdd_paths.js" : "paths.mjs");
    for (const [label, value, expected] of cases) {
      writeFileSync(join(root, ".cospowers/cospowers.config.json"), JSON.stringify({ paths: { docsRoot: value } }));
      const result = spawnSync(process.execPath, [script, "--project-root", root], { encoding: "utf8" });
      assert.equal(result.status, 0, `${label}: ${result.stderr}`);
      assert.equal(result.stderr, "", label);
      const output = JSON.parse(result.stdout);
      assert.equal(output.docsRoot, join(root, expected), label);
      assert.equal(existsSync(output.docsRoot), false, "解析不创建产物目录");
    }
  });
}
