#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { resolveProjectInputs } = require('./level_manager');
const { resolveDocsRoot } = require('./tdd_paths');
const { canonical } = require('./validate_tasks');

const CAPABILITIES = { coding: 'cos-tdd-coding' };
const TASK_TYPES = ['coding', 'testing'];
const SKILL_NAME_RE = /^[a-z0-9][a-z0-9:-]*$/;
const FRAMEWORKS = new Set(['mcp', 'rf', 'claw']);
const RESULT_FILES = { resultPath: 'execute-result.json', capabilityResultPath: 'capability-result.json' };

function isInside(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function validateArtifactPath(artifactRoot, candidate, label, errors) {
  if (typeof artifactRoot !== 'string' || !path.isAbsolute(artifactRoot)) return;
  if (typeof candidate !== 'string' || candidate.trim() === '' || !path.isAbsolute(candidate)) {
    errors.push(`${label} must be an absolute path`);
  } else if (path.resolve(candidate) === path.resolve(artifactRoot) || !isInside(artifactRoot, candidate)) {
    errors.push(`${label} must stay inside artifactRoot`);
  }
}

function validateArtifactPaths(artifacts, context, label, errors, requireExisting = false) {
  if (!context || typeof context.artifactRoot !== 'string' || !path.isAbsolute(context.artifactRoot)) return;
  for (const [key, value] of Object.entries(artifacts || {})) {
    const before = errors.length;
    validateArtifactPath(context.artifactRoot, value, `${label}.${key}`, errors);
    if (errors.length !== before) continue;
    if (requireExisting && !fs.existsSync(value)) errors.push(`${label}.${key} does not exist`);
  }
}

function validateResultContext(result, context, resultPath, contextPathKey, label) {
  const errors = [];
  const checked = validateExecuteContext(context);
  if (!checked.valid) errors.push(...checked.errors.map((error) => `context: ${error}`));
  if (!result || typeof result !== 'object' || Array.isArray(result)
    || !context || typeof context !== 'object' || Array.isArray(context)) return errors;
  for (const key of ['protocolVersion', 'runId', 'round', 'taskType', 'capability']) {
    if (result[key] !== context[key]) {
      if (key === 'capability' && result.taskType === 'testing' && Array.isArray(context.skills) && context.skills.includes(result.capability)) continue;
      errors.push(`${label}.${key} must match context.${key}`);
    }
  }
  if (typeof resultPath !== 'string' || resultPath.trim() === '' || !path.isAbsolute(resultPath)) {
    errors.push(`${label} path must be absolute`);
  } else if (typeof context[contextPathKey] === 'string') {
    const expected = path.resolve(context[contextPathKey]);
    const insideCapabilities = context.taskType === 'testing'
      && typeof context.capabilitiesRoot === 'string' && isInside(context.capabilitiesRoot, resultPath);
    if (path.resolve(resultPath) !== expected && !insideCapabilities) {
      errors.push(`${label} path must equal context.${contextPathKey}`);
    }
  }
  return errors;
}

function validateExecuteContext(context, binding = {}) {
  const errors = [];
  if (!context || typeof context !== 'object' || Array.isArray(context)) return { valid: false, errors: ['execute context must be an object'] };
  const allowed = new Set(['protocolVersion', 'workflowRunId', 'runId', 'round', 'level', 'taskType', 'capability', 'artifactRoot', 'resultPath', 'capabilityResultPath', 'sourceIdentity', 'framework', 'skills', 'capabilitiesRoot', 'inputs']);
  const unknown = Object.keys(context).filter((key) => !allowed.has(key));
  if (unknown.length) errors.push(`execute context contains unknown keys: ${unknown.join(',')}`);
  if (context.protocolVersion !== '3.0') errors.push('protocolVersion must equal "3.0"');
  if (typeof context.workflowRunId !== 'string' || context.workflowRunId.trim() === '') errors.push('workflowRunId must be a non-empty string');
  if (typeof context.runId !== 'string' || context.runId.trim() === '') errors.push('runId must be a non-empty string');
  if (!Number.isInteger(context.round) || context.round < 1) errors.push('round must be a positive integer');
  if (!['L1', 'L2'].includes(context.level)) errors.push('level must be L1 or L2');
  if (!TASK_TYPES.includes(context.taskType)) errors.push('taskType must be coding or testing');
  else if (context.taskType === 'coding' && context.capability !== CAPABILITIES.coding) errors.push('coding must use built-in capability cos-tdd-coding');
  else if (context.taskType === 'testing' && context.capability !== undefined && (typeof context.capability !== 'string' || !SKILL_NAME_RE.test(context.capability))) errors.push('testing capability must be a valid skill name');
  for (const key of ['artifactRoot', 'resultPath', 'capabilityResultPath']) {
    if (typeof context[key] !== 'string' || context[key].trim() === '') errors.push(`${key} must be a non-empty path`);
    else if (!path.isAbsolute(context[key])) errors.push(`${key} must be absolute`);
  }
  if (path.isAbsolute(context.artifactRoot || '')) {
    const root = path.resolve(context.artifactRoot);
    for (const key of ['resultPath', 'capabilityResultPath']) {
      if (!path.isAbsolute(context[key] || '')) continue;
      const result = path.resolve(context[key]);
      const expected = path.join(root, RESULT_FILES[key]);
      if (result !== expected) errors.push(`${key} must equal artifactRoot/${RESULT_FILES[key]}`);
    }
  }
  if (typeof context.sourceIdentity !== 'string' || context.sourceIdentity.trim() === '') errors.push('sourceIdentity must be a non-empty string');
  if (!context.inputs || typeof context.inputs !== 'object' || Array.isArray(context.inputs)) errors.push('inputs must be an object of paths');
  else {
    const allowedInputs = new Set(['tasks', 'source', 'previousFragments', 'previousAnalysis', 'testConfig', 'gate', 'identity']);
    const unknownInputs = Object.keys(context.inputs).filter((key) => !allowedInputs.has(key));
    if (unknownInputs.length) errors.push(`inputs contains unknown keys: ${unknownInputs.join(',')}`);
    for (const key of ['tasks', 'source']) if (typeof context.inputs[key] !== 'string' || context.inputs[key].trim() === '') errors.push(`inputs.${key} must be a non-empty path`);
    for (const [key, value] of Object.entries(context.inputs)) {
      if (typeof value !== 'string' || value.trim() === '') errors.push(`inputs.${key} must be a non-empty path`);
      else if (!path.isAbsolute(value)) errors.push(`inputs.${key} must be absolute`);
    }
  }
  if (context.inputs && typeof context.inputs.source === 'string' && path.isAbsolute(context.inputs.source)) {
    const source = path.resolve(context.inputs.source);
    const cospowersRoot = path.join(source, '.cospowers');
    // 运行产物可被项目配置 paths.docsRoot 指向 .cospowers 之外，而规则与配置始终在 .cospowers 下，
    // 故判定根取两者的并集。默认产物根是 .cospowers/docs，此时并集等于 cospowersRoot。
    const docsRoot = resolveDocsRoot(source);
    const allowedRoots = [cospowersRoot, docsRoot];
    const within = (value) => allowedRoots.some((root) => isInside(root, value));
    if (typeof context.artifactRoot === 'string' && path.isAbsolute(context.artifactRoot)
      && !within(context.artifactRoot)) errors.push(`artifactRoot must stay inside ${cospowersRoot} or ${docsRoot}`);
    for (const [key, value] of Object.entries(context.inputs)) {
      if (key !== 'source' && typeof value === 'string' && path.isAbsolute(value) && !within(value)) {
        errors.push(`inputs.${key} must stay inside ${cospowersRoot} or ${docsRoot}`);
      }
    }
  }
  let projectInputs = null;
  const hasProjectInputs = context.inputs && ['source', 'tasks'].every((key) => (
    typeof context.inputs[key] === 'string' && path.isAbsolute(context.inputs[key])
  ));
  if (hasProjectInputs) {
    try {
      projectInputs = resolveProjectInputs({
        projectRoot: context.inputs.source,
        workflowRunId: context.workflowRunId,
        tasksPath: context.inputs.tasks,
      });
      if (path.resolve(context.inputs.source) !== projectInputs.projectRoot) errors.push('inputs.source must be the canonical project root');
      if (context.inputs.testConfig !== undefined
        && (typeof context.inputs.testConfig !== 'string' || !projectInputs.receipt.testConfig
          || path.resolve(context.inputs.testConfig) !== projectInputs.receipt.testConfig)) {
        errors.push('inputs.testConfig must match the cos-tdd-init receipt');
      }
      if (typeof context.inputs.gate === 'string' && path.isAbsolute(context.inputs.gate)
        && !isInside(projectInputs.rulesRoot, context.inputs.gate)
        && !isInside(projectInputs.stageRoot, context.inputs.gate)) {
        errors.push('inputs.gate must stay inside the TDD rulesRoot or stageRoot');
      }
      if (typeof context.artifactRoot === 'string' && path.isAbsolute(context.artifactRoot)
        && !isInside(projectInputs.outputRoot, context.artifactRoot)) {
        errors.push(`artifactRoot must stay inside ${projectInputs.outputRoot}`);
      }
    } catch (error) {
      errors.push(`context inputs must match the cos-tdd-init receipt: ${error.message}`);
    }
  }
  if (context.taskType === 'coding' && context.framework !== undefined) errors.push('coding context cannot declare a test framework');
  if (context.taskType === 'coding' && context.inputs && context.inputs.testConfig !== undefined) errors.push('coding context cannot declare inputs.testConfig');
  if (context.taskType === 'coding' && context.inputs && typeof context.inputs === 'object') {
    for (const key of ['gate', 'identity']) if (typeof context.inputs[key] !== 'string' || context.inputs[key].trim() === '') errors.push(`coding context requires inputs.${key}`);
  }
  if (context.taskType === 'coding' && context.skills !== undefined) errors.push('coding context cannot declare skills');
  if (context.taskType === 'testing') {
    if (context.framework !== undefined && !FRAMEWORKS.has(context.framework)) errors.push('framework must be mcp, rf or claw when present');
    if (!Array.isArray(context.skills) || context.skills.length === 0) errors.push('testing context requires a non-empty skills array');
    else if (context.skills.some((skill) => typeof skill !== 'string' || !SKILL_NAME_RE.test(skill))) errors.push('testing context skills must contain valid skill names');
    if (typeof context.capabilitiesRoot !== 'string' || context.capabilitiesRoot.trim() === '') errors.push('testing context requires capabilitiesRoot');
    else validateArtifactPath(context.artifactRoot, context.capabilitiesRoot, 'capabilitiesRoot', errors);
  }

  if (binding.contextPath !== undefined) {
    validateArtifactPath(context.artifactRoot, binding.contextPath, 'execute context path', errors);
    if (typeof context.artifactRoot === 'string' && path.isAbsolute(context.artifactRoot)
      && typeof binding.contextPath === 'string' && path.isAbsolute(binding.contextPath)
      && path.resolve(binding.contextPath) !== path.join(path.resolve(context.artifactRoot), 'execute-context.json')) {
      errors.push('execute context path must equal artifactRoot/execute-context.json');
    }
  }
  if (binding.envelope !== undefined) {
    const envelope = binding.envelope;
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) errors.push('task envelope must be an object');
    else {
      if (envelope.runId !== context.runId) errors.push('task envelope runId must match context.runId');
      if (envelope.round !== context.round) errors.push('task envelope round must match context.round');
      if (typeof envelope.artifactRoot !== 'string' || path.resolve(envelope.artifactRoot) !== path.resolve(context.artifactRoot || '')) {
        errors.push('task envelope artifactRoot must match context.artifactRoot');
      }
      if (!envelope.inputs || typeof envelope.inputs.executeContext !== 'string'
        || typeof binding.contextPath !== 'string'
        || path.resolve(envelope.inputs.executeContext) !== path.resolve(binding.contextPath)) {
        errors.push('task envelope inputs.executeContext must match the validated context path');
      }
      if (!envelope.inputs || typeof envelope.inputs.levelAction !== 'string'
        || typeof binding.levelActionPath !== 'string'
        || path.resolve(envelope.inputs.levelAction) !== path.resolve(binding.levelActionPath)) {
        errors.push('task envelope inputs.levelAction must match the validated Level action path');
      }
      validateArtifactPath(context.artifactRoot, envelope.checkpointPath, 'task envelope checkpointPath', errors);
      validateArtifactPath(context.artifactRoot, envelope.resultPath, 'task envelope resultPath', errors);
      if (binding.envelopePath !== undefined) {
        validateArtifactPath(context.artifactRoot, binding.envelopePath, 'task envelope path', errors);
      }
    }
  }
  if (binding.envelope !== undefined) {
    const action = binding.levelAction;
    if (!action || typeof action !== 'object' || Array.isArray(action)) errors.push('Level action must be an object');
    else {
      const expectedActionPath = typeof context.artifactRoot === 'string'
        ? path.join(path.resolve(context.artifactRoot), 'run-level-action.json') : null;
      if (typeof binding.levelActionPath !== 'string' || path.resolve(binding.levelActionPath) !== expectedActionPath
        || action.envelopePath !== expectedActionPath) errors.push('Level action path must equal artifactRoot/run-level-action.json');
      if (action.action !== 'run_level') errors.push('Level action must be run_level');
      for (const key of ['runId', 'round', 'level', 'artifactRoot', 'sourceIdentity']) {
        const expected = key === 'sourceIdentity' ? context.sourceIdentity : context[key];
        if (action[key] !== expected) errors.push(`Level action ${key} must match context.${key}`);
      }
      if (!context.inputs || !action.inputs || action.inputs.tasks !== context.inputs.tasks || action.inputs.source !== context.inputs.source) {
        errors.push('Level action tasks/source must match context inputs');
      }
      for (const key of ['previousFragments', 'previousAnalysis']) {
        const contextValue = context.inputs && context.inputs[key];
        const actionValue = action.inputs && action.inputs[key];
        if (contextValue !== actionValue) errors.push(`Level action ${key} must match context inputs.${key}`);
      }
      if (!action.execute || action.execute.taskType !== context.taskType) errors.push('Level action taskType must match context.taskType');
      if (context.taskType === 'coding') {
        if (!context.inputs || !action.paths || action.paths.gate !== context.inputs.gate) {
          errors.push('Level action gate must match context inputs.gate');
        }
        const expectedIdentityPath = typeof context.artifactRoot === 'string'
          ? path.join(path.resolve(context.artifactRoot), 'identity.json') : null;
        if (!context.inputs || typeof context.inputs.identity !== 'string'
          || path.resolve(context.inputs.identity) !== expectedIdentityPath) {
          errors.push('coding context inputs.identity must equal artifactRoot/identity.json');
        } else {
          try {
            const identity = JSON.parse(fs.readFileSync(context.inputs.identity, 'utf8'));
            if (!action.identity || canonical(identity) !== canonical(action.identity)) {
              errors.push('coding context identity must match the Level action identity');
            }
          } catch (error) {
            errors.push(`coding context identity unreadable: ${error.message}`);
          }
        }
      }
      if (context.taskType === 'testing') {
        if (!context.inputs || !Array.isArray(action.execute.skills) || canonical(action.execute.skills) !== canonical(context.skills)) {
          errors.push('Level action testing skills must match the Execute context');
        }
        if (action.execute.framework !== context.framework || action.execute.testConfig !== (context.inputs && context.inputs.testConfig)) {
          errors.push('Level action testing config must match the Execute context');
        }
      }
    }
  }
  return {
    valid: errors.length === 0,
    errors,
    capability: errors.length ? undefined
      : context.taskType === 'coding' ? CAPABILITIES.coding
        : (typeof context.capability === 'string' && context.capability) || (Array.isArray(context.skills) && context.skills[0]) || undefined,
  };
}

function main(argv) {
  if (![1, 2].includes(argv.length)) {
    process.stderr.write('usage: validate_execute_context.js <execute-context.json> [<task-envelope.json>]\n');
    return 2;
  }
  let context;
  let envelope;
  let levelAction;
  try {
    context = JSON.parse(fs.readFileSync(argv[0], 'utf8'));
    if (argv[1]) {
      envelope = JSON.parse(fs.readFileSync(argv[1], 'utf8'));
      if (envelope.inputs && typeof envelope.inputs.levelAction === 'string') {
        levelAction = JSON.parse(fs.readFileSync(envelope.inputs.levelAction, 'utf8'));
      }
    }
  }
  catch (error) {
    process.stdout.write(`${JSON.stringify({ valid: false, errors: [`execute context/envelope unreadable: ${error.message}`] })}\n`);
    return 3;
  }
  const result = validateExecuteContext(context, {
    contextPath: argv[0], ...(argv[1] ? {
      envelope, envelopePath: argv[1], levelAction,
      levelActionPath: envelope && envelope.inputs && envelope.inputs.levelAction,
    } : {}),
  });
  process.stdout.write(`${JSON.stringify(result)}\n`);
  return result.valid ? 0 : 3;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = {
  CAPABILITIES, FRAMEWORKS, TASK_TYPES, SKILL_NAME_RE, validateArtifactPaths, validateResultContext, validateExecuteContext,
};
