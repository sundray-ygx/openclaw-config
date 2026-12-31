#!/usr/bin/env node

import { copyFileSync, existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkPlan } from "./check-plan.mjs";

function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}

function directory(path) {
  if (!existsSync(path) || !lstatSync(path).isDirectory() || lstatSync(path).isSymbolicLink()) {
    fail("DIRECTORY", `目录不存在或不是实际目录：${path}`);
  }
}

function file(path) {
  // lstat 不跟随链接；既有候选无论内容是否完整都不会被覆盖。
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink()) fail("FILE_TYPE", `不是普通文件：${path}`);
}

export function assembleCandidate(candidateRoot) {
  if (!isAbsolute(candidateRoot)) fail("ABSOLUTE_PATH", "candidateRoot 使用入口提供的绝对路径。");
  candidateRoot = resolve(candidateRoot);
  const runRoot = dirname(candidateRoot);
  const writersRoot = join(runRoot, "writers");
  for (const path of [dirname(dirname(runRoot)), dirname(runRoot), runRoot, writersRoot]) directory(path);
  directory(candidateRoot);
  const plan = checkPlan(join(runRoot, "plan.md"), join(runRoot, "requirements-context.md"), candidateRoot);
  const sources = new Map();
  for (const task of plan.tasks) {
    const root = join(writersRoot, task.id);
    directory(root);
    const names = readdirSync(root);
    if (names.length !== task.files.length || names.some(name => !task.files.includes(name))) {
      fail("WRITER_FILES", `${root} 的文件清单与 Plan 不一致；期望：${task.files.join(", ")}`);
    }
    for (const name of task.files) {
      const source = join(root, name);
      file(source);
      if (!readFileSync(source, "utf8").trim()) fail("EMPTY_DRAFT", `草稿为空：${source}`);
      sources.set(name, source);
    }
  }

  const existing = readdirSync(candidateRoot);
  for (const name of existing) {
    if (!sources.has(name)) fail("CANDIDATE_FILES", `候选包含 Plan 之外的文件，未作修改：${join(candidateRoot, name)}`);
    file(join(candidateRoot, name));
  }
  const missing = plan.files.filter(name => !existing.includes(name));
  if (!missing.length) return { status: "assembled", candidateRoot, copiedFiles: [], preservedFiles: existing, fileCount: plan.files.length };

  // 同一 run 由一个 Integrator 独占。先在同一文件系统暂存全部缺失文件，
  // 再逐文件 rename；中断后目标中已有的文件保持完整，可再次执行补齐。
  const temporary = mkdtempSync(join(runRoot, ".assemble-"));
  const copied = [];
  try {
    for (const name of missing) copyFileSync(sources.get(name), join(temporary, name));
    for (const name of missing) {
      const destination = join(candidateRoot, name);
      if (existsSync(destination)) fail("CANDIDATE_CHANGED", `装配期间出现新的目标文件，已停止且未覆盖：${destination}`);
      renameSync(join(temporary, name), destination);
      copied.push(name);
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
  return { status: "assembled", candidateRoot, copiedFiles: copied, preservedFiles: existing, fileCount: plan.files.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) fail("USAGE", "usage: assemble-candidate.mjs <candidate-root>");
    process.stdout.write(JSON.stringify(assembleCandidate(process.argv[2])) + "\n");
  } catch (error) {
    process.stdout.write(JSON.stringify({ status: "blocked", code: error.code || "ASSEMBLY_FAILED", message: error.message,
      recovery: "草稿和已有候选保留。修复所报路径或文件问题后重试；本命令不覆盖已有候选。" }) + "\n");
    process.exitCode = 1;
  }
}
