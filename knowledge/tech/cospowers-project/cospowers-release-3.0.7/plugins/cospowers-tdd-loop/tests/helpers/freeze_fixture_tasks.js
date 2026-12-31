'use strict';

const fs = require('fs');
const path = require('path');

const FIXTURE_TASKS = path.join(__dirname, '..', 'fixtures', 'tasks.json');

// 模拟 cos-tdd-init 写冻结副本：上游 tasks 原样 + 顶层 testScopes（design §2）。
// fixture 三个 task 都没有 writeScope / testRequirements → 全部 none；测试可用 overrides
// 按 task id 覆盖档位（如 { 'TASK-002': { kind: 'project', testPaths: [...] } }）。
function freezeFixtureTasks({ checker = 'unit-tests-example', checkers = null, runner = 'node-other', overrides = {}, document = null } = {}) {
  const upstream = document || JSON.parse(fs.readFileSync(FIXTURE_TASKS, 'utf8'));
  const tasks = {};
  for (const task of upstream.tasks) {
    tasks[task.id] = overrides[task.id] || { kind: 'none', reason: 'no testRequirements and no test path in writeScope' };
  }
  return { ...upstream, testScopes: { runner, checker, ...(checkers ? { checkers } : {}), tasks } };
}

module.exports = { freezeFixtureTasks, FIXTURE_TASKS };
