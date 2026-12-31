#!/usr/bin/env node

/**
 * 解析 micro-design 的上游需求输入：已发布的 TR1 / TR2。
 *
 * 用于 `/micro-design` 空参调用形态：对话与文件均未提供原始需求时，
 * 按当前 SOP 的上游阶段（system-requirements → TR2、user-requirements → TR1）
 * 定位已发布产物，供主流程绑定为原位只读输入来源（不复制内容）。
 *
 * 「已发布」以产物实际落盘为准：
 * - TR2：<docsRoot>/2-system-requirements/output/<runId>/
 *   （system-requirements 发布前不创建 outputRoot，目录存在即已发布）
 * - TR1：<docsRoot>/1-user-requirements/output/YYYY-MM-DD-<project>-requirements.md
 *   （TR1 只写入 output/，文件存在即已发布）
 *
 * 产物根由 plugin 根 `scripts/paths.mjs` 按项目配置 `paths.docsRoot` 解析，
 * 默认 `.cospowers/docs`；user-requirements 阶段尚未接入该配置，自定义 docsRoot
 * 的项目下 TR1 解析不到，属已知空窗。
 *
 * 用法：
 *   node resolve-upstream-input.mjs --project-root <项目根> --stage <system-requirements|user-requirements>
 *
 * 退出码：0 = 正常（found 字段区分是否解析到）；1 = 参数或路径错误（stderr 输出原因）。
 * 输出：stdout 单行 JSON。
 */

import { existsSync, lstatSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

import { resolveDocsRoot } from "../../../scripts/paths.mjs";

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? null : process.argv[index + 1] ?? null;
}

function fail(message) {
  process.stderr.write(message + "\n");
  process.exit(1);
}

/** 校验 target 位于 root 内，且沿途与终点的每一段都不得是符号链接。 */
function assertNoSymlink(root, target, label) {
  const rel = relative(root, target);
  if (rel.startsWith("..") || rel === "" && target !== root) {
    fail(`${label} 越过项目根：${target}`);
  }
  if (rel.split(sep).some((segment) => segment === "..")) {
    fail(`${label} 越过项目根：${target}`);
  }
  let current = root;
  for (const segment of rel.split(sep).filter(Boolean)) {
    current = join(current, segment);
    if (!existsSync(current)) break;
    if (lstatSync(current).isSymbolicLink()) fail(`${label} 穿越符号链接：${target}`);
  }
}

/** 校验目录为项目根内的普通目录（非符号链接、非文件）。 */
function requireDirectory(root, target, label) {
  assertNoSymlink(root, target, label);
  const stat = lstatSync(target);
  if (!stat.isDirectory()) fail(`${label} 不是普通目录：${target}`);
}

function main() {
  const projectRoot = argValue("--project-root");
  const stage = argValue("--stage");
  if (!projectRoot || !stage) {
    fail("用法: node resolve-upstream-input.mjs --project-root <项目根> --stage <system-requirements|user-requirements>");
  }
  if (stage !== "system-requirements" && stage !== "user-requirements") {
    fail(`不支持的阶段 ${stage}：仅支持 system-requirements / user-requirements`);
  }

  if (!existsSync(projectRoot)) fail(`项目根不存在: ${projectRoot}`);
  // resolveDocsRoot 只接受已存在的目录，先在这里挡掉文件等非法根，避免抛未捕获的 TypeError
  if (!statSync(projectRoot).isDirectory()) fail(`项目根不是目录: ${projectRoot}`);
  // 以真实路径为准（realpath 解析符号链接），避免经符号链接指定的项目根绕过项目内检查
  const root = realpathSync(resolve(projectRoot));
  const docsRoot = resolveDocsRoot(root);

  const result = { stage, runs: [], latest: null };

  if (stage === "system-requirements") {
    // runId = YYYY-MM-DD-<project>-NN，字典序即时间序；目录存在即已发布
    const outputDir = join(docsRoot, "2-system-requirements", "output");
    if (!existsSync(outputDir)) {
      result.found = false;
      result.reason = "TR2 尚未发布：output 目录不存在";
      result.path = outputDir;
      console.log(JSON.stringify(result));
      return;
    }
    requireDirectory(root, outputDir, "TR2 output 目录");
    const runIds = readdirSync(outputDir)
      .filter((name) => {
        if (!/^\d{4}-\d{2}-\d{2}-/.test(name)) return false;
        try {
          const candidate = join(outputDir, name);
          assertNoSymlink(root, candidate, "TR2 run 目录");
          return lstatSync(candidate).isDirectory();
        } catch {
          return false;
        }
      })
      .sort()
      .reverse();
    for (const runId of runIds) {
      const runRoot = join(outputDir, runId);
      requireDirectory(root, runRoot, "TR2 run 目录");
      const files = readdirSync(runRoot)
        .filter((name) => name.endsWith(".md"))
        .sort()
        .map((name) => join(runRoot, name))
        .filter((file) => {
          try {
            assertNoSymlink(root, file, "TR2 产物文件");
            return lstatSync(file).isFile();
          } catch {
            return false;
          }
        });
      if (files.length > 0) {
        result.runs.push({ runId, source: runRoot, files });
      }
    }
  } else {
    // user-requirements：TR1 输出为 output/YYYY-MM-DD-<project>-requirements.md
    const outputDir = join(docsRoot, "1-user-requirements", "output");
    if (!existsSync(outputDir)) {
      result.found = false;
      result.reason = "TR1 尚未发布：output 目录不存在";
      result.path = outputDir;
      console.log(JSON.stringify(result));
      return;
    }
    requireDirectory(root, outputDir, "TR1 output 目录");
    const candidates = readdirSync(outputDir)
      .filter((name) => /^\d{4}-\d{2}-\d{2}-.+\.md$/.test(name))
      .sort()
      .reverse();
    for (const name of candidates) {
      const file = join(outputDir, name);
      try {
        assertNoSymlink(root, file, "TR1 产物文件");
        if (!lstatSync(file).isFile()) continue;
      } catch {
        continue;
      }
      result.runs.push({ runId: name, source: outputDir, files: [file] });
    }
  }

  result.found = result.runs.length > 0;
  result.latest = result.runs[0] ?? null;
  if (!result.found) {
    result.reason = `${stage} 尚无已发布产物`;
  }
  console.log(JSON.stringify(result));
}

main();
