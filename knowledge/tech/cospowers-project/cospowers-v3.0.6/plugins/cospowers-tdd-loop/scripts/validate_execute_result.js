#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { TASK_TYPES, SKILL_NAME_RE, validateArtifactPaths, validateResultContext, validateExecuteContext } = require('./validate_execute_context');

const { canonical } = require('./validate_tasks');
const { validateCodingExecutionResult } = require('./validate_coding_execution_result');
const { validateTestExecutionResult } = require('./validate_test_execution_result');
const { sourceIdentity } = require('../skills/cos-code-review/scripts/source_identity');

// The plan belongs to the frozen Level action, never to an executor-supplied context flag.
function repairContexts(context, action, after) {
  const fixRoot = path.join(context.artifactRoot, 'execute', 'fix');
  const testRoot = path.join(context.artifactRoot, 'execute', 'testing');
  const coding = {
    protocolVersion: context.protocolVersion, workflowRunId: context.workflowRunId,
    runId: context.runId, round: context.round, level: context.level,
    taskType: 'coding', capability: 'cos-tdd-coding', sourceIdentity: context.sourceIdentity,
    artifactRoot: fixRoot, resultPath: path.join(fixRoot, 'execute-result.json'),
    capabilityResultPath: path.join(fixRoot, 'capability-result.json'),
    inputs: { ...context.inputs, gate: action.paths.gate, identity: path.join(context.artifactRoot, 'identity.json') },
  };
  delete coding.inputs.testConfig;
  const testing = {
    ...context, sourceIdentity: after, artifactRoot: testRoot,
    resultPath: path.join(testRoot, 'execute-result.json'),
    capabilityResultPath: path.join(testRoot, 'capability-result.json'),
    capabilitiesRoot: path.join(testRoot, 'capabilities'),
  };
  return { coding, testing };
}

function validateRepairTransition(result, context) {
  const errors = [];
  const fail = (message) => errors.push(`testing source transition: ${message}`);
  const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
  try {
    if (context.level !== 'L2' || context.round < 2) throw new Error('requires an L2 repair round');
    const actionPath = path.join(context.artifactRoot, 'run-level-action.json');
    const action = read(actionPath);
    if (action.action !== 'run_level' || action.envelopePath !== actionPath) throw new Error('requires the canonical Level action');
    for (const key of ['runId', 'round', 'level', 'artifactRoot', 'sourceIdentity']) {
      if (action[key] !== context[key]) throw new Error(`Level action ${key} does not match context`);
    }
    for (const key of ['tasks', 'source', 'previousFragments', 'previousAnalysis']) {
      if (!action.inputs || action.inputs[key] !== context.inputs[key]) throw new Error(`Level action inputs.${key} does not match context`);
    }
    const execute = action.execute || {};
    if (execute.taskType !== 'testing' || canonical(execute.plan) !== canonical([{ type: 'coding' }])) {
      throw new Error('requires the Level action coding+testing plan');
    }
    if (canonical(execute.skills) !== canonical(context.skills) || execute.framework !== context.framework
      || execute.testConfig !== context.inputs.testConfig) throw new Error('Level action testing configuration does not match context');
    if (!action.paths || typeof action.paths.gate !== 'string' || !action.identity) throw new Error('Level action gate/identity is missing');
    const expected = repairContexts(context, action, result.sourceIdentityAfter);
    for (const [name, derived] of Object.entries(expected)) {
      const actual = read(path.join(derived.artifactRoot, 'execute-context.json'));
      if (canonical(actual) !== canonical(derived)) throw new Error(`${name} context is not the canonical derived context`);
      const checked = validateExecuteContext(actual);
      if (!checked.valid) throw new Error(`${name} context: ${checked.errors.join('; ')}`);
    }
    if (canonical(read(expected.coding.inputs.identity)) !== canonical(action.identity)) throw new Error('coding identity does not match the Level action');
    const coding = read(expected.coding.capabilityResultPath);
    const checked = validateCodingExecutionResult(coding, expected.coding, expected.coding.capabilityResultPath);
    if (!checked.valid) throw new Error(`coding evidence: ${checked.errors.join('; ')}`);
    if (coding.status !== 'completed' || coding.sourceIdentityAfter !== result.sourceIdentityAfter) throw new Error('requires completed coding evidence for the exact source transition');
    if (!Array.isArray(result.capabilityResults) || !result.capabilityResults.includes(expected.coding.capabilityResultPath)) {
      throw new Error('capabilityResults must include the coding evidence');
    }
    const testPaths = result.capabilityResults.filter((file) => file !== expected.coding.capabilityResultPath);
    if (testPaths.length !== expected.testing.skills.length || new Set(testPaths).size !== testPaths.length) {
      throw new Error('capabilityResults must include every terminal testing result exactly once');
    }
    const testedSkills = [];
    const terminalResults = [];
    for (const file of testPaths) {
      const testing = read(file);
      const checkedTest = validateTestExecutionResult(testing, expected.testing, file);
      if (!checkedTest.valid) throw new Error(`terminal testing evidence: ${checkedTest.errors.join('; ')}`);
      if (result.status === 'completed' && testing.status !== 'completed') throw new Error('completed Execute cannot contain technical_failed testing');
      testedSkills.push(testing.capability);
      terminalResults.push(testing);
    }
    if (canonical(testedSkills.slice().sort()) !== canonical(expected.testing.skills.slice().sort())) {
      throw new Error('terminal testing must cover every configured skill');
    }
    const aggregate = read(context.capabilityResultPath);
    if (aggregate.sourceIdentity !== result.sourceIdentityAfter || aggregate.runId !== context.runId
      || aggregate.round !== context.round || aggregate.status !== result.status) throw new Error('aggregate does not match terminal testing source/run/status');
    if (Array.isArray(aggregate.results)) {
      if (canonical(aggregate.results) !== canonical(testPaths)) throw new Error('aggregate must reference every terminal testing result');
    } else if (terminalResults.length !== 1 || canonical(aggregate) !== canonical(terminalResults[0])) {
      throw new Error('single-skill aggregate must match the terminal testing result');
    }
    if (sourceIdentity(context.inputs.source).sourceIdentity !== result.sourceIdentityAfter) throw new Error('current source does not match the tested source identity');
  } catch (error) { fail(error.message); }
  return errors;
}

function validateExecuteResult(result, context, resultPath) {
  const errors = [];
  if (!result || typeof result !== 'object' || Array.isArray(result)) return { valid: false, errors: ['execute result must be an object'] };
  errors.push(...validateResultContext(result, context, resultPath, 'resultPath', 'execute result'));
  const allowed = new Set(['protocolVersion', 'runId', 'round', 'taskType', 'capability', 'status', 'sourceIdentityBefore', 'sourceIdentityAfter', 'capabilityResultPath', 'capabilityResults']);
  const unknown = Object.keys(result).filter((key) => !allowed.has(key));
  if (unknown.length) errors.push(`execute result contains unknown keys: ${unknown.join(',')}`);
  if (result.protocolVersion !== '3.0') errors.push('protocolVersion must equal "3.0"');
  if (typeof result.runId !== 'string' || result.runId.trim() === '') errors.push('runId must be a non-empty string');
  if (!Number.isInteger(result.round) || result.round < 1) errors.push('round must be a positive integer');
  if (!TASK_TYPES.includes(result.taskType)) errors.push('taskType must be coding or testing');
  else if (result.taskType === 'coding' && result.capability !== 'cos-tdd-coding') errors.push('coding must use built-in capability cos-tdd-coding');
  else if (result.taskType === 'testing' && (typeof result.capability !== 'string' || !SKILL_NAME_RE.test(result.capability))) errors.push('testing capability must be a valid skill name');
  if (!['completed', 'technical_failed'].includes(result.status)) errors.push('status must be completed or technical_failed');
  for (const key of ['sourceIdentityBefore', 'sourceIdentityAfter']) if (typeof result[key] !== 'string' || result[key].trim() === '') errors.push(`${key} must be a non-empty string`);
  if (typeof result.capabilityResultPath !== 'string' || !path.isAbsolute(result.capabilityResultPath)) errors.push('capabilityResultPath must be an absolute path');
  else if (context && path.resolve(result.capabilityResultPath) !== path.resolve(context.capabilityResultPath || '')) errors.push('capabilityResultPath must match context.capabilityResultPath');
  else if (!fs.existsSync(result.capabilityResultPath)) errors.push('capabilityResultPath does not exist');
  if (result.capabilityResults !== undefined) {
    if (!Array.isArray(result.capabilityResults) || result.capabilityResults.length === 0) errors.push('capabilityResults must be a non-empty array');
    else {
      const artifacts = Object.fromEntries(result.capabilityResults.map((entry, index) => [`capability-${index + 1}`, entry]));
      validateArtifactPaths(artifacts, context, 'capabilityResults', errors, true);
    }
  }
  if (context && result.sourceIdentityBefore !== context.sourceIdentity) errors.push('sourceIdentityBefore must match context.sourceIdentity');
  if (result.taskType === 'testing' && result.sourceIdentityBefore !== result.sourceIdentityAfter) {
    errors.push(...validateRepairTransition(result, context));
  }
  return { valid: errors.length === 0, errors };
}

function main(argv) {
  if (argv.length !== 2) { process.stderr.write('usage: validate_execute_result.js <execute-result.json> <execute-context.json>\n'); return 2; }
  let result;
  let context;
  try {
    result = JSON.parse(fs.readFileSync(argv[0], 'utf8'));
    context = JSON.parse(fs.readFileSync(argv[1], 'utf8'));
  } catch (error) { process.stdout.write(`${JSON.stringify({ valid: false, errors: [`execute result/context unreadable: ${error.message}`] })}\n`); return 3; }
  const validation = validateExecuteResult(result, context, argv[0]);
  process.stdout.write(`${JSON.stringify(validation)}\n`);
  return validation.valid ? 0 : 3;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { validateExecuteResult, repairContexts };
