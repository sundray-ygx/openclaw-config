'use strict';
// tdd-slim 的全部确定性逻辑。manager.js 只是它的命令行外壳。
// 不含任何"代码好不好"的判断：读文件、比路径、起进程、写 JSON。

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { spawnSync } = require('child_process');

const PROTOCOL = 'tdd-slim/1';
const STAGE_DIR = '6-tdd-slim';
const DECOMPOSE_DIR = '5-task-decompose';
// 项目自己的 step、roles 在 .cospowers/rules/7-tdd-slim/；旧目录 rules/tdd-slim/ 照样认，同名文件新目录优先
const RULES_DIRS = ['7-tdd-slim', 'tdd-slim'];
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const ROLE_BUDGET_CHARS = 12000; // 约 3K token（中文按 4 字符/token 粗算）
// brief 是索引不是仓库：内联的每一段都有上限，超了只给"文件#锚点 + 行号"或 report 路径，coder 自己去读
const BRIEF_INLINE_LINES = 200;
const BRIEF_FAILURE_ITEMS = 20;
const IGNORED_DIRS = new Set(['.git', '.cospowers', 'node_modules', '.codegraph', 'target', 'dist', 'build', '__pycache__', '.venv', 'venv', 'vendor', '.next', '.cache', 'coverage', '.idea', '.vscode']);

class SlimError extends Error {
  constructor(message, code = 'usage') { super(message); this.code = code; }
}

// ---------- 小工具 ----------
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(tmp, file);
}
function writeText(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
function exists(file) { try { fs.accessSync(file); return true; } catch { return false; } }
function isDir(file) { try { return fs.statSync(file).isDirectory(); } catch { return false; } }
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function nowIso() { return new Date().toISOString(); }
function toPosix(p) { return p.split(path.sep).join('/'); }
function sleepMs(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

const { artifactRootsFor, resolveDocsRoot, resolveStageProductRoot } = require('./feature_context.cjs');

function layout(projectRoot, runId, outRoot) {
  const docsRoot = resolveDocsRoot(projectRoot);
  // outRoot：显式指定的产物根（如 .trellis/tasks/<task>/tdd-slim）；缺省 <docsRoot>/6-tdd-slim/output
  const runRoot = outRoot ? path.join(path.resolve(projectRoot, outRoot), encodeURIComponent(runId)) : path.join(docsRoot, STAGE_DIR, 'output', encodeURIComponent(runId));
  return { docsRoot, runRoot, statePath: path.join(runRoot, 'state.json'), resultPath: path.join(runRoot, 'run-result.json') };
}

// ---------- 配置 ----------
function rulesDirs(root) { return RULES_DIRS.map((d) => path.join(root, '.cospowers', 'rules', d)); }

function resolveAsset(projectRoot, rel) {
  if (path.isAbsolute(rel)) return rel;
  const candidates = [
    ...rulesDirs(projectRoot).map((d) => path.join(d, rel)),
    path.join(projectRoot, rel),
    path.join(PLUGIN_ROOT, rel),
  ];
  const hit = candidates.find(exists);
  if (!hit) throw new SlimError(`找不到 ${rel}；查找过：${candidates.join(' | ')}`, 'config');
  return hit;
}

function resolveRole(projectRoot, name) {
  const candidates = [
    ...rulesDirs(projectRoot).map((d) => path.join(d, 'roles', `${name}.md`)),
    path.join(PLUGIN_ROOT, 'roles', `${name}.md`),
  ];
  const hit = candidates.find(exists);
  if (!hit) throw new SlimError(`role "${name}" 不存在；查找过：${candidates.join(' | ')}`, 'config');
  return hit;
}

function validateSteps(list, label, errors) {
  const seen = new Set();
  list.forEach((step, i) => {
    const at = `${label}[${i}]`;
    if (!step || typeof step !== 'object') { errors.push(`${at} 必须是对象`); return; }
    if (typeof step.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(step.id)) errors.push(`${at}.id 必须是小写字母、数字、连字符`);
    else if (seen.has(step.id)) errors.push(`${label} 里 id 重复：${step.id}`);
    else seen.add(step.id);
    if (!['agent', 'command'].includes(step.kind)) errors.push(`${at}.kind 只能是 agent 或 command`);
    if (step.kind === 'command' && !(typeof step.run === 'string' && step.run.trim())) errors.push(`${at}.run 必填且不能为空（kind=command）`);
    if (step.kind === 'agent' && !(typeof step.prompt === 'string' && step.prompt.trim())) errors.push(`${at}.prompt 必填且不能为空（kind=agent）`);
    if (step.expect !== undefined && !['pass', 'fail'].includes(step.expect)) errors.push(`${at}.expect 只能是 pass 或 fail`);
    if (step.handoff !== undefined) {
      const h = step.handoff;
      if (!h || typeof h !== 'object' || Array.isArray(h) ||
          Object.keys(h).some((k) => k !== 'scope') ||
          (h.scope !== undefined && !['run', 'task', 'visit'].includes(h.scope))) {
        errors.push(`${at}.handoff.scope 只能是 run / task / visit`);
      } else if (label === 'finally' && h.scope === 'task') {
        errors.push(`${at} 在 finally 中没有独立 task，请用 run 或 visit`);
      }
      if (step.kind !== 'command' || step.async || step.expect === 'fail') errors.push(`${at}.handoff 仅用于同步、expect:pass 的 command step`);
    }
    if (step.timeout !== undefined && !(Number.isInteger(step.timeout) && step.timeout > 0)) errors.push(`${at}.timeout 必须是正整数（秒）`);
    if (step.pollSec !== undefined && !(Number.isInteger(step.pollSec) && step.pollSec > 0 && step.async)) errors.push(`${at}.pollSec 只用于 async step，必须是正整数（秒）`);
  });
}

const TESTS_EXAMPLE = '"tests": { "run": "go test -count=1 ./...", "paths": ["**/*_test.go"] }';

// tests 是 manager 在 step 之外唯一认识的概念：一条命令、测试文件长什么样、可选的 CTRF 报告在哪。
function validateTestsContract(config, errors) {
  const t = config.tests;
  if (t !== undefined && t !== null) {
    if (typeof t !== 'object' || Array.isArray(t)) { errors.push('tests 必须是对象'); return; }
    if (!(typeof t.run === 'string' && t.run.trim())) errors.push(`tests.run 必填且不能为空，例如 ${TESTS_EXAMPLE}`);
    if (t.paths !== undefined) {
      if (typeof t.paths === 'string') t.paths = [t.paths];
      if (!Array.isArray(t.paths) || !t.paths.length || !t.paths.every((g) => typeof g === 'string' && g.trim())) errors.push('tests.paths 必须是非空 glob 字符串或数组');
      else t.paths = t.paths.map((g) => normalizeScope(g));
    }
    if (t.report !== undefined && !(typeof t.report === 'string' && /^ctrf:.+/.test(t.report))) errors.push('tests.report 目前只认 "ctrf:<文件路径>"（可用 {artifactDir} 占位）');
  }
  const needs = [];
  for (const key of ['before', 'after', 'finally']) {
    (config[key] || []).forEach((step) => {
      if (step.expect === 'fail') needs.push(`${key} 里 "${step.id}" 的 expect: fail`);
      if (step.scope === 'testPaths') needs.push(`${key} 里 "${step.id}" 的 scope: testPaths`);
    });
  }
  if (needs.length && !(t && typeof t.run === 'string' && t.run.trim())) {
    errors.push(`${needs.join('、')} 需要项目声明测试契约；在 .cospowers/tdd-slim.json 里加一行 ${TESTS_EXAMPLE}（run 是项目自己的测试命令，paths 是测试文件的 glob）`);
  }
}

function loadConfig(projectRoot, explicitPath) {
  const file = explicitPath
    ? path.resolve(explicitPath)
    : [path.join(projectRoot, '.cospowers', 'tdd-slim.json'), path.join(PLUGIN_ROOT, 'config.default.json')].find(exists);
  const raw = readJson(file);
  const defaults = readJson(path.join(PLUGIN_ROOT, 'config.default.json'));
  const config = { ...defaults, ...raw };
  for (const key of ['before', 'after', 'finally']) config[key] = (raw[key] === undefined ? defaults[key] : raw[key]) || [];
  const errors = [];
  if (!config.coder || !['agent', 'command'].includes(config.coder.kind)) errors.push('coder.kind 只能是 agent 或 command');
  if (config.coder && config.coder.kind === 'agent' && typeof config.coder.prompt !== 'string') errors.push('coder.prompt 必填（kind=agent）');
  if (config.coder && config.coder.kind === 'command' && !(typeof config.coder.run === 'string' && config.coder.run.trim())) errors.push('coder.run 必填且不能为空（kind=command）');
  if (config.isolation !== undefined && !['auto', 'worktree', 'none'].includes(config.isolation)) errors.push('isolation 只能是 auto / worktree / none');
  for (const key of ['before', 'after', 'finally']) {
    if (!Array.isArray(config[key])) { errors.push(`${key} 必须是数组`); continue; }
    config[key] = config[key].filter((s) => !(s && s.disabled));
    validateSteps(config[key], key, errors);
  }
  for (const key of ['maxRounds', 'maxParallel']) if (!(Number.isInteger(config[key]) && config[key] >= 1)) errors.push(`${key} 必须是 ≥1 的整数`);
  if (!(Number.isInteger(config.finallyMaxRounds) && config.finallyMaxRounds >= 0)) errors.push('finallyMaxRounds 必须是 ≥0 的整数');
  // expect:fail 的 step 只有在它前面有一条 agent step（写测试）时才有意义
  (config.before || []).forEach((step, i) => {
    if (step.expect === 'fail' && !config.before.slice(0, i).some((s) => s.kind === 'agent')) {
      errors.push(`before[${i}] "${step.id}" 标了 expect: fail，但它前面没有写测试的 agent step；两者要成对增减`);
    }
  });
  validateTestsContract(config, errors);
  if (errors.length) throw new SlimError(`配置不合法（${file}）：\n- ${errors.join('\n- ')}`, 'config');
  config.__file = file;
  return config;
}

// ---------- 任务 ----------
const TASK_ID = /^[A-Z]+-\d{3}$/;

function normalizeScope(entry) {
  const p = String(entry).trim().split('\\').join('/').replace(/^\.\//, '').replace(/\/+$/, '');
  return p === '' ? '.' : p;
}

// 大小写不敏感的仓库（git 的 core.ignorecase，Windows、macOS 默认）：writeScope 写的大小写和磁盘不一样时，同一个文件会有两个名字——
// 快照按 writeScope 的拼写记，git status 按真实的记；收口按 writeScope 的拼写去基点里找也找不到，当成两边都新建的、反复换底。
// init 时逐级 readdir 纠正成磁盘上的真实大小写：每一段先找完全同名的，没有再找唯一一个大小写不同的，都没有（还不存在的新文件）就从这段起原样保留。
// 不用 realpath：它会顺带解析符号链接，路径里有一段是链接时拿到的是目标的名字。大小写敏感的仓库不动：那里大小写不同就是两个文件
function realCaseScope(root, scope) {
  const ic = spawnSync('git', ['config', '--bool', '--get', 'core.ignorecase'], { cwd: root, encoding: 'utf8' });
  if (ic.error || ic.status !== 0 || (ic.stdout || '').trim() !== 'true') return scope; // 不是 git 仓、git 起不来、没开 ignorecase：都原样
  return scope.map((rel) => {
    if (rel === '.') return rel;
    const segs = rel.split('/'); const out = []; let cur = root;
    for (let i = 0; i < segs.length; i++) {
      let names; try { names = fs.readdirSync(cur); } catch { return [...out, ...segs.slice(i)].join('/'); }
      const alike = names.filter((n) => n.toLowerCase() === segs[i].toLowerCase());
      const hit = names.includes(segs[i]) ? segs[i] : alike.length === 1 ? alike[0] : null;
      if (!hit) return [...out, ...segs.slice(i)].join('/');
      out.push(hit); cur = path.join(cur, hit);
    }
    return out.join('/');
  });
}

function validateTasks(document) {
  const errors = [];
  if (!document || typeof document !== 'object' || !Array.isArray(document.tasks) || !document.tasks.length) {
    throw new SlimError('tasks.json 必须含非空 tasks 数组', 'tasks');
  }
  const ids = new Set();
  const tasks = document.tasks.map((task, i) => {
    const at = `tasks[${i}]`;
    if (!task || typeof task !== 'object') { errors.push(`${at} 必须是对象`); return null; }
    if (typeof task.id !== 'string' || !TASK_ID.test(task.id)) errors.push(`${at}.id 必须形如 TASK-001`);
    else if (ids.has(task.id)) errors.push(`task id 重复：${task.id}`);
    else ids.add(task.id);
    if (typeof task.objective !== 'string' || !task.objective.trim()) errors.push(`${at}.objective 必填`);
    if (!Array.isArray(task.dependencies)) errors.push(`${at}.dependencies 必须是数组`);
    const writeScope = Array.isArray(task.writeScope) && task.writeScope.length ? task.writeScope : task.outputs;
    if (!Array.isArray(writeScope) || !writeScope.length) errors.push(`${at} 需要 writeScope 或 outputs`);
    if (task.repository !== undefined && !(typeof task.repository === 'string' && task.repository.trim())) errors.push(`${at}.repository 必须是非空字符串（. / 项目内相对路径 / 绝对路径）`);
    // repository：'.' 即项目根；项目内子仓写相对路径；外部仓写绝对路径。writeScope 相对它。
    return { ...task, repository: task.repository ? String(task.repository).trim() : '.', writeScope: (writeScope || []).map(normalizeScope) };
  });
  for (const task of tasks) {
    if (!task) continue;
    for (const dep of task.dependencies || []) if (!ids.has(dep)) errors.push(`${task.id} 依赖不存在的 ${dep}`);
  }
  if (errors.length) throw new SlimError(`tasks.json 不合法：\n- ${errors.join('\n- ')}`, 'tasks');
  // 环检测
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const state = new Map();
  const visit = (id, stack) => {
    if (state.get(id) === 'done') return;
    if (state.get(id) === 'doing') throw new SlimError(`依赖成环：${[...stack, id].join(' → ')}`, 'tasks');
    state.set(id, 'doing');
    for (const dep of byId.get(id).dependencies) visit(dep, [...stack, id]);
    state.set(id, 'done');
  };
  for (const t of tasks) visit(t.id, []);
  return tasks;
}

function scopesOverlap(a, b) {
  for (const x of a) for (const y of b) {
    if (x === '.' || y === '.' || x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`)) return true;
  }
  return false;
}

// 返回下一批可并行的 task id。依赖全部 passed 的才算就绪；同批声明的 writeScope 两两不交；不超过 limit。
// writeScope 只是参考范围，coder 可能改到范围外，同批改了同一个文件由收口合并兜底；这里按声明错开只是让撞车少一点。
// limit 由调用方给：没有 worktree 隔离时只能是 1（同在主树里改，快照分不清谁改了什么）
function nextBatch(state, limit = state.config.maxParallel) {
  const tasks = state.order.map((id) => state.tasks[id]);
  const ready = tasks.filter((t) => ['pending', 'before', 'running'].includes(t.status)
    && t.task.dependencies.every((d) => state.tasks[d] && state.tasks[d].status === 'passed'));
  const inFlight = ready.filter((t) => t.status !== 'pending');
  const batch = [...inFlight];
  const notes = [];
  for (const t of ready) {
    if (batch.includes(t)) continue;
    if (batch.length >= limit) { notes.push(`${t.id} 超出并行上限 ${limit}，下一批`); continue; }
    const clash = batch.find((b) => scopesOverlap(b.task.writeScope, t.task.writeScope));
    if (clash) { notes.push(`${t.id} 与 ${clash.id} 的 writeScope 相交，下一批`); continue; }
    batch.push(t);
  }
  return { batch: batch.map((t) => t.id), notes };
}

// ---------- tests：项目声明的测试契约 ----------
// 框架不认识任何语言。项目在 tdd-slim.json 里声明 run / paths / report，manager 只做占位符替换与 glob 匹配。
function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        i++;
        if (glob[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') { const j = glob.indexOf('}', i); if (j > i) { re += `(?:${glob.slice(i + 1, j).split(',').map((a) => a.replace(/[.+^$()|[\]\\]/g, '\\$&')).join('|')})`; i = j; } else re += '\\{'; }
    else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

// writeScope 里哪些条目算测试路径。'.' 永远算。文件：本身匹配 glob。目录：glob 的字面前缀（第一个通配符之前）与目录互为祖先就算，
// 即"可能有匹配 glob 的文件落在这个目录下"——`**/` 开头的 glob 前缀为空，任何目录都算；`server/**/*_test.go` 对 server 和 server/internal/handlers 都算。
// 目录判定：传了 root 就看磁盘（不存在的条目按"最后一段没有扩展名"猜）；没传 root 只用后一条。
// 09-22 事故：目录型 writeScope 比前缀深时（server/internal/handlers vs server/）配不上，author-tests 与 RED 三次 run 静默跳过。
function testPathsOf(tests, writeScope, root) {
  if (!tests || !tests.paths) return writeScope.slice();
  const globs = tests.paths;
  const looksDir = (e) => !/\.[^/]*$/.test(e.split('/').pop());
  const dirEntry = (e) => { if (!root) return looksDir(e); const abs = path.join(root, e); return exists(abs) ? isDir(abs) : looksDir(e); };
  const out = [];
  for (const entry of writeScope) {
    if (entry === '.') { out.push(entry); continue; }
    const hit = globs.some((g) => {
      if (globToRegExp(g).test(entry)) return true;
      if (!dirEntry(entry)) return false;
      const literal = g.split(/[*?{[]/)[0];
      return literal.startsWith(`${entry}/`) || `${entry}/`.startsWith(literal);
    });
    if (hit) out.push(entry);
  }
  return out;
}

function shellQuote(s) { return /^[A-Za-z0-9_./-]+$/.test(s) ? s : `'${String(s).replace(/'/g, `'\\''`)}'`; }

// 展开 tests 声明里的占位符：{testPaths}（writeScope 里的测试路径，空格分隔）、{artifactDir}
function expandTests(tests, { testPaths, artifactDir }) {
  if (!tests) return null;
  const fill = (s) => String(s).replace(/\{testPaths\}/g, (testPaths || []).map(shellQuote).join(' ')).replace(/\{artifactDir\}/g, shellQuote(artifactDir || ''));
  return { run: fill(tests.run), paths: tests.paths || null, report: tests.report ? fill(tests.report) : null };
}

// ---------- 快照 ----------
// -z 格式：每条 "XY path\0"；rename/copy 是 "R  new\0old\0" 两段。返回 { path, status, deleted }
function parseStatusZ(stdout) {
  const parts = stdout.split('\0');
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (!entry) continue;
    const xy = entry.slice(0, 2); const p = entry.slice(3);
    if (!p) continue;
    out.push({ path: p, status: xy, deleted: xy.includes('D') });
    if (xy[0] === 'R' || xy[0] === 'C') i++; // 跳过原路径那段
  }
  return out;
}

function isGitRepo(root) {
  return spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: root, encoding: 'utf8' }).status === 0;
}
// 一个提交都没有的仓库建不出 worktree（git worktree add 要 HEAD）
function hasHead(root) {
  return spawnSync('git', ['rev-parse', '--verify', '-q', 'HEAD'], { cwd: root, encoding: 'utf8' }).status === 0;
}

// git status 的路径相对仓库顶层；root 是子目录（repository 为项目内子仓路径但同属一个 git 仓）时只留 root 下的并去掉前缀
function gitStatusEntries(root) {
  const r = spawnSync('git', ['status', '--porcelain', '-z', '--untracked-files=all'], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) return null;
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8' }).stdout.trim();
  let real = path.resolve(root); try { real = fs.realpathSync(real); } catch { /* 用原路径 */ }
  const rel = top ? toPosix(path.relative(top, real)) : ''; // macOS /var → /private/var 这类软链要先 realpath
  let entries = parseStatusZ(r.stdout);
  if (rel && !rel.startsWith('..')) {
    const prefix = `${rel}/`;
    entries = entries.filter((e) => e.path.startsWith(prefix)).map((e) => ({ ...e, path: e.path.slice(prefix.length) }));
  }
  // 子仓在上一层的 git 里只是一行目录条目（gitlink），里面改了什么要进子仓再问一次
  return entries.flatMap((e) => {
    const dir = e.path.replace(/\/$/, ''); // 未跟踪的嵌套仓 git 报成 "dir/"
    return isSubrepo(root, dir) ? (gitStatusEntries(path.join(root, dir)) || []).map((x) => ({ ...x, path: `${dir}/${x.path}` })) : [e];
  });
}
function isSubrepo(root, rel) { return !!rel && isDir(path.join(root, rel)) && exists(path.join(root, rel, '.git')); }
// 仓库里有已初始化的子仓：git worktree 不会检出它们
function hasSubrepos(root) {
  const r = spawnSync('git', ['ls-files', '-s', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 && r.stdout.split('\0').some((l) => l.startsWith('160000 ') && isSubrepo(root, l.split('\t')[1]));
}
function gitFiles(root) {
  const r = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) return null;
  return r.stdout.split('\0').filter(Boolean).flatMap((p) => {
    const dir = p.replace(/\/$/, '');
    return isSubrepo(root, dir) ? (gitFiles(path.join(root, dir)) || []).map((x) => `${dir}/${x}`) : [p];
  });
}

function ignored(p, prefixes) { return prefixes.some((pre) => p === pre.replace(/\/$/, '') || p.startsWith(pre)); }

// ---------- worktree 隔离（并行 coder 各自一份工作树，改动收口后拷回主树） ----------
function addWorktree(root, dir) {
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const r = spawnSync('git', ['worktree', 'add', '--detach', dir, 'HEAD'], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) return { error: (r.stderr || r.stdout || '').trim() || `git worktree add 退出码 ${r.status}` };
  return { ok: true };
}

// 主树里未提交的改动（含未跟踪文件）同步进 worktree，让它和主树当前状态一致，而不是干净的 HEAD
function syncDirtyIntoWorktree(root, dir, prefixes) {
  const entries = gitStatusEntries(root) || [];
  let n = 0;
  for (const e of entries) {
    if (ignored(e.path, prefixes)) continue;
    const src = path.join(root, e.path); const dst = path.join(dir, e.path);
    const entry = e.deleted ? null : readEntry(src);
    if (!entry) { if (e.deleted || !isDir(src)) { try { fs.rmSync(dst, { force: true }); } catch { /* 无 */ } } continue; }
    writeEntry(dst, entry); n++; // 符号链接照链接建、执行位照带：基点要和主树一样，收口三方比较才不会误判
  }
  return n;
}

// 基点提交：worktree 同步完主树的未提交改动后提交一次（detached HEAD，不进任何分支，worktree 删掉后由 gc 回收）。
// 收口时拿它当三方合并的 base；提交之后 worktree 里的 git status 只剩 coder 的改动
function commitBase(dir, message) {
  const git = (args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const err = (r, what) => `${what}：${(r.stderr || r.stdout || '').trim() || `退出码 ${r.status}`}`;
  let r = git(['add', '-A']);
  if (r.status !== 0) return { error: err(r, 'git add') };
  r = git(['-c', 'user.name=tdd-slim', '-c', 'user.email=tdd-slim@localhost', '-c', 'commit.gpgsign=false',
    'commit', '-q', '--no-verify', '--allow-empty', '-m', message]);
  if (r.status !== 0) return { error: err(r, 'git commit') };
  r = git(['rev-parse', 'HEAD']);
  if (r.status !== 0) return { error: err(r, 'git rev-parse') };
  return { sha: r.stdout.trim() };
}

// ---------- 收口：按文件三方比较 ----------
// 三方（基点 base、主树或换底后的新 worktree 上现在的 ours、本任务的 theirs）一律按 git 存的样子比：{ mode, id }
// （mode 是 100644 / 100755 / 120000，id 是 blob id），null 是不存在。磁盘上的文件「git 会存成什么」让 git 自己算：
// 临时 index 上 read-tree 基点，再 update-index 这些文件，读 ls-files——就是 git status 的口径：按 .gitattributes、core.autocrlf
// 规范化换行（index 里本来就是 CRLF 的不转），core.filemode=false 时沿用 index 里的 mode，core.symlinks=false 时链接还是 120000。
// 不用 hash-object：它不看 index，本来就以 CRLF 提交的文件会被转成 LF，主树没动也算变了
// 不能直接拿磁盘字节去比基点：Windows 默认配置下（检出成 CRLF、没有执行位、链接检出成普通文件）主树没动也和基点不一样，
// 每个改了已有文本文件的 task 都会判成撞上、反复换底。合并在 git 存的内容上做，合完按检出规则写回（git cat-file --filters）。
// 磁盘上的样子（readEntry：{ buf, exec } / { link }）只在磁盘对磁盘的地方用：同步进 worktree、直拷、另存、升级前没有基点的 worktree
function readEntry(file) {
  let st; try { st = fs.lstatSync(file); } catch { return null; }
  if (st.isSymbolicLink()) return { link: fs.readlinkSync(file) };
  if (!st.isFile()) return null;
  return { buf: fs.readFileSync(file), exec: (st.mode & 0o111) !== 0 };
}
function sameEntry(a, b) {
  if (!a || !b) return !a && !b;
  if (a.link !== undefined || b.link !== undefined) return a.link === b.link;
  return a.exec === b.exec && a.buf.equals(b.buf);
}
function writeEntry(file, e) {
  try { if (!e || e.link !== undefined || fs.lstatSync(file).isSymbolicLink()) fs.rmSync(file, { force: true }); } catch { /* 不存在 */ }
  if (!e) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (e.link !== undefined) { fs.symlinkSync(e.link, file); return; }
  fs.writeFileSync(file, e.buf);
  const mode = fs.statSync(file).mode & 0o777;
  fs.chmodSync(file, e.exec ? mode | ((mode & 0o444) >> 2) : mode & ~0o111); // 有读权限的地方补上执行位，和 git 检出一样
}
function saveEntry(mergeDir, rel, label, e) {
  if (!e) return null;
  const f = path.join(mergeDir, `${rel}.${label}`);
  writeEntry(f, e);
  return f;
}

// 路径分批传给 git：Windows 命令行有 32K 字符上限。按个数和总长度一起限（单个超长的路径自己一批）
const GIT_BATCH = 200; const GIT_BATCH_CHARS = 8000;
function batches(list) {
  const out = []; let cur = []; let chars = 0;
  for (const p of list) {
    if (cur.length && (cur.length >= GIT_BATCH || chars + p.length + 3 > GIT_BATCH_CHARS)) { out.push(cur); cur = []; chars = 0; }
    cur.push(p); chars += p.length + 3; // 空格、引号
  }
  if (cur.length) out.push(cur);
  return out;
}
function git(dir, args, opts = {}) {
  const r = spawnSync('git', args, { cwd: dir, maxBuffer: 256 * 1024 * 1024, ...opts });
  if (r.error || r.status !== 0) {
    const msg = (r.stderr ? r.stderr.toString() : '').trim() || (r.error ? r.error.message : `退出码 ${r.status}`);
    const sub = args.find((a, i) => !a.startsWith('-') && args[i - 1] !== '-c') || '';
    throw new SlimError(`git ${sub} 失败（${dir}）：${msg.split('\n')[0]}`, 'technical');
  }
  return r.stdout;
}
const sameGit = (a, b) => (!a || !b ? !a && !b : a.mode === b.mode && a.id === b.id);
// 这棵工作树上 git 的几个开关：filemode / symlinks 决定写回时要不要 chmod、建真链接；prefix 是工作根相对仓库顶层的前缀（--path 要用）
function gitFlags(dir) {
  const flag = (key) => (spawnSync('git', ['config', '--bool', '--get', key], { cwd: dir, encoding: 'utf8' }).stdout || '').trim();
  return { filemode: flag('core.filemode') !== 'false', symlinks: flag('core.symlinks') !== 'false', prefix: git(dir, ['rev-parse', '--show-prefix'], { encoding: 'utf8' }).trim() };
}
// 基点提交里这些文件的 { mode, id }
function baseEntries(dir, rev, files) {
  const out = new Map(files.map((f) => [f, null]));
  for (const part of batches(files)) {
    const stdout = git(dir, ['--literal-pathspecs', 'ls-tree', '-z', rev, '--', ...part.map((f) => `./${f}`)], { encoding: 'utf8' });
    for (const rec of stdout.split('\0')) {
      const m = /^(\d+) (\w+) ([0-9a-f]+)\t([\s\S]*)$/.exec(rec);
      if (m && m[2] === 'blob' && out.has(m[4])) out.set(m[4], { mode: m[1], id: m[3] });
    }
  }
  return out;
}
// 工作树 dir 上这些文件现在「git 会存成什么」，base 是这棵树的基点。不碰用户的 index：在临时 index 上 read-tree base，
// 再 update-index 这些文件（路径从 stdin 传，不受命令行长度限制；被忽略的文件也照算，删了的移出去，不存在的跳过）。
// 默认 --info-only 只算 id、不往对象库写；write 为真时把 blob 写进去（要合并的文件才需要读内容）
function gitEntries(dir, base, files, { write = false } = {}) {
  const out = new Map(files.map((f) => [f, null]));
  if (!files.length) return out;
  const idx = path.join(os.tmpdir(), `tdd-slim-index-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
  const env = { ...process.env, GIT_INDEX_FILE: idx };
  try {
    git(dir, ['read-tree', base], { env });
    // safecrlf=true 时换行转换不可逆会整个中止；这里只是算 git 会存成什么，不提交
    git(dir, ['-c', 'core.safecrlf=false', '-c', 'core.fsmonitor=false', 'update-index', '--add', '--remove', ...(write ? [] : ['--info-only']), '-z', '--stdin'],
      { env, input: `${files.join('\0')}\0` });
    for (const part of batches(files)) {
      for (const rec of git(dir, ['--literal-pathspecs', 'ls-files', '-s', '-z', '--', ...part], { env, encoding: 'utf8' }).split('\0')) {
        const m = /^(\d+) ([0-9a-f]+) \d\t([\s\S]*)$/.exec(rec);
        if (m && out.has(m[3])) out.set(m[3], { mode: m[1], id: m[2] });
      }
    }
  } finally { try { fs.rmSync(idx, { force: true }); fs.rmSync(`${idx}.lock`, { force: true }); } catch { /* 无 */ } }
  return out;
}
function blobOf(dir, id) { return git(dir, ['cat-file', 'blob', id]); }
// 把一个 { mode, id } 按这棵树的检出规则写进工作树：换行、过滤器照 git checkout；core.symlinks=false 时链接写成普通文件
function checkoutBlob(dir, rel, e, flags) {
  const dst = path.join(dir, rel);
  if (!e) { writeEntry(dst, null); return; }
  if (e.mode === '120000' && flags.symlinks) { writeEntry(dst, { link: blobOf(dir, e.id).toString() }); return; }
  const buf = git(dir, ['cat-file', '--filters', `--path=${flags.prefix}${rel}`, e.id]);
  if (flags.filemode) { writeEntry(dst, { buf, exec: e.mode === '100755' }); return; }
  // core.filemode=false：git 不管执行位，写回也不动它——已有文件保持原来的权限（不能把能执行的脚本改成 644），新文件按默认
  try { if (fs.lstatSync(dst).isSymbolicLink()) fs.rmSync(dst, { force: true }); } catch { /* 不存在 */ }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, buf);
}
// 哪些文件不能按文本合：有 filter（git-lfs 之类，git 存的是指针）或 merge 设成 unset / binary
function unmergeableAttrs(dir, files) {
  const out = new Set();
  if (!files.length) return out;
  const r = spawnSync('git', ['check-attr', '-z', '--stdin', 'filter', 'merge'], { cwd: dir, input: `${files.join('\0')}\0`, encoding: 'utf8' });
  if (r.status !== 0) return out;
  const f = r.stdout.split('\0');
  for (let i = 0; i + 2 < f.length; i += 3) {
    const [file, attr, value] = [f[i], f[i + 1], f[i + 2]];
    if ((attr === 'filter' && value !== 'unspecified' && value !== 'unset') || (attr === 'merge' && (value === 'unset' || value === 'binary'))) out.add(file);
  }
  return out;
}

// 收口第一步：这个 task 相对基点改了哪些文件 [{ rel, base, theirs, disk, from }]。base / theirs 是 git 口径；disk 是 worktree 磁盘上的样子，
// 留在内存里，worktree 删掉以后直拷、另存还要用；from 是 worktree 和它的基点，要合并时从那里取 theirs 的内容（placeChanges 在删 worktree 之前调）。
// theirs 和 base 一样（之前几轮的改动已经在基点里，或只改了换行）的不算
function readChanges(dir, base, files) {
  const b = baseEntries(dir, base, files); const t = gitEntries(dir, base, files);
  return files.filter((rel) => !sameGit(b.get(rel), t.get(rel)))
    .map((rel) => ({ rel, base: b.get(rel), theirs: t.get(rel), disk: readEntry(path.join(dir, rel)), from: { dir, base } }));
}
// 主树（或换底后的新 worktree）上这些改动文件现在的样子，git 口径；base 是那棵树的基点。overlapsAt 和 placeChanges 共用一份
function currentAt(root, base, changes) { const m = gitEntries(root, base, changes.map((c) => c.rel)); m.base = base; return m; }
// 撞上了：这个文件在基点之后也被改了（多半是同批别的 task 先收口了），而且和本任务改的不一样
function overlapsAt(current, change) {
  const ours = current.get(change.rel);
  return !sameGit(ours, change.base) && !sameGit(ours, change.theirs);
}

// 把 readChanges 的结果三方放进 target（主树，或换底时新建的 worktree），current 是 currentAt(target, …) 的结果：
// ours 没动过就直接写本任务的版本（或删掉）；两边都改了的文本用 git merge-file 合，有冲突时 markers 为真才写带冲突标记的结果
// （新 worktree，交给合并轮的 coder），为假就保持 target 原样、本任务的版本另存（主树上不留冲突标记）；
// 一方删了、二进制、符号链接、有 filter / 不许合并的：保持 target 原样，本任务的版本另存给人 / 合并轮的 coder 看。
// 返回 { copied, removed, merged:[{file, conflicts}], unmerged:[{file, reason, conflicts?, savedAs}], written }，written 是 target 上实际动过的文件
function placeChanges(changes, target, { mergeDir, label, markers, current }) {
  const out = { copied: [], removed: [], merged: [], unmerged: [], written: [] };
  // 换底时写进新 worktree 的冲突标记，合并轮的 coder 没处理掉（阻塞了，或者检查没覆盖到这个文件）：再收口时主树相对新基点没动，
  // 会被当成普通改动拷过去。往主树写的内容里还有本任务的冲突标记就不写，另存
  const leftover = (buf) => !markers && hasConflictMarkers(buf, label);
  const both = changes.filter((c) => { const o = current.get(c.rel); return !sameGit(o, c.base) && !sameGit(o, c.theirs); });
  const noMerge = unmergeableAttrs(target, both.map((c) => c.rel));
  const flags = both.length ? gitFlags(target) : null;
  // 比较时只算了 id；两边都改了的要读内容，ours / theirs 的 blob 一次写进对象库（基点的本来就在）。按批算，大仓里每次 read-tree 都不便宜
  const oursW = both.length ? gitEntries(target, current.base, both.map((c) => c.rel), { write: true }) : new Map();
  const theirsW = new Map();
  const byDir = new Map();
  for (const c of both) if (c.from) { if (!byDir.has(c.from.dir)) byDir.set(c.from.dir, { base: c.from.base, rels: [] }); byDir.get(c.from.dir).rels.push(c.rel); }
  for (const [dir, g] of byDir) for (const [rel, e] of gitEntries(dir, g.base, g.rels, { write: true })) theirsW.set(rel, e);
  // 中途出错时把已经写了哪些带出去（e.partial），调用方要记账
  try {
    for (const c of changes) {
      const { rel, base, theirs, disk } = c;
      const dst = path.join(target, rel);
      const ours = current.get(rel);
      if (sameGit(ours, base)) {
        // 主树没动：拷 worktree 磁盘上的字节。两边是同一台机器、同一份配置检出的，形态一致
        if (disk && disk.buf && leftover(disk.buf)) { out.unmerged.push({ file: rel, reason: '还留着冲突标记', savedAs: saveEntry(mergeDir, rel, label, disk) }); continue; }
        writeEntry(dst, disk); (disk ? out.copied : out.removed).push(rel); out.written.push(rel); continue;
      }
      if (sameGit(ours, theirs)) continue;
      const save = () => saveEntry(mergeDir, rel, label, disk);
      if (!ours || !theirs) { out.unmerged.push({ file: rel, reason: !ours ? '主树上它已被删除' : '本任务删了它', savedAs: save() }); continue; }
      if ([ours, base, theirs].some((e) => e && e.mode === '120000')) { out.unmerged.push({ file: rel, reason: '符号链接', savedAs: save() }); continue; }
      if (noMerge.has(rel)) { out.unmerged.push({ file: rel, reason: '有 filter 或 merge 属性，不按文本合并', savedAs: save() }); continue; }
      const ow = oursW.get(rel); const tw = c.from ? theirsW.get(rel) : theirs;
      if (!sameGit(ow, ours) || !sameGit(tw, theirs)) { out.unmerged.push({ file: rel, reason: '收口期间文件又变了', savedAs: save() }); continue; }
      const [o, b, t] = [ours, base, theirs].map((e) => (e ? blobOf(target, e.id) : Buffer.alloc(0)));
      if ([o, b, t].some((x) => x.includes(0))) { out.unmerged.push({ file: rel, reason: '二进制文件', savedAs: save() }); continue; }
      // 两边都新建了同名文件时没有 base，按空文件合（git 自己的 add/add 也是这么处理的）
      // 合并输入一律落成普通文件：同名的另存件可能是上次留下的符号链接（另存时保留了链接类型），跟着链接写会改到别的文件
      const tmpOf = (name, buf) => { const f = path.join(mergeDir, `${rel}.${name}`); writeEntry(f, { buf, exec: false }); return f; };
      const files3 = [tmpOf('main', o), tmpOf('base', b), tmpOf(label, t)];
      const r = spawnSync('git', ['merge-file', '-p', '-L', 'main', '-L', 'base', '-L', label, ...files3], { maxBuffer: 256 * 1024 * 1024 });
      // 退出码是冲突块数（超过 127 截成 127），出错是负数（进程退出码 255）
      if (r.error || r.status === null || r.status > 127) { out.unmerged.push({ file: rel, reason: 'git merge-file 失败', savedAs: save() }); continue; }
      if ((r.status > 0 || leftover(r.stdout)) && !markers) {
        out.unmerged.push(r.status > 0
          ? { file: rel, reason: `两边改了同一处，有 ${r.status} 处冲突`, conflicts: r.status, savedAs: save() }
          : { file: rel, reason: '还留着冲突标记', savedAs: save() });
        continue;
      }
      // mode 也按三方：主树没改它就跟本任务的。合出来的是 git 存的样子，按检出规则写回（Windows 上转回 CRLF）
      const mode = base && ours.mode === base.mode ? theirs.mode : ours.mode;
      const id = git(target, ['hash-object', '-w', '--stdin', '--no-filters'], { input: r.stdout, encoding: 'utf8' }).trim();
      out.merged.push({ file: rel, conflicts: r.status });
      if (id === ours.id && mode === ours.mode) continue; // 主树上已经是合出来的样子（上次收口写到一半时合过）：不再写，也不算这次写的
      checkoutBlob(target, rel, { mode, id }, flags);
      out.written.push(rel);
    }
  } catch (e) { if (e && typeof e === 'object') e.partial = out; throw e; }
  return out;
}

// git merge-file -L main … -L <label> 留下的冲突标记：开头一行 <<<<<<< main、结尾一行 >>>>>>> <label>
function hasConflictMarkers(buf, label) {
  const lines = buf.toString('utf8').split(/\r?\n/);
  return lines.includes('<<<<<<< main') && lines.includes(`>>>>>>> ${label}`);
}

// 升级前建的 worktree 没有基点：分不清主树上的改动是谁的。和主树一样的跳过；canCopy(rel) 为真的照旧拷回或删除，
// 其余不碰主树、本任务的版本另存（以前一律覆盖，范围放开之后就会把别的 task 先收口的改动盖掉）
function placeWithoutBase(dir, root, files, { canCopy, mergeDir, label }) {
  const out = { copied: [], removed: [], unmerged: [], written: [] };
  for (const rel of files) {
    const theirs = readEntry(path.join(dir, rel)); const dst = path.join(root, rel);
    if (sameEntry(theirs, readEntry(dst))) continue;
    if (canCopy(rel)) { writeEntry(dst, theirs); (theirs ? out.copied : out.removed).push(rel); out.written.push(rel); continue; }
    out.unmerged.push({ file: rel, reason: '升级前建的 worktree 没有基点，判断不了主树上的改动是谁的', savedAs: saveEntry(mergeDir, rel, label, theirs) });
  }
  return out;
}

// 检查用的文件：按绝对路径记 hash，roots 里可以是目录也可以是单个文件。excluded 是 tdd-slim 自己会写的目录（产物、run、worktree 根），不算
function hashTree(roots, excluded) {
  const out = {};
  const skip = (p) => excluded.some((d) => { const r = path.relative(d, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); });
  const walk = (dir) => {
    let names; try { names = fs.readdirSync(dir); } catch { return; }
    for (const name of names) {
      if (name === '.git') continue; // 只跳过 .git：rules 下真有 node_modules 就是检查脚本的依赖，被改了要看得到
      const abs = path.join(dir, name);
      if (skip(abs)) continue;
      if (isDir(abs)) walk(abs);
      else { try { out[abs] = sha256(fs.readFileSync(abs)); } catch { /* 读不了的不记 */ } }
    }
  };
  for (const r of new Set(roots)) {
    if (skip(r)) continue;
    if (isDir(r)) walk(r);
    else { try { out[r] = sha256(fs.readFileSync(r)); } catch { /* 不存在 */ } }
  }
  return out;
}

function removeWorktree(root, dir) {
  spawnSync('git', ['worktree', 'remove', '--force', dir], { cwd: root, encoding: 'utf8' });
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 已删 */ }
  spawnSync('git', ['worktree', 'prune'], { cwd: root, encoding: 'utf8' });
}

function listFiles(source, rel, acc) {
  const abs = path.join(source, rel === '.' ? '' : rel);
  if (!exists(abs)) return;
  if (!isDir(abs)) { acc.add(rel === '.' ? '' : rel); return; }
  for (const name of fs.readdirSync(abs)) {
    if (IGNORED_DIRS.has(name)) continue;
    const child = rel === '.' ? name : `${rel}/${name}`;
    const childAbs = path.join(source, child);
    if (isDir(childAbs)) listFiles(source, child, acc); else acc.add(child);
  }
}

// 快照 = git status 路径集合 + 关注文件的 hash（writeScope 内全部文件 + 快照时已脏的文件）。
// ignore：相对 root 的前缀列表（产物目录、.cospowers/），永远不算改动。
// writeScope 含 '.' 且有 git 时不整仓 hash：新增/修改/删除都由 git status 差集给出，只对已脏文件记 hash。
// 非 git 仓没有 status 可比，整个工作根都记 hash（tree: true）：writeScope 只是参考范围，范围外的改动也要记得到。
// scopeOnly：只列 writeScope，给升级前记的非 git 快照配对用——那时只记了 writeScope，after 列整个工作根的话，没动过的范围外文件全成了「新增」
function snapshot(root, writeScope, opts = {}) {
  const prefixes = opts.ignore || ['.cospowers/'];
  const entries = gitStatusEntries(root);
  const git = entries ? entries.map((e) => e.path).filter((p) => !ignored(p, prefixes)) : null;
  const files = new Set();
  // 人工交接期间可能提交代码，不能只靠 dirty 集合发现变化。
  if (opts.full && git) {
    const listed = gitFiles(root);
    if (!listed) throw new SlimError('人工交接快照无法列出 git 文件', 'technical');
    for (const p of listed) files.add(p);
  }
  const tree = !git && !opts.scopeOnly;
  if (tree) listFiles(root, '.', files);
  const whole = writeScope.includes('.');
  if (!(whole && git)) for (const p of writeScope) listFiles(root, p, files);
  for (const p of git || []) files.add(p);
  const hashes = {};
  for (const p of files) {
    if (!p || ignored(p, prefixes)) continue;
    const abs = path.join(root, p);
    try { if (!isDir(abs)) hashes[p] = sha256(fs.readFileSync(abs)); } catch { /* 消失的文件不记 */ }
  }
  return { git, hashes, ignore: prefixes, at: nowIso(), ...(tree ? { tree: true } : {}), ...(opts.full ? { full: true } : {}) };
}

function diffSnapshot(before, after) {
  const changed = new Set();
  for (const [p, h] of Object.entries(after.hashes)) if (before.hashes[p] !== h) changed.add(p);
  for (const p of Object.keys(before.hashes)) if (!(p in after.hashes)) changed.add(p);
  if (before.git && after.git) {
    const prev = new Set(before.git);
    for (const p of after.git) if (!prev.has(p)) changed.add(p);
  }
  const prefixes = before.ignore || after.ignore || ['.cospowers/'];
  return [...changed].filter((p) => !ignored(p, prefixes)).sort();
}

function inScope(file, writeScope) {
  return writeScope.some((s) => s === '.' || file === s || file.startsWith(`${s}/`));
}

// ---------- brief ----------
function extractSection(file, anchor) {
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/);
  let decoded = anchor; try { decoded = decodeURIComponent(anchor); } catch { /* 原样 */ }
  const want = decoded.trim().replace(/\s+/g, ' ');
  const slug = (v) => v.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/gu, '-');
  let start = -1; let level = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(lines[i]);
    if (!m) continue;
    const title = m[2].trim().replace(/\s+/g, ' ');
    if (title === want || slug(title) === slug(want)) { start = i; level = m[1].length; break; }
  }
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const m = /^(#{1,6})\s/.exec(lines[i]);
    if (m && m[1].length <= level) { end = i; break; }
  }
  return { text: lines.slice(start, end).join('\n').trim(), start: start + 1, end, lines: end - start };
}

function designSections(source, refs) {
  const out = [];
  for (const ref of refs || []) {
    const [filePart, anchor] = ref.includes('#') ? [ref.slice(0, ref.indexOf('#')), ref.slice(ref.indexOf('#') + 1)] : [ref, null];
    const file = path.isAbsolute(filePart) ? filePart : path.join(source, filePart);
    if (!exists(file)) { out.push({ ref, text: null, note: '文件不存在' }); continue; }
    if (!anchor) { out.push({ ref, text: null, note: '整份文件，按需自行阅读' }); continue; }
    const sec = extractSection(file, anchor);
    if (!sec) out.push({ ref, text: null, note: '锚点未命中，按需自行阅读该文件' });
    else if (sec.lines > BRIEF_INLINE_LINES) out.push({ ref, text: null, note: `第 ${sec.start}–${sec.end} 行共 ${sec.lines} 行，超过内联上限 ${BRIEF_INLINE_LINES} 行，按行号自行阅读` });
    else out.push({ ref, text: sec.text });
  }
  return out;
}

function neighborFiles(source, writeScope, limit = 60, artifactRoots = artifactRootsFor(source)) {
  const dirs = new Set();
  for (const p of writeScope) {
    if (p === '.') continue;
    const abs = path.join(source, p);
    dirs.add(isDir(abs) ? p : path.posix.dirname(p));
  }
  const out = [];
  for (const d of [...dirs].sort()) {
    const abs = path.join(source, d === '.' ? '' : d);
    if (!isDir(abs)) continue;
    for (const name of fs.readdirSync(abs).sort()) {
      if (IGNORED_DIRS.has(name)) continue;
      const rel = d === '.' ? name : `${d}/${name}`;
      if (artifactRoots.some((directory) => {
        const relative = path.relative(directory, path.join(source, rel));
        return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
      })) continue;
      if (!isDir(path.join(source, rel))) out.push(rel);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

// namesOnly 给 RED 用：失败原因全是"还没实现"，trace 是噪音。超过 maxItems 条只列前面的，其余指向完整 report
function failureLines(report, { maxLines = 30, maxItems = BRIEF_FAILURE_ITEMS, namesOnly = false, reportPath = null } = {}) {
  const tests = (((report || {}).ctrf || {}).results || {}).tests || [];
  const failed = tests.filter((t) => t.status === 'failed' || t.status === 'other');
  const lines = failed.slice(0, maxItems).map((t) => {
    const loc = t.filePath ? ` (${t.filePath}${t.line ? `:${t.line}` : ''})` : '';
    const kind = t.extra && t.extra.kind ? ` [${t.extra.kind}]` : '';
    if (namesOnly) return `  - ${t.name}${loc}${kind}`;
    const trace = t.trace ? `\n${t.trace.split('\n').slice(0, maxLines).map((l) => `      ${l}`).join('\n')}` : '';
    const message = t.message && !(t.trace || '').trim().startsWith(t.message.trim()) ? `\n      ${t.message}` : '';
    return `  - ${t.name}${loc}${kind}${message}${trace}`;
  });
  if (failed.length > maxItems) lines.push(`  - …还有 ${failed.length - maxItems} 条${reportPath ? `，完整报告：${reportPath}` : ''}`);
  return lines.join('\n');
}

// finally 的 brief 是需求索引，交给 finally 里的 agent step（如 review）：这次需求要做什么。不含 coder 工单那些内容。
// 需求从哪个入口进来只有 manager 知道：decompose 有 tasks.json，--doc 有文档路径，--objective 只有原文。文档只列路径，读的人自己去读。
function renderRunBrief(state) {
  const list = (arr) => arr.map((x, i) => `${i + 1}. ${typeof x === 'string' ? x : JSON.stringify(x)}`).join('\n');
  const tasks = state.order.map((id) => ({ id, t: state.tasks[id].task }));
  const source = state.tasksPath ? `任务拆解：${state.tasksPath}`
    : tasks.some(({ t }) => (t.designRefs || []).length) ? '文档（--doc），路径见下' : '一句话需求（--objective），原文见下';
  const parts = [`# brief · FINALLY · 需求索引\n\n需求来源：${source}`];
  for (const { id, t } of tasks) {
    const acceptance = t.acceptance && t.acceptance.length ? `### acceptance\n${list(t.acceptance)}` : '### acceptance\n（无。只对照 objective 原文判，原文没说的不算缺陷）';
    const refs = t.designRefs && t.designRefs.length ? `\n### 需求 / 设计文档（自己读）\n${list(t.designRefs)}` : '';
    parts.push(`## ${id}\nobjective: ${t.objective}\n${acceptance}${refs}`);
  }
  return `${parts.join('\n\n')}\n`;
}

// 收口合并的记录（state 里的 overlaps）写成 brief 的「合并」节。todo：这些记录还没交给过 coder（合并轮，或阻塞后续跑的第一轮）；
// 这时有冲突标记或合不了的就要求处理掉——阻塞收口时主树上保留的是别人的版本，本任务的改动只在另存的文件里
function mergeSection(state, overlaps, at, todo) {
  const objective = (id) => { const x = state.tasks && state.tasks[id]; const s = x ? String(x.task.objective || '').split(/\r?\n/).find((l) => l.trim()) || '' : ''; return s ? `${id}（${s.length > 80 ? `${s.slice(0, 77)}…` : s}）` : id; };
  const lines = overlaps.map((o) => {
    const who = o.with && o.with.length ? `和 ${o.with.map(objective).join('、')}都改了` : '主树上有人直接改过（不是本 run 的任务拷回的）';
    const how = o.unmerged
      ? `无法自动合并（${o.reason}），保留的是主树上的版本${o.savedAs ? `；本任务的版本另存在 ${o.savedAs}` : ''}`
      : o.conflicts ? `合并后留下 ${o.conflicts} 处冲突标记（<<<<<<< main … >>>>>>> 本任务）` : '已自动合并，没有冲突';
    return `- ${at(o.file)}：${who}，${how}`;
  });
  const ask = todo && overlaps.some((o) => o.unmerged || o.conflicts > 0)
    ? '把冲突处理掉：两边加的东西都要留下，保留两边的意图，去掉所有冲突标记；无法自动合并的，对照另存的版本把本任务要的改动补回去，别把主树上别人的改动盖掉。'
    : '合并后检查没过的话，先看是不是两边的改动在语义上打架。';
  return `## 合并\n本任务收口时，下面的文件在主树上也被改过（多半是同批别的任务先收口了），做了三方合并：\n${lines.join('\n')}\n\n${ask}`;
}

// guidance：用户续跑时带的原话；trigger：FIX 任务的触发失败（finally 那条 step 的结果）
// workDir：task 在 worktree 里时的工作根。子代理的当前目录是主项目，brief 里的相对路径会被它照着写进主树（10-16 devenv 实测，
// 写测试的子代理把测试写进主树、worktree 里没有，RED 判不成立），所以这时路径一律写成工作根下的绝对路径。
// merge：收口合并的记录，合并轮和它之后的那一轮都带上；mergeTodo：这些记录还没交给过 coder
function renderBrief({ state, task, round, goal, writeScope, testPaths, previous, selfCheck, blockedNote, guidance, trigger, workDir, merge, mergeTodo }) {
  const t = task.task;
  const list = (arr) => (arr && arr.length ? arr.map((x, i) => `${i + 1}. ${x}`).join('\n') : '（无）');
  const at = (p) => (workDir ? (p === '.' ? workDir : path.join(workDir, p)) : p);
  const resultLine = (p) => (p.pass
    ? `- ${p.step}：通过`
    : `- ${p.step}：未通过${p.summary ? `（${p.summary}）` : ''}\n${failureLines(p.report, { namesOnly: !!p.expectFail, reportPath: p.reportPath })}`);
  const parts = [];
  parts.push(`# brief · ${task.id} · round ${round} · goal: ${goal}`);
  parts.push(goal === 'author-tests'
    ? '本轮只写测试（和让测试能编译的签名桩），不写实现。写完退出，测试不需要通过。'
    : goal === 'fix-finally'
      ? '本轮修的是整体验收时发现的失败，涉及多个任务的产出。'
      : goal === 'merge'
        ? '本轮做合并收尾：本任务的改动收口时和别的改动撞在同一个文件上。按「合并」一节处理完，用自检命令跑一次，退出。'
        : '本轮实现任务。写完用自检命令跑一次，格式化，再跑一次，退出。');
  if (workDir) parts.push(`## 工作目录\n${workDir}\n\n所有读写都在这里：Bash 先 cd 到这里，文件用绝对路径。这是这个任务专用的工作副本，不是你启动时的目录，写到别处的改动不算这个任务的。`);
  parts.push(`## 任务\nid: ${task.id}\nobjective: ${t.objective}`);
  if (t.acceptance) parts.push(`### acceptance\n${list(t.acceptance)}`);
  if (t.testRequirements) parts.push(`### testRequirements\n${list(t.testRequirements)}`);
  if (t.outputs && t.outputs.length) parts.push(`### outputs（必须产生的文件）\n${list(t.outputs)}`);
  // 人看过阻塞原因之后给的方向，紧跟任务，比上一轮结果先读到
  if (guidance && guidance.length) parts.push(`## 用户补充\n上次阻塞后，用户让它接着跑时补充的话（原文）：\n${list(guidance)}`);
  if (merge && merge.length) parts.push(mergeSection(state, merge, at, goal === 'merge' || mergeTodo));
  // writeScope 是拆解时（还没看代码）的预测，不是围栏：拆解漏了共享文件时硬守范围只能 blocked
  parts.push(`## 参考范围\n拆解时预计要改的文件，优先在这里改；任务确实需要改别的文件就改，外面会记录。\`.cospowers/\` 下除了 blocked.md 一律不改。\n\n${list(writeScope.map(at))}${testPaths && testPaths.length ? `\n\n测试路径：\n${list(testPaths.map(at))}` : ''}`);
  const sections = designSections(state.docsSource || state.source, t.designRefs); // 设计文档在主项目里，源码可能在 worktree / 子仓
  if (sections.length) {
    parts.push(`## 设计依据\n${sections.map((s) => (s.text ? `### ${s.ref}\n${s.text}` : `### ${s.ref}\n（${s.note}）`)).join('\n\n')}`);
  }
  const docsSource = state.docsSource || state.source;
  const taskRoot = task.root || docsSource;
  const artifactRoots = artifactRootsFor(docsSource).flatMap((directory) => {
    const relative = path.relative(taskRoot, directory);
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return [directory];
    return [directory, path.resolve(state.source, relative)];
  });
  const neighbors = neighborFiles(state.source, writeScope, 60, artifactRoots);
  const depFiles = [];
  for (const dep of t.dependencies || []) {
    const d = state.tasks[dep];
    if (d && d.changedFiles && d.changedFiles.length) depFiles.push(`${dep}：${d.changedFiles.join('，')}`);
  }
  // 上一轮：改过哪些文件、留了什么 blocked.md，都要让这一轮的 coder 看到；brief 只带最近一轮，不累积
  const lastRound = (task.rounds || [])[(task.rounds || []).length - 1] || null;
  const lastChanged = lastRound && lastRound.changedFiles ? lastRound.changedFiles : [];
  parts.push(`## 可以读的文件\n项目根：${state.source}\n\n参考范围所在目录的相邻文件：\n${list(neighbors.map(at))}${lastChanged.length ? `\n\n上一轮改过的文件：\n${list(lastChanged.map(at))}` : ''}${depFiles.length ? `\n\n依赖任务改过的文件：\n${list(depFiles)}` : ''}`);
  // FIX 第 2 轮起「上一轮结果」只剩它自己 after 的结果，触发它的 finally 失败每轮都要带上，不然 coder 不知道要修什么
  if (trigger && trigger.length) parts.push(`## 整体验收失败\n触发这个修复任务的 finally 失败，修好它们 finally 才会重跑：\n${trigger.map(resultLine).join('\n')}`);
  if (previous && previous.length) parts.push(`## 上一轮结果\n${previous.map(resultLine).join('\n')}`);
  // blocked.md 单独成节：上一轮「没改动 + blocked.md」提前阻塞时没有 step 结果，续跑那一轮也要看到它
  const blocked = lastRound && lastRound.blockedPath && exists(lastRound.blockedPath) ? fs.readFileSync(lastRound.blockedPath, 'utf8').trim() : '';
  if (blocked) parts.push(`## 上一轮 coder 留下的 blocked.md\n${blocked}`);
  if (blockedNote) parts.push(`## 注意\n${blockedNote}`);
  parts.push(`## 自检命令\n${selfCheck ? `在 ${state.source} 下执行（项目声明的测试命令，原样跑，不改它）：\n\n    ${selfCheck}` : '无。不要运行任何测试或编译命令。'}`);
  parts.push(`## 交付\n做不完的写到 ${task.artifactDir}/blocked.md，一行一条。不写摘要。`);
  return `${parts.join('\n\n')}\n`;
}

function renderPrompt(config, projectRoot, roleNames, promptFile) {
  const body = fs.readFileSync(promptFile, 'utf8');
  const roles = [];
  let total = 0;
  for (const name of roleNames || []) {
    const text = fs.readFileSync(resolveRole(projectRoot, name), 'utf8').trim();
    total += text.length;
    roles.push(text);
  }
  if (total > ROLE_BUDGET_CHARS) throw new SlimError(`roles 总量 ${total} 字符，超过上限 ${ROLE_BUDGET_CHARS}（约 3K token）；删掉几条或拆产线`, 'config');
  return body
    .replace('{{ROLES}}', roles.length ? roles.join('\n\n') : '按仓库现有风格写，能通过 acceptance 的最短写法。')
    .replace('{{SELF_CHECK_LIMIT}}', String(config.selfCheckLimit ?? 2));
}

// ---------- step 执行 ----------
function commandArgv(run, requestPath, projectRoot) {
  const tokens = run.match(/(?:[^\s"]+|"[^"]*")+/g).map((t) => t.replace(/^"|"$/g, ''));
  // 首个 token 像文件路径（带目录或脚本后缀）就按 rules/7-tdd-slim → rules/tdd-slim → 项目根 → 插件根解析
  if (projectRoot && !path.isAbsolute(tokens[0]) && (/[\/]/.test(tokens[0]) || /\.(m?js|cjs|sh|py)$/.test(tokens[0]))) tokens[0] = resolveAsset(projectRoot, tokens[0]);
  const first = tokens[0];
  if (/\.(m?js|cjs)$/.test(first)) return [process.execPath, first, ...tokens.slice(1), requestPath];
  if (/\.sh$/.test(first)) return ['sh', first, ...tokens.slice(1), requestPath];
  return [...tokens, requestPath];
}

function readReport(reportPath) {
  if (!exists(reportPath)) return { error: 'report.json 不存在' };
  try {
    const report = readJson(reportPath);
    if (!report || typeof report !== 'object') return { error: 'report.json 不是对象' };
    return { report };
  } catch (e) { return { error: `report.json 不是合法 JSON：${e.message}` }; }
}

function failedTests(report) { return (((report.ctrf || {}).results || {}).tests || []).filter((t) => t.status !== 'passed'); }

// 工具或环境不可用不是代码的问题：失败项全是 env 类时当技术失败，不拿它去起修复轮。command step 和出 report 的 agent step 共用
function envOnlyFailure(step, report) {
  if (step.expect === 'fail' || report.pass !== false) return null;
  const failed = failedTests(report);
  if (failed.length && failed.every((t) => (t.extra || {}).kind === 'env')) return `step ${step.id} 环境不可用：${report.summary || failed[0].message || ''}`;
  return null;
}

// command step 拿到最终 report（同步写完，或 async 回来）之后的判定：返回 { ok, pass, report, expectFail } 或 { technical, error }
function judgeCommandReport(step, report) {
  const expectFail = step.expect === 'fail';
  if (expectFail && report.pass === false) {
    // RED 只排除"环境不可用"（命令不存在、工具挂了）。编译失败照算 RED：测试编不过就是 TDD 的第一个红，coder 拿到编译错误照样能推进。
    if (failedTests(report).some((t) => (t.extra || {}).kind === 'env')) return { technical: true, error: `step ${step.id}（expect fail）失败原因是环境不可用，不能算 RED：${report.summary || ''}` };
  }
  const env = envOnlyFailure(step, report);
  if (env) return { technical: true, error: env };
  const ok = expectFail ? report.pass === false : report.pass === true;
  return { ok, pass: report.pass, report, expectFail };
}

// 跑一条 command step：返回 { ok, pass, report, expectFail } / { technical, error } / { waiting, report } / { pending, report }
// pending：async step 已提交、外部任务还在跑。manager 把它记进 awaiting 后返回，不在进程里干等
function runCommandStep(step, request) {
  const started = Date.now();
  const timeoutMs = (step.timeout || 600) * 1000;
  const argv = commandArgv(step.run, request.__requestPath, request.source);
  const r = spawnSync(argv[0], argv.slice(1), {
    cwd: request.source, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, TDD_SLIM_REQUEST: request.__requestPath, TDD_SLIM_REPORT: request.reportPath },
  });
  const logPath = path.join(request.artifactDir, 'stdout.log'); // artifactDir 是这个 step 自己的目录
  writeText(logPath, `${r.stdout || ''}\n--- stderr ---\n${r.stderr || ''}`);
  if (r.error && r.error.code === 'ETIMEDOUT') return { technical: true, error: `step ${step.id} 超时（${step.timeout || 600}s）` };
  if (r.error) return { technical: true, error: `step ${step.id} 无法启动：${r.error.message}（${argv[0]}）` };
  let { report, error } = readReport(request.reportPath);
  if (error) return { technical: true, error: `step ${step.id}：${error}；退出码 ${r.status}，日志 ${logPath}` };
  if (report.waiting === true) {
    if (r.status !== 0 || report.pass !== undefined || report.async === true || step.async || step.expect === 'fail') {
      return { technical: true, error: `step ${step.id}：waiting 不能与 pass、async、expect:fail 或非零退出码混用` };
    }
    return { waiting: true, report };
  }
  if (report.async === true || typeof report.pass !== 'boolean') {
    if (!step.async) return { technical: true, error: `step ${step.id} 的 report 没有 boolean pass 且未声明 async` };
    return { pending: true, report };
  }
  report.step = report.step || step.id;
  report.durationMs = report.durationMs ?? (Date.now() - started);
  writeJson(request.reportPath, report);
  return judgeCommandReport(step, report);
}

function summarizeReport(report) {
  const s = (((report || {}).ctrf || {}).results || {}).summary;
  if (!s) return report && report.summary ? report.summary : '';
  // env 项是 other 不是 failed，不单列的话"0 失败 / 1 总"读起来像没失败
  const env = failedTests(report).filter((t) => (t.extra || {}).kind === 'env').length;
  return `${s.failed || 0} 失败 / ${s.tests || 0} 总${env ? ` · ${env} 项环境不可用` : ''}`;
}

module.exports = {
  PROTOCOL, STAGE_DIR, DECOMPOSE_DIR, PLUGIN_ROOT, SlimError,
  readJson, writeJson, writeText, exists, isDir, nowIso, toPosix, sleepMs, renderRunBrief,
  artifactRootsFor, resolveDocsRoot, resolveStageProductRoot, layout, rulesDirs, resolveAsset, resolveRole, loadConfig, TESTS_EXAMPLE,
  validateTasks, normalizeScope, scopesOverlap, nextBatch,
  globToRegExp, testPathsOf, expandTests, shellQuote, listFiles,
  snapshot, diffSnapshot, inScope, ignored, parseStatusZ, isGitRepo, hasHead, gitStatusEntries,
  pathBatches: batches, addWorktree, hasSubrepos, syncDirtyIntoWorktree, commitBase, readEntry, sameEntry, writeEntry, readChanges, currentAt, overlapsAt, placeChanges, gitEntries, realCaseScope, placeWithoutBase, hasConflictMarkers, hashTree, removeWorktree,
  extractSection, designSections, neighborFiles, renderBrief, renderPrompt, failureLines,
  commandArgv, runCommandStep, readReport, summarizeReport, envOnlyFailure, judgeCommandReport,
};
