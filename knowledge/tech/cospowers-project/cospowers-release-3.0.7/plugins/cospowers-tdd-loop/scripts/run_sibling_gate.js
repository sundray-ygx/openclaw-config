#!/usr/bin/env node
'use strict';

// gate-first 兄弟仲裁执行器（§6.1 L2-fix-round-plan）。
// 当一个 passed Level 的 acceptedSourceIdentity 落后于当前 state.sourceIdentity 时，由 level_manager
// 在收口边界（无活跃 Level）调用本脚本：跑该 Level 自己的冻结聚合 gate（kind=verifier）在当前源码上，
// 判定兄弟的旧验收在新代码下是否仍成立。
//   pass=true                    -> 接受（保留 promotion、不重跑，acceptedSourceIdentity 由 level_manager 刷新）
//   pass=false + reason          -> 不接受（保守 reset 重跑），reason ∈ sibling_gate_failed|sibling_gate_unrunnable|sibling_gate_technical
// 只读 state 定位 checker manifest，绝不修改 state；审计写到 <runRoot>/sibling-gates/<level>.json。

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const USAGE = 'usage: run_sibling_gate.js --state <state.json> --source <projectRoot> --level <L1|L2> --source-identity <identity>';

function readJson(file, label) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`${label} unreadable: ${file}: ${error.message}`); }
}

function atomicWrite(file, value) {
  const target = path.resolve(file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = path.join(path.dirname(target), `.sibling-gate-${process.pid}-${Date.now()}.tmp`);
  try {
    fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    fs.renameSync(temp, target);
  } catch (error) {
    try { fs.unlinkSync(temp); } catch (_) { /* best effort */ }
    throw error;
  }
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) args._.push(argv[i]);
    else {
      const key = argv[i].slice(2);
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error(`missing value for --${key}`);
      args[key] = argv[++i];
    }
  }
  return args;
}

function arbitratePassedSibling(statePath, sourceRoot, level, sourceIdentity) {
  const state = readJson(statePath, 'workflow state');
  const item = state.levels && state.levels[level];
  if (!item || !state.selectedLevels || !state.selectedLevels.includes(level)) {
    return { ok: true, pass: false, reason: 'sibling_gate_unrunnable', error: `level ${level} is not a selected passed level` };
  }
  const manifest = Array.isArray(item.paths && item.paths.checkers) ? item.paths.checkers : [];
  const verifier = manifest.find((entry) => entry && entry.kind === 'verifier' && typeof entry.path === 'string');
  const auditDir = path.join(state.runRoot, 'sibling-gates');
  const auditPath = path.join(auditDir, `${level}.json`);
  if (!verifier || !fs.existsSync(verifier.path)) {
    const audit = {
      level, sourceIdentity, checker: verifier ? verifier.checker : null,
      pass: false, reason: 'sibling_gate_unrunnable', at: new Date().toISOString(),
    };
    atomicWrite(auditPath, audit);
    return { ok: true, pass: false, reason: 'sibling_gate_unrunnable', auditPath };
  }
  const run = spawnSync('sh', [verifier.path, sourceRoot], { encoding: 'utf8', timeout: 30 * 60 * 1000, maxBuffer: 256 * 1024 * 1024 });
  let parsed = null;
  if (run.status === 0 && run.stdout) {
    try { parsed = JSON.parse(run.stdout); } catch (_) { parsed = null; }
  }
  const pass = Boolean(parsed && parsed.pass === true);
  const reason = parsed === null
    ? 'sibling_gate_technical'
    : (pass ? null : 'sibling_gate_failed');
  const audit = {
    level, sourceIdentity, checker: verifier.checker, kind: 'verifier', path: verifier.path,
    pass, reason, stdout: pass ? undefined : run.stdout, stderr: run.stderr,
    at: new Date().toISOString(),
  };
  atomicWrite(auditPath, audit);
  return { ok: true, pass, reason, auditPath };
}

function main(argv) {
  if (argv.some((arg) => arg === '--help' || arg === '-h')) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`${error.message}\n${USAGE}\n`);
    return 2;
  }
  const { state, source, level, 'source-identity': sourceIdentity } = args;
  if (!state || !source || !level || !sourceIdentity) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  try {
    const result = arbitratePassedSibling(path.resolve(state), path.resolve(source), level, sourceIdentity);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return 0;
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ ok: true, pass: false, reason: 'sibling_gate_technical', error: error.message })}\n`);
    return 0;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { arbitratePassedSibling, parseArgs };
