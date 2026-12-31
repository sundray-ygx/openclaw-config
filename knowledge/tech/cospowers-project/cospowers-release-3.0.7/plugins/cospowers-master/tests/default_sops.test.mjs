/**
 * 插件自带的默认 stage-config（没有 IPD 下发时由自举写出）：
 * 每条 SOP 用到的阶段都要在 stages 里有定义；micro-slim 能立项并一路派到 cos-tdd-slim。
 * sync-template.test.mjs 的夹具走假 IPD 下发的配置，覆盖不到这份默认值。
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const PLUGIN_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PILOT = join(PLUGIN_ROOT, "scripts", "pilot.mjs");
const STAGE_STATE = join(PLUGIN_ROOT, "scripts", "stage_state.mjs");

function project() {
  const dir = mkdtempSync(join(tmpdir(), "cos-default-sops-"));
  spawnSync("git", ["init", "-q"], { cwd: dir });
  // 不给 IPD 凭据、代理指向没人监听的端口：自举只能用插件种子
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT,
    IPD_TOKEN_PATH: join(dir, "no-token"), http_proxy: "http://127.0.0.1:9", HTTP_PROXY: "http://127.0.0.1:9" };
  const node = (script, args) => spawnSync(process.execPath, [script, ...args], { cwd: dir, env, encoding: "utf8" });
  return { dir, pilot: (args) => node(PILOT, [...args, '--feature', 'none']), stage: (args) => node(STAGE_STATE, [...args, '--feature', 'none']) };
}

test("默认 stage-config：每条 SOP 的每个阶段都在 stages 里有 entrySkill", () => {
  const p = project();
  try {
    const r = p.pilot(["给订单接口加过滤参数", "-sop", "micro"]);
    assert.equal(r.status, 0, r.stderr);
    const config = JSON.parse(readFileSync(join(p.dir, ".cospowers", "stage-config.json"), "utf8"));
    for (const sop of config.sops) {
      for (const id of sop.stages) {
        assert.ok(config.stages[id] && config.stages[id].entrySkill, `SOP ${sop.id} 的阶段 ${id} 没有定义`);
      }
    }
  } finally { rmSync(p.dir, { recursive: true, force: true }); }
});

test("micro-slim：微型设计 → 计划 → 轻量编码，不经编码初始化，最后一步派 cos-tdd-slim", () => {
  const p = project();
  try {
    const r = p.pilot(["给订单接口加过滤参数", "-sop", "micro-slim"]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /已立项/);
    assert.match(r.stdout, /入口 Skill：`cos-micro-design`/);
    const state = JSON.parse(readFileSync(join(p.dir, ".cospowers", "stage-state.json"), "utf8"));
    assert.equal(state.sopId, "micro-slim");
    assert.deepEqual(Object.keys(state.stages), ["micro-design", "task-decompose", "tdd-slim"]);
    assert.equal(state.stages["tdd-slim"].entrySkill, "cos-tdd-slim");
    for (const id of ["micro-design", "task-decompose"]) {
      assert.equal(p.stage(["start", id]).status, 0);
      assert.equal(p.stage(["done", id]).status, 0);
    }
    const next = p.pilot([]);
    assert.equal(next.status, 0, next.stderr);
    assert.match(next.stdout, /当前阶段：`tdd-slim`（轻量编码）/);
    assert.match(next.stdout, /入口 Skill：`cos-tdd-slim`/);
  } finally { rmSync(p.dir, { recursive: true, force: true }); }
});
