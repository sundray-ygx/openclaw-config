#!/usr/bin/env node
'use strict';

const fs = require('fs');
const { validateArtifactPaths, validateResultContext } = require('./validate_execute_context');

function validateCodingExecutionResult(result, context, resultPath) {
  const errors = [];
  if (!result || typeof result !== 'object' || Array.isArray(result)) return { valid: false, errors: ['coding result must be an object'] };
  errors.push(...validateResultContext(result, context, resultPath, 'capabilityResultPath', 'coding result'));
  const allowed = new Set(['protocolVersion', 'runId', 'round', 'taskType', 'capability', 'status', 'sourceIdentityBefore', 'sourceIdentityAfter', 'artifacts']);
  const unknown = Object.keys(result).filter((key) => !allowed.has(key));
  if (unknown.length) errors.push(`coding result contains unknown keys: ${unknown.join(',')}`);
  if (result.protocolVersion !== '3.0') errors.push('protocolVersion must equal "3.0"');
  if (typeof result.runId !== 'string' || result.runId.trim() === '') errors.push('runId must be a non-empty string');
  if (!Number.isInteger(result.round) || result.round < 1) errors.push('round must be a positive integer');
  if (result.taskType !== 'coding' || result.capability !== 'cos-tdd-coding') errors.push('result must come from coding/cos-tdd-coding');
  if (!['completed', 'technical_failed'].includes(result.status)) errors.push('status must be completed or technical_failed');
  for (const key of ['sourceIdentityBefore', 'sourceIdentityAfter']) if (typeof result[key] !== 'string' || result[key].trim() === '') errors.push(`${key} must be a non-empty string`);
  if (!result.artifacts || typeof result.artifacts !== 'object' || Array.isArray(result.artifacts)) errors.push('artifacts must be an object');
  else {
    validateArtifactPaths(result.artifacts, context, 'artifacts', errors, result.status === 'completed');
    if (result.status === 'completed' && !result.artifacts.report) errors.push('completed coding result requires artifacts.report');
  }
  if (context && result.sourceIdentityBefore !== context.sourceIdentity) errors.push('sourceIdentityBefore must match context.sourceIdentity');
  return { valid: errors.length === 0, errors };
}

function main(argv) {
  if (argv.length !== 2) { process.stderr.write('usage: validate_coding_execution_result.js <coding-result.json> <execute-context.json>\n'); return 2; }
  let result;
  let context;
  try {
    result = JSON.parse(fs.readFileSync(argv[0], 'utf8'));
    context = JSON.parse(fs.readFileSync(argv[1], 'utf8'));
  } catch (error) { process.stdout.write(`${JSON.stringify({ valid: false, errors: [`coding result/context unreadable: ${error.message}`] })}\n`); return 3; }
  const validation = validateCodingExecutionResult(result, context, argv[0]);
  process.stdout.write(`${JSON.stringify(validation)}\n`);
  return validation.valid ? 0 : 3;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { validateCodingExecutionResult };
