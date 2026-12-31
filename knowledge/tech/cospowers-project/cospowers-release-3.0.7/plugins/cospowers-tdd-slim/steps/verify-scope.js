#!/usr/bin/env node
'use strict';
// verify-scope：coder 这一路改了哪些文件。确定性，无模型。
// writeScope 是拆解时的参考范围，不是围栏：范围外的改动照样通过，只标出来（拆解漏了文件的信号，manager 另记进 outsideScope）。
// 一个文件都没改才判失败。
// 输入：request.json 路径。输出：request.reportPath。

const fs = require('fs');
const path = require('path');
const { inScope, writeJson, readJson } = require('../scripts/lib');

function main() {
  const requestPath = process.argv[2] || process.env.TDD_SLIM_REQUEST;
  const request = readJson(requestPath);
  const started = Date.now();
  const tests = [];
  for (const file of request.coderChangedFiles || request.changedFiles || []) {
    const ok = inScope(file, request.writeScope || []);
    tests.push({
      name: ok ? `${file} 在参考范围内` : `${file} 在参考范围之外`, status: 'passed', duration: 0, filePath: file,
      ...(ok ? {} : { message: '参考范围之外的改动（已记录）', extra: { kind: 'scope-outside' } }),
    });
  }
  if (!tests.length) tests.push({ name: '本轮没有改动任何文件', status: 'failed', duration: 0, message: 'coder 没有产生改动；检查 brief 是否可执行或 coder 是否失败', extra: { kind: 'scope' } });
  const failed = tests.filter((t) => t.status === 'failed').length;
  const outside = tests.filter((t) => t.extra && t.extra.kind === 'scope-outside').length;
  const report = {
    step: request.step || 'verify-scope', pass: failed === 0, durationMs: Date.now() - started,
    ctrf: { results: { tool: { name: 'tdd-slim-verify-scope' }, summary: { tests: tests.length, passed: tests.length - failed, failed, pending: 0, skipped: 0, other: 0, start: started, stop: Date.now() }, tests } },
  };
  fs.mkdirSync(path.dirname(request.reportPath), { recursive: true });
  writeJson(request.reportPath, report);
  process.stdout.write(`${report.pass ? 'PASS' : 'FAIL'} ${tests.length - failed}/${tests.length}${outside ? `，参考范围外 ${outside}` : ''}\n`);
}

if (require.main === module) main();
