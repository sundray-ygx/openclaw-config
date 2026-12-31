import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const script = fileURLToPath(new URL("../scripts/paths.mjs", import.meta.url));
// 宿主会话可能绑着特性；这里测的是无上下文时的解析，子进程一律不继承 COSPOWERS_FEATURE
const env = { ...process.env };
delete env.COSPOWERS_FEATURE;
for (const [name, config, expected] of [
  ["default", null, ".cospowers/docs"],
  ["obsolete custom root ignored", '{"paths":{"docsRoot":"artifacts/设计-docs"}}', ".cospowers/docs"],
  ["whitespace", '{"paths":{"docsRoot":"artifacts/设计 docs"}}', ".cospowers/docs"],
  ["malformed", "{", ".cospowers/docs"],
  ["missing value", '{"paths":{}}', ".cospowers/docs"],
  ["invalid traversal", '{"paths":{"docsRoot":"../outside"}}', ".cospowers/docs"],
  ["absolute", '{"paths":{"docsRoot":"/outside"}}', ".cospowers/docs"],
]) {
  test(name + ": CLI resolves roots without writing artifacts", (t) => {
    const root = mkdtempSync(join(tmpdir(), "cospowers-paths-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, ".cospowers"));
    if (config !== null) writeFileSync(join(root, ".cospowers/cospowers.config.json"), config);
    const run = spawnSync(process.execPath, [script, "--project-root", root], { encoding: "utf8", env });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stderr, "");
    assert.deepEqual(JSON.parse(run.stdout), { projectRoot: root, feature: null, docsRoot: join(root, expected) });
    assert.equal(existsSync(join(root, expected)), false);
  });
}
test("nested cwd discovers project; explicit root also works before initialization", (t) => {
  const root = mkdtempSync(join(tmpdir(), "cospowers-paths-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  let run = spawnSync(process.execPath, [script, "--project-root", root], { encoding: "utf8", env });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).docsRoot, join(root, ".cospowers/docs"));
  mkdirSync(join(root, ".cospowers"));
  mkdirSync(join(root, "src/nested"), { recursive: true });
  run = spawnSync(process.execPath, [script], { cwd: join(root, "src/nested"), encoding: "utf8", env });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).projectRoot, root);
});
test("deliverables follow the active feature; --feature none keeps the shared requirement root", (t) => {
  const root = mkdtempSync(join(tmpdir(), "cospowers-paths-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, ".cospowers/alpha"), { recursive: true });
  writeFileSync(join(root, ".cospowers/.active-feature"), "alpha\n");
  let run = spawnSync(process.execPath, [script, "--project-root", root], { encoding: "utf8", env });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), { projectRoot: root, feature: "alpha", docsRoot: join(root, ".cospowers/alpha/docs") });
  run = spawnSync(process.execPath, [script, "--project-root", root, "--feature", "none"], { encoding: "utf8", env });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), { projectRoot: root, feature: null, docsRoot: join(root, ".cospowers/docs") });
  run = spawnSync(process.execPath, [script, "--project-root", root, "-f", "missing"], { encoding: "utf8", env });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /does not exist/);
});
