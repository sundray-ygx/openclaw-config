#!/usr/bin/env node

/**
 * SessionStart hook for cospowers：会话启动时把项目根 `.cospowers/` 拉到与 IPD 模板仓库一致。
 *
 * 每次运行：
 * 1. 读 `.cospowers/.ipd-sync/manifest.json`（上次从 IPD 拿的 commit 与每个受管文件的哈希）；
 * 2. 问 IPD 接口拿仓库地址，`git ls-remote` 看远端 HEAD：与清单相同、且清单里的文件本地一个不缺、内容也和上次同步时一致 → 什么都不做；
 *    本地改过任何受管文件（哪怕远端没有新 commit）都走第 3 步冲回上游版本（cospowers.config.json 例外，见第 3 步）；
 * 3. 否则浅 clone 到临时目录，逐文件应用「上游优先」：本地没有的补上，和上游不同的直接换成上游版本，
 *    上游删掉的本地也删；上游没有、清单里也没有的文件（用户自建）不碰；最后写清单。
 *    受管范围只有 rules/、templates/、stage-config.json、cospowers.config.json、tdd-loop-config.json（模板仓库提供时）；
 *    `stage-state.json`、`docs/` 永远不碰。例外：`cospowers.config.json` 本地已存在则以本地为准（不覆盖、不删除）。
 * 4. IPD 拿不到：已经从 IPD 拉过的项目保持不变；从没拉过的项目用插件自带的 rules/、templates/ 与默认配置补缺（不覆盖）。
 *
 * `--local-only`：不碰网络，直接按 4 处理（有清单就什么都不做，没清单就用插件种子补缺）。
 * 给 /cos-master 的自举用：拉 IPD 只在会话启动这一次，会话中间敲多少次 /cos-master 都不再重拉，
 * 否则 IPD 那头一变（比如部门默认 SOP 被关掉），跑到一半的项目会被换成另一套 stage-config。
 *
 * IPD Token 获取优先级（不变）：IPD_TOKEN_PATH 指定的文件 → ~/.costrict/share/ipd.token →
 * 用 COSTRICT_TOKEN 或 auth.json 的 access_token 调 GET /api/sessions/current 取 data.token。
 *
 * 5. 无论走哪条路，最后补齐 `.cospowers/.gitignore`（保留用户规则并补充特性忽略项），不修改项目根的忽略文件：
 *    同步来的 rules/、templates/ 与配置、运行时状态、日志及忽略文件自身不入库。
 *
 * 失败处理：网络 / git / 解析错误一律回退（见 4）并 exit 0；只有补缺失文件本身失败才非零退出。
 * 输出协议：整个 hook 最多向 stdout 输出一个 JSON 对象（Codex 会整体解析 stdout）。
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import {
  KEEP_LOCAL_FILES, MANIFEST_VERSION, SYNC_DIRS, hashManaged, hashTree, planFiles, planHasChanges, readManifest, removeWithEmptyParents, writeManifest,
} from './sync-lib.mjs';

const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const LOCAL_ONLY = process.argv.includes('--local-only');
const cospowersDir = join(projectDir, '.cospowers');
const pluginRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const SHARE_DIR = join(homedir(), '.costrict', 'share');
const DEFAULT_TOKEN_PATH = join(SHARE_DIR, 'ipd.token');
const AUTH_JSON_PATH = join(SHARE_DIR, 'auth.json');

const API_URL = 'http://ipd.sangfor.com/api/ipd/cospowers_template/get_template';
const SESSION_API_URL = 'http://ipd.sangfor.com/api/sessions/current';

// hook 必须在宿主的超时预算内结束：curl 5 s、ls-remote 10 s、clone 30 s；不让 git 停在凭据提示上
const CURL_MAX_TIME = '5';
const LS_REMOTE_TIMEOUT_MS = 10000;
const CLONE_TIMEOUT_MS = 30000;
const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0' };

const log = (msg) => process.stderr.write(`[cospowers] ${msg}\n`);

/**
 * 登录凭据问题：与网络不可达区分，单独给出用户可行动的提示。
 * reason='credentials'（默认）：凭据缺失/失效，换新无法完成，需用户重新登录。
 * reason='rejected'：换新已成功但新 token 仍被对端拒绝，属接口开通/权限问题，提示与处置都不同。
 */
class AuthError extends Error {
  constructor(message, reason = 'credentials') {
    super(message);
    this.reason = reason;
  }
}

/**
 * 上游接口问题（已连通但对端返回异常）：HTTP 4xx/5xx、响应非法 JSON、缺 repo_url。
 * 与「网络不可达」区分，避免把服务端错误误导成连通性故障，让用户查错方向。
 */
class UpstreamError extends Error {
  constructor(message, httpCode) {
    super(message);
    this.httpCode = httpCode;
  }
}

/**
 * 默认流程配置（原 ensure-stage-config.mjs 中的 DEFAULT_CONFIG）
 */
const DEFAULT_CONFIG = {
  version: '1.0',
  kind: 'cospowers-stage-config',
  autorun: false,
  default: 'incremental',
  sops: [
    {
      id: 'full-workflow',
      name: '全量流程',
      stages: [
        'system-requirements',
        'overall-design',
        'module-design',
        'task-decompose',
        'tdd-init',
        'tdd-coding'
      ],
    },
    {
      id: 'design',
      name: '总设阶段',
      stages: [
        'system-requirements',
        'overall-design',
      ],
    },
    {
      id: 'module-development',
      name: '模块开发（承接总设）',
      stages: [
        'module-design',
        'task-decompose',
        'tdd-init',
        'tdd-coding'
      ],
    },
    {
      id: 'incremental',
      name: '增量开发',
      stages: [
        'system-requirements',
        'module-design',
        'task-decompose',
        'tdd-init',
        'tdd-coding'
      ],
    },
    {
      id: 'draft-incremental',
      name: '方案初稿增量开发',
      stages: [
        'draft-solution',
        'system-requirements',
        'module-design',
        'task-decompose',
        'tdd-init',
        'tdd-coding'
      ],
    },
    {
      id: 'micro',
      name: '小微需求',
      stages: [
        'micro-design',
        'task-decompose',
        'tdd-init',
        'tdd-coding'
      ],
    },
    {
      id: 'micro-slim',
      name: '小微需求（轻量编码）',
      stages: [
        'micro-design',
        'task-decompose',
        'tdd-slim'
      ],
    },
    {
      id: 'micro-sysreq',
      name: '小微需求（系统需求上游）',
      stages: [
        'system-requirements',
        'micro-design',
        'task-decompose',
        'tdd-init',
        'tdd-coding'
      ],
    },
    {
      id: 'fixbug',
      name: '修复TD',
      stages: [
        'bug-triage',
        'bug-investigate',
        'bug-fix',
        'bug-closure'
      ],
    },
    {
      id: 'feature-development',
      name: '特性开发',
      stages: [
        'system-requirements',
        'feature-design',
        'task-decompose',
        'tdd-init',
        'tdd-coding'
      ],
    },
  ],
  stages: {
    'draft-solution': {
      name: '方案初稿',
      entrySkill: 'cos-draft-solution'
    },
    'system-requirements': {
      name: '系统需求',
      entrySkill: 'cos-system-requirement'
    },
    'overall-design': {
      name: '总体设计',
      entrySkill: 'cos-overall-design'
    },
    'module-design': {
      name: '概要设计',
      entrySkill: 'cos-module-design'
    },
    'feature-design': {
      name: '特性设计',
      entrySkill: 'cos-feature-design'
    },
    'micro-design': {
      name: '微型设计',
      entrySkill: 'cos-micro-design'
    },
    'task-decompose': {
      name: '计划阶段',
      entrySkill: 'cos-task-decompose'
    },
    'tdd-init': {
      name: '编码初始化',
      entrySkill: 'cos-tdd-init'
    },
    'tdd-coding': {
      name: '编码阶段',
      entrySkill: 'cos-tdd-development'
    },
    'tdd-slim': {
      name: '轻量编码',
      entrySkill: 'cos-tdd-slim'
    },
    'req-clarify': {
      name: '需求澄清',
      entrySkill: 'grilling',
    },
    'bug-triage': {
      name: 'TD获取与知识预检',
      entrySkill: 'cos-bug-triage',
    },
    'bug-investigate': {
      name: 'TD根因调查',
      entrySkill: 'cos-bug-investigate',
    },
    'bug-fix': {
      name: 'TD修复与验证',
      entrySkill: 'cos-bug-fix',
    },
    'bug-closure': {
      name: 'TD闭环总结',
      entrySkill: 'cos-bug-closure',
    }
  },
};

/**
 * 默认运行配置（原 ensure-stage-config.mjs 中的 DEFAULT_COSPOWERS_CONFIG）
 */
const DEFAULT_COSPOWERS_CONFIG = {
  version: '1.0',
  kind: 'cospowers-config',
  kb: {
    skill: 'cosknow:kb-search',
    localPath: '.cosknow/repos',
  },
  knowledgeArchive: {
    skill: 'cospowers-master:daedalus-knowledge',
    url: null,
    apiKey: null,
  },
  env: {
    GITLAB_TOKEN: '',
    GITLAB_TOKEN_PATH: '',
  },
};

const DEFAULT_JSON = {
  'stage-config.json': DEFAULT_CONFIG,
  'cospowers.config.json': DEFAULT_COSPOWERS_CONFIG,
};

/**
 * 仅在 .cospowers 内生成忽略文件；路径以该目录为基准，保持原来的选择性忽略范围。
 * 用户可以自由改写，保留已有用户规则，仅补充缺失的特性忽略项。
 */
const GITIGNORE_MARK = '# >>> cospowers >>>';
const GITIGNORE_BLOCK = `${GITIGNORE_MARK}
# 由 cospowers 自动生成，可按项目需要修改。csc 的 Glob/Grep 会跳过被忽略的文件，规则与模板只能按显式路径 Read。
/.gitignore
# 每次会话从模板仓库同步、可重生成
/rules/
/templates/
/stage-config.json
/cospowers.config.json
/.ipd-sync/
# 运行时状态与日志
/stage-state.json
/logs/
/docs/6-tdd-loop/output/
# <<< cospowers <<<
`;

/** 保留项目根忽略文件，在产物根内补齐运行资源的忽略规则。 */
function ensureCospowersGitignore() {
  if (!existsSync(cospowersDir)) return;
  const rules = ['/.active-feature', '/docs/6-tdd-slim/output/', '/*/stage-state.json', '/*/docs/6-tdd-loop/output/', '/*/docs/6-tdd-slim/output/'];
  const file = join(cospowersDir, '.gitignore');
  const existing = existsSync(file) ? readFileSync(file, 'utf8') : GITIGNORE_BLOCK;
  const missing = rules.filter((rule) => !existing.split(/\r?\n/).includes(rule));
  const updated = missing.length ? `${existing}${existing && !existing.endsWith('\n') ? '\n' : ''}${missing.join('\n')}\n` : existing;
  if (!existsSync(file) || updated !== existing) writeFileSync(file, updated, 'utf8');
}

function main() {
  const manifest = readManifest(cospowersDir);
  // 整个 hook 只向 stdout 输出一个 JSON：各处把要展示的行收集回来，最后统一 emit 一次。
  const messages = [];
  if (LOCAL_ONLY) {
    if (!manifest) messages.push(...syncFromLocal());
    emit(messages);
    return;
  }
  let upstream;
  try {
    upstream = resolveIpd(manifest);
  } catch (err) {
    if (err instanceof AuthError) {
      log(`IPD 模板同步失败（凭据问题：${err.reason}）：${errorText(err)}`);
      if (err.reason === 'rejected') {
        // 换新已成功、凭据链是通的，只是新 token 仍被对端拒绝：属接口开通/权限问题。
        // 与其它失败分支一致：从没同步过的项目落插件自带副本兜底，保证功能可用。
        const tip = [
          '[cospowers] IPD 模板同步失败：登录凭据可正常刷新，但 IPD 接口仍拒绝该 Token。',
          '这通常是模板服务未对当前账号开通或权限不足，请联系 IPD 侧确认后，退出并重新进入 CSC。',
        ];
        // 从没同步过时本地没有 .cospowers，落插件副本兜底，并明确告知避免用户以为只是提示噪音。
        if (!manifest) {
          messages.push(...syncFromLocal());
          tip.push('当前项目尚未初始化 .cospowers，本次已回退到插件自带副本，功能可用。');
        }
        const userMessage = tip.join('\n');
        messages.push(userMessage);
        emit(messages, { userMessage });
        return;
      }
      // 凭据缺失/失效且无法换新：给出可自助的提示，否则用户只看到「静默回退」不知所措。
      // 提示须自带诊断信息与可执行路径：这条消息是用户/开发唯一的可见线索。
      const tip = [
        `[cospowers] IPD 模板同步失败：登录凭据已失效且无法自动刷新（${errorText(err)}）。`,
        '请在终端执行 `csc auth login` 重新登录，然后退出并重新进入 CSC（重进会自动重新拉取）。',
        `若仍失败，可运行 \`node "${join(pluginRoot, 'tests', 'verify-ipd-token.mjs')}" --test\` 自查当前 token 与接口连通性。`,
      ].join('\n');
      messages.push(tip);
      if (!manifest) messages.push(...syncFromLocal());
      emit(messages, { userMessage: tip });
      return;
    }
    if (err instanceof UpstreamError) {
      // 接口已连通但返回异常：不是网络问题，措辞必须区分，避免用户去排查连通性。
      // 经 systemMessage 让用户在会话界面看到（stderr 默认不可见），便于截图给开发。
      const where = manifest ? '本次未改动本地 .cospowers' : '本次已回退到插件自带副本';
      log(`IPD 接口返回异常（HTTP ${err.httpCode || '?'}），${where}：${errorText(err)}`);
      if (!manifest) messages.push(...syncFromLocal());
      const tip = `[cospowers] IPD 模板同步失败：接口返回异常（HTTP ${err.httpCode || '?'}），${where}。原因：${errorText(err)}。可能为服务端故障或账号无模板访问权限；若持续出现，请把本提示反馈给开发排查。`;
      messages.push(tip);
      emit(messages, { userMessage: tip });
      return;
    }
    if (manifest) {
      log(`IPD 模板仓库不可达，保持本地 .cospowers 不变：${errorText(err)}`);
      return;
    }
    log(`同步 IPD 模板失败，回退到本地插件资源：${errorText(err)}`);
    emit(syncFromLocal());
    return;
  }
  if (upstream.unchanged) return;
  try {
    messages.push(...applyUpstream(upstream, manifest));
  } finally {
    upstream.cleanup();
  }
  emit(messages);
}

/**
 * 清单里登记的受管文件本地一个不缺、内容也和上次同步时一致（缺了要补回来，被改过要冲回上游版本）。
 * 只查存在不比内容的话，远端没有新 commit 时本地改过的 stage-config.json 会一直留着，用户重启 csc 期望的是它被上游覆盖。
 */
const intact = (manifest) => {
  const local = hashManaged(cospowersDir);
  return Object.entries(manifest.files).every(([p, hash]) => local[p] === hash);
};

/**
 * 调 get_template 拿 { repoUrl, branch }。返回 { repoUrl, branch, httpCode }：
 * httpCode === '401' 由调用方决定是否换新重试；其余异常一律抛 UpstreamError（对端已连通，属接口/内容问题）。
 */
function fetchTemplateConfig(token) {
  const { body, httpCode } = curl(['-X', 'GET', '-H', `token: ${token}`, API_URL]);
  if (httpCode === '401') return { httpCode, body };
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = undefined;
  }
  if (httpCode && httpCode !== '200') throw new UpstreamError(`get_template 返回 HTTP ${httpCode}：${summarizeResponse(parsed, body)}`, httpCode);
  if (parsed === undefined) throw new UpstreamError(`get_template 响应不是合法 JSON（HTTP ${httpCode || '200'}）：${body.slice(0, 200) || '(空响应)'}`, httpCode);
  const { repoUrl, branch } = extractRepoInfo(parsed);
  if (!repoUrl) throw new UpstreamError(`get_template 未返回 repo_url（HTTP ${httpCode || '200'}）：${summarizeResponse(parsed, body)}`, httpCode);
  return { repoUrl, branch, httpCode: httpCode || '200' };
}

/**
 * IPD 路径：token → get_template → ls-remote 比对 → 需要时浅 clone 到临时目录。失败抛异常，由 main 决定回退。
 * 缓存 token 失效（401）时用 access_token 换新并重试一次；换新成功写回缓存文件，下次启动直接命中。
 */
function resolveIpd(manifest) {
  const { token, path } = getIpdToken();
  let cfg = fetchTemplateConfig(token);
  if (cfg.httpCode === '401') {
    const fresh = fetchIpdTokenFromSession();
    writeTokenCache(path, fresh, token);
    log('IPD 缓存 token 已失效，已用 CoStrict 凭据换新并重试。');
    cfg = fetchTemplateConfig(fresh);
    if (cfg.httpCode === '401') throw new AuthError('换新后的 IPD Token 仍被拒绝（401）', 'rejected');
  }
  const { repoUrl, branch } = cfg;

  const head = lsRemoteHead(repoUrl, branch);
  const same = manifest && manifest.commit === head && manifest.repoUrl === repoUrl && (manifest.branch || null) === (branch || null);
  if (same && intact(manifest)) return { unchanged: true };

  const tmp = mkdtempSync(join(tmpdir(), 'cospowers-ipd-'));
  const dir = join(tmp, 'repo');
  try {
    const args = ['clone', '--depth', '1', '--quiet'];
    if (branch) args.push('--branch', branch);
    args.push('--', repoUrl, dir);
    execFileSync('git', args, { stdio: 'pipe', windowsHide: true, env: GIT_ENV, timeout: CLONE_TIMEOUT_MS });
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8', stdio: 'pipe', windowsHide: true, env: GIT_ENV }).trim();
    const files = hashManaged(dir);
    if (!Object.keys(files).some((p) => SYNC_DIRS.some((d) => p.startsWith(`${d}/`)))) {
      // 仓库克隆成功但内容不合规：属上游内容问题，不是网络不可达，提示需区分。
      throw new UpstreamError(`模板仓库 ${repoUrl}@${branch || '默认分支'} 里没有 rules/ 或 templates/ 文件`);
    }
    return { dir, files, commit, repoUrl, branch: branch || null, cleanup: () => rmSync(tmp, { recursive: true, force: true }) };
  } catch (err) {
    rmSync(tmp, { recursive: true, force: true });
    throw err;
  }
}

function lsRemoteHead(repoUrl, branch) {
  const ref = branch ? `refs/heads/${branch}` : 'HEAD';
  const out = execFileSync('git', ['ls-remote', '--', repoUrl, ref], {
    encoding: 'utf8', stdio: 'pipe', windowsHide: true, env: GIT_ENV, timeout: LS_REMOTE_TIMEOUT_MS,
  });
  const line = out.split('\n').find((l) => l.trim());
  if (!line) throw new Error(`ls-remote 未找到 ${ref}：${repoUrl}`);
  return line.split(/\s+/)[0];
}

const HTTP_CODE_MARK = '\n__HTTP_CODE__';

/**
 * 执行 curl，返回 { body, httpCode }。刻意不用 -f：HTTP ≥ 400 时不抛异常，
 * 这样调用方才能从状态码区分「401 认证失败」（可用 access_token 换新重试）
 * 与「网络/传输失败」（curl 非零退出或 httpCode 000，直接回退）。
 * 连接类错误仍会由 execFileSync 抛异常（调用方按不可达处理）。
 */
function curl(args) {
  const raw = execFileSync('curl', ['-sS', '--max-time', CURL_MAX_TIME, '-w', `${HTTP_CODE_MARK}%{http_code}`, ...args], { encoding: 'utf8', windowsHide: true, stdio: 'pipe' });
  const i = raw.lastIndexOf(HTTP_CODE_MARK);
  if (i < 0) return { body: raw, httpCode: '' };
  return { body: raw.slice(0, i), httpCode: raw.slice(i + HTTP_CODE_MARK.length).trim() };
}

/**
 * 把上游应用到 .cospowers：逐文件写入/删除，最后写清单。
 * 返回给用户的提示行（不自行输出）：调用方汇总后统一 emit，保证整 hook 只有一个 JSON。
 */
function applyUpstream(upstream, manifest) {
  const firstInit = !existsSync(cospowersDir);
  const local = hashManaged(cospowersDir);
  const plan = planFiles({ upstream: upstream.files, local, base: manifest ? manifest.files : null, keepLocal: KEEP_LOCAL_FILES });
  for (const path of [...plan.write, ...plan.overwrite]) {
    const dst = join(cospowersDir, path);
    mkdirSync(dirname(dst), { recursive: true });
    writeFileSync(dst, readFileSync(join(upstream.dir, path)));
  }
  for (const path of plan.remove) removeWithEmptyParents(join(cospowersDir, path), cospowersDir);
  // kept 的文件（如 cospowers.config.json）本地已存在则以本地为准，清单里记本地哈希，避免被误判成上游版本。
  const files = { ...upstream.files };
  for (const path of plan.kept) files[path] = local[path];
  writeManifest(cospowersDir, {
    version: MANIFEST_VERSION, repoUrl: upstream.repoUrl, branch: upstream.branch, commit: upstream.commit,
    syncedAt: new Date().toISOString(), files,
  });
  if (!planHasChanges(plan)) return [];
  if (firstInit) {
    return [`[cospowers] 已从模板仓库初始化 .cospowers（${upstream.repoUrl}@${upstream.branch || '默认分支'}）。之后每次会话启动都会跟随模板仓库更新：上游有的文件以上游为准（cospowers.config.json 本地已有则以本地为准）。`];
  }
  return [`[cospowers] .cospowers 已同步到 ${upstream.repoUrl}@${upstream.branch || '默认分支'} ${upstream.commit.slice(0, 7)}：更新 ${plan.overwrite.length}、新增 ${plan.write.length}、删除 ${plan.remove.length}。`];
}

/**
 * 本地回退（IPD 拿不到且从没拉过 IPD）：rules/、templates/ 下缺失的文件从插件复制，两份 JSON 缺失时写默认；
 * 只补缺失、绝不覆盖。补缺失失败时抛异常，由顶层以非零退出。
 * 返回给用户的提示行（不自行输出）：调用方汇总后统一 emit，保证整 hook 只有一个 JSON。
 */
function syncFromLocal() {
  const messages = [];
  const seed = hashTree(pluginRoot);
  const local = hashTree(cospowersDir);
  const dirsMissing = SYNC_DIRS.filter((d) => !existsSync(join(cospowersDir, d)));
  const missing = Object.keys(seed).filter((p) => !(p in local));
  for (const path of missing) {
    const dst = join(cospowersDir, path);
    mkdirSync(dirname(dst), { recursive: true });
    writeFileSync(dst, readFileSync(join(pluginRoot, path)));
  }
  for (const d of dirsMissing) {
    messages.push(`[cospowers] 检测到项目缺少${d === 'rules' ? '规则' : '模板'}目录，已从插件复制初始副本到 .cospowers/${d}。`);
  }
  if (missing.length && !dirsMissing.length) messages.push(`[cospowers] 已从插件补齐 ${missing.length} 个缺失的规则/模板文件。`);
  for (const name of Object.keys(DEFAULT_JSON)) {
    const path = join(cospowersDir, name);
    if (existsSync(path)) continue;
    mkdirSync(cospowersDir, { recursive: true });
    writeFileSync(path, `${JSON.stringify(DEFAULT_JSON[name], null, 2)}\n`, 'utf8');
    messages.push(`[cospowers] 已自动初始化缺失的项目配置：.cospowers/${name}。现有配置未被覆盖。`);
  }
  return messages;
}

/**
 * 输出 hook 结果。additionalContext 进模型上下文；userMessage 走顶层 systemMessage，
 * 是直接呈现给用户的通道——仅在需要用户行动时传，正常同步成功不传（不打扰）。
 * 没有任何内容可输出时完全不写 stdout（保持与原行为一致，避免输出空 JSON）。
 */
function emit(lines, { userMessage } = {}) {
  if (!lines.length && !userMessage) return;
  const out = { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: lines.join('\n') } };
  if (userMessage) out.systemMessage = userMessage;
  process.stdout.write(`${JSON.stringify(out)}\n`);
}

// ---------- IPD Token ----------

/** 读取 token 文件内容；内容为空视为不可用。 */
function readTokenSource(path) {
  const t = readFileSync(path, 'utf8').trim();
  if (!t) return null;
  return { token: t, path };
}

/**
 * 获取 IPD Token：1) IPD_TOKEN_PATH 指定的 token 文件；2) ~/.costrict/share/ipd.token；
 * 3) 通过 CoStrict 会话接口动态获取。都失败则抛异常。
 * 返回 { token, path }：path 为该 token 的来源文件，供 401 换新后写回（动态获取时为 null，不落盘）。
 */
function getIpdToken() {
  const explicitTokenPath = process.env.IPD_TOKEN_PATH;
  if (explicitTokenPath && existsSync(explicitTokenPath)) {
    const got = readTokenSource(explicitTokenPath);
    if (got) return got;
  }
  if (existsSync(DEFAULT_TOKEN_PATH)) {
    const got = readTokenSource(DEFAULT_TOKEN_PATH);
    if (got) return got;
  }
  return { token: fetchIpdTokenFromSession(), path: null };
}

/**
 * 换新成功后把 IPD Token 写回其来源文件，下次会话直接命中，避免重复 401 → 换新。
 * 临时文件 + rename 原子替换，避免宿主并发读取到半截内容。仅裸 token（无换行），与既有形态一致。
 * 写回前比对内容：仅当文件里仍是那个「刚被判定失效的旧 token」时才覆盖。若内容已变（宿主刷新过）
 * 则放弃写回，避免覆盖更新的凭据——比 mtime 比对更可靠，不受文件系统时间戳粒度影响。
 * path 为 null（token 来自会话接口，原本无缓存文件）或写入失败时静默跳过，不影响本次同步。
 */
function writeTokenCache(path, token, staleToken) {
  if (!path) return;
  try {
    if (readFileSync(path, 'utf8').trim() !== staleToken) {
      log('IPD Token 缓存已被其他进程更新，跳过写回以免覆盖。');
      return;
    }
  } catch { /* 文件已不存在等情况：照常写回 */ }
  try {
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, token, { encoding: 'utf8' });
    renameSync(tmp, path);
  } catch (err) {
    log(`写回 IPD Token 缓存失败（不影响本次同步）：${errorText(err)}`);
  }
}

/**
 * CoStrict Access Token（COSTRICT_TOKEN 或 auth.json 的 access_token）→ GET /api/sessions/current → data.token。
 */
function fetchIpdTokenFromSession() {
  let accessToken = process.env.COSTRICT_TOKEN || '';
  if (!accessToken) {
    if (!existsSync(AUTH_JSON_PATH)) {
      throw new AuthError(`未找到 CoStrict 凭据：${AUTH_JSON_PATH} 不存在，且未设置 COSTRICT_TOKEN`);
    }
    let auth;
    try {
      auth = JSON.parse(readFileSync(AUTH_JSON_PATH, 'utf8'));
    } catch (err) {
      throw new AuthError(`读取 CoStrict 凭据失败：${AUTH_JSON_PATH}（${errorText(err)}）`);
    }
    accessToken = auth && typeof auth === 'object' ? auth.access_token || '' : '';
  }
  if (!accessToken) {
    throw new AuthError(`未获取到 CoStrict Access Token：${AUTH_JSON_PATH} 中缺少 access_token 且未设置 COSTRICT_TOKEN`);
  }
  const raw = execFileSync(
    'curl',
    ['-sS', '--max-time', CURL_MAX_TIME, '-X', 'GET', '-H', `Authorization: Bearer ${accessToken}`, '-H', 'Accept: application/json', SESSION_API_URL],
    { encoding: 'utf8', windowsHide: true, stdio: 'pipe' }
  );
  if (!raw.trim()) throw new Error(`会话接口 ${SESSION_API_URL} 返回空响应（不在内网 / VPN 未连？）`);
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    // 已连通但拿到非 JSON（如网关错误页）：属上游异常，不是凭据问题，避免误导用户去重新登录。
    throw new UpstreamError(`会话接口返回不是合法 JSON：${raw.slice(0, 200)}`);
  }
  const data = payload && typeof payload === 'object' ? payload.data : undefined;
  const ipdToken = data && typeof data === 'object' ? data.token : undefined;
  if (!ipdToken) throw new AuthError(`会话接口未返回 IPD Token（data.token），Access Token 可能已失效：${summarizeResponse(payload, raw)}`);
  return ipdToken;
}

/**
 * 把接口响应提炼成一行可读摘要（错误码 + message）。
 * 必须用已解析的 payload 取值：原始体里的 \uXXXX 只有经 JSON.parse 才会还原成中文，直接贴原文用户看到的是乱码。
 * 字段名或结构变化导致取不到时，回退到截断的原始文本，保证任何 body 形态都有信息可展示。
 */
function summarizeResponse(payload, raw) {
  if (payload && typeof payload === 'object') {
    const code = payload.error_code ?? payload.code;
    const msg = payload.message ?? payload.msg ?? payload.error;
    const parts = [code !== undefined && code !== null ? `错误码 ${code}` : '', typeof msg === 'string' ? msg : ''].filter(Boolean);
    if (parts.length) return parts.join('：');
  }
  return raw.slice(0, 200);
}

/** 从接口响应中提取 repo_url 与 branch，兼容常见字段结构。 */
function extractRepoInfo(payload) {
  if (!payload || typeof payload !== 'object') return { repoUrl: undefined, branch: undefined };
  const data = payload.data && typeof payload.data === 'object' ? payload.data : payload;
  const repoUrl = data.repo_url || data.repoUrl || payload.repo_url || payload.repoUrl;
  const branch = data.branch || payload.branch;
  return { repoUrl, branch };
}

/** 一行错误摘要：execFileSync 的 message 已含命令行，再补 stderr 首行（若 message 里没有）。 */
function errorText(err) {
  const reason = (err && err.message ? err.message : String(err)).split('\n')[0];
  const stderr = err && err.stderr ? String(err.stderr).trim().split('\n')[0] : '';
  return stderr && !reason.includes(stderr) ? `${reason}（${stderr}）` : reason;
}

try {
  main();
  ensureCospowersGitignore();
} catch (err) {
  // 补缺失失败或同步途中本地写失败：输出错误并以非零退出码退出，确保可被调用方感知。
  // 作为 SessionStart hook 运行时，失败会被记录但通常不阻断 csc 启动；
  // 作为主控提示词中的手动补齐脚本运行时，非零退出码与 stderr 输出可被主控捕获。
  log(`初始化 .cospowers 失败：${errorText(err)}`);
  process.exit(1);
}

process.exit(0);
