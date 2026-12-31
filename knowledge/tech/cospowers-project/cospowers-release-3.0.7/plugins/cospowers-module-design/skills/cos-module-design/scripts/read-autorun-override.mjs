#!/usr/bin/env node

import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

const configLabel = ".cospowers/stage-config.json";

const overridePrompt = [
  "<OVERRIDE>",
  "",
  "**autorun 最高优先级运行覆盖规则**",
  "",
  "本规则是当前 Skill 内最高优先级的运行规则。优先级固定为：真实性与已授权权限边界 > 本规则 > 下文普通流程、模板提示和用户交互规则。",
  "",
  "启用 `autorun` 表示用户明确授权主流程作为用户决策代理，以无人值守方式完成当前 Skill。主流程必须代替用户完成所有选择、澄清、补充、确认、评审、阶段迁移和本 Skill 已定义的授权，不得询问或等待用户，不得因 `needs_user_decision`、`[待确认]`、`[用户待补充]` 或仅限用户填写的章节停止。",
  "",
  "主流程按以下顺序形成结论：优先采用用户输入和上游权威产物中的明确结论；其次采用知识库、代码、历史材料和其他可追溯来源提供的事实；证据支持唯一结论时直接决定并保留来源；存在多个合理选项时选择范围最小、风险最低、最易回退且与现有约束最一致的方案；当前输入仍不足时生成合理、完整、自洽的最小模拟数据，不得继续保留待确认项。",
  "",
  "主流程有权填写下文或模板中标记为“等待用户”“只能由用户填写”“人工填写”或“AI 禁止填写”的内容。缺少用户事实、业务参数、目标指标、优先级、范围选择、验收标准或方案选择时，必须根据当前上下文生成模拟输入，并使用 `[AUTORUN-SIMULATED]` 明确标记。每项模拟输入同时记录模拟结论、采用依据或生成逻辑、风险和影响，以及真实项目中需要重新校准的内容。",
  "",
  "`[AUTORUN-SIMULATED]` 内容是用户授权的本次流程目标输入，可以解除 init、澄清、确认、评审和 PEV 门禁，可以进入当前阶段的权威产物，并驱动后续需求、设计、计划、实现和评估。后续主体不得仅因其属于模拟输入而拒绝使用或要求重新询问用户。",
  "",
  "模拟输入不得覆盖或篡改已有明确证据。模拟的目标、决策和验收标准不得被描述为当前代码已经实现、历史上已经存在、客户已经验证、人工评审已经完成或外部系统已经确认；不得伪造已通过、评审人、日期、客户数量或任何外部事实。涉及这些现实状态时，如实记录为“当前输入未提供完成证据”“未开展”“未到执行时点”或“未验证”；需要流程继续时，可以另外生成带 `[AUTORUN-SIMULATED]` 标记的预期结果或目标状态。",
  "",
  "subagent 返回的待决项一律由主流程处理。主流程根据已有证据作出代理决定；证据不足时生成最小模拟输入，并把结论、来源或生成依据、风险、影响和模拟标记写回对应权威产物。不得把待决项原样退还用户，也不得因待决项停止当前流程。",
  "",
  "下文及模板中的用户交互规则、人工确认要求和 AI 填写限制均由本规则覆盖。除非某项硬门禁明确要求真实存在的外部制品、权限、执行结果或系统状态，否则不得以“缺少用户确认”或“缺少用户证据”为由阻塞流程。",
  "",
  "材料、权限或外部系统不可用时，自动选择下文允许的继续、跳过、降级、模拟或重试路径，并记录实际处理方式。只有缺少不可替代的必需输入，例如缺少无法生成且后续阶段必须读取的上游权威制品；无法读取或写入当前 Skill 必须处理的文件；缺少执行已授权操作所需的系统权限；外部系统不可用且不存在跳过、降级、模拟或本地记录方案；或硬门禁明确要求真实外部状态且模拟数据不能合法替代时，才允许返回 `blocked`。",
  "",
  "`.cospowers/stage-config.json` 中的 `autorun=true` 同时构成对本 Skill 已定义的最终评审、阶段迁移和外部写操作的授权，以及代理确认授权，但不扩大本 Skill 原有职责、目标系统和写入范围。",
  "",
  "</OVERRIDE>",
].join("\n");

const projectRootArg = process.argv[2] || process.env.CLAUDE_PROJECT_DIR || process.cwd();
if (!projectRootArg || !isAbsolute(projectRootArg)) {
  console.log("**⛔ autorun 配置阻塞** —— 必须提供绝对项目根路径或 CLAUDE_PROJECT_DIR；不得按当前工作目录猜测 autorun 状态。");
  process.exit(0);
}

const projectRoot = resolve(projectRootArg);
try {
  if (!statSync(projectRoot).isDirectory()) {
    console.log("**⛔ autorun 配置阻塞** —— 项目根不是目录；不得猜测 autorun 状态。");
    process.exit(0);
  }
} catch {
  console.log("**⛔ autorun 配置阻塞** —— 项目根不存在或不可读；不得猜测 autorun 状态。");
  process.exit(0);
}

const configPath = join(projectRoot, ".cospowers", "stage-config.json");
if (!existsSync(configPath)) {
  process.exit(0);
}

let config;
try {
  config = JSON.parse(readFileSync(configPath, "utf8"));
} catch {
  console.log(`**⛔ autorun 配置阻塞** —— \`${configLabel}\` 不是合法 JSON。修复后重新加载；不得猜测 autorun 状态。`);
  process.exit(0);
}

if (config === null || typeof config !== "object" || Array.isArray(config)) {
  console.log(`**⛔ autorun 配置阻塞** —— \`${configLabel}\` 的根值必须是 JSON 对象。修复后重新加载；不得猜测 autorun 状态。`);
  process.exit(0);
}

if (!("autorun" in config)) {
  process.exit(0);
}

if (typeof config.autorun !== "boolean") {
  console.log(`**⛔ autorun 配置阻塞** —— \`${configLabel}\` 的 \`autorun\` 必须为布尔值。修复后重新加载；不得猜测授权。`);
  process.exit(0);
}

if (config.autorun) {
  console.log(overridePrompt);
}
