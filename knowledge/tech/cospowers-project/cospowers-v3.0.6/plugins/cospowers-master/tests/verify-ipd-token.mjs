#!/usr/bin/env node

/**
 * 本地验证脚本：复制自 hooks/sync-template.mjs 的 IPD Token 获取 + 模板仓库拉取逻辑。
 *
 * 用途：在本地验证 getIpdToken() 的三级获取链路与后续拉取仓库链路是否成功，
 * 避免每次都要跑完整 hook。.mjs 版本无需任何 TS 配置，Node 直接运行。
 *
 * 获取优先级（与 sync-template.mjs 完全一致）：
 *   1. 环境变量 IPD_TOKEN_PATH 指定的 token 文件（存在且非空）；
 *   2. 默认 token 文件 ~/.costrict/share/ipd.token（存在且非空）；
 *   3. 通过 CoStrict 会话接口动态获取（COSTRICT_TOKEN 或 auth.json 的 access_token
 *      → GET http://ipd.sangfor.com/api/sessions/current → data.token）。
 *
 * 用法：
 *   node plugins/cospowers-master/tests/verify-ipd-token.mjs
 *   node plugins/cospowers-master/tests/verify-ipd-token.mjs --test            # 额外调用 get_template 验证 token 可用性
 *   node plugins/cospowers-master/tests/verify-ipd-token.mjs --clone <dir>     # 完整验证拉取链路：get_template → git clone → 移除 .git（缺省目录为脚本所在目录）
 *   node plugins/cospowers-master/tests/verify-ipd-token.mjs --verbose         # 打印每步的命中路径
 *   node plugins/cospowers-master/tests/verify-ipd-token.mjs > token.txt       # stdout 输出裸 token 便于管道复用
 */

import { execFileSync } from 'child_process';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const SHARE_DIR = join(homedir(), '.costrict', 'share');
const DEFAULT_TOKEN_PATH = join(SHARE_DIR, 'ipd.token');
const AUTH_JSON_PATH = join(SHARE_DIR, 'auth.json');

const API_URL = 'http://ipd.sangfor.com/api/ipd/cospowers_template/get_template';
const SESSION_API_URL = 'http://ipd.sangfor.com/api/sessions/current';

const VERBOSE = process.argv.includes('--verbose');
const DO_TEST = process.argv.includes('--test');
const CLONE_IDX = process.argv.indexOf('--clone');
const CLONE_TARGET = CLONE_IDX >= 0 ? process.argv[CLONE_IDX + 1] : undefined;

// 脚本所在目录，缺省 clone 目标放在这里，便于直接检查拉取结果
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));

function log(msg) {
  // 信息输出走 stderr，stdout 只输出最终 token（便于 shell 管道取用）
  process.stderr.write(`[verify-ipd-token] ${msg}\n`);
}

/**
 * 执行 curl 并同时捕获响应体与 HTTP 状态码。
 * 原 sync-template.mjs 直接用 -sS 拿 stdout；这里额外用 -w 追加 http_code，
 * 以便在接口异常（如 502 空响应）时给出可读的失败原因。
 * @returns {{ body: string, httpCode: string }}
 */
function runCurl(args) {
  const marker = '\n__HTTP_CODE__';
  const raw = execFileSync(
    'curl',
    ['-sS', '-w', marker + '%{http_code}', ...args],
    { encoding: 'utf8', windowsHide: true }
  );
  const idx = raw.lastIndexOf(marker);
  const httpCode = idx >= 0 ? raw.slice(idx + marker.length).trim() : 'unknown';
  const body = idx >= 0 ? raw.slice(0, idx) : raw;
  return { body, httpCode };
}

/**
 * 获取 IPD Token，按以下优先级：
 * 1. 环境变量 IPD_TOKEN_PATH 指定的 token 文件（存在且非空）；
 * 2. 默认 token 文件 ~/.costrict/share/ipd.token（存在且非空）；
 * 3. 通过 CoStrict 会话接口动态获取（见 fetchIpdTokenFromSession）。
 * 所有路径均失败时抛出异常。
 * @returns {string} IPD Token
 */
function getIpdToken() {
  // 1. 显式指定的 token 文件
  const explicitTokenPath = process.env.IPD_TOKEN_PATH;
  if (explicitTokenPath && existsSync(explicitTokenPath)) {
    const t = readFileSync(explicitTokenPath, 'utf8').trim();
    if (t) {
      if (VERBOSE) {
        log(`[1/3] 命中 IPD_TOKEN_PATH 指定的 token 文件：${explicitTokenPath}`);
      }
      return t;
    }
    if (VERBOSE) {
      log(`[1/3] IPD_TOKEN_PATH 指定的文件存在但内容为空，跳过：${explicitTokenPath}`);
    }
  } else if (VERBOSE) {
    log(`[1/3] 未设置 IPD_TOKEN_PATH 或文件不存在（${explicitTokenPath ?? '(未设置)'}），跳过`);
  }

  // 2. 默认 token 文件 ~/.costrict/share/ipd.token
  if (existsSync(DEFAULT_TOKEN_PATH)) {
    const t = readFileSync(DEFAULT_TOKEN_PATH, 'utf8').trim();
    if (t) {
      if (VERBOSE) {
        log(`[2/3] 命中默认 token 文件：${DEFAULT_TOKEN_PATH}`);
      }
      return t;
    }
    if (VERBOSE) {
      log(`[2/3] 默认 token 文件存在但内容为空，跳过：${DEFAULT_TOKEN_PATH}`);
    }
  } else if (VERBOSE) {
    log(`[2/3] 默认 token 文件不存在：${DEFAULT_TOKEN_PATH}，跳过`);
  }

  // 3. 通过会话接口动态获取
  if (VERBOSE) {
    log('[3/3] 尝试通过 CoStrict 会话接口动态获取');
  }
  return fetchIpdTokenFromSession();
}

/**
 * 通过 CoStrict 会话接口动态获取 IPD Token（token 文件缺失时）：
 * - CoStrict Access Token：优先环境变量 COSTRICT_TOKEN，其次读取
 *   ~/.costrict/share/auth.json 的 access_token；
 *   - 调用 GET http://ipd.sangfor.com/api/sessions/current，从响应
 *     data.token 提取 IPD Token。
 * @returns {string} IPD Token
 */
function fetchIpdTokenFromSession() {
  // 1. 获取 CoStrict Access Token：优先环境变量，其次 auth.json
  let accessToken = process.env.COSTRICT_TOKEN || '';
  if (accessToken) {
    if (VERBOSE) {
      log('  - 使用环境变量 COSTRICT_TOKEN 作为 CoStrict Access Token');
    }
  } else {
    if (!existsSync(AUTH_JSON_PATH)) {
      throw new Error(`未找到 CoStrict 凭据：${AUTH_JSON_PATH} 不存在，且未设置 COSTRICT_TOKEN`);
    }
    if (VERBOSE) {
      log(`  - 从凭据文件读取 access_token：${AUTH_JSON_PATH}`);
    }
    let auth = null;
    try {
      auth = JSON.parse(readFileSync(AUTH_JSON_PATH, 'utf8'));
    } catch (err) {
      throw new Error(`读取 CoStrict 凭据失败：${AUTH_JSON_PATH}（${err instanceof Error ? err.message : String(err)}）`);
    }
    accessToken = auth && typeof auth === 'object' ? auth.access_token || '' : '';
  }
  if (!accessToken) {
    throw new Error(`未获取到 CoStrict Access Token：${AUTH_JSON_PATH} 中缺少 access_token 且未设置 COSTRICT_TOKEN`);
  }

  // 2. 调用会话接口获取响应，提取 IPD Token
  if (VERBOSE) {
    log(`  - 调用会话接口：GET ${SESSION_API_URL}`);
  }
  const { body, httpCode } = runCurl(['-X', 'GET', '-H', `Authorization: Bearer ${accessToken}`, '-H', 'Accept: application/json', SESSION_API_URL]);
  if (VERBOSE) {
    log(`  - 会话接口 HTTP 状态码：${httpCode}`);
  }

  // 3. JSON 路径：顶层 data → data.token 即为 IPD Token
  let payload;
  try {
    payload = JSON.parse(body);
  } catch (err) {
    throw new Error(`会话接口响应不是合法 JSON（HTTP ${httpCode}）：${body.slice(0, 300) || '(空响应，服务端可能不可用，请确认内网/VPN 连通性)'}`);
  }
  const data = payload && typeof payload === 'object' ? payload.data : undefined;
  const ipdToken = data && typeof data === 'object' ? data.token : undefined;
  if (!ipdToken) {
    // 取解析后的错误码与 message：原始体里的 \uXXXX 只有经 JSON.parse 才会还原成中文，直接贴原文是乱码。
    // 字段变了取不到时回退截断原文，保证任何 body 形态都有信息。
    const code = payload && typeof payload === 'object' ? (payload.error_code ?? payload.code) : undefined;
    const msg = payload && typeof payload === 'object' ? (payload.message ?? payload.msg ?? payload.error) : undefined;
    const detail = [code !== undefined && code !== null ? `错误码 ${code}` : '', typeof msg === 'string' ? msg : ''].filter(Boolean).join('：') || body.slice(0, 300);
    throw new Error(`会话接口未返回 IPD Token（data.token）：HTTP ${httpCode}，${detail}`);
  }
  return ipdToken;
}

/**
 * 调用 get_template 接口获取模板仓库信息（与 sync-template.mjs 的 HTTP 请求等价）：
 *   curl -X GET 'http://ipd.sangfor.com/api/ipd/cospowers_template/get_template' -H 'token: <token>'
 * @returns {{ repoUrl: string, branch?: string }} 未返回 repo_url 时抛出异常
 */
function fetchRepoInfo(token) {
  if (VERBOSE) {
    log(`调用 get_template 接口：GET ${API_URL}`);
  }
  const { body, httpCode } = runCurl(['-X', 'GET', '-H', `token: ${token}`, API_URL]);
  log(`  - get_template HTTP 状态码：${httpCode}`);

  if (httpCode === '401') {
    // 带上响应体，便于上层 isUnauthorized 与错误提示展示对端原因
    throw new Error(`get_template HTTP 401（token 失效）：${body.slice(0, 300)}`);
  }
  if (httpCode && httpCode !== '200') {
    throw new Error(`get_template HTTP ${httpCode}：${body.slice(0, 300) || '(空响应)'}`);
  }

  let payload;
  try {
    payload = JSON.parse(body);
  } catch (err) {
    throw new Error(`get_template 响应不是合法 JSON（HTTP ${httpCode}）：${body.slice(0, 300) || '(空响应)'}`);
  }
  const data = payload && typeof payload === 'object' && payload.data ? payload.data : payload;
  const repoUrl = data.repo_url || data.repoUrl || payload.repo_url || payload.repoUrl;
  const branch = data.branch || payload.branch;
  if (!repoUrl) {
    throw new Error(`get_template 未返回 repo_url（HTTP ${httpCode}）：${body.slice(0, 300)}`);
  }
  return { repoUrl, branch };
}

/**
 * 与 sync-template.mjs 对齐：get_template 收到 401 时，用 CoStrict 凭据经会话接口换新 IPD Token，
 * 并重试一次。返回 { repoUrl, branch, token, refreshed }。
 * 非 401 的失败（网络、5xx、非法 JSON 等）不触发换新，直接抛出——避免把连通性问题误判成凭据问题。
 */
function fetchRepoInfoWithRefresh(token) {
  const stale = token;
  let current = token;
  let refreshed = false;
  try {
    return { ...fetchRepoInfo(current), token: current, stale, refreshed };
  } catch (err) {
    if (!isUnauthorized(err)) throw err;
    log('  - 缓存 token 已失效（401），尝试用 CoStrict 凭据换新后重试');
    current = fetchIpdTokenFromSession();
    refreshed = true;
    return { ...fetchRepoInfo(current), token: current, stale, refreshed };
  }
}

/** 判断错误是否为 401 未授权（fetchRepoInfo 在响应体里带上 error_code/状态，这里按消息匹配）。 */
function isUnauthorized(err) {
  const msg = err instanceof Error ? err.message : String(err);
  return /HTTP 401/.test(msg) || /error_code"\s*:\s*100001/.test(msg);
}

/**
 * 调用 get_template 接口验证 token 是否可用（仅打印仓库信息，不拉取）。
 * token 失效时自动换新重试（与 hook 行为一致），并在换新成功时写回缓存文件。
 */
function testToken(token) {
  log('调用 get_template 接口验证 token 可用性…');
  const { repoUrl, branch, token: used, stale, refreshed } = fetchRepoInfoWithRefresh(token);
  if (refreshed) {
    log(`  - 已换新 IPD Token（${maskToken(used)}）`);
    writeBackToken(used, stale);
  }
  log(`✅ token 有效，模板仓库：${repoUrl}${branch ? `@${branch}` : '（默认分支）'}`);
}

/**
 * 完整模拟 sync-template.mjs 中 syncFromIpd 的仓库拉取链路：
 * get_template 拿 repo_url/branch → git clone --depth 1 [--branch <branch>] 到目标目录
 * → 移除 .git 元数据。
 * 目标目录必须尚不存在（与原 hook 中 .cospowers 尚不存在的假设一致）。
 */
function cloneTemplate(token, targetDir) {
  if (existsSync(targetDir)) {
    throw new Error(`目标目录已存在，请指定不存在的目录：${targetDir}`);
  }

  const { repoUrl, branch, token: used, stale, refreshed } = fetchRepoInfoWithRefresh(token);
  if (refreshed) {
    log(`  - 已换新 IPD Token（${maskToken(used)}）`);
    writeBackToken(used, stale);
  }
  log(`开始 clone 模板仓库：${repoUrl}${branch ? `@${branch}` : '（默认分支）'} → ${targetDir}`);

  const args = ['clone', '--depth', '1'];
  if (branch) {
    args.push('--branch', branch);
  }
  args.push(repoUrl, targetDir);
  execFileSync('git', args, { stdio: 'pipe', windowsHide: true });
  log(`✅ git clone 成功：${targetDir}`);

  // 移除 .git 元数据，保留纯模板内容（与原 hook 一致）
  const gitDir = join(targetDir, '.git');
  if (existsSync(gitDir)) {
    rmSync(gitDir, { recursive: true, force: true });
    log('✅ 已移除 .git 元数据');
  }
  log(`✅ 模板仓库拉取链路验证通过：${targetDir}`);
}

/**
 * 换新成功后把 IPD Token 写回来源文件（IPD_TOKEN_PATH 优先，否则默认文件；两者都没有则不写）。
 * 与 sync-template.mjs 的 writeTokenCache 一致：写前比对内容（仅当文件里仍是失效的旧 token 才覆盖，
 * 避免抹掉其他进程刚刷新的凭据），临时文件 + rename 原子替换，仅写裸 token。
 */
function writeBackToken(token, staleToken) {
  const target = process.env.IPD_TOKEN_PATH || DEFAULT_TOKEN_PATH;
  try {
    if (staleToken !== undefined && existsSync(target) && readFileSync(target, 'utf8').trim() !== staleToken) {
      log('  - 缓存文件已被其他进程更新，跳过写回以免覆盖。');
      return;
    }
    const tmp = `${target}.${process.pid}.tmp`;
    writeFileSync(tmp, token, { encoding: 'utf8' });
    renameSync(tmp, target);
    log(`  - 已把新 IPD Token 写回缓存：${target}`);
  } catch (err) {
    log(`  - 写回 IPD Token 缓存失败（不影响本次验证）：${err instanceof Error ? err.message : String(err)}`);
  }
}

/** 掩码展示 token，避免完整泄露到终端日志 */
function maskToken(token) {
  if (token.length <= 8) {
    return `${token.slice(0, 2)}***`;
  }
  return `${token.slice(0, 4)}***${token.slice(-4)}`;
}

function main() {
  const token = getIpdToken();
  log(`✅ 获取 IPD Token 成功（${maskToken(token)}，长度 ${token.length}）`);

  if (DO_TEST) {
    testToken(token);
  }

  if (CLONE_IDX >= 0) {
    // 未指定目标目录时默认放在脚本所在目录（tests/）下
    const dir = CLONE_TARGET || join(SCRIPT_DIR, `ipd-template-verify-${Date.now()}`);
    if (!CLONE_TARGET) {
      log(`未指定 clone 目标目录，默认放在脚本所在目录：${dir}`);
    }
    cloneTemplate(token, dir);
  }

  // stdout 只输出裸 token，便于 `> token.txt` 管道复用
  process.stdout.write(token + '\n');
}

try {
  main();
} catch (err) {
  const reason = err instanceof Error ? err.message : String(err);
  log(`❌ 验证失败：${reason}`);
  process.exit(1);
}
