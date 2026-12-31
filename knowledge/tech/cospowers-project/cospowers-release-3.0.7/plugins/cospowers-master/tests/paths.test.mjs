import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const script = fileURLToPath(new URL("../scripts/paths.mjs", import.meta.url));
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
    const run = spawnSync(process.execPath, [script, "--project-root", root], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stderr, "");
    assert.deepEqual(JSON.parse(run.stdout), { projectRoot: root, docsRoot: join(root, expected), feature: null });
    assert.equal(existsSync(join(root, expected)), false);
  });
}
test("nested cwd discovers project; explicit root also works before initialization", (t) => {
  const root = mkdtempSync(join(tmpdir(), "cospowers-paths-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  let run = spawnSync(process.execPath, [script, "--project-root", root], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).docsRoot, join(root, ".cospowers/docs"));
  mkdirSync(join(root, ".cospowers"));
  mkdirSync(join(root, "src/nested"), { recursive: true });
  run = spawnSync(process.execPath, [script], { cwd: join(root, "src/nested"), encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).projectRoot, root);
});
