#!/usr/bin/env node
'use strict';
// unit-tests：跑项目声明的测试命令（request.tests.run，来自 tdd-slim.json 的 tests 契约），退出码定 pass。
// 框架不认识任何语言、不解析任何工具的输出：证据就是输出尾部 + 完整日志路径，coder 自己会读。
// 产线想给 coder 逐条用例，让命令把 CTRF 写到 tests.report 指的文件，这里原样装进 report。
// 输入：request.json 路径。输出：request.reportPath。

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { writeJson, readJson, exists, TESTS_EXAMPLE } = require('../scripts/lib');

const TAIL_LINES = 60;

function report(request, started, { pass, summary, tests }) {
  const count = (s) => tests.filter((t) => t.status === s).length;
  return {
    step: request.step || 'unit-tests', pass, durationMs: Date.now() - started, summary,
    ctrf: { results: { tool: { name: 'tdd-slim-unit-tests' },
      summary: { tests: tests.length, passed: count('passed'), failed: count('failed'), pending: 0, skipped: count('skipped'), other: count('other'), start: started, stop: Date.now() },
      tests } },
  };
}

function envReport(request, started, message) {
  return report(request, started, { pass: false, summary: message, tests: [{ name: 'unit-tests 环境', status: 'other', duration: 0, message, extra: { kind: 'env' } }] });
}

// 读产线声明的 CTRF 报告：接受 { results: {...} } 或 { ctrf: { results: {...} } }
function loadCtrf(source, spec) {
  const file = path.resolve(source, spec.replace(/^ctrf:/, ''));
  if (!exists(file)) return { note: `tests.report 指向的 ${file} 不存在，改用输出尾部` };
  try {
    const doc = readJson(file);
    const results = (doc && doc.results) || (doc && doc.ctrf && doc.ctrf.results);
    if (!results || !Array.isArray(results.tests)) return { note: `${file} 不是 CTRF（缺 results.tests）` };
    return { tests: results.tests };
  } catch (e) { return { note: `${file} 不是合法 JSON：${e.message}` }; }
}

// 跑一条 shell 命令并写 report：退出码 0 = pass，输出尾部当证据，127/126 归 env。
// unit-tests 用它跑 tests.run；steps/sh.js 用它跑配置里写的任意命令。
function runShell(request, tests, { tool = 'tdd-slim-unit-tests' } = {}) {
  const started = Date.now();
  fs.mkdirSync(path.dirname(request.reportPath), { recursive: true });
  const r = spawnSync('sh', ['-c', tests.run], {
    cwd: request.source, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, TDD_SLIM_ARTIFACT_DIR: request.artifactDir },
  });
  const output = `${r.stdout || ''}${r.stderr ? `\n--- stderr ---\n${r.stderr}` : ''}`;
  const logPath = path.join(request.artifactDir, 'output.log'); // artifactDir 是这个 step 自己的目录
  fs.writeFileSync(logPath, output);
  if (r.error) {
    writeJson(request.reportPath, envReport(request, started, `命令无法启动：${tests.run}（${r.error.message}）`));
    return;
  }
  const pass = r.status === 0;
  const how = r.signal ? `被 ${r.signal} 终止` : `退出码 ${r.status}`;
  // POSIX：127 命令不存在、126 不可执行 —— 是环境问题，不是代码问题
  const kind = r.status === 127 || r.status === 126 ? 'env' : 'assert';
  let items = null; let note = '';
  if (tests.report) { const loaded = loadCtrf(request.source, tests.report); items = loaded.tests || null; note = loaded.note || ''; }
  if (!items) {
    const tail = output.trim().split('\n').slice(-TAIL_LINES).join('\n');
    items = [{ name: tests.run, status: pass ? 'passed' : 'failed', duration: Date.now() - started,
      message: pass ? '' : `${how}；完整输出：${logPath}`, trace: pass ? undefined : tail, extra: { kind } }];
  }
  const out = report(request, started, { pass, summary: `${tests.run} → ${how}${note ? `；${note}` : ''}`, tests: items });
  out.ctrf.results.tool.name = tool;
  writeJson(request.reportPath, out);
  process.stdout.write(`${out.pass ? 'PASS' : 'FAIL'} ${out.summary}\n`);
}

function main() {
  const requestPath = process.argv[2] || process.env.TDD_SLIM_REQUEST;
  const request = readJson(requestPath);
  const tests = request.tests;
  if (!tests || !tests.run) {
    fs.mkdirSync(path.dirname(request.reportPath), { recursive: true });
    writeJson(request.reportPath, envReport(request, Date.now(), `没有声明测试命令；在 .cospowers/tdd-slim.json 里加 ${TESTS_EXAMPLE}`));
    return;
  }
  runShell(request, tests);
}

if (require.main === module) main();
module.exports = { runShell };
