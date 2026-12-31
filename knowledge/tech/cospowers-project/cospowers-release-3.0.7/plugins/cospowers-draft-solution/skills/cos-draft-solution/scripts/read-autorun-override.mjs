#!/usr/bin/env node

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, parse } from "node:path";

function findProjectRoot(start) {
  let current = start;
  while (true) {
    if (existsSync(join(current, ".cospowers"))) return current;
    const parent = dirname(current);
    if (parent === current || current === parse(current).root) return start;
    current = parent;
  }
}

const configPath = join(findProjectRoot(process.cwd()), ".cospowers", "stage-config.json");
let autorun = false;
try {
  if (existsSync(configPath)) autorun = JSON.parse(readFileSync(configPath, "utf8")).autorun === true;
} catch {
  process.stdout.write("<OVERRIDE>\nautorun 配置阻塞：`.cospowers/stage-config.json` 不是合法 JSON。立即返回 `blocked`。\n</OVERRIDE>\n");
  process.exit(0);
}

if (autorun) {
  process.stdout.write([
    "<OVERRIDE>",
    "autorun=true：不等待用户回答或确认。基于用户原始输入、稳定事实和明确取舍标准模拟用户完成方案选择，并在 Brief 中记录代理决定及依据。",
    "不得编造用户未提供的业务事实、外部证据或测试结论；缺少运行条件时仍返回 blocked。",
    "用户确认阶段由代理完成，但不能模拟 Evaluator 通过。",
    "</OVERRIDE>",
    "",
  ].join("\n"));
}
