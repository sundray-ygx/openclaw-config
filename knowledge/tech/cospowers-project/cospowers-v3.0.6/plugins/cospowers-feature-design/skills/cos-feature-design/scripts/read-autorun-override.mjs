#!/usr/bin/env node

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

const configLabel = ".cospowers/stage-config.json";

const interactivePrompt = [
  "<RUN_MODE>interactive</RUN_MODE>",
  "按交互模式执行本 Skill。澄清背景与方案时加载 cospowers-master:grill-with-docs，按入口正文与用户分轮问答并统一确认背景与方案；正式产物按入口的用户确认阶段执行。",
].join("\n");

const overridePrompt = [
  "<RUN_MODE>autorun</RUN_MODE>",
  "<OVERRIDE>",
  "",
  "**autorun 最高优先级运行覆盖规则**",
  "",
  "优先级固定为：真实性与已授权权限边界 > 本规则 > 下文普通流程、模板提示和用户交互规则。",
  "",
  "1. **运行方式：** 用户已授权本 Skill 无人值守运行。按本 Skill 的协议代理完成原本需要用户参与的选择和确认；不得向用户提问、请求确认或等待回复。进度和最终结果照常报告。下一阶段由调用方根据本阶段返回值启动。",
  "",
  "2. **决定顺序：** 依次采用当前用户决定、需求输入中明确表达的目标、用户指定的目标材料和可追溯证据。已有内容支持唯一结论时直接采用。输入没有提到的内容不构成目标结论；仍有多个合理选项时，选择范围最小、风险最低、最易回退且与现有约束最一致的方案。",
  "",
  "3. **证据不足：** 已有整份系统需求时，为缺少的设计取舍、接口与数据决定、DFX 目标、优先级、范围或验收选择生成最小、完整、自洽的决定。使用 `[AUTORUN-SIMULATED]` 标记，并记录生成依据、风险、影响和真实项目需要重新校准的内容。记录完整后，该决定可以关闭只依赖用户选择的门禁，并作为后续写作输入。完全没有系统需求输入时不得模拟整份需求，返回 `blocked` 和恢复条件。",
  "",
  "4. **真实性边界：** 模拟输入不覆盖已有证据，也不冒充当前实现、历史事实、客户验证、人工评审或外部系统状态。现实状态缺少证据时如实记录为未提供、未开展或未验证；目标状态可以另行标记为 `[AUTORUN-SIMULATED]`。",
  "",
  "5. **任务交接：** 被调度任务返回的待决项由你按上述顺序关闭，并把结论、依据、风险、影响和模拟标记写回本 run 的 Context。后续任务从 Context 读取结果。`needs_user_decision`、待确认字段和人工填写提示在本模式中只是内部待处理状态。",
  "",
  "6. **阻塞边界：** 优先使用协议已经定义的替代路径。只有必需输入、读写权限或质量门要求的真实外部状态缺失，且没有合法替代路径时，才返回 `blocked` 并给出恢复条件。",
  "",
  "7. **质量边界：** 无人值守不改变质量门和修复上限。达到上限仍未通过时保留候选与评估报告，返回未通过状态和恢复条件，不发布或路由。",
  "",
  "8. **授权范围：** `autorun=true` 只控制本阶段的用户交互与代理决定，不替代宿主工具权限，也不扩大职责、目标系统或写入范围。权限不可用时返回 `blocked`，不得等待用户授权。当前请求明确要求只预览或暂不发布时，展示结果并以未发布状态结束。本模式不授权当前 Skill 自行启动下一阶段。",
  "",
  "</OVERRIDE>",
].join("\n");

// 显式 argv 根优先；为空串时依次退到 CLAUDE_PROJECT_DIR 与 cwd。
const projectRootArg = process.argv[2] || process.env.CLAUDE_PROJECT_DIR || process.cwd();
if (!projectRootArg || !isAbsolute(projectRootArg)) {
  console.log(`**autorun 配置阻塞** —— 状态：\`blocked\`；原因：未提供绝对项目根目录；恢复条件：由 Skill 加载器传入目标仓库的绝对路径后重新运行。不得猜测 autorun 状态或发起用户交互。`);
  process.exit(0);
}

let projectRoot;
try {
  projectRoot = realpathSync(resolve(projectRootArg));
} catch {
  console.log(`**autorun 配置阻塞** —— 状态：\`blocked\`；原因：项目根目录 \`${projectRootArg}\` 不存在或不可访问；恢复条件：传入存在的绝对项目根后重新运行。不得猜测 autorun 状态或发起用户交互。`);
  process.exit(0);
}

// 每个分支都附带实际解析到的根，供 Skill 与当前项目根比对，防 cwd 在子目录时静默错判。
const rootLine = `<RUN_MODE_ROOT>${projectRoot}</RUN_MODE_ROOT>`;
const emit = (text) => console.log(`${text}\n${rootLine}`);

const configPath = join(projectRoot, ".cospowers", "stage-config.json");
if (!existsSync(configPath)) {
  emit(interactivePrompt);
  process.exit(0);
}

let config;
try {
  config = JSON.parse(readFileSync(configPath, "utf8"));
} catch {
  emit(`**autorun 配置阻塞** —— 状态：\`blocked\`；原因：\`${configLabel}\` 不是合法 JSON；恢复条件：配置成为合法 JSON 后重新运行。不得猜测 autorun 状态或发起用户交互。`);
  process.exit(0);
}

if (config === null || typeof config !== "object" || Array.isArray(config)) {
  emit(`**autorun 配置阻塞** —— 状态：\`blocked\`；原因：\`${configLabel}\` 的根值不是 JSON 对象；恢复条件：根值成为 JSON 对象后重新运行。不得猜测 autorun 状态或发起用户交互。`);
  process.exit(0);
}

if (!("autorun" in config)) {
  emit(interactivePrompt);
  process.exit(0);
}

if (typeof config.autorun !== "boolean") {
  emit(`**autorun 配置阻塞** —— 状态：\`blocked\`；原因：\`${configLabel}\` 的 \`autorun\` 不是布尔值；恢复条件：该值成为 \`true\` 或 \`false\` 后重新运行。不得猜测授权或发起用户交互。`);
  process.exit(0);
}

if (config.autorun) {
  emit(overridePrompt);
} else {
  emit(interactivePrompt);
}
