#!/usr/bin/env node

import { appendFileSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { field } from "./markdown.mjs";
import { findProjectRoot } from "./paths.mjs";

const ACTIONS = new Set(["context", "plan", "execute", "integrate", "verify", "repair", "grill", "publish", "completed", "blocked", "amending"]);
const DEFAULT_REPAIR_LIMIT = 2;

function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}

function paths(runRoot) {
  if (!isAbsolute(runRoot)) fail("RUN_PATH", "使用调用方明确提供的绝对 runRoot。");
  runRoot = resolve(runRoot);
  const runId = basename(runRoot), stageRoot = dirname(dirname(runRoot));
  if (basename(dirname(runRoot)) !== "internal" || !/^\d{4}-\d{2}-\d{2}-[A-Za-z0-9][A-Za-z0-9._-]*-(?:0[1-9]|[1-9][0-9])$/.test(runId)) {
    fail("RUN_PATH", "runRoot 应为 stageRoot/internal/YYYY-MM-DD-<project>-NN。");
  }
  for (const path of [stageRoot, dirname(runRoot), runRoot]) {
    if (!existsSync(path) || !lstatSync(path).isDirectory() || lstatSync(path).isSymbolicLink()) fail("RUN_PATH", `运行目录不存在或不安全：${path}`);
  }
  return { runRoot, runId, stageRoot, progressPath: join(runRoot, "run-progress.json"),
    contextPath: join(runRoot, "requirements-context.md"), planPath: join(runRoot, "plan.md"),
    writersRoot: join(runRoot, "writers"), candidateRoot: join(runRoot, "candidate"),
    reviewsRoot: join(runRoot, "reviews"), evaluationPath: join(runRoot, "system-requirement-evaluation.md"),
    outputRoot: join(stageRoot, "output", runId), amendmentsPath: join(runRoot, "amendments.md") };
}

function load(p) {
  if (!existsSync(p.progressPath)) return null;
  if (!lstatSync(p.progressPath).isFile() || lstatSync(p.progressPath).isSymbolicLink()) fail("PROGRESS", "进度文件不是普通文件。");
  const state = JSON.parse(readFileSync(p.progressPath, "utf8"));
  if (state.version !== 1 || state.runId !== p.runId || !ACTIONS.has(state.nextAction)
    || !Array.isArray(state.completedWriterTaskIds) || state.completedWriterTaskIds.some(id => typeof id !== "string")
    || !Number.isInteger(state.repairRounds) || state.repairRounds < 0) fail("PROGRESS", "进度文件损坏或不属于本 run；保留现场，不重置进度。");
  // 3.2.15 新增字段可缺省：旧 run 的进度文件照常加载。
  if (state.repairLimit === undefined) state.repairLimit = DEFAULT_REPAIR_LIMIT;
  if (state.extensions === undefined) state.extensions = [];
  // 3.2.16 新增：amendment 是进行中的修订，amendments 是已发布的修订记录；旧 run 两者都没有。
  if (state.amendments === undefined) state.amendments = [];
  if (!Number.isInteger(state.repairLimit) || state.repairLimit < DEFAULT_REPAIR_LIMIT || !Array.isArray(state.extensions) || !Array.isArray(state.amendments)
    || (state.gate !== undefined && (state.gate === null || typeof state.gate !== "object" || !Number.isInteger(state.gate.round)))
    || (state.amendment !== undefined && (state.amendment === null || typeof state.amendment !== "object" || !Number.isInteger(state.amendment.n)))) {
    fail("PROGRESS", "进度文件损坏或不属于本 run；保留现场，不重置进度。");
  }
  return state;
}

function save(p, state) {
  const temporary = mkdtempSync(join(p.runRoot, ".progress-"));
  try {
    const file = join(temporary, "progress.json");
    writeFileSync(file, JSON.stringify(state, null, 2) + "\n", { flag: "wx" });
    renameSync(file, p.progressPath);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
  return state;
}

// 仅由入口的交接命令和现有检查器 CLI 调用；导入检查函数不产生进度写入。
export function recordProgress(runRoot, event, result = {}) {
  if (!existsSync(join(runRoot, "run-progress.json"))) return null;
  const p = paths(runRoot), state = load(p);
  if (!state) return null; // 独立检查或既有运行不隐式创建进度。
  if (event === "plan") {
    if (["context", "plan"].includes(state.nextAction)) {
      state.nextAction = "execute";
      state.completedWriterTaskIds = [];
    }
  } else if (event === "candidate") {
    // 修订中改候选不进 Verify：要不要评审由用户在发布后的确认题里选。
    if (["publish", "completed", "grill", "blocked", "amending"].includes(state.nextAction)) return state;
    if (state.nextAction === "repair") {
      // 第二道上限：候选在上限之外被改过，也不放进新一轮。
      if (state.repairRounds >= state.repairLimit) return save(p, { ...state, nextAction: "blocked" });
      state.repairRounds += 1;
    }
    delete state.gate; // 新候选，上一轮 gate 结论作废。
    state.nextAction = "verify";
  } else if (event === "evaluation") {
    // 第一道上限放在这里：报告不通过且自动修复已用完 → blocked。此时报告绑定完好、候选没被改脏。
    state.nextAction = result.reportStatus === "passed" ? "publish"
      : result.hasUserDecision ? "grill"
        : state.repairRounds >= state.repairLimit ? "blocked" : "repair";
  } else if (event === "gate") {
    state.gate = { round: result.round, nextAction: result.nextAction ?? null, incomplete: result.incomplete ?? [] };
  } else if (event === "published") {
    // 修订发布：把进行中的修订连同发布结果记进历史和 amendments.md；没带 mode 的是 unchanged。
    // unchanged 但正式目录哈希已不是修订基线：上次覆盖落了地、进度没记上（进程被杀或写盘失败），按 direct 补记再关闭。
    if (state.amendment) {
      const landed = !result.mode && result.tr2Hash && result.tr2Hash !== state.amendment.baseTr2Hash;
      if (result.mode || landed) {
        const record = { ...state.amendment, mode: result.mode ?? "direct", changedFiles: result.changedFiles ?? [], tr2Hash: result.tr2Hash, publishedAt: new Date().toISOString(),
          ...(landed ? { note: "发布已落地但当时没记进度，变更文件未知" } : {}) };
        state.amendments.push(record);
        appendAmendment(p, record);
      }
      delete state.amendment;
    }
    state.nextAction = "completed";
  } else fail("EVENT", `未知检查点：${event}`);
  return save(p, state);
}

export function previewOnly(runRoot) {
  return existsSync(join(runRoot, "run-progress.json")) && load(paths(runRoot)).previewOnly === true;
}

/** 进行中的修订与最近一次已发布的修订；publish-tr2 据此决定能不能覆盖正式目录、要不要过报告门。 */
export function amendmentState(runRoot) {
  if (!existsSync(join(runRoot, "run-progress.json"))) return { pending: null, last: null };
  const state = load(paths(runRoot));
  return { pending: state.amendment ?? null, last: state.amendments.at(-1) ?? null };
}

// 人读的修订记录，一次修订一段；进度 JSON 里的 amendments 是同一份数据的机器可读版。
function appendAmendment(p, record) {
  const lines = [
    existsSync(p.amendmentsPath) ? "" : "# 修订记录\n",
    `## 修订 ${record.n} · ${record.publishedAt} · by ${record.by}`,
    "",
    `- 要求：${record.request}`,
    `- 方式：${record.mode === "verify" ? "verify（重新评审通过后发布）" : "direct（未重新评审，评估报告仍对应修订前的内容）"}`,
    `- 变更文件：${record.changedFiles.length ? record.changedFiles.join("、") : record.note ? `未知（${record.note}）` : "无"}`,
    `- 改前：${record.baseTr2Hash}`,
    `- 改后：${record.tr2Hash}`,
    `- 发起：${record.at}`,
    "",
  ];
  appendFileSync(p.amendmentsPath, lines.join("\n") + "\n");
}

// 修订从正式目录开始：先算后动——正式目录按计划文件集过结构检查后，才清候选、只拷这组文件；没过时候选一个字节不动。
async function copyFormalToCandidate(p) {
  const { plannedFiles } = await import("./check-plan.mjs");
  const { inspectTr2 } = await import("./check-tr2.mjs");
  let formal;
  try {
    formal = inspectTr2(p.outputRoot, { declaredFiles: plannedFiles(p.planPath) });
  } catch (error) {
    const stray = error.code === "UNEXPECTED_FILE" && error.message.match(/file: (.+)$/);
    fail("AMEND_SOURCE", stray
      ? `正式目录里有计划外的文件 ${stray[1]}，先删掉它再修订；候选没有动。`
      : `正式目录没通过结构检查（${error.code}：${error.message}），先修好它再修订；候选没有动。`);
  }
  mkdirSync(p.candidateRoot, { recursive: true });
  for (const name of readdirSync(p.candidateRoot)) rmSync(join(p.candidateRoot, name), { recursive: true, force: true });
  for (const name of formal.files) copyFileSync(join(p.outputRoot, name), join(p.candidateRoot, name));
  return formal.tr2Hash;
}

function writerComplete(p, task) {
  const root = join(p.writersRoot, task.id);
  if (!existsSync(root) || !lstatSync(root).isDirectory() || lstatSync(root).isSymbolicLink()) return false;
  const names = readdirSync(root);
  return names.length === task.files.length && names.every(name => task.files.includes(name)) && task.files.every(name => {
    const file = join(root, name);
    return lstatSync(file).isFile() && !lstatSync(file).isSymbolicLink() && readFileSync(file, "utf8").trim().length > 0;
  });
}

function rounds(p) {
  if (!existsSync(p.reviewsRoot)) return [];
  if (!lstatSync(p.reviewsRoot).isDirectory() || lstatSync(p.reviewsRoot).isSymbolicLink()) fail("REVIEW_PATH", "reviews 不是实际目录。");
  return readdirSync(p.reviewsRoot).filter(name => /^round-[1-9]\d*$/.test(name)).map(name => Number(name.slice(6))).sort((a, b) => a - b);
}

function reviewInputs(p, round) {
  const projectRoot = findProjectRoot(p.stageRoot);
  if (projectRoot === null) fail("PROJECT_ROOT", `无法从 stageRoot 定位项目根：${p.stageRoot}`);
  const config = JSON.parse(readFileSync(resolve(projectRoot, ".cospowers/rules/2-system-requirements/review-partitions.json"), "utf8"));
  const reviewRoot = join(p.reviewsRoot, `round-${round}`);
  return { round, reviewRoot, reviewPaths: [join(reviewRoot, "review-global.md"), ...config.partitions.map((_, i) => join(reviewRoot, `review-partition-${i + 1}.md`))] };
}

async function planFor(p) {
  const { checkPlan } = await import("./check-plan.mjs");
  return checkPlan(p.planPath, p.contextPath, p.candidateRoot);
}

async function boundEvaluation(p) {
  const { checkEvaluation } = await import("./check-evaluation.mjs");
  const checked = checkEvaluation(p.evaluationPath, p.candidateRoot);
  const text = readFileSync(p.evaluationPath, "utf8");
  const binding = text.match(/<!--\s*evaluation-binding:\s*run=([^;]+);\s*round=([0-9]+);\s*context=(sha256:[a-f0-9]{64});\s*tr2=(sha256:[a-f0-9]{64})\s*-->/i);
  if (!binding || binding[1] !== checked.runId || Number(binding[2]) !== checked.round || binding[3] !== checked.contextHash || binding[4] !== checked.tr2Hash) {
    fail("EVALUATION_STALE", "原报告未绑定当前输入和候选，重新 Verify。");
  }
  return checked;
}

/** 本轮是否已有绑定且未通过的正式报告：这是 gate=finalize 之后仍允许修复的唯一凭据。 */
async function boundFailedEvaluation(p, round) {
  if (!existsSync(p.evaluationPath)) return false;
  if (Number(field(readFileSync(p.evaluationPath, "utf8"), "Round")) !== round) return false;
  try {
    return (await boundEvaluation(p)).reportStatus === "failed";
  } catch {
    return false;
  }
}

async function resume(p, state) {
  let details = {};
  if (state.nextAction === "blocked") {
    return { status: "ready", ...p, ...state, reason: `自动修复已用完（${state.repairRounds}/${state.repairLimit}），报告未通过；只有用户明确要求时才用 extend --by user 再修一轮。` };
  }
  if (["execute", "integrate"].includes(state.nextAction)) {
    const plan = await planFor(p);
    const completed = new Set(state.completedWriterTaskIds.filter(id => {
      const task = plan.tasks.find(task => task.id === id);
      return task && writerComplete(p, task);
    }));
    // 依赖失效时，其后继任务也重新确认，不能单凭文件存在跳过。
    for (const wave of plan.waves) for (const id of wave) {
      if (plan.tasks.find(task => task.id === id).dependencies.some(id => !completed.has(id))) completed.delete(id);
    }
    state.completedWriterTaskIds = [...completed];
    state.nextAction = completed.size === plan.tasks.length ? "integrate" : "execute";
    details = { tasks: plan.tasks, waves: plan.waves, remainingWriterTaskIds: plan.tasks.filter(task => !completed.has(task.id)).map(task => task.id) };
    save(p, state);
  }
  let candidateHash = null;
  if (["verify", "publish", "completed"].includes(state.nextAction)) {
    await planFor(p);
    const { inspectTr2 } = await import("./check-tr2.mjs");
    try { candidateHash = inspectTr2(p.candidateRoot).tr2Hash; }
    catch (error) {
      state.nextAction = "integrate";
      details.structureError = { code: error.code, message: error.message };
      save(p, state);
    }
  }
  if (["publish", "completed"].includes(state.nextAction)) {
    try {
      const checked = await boundEvaluation(p);
      state.nextAction = checked.reportStatus === "passed" ? "publish" : checked.hasUserDecision ? "grill" : "repair";
    } catch (error) {
      // direct 修订后报告本来就绑着修订前的候选；候选仍是上次修订发布的内容时，不因此重开 Verify。
      const last = state.amendments.at(-1);
      if (last && last.tr2Hash === candidateHash) state.nextAction = "completed";
      else {
        state.nextAction = "verify";
        details.reason = error.message;
      }
    }
    save(p, state);
  }
  if (state.nextAction === "repair") {
    await planFor(p);
    const round = rounds(p).at(-1);
    if (!round) fail("REPAIR_INPUT", "缺少本轮评审目录，无法恢复修复。");
    details = { ...details, ...reviewInputs(p, round) };
    const evaluationRound = existsSync(p.evaluationPath) && Number(field(readFileSync(p.evaluationPath, "utf8"), "Round"));
    details.repairSource = evaluationRound === round ? p.evaluationPath : details.reviewPaths;
    if (state.repairRounds >= state.repairLimit) return { status: "ready", ...p, ...details, nextAction: evaluationRound === round ? "blocked" : "finalize", repairRounds: state.repairRounds, reason: "自动修复已用完，完成本轮报告后停止；不再启动修复。" };
  }
  return { status: "ready", ...p, ...state, ...details, nextAction: state.nextAction === "publish" && state.previewOnly ? "preview" : state.nextAction };
}

export async function runProgress(runRoot, action = "open", args = []) {
  const p = paths(runRoot);
  let state = load(p);
  if (!state) {
    if (action !== "open") fail("PROGRESS", "先用 run-progress.mjs <runRoot> 初始化或恢复进度。");
    state = save(p, { version: 1, runId: p.runId, nextAction: "context", completedWriterTaskIds: [], repairRounds: 0 });
  }
  if (args.includes("--preview") || args.includes("--publish")) {
    if (action !== "open" || args.includes("--preview") && args.includes("--publish")) fail("USAGE", "发布选择只在 open 时使用 --preview 或 --publish。");
    if (args.includes("--preview")) state.previewOnly = true;
    else delete state.previewOnly;
    save(p, state);
    args = args.filter(arg => !["--preview", "--publish"].includes(arg));
  }
  if (action === "open") {
    try { return await resume(p, state); }
    catch (error) {
      if (!["GRILL_STATE", "AUTHORABILITY"].includes(error.code)) throw error;
      return { status: "ready", ...p, ...state, nextAction: "context", reason: error.message };
    }
  }
  if (action === "plan") {
    if (state.nextAction === "grill" && existsSync(p.planPath)) fail("PROGRESS", "目标决定变化后按原协议使用新 run，不重置已有写作进度。");
    if (!["context", "plan", "grill"].includes(state.nextAction)) return resume(p, state);
    state.nextAction = "plan";
  } else if (action === "writers") {
    if (state.nextAction !== "execute" && !args.every(id => state.completedWriterTaskIds.includes(id))) fail("PROGRESS", "只在 Execute 登记新的已完成 Writer。");
    const plan = await planFor(p);
    const completed = new Set(state.completedWriterTaskIds);
    if (!args.length) fail("USAGE", "writers 后传入已返回 completed 的 Task ID，可一次传多个。");
    for (const id of args) {
      const task = plan.tasks.find(task => task.id === id);
      if (!task || !writerComplete(p, task)) fail("WRITER_FILES", `${id} 的文件清单或非空检查未通过，未登记完成。`);
      if (task.dependencies.some(id => !completed.has(id))) fail("DEPENDENCY", `${id} 的前置任务尚未登记完成。`);
      completed.add(id);
    }
    state.completedWriterTaskIds = [...completed];
    if (state.nextAction === "execute") state.nextAction = completed.size === plan.tasks.length ? "integrate" : "execute";
  } else if (action === "review") {
    if (!["verify", "amending"].includes(state.nextAction)) fail("PROGRESS", "候选检查通过后才开始新评审轮次。");
    const nextRound = (rounds(p).at(-1) || 0) + 1;
    const inputs = reviewInputs(p, nextRound);
    mkdirSync(p.reviewsRoot, { recursive: true });
    mkdirSync(inputs.reviewRoot);
    // 用户选了"重新评审"：修订进入正常 Verify 轮次，amendment 留着给发布脚本认。
    if (state.nextAction === "amending") save(p, { ...state, nextAction: "verify" });
    return { status: "ready", ...p, ...state, ...inputs, nextAction: "verify" };
  } else if (action === "repair") {
    if (!["verify", "repair"].includes(state.nextAction)) fail("PROGRESS", "只从本轮评审问题进入修复。");
    const round = rounds(p).at(-1) || 0;
    const failedReport = await boundFailedEvaluation(p, round);
    // Gate 说本轮没有阻断项时不进入修复，指回 Finalize：Warning 保留到正式 Evaluation。
    // 这是指路不是报错——和下面"上限已到"同一种返回形态，调度方按 nextAction 走。只有已绑定的 failed 报告才重新打开修复。
    if (state.gate && state.gate.round === round && state.gate.nextAction !== "repair" && !failedReport) {
      return { status: "ready", nextAction: state.gate.nextAction === "user_decision" ? "grill" : "finalize", gate: state.gate, repairRounds: state.repairRounds, repairLimit: state.repairLimit,
        reason: `本轮 Review Gate 结论为 ${state.gate.nextAction ?? "incomplete"}，没有 Critical/Error 阻断项；按 Verify 协议执行 Finalize，不启动修复。` };
    }
    if (state.repairRounds >= state.repairLimit) {
      if (failedReport) return save(p, { ...state, nextAction: "blocked" });
      return { status: "ready", nextAction: "finalize", repairRounds: state.repairRounds, repairLimit: state.repairLimit, reason: "修复上限已达到，按 Verify 协议完成报告后停止。" };
    }
    state.nextAction = "repair";
  } else if (action === "needs_finalize") {
    if (state.nextAction !== "repair") fail("PROGRESS", "needs_finalize 只在修复进行中使用。");
    state.nextAction = "verify"; // Integrator 未修改候选，继续本轮 Finalize，不计修复。
  } else if (action === "extend") {
    if (state.nextAction !== "blocked") fail("PROGRESS", "extend 只在自动修复用尽（blocked）后使用。");
    const by = args[args.indexOf("--by") + 1];
    if (!args.includes("--by") || !by || by.startsWith("--")) fail("USAGE", "extend 必须带 --by <who>，且只在用户明确要求再修一轮时使用。");
    state.repairLimit += 1;
    state.extensions.push({ at: new Date().toISOString(), by, round: rounds(p).at(-1) || 0 });
    state.nextAction = "repair";
  } else if (action === "grill") {
    state.nextAction = "grill";
  } else if (action === "amend") {
    // 修订永远改候选，正式目录只有发布脚本能写。这里只做一件事：把正式目录拷回候选，记下要求。
    if (!existsSync(p.outputRoot)) fail("PROGRESS", "这个 run 还没发布过，没有可修订的正式产物；继续 `/cos-master` 会接着往下走到发布。");
    const byIndex = args.indexOf("--by"), by = args[byIndex + 1];
    const request = byIndex === -1 ? "" : args.slice(byIndex + 2).join(" ").trim();
    if (byIndex === -1 || !by || by.startsWith("--") || !request) fail("USAGE", "amend 必须写成 amend --by <who> <要求原文>，要求原文照用户的话记录。");
    if (state.amendment) {
      // 已在修订中：不再拷正式目录、不动改到一半的候选；新要求并进当前这次。
      if (state.amendment.request !== request && !state.amendment.request.split(" / ").includes(request)) state.amendment.request += ` / ${request}`;
      return { status: "ready", ...p, ...save(p, state), reason: "上一次修订还没发布，这次要求并入了当前修订" };
    }
    const tr2Hash = await copyFormalToCandidate(p);
    delete state.gate;
    // 修订是新的一段，修复预算重新开始：原 run 用掉的次数记在修订里，不让用户一轮没修就撞"已用完"。repairLimit、extensions 不动。
    state.amendment = { n: state.amendments.length + 1, at: new Date().toISOString(), by, request, baseTr2Hash: tr2Hash, repairRoundsBefore: state.repairRounds };
    state.repairRounds = 0;
    state.nextAction = "amending";
  } else fail("USAGE", "usage: run-progress.mjs <runRoot> [plan | writers <TaskID...> | review | repair | needs_finalize | extend --by <who> | grill | amend --by <who> <要求原文>] [--preview]");
  save(p, state);
  return { status: "ready", ...p, ...state };
}

async function main() {
  try {
    const [root, action, ...args] = process.argv.slice(2);
    if (!root) fail("USAGE", "usage: run-progress.mjs <runRoot> [action]");
    const selection = ["--preview", "--publish"].includes(action);
    const result = await runProgress(root, selection ? "open" : action, selection ? [action, ...args] : args);
    process.stdout.write(JSON.stringify(result) + "\n");
  } catch (error) {
    process.stderr.write(JSON.stringify({ status: "blocked", code: error.code || "PROGRESS_ERROR", message: error.message, recovery: "保留原 run，修正所报文件或权限问题后重新执行同一命令，不手写或清空进度。" }) + "\n");
    process.exitCode = 1;
  }
}

// 先完成模块初始化，再加载只读检查函数，避免 CLI 与检查器互相等待。
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
