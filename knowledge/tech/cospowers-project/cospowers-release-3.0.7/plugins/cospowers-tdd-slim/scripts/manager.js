#!/usr/bin/env node
'use strict';
// tdd-slim manager：唯一的胶水。命令：init / next / advance / fix / run / status / tests。
// 状态机只有一个动作 advance：能不用模型做的全做掉，碰到要模型的就返回一个 spawn 请求。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const crypto = require('crypto');
const L = require('./lib');

const USAGE = `用法：
  manager.js init    --project <root> [--tasks <tasks.json> | --objective "<需求>" | --doc <文档.md>] [--scope a,b] [--run <id>] [--config <file>] [--out <产物目录>]
  manager.js next    --state <state.json>
  manager.js advance --state <state.json> (--task <id> | --finally) [--agent-done] [--retry] [--resume <waiting.key>]
  manager.js advance --state <state.json> (--task <id> | --finally) --extend <N> [--note "<用户原话>"]   # 阻塞后续跑：task 从当前轮起再给 N 轮；finally 给卡住的修复任务再 N 轮，或再允许起 N 个修复任务
  manager.js fix     --state <state.json> --task <id> --report <report.json> [--extend <N>]   # --reset-rounds 等同 --extend <配置的 maxRounds>
  manager.js fix     --project <root> --report <report.json> --scope a,b [--objective "<说明>"]
  manager.js run     --state <state.json>            # 脚本控制器：coder 必须是 kind=command，agent step 需配 agentCommand
  manager.js status  --state <state.json>
  manager.js tests   --project <root> [--config <file>] [--timeout <秒>]   # 把项目声明的 tests 契约真跑一次：glob 匹配到了什么、命令退出码多少
所有命令 stdout 只输出一份 JSON。退出码：0 正常 / 1 after 未通过（tests：命令退出非 0）/ 2 阻塞 / 3 用法或配置错误 / 10 技术失败（tests：命令不存在或超时）`;

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true; else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

function emit(value, code = 0) { process.stdout.write(`${JSON.stringify(value, null, 2)}\n`); process.exit(code); }
function fail(message, code = 3) { process.stdout.write(`${JSON.stringify({ error: message }, null, 2)}\n`); process.exit(code); }

// ---------- state ----------
function loadState(file) {
  if (!file) throw new L.SlimError('缺 --state');
  const state = L.readJson(path.resolve(file));
  state.__path = path.resolve(file);
  return state;
}
function saveState(state) { const { __path, __opts, ...rest } = state; L.writeJson(__path, rest); }

function taskRoot(state, task) { return path.resolve(state.source, task.repository || '.'); }

// tdd-slim 自己写产物的目录（产物根，绝对路径）。run 开始时定下存进 state，之后不再现算，同一个 run 前后排除的目录保持一致。
// 升级前建的 run 没有这个字段，第一次用到时算一次存下
function artifactRoots(state) {
  if (!state.artifactRoots) state.artifactRoots = L.artifactRootsFor(state.source);
  return state.artifactRoots;
}
// 产物目录、.cospowers/ 永远不算改动。前缀相对 task 的 root 计算（root 在产物目录之外时只剩 .cospowers/）。
function ignorePrefixes(state, root) {
  const out = ['.cospowers/'];
  const runRoot = path.dirname(state.__path);
  for (const abs of [...artifactRoots(state), runRoot]) {
    const rel = path.relative(root, abs);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) out.push(`${L.toPosix(rel)}/`);
  }
  return [...new Set(out)];
}

function newTaskState(state, task, opts = {}) {
  const artifactDir = path.join(path.dirname(state.__path), opts.dirPrefix || 'tasks', task.id);
  return {
    id: task.id, task, root: taskRoot(state, task), wt: null, status: 'pending', round: 0,
    cursor: opts.skipBefore ? { phase: 'coder' } : { phase: 'before', index: 0 },
    awaiting: null, changedFiles: [], before: [], rounds: [], notes: [], artifactDir,
    startedAt: null, endedAt: null,
  };
}

function findLatestTasks(projectRoot) {
  const dir = path.join(L.resolveStageProductRoot(projectRoot, 'task-decompose', L.DECOMPOSE_DIR), 'output');
  if (!L.isDir(dir)) return null;
  const candidates = fs.readdirSync(dir)
    .map((name) => path.join(dir, name, 'tasks.json'))
    .filter(L.exists)
    .map((file) => ({ file, mtime: fs.statSync(file).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  return candidates.length ? candidates[0].file : null;
}

// run id 要能从同样的输入再算出来，init 才续得上：decompose 产物按目录名，--doc / --objective 按输入内容取哈希
// tasksPath 形如 <上游 decompose 产物根>/output/<runId>/tasks.json，runId 取 tasks.json 所在目录名（不依赖 outdir 段，兼容各阶段 outdir 配置）
function runIdFor(tasksPath, explicit, seed) {
  if (explicit) return String(explicit);
  if (tasksPath) {
    const m = /[\\/]output[\\/]([^\\/]+)[\\/]tasks\.json$/.exec(tasksPath);
    if (m) return decodeURIComponent(m[1]);
  }
  if (seed) return `slim-${crypto.createHash('sha256').update(seed).digest('hex').slice(0, 8)}`;
  return `slim-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}`;
}

// 运行模式与 tdd-init 同一口径：项目 .cospowers/stage-config.json 的 autorun 为 true 才是 autorun；没有文件、没有字段、读不出来都按 interactive
function runModeOf(projectRoot) {
  try {
    const c = L.readJson(path.join(projectRoot, '.cospowers', 'stage-config.json'));
    return c && typeof c === 'object' && c.autorun === true ? 'autorun' : 'interactive';
  } catch { return 'interactive'; }
}

function cmdInit(args) {
  const projectRoot = path.resolve(args.project || '.');
  let config;
  try { config = L.loadConfig(projectRoot, args.config); } catch (e) {
    if (!(e instanceof L.SlimError) || e.code !== 'config') throw e;
    // 多半是第一次在这个项目用：interactive 转配置 skill 带用户配；autorun 不代配，让用户手动调用去配
    const runMode = runModeOf(projectRoot);
    return emit({
      error: e.message, kind: 'config', runMode,
      hint: runMode === 'autorun'
        ? 'autorun 下不代配：停下报失败，告诉用户手动调用 cos-tdd-slim（会带着配置）或 cos-tdd-slim-config，配好后再续跑'
        : '用 Skill 调 cos-tdd-slim-config，参数写项目根与本条 error；它结束后用同样参数再 init 一次',
    }, 3);
  }
  let tasks; let tasksPath = null; let seed = null;
  if (args.objective || args.doc) {
    // 不走上游：一句需求（--objective）和/或一份普通文档（--doc，需求 / 设计 / 任务说明都行），造一个单 task 的 run
    const scope = args.scope ? String(args.scope).split(',').map(L.normalizeScope) : ['.'];
    const docs = args.doc ? String(args.doc).split(',').map((d) => path.resolve(d)) : [];
    for (const d of docs) if (!L.exists(d)) throw new L.SlimError(`--doc 文件不存在：${d}`);
    const designRefs = docs.map((d) => (d.startsWith(projectRoot + path.sep) ? L.toPosix(path.relative(projectRoot, d)) : d));
    let objective = args.objective ? String(args.objective) : null;
    if (!objective) {
      const head = fs.readFileSync(docs[0], 'utf8').split(/\r?\n/).map((l) => l.trim()).find((l) => l);
      objective = `按文档 ${designRefs[0]} 实现${head ? `：${head.replace(/^#+\s*/, '')}` : ''}`;
    }
    tasks = [{ id: 'TASK-001', objective, outputs: [], dependencies: [], repository: '.', writeScope: scope, designRefs }];
    seed = JSON.stringify({ projectRoot, designRefs, objective, scope });
  } else {
    tasksPath = args.tasks ? path.resolve(args.tasks) : findLatestTasks(projectRoot);
    if (!tasksPath) throw new L.SlimError(`找不到 tasks.json：请传 --tasks，或先完成 decompose 阶段（${path.join(L.resolveStageProductRoot(projectRoot, 'task-decompose', L.DECOMPOSE_DIR), 'output')}）`, 'tasks');
    tasks = L.validateTasks(L.readJson(tasksPath));
  }
  const run = runIdFor(tasksPath, args.run, seed);
  const outRoot = args.out ? path.resolve(args.out) : null;
  const lay = L.layout(projectRoot, run, outRoot);
  if (L.exists(lay.statePath) && !args.force) {
    return emit({ run, statePath: lay.statePath, resumed: true, note: '已有 state，直接续跑；要重来加 --force' });
  }
  const state = {
    protocol: L.PROTOCOL, run, source: projectRoot, tasksPath, outRoot, createdAt: L.nowIso(),
    config, order: tasks.map((t) => t.id), tasks: {}, finally: { status: 'pending', round: 0, fixCount: 0, cursor: { phase: 'steps', index: 0 }, results: [], fixTask: null },
    status: 'running', artifactRoots: L.artifactRootsFor(projectRoot), __path: lay.statePath,
  };
  for (const t of tasks) {
    const ts = newTaskState(state, t);
    if (!L.isDir(ts.root)) throw new L.SlimError(`${t.id} 的 repository 目录不存在：${ts.root}`, 'tasks');
    ts.task = { ...t, writeScope: L.realCaseScope(ts.root, t.writeScope) }; // 大小写不敏感的仓库里纠正成磁盘上的真实大小写，tasks.json 不动
    state.tasks[t.id] = ts;
  }
  // plan 给控制器画一次任务关系：每个 task 一句目标、依赖、可写范围，以及按现状模拟出来的分批（算分批时顺带把能不能并行记进 state）
  const plan = { tasks: state.order.map((id) => { const t = state.tasks[id].task; return { id, objective: firstLine(t.objective), dependencies: t.dependencies || [], writeScope: t.writeScope }; }), batches: plannedBatches(state) };
  saveState(state);
  emit({ run, statePath: lay.statePath, tasks: state.order, config: config.__file, tasksPath, isolation: isolationMode(state), maxParallel: config.maxParallel, maxRounds: config.maxRounds, plan });
}

// ---------- worktree 隔离 ----------
// auto：maxParallel > 1 且 task 的仓库是 git 仓时用 worktree；worktree：强制；none：就地。
// worktree 默认放 ~/.cospowers/tdd-slim-wt，不放 tmp：coder 的改动只在 worktree 里，tmp 被清就是丢活，续不回来。
function isolationMode(state) { return state.config.isolation || 'auto'; }
function wantsWorktree(state, ts) {
  const mode = isolationMode(state);
  if (mode === 'none' || ts.id.startsWith('FIX-')) return false;
  if (mode === 'worktree') return true;
  return state.config.maxParallel > 1;
}
function workRoot(ts) { return ts.wt || ts.root; }
// worktree 目录带项目指纹：不同项目（或同一仓库的两份检出）run id 相同时，各自的 worktree 不会被对方当残留删掉
function projectTag(root) {
  let real = path.resolve(root); try { real = fs.realpathSync(real); } catch { /* 用原路径 */ }
  return crypto.createHash('sha256').update(real).digest('hex').slice(0, 8);
}

function worktreeBase(state) {
  return state.config.worktreeRoot ? path.resolve(state.source, state.config.worktreeRoot) : path.join(os.homedir(), '.cospowers', 'tdd-slim-wt');
}

// 建一个 worktree：git worktree add、同步主树未提交的改动、带上项目 step、基点提交。返回 { dir, base, createdAt, synced } 或 { error }
function buildWorktree(state, ts, dir) {
  if (L.exists(dir)) L.removeWorktree(ts.root, dir); // 同一项目同一 run 的残留（续跑、被杀），清掉重建
  const r = L.addWorktree(ts.root, dir);
  if (r.error) return { error: r.error.split('\n')[0] };
  const createdAt = L.nowIso(); // 这之后别的 task 拷回主树的文件，收口时才可能和它撞上
  const synced = L.syncDirtyIntoWorktree(ts.root, dir, ignorePrefixes(state, ts.root));
  // 项目自己的 step 脚本在 .cospowers/rules/7-tdd-slim/（或旧目录 rules/tdd-slim/），通常被 .cospowers/.gitignore 忽略、不在 HEAD 里；
  // tests.run 在 worktree 里执行、按相对路径引用它们，所以整目录带过去（.cospowers/ 不进快照，不算改动）
  for (const rules of L.rulesDirs(ts.root)) {
    if (L.isDir(rules)) fs.cpSync(rules, path.join(dir, path.relative(ts.root, rules)), { recursive: true });
  }
  const base = L.commitBase(dir, `tdd-slim base ${state.run} ${ts.id}`);
  if (base.error) { L.removeWorktree(ts.root, dir); return { error: `基点提交失败：${base.error.split('\n')[0]}` }; }
  return { dir, base: base.sha, createdAt, synced };
}

// 返回 null，或建不出 worktree 的原因（调用方按技术失败处理）
function ensureWorktree(state, ts) {
  if (ts.wt || ts.wtTried) return null;
  ts.wtTried = true;
  if (!wantsWorktree(state, ts)) return null;
  const reason = inPlaceReason(state); // 已经判定逐个就地跑（不是 git 仓、有子仓……），不用再去试
  if (reason) { if (!ts.notes.includes(`就地执行：${reason}`)) ts.notes.push(`就地执行：${reason}`); return null; } // 续跑、重试会再走到这里，同一句不重复记
  if (!L.isGitRepo(ts.root)) { ts.notes.push('repository 不是 git 仓，worktree 隔离不可用，就地执行'); return null; }
  if (L.hasSubrepos(ts.root)) { ts.notes.push('仓库里有子仓（submodule），git worktree 检不出子仓代码，就地执行'); return null; }
  const dir = path.join(worktreeBase(state), `${encodeURIComponent(state.run)}-${projectTag(state.source)}`, ts.id);
  const built = buildWorktree(state, ts, dir);
  if (built.error) {
    // 并行时退回就地执行，主树上就同时有它和别的 task（收口、别的就地 task）在写，快照分不清谁改了什么
    if (parallelLimit(state) > 1) return `worktree 建不出来：${built.error}。并行时不能退回就地执行（同在主树里改分不清谁改了什么）。修好后 --retry，或把 maxParallel 设为 1 重开 run`;
    ts.notes.push(`worktree 建不出来，就地执行：${built.error}`);
    return null;
  }
  ts.wt = built.dir; ts.wtBase = built.base; ts.wtCreatedAt = built.createdAt;
  ts.notes.push(`在 worktree 里执行：${dir}（同步了 ${built.synced} 个未提交文件）`);
  return null;
}

// 终态：把 worktree 里的改动放回主树，删 worktree。阻塞 / 技术失败也放回，让人看得到落地了什么。
// 主树上同一个文件在建 worktree 之后也被改过（同批别的 task 先收口了），就是撞上了：
// - task 通过了：不碰主树，换底重来。基于主树现状新建 worktree，把本任务的改动三方放进去，在新 worktree 里开合并轮。
//   这样并行时主树上只有一种写入——收口，在一次 manager 调用里同步做完；合并轮的 coder、检查都在自己的 worktree 里，
//   两个合并 coder 不会互相覆盖，别人的收口也不会混进只读 step 的改动清单
// - 没通过：合得干净的写进主树；有冲突的不往主树写冲突标记，本任务的版本另存，续跑时 brief 带上
// 返回 { overlaps, rebased, stale }：rebased 为真时调用方开合并轮；stale 是用完的旧 worktree，这里不删，
// 调用方定好状态、落盘之后再删——进程死在中间时，盘上记的 worktree 还在，下次能接着收口
function settleWorktree(state, ts) {
  if (!ts.wt) return { overlaps: [], rebased: false };
  // 换底时新 worktree 建不出来判了技术失败：旧 worktree 和里面检查过的改动原样留着，只有 --retry 回到收口再换底。
  // 期间不带 --retry 的 advance 再走到这里，不能按「没通过」放回主树：那会删掉旧 worktree，retry 又从 after 末尾直接判通过，跳过合并轮
  if (ts.settleRetry && ts.status !== 'passed') return { overlaps: [], rebased: false };
  ts.settleRetry = undefined;
  // 人工交接的改动按 task 收：换底之后交接记录里的 source 还是旧 worktree，按 source 收会把放进新 worktree 的人工改动漏掉。
  // 早先已经收口过的，和新基点一样，readChanges 会跳过
  const human = Object.values(state.handoffs || {}).filter((h) => h.task === ts.id || h.source === ts.wt).flatMap((h) => h.changedFiles || []);
  const files = [...new Set([...ts.changedFiles, ...human])];
  const mergeDir = path.join(ts.artifactDir, 'merge');
  const at = L.nowIso();
  // 和谁撞的：建 worktree 之后拷回过这个文件的别的 task；一个都没有就是主树被人直接改过
  const others = (since) => (state.merges || []).filter((m) => m.task !== ts.id && m.root === ts.root && (!since || m.at >= since));
  const withOf = (file, since) => [...new Set(others(since).filter((m) => m.files.includes(file)).map((m) => m.task))];
  const recordsOf = (r) => [
    ...(r.merged || []).map((m) => ({ file: m.file, with: withOf(m.file, ts.wtCreatedAt), conflicts: m.conflicts, at })),
    ...r.unmerged.map((u) => ({ file: u.file, with: withOf(u.file, ts.wtCreatedAt), conflicts: u.conflicts ?? null, unmerged: true, reason: u.reason, savedAs: u.savedAs, at })),
  ];
  const putBack = (r) => { // r 已经放进主树：记账，worktree 交给调用方删
    if (r.written.length) (state.merges ||= []).push({ task: ts.id, root: ts.root, files: r.written, at });
    const overlaps = recordsOf(r);
    if (overlaps.length) (ts.overlaps ||= []).push(...overlaps);
    const conflicts = (r.merged || []).reduce((n, m) => n + m.conflicts, 0);
    ts.notes.push(`worktree 收口：拷回 ${r.copied.length} 个文件${r.removed.length ? `，删除 ${r.removed.length} 个` : ''}`
      + `${(r.merged || []).length ? `，和主树上别的改动合并 ${r.merged.length} 个（冲突 ${conflicts} 处）` : ''}${r.unmerged.length ? `，${r.unmerged.length} 个无法自动合并` : ''}`);
    const stale = ts.wt;
    ts.wt = null;
    return { overlaps, rebased: false, stale };
  };

  if (!ts.wtBase) {
    // 升级前建的 worktree 没有基点，分不清主树上的改动是谁的。旧合同下 writeScope 两两不交：声明范围内、别的 task 没写过的照旧拷回；
    // 其余（范围外，或别的 task 写过）不碰主树、另存，task 不按通过结束——以前一律覆盖，范围放开后会把先收口的改动盖掉
    const written = new Set(others(null).flatMap((m) => m.files));
    const r = L.placeWithoutBase(ts.wt, ts.root, files, { mergeDir, label: ts.id, canCopy: (rel) => L.inScope(rel, ts.task.writeScope) && !written.has(rel) });
    const out = putBack(r);
    if (r.unmerged.length && ts.status === 'passed') {
      ts.status = 'blocked';
      ts.error = `升级前建的 worktree 没有基点，下面的文件不在声明范围内或别的 task 也写过，没往主树拷，本任务的版本另存在：${r.unmerged.map((u) => u.savedAs || `${u.file}（本任务删了它）`).join('，')}。要继续就 --extend，新一轮的 brief 带上这些文件`;
    }
    return out;
  }

  const changes = L.readChanges(ts.wt, ts.wtBase, files);
  const current = L.currentAt(ts.root, ts.wtBase, changes);
  if (ts.status !== 'passed' || !changes.some((c) => L.overlapsAt(current, c))) {
    let r;
    try { r = L.placeChanges(changes, ts.root, { mergeDir, label: ts.id, markers: false, current }); } catch (e) {
      // 写到一半出错：已经写进主树的先记账再往外抛。重试时它们和本任务的版本一样、会被跳过，不记就再也补不回来（「和谁撞的」靠这本账）
      if (e && e.partial && e.partial.written.length) (state.merges ||= []).push({ task: ts.id, root: ts.root, files: e.partial.written, at });
      throw e;
    }
    const out = putBack(r);
    // 没撞还有没拷的，只会是合并轮留下的冲突标记没处理掉：不能当通过交付
    if (r.unmerged.length && ts.status === 'passed') {
      ts.status = 'blocked';
      ts.error = `下面的文件还留着合并轮的冲突标记，没往主树拷，本任务的版本另存在：${r.unmerged.map((u) => u.savedAs || u.file).join('，')}。要继续就 --extend，新一轮的 brief 带上这些文件`;
    }
    return out;
  }
  // 换底：新 worktree 和旧的放在同一目录，<task>~<n>
  const m = /~(\d+)$/.exec(path.basename(ts.wt));
  const dir = path.join(path.dirname(ts.wt), `${ts.id}~${m ? Number(m[1]) + 1 : 1}`);
  const built = buildWorktree(state, ts, dir);
  if (built.error) {
    ts.status = 'technical_failed'; ts.settleRetry = true;
    ts.error = `收口时和主树上的改动撞了，要基于主树现状新建 worktree 重来，但建不出来：${built.error}。旧 worktree 原样留在 ${ts.wt}，修好后 --retry 再收口`;
    return { overlaps: [], rebased: false };
  }
  const r = L.placeChanges(changes, built.dir, { mergeDir, label: ts.id, markers: true, current: L.currentAt(built.dir, built.base, changes) });
  const overlaps = recordsOf(r);
  if (overlaps.length) (ts.overlaps ||= []).push(...overlaps);
  const stale = ts.wt;
  ts.wt = built.dir; ts.wtBase = built.base; ts.wtCreatedAt = built.createdAt;
  ts.notes.push(`worktree 收口：${overlaps.map((o) => o.file).join('，')} 主树上也被改过，没往主树拷；基于主树现状换到新 worktree ${built.dir}，本任务的改动三方放进去`);
  return { overlaps, rebased: true, stale };
}

// task 通过了但收口时和别的改动撞了：不结束，在换底后的新 worktree 里再开一轮。合得干净只重跑 after；有冲突或合不了起 coder 解决再跑 after。
// 这一轮不占轮数额度（上限 +1）。通过后照常收口；这期间主树上同一个文件又被别的 task 改了就再换底一次（每次 +1，task 数有限，会收敛）
function openMergeRound(state, ts, overlaps) {
  ts.maxRounds = roundLimit(state, ts) + 1;
  ts.status = 'running'; ts.endedAt = null;
  const hard = overlaps.some((o) => o.unmerged || o.conflicts > 0);
  if (hard) {
    ts.pendingMerge = overlaps;
    ts.cursor = { phase: 'coder', goal: 'merge' };
    ts.notes.push(`合并轮：收口时 ${overlaps.map((o) => o.file).join('，')} 有冲突或合不了，在新 worktree 里起 coder 解决后重跑 after（不占轮数）`);
    return;
  }
  ts.round += 1;
  ts.rounds.push({ round: ts.round, dir: roundDir(ts, ts.round), steps: [], changedFiles: [], merge: overlaps, startedAt: L.nowIso() });
  ts.pendingMerge = null; // 这一轮就是在处理它们，记录留在这一轮的 merge 上；不清的话之后别的技术失败 retry 会再开一次合并轮，把停下的 coder 跳过去
  ts.cursor = { phase: 'after', index: 0 };
  ts.notes.push(`合并轮：收口时 ${overlaps.map((o) => o.file).join('，')} 已自动合并，在新 worktree 里重跑 after（不占轮数）`);
}

// ---------- advance ----------
// 项目声明的测试契约（config.tests）落到这个 task 上：测试路径 = writeScope 里匹配 tests.paths 的条目；{artifactDir} 展开成用它的那个 step 的目录
function testsFor(state, ts, dir) {
  const tests = state.config.tests || null;
  const testPaths = tests ? L.testPathsOf(tests, ts.task.writeScope, ts.root) : [];
  return { tests: L.expandTests(tests, { testPaths, artifactDir: dir }), testPaths };
}

// 产物按 step 分目录：<阶段目录>/<step id>/ 里放这个 step 的 request、report、日志和它自己写的临时文件；
// artifactDir 就是这个目录，同一阶段的 step 不会互相覆盖同名文件
function stepDir(dir, id) { return path.join(dir, id); }

function requestFor(state, ts, phase, step, round, dir, attempt = 1) {
  const root = workRoot(ts);
  const suffix = attempt > 1 ? `-${attempt}` : '';
  const artifactDir = stepDir(dir, step.id);
  const requestPath = path.join(artifactDir, `request${suffix}.json`);
  const reportPath = path.join(artifactDir, `report${suffix}.json`);
  const { tests, testPaths } = testsFor(state, ts, artifactDir);
  const humanChangedFiles = [...new Set(Object.values(state.handoffs || {})
    .filter((h) => h.task === ts.id).flatMap((h) => h.changedFiles || []))].sort();
  const request = {
    protocol: L.PROTOCOL, run: state.run, task: ts.id, round, phase, step: step.id,
    source: root, projectRoot: state.source, repository: ts.task.repository || '.',
    writeScope: ts.task.writeScope, testPaths, tests,
    changedFiles: [...new Set([...ts.changedFiles, ...humanChangedFiles])].sort(),
    coderChangedFiles: ts.changedFiles, humanChangedFiles, artifactDir, reportPath,
    briefPath: ts.briefPath || null,
    reports: doneReports(state, ts, phase),
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  if (L.exists(reportPath)) fs.unlinkSync(reportPath);
  L.writeJson(requestPath, request);
  request.__requestPath = requestPath;
  return request;
}

// 本阶段到目前为止出过 report 的 step：{ stepId: reportPath }。manager 不在 step 之间转发结果，要看前面的按这张表自己读
function doneReports(state, ts, phase) {
  const list = phase === 'before' ? ts.before : phase === 'finally' ? state.finally.results : (ts.rounds[ts.rounds.length - 1] || {}).steps;
  return Object.fromEntries((list || []).filter((s) => s.reportPath).map((s) => [s.step, s.reportPath]));
}

function resultView(s) {
  return {
    step: s.expectFail ? `${s.step}（RED，预期失败，这些就是要让它们通过的测试）` : s.step,
    pass: s.expectFail ? false : s.pass, summary: s.summary, expectFail: !!s.expectFail, reportPath: s.reportPath || null,
    report: s.reportPath && L.exists(s.reportPath) ? L.readJson(s.reportPath) : null,
  };
}
// 取最近一个跑过检查的轮次：上一轮是「没改动 + blocked.md」提前阻塞时没有 step 结果，续跑那一轮要看再前一轮的失败。
// 一轮检查都没跑过就取 before（RED 清单）；FIX 的 before 是触发它的 finally 失败，brief 里每轮单独成节，这里不重复
function previousResults(ts) {
  const ran = (list) => (list || []).filter((s) => !s.skipped);
  const last = [...ts.rounds].reverse().find((r) => ran(r.steps).length);
  const from = last ? last.steps : ts.id.startsWith('FIX-') ? [] : ts.before;
  return ran(from).map(resultView);
}

function spawnPayload(state, ts, step, goal, dir, writeScope, extra = {}) {
  const config = state.config;
  const isCoder = step.id === 'coder';
  const kind = isCoder ? config.coder.kind : step.kind;
  const roles = isCoder ? config.coder.roles : (step.role ? [step.role] : []);
  const promptSrc = L.resolveAsset(state.source, isCoder ? (config.coder.prompt || 'agents/coder.md') : step.prompt);
  const artifactDir = stepDir(dir, step.id);
  const promptPath = path.join(artifactDir, 'prompt.md');
  L.writeText(promptPath, L.renderPrompt(config, state.source, roles, promptSrc));
  const inputPath = extra.inputPath;
  const target = ts.id.startsWith('FIX-') || ts.id === 'FINALLY' ? '--finally' : `--task ${ts.id}`;
  return {
    action: 'spawn', task: ts.id, step: step.id, kind, goal, prompt: promptPath, input: inputPath, readOnly: !!step.readOnly,
    artifactDir, writeScope, source: workRoot(ts), run: isCoder ? config.coder.run : null, timeout: step.timeout || config.coder.timeout || 1800,
    instructions: kind === 'agent'
      ? `用 Agent(subagent_type="general-purpose", run_in_background=false) 起一个全新子代理，prompt 原样为：\n"读 ${promptPath} 并严格按它执行。你的唯一输入是 ${inputPath}。"\n子代理返回后，调用 advance --state ${state.__path} ${target} --agent-done`
      : `这是 command 类，manager 自己执行；不需要控制器动手`,
  };
}

// brief.md 留在阶段目录根上；自检命令里的 {artifactDir} 展开成读这份 brief 的 step（coder / 写测试那步）的目录
function briefFor(state, ts, goal, round, writeScope, dir, stepId, extra = {}) {
  const root = workRoot(ts);
  const { tests, testPaths } = testsFor(state, ts, stepDir(dir, stepId));
  const briefPath = path.join(dir, 'brief.md');
  // 用户续跑时带的原话：task 自己的，FIX 再加上 finally 上记的（作用于之后所有修复任务）
  const isFix = ts.id.startsWith('FIX-');
  const guidance = [...(ts.guidance || []), ...(isFix ? state.finally.guidance || [] : [])].map((g) => g.text);
  // 合并记录：这一轮要处理的（合并轮、阻塞后续跑），或者上一轮是合并轮
  const last = ts.rounds[ts.rounds.length - 1];
  const merge = ts.pendingMerge || (last && last.merge) || null;
  // designRefs 相对项目根解析（文档在主项目里），源码相邻文件相对 task 的工作根
  const text = L.renderBrief({
    state: { ...state, source: root, docsSource: state.source }, task: { ...ts, artifactDir: dir }, round, goal, writeScope,
    testPaths, previous: extra.previous ?? previousResults(ts),
    selfCheck: tests ? tests.run : null, blockedNote: extra.note, guidance,
    trigger: isFix ? (ts.before || []).map((s) => ({ ...resultView(s), pass: false })) : null,
    workDir: ts.wt ? root : null, merge, mergeTodo: !!ts.pendingMerge,
  });
  L.writeText(briefPath, text);
  ts.briefPath = briefPath;
  return briefPath;
}

// step 结果的语义值，给播报用：布尔组合（pass / ok / expectFail / skipped）由这里翻译一次，控制器不用自己解释"RED 那步 pass=false 是好事"
function outcomeOf(r) {
  if (r.skipped) return 'skipped';
  if (r.expectFail) return r.ok ? 'red' : 'red-not-established';
  return r.pass ? 'passed' : 'failed';
}
function recordStep(list, step, r, reportPath) {
  const waiting = list.findIndex((s) => s.step === step.id && s.outcome === 'waiting');
  if (waiting >= 0) list.splice(waiting, 1);
  list.push({ step: step.id, pass: r.pass, ok: r.ok, expectFail: !!r.expectFail, summary: L.summarizeReport(r.report), reportPath, skipped: !!r.skipped, outcome: outcomeOf(r), at: L.nowIso() });
}

// 技术失败（超时、命令没起来、report 没写出来）：同一位置自动重试一次，再失败才停下报人。
// 不分类原因——网络抖和真坏了第一次都长一样，第二次还坏就是真坏了，交给人（人可 --retry）。
function retryOnce(box, key, message) {
  box.retries = box.retries || {};
  if (box.retries[key]) return false;
  box.retries[key] = { at: L.nowIso(), error: message };
  (box.notes = box.notes || []).push(`技术失败自动重试一次（${key}）：${message}`);
  return true;
}
function technical(state, ts, message) {
  ts.awaiting = null;
  if (retryOnce(ts, `${ts.cursor.phase}:${ts.cursor.index ?? '-'}:round${ts.round}`, message)) return null; // cursor 没动，循环回到同一步
  ts.status = 'technical_failed'; ts.error = message;
  return { action: 'done', task: ts.id, status: ts.status, error: message };
}

function roundDir(ts, round) { return path.join(ts.artifactDir, `round-${round}`); }

// 快照落文件，不进 state.json（'.' 范围或大仓时会很大）。protected 是检查用的文件的 hash，子代理回来后比对
function takePre(state, ts, dir, step, watch) {
  const snap = L.snapshot(workRoot(ts), watch, { ignore: ignorePrefixes(state, workRoot(ts)) });
  snap.protected = protectedHashes(state, ts);
  const file = path.join(stepDir(dir, step), 'snapshot-pre.json');
  L.writeJson(file, snap);
  return file;
}
// 不扣除别人的改动：并行时 task 都在自己的 worktree 里，主树只有收口在写；就地执行时 task 逐个跑，主树上没有别人
function diffSince(ts, preFile, watch) {
  const before = L.readJson(preFile);
  // 升级前非 git 仓的快照只记了 writeScope（没有 tree 标记），after 也只列 writeScope，口径一致
  const after = L.snapshot(workRoot(ts), watch, { ignore: before.ignore, scopeOnly: !before.git && !before.tree });
  return L.diffSnapshot(before, after);
}
// 参考范围之外的改动不判失败，记下来：拆解漏了文件的信号。返回这次的范围外文件
function noteOutside(ts, changed) {
  const outside = changed.filter((p) => !L.inScope(p, ts.task.writeScope));
  if (outside.length) ts.outsideScope = [...new Set([...(ts.outsideScope || []), ...outside])].sort();
  return outside;
}

// ---------- 检查用的文件 ----------
// 配置、step、规则都在 .cospowers/ 下，决定着检查结果；coder 范围放开之后，被逼急的 agent 改它们就能「通过」（MR !115 造假 RED 的教训）。
// 范围：项目根与 task 工作根下 tdd-slim 自己的配置和 rules（step、角色），加上建 run 时读的那份配置；减去 tdd-slim 自己会写的目录
// （产物目录、本 run 目录）。.cospowers/ 里别的东西（IPD 模板、别的阶段的规则、stage-state）不影响这里的检查结果，
// 而且脚本模式下 agentCommand 在 worktree 里起 csc 时，SessionStart 的模板同步会往 worktree 的 .cospowers/ 补文件，整个都管会误判
function protectedHashes(state, ts) {
  const own = [...artifactRoots(state), path.dirname(state.__path)];
  // worktree 是 ts.root 的一份检出：主树里产物目录的相对位置照搬过去
  const mapped = ts.wt ? own.flatMap((a) => {
    const rel = path.relative(ts.root, a);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? [path.join(ts.wt, rel)] : [];
  }) : [];
  const targets = [state.source, workRoot(ts)].flatMap((r) => [...L.rulesDirs(r), path.join(r, '.cospowers', 'tdd-slim.json')]);
  if (state.config.__file) targets.push(state.config.__file);
  return L.hashTree(targets, [...own, ...mapped]);
}
function tamperedSince(state, ts, preFile) {
  const before = L.readJson(preFile).protected;
  if (!before) return []; // 升级前记的快照没有这一项
  const after = protectedHashes(state, ts);
  const changed = new Set();
  for (const [p, h] of Object.entries(after)) if (before[p] !== h) changed.add(p);
  for (const p of Object.keys(before)) if (!(p in after)) changed.add(p);
  return [...changed].sort().map((p) => { const rel = path.relative(state.source, p); return rel.startsWith('..') ? p : L.toPosix(rel); });
}
// 改了检查文件：这一步照常收尾（改动照常记下，worktree 收口时不丢），然后停下报人，不自动重试；人工恢复后 --retry 从下一步接着跑
function applyTamper(owner) {
  if (!owner.tampered) return;
  const { step, files } = owner.tampered;
  owner.tampered = null; owner.awaiting = null;
  owner.status = 'technical_failed';
  owner.error = `${step} 改了检查用的文件：${files.join('，')}。这些文件决定检查结果，不允许改。人工核对恢复后可 --retry`;
}

function stepOutcome(step, report) {
  const expectFail = step.expect === 'fail';
  return { ok: expectFail ? report.pass === false : report.pass === true, pass: report.pass, report, expectFail };
}

// 返回 { action:'spawn' | 'done', ... }
function handoffKey(phase, step, task, round) {
  const key = `${phase}:${step.id}`;
  const scope = step.handoff?.scope || 'run';
  if (scope === 'task') return `${key}:${task}`;
  if (scope === 'visit') return `${key}:${task}:${round}`;
  return key; // 保留旧 state 的 key，默认行为不变。
}
function handoffView(h) {
  return { key: h.key, scope: h.scope || 'run', round: h.round, task: h.task, phase: h.phase, step: h.step, source: h.source, since: h.since,
    releasedAt: h.releasedAt || null, summary: h.summary, reportPath: h.reportPath,
    changedFiles: h.changedFiles || [], outsideScope: h.outsideScope || [] };
}
function waitingPayload(state, h) {
  const target = h.task === 'FINALLY' || h.task.startsWith('FIX-') ? '--finally' : `--task ${h.task}`;
  return { action: 'waiting', status: 'waiting', ...handoffView(h),
    instructions: `汇报进展、blockedPath 与人工待办后停下。仅用户明确继续时调用 advance --state ${shellQuote(state.__path)} ${target} --resume ${h.key}` };
}
function pendingHandoffs(state) { return Object.values(state.handoffs || {}).filter((h) => !h.releasedAt); }

// async step 在途：外部任务（TP、CI）提交后记在 owner.awaiting 里，manager 不在进程里干等。
// 下次被叫到只读 report，不重跑 step——会话断了、进程被杀，续跑也是接着等，不会再提交一次。
const ASYNC_POLL_SEC = 300;
function pendingPayload(state, owner, aw) {
  const target = owner === state.finally || owner.id.startsWith('FIX-') ? '--finally' : `--task ${owner.id}`;
  return { action: 'poll', task: owner === state.finally ? 'FINALLY' : owner.id, step: aw.step, summary: aw.summary,
    since: aw.since, elapsedSec: secondsBetween(aw.since), timeoutSec: aw.timeout, pollSec: aw.pollSec, reportPath: aw.reportPath,
    instructions: `外部任务在跑，manager 在等它的结果。不起子代理、不重跑、不用问用户：${aw.pollSec} 秒后再调用 advance --state ${shellQuote(state.__path)} ${target}（SKILL 模式用后台 Bash：sleep ${aw.pollSec} && advance ...，run_in_background: true，等这个后台任务结束后拿它的输出继续）` };
}
function pollAsync(owner, step, aw) {
  // 后台正在覆盖写 report 时可能读到半截 JSON：当作还没出结果，到 timeout 再算技术失败（和原来进程内轮询一样）
  const { report, error } = L.readReport(aw.reportPath);
  let done = !error && report.async !== true && typeof report.pass === 'boolean';
  // 提交时带了任务标识，就只收带同一个标识的结果；对不上或没带，都当成不是本次提交的，接着等
  const got = error ? null : (report.token ?? report.taskDir ?? null);
  if (done && aw.token != null && got !== aw.token) {
    const seen = String(got);
    if (aw.stale !== seen) { aw.stale = seen; (owner.notes = owner.notes || []).push(`${step.id} 收到不属于本次提交的结果（${got ?? '没带任务标识'}），忽略，继续等 ${aw.token}`); }
    done = false;
  }
  if (!done) {
    if (secondsBetween(aw.since) > aw.timeout) return { technical: true, error: `step ${step.id} 异步等待超时（${aw.timeout}s）${error ? `；report 读不出：${error}` : ''}` };
    return { pending: true };
  }
  owner.awaiting = null;
  report.step = report.step || step.id;
  report.durationMs = report.durationMs ?? (Date.now() - Date.parse(aw.since));
  L.writeJson(aw.reportPath, report);
  return { ...L.judgeCommandReport(step, report), reportPath: aw.reportPath };
}

function nextAttempt(dir, id) { let n = 1; while (L.exists(path.join(stepDir(dir, id), `request${n > 1 ? `-${n}` : ''}.json`))) n += 1; return n; }

// 放行按配置范围复用；visit 使用现有 task/round，重启和技术重试不产生新到访。
function commandStep(state, ts, owner, phase, step, round, dir) {
  const aw = owner.awaiting;
  if (aw && aw.kind === 'async' && aw.step === step.id) return pollAsync(owner, step, aw);
  const key = handoffKey(phase, step, ts.id, round);
  const prior = (state.handoffs || {})[key];
  if (prior && !prior.releasedAt) return { waiting: true, handoff: prior };
  // async 重提交时旧提交的后台轮询可能还活着，每次提交用自己的 request/report，免得被它覆盖（第一次提交的文件名不变）
  const request = requestFor(state, ts, phase, step, round, dir, step.async ? nextAttempt(dir, step.id) : 1);
  if (prior) {
    const report = { step: step.id, pass: true, summary: '本次人工交接已放行', handoff: handoffView(prior) };
    L.writeJson(request.reportPath, report);
    return { ...stepOutcome(step, report), reportPath: request.reportPath };
  }
  const startedAt = L.nowIso(); // timeout 从开始跑 step 算，含提交耗时
  const r = L.runCommandStep(step, request);
  if (r.pending) {
    owner.awaiting = { kind: 'async', phase, step: step.id, reportPath: request.reportPath, since: startedAt,
      token: r.report.token ?? r.report.taskDir ?? null, summary: r.report.summary || '外部任务已提交',
      timeout: step.timeout || 600, pollSec: step.pollSec || ASYNC_POLL_SEC };
    if (state.__path) saveState(state);
    return { pending: true };
  }
  if (!r.waiting) return { ...r, reportPath: request.reportPath };
  const source = workRoot(ts);
  const preFile = path.join(request.artifactDir, 'snapshot-pre.json');
  L.writeJson(preFile, L.snapshot(source, ['.'], { ignore: ignorePrefixes(state, source), full: true }));
  const h = { key, scope: step.handoff?.scope || 'run', round, task: ts.id, phase, step: step.id, source, since: L.nowIso(),
    summary: r.report.summary || '等待人工交接', reportPath: request.reportPath, preFile, writeScope: ts.task.writeScope };
  (state.handoffs ||= {})[key] = h;
  owner.status = 'waiting';
  const list = phase === 'before' ? owner.before : phase === 'finally' ? owner.results : owner.rounds[owner.rounds.length - 1].steps;
  list.push({ step: step.id, pass: null, ok: false, outcome: 'waiting', summary: h.summary, reportPath: h.reportPath, at: h.since });
  saveState(state);
  return { waiting: true, handoff: h };
}

function releaseHandoff(state, owner, stepId) {
  if (typeof stepId !== 'string') throw new L.SlimError('--resume 必须指定等待记录的 key');
  const matches = Object.values(state.handoffs || {}).filter((h) => (h.key === stepId || (h.step === stepId && (!h.scope || h.scope === 'run'))) &&
    (owner === state.finally ? h.task === 'FINALLY' || h.task === state.finally.fixTask : h.task === owner.id));
  const h = matches.find((h) => !h.releasedAt) || matches[matches.length - 1];
  if (!h) throw new L.SlimError(`没有待放行的交接 step：${stepId}`);
  if (h.releasedAt) return false;
  const before = L.readJson(h.preFile);
  const after = L.snapshot(h.source, ['.'], { ignore: before.ignore, full: true });
  // 和 pre 放在一起：新布局是 <step>/snapshot-post.json，升级前建的交接仍是阶段目录下的 snapshot-post-<step>.json
  const postFile = path.join(path.dirname(h.preFile), path.basename(h.preFile).replace(/^snapshot-pre/, 'snapshot-post'));
  L.writeJson(postFile, after);
  h.changedFiles = L.diffSnapshot(before, after);
  h.outsideScope = h.changedFiles.filter((p) => !L.inScope(p, h.writeScope));
  h.releasedAt = L.nowIso(); h.postFile = postFile;
  // 人工改动单列，不能并入 coder 改动后被 verify-scope 误判。
  const actual = h.task === 'FINALLY' ? state.finally : state.tasks[h.task];
  actual.status = 'running';
  if (owner === state.finally) owner.status = 'running';
  state.status = 'running';
  saveState(state);
  return true;
}

function advanceTask(state, ts, flags = {}) {
  const config = state.config;
  const isFix = ts.id.startsWith('FIX-');
  // 收口：passed 且和别的改动撞了就换底开合并轮，不结束（返回 null 接着循环）；阻塞 / 技术失败照样合并、记下来，续跑时 brief 带上
  const finishTask = () => {
    let settled;
    try { settled = settleWorktree(state, ts); } catch (e) {
      // 收口时出错（git 起不来、对象库写不进、主树上的文件写不进……，不管是不是 git 报的）：worktree 原样留着，主树没动完。通过的 task 不能留成 passed——
      // next / finally 只认 passed，会把没交付的当成通过往下走。判技术失败、记 settleRetry，和换底时新 worktree 建不出来同一条路：
      // 只有 --retry 回到收口再试。没通过的 task 状态本来就不放行，记一笔，下次推进时再收口
      if (ts.status === 'passed') { ts.status = 'technical_failed'; ts.settleRetry = true; ts.error = `收口时出错：${e.message}。worktree 原样留在 ${ts.wt}，修好后 --retry 再收口`; }
      else ts.notes.push(`收口时出错，worktree 原样留在 ${ts.wt}，下次推进时再收口：${e.message}`);
      if (!ts.endedAt) ts.endedAt = L.nowIso();
      return { action: 'done', task: ts.id, status: ts.status, error: ts.error, blockedPath: ts.blockedPath, root: ts.root };
    }
    const { overlaps, rebased, stale } = settled;
    if (rebased) openMergeRound(state, ts, overlaps);
    else {
      if (overlaps.length) ts.pendingMerge = overlaps;
      if (!ts.endedAt) ts.endedAt = L.nowIso();
    }
    // 先落盘再删用完的 worktree：盘上要么还记着旧的（目录还在），要么已经是收口后的样子，不会指着一个删掉的目录
    if (stale) { if (state.__path) saveState(state); L.removeWorktree(ts.root, stale); }
    if (rebased) return null;
    return { action: 'done', task: ts.id, status: ts.status, error: ts.error, blockedPath: ts.blockedPath, root: ts.root };
  };
  for (let guard = 0; guard < 200; guard++) {
    if (!ts.startedAt) ts.startedAt = L.nowIso();
    applyTamper(ts);
    // 每个 step 转换都落盘：进程中途被杀，下次从这个 step 重跑，不是从头。通过了、worktree 还没收口时例外：passed 一落盘
    // next 就不再排它，进程死在收口里，改动就留在 worktree 里没人收、run 照样报 passed。这时盘上还是 running、cursor 在 after 末尾，
    // 下次推进会重新收口（已经写进主树的文件和本任务的版本一样，会被跳过）
    if (state.__path && !(ts.status === 'passed' && ts.wt)) saveState(state);
    if (['passed', 'blocked', 'technical_failed'].includes(ts.status)) { const done = finishTask(); if (done) return done; continue; }
    const waiting = pendingHandoffs(state).find((h) => h.task === ts.id);
    if (waiting) return waitingPayload(state, waiting);
    // 第一次开始，或续跑 / 重试要重建（wtTried 拨回 false）。并行时建不出来按技术失败处理，自动重试时再建一次
    if (ts.status === 'pending' || ts.wtTried === false) {
      const error = ensureWorktree(state, ts);
      if (error) { ts.wtTried = false; technical(state, ts, error); continue; }
    }

    // ---- 等一个 agent 回来（async command step 的在途记录也挂在 awaiting 上，由 commandStep 自己接着等）----
    if (ts.awaiting && ts.awaiting.kind !== 'async') {
      if (!flags.agentDone) return ts.awaiting.payload;
      flags = { ...flags, agentDone: false };
      const aw = ts.awaiting; ts.awaiting = null;
      const changed = diffSince(ts, aw.preFile, aw.watch);
      const tampered = tamperedSince(state, ts, aw.preFile);
      if (tampered.length) ts.tampered = { step: aw.step, files: tampered }; // 循环顶上判，先让这一步照常收尾
      if (aw.readOnly && changed.length) { ts.status = 'technical_failed'; ts.error = `只读 step ${aw.step} 改了文件：${changed.join('，')}`; continue; } // 越权不是技术抖动，不重试
      if (aw.phase === 'coder') {
        ts.changedFiles = [...new Set([...ts.changedFiles, ...changed])].sort();
        const cur = ts.rounds[ts.rounds.length - 1];
        cur.changedFiles = changed;
        ts.pendingMerge = null; // 这一轮的 brief 已经带过，记录留在 cur.merge 上
        cur.outsideScope = noteOutside(ts, changed);
        const blocked = path.join(aw.dir, 'blocked.md');
        if (L.exists(blocked)) cur.blockedPath = blocked;
        // coder 一个文件都没改、只写了 blocked.md：再起下一轮只会重复同样的话，直接判阻塞，不烧剩余轮数
        if (L.exists(blocked) && !changed.length) {
          ts.status = 'blocked'; ts.blockedPath = blocked; ts.error = `round ${ts.round}：coder 未改动任何文件并写了 blocked.md，提前判阻塞`;
          continue;
        }
        ts.cursor = { phase: 'after', index: 0 };
        continue;
      }
      const list = aw.phase === 'before' ? config.before : config.after;
      const step = list[aw.index];
      if (aw.phase === 'before' && step.scope) {
        // 写文件型 agent step（写测试）：不产 report，改动并入 changedFiles。范围外的签名桩之后 coder 多半不再碰，在这里就记下
        ts.changedFiles = [...new Set([...ts.changedFiles, ...changed])].sort();
        noteOutside(ts, changed);
        recordStep(ts.before, step, { ok: true, pass: true, report: null }, null);
        ts.cursor = { phase: 'before', index: aw.index + 1 };
        continue;
      }
      const { report, error } = L.readReport(aw.reportPath);
      if (error) { if (!ts.tampered) technical(state, ts, `agent step ${step.id}：${error}`); continue; } // 改了检查文件的，循环顶上按篡改停，不当技术失败重试
      const env = L.envOnlyFailure(step, report);
      if (env) { technical(state, ts, env); continue; } // 和 command step 同一条规则：环境不可用不起修复轮
      const r = stepOutcome(step, report);
      if (aw.phase === 'before') {
        recordStep(ts.before, step, r, aw.reportPath);
        if (!r.ok) { technical(state, ts, `before step ${step.id} 未达到预期（expect ${step.expect || 'pass'}，实际 pass=${report.pass}）`); continue; }
        ts.cursor = { phase: 'before', index: aw.index + 1 };
      } else {
        const cur = ts.rounds[ts.rounds.length - 1];
        recordStep(cur.steps, step, r, aw.reportPath);
        if (!r.ok) {
          if (ts.round >= roundLimit(state, ts)) { ts.status = 'blocked'; ts.error = `round ${ts.round} 仍有 step 未通过（${step.id}）`; ts.blockedPath = cur.blockedPath || null; }
          else ts.cursor = { phase: 'coder' };
        } else ts.cursor = { phase: 'after', index: aw.index + 1 };
      }
      continue;
    }

    const c = ts.cursor;
    // ---- before：每 task 一次 ----
    if (c.phase === 'before') {
      const steps = config.before;
      if (c.index >= steps.length) { ts.cursor = { phase: 'coder' }; continue; }
      const step = steps[c.index];
      const dir = path.join(ts.artifactDir, 'before');
      ts.status = 'before';
      if (step.kind === 'agent') {
        let scope = null;
        if (step.scope === 'testPaths') {
          const tests = config.tests; // loadConfig 保证 scope: testPaths 时 tests.run 已声明
          scope = L.testPathsOf(tests, ts.task.writeScope, ts.root);
          if (!scope.length) {
            const globs = (tests.paths || []).join(', ');
            if ((ts.task.testRequirements || []).length) { technical(state, ts, `${ts.id} 声明了 testRequirements，但 writeScope 里没有匹配 tests.paths（${globs}）的路径；给 writeScope 补上测试文件路径`); continue; }
            ts.notes.push(`跳过 ${step.id}：writeScope 里没有匹配 tests.paths（${globs}）的路径`);
            recordStep(ts.before, step, { ok: true, pass: true, report: null, skipped: true }, null);
            ts.redSkipped = true;
            ts.cursor = { phase: 'before', index: c.index + 1 };
            continue;
          }
        } else if (step.scope) scope = L.realCaseScope(ts.root, String(step.scope).split(',').map(L.normalizeScope));
        const goal = step.scope ? 'author-tests' : step.id;
        const watch = scope || ts.task.writeScope;
        const request = step.scope ? null : requestFor(state, ts, 'before', step, 0, dir);
        const inputPath = step.scope ? briefFor(state, ts, goal, 0, scope, dir, step.id) : request.__requestPath;
        const preFile = takePre(state, ts, dir, step.id, watch);
        const payload = spawnPayload(state, ts, step, goal, dir, watch, { inputPath });
        ts.awaiting = { phase: 'before', index: c.index, step: step.id, payload, dir, watch, preFile, readOnly: !!step.readOnly, reportPath: request ? request.reportPath : null, since: L.nowIso() };
        if (config.agentCommand) { const lr = runLocal(state, ts, payload, preFile); if (lr.technical) { technical(state, ts, lr.error); continue; } flags = { ...flags, agentDone: true }; continue; }
        return payload;
      }
      if (ts.redSkipped && step.expect === 'fail') {
        ts.notes.push(`跳过 ${step.id}：没有新写的测试，无法建立 RED`);
        recordStep(ts.before, step, { ok: true, pass: true, report: null, skipped: true }, null);
        ts.cursor = { phase: 'before', index: c.index + 1 };
        continue;
      }
      const r = commandStep(state, ts, ts, 'before', step, 0, dir);
      if (r.waiting) return waitingPayload(state, r.handoff);
      if (r.pending) return pendingPayload(state, ts, ts.awaiting);
      if (r.technical) { technical(state, ts, r.error); continue; }
      recordStep(ts.before, step, r, r.reportPath);
      if (!r.ok) {
        technical(state, ts, step.expect === 'fail'
          ? `RED 不成立：${step.id} 在实现之前就通过了，说明新写的测试没测到东西（或没写测试）`
          : `before step ${step.id} 未通过`);
        continue;
      }
      ts.cursor = { phase: 'before', index: c.index + 1 };
      continue;
    }

    // ---- coder：每轮一次 ----
    if (c.phase === 'coder') {
      ts.round += 1;
      ts.status = 'running';
      const limit = roundLimit(state, ts);
      if (ts.round > limit) { ts.status = 'blocked'; ts.error = `超过 maxRounds=${limit}`; continue; }
      const dir = roundDir(ts, ts.round);
      const goal = c.goal || (isFix ? 'fix-finally' : 'implement'); // 合并轮的 cursor 带 goal: 'merge'
      const note = ts.round >= limit ? `这是最后一轮（maxRounds=${limit}）。做不完的必须写 blocked.md，不要硬凑。` : null;
      const inputPath = briefFor(state, ts, goal, ts.round, ts.task.writeScope, dir, 'coder', { note });
      ts.rounds.push({ round: ts.round, dir, steps: [], changedFiles: [], ...(ts.pendingMerge ? { merge: ts.pendingMerge } : {}), startedAt: L.nowIso() });
      const preFile = takePre(state, ts, dir, 'coder', ts.task.writeScope);
      const payload = spawnPayload(state, ts, { id: 'coder' }, goal, dir, ts.task.writeScope, { inputPath });
      ts.awaiting = { phase: 'coder', step: 'coder', payload, dir, watch: ts.task.writeScope, preFile, readOnly: false, since: L.nowIso() };
      if (config.coder.kind === 'command') {
        const lr = runLocal(state, ts, payload, preFile);
        if (lr.technical) { if (technical(state, ts, lr.error) === null) { ts.round -= 1; ts.rounds.pop(); } continue; } // 重试不烧轮数
        flags = { ...flags, agentDone: true };
        continue;
      }
      return payload;
    }

    // ---- after：每轮 coder 之后 ----
    if (c.phase === 'after') {
      const steps = config.after;
      const cur = ts.rounds[ts.rounds.length - 1];
      if (c.index >= steps.length) { ts.status = 'passed'; continue; }
      const step = steps[c.index];
      if (step.kind === 'agent') {
        const request = requestFor(state, ts, 'after', step, ts.round, cur.dir);
        const preFile = takePre(state, ts, cur.dir, step.id, ts.task.writeScope);
        const payload = spawnPayload(state, ts, step, step.id, cur.dir, ts.task.writeScope, { inputPath: request.__requestPath });
        ts.awaiting = { phase: 'after', index: c.index, step: step.id, payload, dir: cur.dir, watch: ts.task.writeScope, preFile, readOnly: !!step.readOnly, reportPath: request.reportPath, since: L.nowIso() };
        if (config.agentCommand) { const lr = runLocal(state, ts, payload, preFile); if (lr.technical) { technical(state, ts, lr.error); continue; } flags = { ...flags, agentDone: true }; continue; }
        return payload;
      }
      const r = commandStep(state, ts, ts, 'after', step, ts.round, cur.dir);
      if (r.waiting) return waitingPayload(state, r.handoff);
      if (r.pending) return pendingPayload(state, ts, ts.awaiting);
      if (r.technical) { technical(state, ts, r.error); continue; }
      recordStep(cur.steps, step, r, r.reportPath);
      if (!r.ok) {
        if (ts.round >= roundLimit(state, ts)) { ts.status = 'blocked'; ts.error = `round ${ts.round} 仍有 step 未通过（${step.id}）`; ts.blockedPath = cur.blockedPath || null; continue; }
        ts.cursor = { phase: 'coder' };
        continue;
      }
      ts.cursor = { phase: 'after', index: c.index + 1 };
      continue;
    }
    throw new L.SlimError(`未知 cursor：${JSON.stringify(c)}`);
  }
  throw new L.SlimError('advance 循环未收敛');
}

// 脚本模式下本地执行 spawn 请求（coder 为 command；agent step 需要 agentCommand 模板）。cwd 是 task 的工作根（worktree 或仓库根）。
function shellQuote(s) { return `'${String(s).replace(/'/g, `'\\''`)}'`; }
// preFile：这一步派出前记的快照。执行失败（非 0、超时、起不来）时先比对检查用的文件：改了就按这一步正常返回处理，
// 回收时判篡改、停下；按技术失败自动重试的话会重新记快照，把改过的检查文件当成新基线放过去
function runLocal(state, ts, payload, preFile) {
  const template = payload.kind === 'command' ? payload.run : state.config.agentCommand;
  if (!template) return { technical: true, error: `${payload.step} 是 agent 类 step，脚本模式需要配置 agentCommand（如 csc -p ...），或改用 SKILL 入口` };
  const root = payload.source || workRoot(ts);
  const cmd = template
    .replace(/\{prompt\}/g, shellQuote(payload.prompt))
    .replace(/\{input\}/g, shellQuote(payload.input))
    .replace(/\{brief\}/g, shellQuote(payload.input))
    .replace(/\{source\}/g, shellQuote(root))
    .replace(/\{writeScope\}/g, shellQuote(payload.writeScope.join(',')));
  const r = spawnSync('sh', ['-c', cmd], { cwd: root, encoding: 'utf8', timeout: payload.timeout * 1000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, TDD_SLIM_PROMPT: payload.prompt, TDD_SLIM_INPUT: payload.input, TDD_SLIM_SOURCE: root } });
  const logPath = path.join(payload.artifactDir, 'local.log');
  L.writeText(logPath, `$ ${cmd}\n(cwd ${root})\n${r.stdout || ''}\n--- stderr ---\n${r.stderr || ''}`);
  const error = r.error && r.error.code === 'ETIMEDOUT' ? `${payload.step} 本地执行超时（${payload.timeout}s）`
    : r.error ? `${payload.step} 本地执行失败：${r.error.message}`
      : r.status !== 0 ? `${payload.step} 本地执行退出码 ${r.status}，见 ${logPath}` : null;
  if (!error) return { ok: true };
  if (preFile && tamperedSince(state, ts, preFile).length) return { ok: true };
  return { technical: true, error };
}

// ---------- finally ----------
function finallyPseudo(state, dir) {
  const briefPath = path.join(dir, 'brief.md');
  L.writeText(briefPath, L.renderRunBrief(state));
  return { id: 'FINALLY', task: { writeScope: unionScope(state), dependencies: [], repository: '.' }, root: state.source, wt: null, changedFiles: allChanged(state), briefPath, artifactDir: dir };
}

function advanceFinally(state, flags = {}) {
  const f = state.finally;
  const config = state.config;
  const technicalF = (message) => { f.awaiting = null; if (retryOnce(f, `steps:${f.cursor.index}:round${f.round}`, message)) return; f.status = 'technical_failed'; f.error = message; };
  for (let guard = 0; guard < 100; guard++) {
    applyTamper(f);
    if (state.__path) saveState(state);
    if (['passed', 'blocked', 'technical_failed', 'skipped'].includes(f.status)) { if (!f.endedAt) f.endedAt = L.nowIso(); return { action: 'done', finally: true, status: f.status, error: f.error }; }
    const waiting = pendingHandoffs(state)[0];
    if (waiting) return waitingPayload(state, waiting);
    if (!config.finally.length) { f.status = 'skipped'; continue; }
    const allPassed = state.order.every((id) => state.tasks[id].status === 'passed');
    if (!allPassed) return { action: 'wait', finally: true, note: '还有 task 未通过，finally 不能开始' };
    f.status = 'running';
    if (!f.startedAt) f.startedAt = L.nowIso();
    if (f.cursor.phase === 'fix') {
      const ts = state.tasks[f.fixTask];
      const r = advanceTask(state, ts, flags);
      flags = { ...flags, agentDone: false };
      if (r.action === 'spawn' || r.action === 'waiting' || r.action === 'poll') { if (r.action === 'waiting') f.status = 'waiting'; return r; }
      if (ts.status === 'passed') { f.cursor = { phase: 'steps', index: 0 }; f.round += 1; continue; }
      f.status = ts.status; f.error = `修复任务 ${ts.id}：${ts.error || ts.status}`; continue;
    }
    if (f.round === 0) f.round = 1;
    const dir = path.join(path.dirname(state.__path), 'finally', `round-${f.round}`);
    const steps = config.finally;
    if (f.cursor.index >= steps.length) { f.status = 'passed'; continue; }
    const step = steps[f.cursor.index];
    const pseudo = finallyPseudo(state, dir);
    let r;
    if (step.kind === 'agent') {
      if (!f.awaiting) {
        const request = requestFor(state, pseudo, 'finally', step, f.round, dir);
        const preFile = takePre(state, pseudo, dir, step.id, pseudo.task.writeScope);
        const payload = spawnPayload(state, pseudo, step, step.id, dir, pseudo.task.writeScope, { inputPath: request.__requestPath });
        f.awaiting = { step: step.id, payload, reportPath: request.reportPath, readOnly: !!step.readOnly, watch: pseudo.task.writeScope, preFile, since: L.nowIso() };
        if (config.agentCommand) { const lr = runLocal(state, pseudo, payload, preFile); if (lr.technical) { technicalF(lr.error); continue; } flags = { ...flags, agentDone: true }; }
        else return payload;
      }
      if (!flags.agentDone) return f.awaiting.payload;
      flags = { ...flags, agentDone: false };
      const aw = f.awaiting; f.awaiting = null;
      const changed = diffSince(pseudo, aw.preFile, aw.watch);
      const tampered = tamperedSince(state, pseudo, aw.preFile);
      if (tampered.length) f.tampered = { step: aw.step, files: tampered };
      if (aw.readOnly && changed.length) { f.status = 'technical_failed'; f.error = `只读 step ${aw.step} 改了文件：${changed.join('，')}`; continue; } // 越权不是技术抖动，不重试
      const { report, error } = L.readReport(aw.reportPath);
      if (error) { if (!f.tampered) technicalF(`finally step ${step.id}：${error}`); continue; }
      const env = L.envOnlyFailure(step, report);
      if (env) { technicalF(env); continue; }
      r = stepOutcome(step, report);
      recordStep(f.results, step, r, aw.reportPath);
    } else {
      r = commandStep(state, pseudo, f, 'finally', step, f.round, dir);
      if (r.waiting) return waitingPayload(state, r.handoff);
      if (r.pending) return pendingPayload(state, f, f.awaiting);
      if (r.technical) { technicalF(r.error); continue; }
      recordStep(f.results, step, r, r.reportPath);
    }
    if (r.ok) { f.cursor = { phase: 'steps', index: f.cursor.index + 1 }; continue; }
    // 失败：起修复任务
    const limit = fixLimit(state);
    if (f.fixCount >= limit) { f.status = 'blocked'; f.error = `finally 第 ${f.round} 轮仍有 step 未通过（${step.id}），修复轮数已用完（已起 ${f.fixCount} 个修复任务，上限 ${limit}）`; continue; }
    openFix(state, step, { pass: r.pass, summary: L.summarizeReport(r.report), reportPath: r.reportPath || path.join(stepDir(dir, step.id), 'report.json') });
  }
  throw new L.SlimError('finally 循环未收敛');
}

// 起修复任务（就地，不用 worktree）。触发它的 finally 失败记成它的 before：每轮 brief 的「整体验收失败」从这里来
function openFix(state, step, failed) {
  const f = state.finally;
  f.fixCount += 1;
  const fixId = `FIX-${String(f.fixCount).padStart(3, '0')}`;
  const objectives = state.order.map((id) => `${id}：${state.tasks[id].task.objective}`);
  const task = { id: fixId, objective: `修复整体验收（finally）失败：${step.id}。本 run 的任务：\n${objectives.join('\n')}`, outputs: [], dependencies: [], repository: '.', writeScope: unionScope(state), designRefs: [] };
  const ts = newTaskState(state, task, { skipBefore: true, dirPrefix: 'finally' });
  ts.before = [{ step: step.id, pass: failed.pass, ok: false, expectFail: false, summary: failed.summary, reportPath: failed.reportPath, outcome: 'failed', at: L.nowIso() }];
  state.tasks[fixId] = ts;
  f.fixTask = fixId; f.cursor = { phase: 'fix' };
}

// ---------- 阻塞后续跑（--extend） ----------
// 配置在 init 时整份冻结进 state，改 tdd-slim.json 对在途 run 不生效；续跑只改这个 run 的 state，上限记在 task / finally 自己身上
function roundLimit(state, ts) { return ts.maxRounds ?? state.config.maxRounds; }
function fixLimit(state) { return state.finally.maxFixes ?? state.config.finallyMaxRounds; }

function extendCount(value) {
  const n = Number(value);
  if (value === true || !Number.isInteger(n) || n < 1) throw new L.SlimError('--extend 要跟正整数（再给几轮），例如 --extend 2');
  return n;
}
function noteOf(value) {
  if (value === undefined) return null;
  if (typeof value !== 'string' || !value.trim()) throw new L.SlimError('--note 要带用户原话');
  return value;
}
function notBlocked(label, status) {
  if (status === 'technical_failed') return new L.SlimError(`${label} 是技术失败（technical_failed），不是阻塞：用户看过 error 要再试才用 --retry，从原 step 续`);
  return new L.SlimError(`${label} 当前是 ${status}，没有阻塞，不需要续`);
}

// 拨回 running：轮号不清零，下一轮接着编号，旧轮目录原样留着。
// 终态收口时 worktree 里的改动已放回主树、worktree 已删；wtTried 拨回 false，advance 时重建一个，同步主树未提交的文件就接上了之前几轮的改动
function reopenTask(state, ts) {
  ts.status = 'running'; ts.error = null; ts.blockedPath = null; ts.endedAt = null;
  ts.awaiting = null; ts.cursor = { phase: 'coder' };
  if (!ts.wt) ts.wtTried = false;
  state.status = 'running'; state.finishedAt = null;
}
function extendRounds(state, ts, n) {
  const fromRound = ts.round;
  ts.maxRounds = fromRound + n;
  reopenTask(state, ts);
  return { fromRound, rounds: n, limit: ts.maxRounds };
}
// 就地执行时 task 只能一个一个来：续跑、重试会绕过 next 的调度直接起 coder，别的 task 还在主树上跑（含人工交接中）就拒绝，
// 不然同在主树里改，分不清谁改了什么。并行时续上的 task 有自己的 worktree，不受限
function inPlaceBusy(state, ts) {
  if (parallelLimit(state) > 1 && wantsWorktree(state, ts)) return;
  const other = state.order.find((id) => id !== ts.id && ['before', 'running', 'waiting'].includes(state.tasks[id].status));
  if (other) throw new L.SlimError(`${other} 还在跑；就地执行时 task 只能一个一个来，等它结束再续`);
}

function extendTask(state, ts, n, note) {
  if (ts.id.startsWith('FIX-')) throw new L.SlimError(`${ts.id} 是 finally 的修复任务，要经 finally 推进：advance --state ${shellQuote(state.__path)} --finally --extend <N>`);
  if (ts.status !== 'blocked') throw notBlocked(ts.id, ts.status);
  inPlaceBusy(state, ts);
  const at = L.nowIso();
  (ts.extensions ||= []).push({ at, ...extendRounds(state, ts, n), note });
  if (note) (ts.guidance ||= []).push({ at, text: note });
}

// finally 阻塞有两种：卡在修复任务的轮数上（cursor 在 fix），就给这个修复任务加轮；卡在修复任务个数上（cursor 在 steps），就允许再起 N 个，
// 并直接拿那个 step 上次的失败起修复任务，不重跑它——finally step 多半是部署、平台测试，代码没变重跑只会得到同样的失败
function extendFinally(state, n, note) {
  const f = state.finally;
  if (f.status !== 'blocked') throw notBlocked('finally', f.status);
  const at = L.nowIso();
  let record;
  if (f.cursor.phase === 'fix') {
    const ts = state.tasks[f.fixTask];
    if (!ts || ts.status !== 'blocked') throw notBlocked(f.fixTask, ts ? ts.status : '不存在');
    record = { at, kind: 'fix-rounds', task: ts.id, ...extendRounds(state, ts, n), note };
  } else {
    const step = state.config.finally[f.cursor.index];
    const failed = step && [...f.results].reverse().find((s) => s.step === step.id);
    if (!failed || failed.ok) throw new L.SlimError(`finally 找不到卡住的那个 step 的失败记录（cursor ${JSON.stringify(f.cursor)}），没法续`);
    record = { at, kind: 'fixes', fromRound: f.round, fixCount: f.fixCount, rounds: n, limit: f.fixCount + n, note };
    f.maxFixes = record.limit;
    openFix(state, step, failed);
  }
  (f.extensions ||= []).push(record);
  if (note) (f.guidance ||= []).push({ at, text: note });
  f.status = 'running'; f.error = null; f.endedAt = null;
  state.status = 'running'; state.finishedAt = null;
}

function unblockOf(state, target, meaning) {
  return { instructions: `仅用户明确要求继续时调用 advance --state ${shellQuote(state.__path)} ${target} --extend <N> [--note "<用户原话>"]${meaning ? `；${meaning}` : ''}` };
}

// finally 与 FIX 都在项目根就地跑；多仓库 run 时 writeScope 并集按 repository 前缀拼回项目根相对路径
function unionScope(state) {
  const all = new Set();
  for (const id of state.order) {
    const ts = state.tasks[id];
    const rel = L.toPosix(path.relative(state.source, ts.root));
    for (const p of ts.task.writeScope) all.add(rel && !rel.startsWith('..') ? (p === '.' ? rel : `${rel}/${p}`) : p);
  }
  return [...all].sort();
}
function allChanged(state) {
  const all = new Set();
  for (const ts of Object.values(state.tasks)) {
    const rel = L.toPosix(path.relative(state.source, ts.root));
    for (const p of ts.changedFiles || []) all.add(rel && !rel.startsWith('..') ? `${rel}/${p}` : p);
  }
  for (const h of Object.values(state.handoffs || {})) {
    const root = h.task === 'FINALLY' ? state.source : state.tasks[h.task].root;
    const rel = L.toPosix(path.relative(state.source, root));
    for (const p of h.changedFiles || []) all.add(rel && !rel.startsWith('..') ? `${rel}/${p}` : p);
  }
  return [...all].sort();
}

// ---------- 汇总 ----------
// summary 是当前账本，不只是终态汇总：控制器每个控制点拿到它，用自己的话向用户播报进度。
// 只给事实（阶段、step、轮数、耗时、上一步结果、去哪看），不给渲染好的文本；措辞归模型。
const TERMINAL = ['passed', 'blocked', 'technical_failed'];
function secondsBetween(from, to) { return from ? Math.max(0, Math.round(((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 1000)) : null; }
function firstLine(text) { const s = String(text || '').split(/\r?\n/).find((l) => l.trim()) || ''; return s.length > 120 ? `${s.slice(0, 117)}…` : s; }
function stepView(s) { return { step: s.step, outcome: s.outcome || outcomeOf(s), summary: s.summary, reportPath: s.reportPath || null, at: s.at || null }; }
function stepIdAt(config, phase, index) {
  if (phase === 'coder') return 'coder';
  const list = phase === 'before' ? config.before : phase === 'after' ? config.after : phase === 'finally' || phase === 'steps' ? config.finally : null;
  return list && list[index] ? list[index].id : null;
}

function taskView(state, ts) {
  const config = state.config;
  const idle = TERMINAL.includes(ts.status) || ts.status === 'pending'; // 没开始或已结束：没有"当前在哪一步"
  const terminal = TERMINAL.includes(ts.status);
  const aw = ts.awaiting;
  const c = ts.cursor || {};
  const last = ts.rounds[ts.rounds.length - 1] || null;
  const isFix = ts.id.startsWith('FIX-');
  return {
    status: ts.status, round: ts.round, maxRounds: roundLimit(state, ts), extensions: ts.extensions || [],
    unblock: ts.status === 'blocked' ? unblockOf(state, isFix ? '--finally' : `--task ${ts.id}`, isFix ? `N 是修复任务 ${ts.id} 再给几轮` : null) : null,
    objective: firstLine(ts.task.objective), dependencies: ts.task.dependencies || [], writeScope: ts.task.writeScope,
    phase: idle ? null : (aw ? aw.phase : c.phase || null),
    step: idle ? null : (aw ? aw.step : stepIdAt(config, c.phase, c.index)),
    awaiting: aw ? { step: aw.step, kind: aw.kind || (aw.payload && aw.payload.kind) || null, since: aw.since || null, elapsedSec: secondsBetween(aw.since) } : null,
    startedAt: ts.startedAt || null, endedAt: ts.endedAt || null, elapsedSec: secondsBetween(ts.startedAt, ts.endedAt),
    before: (ts.before || []).map(stepView),
    lastRound: last ? {
      round: last.round, external: !!last.external, startedAt: last.startedAt || null,
      elapsedSec: secondsBetween(last.startedAt, terminal ? ts.endedAt : (last.steps.length && ts.cursor.phase !== 'after' ? last.steps[last.steps.length - 1].at : null)),
      steps: last.steps.map(stepView), changedFiles: last.changedFiles || [], blockedPath: last.blockedPath || null,
      outsideScope: last.outsideScope || [], merge: last.merge || null, // merge 不为空：这一轮是合并轮
    } : null,
    root: ts.root, worktree: ts.wt, changedFiles: ts.changedFiles, error: ts.error || null, blockedPath: ts.blockedPath || null, notes: ts.notes,
    // 参考范围之外改过的文件（拆解漏拆的信号）；收口时和别的改动撞上的文件
    outsideScope: ts.outsideScope || [], overlaps: ts.overlaps || [],
  };
}

// ---------- 调度 ----------
// 没有 worktree 隔离时 task 只能逐个跑：同在主树里改，快照分不清谁改了什么，收口也没有合并点。
// 原因算一次记进 state（hasSubrepos 在大仓上要列全部文件，summary 每次都要用）
function inPlaceReason(state) {
  if (state.config.maxParallel <= 1) return null;
  if (state.inPlace === undefined) {
    const roots = [...new Set(state.order.map((id) => state.tasks[id].root))];
    // 先问 HEAD：正常仓库一次就过，失败了再分是不是 git 仓
    const reasonOf = (r) => (!L.hasHead(r) ? (L.isGitRepo(r) ? '有 task 的仓库还没有提交' : '有 task 的仓库不是 git 仓')
      : L.hasSubrepos(r) ? '有 task 的仓库里有子仓' : null);
    state.inPlace = isolationMode(state) === 'none' ? 'isolation 为 none' : roots.map(reasonOf).find(Boolean) || null;
  }
  return state.inPlace;
}
function parallelLimit(state) { return inPlaceReason(state) ? 1 : state.config.maxParallel; }
function nextBatch(state) {
  const r = L.nextBatch(state, parallelLimit(state));
  const reason = inPlaceReason(state);
  if (reason && r.notes.some((n) => n.includes('超出并行上限'))) r.notes.unshift(`就地执行（${reason}），逐个跑`);
  return r;
}

// 按现在的状态往后模拟调度：假定每批都通过，还会分几批、每批是谁。init 后给控制器画任务关系用，中途给"还剩几批"用。
function plannedBatches(state) {
  const sim = { order: state.order, config: state.config, tasks: {} };
  for (const id of state.order) { const ts = state.tasks[id]; sim.tasks[id] = { id, status: ts.status === 'passed' ? 'passed' : 'pending', task: ts.task }; }
  const limit = parallelLimit(state);
  const out = [];
  for (let guard = 0; guard < state.order.length + 1; guard++) {
    const { batch } = L.nextBatch(sim, limit);
    if (!batch.length) break;
    out.push(batch);
    for (const id of batch) sim.tasks[id].status = 'passed';
  }
  return out;
}

function summary(state) {
  const tasks = {};
  for (const [id, ts] of Object.entries(state.tasks)) tasks[id] = taskView(state, ts);
  const order = state.order;
  const statuses = order.map((id) => state.tasks[id].status);
  let status = 'running';
  if (pendingHandoffs(state).length) status = 'waiting';
  else if (statuses.some((s) => s === 'technical_failed') || state.finally.status === 'technical_failed') status = 'technical_failed';
  else if (statuses.every((s) => s === 'passed') && ['passed', 'skipped'].includes(state.finally.status)) status = 'passed';
  else if (statuses.some((s) => s === 'blocked') || state.finally.status === 'blocked') {
    const pendingRunnable = order.filter((id) => ['pending', 'before', 'running'].includes(state.tasks[id].status)
      && state.tasks[id].task.dependencies.every((d) => state.tasks[d].status === 'passed'));
    if (!pendingRunnable.length) status = 'blocked';
  }
  const counts = {};
  for (const s of statuses) counts[s] = (counts[s] || 0) + 1;
  const f = state.finally;
  const faw = f.awaiting;
  const batches = state.batches || [];
  const lastBatch = batches[batches.length - 1] || null;
  const planned = plannedBatches(state);
  return {
    run: state.run, status, runMode: runModeOf(state.source), isolation: isolationMode(state),
    createdAt: state.createdAt, finishedAt: state.finishedAt || null,
    elapsedSec: ['running', 'waiting'].includes(status) || state.finishedAt ? secondsBetween(state.createdAt, state.finishedAt) : null,
    maxParallel: state.config.maxParallel, maxRounds: state.config.maxRounds,
    counts, batch: lastBatch, remainingBatches: planned.length, plannedBatches: planned,
    tasks, handoffs: Object.values(state.handoffs || {}).map(handoffView),
    waiting: pendingHandoffs(state).map((h) => waitingPayload(state, h)),
    finally: {
      status: f.status, round: f.round, fixCount: f.fixCount, maxFixes: fixLimit(state), fixTask: f.fixTask || null, error: f.error || null,
      extensions: f.extensions || [],
      unblock: f.status === 'blocked' ? unblockOf(state, '--finally', f.cursor && f.cursor.phase === 'fix'
        ? `N 是修复任务 ${f.fixTask} 再给几轮` : 'N 是再允许起几个修复任务（直接拿上次的失败起，不重跑那个 finally step）') : null,
      step: ['running', 'waiting'].includes(f.status) ? (faw ? faw.step : f.cursor && f.cursor.phase === 'fix' ? 'fix' : stepIdAt(state.config, 'finally', f.cursor && f.cursor.index)) : null,
      awaiting: faw ? { step: faw.step, kind: faw.kind || (faw.payload && faw.payload.kind) || null, since: faw.since || null, elapsedSec: secondsBetween(faw.since) } : null,
      startedAt: f.startedAt || null, endedAt: f.endedAt || null, elapsedSec: secondsBetween(f.startedAt, f.endedAt),
      steps: f.results.map((r) => ({ ...stepView(r), pass: r.pass })),
    },
  };
}

function exitCodeFor(status) { return status === 'passed' ? 0 : status === 'blocked' ? 2 : status === 'technical_failed' ? 10 : 0; }

function finish(state) {
  let s = summary(state);
  state.status = s.status;
  const terminal = TERMINAL.includes(s.status);
  if (terminal && !state.finishedAt) { state.finishedAt = L.nowIso(); s = summary(state); }
  saveState(state);
  if (terminal) L.writeJson(L.layout(state.source, state.run, state.outRoot).resultPath, { ...s, finishedAt: L.nowIso(), statePath: state.__path });
  return s;
}

// ---------- 命令 ----------
function cmdNext(args) {
  const state = loadState(args.state);
  if (pendingHandoffs(state).length) return emit({ batch: [], finallyReady: false, runStatus: 'waiting', progress: summary(state), hint: '等待人工交接；仅用户明确继续时按 waiting.instructions 放行' });
  const { batch, notes } = nextBatch(state);
  // 每次 next 出的批记进 state（同一批重复问不重复记），summary 里的 batch.no 就是"第几波调度"
  state.batches = state.batches || [];
  const prev = state.batches[state.batches.length - 1];
  if (batch.length && (!prev || prev.ids.join(',') !== batch.join(','))) {
    state.batches.push({ no: state.batches.length + 1, ids: batch, notes, at: L.nowIso() });
    saveState(state);
  }
  const s = summary(state);
  const allPassed = state.order.every((id) => state.tasks[id].status === 'passed');
  emit({ batch, notes, finallyReady: allPassed && ['pending', 'running'].includes(state.finally.status), finallyStatus: state.finally.status, runStatus: s.status, progress: s,
    hint: batch.length ? `对每个 task 调 advance --task <id>；返回 spawn 就按 instructions 起子代理，可同批并行` : allPassed ? 'advance --finally' : s.status === 'running' ? '没有可跑的 task，检查 blocked/technical_failed' : `run 已结束：${s.status}` });
}

function cmdAdvance(args) {
  const state = loadState(args.state);
  if (args.note !== undefined && args.extend === undefined) throw new L.SlimError('--note 只能和 --extend 一起用');
  if (args.extend !== undefined) {
    if (args.resume || args.retry || args['agent-done']) throw new L.SlimError('--extend 不能和 --resume / --retry / --agent-done 一起用');
    const n = extendCount(args.extend);
    const note = noteOf(args.note);
    if (args.finally) extendFinally(state, n, note);
    else {
      const ts = state.tasks[args.task];
      if (!ts) throw new L.SlimError(`未知 task：${args.task}`);
      extendTask(state, ts, n, note);
    }
    saveState(state); // 别的 task 停在人工交接时下面直接返回 waiting，续跑记录要先落盘
  }
  let r;
  if (args.resume) {
    const owner = args.finally ? state.finally : state.tasks[args.task];
    if (!owner) throw new L.SlimError('放行需指定 --task 或 --finally');
    if (!releaseHandoff(state, owner, args.resume)) return emit({ action: 'resumed', note: '该交接已放行，重复请求没有推进执行', progress: summary(state) });
  } else if (pendingHandoffs(state).length && !args['agent-done']) {
    return emit({ ...waitingPayload(state, pendingHandoffs(state)[0]), runStatus: 'waiting', progress: summary(state) });
  }
  // --retry：技术失败（超时、命令没起来、report 没写出来）能不能再来一次由人判断。technical() 不动 cursor，拨回 running 就从原 step 续。
  // 终态收口已删了 worktree 的，和续跑一样重建（wtTried 拨回 false），不在主树上接着跑
  const retry = (x) => {
    if (!args.retry || !x || x.status !== 'technical_failed') return;
    if (x !== state.finally) {
      inPlaceBusy(state, x); if (!x.wt) x.wtTried = false;
      // 技术失败收口时撞上过（pendingMerge）：主树上已经是合并后的代码，或者本任务的版本只在另存的文件里，重建的 worktree 从主树起步。
      // 停下那一步之前的检查都是在合并前的代码上跑的，不能从原 step 接着走：和通过的 task 撞上时一样开合并轮——
      // 合得干净从 after 第一步重跑，有冲突或合不了先起合并 coder 按 brief 的「合并」节补回来（都不占轮数）。还没到 coder 的（before 阶段）照原 step 重来
      if (!x.wt && x.cursor && x.cursor.phase !== 'before' && (x.pendingMerge || []).length) openMergeRound(state, x, x.pendingMerge);
    }
    x.status = 'running'; x.error = null;
  };
  if (args.finally) {
    retry(state.finally); if (state.finally.fixTask) retry(state.tasks[state.finally.fixTask]);
    r = advanceFinally(state, { agentDone: !!args['agent-done'] });
  } else {
    const ts = state.tasks[args.task];
    if (!ts) throw new L.SlimError(`未知 task：${args.task}`);
    retry(ts);
    // 就地执行时 task 只能一个一个来。next 不会在别的 task 没结束时排出新的，但控制器可以绕过 next 直接 advance
    // （例如子代理超时被宿主转成后台，控制器以为它结束了）：两个 coder 同在主树里改，快照分不清谁改了什么
    if (ts.status === 'pending') inPlaceBusy(state, ts);
    r = advanceTask(state, ts, { agentDone: !!args['agent-done'] });
  }
  const s = finish(state);
  emit({ ...r, runStatus: s.status, progress: s }, r.action === 'done' ? exitCodeFor(r.status) : 0);
}

function cmdFix(args) {
  let state; let ts;
  const reportPath = path.resolve(args.report || '');
  if (!L.exists(reportPath)) throw new L.SlimError('缺 --report 或文件不存在');
  const external = L.readJson(reportPath);
  if (args.state) {
    state = loadState(args.state);
    if (pendingHandoffs(state).length) return emit({ ...waitingPayload(state, pendingHandoffs(state)[0]), progress: summary(state) });
    ts = state.tasks[args.task];
    if (!ts) throw new L.SlimError(`未知 task：${args.task}`);
    // FIX 直接 fix 会绕过 finally：FIX 过了 finally 也不接着跑
    if (ts.id.startsWith('FIX-')) throw new L.SlimError(`${ts.id} 是 finally 的修复任务，要经 finally 推进：advance --state ${shellQuote(state.__path)} --finally --extend <N>`);
    // --reset-rounds 以前把轮号清零，下一轮重用 round-1 目录、覆盖旧 brief 和 report；现在等同于从当前轮起再给 maxRounds 轮
    const n = args.extend !== undefined ? extendCount(args.extend) : args['reset-rounds'] ? state.config.maxRounds : 0;
    inPlaceBusy(state, ts);
    if (n) { ts.maxRounds = ts.round + n; (ts.extensions ||= []).push({ at: L.nowIso(), fromRound: ts.round, rounds: n, limit: ts.maxRounds, note: null, via: 'fix' }); }
    const limit = roundLimit(state, ts);
    if (ts.round >= limit) return emit({ action: 'done', task: ts.id, status: 'blocked', error: `round 已达上限 maxRounds=${limit}；要继续加 --extend <N>` }, 2);
    reopenTask(state, ts);
  } else {
    const projectRoot = path.resolve(args.project || '.');
    if (!args.scope) throw new L.SlimError('没有 --state 时必须给 --scope（逗号分隔的路径）');
    const config = L.loadConfig(projectRoot, args.config);
    const run = args.run || `fix-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}`;
    const lay = L.layout(projectRoot, run, args.out ? path.resolve(args.out) : null);
    const task = { id: 'TASK-001', objective: String(args.objective || '按外部测试报告修复'), outputs: [], dependencies: [], repository: '.', writeScope: String(args.scope).split(',').map(L.normalizeScope), designRefs: [] };
    state = { protocol: L.PROTOCOL, run, source: projectRoot, tasksPath: null, outRoot: args.out ? path.resolve(args.out) : null, createdAt: L.nowIso(), config, order: [task.id], tasks: {}, finally: { status: 'skipped', round: 0, fixCount: 0, cursor: { phase: 'steps', index: 0 }, results: [] }, status: 'running', artifactRoots: L.artifactRootsFor(projectRoot), __path: lay.statePath };
    ts = newTaskState(state, task, { skipBefore: true });
    ts.task = { ...task, writeScope: L.realCaseScope(ts.root, task.writeScope) };
    state.tasks[task.id] = ts;
  }
  ts.status = 'running'; ts.awaiting = null; ts.cursor = { phase: 'coder' };
  ts.rounds.push({ round: ts.round, dir: path.join(ts.artifactDir, `external-${ts.rounds.length + 1}`), external: true, steps: [{ step: `external:${external.step || 'report'}`, pass: false, ok: false, expectFail: false, summary: L.summarizeReport(external), reportPath, outcome: 'failed', at: L.nowIso() }], changedFiles: [], startedAt: L.nowIso() });
  saveState(state);
  const r = advanceTask(state, ts, {});
  const s = finish(state);
  const code = r.action === 'done' ? (r.status === 'passed' ? 0 : r.status === 'blocked' ? 2 : r.status === 'technical_failed' ? 10 : 1) : 0;
  emit({ ...r, statePath: state.__path, runStatus: s.status }, code);
}

function cmdRun(args) {
  const state = loadState(args.state);
  if (state.config.coder.kind !== 'command') throw new L.SlimError('脚本模式要求 coder.kind=command（例如 csc -p 包装）；交互式请用 SKILL 入口');
  // 脚本模式自己当控制器：async step 返回 poll 时睡一会再叫，默认 10 秒一次
  const pollMs = args['poll-ms'] ? Number(args['poll-ms']) : 10000;
  if (pendingHandoffs(state).length) return emit(finish(state));
  for (let guard = 0; guard < 10000; guard++) {
    const { batch } = nextBatch(state);
    if (!batch.length) break;
    for (const id of batch) {
      const ts = state.tasks[id];
      let r = advanceTask(state, ts, {});
      while (r.action === 'spawn' || r.action === 'poll') {
        if (r.action === 'poll') { L.sleepMs(pollMs); r = advanceTask(state, ts, {}); continue; }
        const lr = runLocal(state, ts, r, ts.awaiting && ts.awaiting.preFile);
        if (lr.technical) { technical(state, ts, lr.error); r = advanceTask(state, ts, {}); break; }
        r = advanceTask(state, ts, { agentDone: true });
      }
      saveState(state);
      if (r.action === 'waiting') return emit(finish(state));
    }
  }
  let f = advanceFinally(state, {});
  while (f.action === 'spawn' || f.action === 'poll') {
    if (f.action === 'poll') { L.sleepMs(pollMs); f = advanceFinally(state, {}); continue; }
    const lr = runLocal(state, state.tasks[state.finally.fixTask] || finallyPseudo(state, path.dirname(f.artifactDir)), f); // payload 的 artifactDir 是 step 目录，brief 在它上一层
    if (lr.technical) { state.finally.status = 'technical_failed'; state.finally.error = lr.error; break; }
    f = advanceFinally(state, { agentDone: true });
  }
  const s = finish(state);
  emit(s, exitCodeFor(s.status));
}

function cmdStatus(args) { const state = loadState(args.state); emit(summary(state)); }

// tests：把项目声明的测试契约在项目根真跑一次，走的就是 unit-tests step 那条路（同一份 request / report 协议）。
// 给首次接入用：模型或人写好 tests 行后，用它确认 glob 在这个项目里匹配得到文件、命令起得来、退出码是多少。不建 run、不写 state。
function cmdTests(args) {
  const projectRoot = path.resolve(args.project || '.');
  const config = L.loadConfig(projectRoot, args.config);
  if (!config.tests) return fail(`没有声明 tests；在 .cospowers/tdd-slim.json 里加一行 ${L.TESTS_EXAMPLE}`, 3);
  const files = new Set(); L.listFiles(projectRoot, '.', files);
  const matched = {}; const testFiles = new Set();
  for (const g of config.tests.paths || []) {
    const re = L.globToRegExp(g);
    matched[g] = [...files].filter((f) => re.test(f)).sort();
    matched[g].forEach((f) => testFiles.add(f));
  }
  const warnings = Object.entries(matched).filter(([, l]) => !l.length).map(([g]) => `tests.paths "${g}" 在项目里没匹配到任何文件：项目还没有测试就正常，否则检查 glob（相对项目根，目录前缀要写全）`);
  const artifactDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdd-slim-tests-'));
  const testPaths = [...testFiles];
  const tests = L.expandTests(config.tests, { testPaths, artifactDir });
  const request = { protocol: L.PROTOCOL, run: null, task: null, round: 0, phase: 'check', step: 'tests-check', source: projectRoot, writeScope: ['.'], testPaths, tests, changedFiles: [], artifactDir, reportPath: path.join(artifactDir, 'report.json'), briefPath: null, reports: {} };
  const requestPath = path.join(artifactDir, 'request.json'); L.writeJson(requestPath, request);
  const timeoutSec = Number(args.timeout || 600);
  const r = spawnSync(process.execPath, [path.join(L.PLUGIN_ROOT, 'steps', 'unit-tests.js'), requestPath], { encoding: 'utf8', timeout: timeoutSec * 1000, maxBuffer: 64 * 1024 * 1024 });
  if (r.error && r.error.code === 'ETIMEDOUT') return fail(`tests.run 超过 ${timeoutSec} 秒没结束（--timeout 可调）：${tests.run}`, 10);
  if (!L.exists(request.reportPath)) return fail(`unit-tests step 没写出 report：${(r.stderr || r.stdout || '').trim()}`, 10);
  const report = L.readJson(request.reportPath);
  const item = (report.ctrf && report.ctrf.results && report.ctrf.results.tests[0]) || {};
  const env = !!(item.extra && item.extra.kind === 'env');
  // 输出只给模板行与数量：展开后的 {testPaths} 在大仓里有几百个文件（costrict-web 316 个，15KB），完整命令在 request.json 里
  emit({
    ok: !!report.pass, run: config.tests.run, testPaths: testPaths.length, result: String(report.summary).split(' → ').pop(), durationMs: report.durationMs,
    matched: Object.fromEntries(Object.entries(matched).map(([g, l]) => [g, { count: l.length, sample: l.slice(0, 5) }])),
    requestPath, logPath: path.join(artifactDir, 'output.log'), tail: item.trace || null, warnings,
  }, report.pass ? 0 : env ? 10 : 1);
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  try {
    switch (cmd) {
      case 'init': return cmdInit(args);
      case 'next': return cmdNext(args);
      case 'advance': return cmdAdvance(args);
      case 'fix': return cmdFix(args);
      case 'run': return cmdRun(args);
      case 'status': return cmdStatus(args);
      case 'tests': return cmdTests(args);
      default: return fail(USAGE, 3);
    }
  } catch (e) {
    if (e instanceof L.SlimError) return fail(e.message, e.code === 'technical' ? 10 : 3);
    return fail(`${e.message}\n${e.stack}`, 10);
  }
}

if (require.main === module) main();
module.exports = { advanceTask, advanceFinally, summary, newTaskState, parseArgs, ignorePrefixes };
