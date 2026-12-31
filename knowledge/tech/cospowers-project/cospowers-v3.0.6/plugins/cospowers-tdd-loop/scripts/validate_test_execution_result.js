#!/usr/bin/env node
'use strict';

const fs = require('fs');
const { SKILL_NAME_RE, validateArtifactPaths, validateResultContext } = require('./validate_execute_context');

function validateTestExecutionResult(result, context, resultPath) {
  const errors = [];
  if (!result || typeof result !== 'object' || Array.isArray(result)) return { valid: false, errors: ['test execution result must be an object'] };
  errors.push(...validateResultContext(result, context, resultPath, 'capabilityResultPath', 'test execution result'));
  if (result.protocolVersion !== '3.0') errors.push('protocolVersion must equal "3.0"');
  if (typeof result.runId !== 'string' || result.runId.trim() === '') errors.push('runId must be a non-empty string');
  if (!Number.isInteger(result.round) || result.round < 1) errors.push('round must be a positive integer');
  if (result.taskType !== 'testing') errors.push('result must come from a testing task');
  if (typeof result.capability !== 'string' || !SKILL_NAME_RE.test(result.capability)) errors.push('capability must be a valid skill name');
  if (!['completed', 'technical_failed'].includes(result.status)) errors.push('status must be completed or technical_failed');
  if (result.framework !== undefined && !['mcp', 'rf', 'claw'].includes(result.framework)) errors.push('framework must be mcp, rf, or claw when present');
  if (typeof result.sourceIdentity !== 'string' || result.sourceIdentity.trim() === '') errors.push('sourceIdentity must be a non-empty string');
  else if (context && result.sourceIdentity !== context.sourceIdentity) errors.push('sourceIdentity must match context.sourceIdentity');
  if (context && result.framework !== undefined && context.framework !== undefined && result.framework !== context.framework) errors.push('framework must match context.framework');
  if (!result.summary || typeof result.summary !== 'object' || Array.isArray(result.summary)) errors.push('summary must be an object');
  else {
    for (const key of ['total', 'passed', 'failed', 'skipped']) if (!Number.isInteger(result.summary[key]) || result.summary[key] < 0) errors.push(`summary.${key} must be a non-negative integer`);
    if (['total', 'passed', 'failed', 'skipped'].every((key) => Number.isInteger(result.summary[key]))
      && result.summary.total !== result.summary.passed + result.summary.failed + result.summary.skipped) errors.push('summary.total must equal passed + failed + skipped');
  }
  if (!result.artifacts || typeof result.artifacts !== 'object' || Array.isArray(result.artifacts)) errors.push('artifacts must be an object');
  else {
    validateArtifactPaths(result.artifacts, context, 'artifacts', errors, result.status === 'completed');
    if (result.status === 'completed' && typeof result.artifacts.caseStatus !== 'string') errors.push('completed execution requires artifacts.caseStatus');
  }
  return { valid: errors.length === 0, errors };
}

function main(argv) {
  if (argv.length !== 2) {
    process.stderr.write('usage: validate_test_execution_result.js <test-execution-result.json> <execute-context.json>\n');
    return 2;
  }
  let result;
  let context;
  try {
    result = JSON.parse(fs.readFileSync(argv[0], 'utf8'));
    context = JSON.parse(fs.readFileSync(argv[1], 'utf8'));
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ valid: false, errors: [`test execution result/context unreadable: ${error.message}`] })}\n`);
    return 3;
  }
  const checked = validateTestExecutionResult(result, context, argv[0]);
  process.stdout.write(`${JSON.stringify(checked)}\n`);
  return checked.valid ? 0 : 3;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { validateTestExecutionResult };
