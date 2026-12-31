#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { validateTasks } = require('../../../scripts/validate_tasks');
const { projectLayout } = require('../../../scripts/tdd_paths');
const { HOOKS, SKILL_NAME_RE } = require('../../../scripts/get_ext_skill');
const { QIANLIU_CI_SERVER, claudeJsonPath, ensureQianliuCiMcp } = require('../../../scripts/claude_mcp');

const LEVELS = ['L1', 'L2'];
const DEFAULT_LEVELS = ['L1'];
const CHECKERS = {
  L1: 'unit-tests',
  L2: 'functional-tests',
};
// 与 l1_task_gate.js 的 'unsafe checker name' 同一条规则：名字直接拼进脚本文件名与 gate.required
const CHECKER_NAME_RE = /^[a-zA-Z0-9_-]+$/;
const FRAMEWORKS = new Set(['auto', 'mcp', 'rf', 'claw']);
const DEFAULT_FINALLY_SKILL = 'cospowers-tdd-loop:cos-code-review';
const AUTO_TEST_SKILL = 'cospowers-tdd-loop:auto-test';
const AUTO_TEST_FRAMEWORKS = new Set(['mcp', 'rf', 'claw']);
const DEFAULT_GO_CONCURRENCY = 2;
const DEFAULT_MAX_PARALLEL_TASKS = 3;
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
const CONFIRMED_BY_VALUES = ['user', 'autorun'];
const LEVELS_FROM_VALUES = ['explicit', 'inherited', 'default'];
// 只有 apply 接受的确认留痕参数（kebab → options 字段名）；不进 planCore，只落到 receipt.confirmation
const APPLY_ONLY_OPTIONS = Object.freeze({
  'confirmed-by': 'confirmedBy',
  'autorun-source': 'autorunSource',
  'levels-from': 'levelsFrom',
  'resolve-reason': 'resolveReason',
});
const TEST_CONFIRMATIONS = {
  auto: '确认项目只能识别出一个测试框架；若存在歧义请改为 rf、mcp 或 claw',
  rf: '确认并补齐 rf.testbed.ip、SSH 凭据/端口/远程根目录、rf.workflow.casedir',
  mcp: '确认并补齐 MCP 测试床与 L2 所需的 TP 任务参数',
  claw: '确认并补齐 claw.product、branch、扁平 env[] 项以及 claw.cases.ids',
};

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(canonical(value), 'utf8').digest('hex')}`;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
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

function requiredTestConfigFields(framework, levels = []) {
  const required = [...(TEST_CONFIG_FIELDS[framework] || [])];
  if (framework === 'mcp') {
    if (levels.some((level) => level === 'L2')) required.push(...TEST_CONFIG_FIELDS.mcpQianliu);
  }
  return required;
}

function missingTestConfigFields(file, framework, levels = []) {
  const required = requiredTestConfigFields(framework, levels);
  if (!required.length) return [];
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) { return required.slice(); }
  return required.filter((field) => !yamlPathScalar(text, field));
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

function atomicWrite(file, content, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = path.join(path.dirname(file), `.cos-tdd-init-${process.pid}-${Date.now()}.tmp`);
  fs.writeFileSync(temp, content, 'utf8');
  fs.renameSync(temp, file);
  if (mode !== undefined) fs.chmodSync(file, mode);
}

function commandForPackageScript(manager, script) {
  if (manager === 'yarn') return `yarn ${script}`;
  if (manager === 'pnpm') return `pnpm run ${script}`;
  if (manager === 'bun') return `bun run ${script}`;
  return script === 'test' ? 'npm test' : `npm run ${script}`;
}

function firstScript(scripts, names) {
  return names.find((name) => typeof scripts[name] === 'string' && scripts[name].trim() !== '');
}

// package.json 脚本按首 token 映射 runner：只有 node --test / jest / vitest 能按路径段精确选测，
// 其它脚本（mocha、cross-env 包一层等）归 node-other，走 project 档。
function packageScriptRunner(script) {
  const tokens = String(script || '').trim().split(/\s+/);
  if (tokens[0] === 'node' && tokens[1] === '--test') return 'node-test';
  if (tokens[0] === 'jest') return 'jest';
  if (tokens[0] === 'vitest') return 'vitest';
  return 'node-other';
}

function detectCommands(projectRoot) {
  const result = {};
  const packageFile = path.join(projectRoot, 'package.json');
  if (fs.existsSync(packageFile)) {
    const pkg = readJson(packageFile);
    const scripts = pkg.scripts || {};
    const manager = fs.existsSync(path.join(projectRoot, 'pnpm-lock.yaml')) ? 'pnpm'
      : fs.existsSync(path.join(projectRoot, 'yarn.lock')) ? 'yarn'
        : fs.existsSync(path.join(projectRoot, 'bun.lockb')) || fs.existsSync(path.join(projectRoot, 'bun.lock')) ? 'bun' : 'npm';
    const candidates = {
      L1: ['test:unit', 'test:units', 'test'],
      L2: ['test:functional', 'test:component', 'test:components'],
    };
    const fallback = firstScript(scripts, ['test']);
    for (const level of LEVELS) {
      const selected = firstScript(scripts, candidates[level]);
      const script = selected || fallback;
      if (script) result[level] = {
        command: commandForPackageScript(manager, script),
        source: `package.json#scripts.${script}`,
        confidence: selected && (level === 'L1' || selected !== 'test') ? 'high' : 'low',
        runner: packageScriptRunner(scripts[script]),
        scriptTokens: String(scripts[script] || '').trim().split(/\s+/),
      };
    }
  }

  if (!Object.keys(result).length && (fs.existsSync(path.join(projectRoot, 'pyproject.toml')) || fs.existsSync(path.join(projectRoot, 'pytest.ini')) || fs.existsSync(path.join(projectRoot, 'tests')))) {
    const dirs = { L1: ['tests/unit'], L2: ['tests/functional', 'tests/component'] };
    for (const level of LEVELS) {
      const found = dirs[level].find((dir) => fs.existsSync(path.join(projectRoot, dir)));
      result[level] = found
        ? { command: `python -m pytest ${found}`, source: found, confidence: 'high', runner: 'pytest' }
        : { command: 'python -m pytest', source: 'Python project fallback', confidence: 'low', runner: 'pytest' };
    }
  }
  if (!Object.keys(result).length && fs.existsSync(path.join(projectRoot, 'go.mod'))) {
    for (const level of LEVELS) result[level] = { command: 'go test ./...', source: 'go.mod', confidence: level === 'L1' ? 'high' : 'low', runner: 'go' };
  }
  if (!Object.keys(result).length && fs.existsSync(path.join(projectRoot, 'Cargo.toml'))) {
    for (const level of LEVELS) result[level] = { command: 'cargo test', source: 'Cargo.toml', confidence: level === 'L1' ? 'high' : 'low', runner: 'cargo' };
  }
  if (!Object.keys(result).length && fs.existsSync(path.join(projectRoot, 'pom.xml'))) {
    for (const level of LEVELS) result[level] = { command: 'mvn test', source: 'pom.xml', confidence: level === 'L1' ? 'high' : 'low', runner: 'maven' };
  }
  if (!Object.keys(result).length && (fs.existsSync(path.join(projectRoot, 'build.gradle')) || fs.existsSync(path.join(projectRoot, 'build.gradle.kts')))) {
    for (const level of LEVELS) result[level] = { command: './gradlew test', source: 'Gradle project', confidence: level === 'L1' ? 'high' : 'low', runner: 'gradle' };
  }
  return result;
}

// writeScope 条目归一为 project-relative 的 posix 路径。绝对路径（可能反斜杠/盘符）在给出
// projectRoot 时归一为模块内相对路径；越出模块根或没有 projectRoot 时返回 null 由调用方忽略。
function projectRelativeScope(entry, projectRoot) {
  let normalized = entry;
  if (path.posix.isAbsolute(entry) || path.win32.isAbsolute(entry)) {
    if (!projectRoot) return null;
    const relative = path.relative(path.resolve(projectRoot), path.resolve(entry));
    if (path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`)) return null;
    // relative === '' 是条目就是项目根本身，归一成 '.'（Go 走 rootGo 分支），不是越界
    normalized = relative === '' ? '.' : relative.split(path.sep).join('/');
  }
  return normalized.replace(/^\.\/+/, '').replace(/\/+$/, '');
}

// 一组 writeScope 条目里 .go 文件所在的包目录：去重、剔除被祖先覆盖的子目录、排序；根目录单独用
// rootGo 标记。shellSafe 时跳过含空格等无法安全拼进 shell 串的目录（聚合 checker 命令用），
// 逐项进 spawn 的 argv 不需要这个限制。dirEntries 时无扩展名的条目按包目录收（合同允许 writeScope
// 写目录，逐 task 派生不能把这类 task 卡成报错）；聚合命令沿用只认 .go 文件的旧行为。
function goTestDirs(entries, projectRoot, { shellSafe = false, dirEntries = false } = {}) {
  const dirs = new Set();
  let rootGo = false;
  for (const entry of entries) {
    const normalized = projectRelativeScope(entry, projectRoot);
    if (normalized === null) continue;
    const isGoFile = normalized.endsWith('.go');
    const isDir = dirEntries && path.posix.extname(path.posix.basename(normalized)) === '';
    if (!isGoFile && !isDir) continue;
    if (shellSafe && !/^[A-Za-z0-9._/-]+$/.test(normalized)) continue;
    const dir = isGoFile ? path.posix.dirname(normalized) : normalized;
    if (dir === '.' || dir === '') { rootGo = true; continue; }
    dirs.add(dir);
  }
  const kept = [...dirs].filter((dir) => ![...dirs].some((other) => other !== dir && dir.startsWith(`${other}/`))).sort();
  return { dirs: kept, rootGo };
}

function aggregateGoTestCommand(tasksDocument, projectRoot) {
  const entries = [];
  for (const task of (tasksDocument && tasksDocument.tasks) || []) {
    for (const entry of task.writeScope || []) entries.push(entry);
  }
  if (!entries.length) return null;
  const { dirs, rootGo } = goTestDirs(entries, projectRoot, { shellSafe: true });
  if (dirs.length) return `go test ${dirs.map((dir) => `./${dir}/...`).join(' ')}`;
  return rootGo ? 'go test ./' : null;
}

// ---- 逐 task 单测范围（冻结副本顶层 testScopes）----
// 三档：scoped（按 writeScope 路径段推出 argv，退出码判红绿）、project（跑冻结的项目级
// checker，manager 保证独占批）、none（无 testRequirements 也无测试路径，不跑命令）。
// 只按路径段判定，不看文件是否存在。
const SCOPED_RUNNERS = new Set(['go', 'node-test', 'jest', 'vitest', 'pytest']);
const PROJECT_RUNNERS = new Set(['maven', 'gradle', 'cargo']);
const NO_RULE_RUNNERS = new Set(['node-other', 'custom']);
const RUNNERS = new Set([...SCOPED_RUNNERS, ...PROJECT_RUNNERS, ...NO_RULE_RUNNERS]);
const JS_TEST_FILE = /\.(test|spec)\./;
const TEST_PATH_RULES = {
  'node-test': { file: (name) => name.includes('.test.'), dirs: new Set(['test', 'tests']) },
  jest: { file: (name) => JS_TEST_FILE.test(name), dirs: new Set() },
  vitest: { file: (name) => JS_TEST_FILE.test(name), dirs: new Set(['__tests__', 'test', 'tests']) },
  pytest: { file: (name) => /^test_.*\.py$/.test(name) || /_test\.py$/.test(name), dirs: new Set(['tests', 'test']) },
  maven: { any: (normalized) => /(^|\/)src\/test(\/|$)/.test(normalized) },
  gradle: { any: (normalized) => /(^|\/)src\/test(\/|$)/.test(normalized) },
  cargo: { any: (normalized) => normalized.endsWith('.rs') },
};

// 末段带扩展名视为文件，否则视为目录（不访问文件系统）。
function isTestPath(runner, normalized) {
  const rule = TEST_PATH_RULES[runner];
  if (!rule) return false;
  if (rule.any) return rule.any(normalized);
  const segments = normalized.split('/');
  const base = segments[segments.length - 1];
  if (path.posix.extname(base) !== '') return rule.file(base);
  return segments.some((segment) => rule.dirs.has(segment));
}

function scopedArgv(runner, testPaths, entries, projectRoot, pmArgv, scriptTokens) {
  if (runner === 'go') {
    // 根包与子目录混合时两者都要跑：`./` 只测根包，`./<dir>/...` 测子树
    const { dirs, rootGo } = goTestDirs(entries, projectRoot, { dirEntries: true });
    const targets = [...(rootGo ? ['./'] : []), ...dirs.map((dir) => `./${dir}/...`)];
    return targets.length ? ['go', 'test', ...targets] : null;
  }
  if (runner === 'node-test') return ['node', '--test', ...testPaths];
  if (runner === 'pytest') return ['python', '-m', 'pytest', ...testPaths];
  // jest / vitest 经包管理器脚本转发；yarn 会把后续参数直接透传，不需要 `--`。
  const forward = pmArgv[0] === 'yarn' ? [] : ['--'];
  if (runner === 'jest') return [...pmArgv, ...forward, '--runTestsByPath', ...testPaths];
  // 脚本本身已是 `vitest run` 时不再追加 run，否则第二个 run 会被当成文件过滤器；
  // 只认紧跟 vitest 的 token，`vitest --mode run` 里的 run 是选项值，仍要追加子命令
  const hasRunSubcommand = scriptTokens[0] === 'vitest' && scriptTokens[1] === 'run';
  if (runner === 'vitest') return [...pmArgv, ...forward, ...(hasRunSubcommand ? [] : ['run']), ...testPaths];
  return null;
}

function deriveTestScopes(tasksDocument, { runner, checker, checkers = [checker], projectRoot, pmArgv = [], scriptTokens = [] } = {}) {
  if (!RUNNERS.has(runner)) throw new Error(`unknown L1 runner: ${runner}`);
  const warnings = [];
  const tasks = {};
  for (const task of (tasksDocument && tasksDocument.tasks) || []) {
    const needTests = Array.isArray(task.testRequirements) && task.testRequirements.length > 0;
    const entries = [];
    for (const entry of task.writeScope || []) {
      const normalized = projectRelativeScope(entry, projectRoot);
      if (normalized === null) {
        warnings.push(`${task.id}: writeScope entry outside project root ignored for test scope: ${entry}`);
        continue;
      }
      entries.push(normalized);
    }
    let testPaths = [];
    if (runner === 'go') {
      const { dirs, rootGo } = goTestDirs(entries, projectRoot, { dirEntries: true });
      testPaths = rootGo ? ['.', ...dirs] : dirs;
    } else if (!NO_RULE_RUNNERS.has(runner)) {
      testPaths = [...new Set(entries.filter((normalized) => isTestPath(runner, normalized)))].sort();
    }
    const hasTests = testPaths.length > 0;
    if (NO_RULE_RUNNERS.has(runner)) {
      tasks[task.id] = needTests
        ? { kind: 'project', testPaths: [] }
        : { kind: 'none', reason: `no testRequirements (runner ${runner} has no test path rule)` };
      continue;
    }
    if (!hasTests) {
      if (needTests) throw new Error(`${task.id} declares testRequirements but writeScope has no test path for runner ${runner}`);
      tasks[task.id] = { kind: 'none', reason: 'no testRequirements and no test path in writeScope' };
      continue;
    }
    if (PROJECT_RUNNERS.has(runner)) {
      tasks[task.id] = { kind: 'project', testPaths };
      continue;
    }
    tasks[task.id] = { kind: 'scoped', argv: scopedArgv(runner, testPaths, entries, projectRoot, pmArgv, scriptTokens), testPaths };
  }
  // 单 checker 时不写 checkers，冻结副本与旧版逐字节相同；多 checker 时 checker 仍是第一个，供旧读者使用
  return { testScopes: { runner, checker, ...(checkers.length > 1 ? { checkers } : {}), tasks }, warnings };
}

// 冻结副本是否已带本版本要求的 testScopes（3.3.4 及更早冻结的副本没有，reuse 时要按 --tasks 重冻）。
// 返回 'present' / 'missing'（文件在但没有 testScopes，即旧版冻结）/ 'absent'（文件不存在或不是合法 JSON）。
function frozenTasksTestScopesStatus(file) {
  const frozen = readExistingConfig(file);
  if (!frozen) return 'absent';
  return frozen.testScopes && typeof frozen.testScopes === 'object' && !Array.isArray(frozen.testScopes) ? 'present' : 'missing';
}
function frozenTasksHaveTestScopes(file) {
  return frozenTasksTestScopesStatus(file) === 'present';
}

// 方案 A：检测用户是否已自行设置 Go 并发上限。未设置时给出默认并发上限及等效注入 env
// （写入 config 并注入 checker/executor 的 go test），已设置时尊重用户取值、不再覆盖。
function detectGoResourceLimits(projectRoot) {
  if (!fs.existsSync(path.join(projectRoot, 'go.mod'))) return null;
  const flags = process.env.GOFLAGS || '';
  const gmp = process.env.GOMAXPROCS || '';
  const pMatch = flags.match(/(^|\s)-p=(\d+)/);
  const cappedByUser = Boolean(pMatch) || /^\d+$/.test(gmp);
  const concurrency = pMatch ? Number(pMatch[2]) : /^\d+$/.test(gmp) ? Number(gmp) : DEFAULT_GO_CONCURRENCY;
  const env = {};
  if (!cappedByUser) {
    env.GOFLAGS = flags.trim() ? `${flags.trim()} -p=${concurrency}` : `-p=${concurrency}`;
    env.GOMAXPROCS = String(concurrency);
  }
  return { concurrency, env, fromEnv: cappedByUser };
}

function isInside(parent, file) {
  const relative = path.relative(parent, file);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}
function relativeProjectPath(projectRoot, absolute) {
  const rel = path.relative(path.resolve(projectRoot), path.resolve(absolute));
  if (rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return path.resolve(absolute);
  return rel.split(path.sep).join('/');
}
function defaultExtensions(overrides = {}, levels = ['L1']) {
  const selected = new Set(levels);
  return {
    'pre-L1': overrides['pre-L1'] ?? null,
    'post-L1': overrides['post-L1'] ?? null,
    'finally-L1': selected.has('L2') ? null : DEFAULT_FINALLY_SKILL,
    'pre-L2': overrides['pre-L2'] ?? null,
    'test-L2': overrides['test-L2'] ?? null,
    'post-L2': overrides['post-L2'] ?? null,
    'finally-L2': DEFAULT_FINALLY_SKILL,
  };
}

const USER_CONFIG_FIELDS = ['maxTotalRounds', 'stagnationLimit', 'extensions', 'resourceLimits'];
const MACHINE_CONFIG_FIELDS = ['protocolVersion', 'levels', 'checkerRoots', 'levelInputs'];

function readExistingConfig(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch (_) {
    return null;
  }
}

function preservableField(field, value) {
  if (value === undefined) return false;
  if (field === 'extensions' || field === 'resourceLimits') return Boolean(value && typeof value === 'object' && !Array.isArray(value));
  return Number.isInteger(value) && value > 0;
}

function resolveAutoTestFramework(options, existingConfig, skillOverrides) {
  const requestedTestL2 = skillOverrides['test-L2'];
  const existingTestL2 = existingConfig && existingConfig.extensions ? existingConfig.extensions['test-L2'] : undefined;
  const effectiveTestL2 = requestedTestL2 !== undefined ? requestedTestL2 : existingTestL2;
  const effectiveSingle = Array.isArray(effectiveTestL2)
    ? (effectiveTestL2.length === 1 ? effectiveTestL2[0] : null)
    : effectiveTestL2;
  const autoTestSelected = effectiveSingle === AUTO_TEST_SKILL;
  const existingL2Execute = existingConfig && existingConfig.levelInputs && existingConfig.levelInputs.L2
    && existingConfig.levelInputs.L2.execute;
  const inherited = requestedTestL2 === undefined && autoTestSelected && existingL2Execute
    && AUTO_TEST_FRAMEWORKS.has(existingL2Execute.framework) ? existingL2Execute.framework : undefined;
  return { autoTestSelected, framework: options.framework !== undefined ? options.framework : inherited };
}

function buildLevelInputs(levels, projectRoot, paths, framework = null, autoTestConfigPath = null) {
  const levelInputs = {};
  for (const level of levels) {
    const isTesting = level === 'L2';
    const execute = { initialTaskType: isTesting ? 'testing' : 'coding', retryTaskType: 'coding' };
    if (isTesting && framework) {
      execute.framework = framework;
      execute.testConfig = relativeProjectPath(projectRoot, autoTestConfigPath);
    }
    levelInputs[level] = { gate: relativeProjectPath(projectRoot, paths.gates[level]), execute };
  }
  return levelInputs;
}

function defaultConfig(levels, projectRoot, paths, checkerRoot, resourceLimits, extensionOverrides, framework = null, autoTestConfigPath = null) {
  return {
    protocolVersion: '3.0',
    levels,
    maxTotalRounds: Math.max(3, levels.length * 3),
    stagnationLimit: 2,
    checkerRoots: [relativeProjectPath(projectRoot, checkerRoot)],
    extensions: defaultExtensions(extensionOverrides, levels),
    levelInputs: buildLevelInputs(levels, projectRoot, paths, framework, autoTestConfigPath),
    resourceLimits,
  };
}

function preservedNoRun(levels, existing) {
  const result = {};
  for (const level of levels || []) {
    const execute = existing && existing.levelInputs && existing.levelInputs[level] && existing.levelInputs[level].execute;
    if (execute && typeof execute.noRun === 'boolean') result[level] = execute.noRun;
  }
  return result;
}

function mergeConfig(existing, generated, { extensionOverrides } = {}) {
  const merged = { ...generated };
  const hasOverrides = Boolean(extensionOverrides && Object.keys(extensionOverrides).length);
  for (const field of USER_CONFIG_FIELDS) {
    if (field === 'extensions' && hasOverrides) {
      merged[field] = { ...generated.extensions, ...existing.extensions, ...extensionOverrides };
      continue;
    }
    if (preservableField(field, existing[field])) merged[field] = existing[field];
  }
  for (const [level, noRun] of Object.entries(preservedNoRun(generated.levels, existing))) {
    if (merged.levelInputs && merged.levelInputs[level]) merged.levelInputs[level].execute.noRun = noRun;
  }
  return merged;
}

function normalizeLevels(value) {
  const levels = value ? value.split(',').map((item) => item.trim()).filter(Boolean) : DEFAULT_LEVELS.slice();
  if (!levels.length || levels.some((level) => !LEVELS.includes(level)) || new Set(levels).size !== levels.length) throw new Error('--levels must contain unique comma-separated L1-L2 values');
  const canonical = LEVELS.filter((level) => levels.includes(level));
  // L1 与 L2 可独立选择：--levels L2 只跑功能测试（基线源码须已实现），不再自动补 L1；完整 TDD 流程显式传 L1,L2。
  return canonical;
}

// `Lx=<cmd>` 是该 Level 的默认 checker（unit-tests / functional-tests）；`Lx:<name>=<cmd>` 显式命名。
// 同一 Level 可声明多个（C++ + Go 混合工程各一个），按传参顺序排列，每个生成独立脚本、独立 fragment。
function parseCommandOverrides(values) {
  const overrides = {};
  for (const raw of values || []) {
    const separator = raw.indexOf('=');
    if (separator < 1) throw new Error('--checker-command must use Lx=<command> or Lx:<name>=<command>');
    const target = raw.slice(0, separator);
    const colon = target.indexOf(':');
    const level = colon < 0 ? target : target.slice(0, colon);
    const name = colon < 0 ? CHECKERS[level] : target.slice(colon + 1);
    const command = raw.slice(separator + 1).trim();
    if (!LEVELS.includes(level) || !command) throw new Error('--checker-command must use L1-L2=<non-empty command>');
    if (!CHECKER_NAME_RE.test(name)) throw new Error(`--checker-command checker name must match ${CHECKER_NAME_RE}: ${target}`);
    overrides[level] = overrides[level] || [];
    if (overrides[level].some((entry) => entry.name === name)) throw new Error(`--checker-command declares ${level}/${name} twice`);
    overrides[level].push({ name, command });
  }
  return overrides;
}

function parseSkillOverrides(values) {
  const overrides = {};
  for (const hook of Object.keys(values || {})) {
    if (!HOOKS.has(hook) || !/^(pre|test|post)-L[1-2]$/.test(hook)) {
      throw new Error(`--${hook} is not a supported skill hook; use --pre-Lx/--test-Lx/--post-Lx`);
    }
    const raw = values[hook];
    const list = Array.isArray(raw) ? raw : (raw === undefined || raw === null ? [] : [raw]);
    if (!list.length) continue;
    if (list.some((skill) => typeof skill !== 'string' || !SKILL_NAME_RE.test(skill))) {
      throw new Error(`${hook} must be a skill name or an array of skill names`);
    }
    if (new Set(list).size !== list.length) throw new Error(`${hook} must not contain duplicate skills`);
    overrides[hook] = list.length === 1 ? list[0] : list.slice();
  }
  return overrides;
}

function buildPlan(options) {
  if (typeof options.workflowRunId !== 'string' || options.workflowRunId.trim() === '') {
    throw new Error('--workflow-run-id <run> is required; provide the stable run id that names input/<run>/ and output/<run>/ (e.g. 2026-09-01-quota-calc-02). Keep it unchanged across plan/apply/resume; start a new run with a new id');
  }
  const projectRoot = fs.realpathSync(path.resolve(options.project));
  const stat = fs.statSync(projectRoot);
  if (!stat.isDirectory()) throw new Error(`project is not a directory: ${projectRoot}`);
  const layout = projectLayout(projectRoot, options.workflowRunId);
  const existingConfig = fs.existsSync(layout.configPath) ? readExistingConfig(layout.configPath) : null;
  const skillOverrides = parseSkillOverrides(options.skillOverrides);
  const explicitChange = Boolean(options.force)
    || Boolean(options.refreshCheckers)
    || options.levels !== undefined
    || Boolean(options.checkerCommands && options.checkerCommands.length)
    || Object.keys(skillOverrides).length > 0;
  // 3.3.4 及更早冻结的副本没有 testScopes；选了 L1 时不能复用，要带 --tasks 重冻（D4 迁移）。
  let reuseBlockedByTestScopes = false;
  if (existingConfig && !explicitChange && fs.existsSync(layout.initReceiptPath)) {
    const staleLevels = (existingConfig.levels || []).filter((level) => !LEVELS.includes(level));
    const staleHooks = Object.keys(existingConfig.extensions || {}).filter((hook) => !HOOKS.has(hook));
    if (staleLevels.length || staleHooks.length) {
      throw new Error(`existing config still contains removed levels/hooks (${[...staleLevels, ...staleHooks].join(', ')}); re-run with --levels L1[,L2] and configure --test-L2`);
    }
    const needsTestScopes = (existingConfig.levels || []).includes('L1');
    const frozenStatus = needsTestScopes ? frozenTasksTestScopesStatus(layout.tasksPath) : 'present';
    if (frozenStatus === 'present') {
      const reusePlan = {
        protocolVersion: '3.0', projectRoot, reuse: true,
        configPath: layout.configPath, tasksPath: layout.tasksPath,
      };
      return {
        ...reusePlan,
        planDigest: digest(reusePlan),
        requiresConfirmation: true,
        existingOutputs: [],
        confirmations: [{
          id: 'reuse',
          message: '检测到已有配置，直接复用本地 config 与 rules，不重新生成；任何变更请显式传 --levels / --pre|test|post-Lx / --checker-command / --refresh-checkers / --force',
        }],
      };
    }
    // 只有「文件在、缺 testScopes」才是旧版冻结；文件不存在/损坏沿用原来的 --tasks 文案
    reuseBlockedByTestScopes = frozenStatus === 'missing';
  }
  const levels = options.levels !== undefined
    ? normalizeLevels(options.levels)
    : (existingConfig && Array.isArray(existingConfig.levels) && existingConfig.levels.length
      ? normalizeLevels(existingConfig.levels.join(','))
      : normalizeLevels(undefined));
  const autoTest = resolveAutoTestFramework(options, existingConfig, skillOverrides);
  const framework = autoTest.framework || null;
  if (framework !== null && !AUTO_TEST_FRAMEWORKS.has(framework)) {
    throw new Error('--framework must be mcp, rf or claw (auto detection is not allowed during TDD execution)');
  }
  if (levels.includes('L2') && autoTest.autoTestSelected && framework === null) {
    throw new Error(`--test-L2 ${AUTO_TEST_SKILL} requires --framework mcp|rf|claw`);
  }
  if (framework !== null && !(levels.includes('L2') && autoTest.autoTestSelected)) {
    throw new Error('--framework only applies to L2 with --test-L2 cospowers-tdd-loop:auto-test');
  }
  const detected = detectCommands(projectRoot);
  const overrides = parseCommandOverrides(options.checkerCommands);
  const checkerRoot = layout.checkerRoot;
  const testConfigPath = framework !== null ? layout.autoTestConfigPath : null;
  const generateTestConfig = framework !== null;
  if (!options.tasks) {
    throw new Error(reuseBlockedByTestScopes
      ? `frozen tasks lack testScopes (frozen by plugin < 3.3.5): ${layout.tasksPath}; rerun with --tasks <upstream tasks.json> to re-freeze, then resume or start a new workflowRunId`
      : '--tasks is required; explicitly provide the frozen upstream tasks.json');
  }
  const tasksInput = path.resolve(options.tasks);
  if (!fs.existsSync(tasksInput)) throw new Error(`--tasks input does not exist: ${tasksInput}`);
  const tasksDocument = readJson(tasksInput);
  const taskCheck = validateTasks(tasksDocument, { projectRoot });
  if (!taskCheck.valid) throw new Error(`tasks contract failed: ${taskCheck.errors.join('; ')}`);
  const scopedGoCommand = aggregateGoTestCommand(tasksDocument, projectRoot);
  // 每个 Level 的 checker 列表（有序）：kind=command 跑命令，kind=brief 读 execute brief
  const checkers = {};
  for (const level of levels) {
    if (overrides[level]) {
      checkers[level] = overrides[level].map(({ name, command }) => ({ name, kind: 'command', command, source: 'user override', confidence: 'confirmed' }));
      continue;
    }
    if (level === 'L2') {
      // L2 gate 默认 brief 型：PASS 由 execute 阶段产出的 execute-brief.json 决定，不再重跑本地命令。
      // 仅当显式 --checker-command 'L2=<cmd>' 时走命令型（opt-in 兼容旧行为）。
      checkers[level] = [{ name: CHECKERS[level], kind: 'brief' }];
      continue;
    }
    const suggestion = detected[level];
    if (!suggestion) throw new Error(`no checker command detected for ${level}; rerun with --checker-command ${level}=<command>`);
    const entry = detected[level].source === 'go.mod' && scopedGoCommand
      ? { command: scopedGoCommand, source: 'tasks.json#writeScope', confidence: 'high' }
      : suggestion;
    checkers[level] = [{ name: CHECKERS[level], kind: 'command', ...entry }];
  }
  // 兼容字段：checkerCommands[level] 是该 Level 第一个命令型 checker，briefCheckers 是没有命令型 checker 的 Level
  const checkerCommands = {};
  const briefCheckers = [];
  for (const level of levels) {
    const first = checkers[level].find((entry) => entry.kind === 'command');
    if (!first) { briefCheckers.push(level); continue; }
    const { name, kind, ...rest } = first;
    checkerCommands[level] = rest;
  }
  // L1 逐 task 单测范围：runner 沿用 detectCommands 的探测结果，用户 --checker-command 覆盖即 custom；
  // L2-only 不生成。派生结果进 planDigest，冻结副本顶层写 testScopes。
  let testScopes = null;
  let testScopeWarnings = [];
  if (levels.includes('L1')) {
    const runner = overrides.L1 ? 'custom' : detected.L1.runner;
    const pmArgv = runner === 'jest' || runner === 'vitest' ? detected.L1.command.split(' ') : [];
    const scriptTokens = detected.L1 && Array.isArray(detected.L1.scriptTokens) ? detected.L1.scriptTokens : [];
    const names = checkers.L1.map((entry) => entry.name);
    const derived = deriveTestScopes(tasksDocument, { runner, checker: names[0], checkers: names, projectRoot, pmArgv, scriptTokens });
    testScopes = derived.testScopes;
    testScopeWarnings = derived.warnings;
  }
  const paths = {
    config: layout.configPath,
    checkerRoot,
    testConfig: testConfigPath,
    tasks: layout.tasksPath,
    initReceipt: layout.initReceiptPath,
    checkerLogRoot: layout.checkerLogRoot,
    gates: Object.fromEntries(levels.map((level) => [level, path.join(layout.gatesRoot, level, 'gate.json')])),
    checkers: Object.fromEntries(levels.map((level) => [level, checkers[level].map((entry) => path.join(checkerRoot, 'verifiers', `${entry.name}.sh`))])),
  };
  const freezeTasks = true;
  const tasksDigest = digest(fs.readFileSync(tasksInput, 'utf8'));
  const outputs = [paths.config, ...Object.values(paths.gates), ...Object.values(paths.checkers).flat()];
  if (freezeTasks) outputs.push(paths.tasks);
  if (generateTestConfig && paths.testConfig) outputs.push(paths.testConfig);
  const existingOutputs = outputs.filter((file) => fs.existsSync(file));
  const configTemplateAsset = generateTestConfig && paths.testConfig ? [paths.testConfig] : [];
  // 用户对测试命令做过选择（该 Level 显式 --checker-command，或 --refresh-checkers）时，已有的命令型 checker
  // 脚本按本次 plan 重写；gate.json 与用户自加的 checker 不在 plan 里，照旧保留。
  const rewrittenCheckers = options.force ? [] : levels.flatMap((level) => checkers[level]
    .map((entry, index) => ({ entry, file: paths.checkers[level][index] }))
    .filter(({ entry, file }) => entry.kind === 'command' && (overrides[level] || options.refreshCheckers) && fs.existsSync(file))
    .map(({ file }) => file));
  // 同样的选择下，gate.required 也要跟本次 plan 对齐：冻结的 testScopes.checker 必须在 gate.required 里，
  // 否则 L1 init 直接拒绝。去掉以前 init 生成、这次不再用的 checker，用户自加的和 gate 其它字段保留；名单不变就不碰 gate。
  const gateUpdates = options.force ? {} : Object.fromEntries(levels.flatMap((level) => {
    if (!(overrides[level] || options.refreshCheckers) || !checkers[level].some((entry) => entry.kind === 'command')) return [];
    const required = existingGateRequired(paths.gates[level]);
    if (!required) return [];
    const names = checkers[level].map((entry) => entry.name);
    const next = [
      ...required.filter((name) => names.includes(name) || !initGeneratedChecker(checkerRoot, name)),
      ...names.filter((name) => !required.includes(name)),
    ];
    return canonical(next) === canonical(required) ? [] : [[level, next]];
  }));
  const updatedGates = Object.keys(gateUpdates).map((level) => paths.gates[level]);
  const preservedAssets = options.force ? [] : [...Object.values(paths.gates), ...Object.values(paths.checkers).flat(), ...configTemplateAsset]
    .filter((file) => fs.existsSync(file) && !rewrittenCheckers.includes(file) && !updatedGates.includes(file));
  const willOverwrite = existingOutputs.filter((file) => !preservedAssets.includes(file) && !rewrittenCheckers.includes(file) && !updatedGates.includes(file));
  const goLimits = detectGoResourceLimits(projectRoot);
  const resourceLimits = {
    maxParallelTasks: DEFAULT_MAX_PARALLEL_TASKS,
    ...(goLimits ? { go: { concurrency: goLimits.concurrency, env: goLimits.env } } : {}),
  };
  const generatedConfig = defaultConfig(levels, projectRoot, paths, checkerRoot, resourceLimits, skillOverrides, framework, testConfigPath);
  const preserved = existingConfig ? USER_CONFIG_FIELDS.filter((field) => preservableField(field, existingConfig[field])) : [];
  const preservedNoRunLevels = existingConfig ? Object.keys(preservedNoRun(generatedConfig.levels, existingConfig)) : [];
  const configMerge = existingConfig && !options.force && (preserved.length || preservedNoRunLevels.length)
    ? { preserved, preservedNoRunLevels, rebuilt: [...MACHINE_CONFIG_FIELDS] }
    : null;
  const configTarget = configMerge ? mergeConfig(existingConfig, generatedConfig, { extensionOverrides: skillOverrides }) : generatedConfig;
  for (const key of Object.keys(configTarget.extensions || {})) if (!HOOKS.has(key)) delete configTarget.extensions[key];
  if (levels.includes('L2')) {
    configTarget.extensions['finally-L1'] = null;
    const testL2 = configTarget.extensions['test-L2'];
    const testL2Resolvable = Array.isArray(testL2) ? testL2.length > 0 : typeof testL2 === 'string' && testL2.trim() !== '';
    if (!testL2Resolvable) throw new Error('--test-L2 is required when L2 is selected');
  }
  const preservedResourceLimits = Boolean(configMerge && configMerge.preserved.includes('resourceLimits'));
  const effectiveLimits = configTarget.resourceLimits || { maxParallelTasks: DEFAULT_MAX_PARALLEL_TASKS };
  const resourceMessage = `L1 同层任务并发上限 ${effectiveLimits.maxParallelTasks}`
    + (preservedResourceLimits
      ? '；保留本地 resourceLimits，不覆盖'
      : effectiveLimits.go
        ? `；Go 编译并发上限 ${effectiveLimits.go.concurrency}（${goLimits.fromEnv ? '检测到 GOFLAGS/GOMAXPROCS，采用你的设置' : '未检测到 GOFLAGS/GOMAXPROCS，将注入默认并发上限'}）`
        : '');
  const skillConfirmations = levels.map((level) => {
    const parts = [];
    for (const kind of ['pre', 'test', 'post']) {
      const hook = `${kind}-${level}`;
      const value = skillOverrides[hook] !== undefined ? skillOverrides[hook]
        : (existingConfig && existingConfig.extensions ? existingConfig.extensions[hook] : undefined);
      if (value !== undefined && value !== null) parts.push(`${kind}=${JSON.stringify(value)}`);
    }
    if (level === 'L2' || parts.length) return { id: `skills-${level}`, message: `${level} 扩展技能：${parts.join(', ') || '(无)'}` };
    return null;
  }).filter(Boolean);
  // 确认项 id：Level 只有一个 checker 时沿用 `checker-L1`；多个时带名字 `checker-L1:unit-tests-go`（与 CLI 写法一致）
  const checkerTag = (level, entry) => (checkers[level].length > 1 ? `${level}:${entry.name}` : level);
  const reminderConfirmations = levels.flatMap((level) => checkers[level].map((entry, index) => {
    const tag = checkerTag(level, entry);
    const relChecker = `.cospowers/rules/6-tdd-loop/checkers/verifiers/${entry.name}.sh`;
    if (preservedAssets.includes(paths.checkers[level][index])) {
      const note = entry.kind === 'brief'
        ? '；若本脚本仍为旧命令型，启用 brief 语义需删除它后重跑该 run 的 apply（--force 会直接覆盖）'
        : '；要换测试命令请重新运行 init 并选择测试命令';
      return { id: `checker-preserve-${tag}`, message: `保留已有 ${entry.name} 校验脚本（不覆盖）${note}` };
    }
    if (entry.kind === 'brief') {
      return { id: `checker-reminder-${tag}`, message: `已计划生成 brief 型 ${entry.name}.sh：默认读取 execute brief 判 PASS，不再重跑本地命令；如需命令模式请改传 --checker-command '${level}=<cmd>'` };
    }
    return { id: `checker-reminder-${tag}`, message: `将写入 ${relChecker}，测试命令：${entry.command}；要换测试命令请重新运行 init 并选择测试命令` };
  }));
  const planCore = {
    protocolVersion: '3.0', projectRoot, levels, framework, checkers, checkerCommands, briefCheckers, paths,
    ...(options.refreshCheckers ? { refreshCheckers: true } : {}),
    ...(Object.keys(gateUpdates).length ? { gateUpdates } : {}),
    tasksInput, freezeTasks, tasksDigest, configTarget, configMerge, generateTestConfig,
    resourceLimits,
    ...(testScopes ? { testScopesDigest: digest(testScopes) } : {}),
  };
  const planDigest = digest(planCore);
  const testScopeConfirmation = testScopes
    ? [{
        id: 'test-scopes',
        message: `确认 L1 单测门按 task 冻结（runner=${testScopes.runner}）：${Object.entries(testScopes.tasks).map(([id, scope]) => (
          `${id}=${scope.kind}${scope.kind === 'scoped' ? `(${scope.argv.join(' ')})` : ''}`
        )).join('，')}${testScopeWarnings.length ? `；警告：${testScopeWarnings.join('；')}` : ''}`,
      }]
    : [];
  const runtimeRequirements = {
    framework,
    testConfig: testConfigPath,
    missingTestConfigFields: framework !== null ? missingTestConfigFields(layout.autoTestConfigPath, framework, levels) : [],
    qianliuToken: { required: framework === 'mcp' && levels.includes('L2') },
  };
  const testFrameworkConfirmation = framework !== null
    ? [{
        id: 'test-framework',
        message: `确认 test-L2=auto-test 使用 ${framework}：写入 levelInputs.L2.execute.framework=${framework} 与 testConfig=${relativeProjectPath(projectRoot, testConfigPath)}，并生成空字段 config.yaml 模板（apply 后按 doctor 补齐引擎字段/TP token）`,
      }]
    : [];
  const mcpEnsureConfirmation = framework === 'mcp'
    ? [{
        id: 'mcp-qianliu-ci',
        message: `确认 apply 将确保 ${claudeJsonPath()} 的 mcpServers 含 ${QIANLIU_CI_SERVER}（缺失自动追加），供 TP/MCP 依赖检查（auto-test-mcp 第 0 步同源）`,
      }]
    : [];
  return {
    ...planCore,
    ...(testScopes ? { testScopes } : {}),
    planDigest,
    runtimeRequirements,
    requiresConfirmation: true,
    existingOutputs,
    preservedAssets,
    rewrittenCheckers,
    willOverwrite,
    confirmations: [
      { id: 'levels', message: `确认执行 Level：${levels.join(', ')}` },
      ...levels.flatMap((level) => checkers[level].map((entry) => (entry.kind === 'brief'
        ? { id: `checker-${checkerTag(level, entry)}`, message: `确认 ${level}/${entry.name} 默认读取 execute brief 判 PASS（由 execute 阶段产物驱动，不重跑本地命令；如需命令模式用 --checker-command '${level}=<cmd>'）` }
        : { id: `checker-${checkerTag(level, entry)}`, message: `确认 ${level}/${entry.name} 使用命令：${entry.command}`, confidence: entry.confidence, source: entry.source }))),
      ...skillConfirmations,
      ...testFrameworkConfirmation,
      ...mcpEnsureConfirmation,
      { id: 'resource-limits', message: resourceMessage },
      { id: 'tasks', message: `确认冻结任务文件：${tasksInput} -> ${paths.tasks}` },
      ...testScopeConfirmation,
      ...reminderConfirmations,
      ...Object.entries(gateUpdates).map(([level, required]) => ({
        id: `gate-update-${level}`,
        message: `${level} gate.json 的 required 改为 [${required.join(', ')}]，跟本次测试命令对齐（以前 init 生成、这次不用的 checker 移出，脚本文件留着；你自加的 checker 和 max_rounds 保留）`,
      })),
      ...(configMerge && (configMerge.preserved.length || configMerge.preservedNoRunLevels.length)
        ? [{
            id: 'merge-config',
            message: `检测到已有配置；将保留用户字段：${configMerge.preserved.join(', ')}${configMerge.preservedNoRunLevels.length ? `，保留 ${configMerge.preservedNoRunLevels.join(', ')} 的 execute.noRun` : ''}${Object.keys(skillOverrides).length ? `，extensions 按钩子合并并应用新技能：${Object.keys(skillOverrides).join(', ')}` : ''}，重新生成机器字段：${configMerge.rebuilt.join(', ')}（含 tasks 资产）${preservedAssets.length ? `；保留已有 gate/Checker 规则文件（${preservedAssets.length} 个），不覆盖` : ''}`,
          }] : []),
      ...(willOverwrite.length && !configMerge ? [{ id: 'overwrite', message: '检测到已有输出；仅在确认替换后使用 --force' }] : []),
    ],
  };
}

function requireCheckerLogRelative(checkerLogRelative) {
  // 导出的生成器也可直接调用；日志目录必须由调用方提供。
  if (typeof checkerLogRelative !== 'string' || checkerLogRelative === '') {
    throw new Error('checkerScript/briefCheckerScript require the checker log directory relative to the project root');
  }
  return checkerLogRelative;
}

// 已有 gate.json 的 required；文件不在或读不出名单时返回 null（交给原有保留/重建逻辑）
function existingGateRequired(file) {
  if (!fs.existsSync(file)) return null;
  try {
    const gate = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(gate.required) && gate.required.every((name) => typeof name === 'string') ? gate.required : null;
  } catch (_) { return null; }
}

// init 生成的 checker 脚本都带 COS_TDD_CHECKER heredoc；没有这个标记的是用户自己写的
function initGeneratedChecker(checkerRoot, name) {
  if (!CHECKER_NAME_RE.test(name)) return false;
  const file = path.join(checkerRoot, 'verifiers', `${name}.sh`);
  try { return fs.readFileSync(file, 'utf8').includes("<<'COS_TDD_CHECKER'"); } catch (_) { return false; }
}

function checkerScript(checker, command, goEnv, checkerLogRelative) {
  return `#!/bin/sh
exec node - "\${1:-.}" <<'COS_TDD_CHECKER'
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const checker = ${JSON.stringify(checker)};
const command = ${JSON.stringify(command)};
const goEnv = ${JSON.stringify(goEnv)};
const projectRoot = path.resolve(process.argv[2] || '.');
const logDir = path.join(projectRoot, ${JSON.stringify(requireCheckerLogRelative(checkerLogRelative))});
fs.mkdirSync(logDir, { recursive: true });
const logPath = path.join(logDir, checker + '.log');
const run = spawnSync(command, { cwd: projectRoot, shell: true, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: { ...process.env, ...goEnv } });
fs.writeFileSync(logPath, (run.stdout || '') + (run.stderr || ''), 'utf8');
const pass = run.status === 0 && !run.error;
const findings = pass ? [] : [run.error ? run.error.message : 'command exited with status ' + run.status, 'log: ' + logPath];
process.stdout.write(JSON.stringify({ checker, pass, findings, command, logPath }) + '\\n');
COS_TDD_CHECKER
`;
}

function briefCheckerScript(checker, checkerLogRelative) {
  return `#!/bin/sh
exec node - "\${1:-.}" "$2" "$3" "$4" <<'COS_TDD_CHECKER'
'use strict';
const fs = require('fs');
const path = require('path');
const checker = ${JSON.stringify(checker)};
const projectRoot = path.resolve(process.argv[2] || '.');
const briefPath = process.argv[5];
const logDir = path.join(projectRoot, ${JSON.stringify(requireCheckerLogRelative(checkerLogRelative))});
fs.mkdirSync(logDir, { recursive: true });
const logPath = path.join(logDir, checker + '.log');
let pass = false;
let findings;
if (!briefPath || !fs.existsSync(briefPath)) {
  findings = ['严格门禁: 本轮无 execute brief(' + briefPath + ')；仅 L2 testing 轮可产生',
    '请确认本轮 execute 为 testing 且已生成 execute-brief.json'];
} else {
  let brief = null;
  try { brief = JSON.parse(fs.readFileSync(briefPath, 'utf8')); } catch (error) { brief = null; }
  if (!brief || typeof brief.executionStatus !== 'string') {
    findings = ['严格门禁: execute brief 缺失或非法(' + briefPath + ')；不按通过处理'];
  } else {
    pass = brief.executionStatus === 'succeeded';
    findings = pass ? [] : (Array.isArray(brief.analysis) && brief.analysis.length ? brief.analysis : ['execute 未通过: ' + brief.executionStatus]);
  }
}
fs.writeFileSync(logPath, JSON.stringify({ checker, pass, findings, briefPath, logPath }) + '\\n', 'utf8');
process.stdout.write(JSON.stringify({ checker, pass, findings, briefPath, logPath }) + '\\n');
COS_TDD_CHECKER
`;
}

function testConfigTemplate(framework) {
  const header = [
    '# Generated by cos-tdd-init for auto-test (framework=' + framework + ').',
    '# Frozen project config: .cospowers/rules/6-tdd-loop/auto-test/config.yaml',
    '# Fill the empty fields below (testbed/TP/token/cases), then run doctor to verify.',
  ].join('\n') + '\n';
  const sections = {
    mcp: [
      'mcp:',
      '  # --- 测试床（doctor 必填 mcp.testbed.ip / mcp.testbed.root_dir）---',
      '  testbed:',
      '    ip: ""              # 必填：测试床 IP',
      '    ssh_user: "admin"',
      '    ssh_password: ""',
      '    ssh_port: 22',
      '    root_dir: ""        # 必填：远程工作目录',
      '  # --- TP 任务（L2 时 doctor 必填全部 tp_task 字段）---',
      '  tp_task:',
      '    project_id: ""            # 必填：TP 项目 ID',
      '    version_id: ""            # 必填：TP 版本 ID',
      '    ai_testcase_task_id: ""   # 必填：AI 测试任务 ID',
      '    testbed_name: ""          # 必填：测试床名称',
      '    exec_host_name: ""        # 必填：执行机名称',
      '    agent_version: "v2"',
      '    tp_base_url: "https://tp.sangfor.com"',
    ].join('\n'),
    rf: [
      'rf:',
      '  testbed:',
      '    ip: ""            # 必填：远程测试服务器 IP',
      '    ssh_user: "root"',
      '    ssh_password: ""',
      '    ssh_port: 22',
      '    root_dir: ""      # 必填：远程工作目录',
      '  workflow:',
      '    casedir: ""       # 必填：远程 Robot Framework 用例目录',
    ].join('\n'),
    claw: [
      'claw:',
      '  product: ""         # 必填：产品名（hci/acg/agentbase/fastgpt/workbot/scc/scp）',
      '  branch: ""          # 必填：产品仓分支',
      '  workspace_root: ""  # 可选：缺省自动探测',
      '  env:',
      '    # 必填：至少一条环境项，如 - type: hci / scp / TEMPLATE / STORAGE',
      '    - type: ""',
      '  cases:',
      '    ids: ""           # 必填：用例 ID/路径/逗号分隔列表',
    ].join('\n'),
  };
  const section = sections[framework] || sections.mcp;
  return `${header}framework: ${framework}\n${section}\n`;
}

function present(value) {
  return value !== undefined && value !== null && value !== '';
}

// 确认来源校验：parseArgs（apply 子命令，无 plan，先拦参数组合错误）与 applyPlan 开头（有 plan，
// 追加 source 与 plan.tasksInput 的 realpath 绑定）两处调用，全部在任何写入之前完成。
// 返回归一化后的确认描述，applyPlan 据此写 receipt.confirmation。
function resolveConfirmation(options, plan) {
  const by = present(options.confirmedBy) ? options.confirmedBy : 'user';
  if (!CONFIRMED_BY_VALUES.includes(by)) {
    throw new Error(`--confirmed-by must be ${CONFIRMED_BY_VALUES.join(' or ')} (got ${JSON.stringify(options.confirmedBy)})`);
  }
  const source = present(options.autorunSource) ? options.autorunSource : undefined;
  const levelsFrom = present(options.levelsFrom) ? options.levelsFrom : undefined;
  const reason = present(options.resolveReason) ? options.resolveReason : undefined;
  if (by === 'user') {
    const forbidden = [
      source !== undefined && '--autorun-source',
      levelsFrom !== undefined && '--levels-from',
      reason !== undefined && '--resolve-reason',
    ].filter(Boolean);
    if (forbidden.length) throw new Error(`${forbidden.join(', ')} only applies to --confirmed-by autorun`);
    return { by };
  }
  if (options.force) throw new Error('--confirmed-by autorun does not authorize --force; drop --force or confirm interactively');
  if (source === undefined) throw new Error('--confirmed-by autorun requires --autorun-source <absolute path of the upstream tasks.json>');
  if (!path.isAbsolute(source)) throw new Error(`--autorun-source must be an absolute path: ${source}`);
  if (levelsFrom === undefined) throw new Error(`--confirmed-by autorun requires --levels-from ${LEVELS_FROM_VALUES.join('|')}`);
  if (!LEVELS_FROM_VALUES.includes(levelsFrom)) throw new Error(`--levels-from must be ${LEVELS_FROM_VALUES.join('|')} (got ${JSON.stringify(levelsFrom)})`);
  if (reason === undefined) throw new Error('--confirmed-by autorun requires --resolve-reason <resolver reason>');
  let sourceStat;
  try { sourceStat = fs.statSync(source); } catch (_) { throw new Error(`--autorun-source does not exist: ${source}`); }
  if (!sourceStat.isFile()) throw new Error(`--autorun-source must be a regular file: ${source}`);
  const sourceReal = fs.realpathSync(source);
  if (plan) {
    // reuse plan 没有 tasksInput，绑定无从核验：D6 的 autorun 复用只跑 doctor，不走 apply
    if (typeof plan.tasksInput !== 'string') throw new Error('--autorun-source cannot be bound: plan has no tasksInput (reuse plan); autorun re-execution runs doctor instead of apply');
    let inputReal;
    try { inputReal = fs.realpathSync(plan.tasksInput); } catch (_) { throw new Error(`tasks input disappeared after confirmation: ${plan.tasksInput}`); }
    if (sourceReal !== inputReal) throw new Error(`--autorun-source must resolve to plan.tasksInput (${inputReal}); got ${sourceReal}`);
  }
  return { by, source: sourceReal, levelsFrom, reason };
}

function applyPlan(plan, options) {
  const confirmedBy = resolveConfirmation(options, plan);
  if (options.confirm !== plan.planDigest) throw new Error(`confirmation digest mismatch; expected ${plan.planDigest}`);
  if (plan.reuse) {
    if (!fs.existsSync(plan.configPath)) throw new Error(`reuse requested but config disappeared: ${plan.configPath}`);
    return {
      status: 'initialized', planDigest: plan.planDigest, projectRoot: plan.projectRoot,
      config: plan.configPath, tasks: plan.tasksPath, tasksSource: plan.tasksPath,
      testConfig: null, generatedCheckers: [], requiresTasks: false, configWritten: false, reuse: true,
    };
  }
  const configExists = plan.existingOutputs.includes(plan.paths.config);
  const mergingConfig = Boolean(plan.configMerge && (plan.configMerge.preserved.length || plan.configMerge.preservedNoRunLevels.length));
  const preservedAssets = new Set(plan.preservedAssets || []);
  const rewrittenCheckers = new Set(plan.rewrittenCheckers || []);
  const gateUpdates = plan.gateUpdates || {};
  const updatedGates = new Set(Object.keys(gateUpdates).map((level) => plan.paths.gates[level]));
  const willOverwrite = plan.existingOutputs.filter((file) => !preservedAssets.has(file) && !rewrittenCheckers.has(file) && !updatedGates.has(file));
  if (willOverwrite.length && !options.force && !(configExists && mergingConfig)) {
    throw new Error(`refusing to overwrite existing outputs without --force: ${willOverwrite.join(', ')}`);
  }
  let tasksContent = null;
  if (plan.freezeTasks) {
    if (!fs.existsSync(plan.tasksInput)) throw new Error(`tasks input disappeared after confirmation: ${plan.tasksInput}`);
    const upstreamText = fs.readFileSync(plan.tasksInput, 'utf8');
    if (digest(upstreamText) !== plan.tasksDigest) throw new Error(`tasks input changed after confirmation: ${plan.tasksInput}`);
    const upstream = JSON.parse(upstreamText);
    const taskCheck = validateTasks(upstream, { projectRoot: plan.projectRoot });
    if (!taskCheck.valid) throw new Error(`tasks contract failed: ${taskCheck.errors.join('; ')}`);
    // 冻结副本 = 上游原样 + 顶层 testScopes（L2-only 无）；tasks 数组不动，taskDigest 不变。
    const frozen = { ...upstream, ...(plan.testScopes ? { testScopes: plan.testScopes } : {}) };
    tasksContent = `${JSON.stringify(frozen, null, 2)}\n`;
  }
  const goEnv = ((plan.configTarget.resourceLimits || {}).go || {}).env || {};
  // 生成的 checker 以项目根为基准定位日志目录，故写入相对路径而非绝对路径，冻结脚本不随项目移动失效
  if (typeof plan.paths.checkerLogRoot !== 'string' || !path.isAbsolute(plan.paths.checkerLogRoot)) {
    throw new Error('plan.paths.checkerLogRoot must be an absolute directory path');
  }
  const checkerLogRelative = requireCheckerLogRelative(path.relative(plan.projectRoot, plan.paths.checkerLogRoot));
  for (const level of plan.levels) {
    const entries = plan.checkers[level];
    if (gateUpdates[level]) {
      const gate = readJson(plan.paths.gates[level]);
      atomicWrite(plan.paths.gates[level], `${JSON.stringify({ ...gate, required: gateUpdates[level] }, null, 2)}\n`);
    } else if (!preservedAssets.has(plan.paths.gates[level])) {
      atomicWrite(plan.paths.gates[level], `${JSON.stringify({ required: entries.map((entry) => entry.name), max_rounds: 3 }, null, 2)}\n`);
    }
    entries.forEach((entry, index) => {
      const file = plan.paths.checkers[level][index];
      if (preservedAssets.has(file)) return;
      const script = entry.kind === 'brief'
        ? briefCheckerScript(entry.name, checkerLogRelative)
        : checkerScript(entry.name, entry.command, goEnv, checkerLogRelative);
      atomicWrite(file, script, 0o755);
    });
  }
  const config = plan.configTarget;
  const configWritten = !fs.existsSync(plan.paths.config) || canonical(readExistingConfig(plan.paths.config)) !== canonical(config);
  if (configWritten) atomicWrite(plan.paths.config, `${JSON.stringify(config, null, 2)}\n`);
  if (plan.freezeTasks) atomicWrite(plan.paths.tasks, tasksContent);
  if (plan.generateTestConfig && plan.paths.testConfig && !preservedAssets.has(plan.paths.testConfig)) {
    atomicWrite(plan.paths.testConfig, testConfigTemplate(plan.framework));
  }
  const mcp = plan.framework === 'mcp'
    ? ensureQianliuCiMcp({ configPath: options.mcpConfigPath })
    : null;
  // confirmation 是 apply 时的事实，不是规划内容：不进 planCore / planDigest
  const at = new Date().toISOString();
  const confirmation = confirmedBy.by === 'autorun'
    ? { by: 'autorun', at, source: confirmedBy.source, reason: confirmedBy.reason, levelsFrom: confirmedBy.levelsFrom }
    : { by: 'user', at };
  const receipt = {
    status: 'initialized', planDigest: plan.planDigest, projectRoot: plan.projectRoot,
    config: plan.paths.config, tasks: plan.paths.tasks, tasksSource: plan.tasksInput,
    testConfig: plan.levels.some((level) => level === 'L2') ? plan.paths.testConfig : null,
    generatedCheckers: Object.values(plan.paths.checkers).flat(), requiresTasks: false, configWritten,
    ...(mcp ? { mcp } : {}),
    confirmation,
  };
  atomicWrite(plan.paths.initReceipt, `${JSON.stringify(receipt, null, 2)}\n`);
  return receipt;
}

function parseArgs(command, argv) {
  const options = { checkerCommands: [], force: false, skillOverrides: {} };
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (item === '--force') options.force = true;
    else if (item === '--refresh-checkers') options.refreshCheckers = true;
    else if (item.startsWith('--')) {
      const key = item.slice(2);
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error(`missing value for ${item}`);
      const value = argv[++i];
      if (key === 'checker-command') options.checkerCommands.push(value);
      else if (APPLY_ONLY_OPTIONS[key]) {
        if (command !== 'apply') throw new Error(`${item} is only accepted by apply`);
        if (value === '') throw new Error(`missing value for ${item}`);
        options[APPLY_ONLY_OPTIONS[key]] = value;
      }
      else if (key === 'test-config') options.testConfig = value;
      else if (key === 'test-L1') throw new Error('--test-L1 is not supported; functional testing lives on L2 (--test-L2)');
      else if (/^(pre|test|post)-L[1-2]$/.test(key)) {
        const skills = value.split(',').map((skill) => skill.trim()).filter(Boolean);
        (options.skillOverrides[key] = options.skillOverrides[key] || []).push(...skills);
      }
      else options[key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = value;
    } else throw new Error(`unexpected argument: ${item}`);
  }
  if (!options.project) throw new Error('--project is required');
  if (command === 'apply') resolveConfirmation(options);
  return options;
}

function main(argv) {
  try {
    const command = argv[0];
    if (!['plan', 'apply'].includes(command)) throw new Error('usage: init_project.js plan|apply --project <path> --workflow-run-id <id> --tasks <tasks.json> [--levels L1[,L2]] [--pre-Lx <skill>] [--test-Lx <skill>] [--post-Lx <skill>] [--checker-command Lx[:<name>]=<command>] [--refresh-checkers] [--confirm <digest>] [--force] [apply only: --confirmed-by user|autorun --autorun-source <abs tasks.json> --levels-from explicit|inherited|default --resolve-reason <reason>]');
    const options = parseArgs(command, argv.slice(1));
    const plan = buildPlan(options);
    const result = command === 'plan' ? plan : applyPlan(plan, options);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 3;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = {
  LEVELS, CHECKERS, FRAMEWORKS, TEST_CONFIRMATIONS, TEST_CONFIG_FIELDS,
  USER_CONFIG_FIELDS, MACHINE_CONFIG_FIELDS, DEFAULT_GO_CONCURRENCY, DEFAULT_MAX_PARALLEL_TASKS,
  buildPlan, applyPlan, detectCommands, aggregateGoTestCommand, detectGoResourceLimits,
  digest, packageScriptRunner, projectRelativeScope, goTestDirs, isTestPath, deriveTestScopes, frozenTasksHaveTestScopes,
  testConfigTemplate, checkerScript, briefCheckerScript, parseSkillOverrides,
  defaultConfig, mergeConfig, buildLevelInputs, readExistingConfig, preservableField,
  yamlPathScalar, requiredTestConfigFields, missingTestConfigFields, qianliuTokenStatus,
};
