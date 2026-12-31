#!/usr/bin/env node
/**
 * cos-master 唯一入口（由 skills/cos-master/SKILL.md 的动态块执行，输入经 stdin 传入）。
 *
 * 一个命令同时承担「立项」（缺失状态文件且提供需求时，按所选 SOP 自动创建）与
 * 「推进」（每次调用只推进一格）两个职责。
 *
 * 用法：
 *   /cos-master <需求原文或需求文档路径> [-sop <id>]   # 立项 + 立即推进
 *   /cos-master                                      # 断点续跑：直接推进当前状态文件
 *   /cos-master -revise <stageId> <改动要求>          # 修订已 done 阶段的已发布产物：确认 → reopen → 重入入口 Skill
 *
 * 存储模型（单 SOP 自建 + 纯消费）：阶段状态由特性上下文定位；无特性时使用 `.cospowers/stage-state.json`。
 * 状态文件缺失且提供需求时，master 按所选 SOP（`-sop` 或 config.default）自动创建初始状态（全 pending）；
 * 已存在时只读取并做运行期状态转移，绝不覆盖。SOP 从状态文件读取；`-sop` 立项时用于指定，
 * 续跑时仅做一致性校验。
 * 不落盘 request.md；新特性立项时留档源需求文档，并将需求作为入口 Skill 参数展示。留档立项后只读：
 * 续跑时带来的同名需求文档内容相同就改交留档，不同就阻塞，什么都不改。
 *
 * 判定顺序（任一步得出结论即输出并结束，不进入下一步）：
 *   1. 环境自举：补齐 stage-config.json 与 rules/templates；仍缺失 → ⛔
 *   2. 解析输入：`-sop` 与需求（原文或文档路径）（stage_lib.parseArgs）
 *   3. 配置校验：stage_lib.loadConfig → 不合法 ⛔
 *   4. 状态文件：缺失且提供需求 → 立项（stage_lib.createState 生成）；缺失且无需求 → ⛔ 提示提供需求立项
 *   5. 状态已存在 → 读取 SOP = state.sopId（`-sop` 不一致 → ⛔）
 *   6. 解析需求输入（不落盘），作为入口 Skill 参数；特性模式下带了与留档同名的需求文档 → 内容不同 ⛔，相同则交留档
 *   7. `-revise`：阶段未 done → ⛔ 直接续跑；done → 输出修订确认（用户确认后 reopen 再调回来）；
 *      已 reopen 的 running → 按当前阶段指令输出，参数区首行带修订要求
 *   8. 推进分派：按 nextStage 输出 续跑确认 / 完成报告 / 当前阶段指令
 *
 * 永远 exit 0：动态块内命令非零退出会中止整个 skill 调用，阻塞信息一律以文本输出。
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  StageError, activateFeature, ensureFeatureWorkspace, listFeatures, resolveFeatureContext, bullet, createState, describeSops, ensureEnvironment, findSop, loadConfig,
  loadState, nextStage, parseArgs, progressLine, readInput, resolveProjectDir, stagePaths, validateState,
} from './stage_lib.mjs';
import { featureWorkspace, resolveStageProductRoot, validateFeature } from './paths.mjs';

const PLUGIN_ROOT = process.env.CLAUDE_PLUGIN_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..');
const projectDir = resolveProjectDir();
let selectedFeature = null;
const STATE_CLI = `node "${join(PLUGIN_ROOT, 'scripts', 'stage_state.mjs')}"`;

const block = (msg) => console.log(`**⛔ 主控阻塞** —— ${msg}`);

/** 需求文档允许的文本扩展名（docx/pdf 等请先转成 Markdown）。 */
const TEXT_EXT = new Set(['.md', '.markdown', '.txt', '.text', '.json', '.yaml', '.yml']);

/**
 * 解析需求参数：既可以是需求原文，也可以是文本格式的需求文档路径。
 * 返回 { kind: 'none' | 'text' | 'file', request, source }；只解析不落盘。
 */
function resolveRequestArg(text) {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return { kind: 'none', request: '', source: null };
  const sourcePath = resolve(projectDir, trimmed);
  if (existsSync(sourcePath)) {
    const st = statSync(sourcePath);
    if (st.isFile()) {
      const ext = extname(trimmed).toLowerCase();
      if (!TEXT_EXT.has(ext)) {
        throw new StageError(`需求文档 \`${trimmed}\` 不是文本格式（仅支持 .md/.markdown/.txt/.text/.json/.yaml/.yml）。请先转成 Markdown 后重试。`);
      }
      return { kind: 'file', request: readFileSync(sourcePath, 'utf8'), source: sourcePath };
    }
    throw new StageError(`需求路径 \`${trimmed}\` 已存在但不是文件，请改用需求原文或文档路径。`);
  }
  return { kind: 'text', request: trimmed, source: null };
}

function deriveFeature(reqInfo) {
  const source = reqInfo.kind === 'file'
    ? basename(reqInfo.source, extname(reqInfo.source))
    : Array.from(reqInfo.request.split(/\r?\n/).find((line) => line.trim())?.trim() ?? '').slice(0, 20).join('');
  const slug = source.trim().replace(/^[.]+|[.]+$/g, '').replace(/[^\p{L}\p{N}_.-]+/gu, '-').replace(/-+/g, '-');
  if (!slug) return `feature-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 8)}-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`;
  try { return validateFeature(slug); } catch { return validateFeature(`feature-${slug}`); }
}

/** 特性留档里与需求文档同名的那份（立项时复制进去的）。 */
function requestArchive(feature, source) {
  return join(resolveStageProductRoot(projectDir, 'user-requirements', '1-user-requirements', { feature }), 'input', basename(source));
}

/**
 * 需求文档与留档内容是否相同。只差换行符算相同：留档随特性文档入库，Git for Windows 默认 autocrlf
 * 重新检出时会把它变成 CRLF，而没入库的源文档不会跟着变。按字节（latin1 一一对应）比，不做编码解析。
 */
function sameRequest(source, archived) {
  const lf = (file) => readFileSync(file, 'latin1').replace(/\r\n/g, '\n');
  return lf(source) === lf(archived);
}

/**
 * 分支：续跑带来的需求文档与立项留档同名但内容不同。留档记的是这条特性按哪版需求做的，不覆盖；
 * 改动影响哪些阶段是语义判断，脚本不标重做，列出路让用户选。
 */
function renderArchiveConflict({ sop, state, config, source, archived }) {
  const done = sop.stages.filter((id) => state.stages[id].status === 'done');
  return block([
    `源需求留档已存在且内容不同：这次给的 \`${source}\` 和特性 \`${selectedFeature}\` 立项时留档的 \`${archived}\` 不一样。这次什么都没改，留档、状态文件和当前特性都没动。`,
    '',
    '向用户说明以上情况，列出下面几条路由用户选，不得自行决定：',
    bullet([
      `**按原需求继续**：\`/cos-master -f ${selectedFeature}\`（不带需求文档）；`,
      `**按改后的需求另立一条特性**：\`/cos-master "${source}" -f <新特性名>\`，特性 \`${selectedFeature}\` 保留不动；`,
      ...(done.length
        ? [`**已完成阶段要按新需求改**：\`/cos-master -revise <阶段> <改动要求> -f ${selectedFeature}\`，已完成的阶段：${done.map((id) => `${config.stages[id].name}（${id}）`).join('、')}。`]
        : []),
    ]),
  ].join('\n'));
}

/** 分支：下一阶段遗留 failed。唯一需要用户拍板的续跑场景（running 由 renderStage 直接续调）。 */
function renderResume(sop, n, statePath) {
  const why = n.kind === 'running'
    ? '处于 `running`：上次执行没有留下可确认的成功结果'
    : `处于 \`failed\`：上次执行失败${n.error ? `，原因：${n.error}` : ''}`;
  console.log([
    `**⚠️ 需要用户确认续跑** —— SOP \`${sop.id}\` 的阶段 \`${n.stageId}\` ${why}。`,
    '',
    '向用户说明以上情况，并主动展示以下选项等待用户选择，不得自行决定：',
    bullet([
      `**继续执行该阶段**：用户确认 → 执行 \`${STATE_CLI} resume ${n.stageId} --feature '${selectedFeature ?? 'none'}'\` 将阶段置回 \`running\`，再通过 Skill 调用能力重新调用 \`cos-master -f ${selectedFeature ?? 'none'}\` 续做；入口 Skill 会读取已产生的成果，从失败处继续而非从头重做；`,
      `**停止**：用户选择停止 → 不执行 \`resume\`，不得把该阶段标为 \`done\`，不得调用入口 Skill；用户下次运行 \`/cos-master\` 会再次进入本确认。`,
    ]),
    `状态文件：\`${statePath}\``,
  ].join('\n'));
}

/**
 * 分支：修订已 done 阶段的已发布产物。只由显式 `-revise <stageId> <改动要求>` 进来——
 * 「用户是不是想改、想改哪一格」是语义判断，脚本看不出来，交给模型（见 renderAllDone 与 SKILL 的说明）。
 * 先把"改的是什么、会发生什么、哪些不会动"讲给用户，用户确认后才 reopen。
 */
function renderRevise({ sop, state, statePath, config, stageId, request }) {
  const quotedRequest = "'" + request.replace(/'/g, "'\"'\"'") + "'";
  const idx = sop.stages.indexOf(stageId);
  const consumed = sop.stages.slice(idx + 1).filter((id) => state.stages[id].status !== 'pending');
  const name = config.stages[stageId].name;
  console.log([
    `**⚠️ 需要用户确认修订** —— 阶段 \`${stageId}\`（${name}）已经发布过产物。`,
    `修订要求：${request}`,
    '',
    `向用户原话转述并等待选择：“${name}已发布过。你要改的是它的正式产物吗？确认后会重新打开该阶段做修订，只改这一处、不重跑流程${consumed.length ? `；下游阶段 ${consumed.map((id) => `${config.stages[id].name}（${id}）`).join('、')} 已完成，不会重跑，它们的成果要不要跟着改由你决定` : ''}。”`,
    '',
    '展示以下选项，不得自行决定：',
    bullet([
      `**确认修订**：用户确认 → 执行 \`${STATE_CLI} reopen ${stageId} --feature '${selectedFeature ?? 'none'}'\` 将阶段置回 \`running\`，再通过 Skill 调用能力重新调用 \`cos-master\`，参数原样为 \`-f ${selectedFeature ?? 'none'} -revise ${stageId} ${quotedRequest}\`；入口 Skill 会在既有 run 上修订并重新发布，不新建 run；`,
      '**取消**：用户选择取消 → 不执行 `reopen`，状态不变；告诉用户“没有改动任何东西，之后随时可以用 `/cos-master -revise <阶段> <改动要求>` 再来”，然后结束。',
    ]),
    `状态文件：\`${statePath}\``,
  ].join('\n'));
}

/**
 * 分支：全部 done。不管这次调用带没带文本，一律报告完成并问下一步（修订已发布产物 / 开启新流程 / 结束）。
 * 带进来的文本不能当修订要求：autorun 闭环最后一次自递归、用户流程结束后重敲原命令，都会带着立项需求回到这里；
 * 脚本分不出「谁带的、想干什么」，这是语义判断，由模型按用户的话决定要不要走 `-revise`、改哪一格。
 */
function renderAllDone({ sop, state, statePath }) {
  console.log([
    `**✅ 流程已完成** —— SOP \`${sop.id}\`（${sop.name}）。`,
    `阶段：${progressLine(state, sop)}`,
    `状态文件：\`${statePath}\``,
    '',
    '用中文向用户报告以上结果；可转述各阶段入口 Skill 的成果位置，不得替其总结、改写或继续创作业务成果。不再调度任何阶段。',
    '本次调用带的文本（如有）脚本不当修订要求处理，它是什么由你判断：是用户刚才亲口说的改动要求（「把 X 改成 Y」「某份产物少了一条」）→ 直接按下面第一条办，不必再问一遍下一步；是你自己推进流程时带回来的立项需求 → 不要拿它做任何事，也不要向用户提它。',
    '',
    '然后主动向用户问询下一步操作，展示以下选项并等待选择，不得自行决定：',
    bullet([
      `**修订已发布产物**：用户说要改某个已完成阶段的成果（改一个数字、一段措辞、加删一条……）→ 由你翻译成 \`/cos-master -revise <阶段> <改动要求> -f ${selectedFeature ?? 'none'}\` 重新调用：阶段按用户说的是哪份产物来定（对照上面的阶段名），定不了就问用户，不默认最后一个阶段；改动要求用用户原话。不删状态文件、不重跑其他阶段；`,
      '**开启新流程**：用户提供新需求后，用 `/cos-master <新需求> -f <新特性>` 立项，保留已完成特性的状态与文档；',
      '**结束**：用户选择结束 → 结束本次流程，停止工作。',
    ]),
  ].join('\n'));
}

/**
 * 分支：下一阶段 pending。输出模型执行本阶段所需的全部内容：
 *   当前阶段 → 传给入口 Skill 的参数 → 四步闭环（start / 调用 / done|fail / 续调）→ 边界。
 * 模式差异只体现在闭环第 2、4 步（dispatch 数组）。
 */
function renderStage({ sop, state, statePath, config, stageId, reqInfo, revise = null }) {
  const auto = config.autorun === true;
  const def = config.stages[stageId];
  // entrySkill 以状态条目为准（IPD 可能下发与配置不同的值），缺失时回退配置
  const entrySkill = state.stages[stageId].entrySkill || def.entrySkill;
  const handoff = entrySkill === 'cos-tdd-slim';
  const stageStatus = state.stages[stageId].status;
  const reopened = Boolean(state.stages[stageId].reopenedAt);
  const step1 = stageStatus === 'running'
    ? `1. 阶段 \`${stageId}\` 已处于 \`running\`（继续执行中）：无需再执行 \`start\`，直接调用入口 Skill 在既有成果上续做；`
    : `1. 执行 \`${STATE_CLI} start ${stageId} --feature '${selectedFeature ?? 'none'}'\`；脚本报错即停止并转述输出。`;
  const reqLine = reqInfo
    ? (reqInfo.kind === 'file'
        ? `需求：已提供需求文档 \`${reqInfo.source}\`（${reqInfo.request.length} 字符），入口 Skill 按需读取`
        : `需求：已提供需求原文（${reqInfo.request.length} 字符），入口 Skill 按需取用`)
    : `需求：未提供，由入口 Skill 按其约定读取上游产物`;

  const params = [
    ...(revise ? [`修订要求：${revise}（对已发布产物的修订，按入口 Skill 修订流程处理，不新建 run）`] : []),
    `特性：${selectedFeature ?? 'none'}（入口固定 COSPOWERS_FEATURE=${selectedFeature ?? 'none'}）`,
    reqLine,
    `项目根目录：\`${projectDir}\`（不得传插件安装目录）`,
    `SOP：\`${sop.id}\``,
    `阶段：\`${stageId}\``,
    `状态文件：\`${statePath}\``,
    ...(handoff ? ['若用户本次明确表示人工交接已完成并要求继续，把这句原话传给入口 Skill；仅重新调用 master 或查询进度不代表放行。'] : []),
  ];

  // 第 4 步（手动模式）：done 后主动问询下一步操作。nextId 为紧随其后的阶段；
  // 无 nextId 说明本阶段是 SOP 最后一格，此时选项为"完成流程"而非"进入下一阶段"。
  const nextId = sop.stages[sop.stages.indexOf(stageId) + 1];
  const nextOptions = nextId
    ? [
        `**进入下一阶段**：用户选择继续 → 通过 Skill 调用能力重新调用 \`cos-master\`，推进 \`${nextId}\`；`,
        `**停止**：用户选择停止 → 结束本次流程，用户下次运行 \`/cos-master\` 续跑。`,
      ]
    : [
        `**完成流程**：用户选择完成 → 用中文汇总全流程已完成的阶段与成果位置（不得代写业务成果），结束本次流程；`,
        `**停止**：用户选择停止 → 结束本次流程，用户下次运行 \`/cos-master\` 续跑。`,
      ];

  // 冲突点 1（第 2 步）：谁来调用入口 Skill；冲突点 2（第 4 步）：done 之后怎么推进
  const dispatch = auto
    ? [
        `2. 用 \`Agent(subagent_type="general-purpose", run_in_background=false)\` 创建且只创建一个子 Agent（\`run_in_background=false\` 为必填参数，不得省略；禁止使用任何插件命名 agent 类型），指令须包含：用 Skill 调用能力调用名称与 \`${entrySkill}\` 完全一致的入口 Skill；传入下方参数（只传路径，不传大段内容）；只执行本阶段职责，不修改流程配置，不读写任何 stage-state.json；所有说明用中文；结束时明确返回"成功"或"失败"（失败附原因，不得以部分结果冒充成功）${handoff ? '；人工交接暂停时返回"等待人工交接"并附待办和 statePath，不替用户放行' : ''}。同步等待其结束。`,
        `4. \`done\` 持久化后，直接通过 Skill 调用能力重新调用 \`cos-master\` 推进下一阶段，无需询问用户。`,
      ]
    : [
        `2. 由主控直接通过 Skill 调用能力调用名称与 \`${entrySkill}\` 完全一致的入口 Skill，传入下方参数，所有说明用中文。主控不得为本阶段创建子 Agent、不得用提示词模拟入口 Skill；入口 Skill 内部按其自身定义派生的子 Agent 不受此限。同步等待其完成。`,
        `4. \`done\` 持久化后，**停止并主动向用户问询下一步操作**：将下方选项原样展示给用户并等待其选择，不得自行决定继续或停止；\n${bullet(nextOptions)}`,
      ];

  console.log([
    `## 当前阶段：\`${stageId}\`（${def.name}）`,
    bullet([
      `SOP \`${sop.id}\`（${sop.name}） · 模式：${auto ? '自动' : '手动'}`,
      `进度：${progressLine(state, sop)}`,
      `入口 Skill：\`${entrySkill}\``,
      ...(stageStatus === 'running'
        ? [reopened ? '修订：阶段已重新打开，在既有 run 上修订已发布产物（不从头重做）。' : '继续执行：上次执行未完成，将在既有成果上续做（不从头重做）。']
        : []),
    ]),
    '',
    '## 传给入口 Skill 的参数',
    bullet(params),
    '',
    '## 执行闭环',
    step1,
    dispatch[0],
    ...(handoff ? ['3. 若入口明确返回「等待人工交接」：保留阶段 running，不执行 done 或 fail，不推进下一阶段；向用户转述待办和 tdd-slim statePath 后停止。本条优先于下面的成功/失败处理。'] : []),
    `3. 仅当入口 Skill 明确声明已成功完成，执行 \`${STATE_CLI} done ${stageId} --feature '${selectedFeature ?? 'none'}'\`；含糊、部分完成、返回失败、不存在或无法加载、超时、被取消、异常退出一律执行 \`${STATE_CLI} fail ${stageId} --feature '${selectedFeature ?? 'none'}' "<原因>"\`，然后停止：用中文报告 SOP、阶段、入口 Skill、原因与状态文件路径，并告知用户下次运行 \`/cos-master\` 会进入续跑确认。`,
    dispatch[1],
    '',
    '## 边界',
    bullet([
      `后续每次调用 cos-master 均显式传入 -f ${selectedFeature ?? 'none'}；下游每次脚本调用固定 COSPOWERS_FEATURE=${selectedFeature ?? 'none'}，不得重新读取指针选择特性。`,
      '主控只做调度：不分析或补写需求，不产出任何阶段业务成果，不代替失败阶段完成工作。',
      '状态只能通过上述 `stage_state.mjs` 子命令改变；不得手写状态文件，不得修改 `stage-config.json`。',
      '任意时刻只处理本阶段；不得并行、后台或预先启动后续阶段。',
      '用户要改的是已 `done` 阶段的产物 → 用 `/cos-master -revise <阶段> <改动要求>`，不直接改产物、不重跑该阶段。',
      ...(auto ? [] : ['可用任务清单能力镜像阶段序列跟踪进度；清单只反映状态文件，不承载业务内容。']),
    ]),
  ].join('\n'));
}

function main() {
  // 1. 环境自举：rules/templates 缺失时不得让阶段运行
  const missing = ensureEnvironment(PLUGIN_ROOT, projectDir);
  if (missing.length) {
    return block(`环境自举失败，以下目录仍不存在：${missing.map((d) => `\`${d}\``).join('、')}。请在项目根执行 \`node "${join(PLUGIN_ROOT, 'hooks', 'sync-template.mjs')}"\` 后重试；不得在缺少规则或模板的状态下调度阶段。`);
  }

  // 2. 解析输入：-sop 与需求（原文或文档路径）
  const args = parseArgs(readInput(process.argv.slice(2)));

  // 3. 配置校验
  let config;
  try {
    ({ config } = loadConfig(projectDir));
  } catch (e) {
    if (!(e instanceof StageError)) throw e;
    return block(`${e.message}\n\n修复 \`.cospowers/stage-config.json\` 后重新运行 \`/cos-master\`；若是文件被误删，可在项目根执行 \`node "${join(PLUGIN_ROOT, 'hooks', 'sync-template.mjs')}"\` 从模板仓库重新拉取（会联网同步）。不得猜测配置内容。`);
  }

  const reqInfo = args.request && !args.revise ? resolveRequestArg(args.request) : null;
  const features = listFeatures(projectDir);
  if (args.feature === undefined && features.length > 1) {
    return block(`存在多条特性，请用 -f 指定：\n${features.map((item) => `- ${item.id}：${item.sopId} ${item.progress}`).join('\n')}`);
  }
  const explicit = args.feature !== undefined;
  const forcedLegacy = explicit && (args.feature === '' || args.feature.toLowerCase() === 'none');
  let feature = explicit ? (forcedLegacy ? null : validateFeature(args.feature)) : resolveFeatureContext(projectDir);
  if (!explicit && feature === null && process.env.COSPOWERS_FEATURE === undefined && features.length === 1) feature = features[0].id;
  const environmentLegacy = process.env.COSPOWERS_FEATURE === '' || process.env.COSPOWERS_FEATURE?.toLowerCase() === 'none';
  if (reqInfo && !explicit && !environmentLegacy) {
    const derived = deriveFeature(reqInfo);
    if (feature !== null && derived !== feature) return block(`新需求对应 ${derived}，当前特性为 ${feature}。请用 -f 明确续跑 ${feature} 或新立 ${derived}。`);
    // 存量仓库：已有遗留流程状态、又没有选中任何特性时，不带 -f 的需求照旧交给遗留流程。
    // 只有显式 -f 才开特性工作区，从不使用 -f 的仓库行为与旧版一致。
    if (feature === null && !existsSync(stagePaths(projectDir, { feature: null }).statePath)) feature = derived;
  }
  if (feature !== null && reqInfo && !existsSync(join(featureWorkspace(projectDir, feature), 'stage-state.json'))) {
    const sopId = args.sop || config.default;
    if (!sopId) return block(`未指定 SOP：请用 -sop <id> 指定。可选：${describeSops(config)}。`);
    findSop(config, sopId);
    ensureFeatureWorkspace(projectDir, feature);
  }
  const { statePath } = stagePaths(projectDir, { feature });
  selectedFeature = feature;
  let state;
  if (!existsSync(statePath)) {
    // `-revise` 没有状态文件就没有可修订的阶段；其后的文字是改动要求，不能拿去立项
    if (args.revise) {
      return block(`这个项目还没有流程状态文件（\`${statePath}\`），没有任何已发布的阶段可以修订，什么都没改。要开始一条新流程请运行 \`/cos-master <需求原文或需求文档路径> [-sop <id>]\`。`);
    }
    if (!args.request) {
      return block(`阶段状态文件不存在 —— \`${statePath}\`。请提供需求立项：\`/cos-master <需求原文或需求文档路径> [-sop <id>]\`，主控会按所选 SOP 自动创建状态文件并推进第一格。`);
    }
    const sopId = args.sop || config.default;
    if (!sopId) {
      return block(`未指定 SOP：请用 \`-sop <id>\` 指定，或在 \`.cospowers/stage-config.json\` 中配置 \`default\` 字段。可选：${describeSops(config)}。`);
    }
    let created;
    try {
      if (feature !== null && reqInfo?.kind === 'file') {
        const archived = requestArchive(feature, reqInfo.source);
        mkdirSync(dirname(archived), { recursive: true });
        if (resolve(reqInfo.source) !== archived) {
          try {
            copyFileSync(reqInfo.source, archived, 1);
          } catch (error) {
            if (error.code !== 'EEXIST') throw error;
            if (!sameRequest(reqInfo.source, archived)) {
              throw new StageError(`源需求留档已存在且内容不同：\`${archived}\`。请确认需求版本或选择其他特性；不会覆盖留档。`);
            }
          }
        }
        reqInfo.source = archived;
      }
      created = createState({ projectDir, config, sopId, feature });
    } catch (e) {
      if (!(e instanceof StageError)) throw e;
      return block(e.message);
    }
    state = created.state;
    console.log(`**✅ 已立项** —— 按 SOP \`${sopId}\` 创建状态文件 \`${created.statePath}\`（共 ${Object.keys(created.state.stages).length} 个阶段）。`);
  } else {
    // 5. 状态文件已存在：读取 SOP，`-sop` 仅做一致性校验（绝不覆盖）
    ({ state } = loadState(projectDir, { feature }));
    if (args.sop && args.sop !== state.sopId) {
      return block(`参数 \`-sop ${args.sop}\` 与状态文件中的 SOP \`${state.sopId}\` 不一致。请按状态文件推进，或删除状态文件后重新立项。`);
    }
  }

  const sop = findSop(config, state.sopId);
  const errors = validateState(state, sop);
  if (errors.length) return block(`状态文件不满足约束，不得自动修复 —— \`${statePath}\`：\n${bullet(errors)}`);

  // 6. 续跑带了与留档同名的需求文档：相同就交留档，不同就阻塞，什么都不改（立项走到这里时 source 已是留档）
  if (feature !== null && reqInfo?.kind === 'file') {
    const archived = requestArchive(feature, reqInfo.source);
    if (resolve(reqInfo.source) !== archived && existsSync(archived)) {
      if (!sameRequest(reqInfo.source, archived)) {
        return renderArchiveConflict({ sop, state, config, source: reqInfo.source, archived });
      }
      reqInfo.source = archived;
    }
  }

  // 7. `-revise`：修订已 done 阶段的已发布产物
  if (args.revise) {
    const stageId = args.revise;
    const entry = state.stages[stageId];
    if (!entry) return block(`没有叫 \`${stageId}\` 的阶段，什么都没改。本 SOP \`${sop.id}\` 的阶段是：${sop.stages.map((id) => `\`${id}\``).join('、')}；换成其中一个再运行 \`/cos-master -revise <阶段> <改动要求>\`。`);
    if (!args.request) return block(`\`-revise ${stageId}\` 后面没有写要改什么，什么都没改。把改动要求写在阶段后面再运行：\`/cos-master -revise ${stageId} <改动要求>\`。`);
    if (entry.status === 'running' && entry.reopenedAt) {
      if (feature !== null) activateFeature(projectDir, feature);
      return renderStage({ sop, state, statePath, config, stageId, reqInfo: null, revise: args.request });
    }
    if (entry.status !== 'done') {
      const phase = entry.status === 'pending' ? '还没开始' : entry.status === 'failed' ? '上次执行失败、还没完成' : '还在进行';
      return block(`阶段 \`${stageId}\`（${config.stages[stageId].name}）${phase}，修订只针对已发布产物，这次什么都没改；直接运行 \`/cos-master\` 会继续做它${entry.status === 'failed' ? '（会先问你是否继续）' : ''}，发布后再用 \`-revise\` 改。`);
    }
    if (feature !== null) activateFeature(projectDir, feature);
    return renderRevise({ sop, state, statePath, config, stageId, request: args.request });
  }

  // 8. 按下一步分派到四个分支之一
  if (feature !== null) activateFeature(projectDir, feature);
  const n = nextStage(state, sop);
  if (n.kind === 'all-done') return renderAllDone({ sop, state, statePath });
  if (n.kind === 'failed') return renderResume(sop, n, statePath);
  // pending：正常执行；running：上次执行未完成，直接续调入口 Skill（在失败处续上）
  return renderStage({ sop, state, statePath, config, stageId: n.stageId, reqInfo });
}

try {
  main();
} catch (e) {
  if (e instanceof StageError) block(`${e.message}\n修复后重新运行 \`/cos-master\`；不得猜测配置或状态。`);
  else block(`脚本异常：${e && e.message ? e.message : e}`);
}
process.exit(0);
