#!/usr/bin/env node

/**
 * quality-gate.mjs —— 质量门禁：触发千流CI 流水线并等它的结果。
 *
 * 本仓库不注册 GitLab Runner（`http://devops.sangfor.com/ci/pipeline/353675` 那道流水线
 * 才是真正的门禁）。提了 MR 之后跑这个脚本，它做三件事：
 *   1. 从 GitLab 读 MR（取源分支、目标分支、项目号）；
 *   2. 触发千流CI 流水线，把 MR 信息一并带过去（便于平台侧按 MR 关联展示）；
 *   3. 轮询到结束，按各阶段结果给出退出码 —— 0 通过 / 1 门禁未过 / 2 用法或环境错误 / 3 等待超时。
 *
 * 用法：
 *   node scripts/quality-gate.mjs --mr 119              # 按 MR 触发并等结果（推荐）
 *   node scripts/quality-gate.mjs --branch feature/xxx  # 直接指定分支
 *   node scripts/quality-gate.mjs --mr 119 --no-wait    # 只触发，不等
 *   node scripts/quality-gate.mjs --last                # 只看最近一次执行的结论
 *
 * 选项：
 *   --pipeline <id>      千流CI 流水线 ID（默认 353675）
 *   --repo <url>         仓库地址（默认从 git remote origin 推导）
 *   --mr <iid>           合并请求编号；取它的源分支，并带上 MR 关联字段
 *   --branch <name>      直接指定分支（与 --tag 二选一）
 *   --tag <name>         直接指定标签
 *   --var K=V            额外流水线变量（可重复）
 *   --no-wait            触发后立即返回，不轮询
 *   --timeout <分钟>     轮询上限，默认 60
 *   --interval <秒>      轮询间隔，默认 15
 *   --logs               失败时打印第一个失败任务的日志尾部
 *   --json               输出 JSON（给别的脚本 / CI 用）
 *   --token-file <path>  千流 token 文件（默认 ~/.qianliu/config.json 的 ipd.token）
 *   --gitlab-app <host>  MR 关联用的 GitLab 站点（默认 git.sangfor.com）
 *
 * Token 解析：环境变量 QIANLIU_TOKEN → --token-file → ~/.qianliu/config.json 的 ipd.token。
 * 拿 MR 信息还要 GitLab token：环境变量 GITLAB_TOKEN → 同一份配置里的 git_gitlab.token。
 * （两个 token 都从千流/ GitLab 的「个人头像 → Access Token」取。）
 *
 * 退出码：0 通过 / 1 门禁未过 / 2 用法或环境错误 / 3 等待超时
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import https from 'node:https';

const CI_BASE = 'http://devops.sangfor.com';
const API_BASE = `${CI_BASE}/api/cicd`;
const DEFAULT_PIPELINE = 353675;
const DEFAULT_GITLAB_APP = 'git.sangfor.com';
const CONFIG_PATH = join(homedir(), '.qianliu', 'config.json');

const USAGE = `用法：node scripts/quality-gate.mjs --mr <iid> | --branch <name> | --last [选项]

  --pipeline <id>      千流CI 流水线 ID（默认 ${DEFAULT_PIPELINE}）
  --repo <url>         仓库地址（默认从 git remote origin 推导）
  --mr <iid>           合并请求编号：取源分支，并带上 MR 关联字段
  --branch <name>      直接指定分支（与 --tag 二选一）
  --tag <name>         直接指定标签
  --var K=V            额外流水线变量（可重复）
  --no-wait            只触发，不轮询
  --timeout <分钟>     轮询上限（默认 60）
  --interval <秒>      轮询间隔（默认 15）
  --logs               失败时打印失败任务日志尾部
  --json               输出 JSON
  --last               只看最近一次执行的结论（不触发）
  --token-file <path>  千流 token 文件（默认 ~/.qianliu/config.json 的 ipd.token）
  --gitlab-app <host>  MR 关联用的 GitLab 站点（默认 ${DEFAULT_GITLAB_APP}）
  -h, --help           看这页

退出码：0 通过 / 1 门禁未过 / 2 用法或环境错误 / 3 等待超时`;

// ------------------------------------------------------------------ 参数

function parseArgs(argv) {
  const o = { pipeline: DEFAULT_PIPELINE, vars: [], wait: true, timeoutMin: 60, intervalSec: 15,
    gitlabApp: DEFAULT_GITLAB_APP, json: false, logs: false, last: false };
  const need = (i, name) => {
    const v = argv[i + 1];
    if (v === undefined) throw new Error(`${name} 后面要跟一个值`);
    return v;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--pipeline') { o.pipeline = Number(need(i, a)); i += 1; }
    else if (a === '--repo') { o.repo = need(i, a); i += 1; }
    else if (a === '--mr') { o.mr = need(i, a); i += 1; }
    else if (a === '--branch') { o.branch = need(i, a); i += 1; }
    else if (a === '--tag') { o.tag = need(i, a); i += 1; }
    else if (a === '--var') { o.vars.push(need(i, a)); i += 1; }
    else if (a === '--timeout') { o.timeoutMin = Number(need(i, a)); i += 1; }
    else if (a === '--interval') { o.intervalSec = Number(need(i, a)); i += 1; }
    else if (a === '--token-file') { o.tokenFile = need(i, a); i += 1; }
    else if (a === '--gitlab-app') { o.gitlabApp = need(i, a); i += 1; }
    else if (a === '--no-wait') o.wait = false;
    else if (a === '--logs') o.logs = true;
    else if (a === '--json') o.json = true;
    else if (a === '--last') o.last = true;
    else if (a === '--help' || a === '-h') o.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  if (!o.help && !o.last && !o.mr && !o.branch && !o.tag) {
    throw new Error('要指定触发源：--mr <iid> / --branch <name> / --tag <name>（或 --last 只看结论）');
  }
  if (o.branch && o.tag) throw new Error('--branch 与 --tag 只能给一个');
  if (!Number.isFinite(o.pipeline) || o.pipeline <= 0) throw new Error('--pipeline 要是正整数');
  if (!Number.isFinite(o.timeoutMin) || o.timeoutMin <= 0) throw new Error('--timeout 要是正数（分钟）');
  if (!Number.isFinite(o.intervalSec) || o.intervalSec <= 0) throw new Error('--interval 要是正数（秒）');
  return o;
}

// ------------------------------------------------------------------ 配置 / token

function readConfig() {
  if (!existsSync(CONFIG_PATH)) return {};
  try {
    return JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
  } catch {
    return {};
  }
}

/** 千流CI 的 token：QIANLIU_TOKEN → --token-file → ~/.qianliu/config.json 的 ipd.token */
function resolveCiToken(opts) {
  if (process.env.QIANLIU_TOKEN) return { token: process.env.QIANLIU_TOKEN, from: '环境变量 QIANLIU_TOKEN' };
  if (opts.tokenFile) {
    const raw = readFileSync(opts.tokenFile, 'utf8');
    try {
      const json = JSON.parse(raw);
      const token = json?.ipd?.token || json?.token;
      if (!token) throw new Error(`${opts.tokenFile} 里没有 ipd.token（也没有顶层 token）`);
      return { token, from: opts.tokenFile };
    } catch (e) {
      if (e instanceof SyntaxError) return { token: raw.trim(), from: `${opts.tokenFile}（裸 token）` };
      throw e;
    }
  }
  const token = readConfig()?.ipd?.token;
  if (!token) {
    throw new UsageError(`找不到千流 token：请在 ${CONFIG_PATH} 里补上 "ipd": { "token": "..." }，`
      + '或用环境变量 QIANLIU_TOKEN / --token-file 指定');
  }
  return { token, from: CONFIG_PATH };
}

/** GitLab token：GITLAB_TOKEN → 配置里的 git_gitlab.token（只读 MR 时用） */
function resolveGitlabToken() {
  if (process.env.GITLAB_TOKEN) return process.env.GITLAB_TOKEN;
  return readConfig()?.git_gitlab?.token || null;
}

class UsageError extends Error {}

// ------------------------------------------------------------------ 通用请求

function requestJson(urlStr, { method = 'GET', body = null, headers = {}, referer = '' } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const lib = url.protocol === 'https:' ? https : http;
    const payload = body ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    const req = lib.request({
      hostname: url.hostname,
      ...(url.port ? { port: Number(url.port) } : {}),
      path: url.pathname + url.search,
      method,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...headers,
        ...(referer ? { Referer: referer } : {}),
        ...(payload ? { 'Content-Length': payload.length } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode === 401 || res.statusCode === 403) {
          return reject(new Error(`认证失败（${res.statusCode}）：检查 token 是否有效/有权限`));
        }
        if (res.statusCode >= 400) {
          return reject(new Error(`接口报错（${res.statusCode}）：${text.slice(0, 300)}`));
        }
        try { resolve(text ? JSON.parse(text) : {}); } catch { resolve(text); }
      });
    });
    req.on('error', (e) => reject(new Error(`网络错误：${e.message}`)));
    if (payload) req.write(payload);
    req.end();
  });
}

const stamp = () => Date.now();

// ------------------------------------------------------------------ 千流CI

function ciGet(path, query = {}, token) {
  const qs = new URLSearchParams({ ...query, _t: String(stamp()) }).toString();
  return requestJson(`${API_BASE}/${path}?${qs}`, { headers: { token } });
}

function ciPost(path, body, token, referer = '') {
  return requestJson(`${API_BASE}/${path}`, { method: 'POST', body, headers: { token }, referer });
}

/** 触发一次执行，返回 { historyId, raw }。 */
async function startRun(opts, token, target) {
  const body = {
    git_url: target.repo,
    git_branch: target.branch || '',
    git_tag: target.tag || '',
    variables: opts.vars.map((kv) => {
      const i = kv.indexOf('=');
      if (i <= 0) throw new UsageError(`--var 要写成 K=V，收到 ${JSON.stringify(kv)}`);
      return { key: kv.slice(0, i), value: kv.slice(i + 1) };
    }),
    // MR 关联字段：平台侧据此把这次执行挂到 MR 上（没有 MR 时都为 null）
    merge_request_id: target.mrIid ?? null,
    source_branch: target.mrIid ? target.branch : null,
    target_branch: target.mrIid ? target.targetBranch : null,
    target_project_id: target.mrIid ? target.projectId : null,
    target_gitlab_url: target.mrIid ? `https://${opts.gitlabApp}` : null,
  };
  const res = await ciPost(`pipelines/${opts.pipeline}/start`, body, token, `${CI_BASE}/ci/pipeline/${opts.pipeline}`);
  if (res && res.success === false) throw new Error(`触发失败：${res.message || JSON.stringify(res).slice(0, 200)}`);
  const historyId = res?.data?.pipeline_history_id ?? res?.pipeline_history_id ?? null;
  return { historyId, raw: res };
}

/** 在历史记录里按 historyId 找这次执行；找不到返回 null。
 *  记录字段（实测）：id / index / last_status / last_cost_seconds / last_executor /
 *  default_branch（这条运行用的分支）/ repo_url / trigger_event。 */
async function findHistory(pipelineId, historyId, token) {
  for (let page = 1; page <= 10; page += 1) {
    const res = await ciGet(`pipelines/history/${pipelineId}/list`,
      { page, per: 20, paginate: 'true', is_need_total: '0' }, token);
    const list = res.data || [];
    if (!list.length) return null;
    const hit = historyId ? list.find((h) => String(h.id) === String(historyId)) : list[0];
    if (hit) return hit;
    if (list.length < 20) return null;
  }
  return null;
}

/** 流水线的 versionId（拼页面链接用）；查不到就返回空串。 */
async function pipelineVersionId(pipelineId, token) {
  try {
    const res = await ciGet('pipelines/list', { page_size: 100 }, token);
    const hit = (res.data || []).find((p) => String(p.id) === String(pipelineId));
    return hit?.version_id ?? '';
  } catch {
    return '';
  }
}

async function getDetail(historyId, pipelineId, token) {
  const res = await ciGet(`pipelines/history/${historyId}/detail`,
    { fromdb: 'true' }, token);
  return res.data || {};
}

const ICON = { success: '✅', fail: '❌', failed: '❌', running: '🔄', ongoing: '🔄',
  pending: '⏳', unexecuted: '⬜', skipped: '⏭️', canceled: '🚫', cancelled: '🚫' };
const icon = (s) => ICON[s] || `[${s}]`;

function stagesOf(detail) {
  return (detail.stage || []).map((s) => ({
    name: s.name,
    status: s.status,
    cost: s.cost_second || '',
    tasks: (s.task || []).flat().map((t) => ({
      id: t.id, name: t.name, status: t.last_status || t.status, cost: t.cost_second || '',
    })),
  }));
}

/** 拿失败任务的日志尾部（几十行足够看出原因）。 */
async function failedLogTail(taskId, pipelineId, token) {
  try {
    const res = await requestJson(
      `${API_BASE}/tasks/${taskId}/logs?full=1&raw=1&detail=1&_t=${stamp()}`,
      { headers: { token }, referer: `${CI_BASE}/ci/pipeline/${pipelineId}` });
    const text = typeof res === 'string' ? res : String(res?.log ?? '');
    return text.split(/\r?\n/).slice(-40).join('\n');
  } catch (e) {
    return `（取日志失败：${e.message}）`;
  }
}

// ------------------------------------------------------------------ GitLab（读 MR）

function gitOriginUrl() {
  try {
    return execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

/** https://git.sangfor.com/ai-native/cospowers/cospowers.git → ai-native/cospowers/cospowers */
function projectPathOf(repoUrl) {
  const m = /^(?:https?:\/\/[^/]+\/|git@[^:]+:)(.+?)(?:\.git)?$/.exec(repoUrl || '');
  return m ? m[1] : '';
}

async function fetchMr(iid, repoUrl, gitlabApp) {
  const token = resolveGitlabToken();
  if (!token) {
    throw new UsageError('--mr 需要 GitLab token：设 GITLAB_TOKEN，或往 ~/.qianliu/config.json 里加 "git_gitlab": { "token": "..." }');
  }
  const project = encodeURIComponent(projectPathOf(repoUrl));
  if (!project) throw new UsageError(`从 ${repoUrl || '(空)'} 解析不出 GitLab 项目路径，请用 --repo 指定`);
  const url = `https://${gitlabApp}/api/v4/projects/${project}/merge_requests/${encodeURIComponent(iid)}`;
  return requestJson(url, { headers: { 'PRIVATE-TOKEN': token } });
}

// ------------------------------------------------------------------ 主流程

function sleep(sec) {
  return new Promise((r) => setTimeout(r, sec * 1000));
}

async function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    console.error(`${e.message}\n\n${USAGE}`);
    return 2;
  }
  if (opts.help) {
    console.log(USAGE);
    return 0;
  }

  let ci;
  try {
    ci = resolveCiToken(opts);
  } catch (e) {
    console.error(`${e.message}`);
    return 2;
  }
  const repo = opts.repo || gitOriginUrl();
  if (!repo) {
    console.error('拿不到仓库地址：请在 git 仓库里跑，或用 --repo <url> 指定');
    return 2;
  }

  // 触发源：MR / 分支 / 标签
  const target = { repo, branch: opts.branch, tag: opts.tag };
  if (opts.mr) {
    try {
      const mr = await fetchMr(opts.mr, repo, opts.gitlabApp);
      target.branch = mr.source_branch;
      target.targetBranch = mr.target_branch;
      target.projectId = mr.project_id ?? mr.target_project_id;
      target.mrIid = mr.iid;
      if (!opts.json) {
        console.error(`· MR !${mr.iid}「${mr.title}」 ${mr.source_branch} → ${mr.target_branch}`);
      }
    } catch (e) {
      console.error(`读 MR 失败：${e.message}`);
      return 2;
    }
  }

  const url = `${CI_BASE}/ci/pipeline/${opts.pipeline}`;
  try {
    if (opts.last) {
      const hit = await findHistory(opts.pipeline, null, ci.token);
      if (!hit) {
        console.error(`流水线 ${opts.pipeline} 还没有执行记录`);
        return 2;
      }
      const detail = await getDetail(hit.id, opts.pipeline, ci.token);
      return report({ opts, url, history: hit, stages: stagesOf(detail), triggered: false, ci });
    }

    const { historyId, raw } = await startRun(opts, ci.token, target);
    if (!opts.json) {
      console.error(`· 已触发流水线 ${opts.pipeline}（token 来自 ${ci.from}）${historyId ? ` history=${historyId}` : ''}`);
      console.error(`· ${url}`);
    }
    if (!opts.wait) {
      const out = { ok: true, triggered: true, pipeline: opts.pipeline, historyId, url, branch: target.branch, tag: target.tag };
      console.log(opts.json ? JSON.stringify(out, null, 2) : `已触发（未等待）：${url}`);
      return 0;
    }

    // 轮询到结束
    const deadline = Date.now() + opts.timeoutMin * 60 * 1000;
    let hit = null;
    let lastShown = '';
    while (Date.now() < deadline) {
      await sleep(opts.intervalSec);
      const found = await findHistory(opts.pipeline, historyId, ci.token);
      if (!found) continue;
      hit = found;
      const status = found.last_status || found.status || '';
      if (status !== lastShown && !opts.json) {
        console.error(`· 状态：${icon(status)} ${status}`);
        lastShown = status;
      }
      if (['success', 'fail', 'failed', 'canceled', 'cancelled'].includes(status)) break;
    }
    if (!hit) {
      console.error(`等待超时（${opts.timeoutMin} 分钟）仍未取到执行记录：${url}`);
      return 3;
    }
    const status = hit.last_status || hit.status || '';
    if (['running', 'ongoing', 'pending', 'unexecuted', ''].includes(status)) {
      console.error(`等待超时（${opts.timeoutMin} 分钟）：${icon(status)} ${status} —— ${url}`);
      return 3;
    }
    const detail = await getDetail(hit.id, opts.pipeline, ci.token);
    return report({ opts, url, history: hit, stages: stagesOf(detail), triggered: true, ci });
  } catch (e) {
    console.error(`${e instanceof UsageError ? '' : '执行失败：'}${e.message}`);
    return 2;
  }
}

async function report({ opts, url, history, stages, triggered, ci }) {
  const status = history.last_status || history.status || '';
  const failed = stages.filter((s) => ['fail', 'failed'].includes(s.status));
  const ok = status === 'success';

  if (!opts.json) {
    const versionId = await pipelineVersionId(opts.pipeline, ci.token);
    const pageUrl = `${url}?${[versionId ? `versionId=${versionId}` : '', `pipelineIndex=${history.index ?? ''}`]
      .filter(Boolean).join('&')}`;
    console.log('');
    console.log(`流水线 ${opts.pipeline} · 执行 #${history.index ?? history.id} · ${icon(status)} ${status}`
      + (history.last_cost_seconds ? ` · 耗时 ${history.last_cost_seconds}` : ''));
    console.log(`  分支 ${history.default_branch || '-'} · 触发 ${history.trigger_event || '-'}`
      + ` · 执行人 ${history.last_executor || '-'}`);
    console.log(`  ${pageUrl}`);
    if (stages.length) {
      console.log('');
      for (const s of stages) {
        console.log(`  ${icon(s.status)} ${s.name}${s.cost ? `（${s.cost}）` : ''}`);
        for (const t of s.tasks) {
          const mark = ['fail', 'failed'].includes(t.status) ? '  ✗' : ['success'].includes(t.status) ? '  ✓' : '  ·';
          console.log(`    ${mark} ${t.name}${t.cost ? `（${t.cost}）` : ''}`);
        }
      }
    }
    if (!ok && opts.logs && failed.length) {
      const task = failed[0].tasks.find((t) => ['fail', 'failed'].includes(t.status)) || failed[0].tasks[0];
      if (task) {
        console.log('');
        console.log(`--- 失败任务「${task.name}」日志尾部 ---`);
        console.log(await failedLogTail(task.id, opts.pipeline, ci.token));
      }
    }
  }

  const out = {
    ok,
    triggered,
    pipeline: opts.pipeline,
    historyId: history.id,
    index: history.index,
    status,
    branch: history.default_branch || null,
    triggerEvent: history.trigger_event || null,
    executor: history.last_executor || null,
    cost: history.last_cost_seconds || null,
    url,
    stages: stages.map((s) => ({ name: s.name, status: s.status, tasks: s.tasks.map((t) => ({ name: t.name, status: t.status })) })),
  };
  if (opts.json) console.log(JSON.stringify(out, null, 2));
  else console.log(ok ? '\n门禁通过 ✅' : '\n门禁未过 ❌（看上面的阶段/任务，或加 --logs 打日志）');
  return ok ? 0 : 1;
}

process.exit(await main(process.argv.slice(2)));
