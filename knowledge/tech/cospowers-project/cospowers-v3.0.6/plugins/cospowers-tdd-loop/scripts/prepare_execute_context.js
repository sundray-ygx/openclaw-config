#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { atomicWrite } = require('./level_manager');
const { canonical } = require('./validate_tasks');
const { validateExecuteContext } = require('./validate_execute_context');

// The Level action owns the repair plan. Only schema-defined testing fields
// cross the Execute context boundary, for both initial and repair rounds.
function prepareExecuteContext(action, actionPath) {
  if (!action || action.action !== 'run_level' || action.level !== 'L2'
    || !action.execute || action.execute.taskType !== 'testing') {
    throw new Error('expected an L2 run_level action with terminal testing');
  }
  if (typeof action.artifactRoot !== 'string' || !path.isAbsolute(action.artifactRoot)) {
    throw new Error('action.artifactRoot must be absolute');
  }
  if (!Number.isInteger(action.attempt) || action.attempt < 1) throw new Error('action.attempt must be positive');
  for (const key of ['tasksDigest', 'gateDigest', 'checkerDigest']) {
    if (!action.identity || typeof action.identity[key] !== 'string' || !action.identity[key].trim()) {
      throw new Error(`action.identity.${key} is required`);
    }
  }
  const plan = action.execute.plan;
  if (plan !== undefined && canonical(plan) !== '[]'
    && (action.round <= 1 || canonical(plan) !== '[{"type":"coding"}]')) {
    throw new Error('action.execute.plan must be empty or a coding step in a repair round');
  }
  const artifactRoot = action.artifactRoot;
  const contextPath = path.join(artifactRoot, 'execute-context.json');
  const envelopePath = path.join(artifactRoot, 'execute-envelope.json');
  const identityPath = path.join(artifactRoot, 'identity.json');
  const inputs = {
    tasks: action.inputs && action.inputs.tasks,
    source: action.inputs && action.inputs.source,
    gate: action.paths && action.paths.gate,
    identity: identityPath,
  };
  for (const key of ['previousFragments', 'previousAnalysis']) {
    if (action.inputs && action.inputs[key] !== undefined) inputs[key] = action.inputs[key];
  }
  if (action.execute.testConfig !== undefined) inputs.testConfig = action.execute.testConfig;
  const context = {
    protocolVersion: '3.0', workflowRunId: action.workflowRunId,
    runId: action.runId, round: action.round, level: action.level,
    taskType: 'testing', capability: action.execute.skills && action.execute.skills[0],
    skills: action.execute.skills, artifactRoot,
    capabilitiesRoot: path.join(artifactRoot, 'capabilities'),
    resultPath: path.join(artifactRoot, 'execute-result.json'),
    capabilityResultPath: path.join(artifactRoot, 'capability-result.json'),
    sourceIdentity: action.sourceIdentity, inputs,
  };
  if (action.execute.framework !== undefined) context.framework = action.execute.framework;
  const envelope = {
    protocolVersion: '3.0', stage: 'tdd-L2', phase: 'execute',
    runId: action.runId, attempt: action.attempt, round: action.round, artifactRoot,
    inputs: { executeContext: contextPath, levelAction: actionPath },
    checkpointPath: path.join(artifactRoot, 'execute', 'checkpoint.json'),
    resultPath: path.join(artifactRoot, 'execute', 'result.json'),
  };
  const binding = { contextPath, envelopePath, envelope, levelActionPath: actionPath, levelAction: action };
  const checked = validateExecuteContext(context, binding);
  if (!checked.valid) throw new Error(checked.errors.join('; '));
  return { context, envelope, identity: action.identity, contextPath, envelopePath, identityPath, binding };
}

function writeExecuteContext(actionPath) {
  const action = JSON.parse(fs.readFileSync(actionPath, 'utf8'));
  const prepared = prepareExecuteContext(action, actionPath);
  const outputs = [
    [prepared.identityPath, prepared.identity],
    [prepared.contextPath, prepared.context],
    [prepared.envelopePath, prepared.envelope],
  ];
  // Preserve prior evidence. Repeating a successful generation is idempotent;
  // a different existing handoff requires a fresh Level action/attempt.
  for (const [file, value] of outputs) {
    if (fs.existsSync(file) && canonical(JSON.parse(fs.readFileSync(file, 'utf8'))) !== canonical(value)) {
      throw new Error(`refusing to overwrite a different handoff artifact: ${file}`);
    }
  }
  for (const [file, value] of outputs) if (!fs.existsSync(file)) atomicWrite(file, value);
  return { ok: true, executeContextPath: prepared.contextPath, executeEnvelopePath: prepared.envelopePath, identityPath: prepared.identityPath };
}

function main(argv) {
  if (argv.length !== 1 || !path.isAbsolute(argv[0])) {
    process.stderr.write('usage: prepare_execute_context.js <absolute run-level-action.json>\n');
    return 2;
  }
  try {
    process.stdout.write(`${JSON.stringify(writeExecuteContext(argv[0]))}\n`);
    return 0;
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ ok: false, errors: [error.message] })}\n`);
    return 3;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { prepareExecuteContext, writeExecuteContext };
