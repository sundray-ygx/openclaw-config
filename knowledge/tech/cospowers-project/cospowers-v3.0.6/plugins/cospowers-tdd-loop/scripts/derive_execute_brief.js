#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const SKILL_NAME_RE = /^[a-z0-9][a-z0-9:-]*$/;
const FRAMEWORKS = new Set(['mcp', 'rf', 'claw']);
const EXECUTION_STATUSES = ['succeeded', 'failed', 'technical_failed'];
// runId shape is fixed by level_manager: `<workflowRunId>:<L1|L2>:attempt-<n>`.
const RUN_ID_RE = /^(.+):(L[1-2]):attempt-\d+$/;

function readJson(file, label) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`${label} unreadable: ${file}: ${error.message}`); }
}

function isInside(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function atomicWrite(file, value) {
  const target = path.resolve(file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = path.join(path.dirname(target), `.brief-${process.pid}-${Date.now()}.tmp`);
  try {
    const fd = fs.openSync(temp, 'wx');
    try {
      fs.writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, target);
  } catch (error) {
    try { fs.unlinkSync(temp); } catch (_) { /* best effort */ }
    throw error;
  }
}

function summaryFields(result) {
  const s = result && result.summary;
  return {
    total: s && Number.isInteger(s.total) ? s.total : 0,
    passed: s && Number.isInteger(s.passed) ? s.passed : 0,
    failed: s && Number.isInteger(s.failed) ? s.failed : 0,
    skipped: s && Number.isInteger(s.skipped) ? s.skipped : 0,
  };
}

function perResultStatus(result) {
  if (result.status === 'technical_failed') return 'technical_failed';
  const { failed, passed } = summaryFields(result);
  if (failed > 0) return 'failed';
  if (passed >= 1) return 'succeeded';
  return 'failed';
}

function perResultAnalysis(result) {
  if (result.status === 'technical_failed') return '测试执行未完成（工具/连接/配置/环境），见其 artifacts/rawReport 引用';
  const { total, passed, failed } = summaryFields(result);
  if (failed > 0) return `${failed}/${total} 用例失败 (passed=${passed})`;
  if (passed >= 1) return `所有用例通过 (passed=${passed})`;
  return '无通过用例(passed=0)，视为未执行成功';
}

function aggregateExecutionStatus(statuses) {
  if (statuses.every((status) => status === 'succeeded')) return 'succeeded';
  if (statuses.includes('technical_failed') && !statuses.includes('failed')) return 'technical_failed';
  return 'failed';
}

function deriveBriefFromResults(results) {
  const errors = [];
  if (!Array.isArray(results) || results.length === 0) {
    errors.push('derive requires at least one capability result');
    return { errors };
  }
  const valid = results.every((result) => result && typeof result === 'object' && !Array.isArray(result));
  if (!valid) return { errors: ['each capability result must be an object'] };
  for (let index = 0; index < results.length; index += 1) {
    const result = results[index];
    const label = `capability result[${index}]`;
    if (result.status !== 'completed' && result.status !== 'technical_failed') errors.push(`${label}.status must be completed or technical_failed`);
    if (!result.summary || typeof result.summary !== 'object' || Array.isArray(result.summary)) errors.push(`${label}.summary is required`);
    if (typeof result.capability !== 'string' || !SKILL_NAME_RE.test(result.capability)) errors.push(`${label}.capability is required`);
    if (typeof result.runId !== 'string' || result.runId.trim() === '') errors.push(`${label}.runId is required`);
    if (!Number.isInteger(result.round) || result.round < 1) errors.push(`${label}.round must be a positive integer`);
    if (typeof result.sourceIdentity !== 'string' || result.sourceIdentity.trim() === '') errors.push(`${label}.sourceIdentity is required`);
  }
  const [first] = results;
  if (!errors.length) {
    for (let index = 1; index < results.length; index += 1) {
      const result = results[index];
      for (const key of ['runId', 'round', 'sourceIdentity']) {
        if (result[key] !== first[key]) errors.push(`capability result[${index}].${key} must match the other results`);
      }
    }
  }
  if (errors.length) return { errors };
  const runIdMatch = RUN_ID_RE.exec(first.runId);
  if (!runIdMatch) {
    errors.push(`runId is not a canonical <workflowRunId>:<level>:attempt-<n> value: ${first.runId}`);
    return { errors };
  }
  const level = runIdMatch[2];
  const statuses = results.map(perResultStatus);
  const summary = results.reduce((acc, result) => {
    const fields = summaryFields(result);
    return {
      total: acc.total + fields.total,
      passed: acc.passed + fields.passed,
      failed: acc.failed + fields.failed,
      skipped: acc.skipped + fields.skipped,
    };
  }, { total: 0, passed: 0, failed: 0, skipped: 0 });
  const analysis = results.map(perResultAnalysis);
  const single = results.length === 1;
  const caseStatusPath = single
    ? (results[0].artifacts && typeof results[0].artifacts.caseStatus === 'string' ? results[0].artifacts.caseStatus : null)
    : (() => {
      const failedResult = results.find((result) => result.status === 'completed' && summaryFields(result).failed > 0);
      const withStatus = results.find((result) => result.artifacts && typeof result.artifacts.caseStatus === 'string');
      const chosen = failedResult || withStatus || null;
      return chosen && chosen.artifacts ? (chosen.artifacts.caseStatus || null) : null;
    })();
  const brief = {
    protocolVersion: '3.0',
    level,
    runId: first.runId,
    round: first.round,
    taskType: 'testing',
    capability: single ? results[0].capability : 'aggregate',
    sourceIdentity: first.sourceIdentity,
    executionStatus: aggregateExecutionStatus(statuses),
    summary,
    analysis,
    caseStatusPath,
    generatedAt: new Date().toISOString(),
  };
  if (single && results[0].framework !== undefined) brief.framework = results[0].framework;
  return { brief, errors };
}

function validateExecuteBrief(brief, artifactRoot) {
  const errors = [];
  if (!brief || typeof brief !== 'object' || Array.isArray(brief)) return { ok: false, errors: ['execute brief must be an object'] };
  if (brief.protocolVersion !== '3.0') errors.push('protocolVersion must equal "3.0"');
  if (brief.level !== 'L2') errors.push('level must equal "L2"');
  if (typeof brief.runId !== 'string' || brief.runId.trim() === '') errors.push('runId must be a non-empty string');
  if (!Number.isInteger(brief.round) || brief.round < 1) errors.push('round must be a positive integer');
  if (brief.taskType !== 'testing') errors.push('taskType must be testing');
  if (typeof brief.capability !== 'string' || (brief.capability !== 'aggregate' && !SKILL_NAME_RE.test(brief.capability))) errors.push('capability must be a valid skill name or "aggregate"');
  if (typeof brief.sourceIdentity !== 'string' || brief.sourceIdentity.trim() === '') errors.push('sourceIdentity must be a non-empty string');
  if (brief.framework !== undefined && !FRAMEWORKS.has(brief.framework)) errors.push('framework must be mcp, rf, or claw when present');
  if (!EXECUTION_STATUSES.includes(brief.executionStatus)) errors.push('executionStatus must be succeeded, failed, or technical_failed');
  if (!brief.summary || typeof brief.summary !== 'object' || Array.isArray(brief.summary)) errors.push('summary must be an object');
  else {
    for (const key of ['total', 'passed', 'failed', 'skipped']) {
      if (!Number.isInteger(brief.summary[key]) || brief.summary[key] < 0) errors.push(`summary.${key} must be a non-negative integer`);
    }
    if (['total', 'passed', 'failed', 'skipped'].every((key) => Number.isInteger(brief.summary[key]))
      && brief.summary.total !== brief.summary.passed + brief.summary.failed + brief.summary.skipped) {
      errors.push('summary.total must equal passed + failed + skipped');
    }
    if (brief.executionStatus === 'succeeded'
      && (brief.summary.failed !== 0 || brief.summary.passed < 1)) {
      errors.push('succeeded requires summary.failed === 0 and summary.passed >= 1');
    }
  }
  if (!Array.isArray(brief.analysis) || brief.analysis.length === 0 || brief.analysis.some((line) => typeof line !== 'string' || line.trim() === '')) {
    errors.push('analysis must be a non-empty array of non-empty strings');
  }
  if (brief.caseStatusPath !== null && brief.caseStatusPath !== undefined) {
    if (typeof brief.caseStatusPath !== 'string' || !path.isAbsolute(brief.caseStatusPath)) {
      errors.push('caseStatusPath must be an absolute path when present');
    } else if (typeof artifactRoot !== 'string' || !path.isAbsolute(artifactRoot)
      || !isInside(artifactRoot, brief.caseStatusPath) || path.resolve(brief.caseStatusPath) === path.resolve(artifactRoot)) {
      errors.push('caseStatusPath must stay inside artifactRoot');
    }
  }
  if (typeof brief.generatedAt !== 'string' || brief.generatedAt.trim() === '') errors.push('generatedAt must be a non-empty string');
  return { ok: errors.length === 0, errors };
}

function usageText() {
  return [
    'usage: derive_execute_brief.js <derive|validate> ...',
    '',
    'Counting-level gate truth for an L2 testing round. Only reads the capability',
    'status + summary (never case_status bodies / logs), so it stays inside the',
    'execute dispatcher "read only small JSON" rule.',
    '',
    '  derive <briefOut> <capability-result...>',
    '    Build <artifactRoot>/execute-brief.json from one or more already-validated',
    '    capability results (single skill: 1; multi skill: all). Writes the file and',
    '    prints {ok:true, path, executionStatus}.',
    '  validate <brief>',
    '    Produce-side contract check of one brief (fail-fast). artifactRoot is taken',
    '    as the directory containing the brief. Prints {ok, errors}.',
    '',
    'exit codes:',
    '  0  success',
    '  2  usage error (wrong arguments)',
    '  3  contract/validation error (see the printed JSON)',
  ].join('\n');
}

function main(argv) {
  if (argv.some((arg) => arg === '--help' || arg === '-h')) {
    process.stdout.write(`${usageText()}\n`);
    return 0;
  }
  const subcommand = argv[0];
  try {
    if (subcommand === 'derive') {
      if (argv.length < 3) {
        process.stderr.write(`${usageText()}\n`);
        return 2;
      }
      const briefOut = path.resolve(argv[1]);
      const results = argv.slice(2).map((file) => readJson(path.resolve(file), 'capability result'));
      const derived = deriveBriefFromResults(results);
      if (derived.errors.length) {
        process.stdout.write(`${JSON.stringify({ ok: false, errors: derived.errors })}\n`);
        return 3;
      }
      atomicWrite(briefOut, derived.brief);
      process.stdout.write(`${JSON.stringify({ ok: true, path: briefOut, executionStatus: derived.brief.executionStatus, round: derived.brief.round })}\n`);
      return 0;
    }
    if (subcommand === 'validate') {
      if (argv.length !== 2) {
        process.stderr.write(`${usageText()}\n`);
        return 2;
      }
      const brief = readJson(path.resolve(argv[1]), 'brief');
      const checked = validateExecuteBrief(brief, path.dirname(path.resolve(argv[1])));
      process.stdout.write(`${JSON.stringify(checked)}\n`);
      return checked.ok ? 0 : 3;
    }
    process.stderr.write(`${usageText()}\n`);
    return 2;
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ ok: false, errors: [error.message] })}\n`);
    return 3;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = {
  deriveBriefFromResults,
  validateExecuteBrief,
  aggregateExecutionStatus,
  perResultStatus,
  perResultAnalysis,
};
