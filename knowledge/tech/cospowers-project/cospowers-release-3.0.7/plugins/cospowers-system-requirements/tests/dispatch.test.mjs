import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const PLUGIN_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (path) => readFileSync(join(PLUGIN_ROOT, path), "utf8");

// 0920-83876：第 5 轮起 Reviewer 全部 run_in_background=true，主线程 sleep 轮询、三个实例被杀。
// 派发前台是文本纪律，这里锁住文本；机制拦截（hook）在后续版本。
test("entry skill dispatches every agent in the foreground and never tolerates background instances", () => {
  const skill = read("skills/cos-system-requirement/SKILL.md");
  assert.match(skill, /`run_in_background=false` 为必填参数，不得省略/);
  for (const role of ["knowledge-search", "Explore", "plan", "Writer", "Integrator", "evaluator"]) {
    assert.match(skill, new RegExp(`${role}[^\\n]*run_in_background=false`), `${role} 派发必须显式前台`);
  }
  assert.match(skill, /异步启动、后台恢复[^\n]*一律视为该实例失败/);
  assert.match(skill, /不用 `SendMessage` 续跑、不用 `TaskStop` 后继续等待、不用 `sleep`/);
  assert.match(skill, /调度方自己不得写入或改写任何评审文件/);
  assert.doesNotMatch(skill, /工具返回任务仍在后台运行时，沿用原 Agent 等待结果/);
  assert.match(skill, /review-gate\.mjs/);
  assert.match(skill, /extend --by user/);
});

test("verify protocol routes by review-gate and no longer waits for background reviewers", () => {
  const verify = read("skills/cos-system-requirement/references/verify-protocol.md");
  assert.match(verify, /每次调用显式传 `run_in_background=false`（必填，不得省略）/);
  assert.match(verify, /review-gate\.mjs" <runRoot> <round>/);
  assert.match(verify, /gate 为 `finalize`：必须执行 Finalize/);
  assert.match(verify, /`incomplete`[^\n]*重派\*\*同一分片\*\*/);
  assert.match(verify, /extend --by user/);
  assert.doesNotMatch(verify, /尚未完成的任务按入口调度规则等待或继续/);
  assert.doesNotMatch(verify, /也不由脚本解析/);
  assert.doesNotMatch(verify, /只使用 Reviewer 返回的紧凑摘要/);
  const execute = read("skills/cos-system-requirement/references/execute-protocol.md");
  assert.doesNotMatch(execute, /也不增加 Markdown 解析脚本/);
  assert.match(execute, /路由由 `review-gate\.mjs` 从评审文件计算/);
});

test("evaluator skill carries the review file contract and the write-as-you-go rule", () => {
  const evaluator = read("skills/system-requirement-evaluator/SKILL.md");
  assert.match(evaluator, /### 评审文件契约/);
  assert.match(evaluator, /\| Finding ID \| Rule ID \| Severity \| Route \| Affected Files \| Description \|/);
  assert.match(evaluator, /ISSUE-G-001/);
  assert.match(evaluator, /每核查完 4 条规则/);
  assert.match(evaluator, /不再用 grep 反复"确认"同一事实/);
  assert.match(evaluator, /resumeFrom=true/);
  assert.doesNotMatch(evaluator, /并确定 `nextAction`/);
  const agent = read("agents/evaluator.md");
  assert.match(agent, /^background: false$/m);
  assert.match(agent, /每核查完 4 条规则就写一次文件/);
});
