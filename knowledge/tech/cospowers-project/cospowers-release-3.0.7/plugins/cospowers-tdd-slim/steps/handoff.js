#!/usr/bin/env node
'use strict';
// 官方人工交接 step。只报告等待；放行由 manager 接收用户明确指令。
const { readJson, writeJson } = require('../scripts/lib');
const args = process.argv.slice(2);
const request = readJson(args.pop() || process.env.TDD_SLIM_REQUEST);
writeJson(request.reportPath, {
  step: request.step,
  waiting: true,
  summary: args.join(' ') || '请检查当前改动和未完成事项；人工操作完成后明确说继续。',
});
