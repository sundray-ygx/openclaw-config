#!/usr/bin/env node
'use strict';
// sh：把配置里写的一条 shell 命令当 step 跑，退出码 0 = pass，输出尾部当证据。
// 用法（配置）：{ "id": "typecheck", "kind": "command", "run": "steps/sh.js \"pnpm typecheck && pnpm lint\"" }
// 引号可省：run 里 steps/sh.js 后面的所有 token 拼回一条命令。cwd 是 task 的工作根。127/126 归 env（工具没装）。
const { readJson } = require('../scripts/lib');
const { runShell } = require('./unit-tests');

const argv = process.argv.slice(2);
const requestPath = argv.pop() || process.env.TDD_SLIM_REQUEST;
const command = argv.join(' ').trim();
if (!command) { process.stderr.write('steps/sh.js 需要一条命令：run: "steps/sh.js \"<命令>\""\n'); process.exit(2); }
runShell(readJson(requestPath), { run: command, report: null }, { tool: 'tdd-slim-sh' });
