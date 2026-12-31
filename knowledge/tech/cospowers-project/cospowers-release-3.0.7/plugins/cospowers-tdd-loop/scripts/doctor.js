#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { validateTasks } = require('./validate_tasks');
const { projectLayout } = require('./tdd_paths');
const {
  validateConfig, checkerManifest, resolveProjectInputs, validateProjectConfigAssets,
} = require('./level_manager');

const PLUGIN_ROOT = path.resolve(__dirname, '..');
const PUBLIC_SKILLS = Object.freeze([
  'cos-tdd-init', 'cos-tdd-development', 'cos-code-review', 'cos-merge-branch', 'qianliu-tp',
]);
const INTERNAL_SKILLS = Object.freeze([
  'auto-test', 'auto-test-claw', 'auto-test-mcp', 'auto-test-rf',
  'code-lint-check', 'code-lint-fix', 'code-sdl-check', 'code-sdl-fix',
  'cos-tdd-coding', 'execute-tdd-loop', 'ferret', 'level-manager',
  'pev-tdd-loop', 'plan-tdd-loop', 'qianliu-aitest', 'qianliu-ci',
  'tdd-loop', 'verify-tdd-loop',
]);
const SKILL_VISIBILITY = new Map([
  ...PUBLIC_SKILLS.map((name) => [name, 'public']),
  ...INTERNAL_SKILLS.map((name) => [name, 'internal']),
]);
const TEST_CONFIG_FIELDS = Object.freeze({
  mcp: [
    'mcp.testbed.ip',
    'mcp.testbed.root_dir',
  ],
  mcpQianliu: [
    'mcp.tp_task.project_id',
    'mcp.tp_task.version_id',
    'mcp.tp_task.ai_testcase_task_id',
    'mcp.tp_task.testbed_name',
    'mcp.tp_task.exec_host_name',
  ],
  rf: ['rf.testbed.ip', 'rf.testbed.root_dir', 'rf.workflow.casedir'],
  claw: ['claw.product', 'claw.branch', 'claw.cases.ids'],
});

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument: ${argv[i]}`);
    const key = argv[i].slice(2);
    if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error(`missing value for --${key}`);
    options[key] = argv[++i];
  }
  if (!options.project) throw new Error('usage: doctor.js --project <path> [--config <path>] [--tasks <path>] [--workflow-run-id <id>]');
  return options;
}

function yamlScalar(text, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = text.match(new RegExp(`^\\s*${escaped}:\\s*(?:["']([^"']*)["']|([^#\\s][^#]*?))\\s*(?:#.*)?$`, 'm'));
  return match ? (match[1] !== undefined ? match[1] : match[2]).trim() : '';
}

function yamlPathScalar(text, dottedPath) {
  const target = dottedPath.split('.');
  const stack = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const match = line.match(/^(\s*)([A-Za-z0-9_-]+):(?:\s*(.*?))?\s*(?:#.*)?$/);
    if (!match) continue;
    const indent = match[1].replace(/\t/g, '  ').length;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const keys = [...stack.map((item) => item.key), match[2]];
    const raw = (match[3] || '').trim();
    if (keys.length === target.length && keys.every((key, index) => key === target[index])) {
      return raw.replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, (_, double, single) => double === undefined ? single : double).trim();
    }
    if (!raw) stack.push({ indent, key: match[2] });
  }
  return '';
}

function qianliuTokenStatus(home = os.homedir()) {
  const file = path.join(path.resolve(home), '.qianliu', 'config.json');
  try {
    const config = readJson(file);
    return { path: file, configured: Boolean(config && config.tp && typeof config.tp.token === 'string' && config.tp.token.trim()) };
  } catch (_) {
    return { path: file, configured: false };
  }
}

function requiredTestConfigFields(framework, levels = []) {
  const required = [...(TEST_CONFIG_FIELDS[framework] || [])];
  if (framework === 'mcp') {
    if (levels.some((level) => level === 'L2')) required.push(...TEST_CONFIG_FIELDS.mcpQianliu);
  }
  return required;
}

function validateTestConfig(file, framework, levels = []) {
  const errors = [];
  let text;
  try { text = fs.readFileSync(file, 'utf8'); }
  catch (error) { return [`testConfig unreadable: ${error.message}`]; }
  if (!text.trim()) return ['testConfig is empty'];
  const declared = yamlScalar(text, 'framework');
  if (!declared) errors.push('testConfig must declare framework');
  else if (declared !== framework) errors.push(`testConfig framework=${declared} does not match level framework=${framework}`);
  const required = requiredTestConfigFields(framework, levels);
  for (const key of required) if (!yamlPathScalar(text, key)) errors.push(`${framework} testConfig requires non-empty ${key}`);
  if (framework === 'claw' && !/^\s*env:\s*\n\s*-\s+type:\s*\S+/m.test(text)) errors.push('claw testConfig requires at least one flat env item');
  return errors;
}

function checkPluginInstall(pluginRoot = PLUGIN_ROOT) {
  const checks = [];
  const add = (id, status, message, details) => checks.push({ id, status, message, ...(details === undefined ? {} : { details }) });

  for (const [id, relative] of [
    ['install-claude', '.claude-plugin/plugin.json'],
    ['install-codex', '.codex-plugin/plugin.json'],
  ]) {
    const file = path.join(pluginRoot, ...relative.split('/'));
    try {
      readJson(file);
      add(id, 'pass', `manifest valid: ${file}`);
    } catch (error) {
      add(id, 'fail', `manifest invalid: ${file}: ${error.message}`);
    }
  }

  for (const [name, visibility] of SKILL_VISIBILITY) {
    const isPublic = visibility === 'public';
    const skillFile = path.join(pluginRoot, 'skills', name, 'SKILL.md');
    try {
      const skill = fs.readFileSync(skillFile, 'utf8');
      if (!new RegExp(`^name:\\s*${name}$`, 'm').test(skill)) throw new Error(`frontmatter name must be ${name}`);
      const userInvocableFalse = /^user-invocable:\s*false$/m.test(skill);
      if (isPublic && userInvocableFalse) throw new Error('public Skill is marked user-invocable: false');
      if (!isPublic && !userInvocableFalse) throw new Error('internal Skill must set user-invocable: false');
      add(`install-skill-${name}`, 'pass', `${visibility} Skill valid: ${skillFile}`);
    } catch (error) {
      add(`install-skill-${name}`, 'fail', `${visibility} Skill invalid: ${skillFile}: ${error.message}`);
    }

    const agentFile = path.join(pluginRoot, 'skills', name, 'agents', 'openai.yaml');
    try {
      const metadata = fs.readFileSync(agentFile, 'utf8');
      if (!/^interface:\s*$/m.test(metadata)) throw new Error('missing interface mapping');
      for (const field of ['display_name', 'short_description']) {
        if (!new RegExp(`^\\s+${field}:\\s*\\S`, 'm').test(metadata)) throw new Error(`missing interface.${field}`);
      }
      const implicitInvocationFalse = /allow_implicit_invocation:\s*false/.test(metadata);
      if (isPublic) {
        if (!/^\s+default_prompt:\s*\S/m.test(metadata)) throw new Error('missing interface.default_prompt');
        if (!metadata.includes(`$${name}`)) throw new Error(`default_prompt must invoke $${name}`);
        if (implicitInvocationFalse) throw new Error('public Skill disables implicit invocation');
      } else if (!implicitInvocationFalse) {
        throw new Error('internal Skill must disable implicit invocation');
      }
      add(`install-agent-${name}`, 'pass', `${visibility} Skill metadata valid: ${agentFile}`);
    } catch (error) {
      add(`install-agent-${name}`, 'fail', `${visibility} Skill metadata invalid: ${agentFile}: ${error.message}`);
    }
  }

  const coverageReference = path.join(pluginRoot, 'skills', 'cos-code-review', 'references', 'coverage-tools.md');
  try {
    if (!fs.readFileSync(coverageReference, 'utf8').trim()) throw new Error('file is empty');
    add('install-coverage-reference', 'pass', `coverage reference valid: ${coverageReference}`);
  } catch (error) {
    add('install-coverage-reference', 'fail', `coverage reference invalid: ${coverageReference}: ${error.message}`);
  }

  const sourceIdentity = path.join(pluginRoot, 'skills', 'cos-code-review', 'scripts', 'source_identity.js');
  for (const [id, script] of [
    ['install-source-identity', sourceIdentity],
    ['install-review-scope', path.join(pluginRoot, 'skills', 'cos-code-review', 'scripts', 'review_scope.js')],
    ['install-subrepos', path.join(pluginRoot, 'skills', 'cos-code-review', 'scripts', 'subrepos.js')],
  ]) {
    try {
      fs.accessSync(script, fs.constants.R_OK);
      const syntax = spawnSync(process.execPath, ['--check', script], { encoding: 'utf8' });
      if (syntax.error) throw syntax.error;
      if (syntax.status !== 0) throw new Error((syntax.stderr || syntax.stdout).trim() || `node --check exited ${syntax.status}`);
      add(id, 'pass', `code review support script valid: ${script}`);
    } catch (error) {
      add(id, 'fail', `code review support script invalid: ${script}: ${error.message}`);
    }
  }

  return checks;
}

function runDoctor(options) {
  const checks = [];
  const add = (id, status, message, details) => checks.push({ id, status, message, ...(details === undefined ? {} : { details }) });
  let projectRoot = path.resolve(options.project);

  for (const check of checkPluginInstall()) add(check.id, check.status, check.message, check.details);

  let projectStat = null;
  try { projectStat = fs.statSync(projectRoot); } catch (_) { /* handled below */ }
  if (!projectStat || !projectStat.isDirectory()) {
    add('project', 'fail', `project directory not found: ${projectRoot}`);
    return { ok: false, projectRoot, checks, summary: { pass: checks.filter((item) => item.status === 'pass').length, warn: 0, fail: checks.filter((item) => item.status === 'fail').length } };
  }
  projectRoot = fs.realpathSync(projectRoot);
  add('project', 'pass', `project directory found: ${projectRoot}`);
  try {
    fs.accessSync(projectRoot, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK);
    add('permissions', 'pass', 'project root is readable, writable and searchable');
  } catch (error) { add('permissions', 'fail', `project permissions are insufficient: ${error.message}`); }

  let projectInputs = null;
  let tasksPath = null;
  const runId = options['workflow-run-id'] || options.workflowRunId;
  if (runId) {
    try {
      projectInputs = resolveProjectInputs({ projectRoot, workflowRunId: runId, configPath: options.config, tasksPath: options.tasks });
      add('init-receipt', 'pass', `cos-tdd-init receipt valid: ${projectInputs.initReceiptPath}`);
    } catch (error) {
      add('init-receipt', 'fail', error.message);
    }
  } else {
    add('init-receipt', 'skipped', 'skip run-scoped receipt binding; pass --workflow-run-id to check output/<run>/init-result.json');
  }
  const layout = projectLayout(projectRoot);
  if (projectInputs) {
    tasksPath = projectInputs.tasksPath;
    if (!fs.existsSync(tasksPath)) add('tasks', 'fail', `frozen tasks.json not found: ${tasksPath}`);
    else {
      try {
        const result = validateTasks(readJson(tasksPath), { projectRoot });
        add('tasks', result.valid ? 'pass' : 'fail', result.valid ? `tasks valid: ${tasksPath}` : 'tasks contract failed', result.valid ? { digest: result.digest, taskCount: result.order.length } : result.errors);
        if (result.valid && result.warnings && result.warnings.length) {
          add('tasks-absolute-paths', 'warn', 'frozen tasks reference absolute paths; accepted with warning (contract expects project-relative)', { warnings: result.warnings });
        }
      } catch (error) { add('tasks', 'fail', `tasks unreadable: ${error.message}`); }
    }
  } else {
    add('tasks', 'skipped', 'skip frozen tasks check; pass --workflow-run-id to check input/<run>/tasks.json');
  }

  const configPath = projectInputs ? projectInputs.configPath : layout.configPath;
  let config = null;
  if (!fs.existsSync(configPath)) add('config', 'fail', `project config not found: ${configPath}; run cos-tdd-init`);
  else {
    try {
      config = readJson(configPath);
      validateConfig(config);
      if (projectInputs) validateProjectConfigAssets(config, projectInputs);
      add('config', 'pass', projectInputs ? `config valid: ${configPath}` : `config valid: ${configPath} (receipt binding skipped; pass --workflow-run-id)`, { levels: config.levels, checkerRoots: config.checkerRoots });
    } catch (error) {
      config = null;
      add('config', 'fail', `config contract failed: ${error.message}`);
    }
  }

  if (config) {
    for (const level of config.levels) {
      const input = config.levelInputs[level];
      const gatePath = path.isAbsolute(input.gate) ? path.resolve(input.gate) : path.resolve(projectRoot, input.gate);
      let gate;
      try {
        gate = readJson(gatePath);
        if (!Array.isArray(gate.required) || !gate.required.length || !Number.isInteger(gate.max_rounds) || gate.max_rounds < 1) throw new Error('required must be non-empty and max_rounds must be a positive integer');
        add(`gate-${level}`, 'pass', `${level} gate valid: ${gatePath}`);
      } catch (error) {
        add(`gate-${level}`, 'fail', `${level} gate invalid: ${error.message}`);
        continue;
      }
      try {
        const manifest = checkerManifest(PLUGIN_ROOT, projectRoot, gate, config.checkerRoots);
        const syntaxErrors = [];
        for (const checker of manifest) {
          try { fs.accessSync(checker.path, fs.constants.R_OK | (checker.kind === 'verifier' ? fs.constants.X_OK : 0)); }
          catch (error) { syntaxErrors.push(`${checker.checker} is not readable/executable as required: ${error.message}`); }
          if (checker.kind === 'verifier') {
            const syntax = spawnSync('sh', ['-n', checker.path], { encoding: 'utf8' });
            if (syntax.status !== 0) syntaxErrors.push(`${checker.checker} shell syntax: ${(syntax.stderr || syntax.stdout).trim()}`);
          }
        }
        add(`checkers-${level}`, syntaxErrors.length ? 'fail' : 'pass', syntaxErrors.length ? `${level} checker validation failed` : `${level} required checkers resolved`, syntaxErrors.length ? syntaxErrors : manifest);
      } catch (error) { add(`checkers-${level}`, 'fail', error.message); }

      const execute = input.execute;
      const usesTesting = execute.initialTaskType === 'testing' || execute.retryTaskType === 'testing';
      if (usesTesting) {
        if (execute.framework === 'auto') {
          add(`test-${level}`, 'fail', `${level} must use an explicit mcp, rf or claw framework; auto detection is not allowed during TDD execution`);
        } else if (execute.framework) {
          const testConfigPath = execute.testConfig ? (path.isAbsolute(execute.testConfig) ? path.resolve(execute.testConfig) : path.resolve(projectRoot, execute.testConfig)) : null;
          const errors = testConfigPath ? validateTestConfig(testConfigPath, execute.framework, [level]) : [];
          add(`test-${level}`, errors.length ? 'fail' : 'pass', errors.length ? `${level} test configuration failed` : `${level} test configuration valid`, errors.length ? errors : { framework: execute.framework, testConfig: testConfigPath });
        } else {
          add(`test-${level}`, 'warn', `${level} uses testing without framework/testConfig; test-Lx 未显式配置时回退 auto-test（auto-test 需要 framework，或改用自定义 test skill）`);
        }
      } else add(`test-${level}`, 'pass', `${level} does not dispatch testing`);
    }

    const qianliuLevels = config.levels.filter((level) => level === 'L2'
      && config.levelInputs[level].execute
      && config.levelInputs[level].execute.framework === 'mcp');
    if (qianliuLevels.length) {
      const token = qianliuTokenStatus(options.home);
      add('qianliu-token', token.configured ? 'pass' : 'fail', token.configured
        ? `TP token configured for ${qianliuLevels.join(', ')}: ${token.path}`
        : `TP token missing for ${qianliuLevels.join(', ')}: set tp.token in ${token.path}`);
    }
  }

  const git = spawnSync('git', ['-C', projectRoot, 'status', '--porcelain'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (git.status === 0) add('source-identity', 'warn', git.stdout.trim() ? 'Git workspace is dirty; sourceIdentity must include tracked, untracked and dirty content' : 'Git workspace is clean; use a tree/content digest, not only a branch name');
  else add('source-identity', 'warn', 'Git status unavailable; provide a deterministic content manifest digest as sourceIdentity');

  const summary = {
    pass: checks.filter((item) => item.status === 'pass').length,
    warn: checks.filter((item) => item.status === 'warn').length,
    fail: checks.filter((item) => item.status === 'fail').length,
  };
  return { ok: summary.fail === 0, projectRoot, configPath, tasksPath, checks, summary };
}

function main(argv) {
  try {
    const result = runDoctor(parseArgs(argv));
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return result.ok ? 0 : 3;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = {
  PUBLIC_SKILLS, INTERNAL_SKILLS, TEST_CONFIG_FIELDS, checkPluginInstall, parseArgs, runDoctor,
  validateTestConfig, yamlScalar, yamlPathScalar, requiredTestConfigFields, qianliuTokenStatus,
};
