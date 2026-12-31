#!/usr/bin/env node

import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { recordProgress } from "./run-progress.mjs";
import { field, inlineValue, tableCells as cells } from "./markdown.mjs";

class PlanError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const HEADERS = ["Task ID", "负责文件", "依赖 Task", "写作目标", "Context/Evidence", "完成条件", "跨章交接"];
const RUN_ID_PATTERN = /^\d{4}-\d{2}-\d{2}-[A-Za-z0-9][A-Za-z0-9._-]*-(?:0[1-9]|[1-9][0-9])$/;

function fail(code, message) {
  throw new PlanError(code, message);
}

function digest(...chunks) {
  const hash = createHash("sha256");
  for (const chunk of chunks) hash.update(chunk);
  return `sha256:${hash.digest("hex")}`;
}

function regularFile(path, label) {
  if (!existsSync(path) || !statSync(path).isFile() || lstatSync(path).isSymbolicLink()) {
    fail("INPUT_PATH", `${label} must be a readable regular file: ${path}`);
  }
}

function realDirectory(path, label) {
  if (!existsSync(path) || !statSync(path).isDirectory() || lstatSync(path).isSymbolicLink()) {
    fail("INPUT_PATH", `${label} must be a real directory: ${path}`);
  }
}

function scalar(text, name) {
  const value = field(text, name);
  if (!value) fail("METADATA", `missing ${name}`);
  return value;
}

function scalarPath(text, name) {
  const value = scalar(text, name);
  if (!isAbsolute(value)) fail("ABSOLUTE_PATH", `${name} must be an absolute path: ${value}`);
  return resolve(value);
}

function requirementInputPath(text) {
  const name = field(text, "requirementInput") !== undefined ? "requirementInput"
    : field(text, "confirmedTr1") !== undefined ? "confirmedTr1" : null;
  if (!name) fail("METADATA", "missing requirementInput");
  return scalarPath(text, name);
}

function list(value) {
  return value === "-" ? [] : value.split(/[,，;；]/).map(inlineValue).filter(Boolean);
}

export function taskRows(text) {
  const lines = text.split("\n");
  const headerIndex = lines.findIndex((line) => line.trimStart().startsWith("|") && JSON.stringify(cells(line)) === JSON.stringify(HEADERS));
  if (headerIndex < 0) fail("PLAN_TABLE", "plan must contain the fixed Writer task table");
  if (!/^\s*\|(?:\s*:?-+:?\s*\|){7}\s*$/.test(lines[headerIndex + 1] ?? "")) {
    fail("PLAN_TABLE", "Writer task table is missing its separator row");
  }
  const rows = [];
  for (let index = headerIndex + 2; index < lines.length && lines[index].trimStart().startsWith("|"); index += 1) {
    const row = cells(lines[index]);
    if (row.length !== HEADERS.length) fail("PLAN_TABLE", `Writer row ${index + 1} must contain seven cells`);
    rows.push({ id: row[0], files: list(row[1]), dependencies: list(row[2]), details: row.slice(3) });
  }
  if (rows.length < 1 || rows.length > 4) fail("TASK_COUNT", "plan must contain 1 to 4 Writer tasks");
  return rows;
}

function safeMarkdownName(name) {
  return name === basename(name) && name.toLowerCase().endsWith(".md") && !name.startsWith(".")
    && !/[\\/<>:"|?*#,，;；`%\s\u0000-\u001f]/.test(name) && name !== "..";
}

function validateChapterNames(files) {
  const chapters = files.filter((file) => file !== "index.md");
  const numbered = chapters.map((file) => {
    const match = file.match(/^ch(\d{2})-(.+)\.md$/u);
    if (!match) {
      fail("CHAPTER_FILE_NAME", `chapter files must use chNN-<template-title>.md and keep the template title language: ${file}`);
    }
    return { file, number: Number(match[1]) };
  }).sort((left, right) => left.number - right.number);
  for (const [index, chapter] of numbered.entries()) {
    const expected = index + 1;
    if (chapter.number !== expected) {
      fail("CHAPTER_FILE_NAME", `chapter numbers must be continuous from ch01; expected ch${String(expected).padStart(2, "0")}, found ${chapter.file}`);
    }
  }
}

function validateTasks(rows) {
  const ids = rows.map((row) => row.id);
  if (new Set(ids).size !== ids.length || ids.some((id) => !/^W[1-4]$/.test(id))) {
    fail("TASK_ID", "Writer Task IDs must be unique W1 through W4");
  }
  const owners = new Map();
  for (const row of rows) {
    if (row.files.length === 0 || row.details.some((value) => value === "")) fail("TASK_CONTENT", `${row.id} has an empty required field`);
    for (const file of row.files) {
      if (!safeMarkdownName(file)) fail("FILE_NAME", `${row.id} has an unsafe Markdown filename: ${file}`);
      if (owners.has(file)) fail("FILE_OWNER", `${file} is owned by both ${owners.get(file)} and ${row.id}`);
      owners.set(file, row.id);
    }
    if (new Set(row.dependencies).size !== row.dependencies.length) fail("DEPENDENCY", `${row.id} repeats a dependency`);
    for (const dependency of row.dependencies) {
      if (!ids.includes(dependency) || dependency === row.id) fail("DEPENDENCY", `${row.id} has an invalid dependency: ${dependency}`);
    }
  }
  const files = [...owners.keys()];
  if (!owners.has("index.md")) fail("FILE_OWNER", "plan must assign index.md exactly once");
  if (files.length < 2) fail("FILE_OWNER", "plan must assign index.md and at least one content file");
  validateChapterNames(files);

  const completed = new Set();
  const waves = [];
  while (completed.size < rows.length) {
    const ready = rows.filter((row) => !completed.has(row.id) && row.dependencies.every((id) => completed.has(id))).map((row) => row.id);
    if (ready.length === 0) fail("DEPENDENCY_CYCLE", "Writer dependencies contain a cycle");
    waves.push(ready);
    ready.forEach((id) => completed.add(id));
  }
  return {
    files,
    writerCount: rows.length,
    tasks: rows.map(({ id, files: taskFiles, dependencies }) => ({ id, files: taskFiles, dependencies })),
    owners: Object.fromEntries([...owners.entries()].map(([file, owner]) => [file, owner])),
    waves,
  };
}

export function plannedFiles(planPath) {
  const text = readFileSync(resolve(planPath), "utf8");
  return validateTasks(taskRows(text)).files;
}

export function checkPlan(planPath, contextPath, candidateRoot) {
  for (const [value, label] of [[planPath, "plan"], [contextPath, "context"], [candidateRoot, "candidate root"]]) {
    if (!isAbsolute(value)) fail("ABSOLUTE_PATH", `${label} argument must be absolute: ${value}`);
  }
  planPath = resolve(planPath);
  contextPath = resolve(contextPath);
  candidateRoot = resolve(candidateRoot);
  regularFile(planPath, "plan");
  regularFile(contextPath, "context");
  realDirectory(candidateRoot, "candidate root");
  const runRoot = dirname(candidateRoot);
  const runId = basename(runRoot);
  if (!RUN_ID_PATTERN.test(runId)) fail("RUN_ID", `runId must match YYYY-MM-DD-<project>-NN: ${runId}`);
  const internalRoot = dirname(runRoot);
  const stageRoot = dirname(internalRoot);
  if (basename(internalRoot) !== "internal" || dirname(runRoot) !== internalRoot || basename(candidateRoot) !== "candidate"
    || planPath !== resolve(runRoot, "plan.md") || contextPath !== resolve(runRoot, "requirements-context.md")) {
    fail("RUN_PATH", "plan, context, and candidate must share internal/<runId>");
  }
  realDirectory(resolve(stageRoot, "output"), "stage output root");
  const plan = readFileSync(planPath, "utf8");
  const context = readFileSync(contextPath, "utf8");
  if (scalar(context, "runId") !== runId) fail("RUN_ID", "context runId does not match its run directory");
  const runMode = scalar(context, "runMode");
  if (!new Set(["interactive", "autorun"]).has(runMode)) fail("RUN_MODE", "context runMode must be interactive or autorun");
  if (scalarPath(context, "candidateRoot") !== candidateRoot) fail("CONTEXT_PATH", "context candidateRoot does not match the current candidate");
  const outputRoot = scalarPath(context, "outputRoot");
  const expectedOutputRoot = resolve(stageRoot, "output", runId);
  if (outputRoot !== expectedOutputRoot) fail("OUTPUT_PATH", `context outputRoot must be ${expectedOutputRoot}`);
  const frontier = scalar(context, "frontier");
  const grillResult = scalar(context, "grillResult");
  if (frontier !== "none") fail("GRILL_STATE", "context frontier must be none before Plan");
  if ((runMode === "interactive" && grillResult !== "user_confirmed")
    || (runMode === "autorun" && grillResult !== "autorun_proxy")) {
    fail("GRILL_STATE", "context grillResult does not match runMode");
  }
  if (scalar(context, "authorability") !== "passed") fail("AUTHORABILITY", "context authorability must be passed");
  const requirementInput = requirementInputPath(context);
  regularFile(requirementInput, "requirement input");
  if (statSync(requirementInput).size === 0) fail("INPUT_PATH", `requirement input must be non-empty: ${requirementInput}`);
  const templatePath = scalarPath(context, "templatePath");
  regularFile(templatePath, "system requirement template");
  const template = readFileSync(templatePath);
  if (scalar(plan, "Run ID") !== runId) fail("RUN_ID", "plan Run ID does not match its run directory");
  if (scalarPath(plan, "Candidate Root") !== candidateRoot) fail("CANDIDATE_PATH", "plan Candidate Root does not match the current candidate");
  const tasks = validateTasks(taskRows(plan));
  return {
    status: "valid",
    stageRoot,
    runId,
    outputRoot,
    writerCount: tasks.writerCount,
    tasks: tasks.tasks,
    waves: tasks.waves,
    owners: tasks.owners,
    files: tasks.files,
    contextHash: digest(Buffer.from(context), Buffer.from([0]), readFileSync(requirementInput), Buffer.from([0]), template),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 5) fail("USAGE", "usage: check-plan.mjs <plan.md> <requirements-context.md> <candidate-root>");
    const result = checkPlan(process.argv[2], process.argv[3], process.argv[4]);
    recordProgress(dirname(resolve(process.argv[4])), "plan");
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (error) {
    const code = error instanceof PlanError ? error.code : "INTERNAL_ERROR";
    process.stderr.write(`${JSON.stringify({ status: "invalid", code, message: error.message })}\n`);
    process.exitCode = 1;
  }
}
