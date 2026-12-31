#!/usr/bin/env node

import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import { checkEvaluation } from "./check-evaluation.mjs";
import { inspectTr2 } from "./check-tr2.mjs";
import { amendmentState, previewOnly, recordProgress } from "./run-progress.mjs";
import { field } from "./markdown.mjs";

const RUN_ID_PATTERN = /^\d{4}-\d{2}-\d{2}-[A-Za-z0-9][A-Za-z0-9._-]*-(?:0[1-9]|[1-9][0-9])$/;

class PublishError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function fail(code, message) {
  throw new PublishError(code, message);
}

function inside(parent, child) {
  const path = relative(parent, child);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}

function reportStatus(text) {
  return field(text, "Status");
}

function reportBinding(text) {
  const match = text.match(/<!--\s*evaluation-binding:\s*run=([^;]+);\s*round=([0-9]+);\s*context=(sha256:[a-f0-9]{64});\s*tr2=(sha256:[a-f0-9]{64})\s*-->/i);
  return match && { runId: match[1], round: Number(match[2]), contextHash: match[3], tr2Hash: match[4] };
}

function contextPath(text, name) {
  const value = field(text, name);
  if (!value) fail("CONTEXT_METADATA", `requirements-context.md is missing ${name}`);
  if (!isAbsolute(value)) fail("ABSOLUTE_PATH", `${name} must be an absolute path: ${value}`);
  return resolve(value);
}

function publish(candidate, evaluation, formal) {
  for (const [value, label] of [[candidate, "candidate root"], [evaluation, "evaluation report"], [formal, "formal root"]]) {
    if (!isAbsolute(value)) fail("ABSOLUTE_PATH", `${label} argument must be absolute: ${value}`);
  }
  candidate = resolve(candidate);
  evaluation = resolve(evaluation);
  formal = resolve(formal);
  const outputParent = dirname(formal);
  if (basename(outputParent) !== "output") fail("FORMAL_PATH", "formal TR2 must be one named directory directly under stageRoot/output");
  const stageRoot = dirname(outputParent);
  const internalRoot = resolve(stageRoot, "internal");
  const runRoot = dirname(candidate);
  if (previewOnly(runRoot)) fail("PREVIEW_ONLY", "本 run 已记录只预览，不发布。用户明确允许发布后再更新该选择。");
  const runId = basename(runRoot);
  if (!RUN_ID_PATTERN.test(runId)) fail("RUN_ID", `runId must match YYYY-MM-DD-<project>-NN: ${runId}`);
  if (!inside(internalRoot, candidate) || dirname(runRoot) !== internalRoot || basename(candidate) !== "candidate") fail("CANDIDATE_PATH", "candidate must be internal/<runId>/candidate");
  if (formal !== resolve(outputParent, runId)) fail("FORMAL_PATH", `formal TR2 must be ${resolve(outputParent, runId)}`);
  if (evaluation !== resolve(runRoot, "system-requirement-evaluation.md")) {
    fail("EVALUATION_PATH", "evaluation must be internal/<runId>/system-requirement-evaluation.md");
  }
  const contextFile = resolve(runRoot, "requirements-context.md");
  if (!existsSync(contextFile) || !statSync(contextFile).isFile() || lstatSync(contextFile).isSymbolicLink()) {
    fail("CONTEXT_PATH", "requirements-context.md is missing or unsafe");
  }
  const context = readFileSync(contextFile, "utf8");
  if (contextPath(context, "candidateRoot") !== candidate) fail("CANDIDATE_PATH", "candidate must match Context candidateRoot");
  if (contextPath(context, "outputRoot") !== formal) fail("OUTPUT_BINDING", "formal root must match Context outputRoot");
  if (!existsSync(evaluation) || !statSync(evaluation).isFile() || lstatSync(evaluation).isSymbolicLink()) fail("EVALUATION", "evaluation report is missing or unsafe");
  const report = readFileSync(evaluation, "utf8");
  const candidateCheck = inspectTr2(candidate);
  const { pending: amendment, last } = amendmentState(runRoot);
  const binding = reportBinding(report);
  let mode = null;
  if (amendment) {
    // 修订发布：报告绑定着当前候选且通过，说明用户选了重新评审 → verify；否则 direct，基线本来就是评过才发布的，报告不动。
    let checked = null;
    try {
      checked = checkEvaluation(evaluation, candidate);
    } catch { /* 报告对不上修订后的候选是 direct 的常态 */ }
    const boundToCandidate = checked && binding && binding.runId === checked.runId && binding.round === checked.round
      && binding.contextHash === checked.contextHash && binding.tr2Hash === candidateCheck.tr2Hash;
    if (boundToCandidate && checked.reportStatus !== "passed") {
      // 评过的恰恰是这份候选，结论是不通过：不能拿"基线评过"当理由直接发。
      fail("QUALITY_GATE", "重新评审没有通过（报告绑定的就是这份候选），不能发布这版；按评审结果修复后再评，或把候选改回已发布内容。");
    }
    mode = boundToCandidate ? "verify" : "direct";
  } else if (last && last.tr2Hash === candidateCheck.tr2Hash) {
    // 候选就是上次修订发布的内容：报告本来就绑着修订前的候选，这里不再过报告门，落到 unchanged。
  } else {
    let checkedEvaluation;
    try {
      checkedEvaluation = checkEvaluation(evaluation, candidate);
    } catch (error) {
      fail("EVALUATION_INVALID", error.message);
    }
    if (reportStatus(report) !== "passed") fail("QUALITY_GATE", "evaluation status is not passed");
    if (checkedEvaluation.reportStatus !== "passed") fail("QUALITY_GATE", "evaluation checklist does not pass the quality gate");
    if (!binding || binding.runId !== checkedEvaluation.runId || binding.round !== checkedEvaluation.round
      || binding.contextHash !== checkedEvaluation.contextHash || binding.tr2Hash !== candidateCheck.tr2Hash) {
      fail("EVALUATION_STALE", "evaluation binding does not match the current run, context, or candidate");
    }
  }
  if (!existsSync(outputParent) || !statSync(outputParent).isDirectory() || lstatSync(outputParent).isSymbolicLink()) {
    fail("FORMAL_PATH", "stageRoot/output must be a real directory");
  }
  let previous = null;
  if (existsSync(formal)) {
    const current = inspectTr2(formal, { declaredFiles: candidateCheck.files });
    if (current.tr2Hash === candidateCheck.tr2Hash) return { status: "unchanged", formal, tr2Hash: current.tr2Hash, fileCount: current.fileCount };
    if (!amendment) fail("FORMAL_EXISTS", "formal output already exists with different content; use a new runId and outputRoot");
    previous = { tr2Hash: current.tr2Hash, changedFiles: candidateCheck.files.filter((name) => !readFileSync(resolve(formal, name)).equals(readFileSync(resolve(candidate, name)))) };
  }
  const staging = resolve(outputParent, `.${basename(formal)}.publish-${process.pid}`);
  const replaced = resolve(outputParent, `.${basename(formal)}.replaced-${process.pid}`);
  if (existsSync(staging)) rmSync(staging, { recursive: true, force: true });
  try {
    mkdirSync(staging, { recursive: false });
    for (const name of readdirSync(candidate)) {
      copyFileSync(resolve(candidate, name), resolve(staging, name));
    }
    const staged = inspectTr2(staging, { declaredFiles: candidateCheck.files });
    if (staged.tr2Hash !== candidateCheck.tr2Hash) fail("STAGING_MISMATCH", "published staging content differs from candidate");
    if (!previous) {
      renameSync(staging, formal);
      return { status: "published", formal, tr2Hash: candidateCheck.tr2Hash, fileCount: candidateCheck.fileCount };
    }
    // 覆盖：旧正式目录先挪开再换上新目录，任一步失败都还有一份完整的正式产物在原地或 replaced 里。
    renameSync(formal, replaced);
    renameSync(staging, formal);
    // 正式目录此时已是新内容，旧目录删不掉不算发布失败；残留在 output 父目录下、不在 formal 里，不影响后续检查。
    try { rmSync(replaced, { recursive: true, force: true }); } catch { /* 留到下次清理 */ }
    return { status: "amended", formal, tr2Hash: candidateCheck.tr2Hash, previousTr2Hash: previous.tr2Hash, mode, changedFiles: previous.changedFiles, amendment: amendment.n, fileCount: candidateCheck.fileCount };
  } catch (error) {
    if (existsSync(staging)) rmSync(staging, { recursive: true, force: true });
    if (existsSync(replaced) && !existsSync(formal)) renameSync(replaced, formal);
    if (error instanceof PublishError) throw error;
    fail("PUBLISH_FAILED", error.message);
  }
}

try {
  if (process.argv.length !== 5) fail("USAGE", "usage: publish-tr2.mjs <candidate-root> <evaluation.md> <formal-root>");
  const result = publish(process.argv[2], process.argv[3], process.argv[4]);
  recordProgress(dirname(resolve(process.argv[2])), "published", result.status === "amended" ? result : { tr2Hash: result.tr2Hash });
  process.stdout.write(`${JSON.stringify(result)}\n`);
} catch (error) {
  const code = error instanceof PublishError ? error.code : "INTERNAL_ERROR";
  process.stderr.write(`${JSON.stringify({ status: "invalid", code, message: error.message })}\n`);
  process.exitCode = 1;
}
