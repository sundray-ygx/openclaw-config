'use strict';

/**
 * 深信服 DevOps CI 平台 API 客户端
 * 平台地址: http://devops.sangfor.com
 * Token 从 ~/.qianliu/config.json 读取（复用 ipd.token 字段）
 */

const http    = require('http');
const https   = require('https');
const fs      = require('fs');
const path    = require('path');
const os      = require('os');
const { URL } = require('url');

const CI_BASE = 'http://devops.sangfor.com';
const API_BASE = `${CI_BASE}/api/cicd`;
const GITLAB_API_BASE = 'http://code.sangfor.org/api/cicd';

// ── 读取 Token ───────────────────────────────────────────────
function loadToken() {
  const configPath = path.join(os.homedir(), '.qianliu', 'config.json');
  let raw;
  try {
    raw = fs.readFileSync(configPath, 'utf8');
  } catch (e) {
    throw new Error(`无法读取配置文件 ${configPath}: ${e.message}`);
  }
  const cfg = JSON.parse(raw);
  const token = cfg?.ipd?.token;
  if (!token) throw new Error(`配置文件 ${configPath} 中缺少 ipd.token 字段`);
  return token;
}

const TOKEN = loadToken();

/**
 * 根据 pipelineId 构建 referer
 * @param {number|string} pipelineId
 * @param {string} [queryPart] 可选，如 'versionId=7237&pipelineIndex=15557'
 */
function buildReferer(pipelineId, queryPart = '') {
  const base = `${CI_BASE}/ci/pipeline/${pipelineId}`;
  return queryPart ? `${base}?${queryPart}` : base;
}

// ── HTTP 请求封装 ────────────────────────────────────────────
function doRequest(urlStr, method = 'GET', body = null, redirectCount = 0, referer = '', timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    if (redirectCount > 5) return reject(new Error('重定向次数过多'));
    const parsed  = new URL(urlStr);
    const isHttps = parsed.protocol === 'https:';
    const lib     = isHttps ? https : http;
    const payload = body ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    const headers = {
      'token': TOKEN,
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      ...(referer ? { 'Referer': referer } : {}),
      ...(payload ? { 'Content-Length': payload.length } : {}),
    };
    const options = {
      hostname: parsed.hostname,
      ...(parsed.port ? { port: Number(parsed.port) } : {}),
      path: parsed.pathname + parsed.search,
      method,
      headers,
      timeout: timeoutMs,  // 连接/响应超时，超时后触发 'timeout' 事件
    };
    const req = lib.request(options, (res) => {
      if (res.statusCode === 301 || res.statusCode === 302) {
        const loc = res.headers.location;
        if (!loc) return reject(new Error('重定向缺少 Location 头'));
        res.resume();
        resolve(doRequest(loc, 'GET', null, redirectCount + 1, referer, timeoutMs));
        return;
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode === 401) return reject(new Error('认证失败（401）：请检查 ipd.token 是否有效'));
        if (res.statusCode === 404) return reject(new Error(`资源不存在（404）：${text.slice(0, 200)}`));
        if (res.statusCode >= 400) return reject(new Error(`API Error (${res.statusCode}): ${text.slice(0, 300)}`));
        try { resolve(text ? JSON.parse(text) : {}); } catch { resolve(text); }
      });
    });
    req.on('error', e => reject(new Error(`Network Error: ${e.message}`)));
    req.on('timeout', () => {  // 超时后销毁请求，避免永久挂起
      req.destroy();
      reject(new Error(`请求超时（${timeoutMs / 1000}s）: ${urlStr.slice(0, 120)}`));
    });
    if (payload) req.write(payload);
    req.end();
  });
}

function request(endpoint, method = 'GET', body = null, extraQuery = {}, referer = '') {
  const qs = { ...extraQuery, _t: extraQuery._t || Date.now() };
  const qsStr = Object.entries(qs)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  const base = endpoint.startsWith('http') ? endpoint : `${API_BASE}/${endpoint}`;
  const fullUrl = base + (base.includes('?') ? '&' : '?') + qsStr;
  return doRequest(fullUrl, method, body, 0, referer);
}

// ── API 函数 ─────────────────────────────────────────────────

/**
 * 获取所有流水线列表（自动分页获取完整列表）
 * @param {number} [pageSize=20] 每页数量，默认20
 */
async function getPipelines(pageSize = 20) {
  const firstRes = await request('pipelines/list', 'GET', null, { page_size: pageSize });
  const total = firstRes.total || 0;
  const firstPageData = firstRes.data || [];
  if (total <= firstPageData.length) return firstPageData;

  const totalPages = Math.ceil(total / pageSize);
  const allPipelines = [...firstPageData];
  for (let page = 2; page <= totalPages; page++) {
    const res = await request('pipelines/list', 'GET', null, { page, page_size: pageSize });
    if (res.data) allPipelines.push(...res.data);
  }
  return allPipelines;
}

/**
 * 获取流水线历史记录列表
 * @param {number} pipelineId
 * @param {object} [opts]
 * @param {number} [opts.page=1]
 * @param {number} [opts.per=20]
 * @returns {Promise<Array>}
 */
async function getPipelineHistoryList(pipelineId, opts = {}) {
  const { page = 1, per = 20 } = opts;
  const res = await request(`pipelines/history/${pipelineId}/list`, 'GET', null, {
    page,
    per,
    paginate: 'true',
    is_need_total: '0',
  });
  return res.data || [];
}

/**
 * 获取流水线最近一次执行历史（直查历史接口，不受 product 隔离限制）
 *
 * 监控/轮询场景优先用本函数：getPipelineById 在某些 product 隔离场景下可能找不到，
 * 但本函数直接走历史接口即可拿到任意 pipelineId 的最新一次执行。
 *
 * @param {number} pipelineId
 * @returns {{pipeline_id, history_id, index, status, status_icon, executor, time, cost, repo_url, default_branch, url} | null}
 *         返回 null 表示该流水线无任何执行历史
 */
async function getLatestHistory(pipelineId) {
  const res = await request(`pipelines/history/${pipelineId}/list`, 'GET', null, {
    page: 1,
    per: 20,
    paginate: 'true',
    is_need_total: '0',
  });
  const latest = (res.data || [])[0];
  if (!latest) return null;
  return {
    pipeline_id:     pipelineId,
    history_id:      latest.id,
    index:           latest.index,
    status:          latest.last_status,
    status_icon:     statusIcon(latest.last_status),
    executor:        latest.last_executor || '',
    time:            latest.last_execution_time || '',
    cost:            latest.last_cost_seconds_str || '',
    repo_url:        latest.repo_url || '',
    default_branch:  latest.default_branch || '',
    url:             `${CI_BASE}/ci/pipeline/${pipelineId}`,
  };
}

/**
 * 通过指定的 history_id 精确查询某一次构建的整体状态。
 *
 * 与 getLatestHistory 不同：getLatestHistory 永远返回最新一条，而本函数锁定到某一次构建
 * （即使中途又有新触发也不受影响）。用于「触发后记录 history_id，之后持续监控这次构建」的场景。
 *
 * 翻页查找：history list 接口按时间倒序返回，目标条目通常在前几页。
 *
 * @param {number} pipelineId
 * @param {number} historyId
 * @param {object} [opts]
 * @param {number} [opts.maxPages=10] 最多翻多少页（每页 50 条），找不到则抛错
 * @returns {{pipeline_id, history_id, index, status, status_icon, executor, time, cost, repo_url, default_branch, url}}
 */
async function getHistoryById(pipelineId, historyId, opts = {}) {
  const { maxPages = 10 } = opts;
  const per = 50;
  for (let page = 1; page <= maxPages; page++) {
    const res = await request(`pipelines/history/${pipelineId}/list`, 'GET', null, {
      page,
      per,
      paginate: 'true',
      is_need_total: '0',
    });
    const items = res.data || [];
    if (!items.length) break;
    const found = items.find(h => h.id === historyId);
    if (found) {
      return {
        pipeline_id:     pipelineId,
        history_id:      found.id,
        index:           found.index,
        status:          found.last_status,
        status_icon:     statusIcon(found.last_status),
        executor:        found.last_executor || '',
        time:            found.last_execution_time || '',
        cost:            found.last_cost_seconds_str || '',
        repo_url:        found.repo_url || '',
        default_branch:  found.default_branch || '',
        url:             `${CI_BASE}/ci/pipeline/${pipelineId}`,
      };
    }
  }
  throw new Error(`未找到 history_id=${historyId}（在最近 ${maxPages * per} 条历史中未匹配，可能太旧或 ID 错误）`);
}

/**
 * 通过 ID 获取单条流水线信息（包含最近执行状态）
 * 直接通过历史记录接口查询，不受 product 权限隔离限制
 * @param {number} pipelineId
 */
async function getPipelineById(pipelineId) {
  const historyList = await getPipelineHistoryList(pipelineId);
  if (historyList.length === 0) {
    throw new Error(`未找到 pipeline ID=${pipelineId}，请确认 ID 是否正确`);
  }
  const latest = historyList[0];
  return {
    id:                        pipelineId,
    name:                      `Pipeline #${pipelineId}`,
    desc:                      '',
    last_status:               latest.last_status,
    last_execution_time:       latest.last_execution_time || '',
    last_executor:             latest.last_executor || '',
    last_cost_seconds_str:     latest.last_cost_seconds || '',
    last_pipeline_history_id:  latest.id,
    version_id:                latest.version_id || null,
  };
}

/**
 * 获取某次运行的阶段/任务详情
 * @param {number} historyId   last_pipeline_history_id
 * @param {number} pipelineId  流水线 ID（用于构造 referer）
 * @param {object} [opts]     可选参数
 * @param {number} [opts._t]  时间戳（可选，默认自动生成）
 * @param {string} [opts.queryPart] referer 的查询参数部分（可选，如 'versionId=7237&pipelineIndex=15557'）
 */
async function getPipelineDetail(historyId, pipelineId, opts = {}) {
  const { queryPart = '' } = opts;
  const referer = buildReferer(pipelineId, queryPart);
  const extraQuery = opts._t ? { fromdb: 'true', _t: opts._t } : { fromdb: 'true' };
  const res = await request(`pipelines/history/${historyId}/detail`, 'GET', null, extraQuery, referer);
  return res.data || {};
}

/**
 * 获取版本下的仓库列表（触发构建第一步）
 * @param {number} versionId  pipeline.version_id
 */
async function getRepos(versionId) {
  const res = await request(`version/${versionId}/repos`);
  return res.data || [];
}

/**
 * 获取仓库的分支列表（触发构建第三步 - 分支模式）
 * @param {string} gitUrl  仓库 URL，如 https://git.sangfor.com/vs/VSAI-playground.git
 * @param {string} search  搜索关键词（可选）
 */
async function getBranches(gitUrl, search = '') {
  const res = await request('version/list/branches', 'GET', null, {
    namespace: gitUrl,
    search,
  });
  return res.data || [];
}

/**
 * 获取仓库的标签列表（触发构建第三步 - 标签模式）
 * @param {string} gitUrl  仓库 URL
 */
async function getTags(gitUrl) {
  const res = await request('version/list/tags', 'GET', null, { namespace: gitUrl });
  return res.data || [];
}

/**
 * 获取流水线变量列表（触发构建第四步）
 * @param {number} pipelineId
 */
async function getPipelineVariables(pipelineId) {
  const res = await request('pipeline_variable/list', 'GET', null, {
    is_ask: 'false',
    pipeline_id: pipelineId,
    paginate: 'false',
  });
  return res.data || [];
}

/**
 * 触发构建（触发构建第五步）
 * @param {number} pipelineId
 * @param {object} params
 * @param {string} params.gitUrl        仓库 URL
 * @param {string} [params.gitBranch]   分支名（与 gitTag 二选一）
 * @param {string} [params.gitTag]      标签名（与 gitBranch 二选一）
 * @param {Array}  [params.variables]   变量列表 [{key,value}, ...]
 */
async function startPipeline(pipelineId, params) {
  const { gitUrl, gitBranch = '', gitTag = '', variables = [] } = params;
  const body = {
    git_url:           gitUrl,
    git_branch:        gitBranch,
    git_tag:           gitTag,
    variables,
    merge_request_id:  null,
    source_branch:     null,
    target_branch:     null,
    target_project_id: null,
    target_gitlab_url: null,
  };
  const res = await request(`pipelines/${pipelineId}/start`, 'POST', body);
  return res;
}

/**
 * 触发单个任务
 * @param {number} taskId
 * @param {object} [opts]
 * @param {boolean} [opts.isRetry=false] 首次触发为 false，重试时传 true
 */
async function startTask(taskId, opts = {}) {
  const { isRetry = false } = opts;
  return request(`tasks/${taskId}/start`, 'POST', {
    is_retry: isRetry,
  });
}

/**
 * 修改任务配置（运行环境、脚本、镜像、触发条件等）
 * @param {number} taskId       任务 ID（来自 formatDetail 的 tasks[i].id）
 * @param {object} config       任务配置对象
 * @param {string} config.name  任务名称
 * @param {number} config.stage_id  所属阶段 ID
 * @param {number} config.pipeline_id  所属流水线 ID
 * @param {object} [config.content]  任务内容配置
 * @param {string} [config.content.shell]  执行脚本
 * @param {string} [config.content.before_shell]  前置脚本
 * @param {string} [config.content.after_shell]   后置脚本
 * @param {Array}  [config.content.variables]     环境变量
 * @param {object} [config.content.cache]         缓存配置 {policy, cache_paths}
 * @param {object} [config.content.notice]        通知配置 {enabled, event, member, way}
 * @param {string} [config.image]        Docker 镜像
 * @param {string} [config.image_source] 镜像来源（public/private）
 * @param {string} [config.trigger_mode] 触发模式（auto/manual）
 * @param {string} [config.trigger_condition_branch]  分支触发条件
 * @param {string} [config.trigger_condition_tag]     标签触发条件
 * @param {string} [config.trigger_condition_url]     URL 触发条件
 * @param {string} [config.trigger_condition_code_repo] 代码仓触发条件
 * @param {Array}  [config.trigger_condition_variable]  变量触发条件
 * @param {boolean} [config.is_docker]        是否启用 Docker
 * @param {boolean} [config.pull_code]        是否拉取代码
 * @param {boolean} [config.disable_submodules]  禁用 submodules
 * @param {string} [config.docker_run_args]   Docker 运行参数
 * @param {string} [config.node_label]        节点标签
 * @returns {Promise<object>}
 */
async function updateTask(taskId, config, pipelineId = 0) {
  const referer = pipelineId ? buildReferer(pipelineId) : '';
  return request(`tasks/${taskId}`, 'PUT', config, {}, referer);
}

/**
 * 获取任务配置详情（用于编辑前获取当前配置）
 * @param {number} taskId  任务 ID
 * @param {number} [pipelineId]  流水线 ID（用于构造 referer）
 * @returns {Promise<object>}  任务的完整配置对象
 */
async function getTaskConfig(taskId, pipelineId = 0) {
  const referer = pipelineId ? buildReferer(pipelineId) : '';
  return request(`tasks/${taskId}`, 'GET', null, {}, referer);
}

// ── 格式化输出 ──────────────────────────────────────────────

const STATUS_ICON = {
  success:    '✅',
  fail:       '❌',
  failed:     '❌',
  running:    '🔄',
  ongoing:    '🔄',
  pending:    '⏳',
  preparing:  '⏳',
  unexecuted: '⬜',
  skipped:    '⏭️',
  canceled:   '🚫',
  cancelled:  '🚫',
};
function statusIcon(s) { return STATUS_ICON[s] || `[${s}]`; }

// ── 终态判断 ─────────────────────────────────────────────────
// ongoing/running/pending/preparing 为进行中；success/fail/canceled/skipped/unexecuted 等为终态（不会再变化）
const TERMINAL_STATUSES = new Set([
  'success', 'fail', 'failed', 'canceled', 'cancelled', 'skipped', 'unexecuted',
]);
function isTerminalStatus(status) {
  return TERMINAL_STATUSES.has(status);
}

function formatPipeline(p) {
  return {
    id:            p.id,
    name:          p.name,
    desc:          p.desc || '',
    last_status:   p.last_status,
    last_status_icon: statusIcon(p.last_status),
    last_execution_time: p.last_execution_time || '',
    last_executor: p.last_executor || '',
    last_cost:     p.last_cost_seconds_str || '',
    last_history_id: p.last_pipeline_history_id || null,
    version_id:    p.version_id,
    url:           `${CI_BASE}/ci/pipeline/${p.id}`,
  };
}

function formatDetail(detail) {
  const stages = detail.stage || [];
  return stages.map(s => ({
    index:  s.index,
    name:   s.name,
    status: s.status,
    status_icon: statusIcon(s.status),
    cost:   s.cost_second || '',
    tasks:  (s.task || []).flat().map(t => ({
      id:           t.id,          // 用于查日志：getTaskLogs(task.id)
      name:         t.name,
      status:       t.last_status || t.status,
      status_icon:  statusIcon(t.last_status || t.status),
      cost:         t.cost_second || '',
      trigger_mode: t.trigger_mode || '',          // 'auto' | 'manual'，manual 表示该任务需手动触发
      is_manual:    t.trigger_mode === 'manual',   // 便捷布尔：是否为手动触发型任务
      stage_id:     t.stage_history_id || null,    // 所属阶段历史 ID
    })),
  }));
}

/**
 * 从 formatDetail 的结果中筛出"需要手动接力触发"的任务。
 *
 * 判断条件（同时满足）：
 *   1. is_manual === true   —— trigger_mode === 'manual'，编排上需手动触发
 *   2. status === 'unexecuted' —— 尚未执行（避免重复触发已执行/进行中的任务）
 *   3. 前序所有阶段 status 全为 'success' —— 确保前置阶段已完成，不会误触发还在排队的任务
 *
 * @param {Array} stages  formatDetail 的返回值
 * @returns {Array<{stage_index, stage_name, task_id, task_name}>}
 */
function getManualTasks(stages) {
  if (!Array.isArray(stages)) return [];
  const result = [];
  for (let i = 0; i < stages.length; i++) {
    const stage = stages[i];
    const prevAllSuccess = stages.slice(0, i).every(s => s.status === 'success');
    if (!prevAllSuccess) continue;
    for (const task of stage.tasks || []) {
      if (task.is_manual && task.status === 'unexecuted') {
        result.push({
          stage_index: i,
          stage_name:  stage.name,
          task_id:      task.id,
          task_name:    task.name,
        });
      }
    }
  }
  return result;
}

/**
 * 从 formatDetail 的结果中筛出"失败"的任务（用于失败时汇报错误日志）。
 *
 * 判断条件：task.status 命中 /fail/i（fail / failed）。
 * skip/unexecuted/canceled 不算失败（没执行或被跳过，没有失败日志可拉，
 * 且对 skip 任务拉日志接口会 hang）。
 *
 * @param {Array} stages  formatDetail 的返回值
 * @returns {Array<{stage_index, stage_name, task_id, task_name, status}>}
 */
function getFailedTasks(stages) {
  if (!Array.isArray(stages)) return [];
  const result = [];
  for (let i = 0; i < stages.length; i++) {
    const stage = stages[i];
    for (const task of stage.tasks || []) {
      if (/fail/i.test(task.status || '') && task.id) {
        result.push({
          stage_index: i,
          stage_name:  stage.name,
          task_id:     task.id,
          task_name:   task.name,
          status:      task.status,
        });
      }
    }
  }
  return result;
}

/**
 * 获取流水线某次执行里所有失败任务的全量日志，便于汇报失败原因。
 *
 * 用法（监控中检测到整体 fail 时调用）：
 *   const h = await ci.getLatestHistory(pipelineId);
 *   if (/fail/i.test(h.status)) {
 *     const logs = await ci.getFailedTaskLogs(pipelineId, h.history_id);
 *     // logs[i].stage_name, logs[i].task_name, logs[i].log（末尾 1000 行纯文本）
 *   }
 *
 * @param {number} pipelineId
 * @param {number} historyId
 * @param {object} [opts]
 * @param {number} [opts.tailLines=1000] 只保留日志末尾多少行（默认 1000，避免大日志撑爆上下文）；
 *                                        传 0 或负数则保留全量。
 * @returns {Array<{stage_index, stage_name, task_id, task_name, status, log}>}
 */
async function getFailedTaskLogs(pipelineId, historyId, opts = {}) {
  const { tailLines = 1000 } = opts;
  const detail = await getPipelineDetail(historyId, pipelineId);
  const stages = formatDetail(detail);
  const failed = getFailedTasks(stages);
  const out = [];
  for (const f of failed) {
    let log = '';
    try {
      const r = await getTaskLogs(f.task_id, { full: true, pipelineId });
      const rawLog = r.log || '';
      if (tailLines > 0) {
        const lines = rawLog.split('\n');
        log = lines.slice(-tailLines).join('\n');
      } else {
        log = rawLog;
      }
    } catch (e) {
      log = `[获取日志失败: ${e.message}]`;
    }
    out.push({ ...f, log });
  }
  return out;
}

// 判断任务是否"未成功执行过"：用于 startAllManualTasks 决定是否触发。
// success/ongoing/running/preparing 视为"已成功或正在跑"，不触发；
// unexecuted/skip/breakoff/fail/failed/canceled 等视为未成功，可触发。
const SUCCESS_OR_RUNNING = new Set(['success', 'ongoing', 'running', 'preparing']);
function isTaskUnsuccessful(status) {
  return !SUCCESS_OR_RUNNING.has(status);
}

/**
 * 触发流水线最近一次执行里所有"未成功"的 manual 任务。
 *
 * 适用于「流水线已跑完，事后补触发那些需要手动触发的任务」场景：
 *   - 只触发 trigger_mode === 'manual' 的任务
 *   - 只触发状态不在 success/ongoing/running/preparing 的任务（即 skip/unexecuted/breakoff/fail 等）
 *   - 已 success 的 manual 任务不重跑，正在跑的也不打扰
 *
 * @param {number} pipelineId
 * @returns {Array<{stage_index, stage_name, task_id, task_name, status, triggered, message}>}
 */
async function startAllManualTasks(pipelineId) {
  const h = await getLatestHistory(pipelineId);
  if (!h) return [];
  const detail = await getPipelineDetail(h.history_id, h.pipeline_id);
  const stages = formatDetail(detail);
  const results = [];
  for (let i = 0; i < stages.length; i++) {
    const stage = stages[i];
    for (const task of stage.tasks || []) {
      if (!task.is_manual) continue;
      if (!isTaskUnsuccessful(task.status)) continue;
      let triggered = false;
      let message = '';
      try {
        const res = await startTask(task.id);
        triggered = !!(res && res.success);
        message = (res && (res.message || res.msg)) || (triggered ? '操作成功' : '触发失败');
      } catch (e) {
        message = e.message || String(e);
      }
      results.push({
        stage_index: i,
        stage_name:  stage.name,
        task_id:     task.id,
        task_name:   task.name,
        status:      task.status,
        triggered,
        message,
      });
    }
  }
  return results;
}

function formatRepos(repos) {
  // repos 是字符串数组（git URL 列表）
  return repos.map((url, i) => ({
    index:   i + 1,
    name:    url.replace(/^https?:\/\/[^/]+\//, '').replace(/\.git$/, ''),
    git_url: url,
  }));
}

function formatVariables(vars) {
  return vars.map(v => ({
    key:         v.name,
    value:       v.value ?? v.default_value ?? '',
    description: v.describe || '',
    is_ask:      v.is_ask === true,
  }));
}

/**
 * 获取任务日志
 * @param {number} taskId   task.id（来自 formatDetail 的 tasks[i].id）
 * @param {object} opts
 * @param {number} [opts.start=0]       日志起始偏移（分页用）
 * @param {string} [opts.lastStatus=''] 任务当前状态（ongoing/success/fail）
 * @param {string} [opts.script='main'] 脚本段（main / before / after）
 * @param {boolean} [opts.full=false]   true 时获取完整全量日志（full=1&raw=1&detail=1），返回纯文本
 * @param {number} [opts.pipelineId]   流水线 ID（用于构造 referer）
 * @returns {{ log, isCompleted, isCut, nextStart, lastStatus }}
 */
async function getTaskLogs(taskId, opts = {}) {
  const { start = 0, lastStatus = '', script = 'main', full = false, pipelineId = 0 } = opts;
  const referer = pipelineId ? buildReferer(pipelineId) : '';

  if (full) {
    // 全量日志模式：返回纯文本，不经过 JSON 解析
    const res = await request(`tasks/${taskId}/logs`, 'GET', null, {
      start,
      full: 1,
      raw: 1,
      detail: 1,
    }, referer);
    // full/raw 模式下 doRequest 的 catch 会将纯文本直接 resolve，res 是字符串
    const text = typeof res === 'string' ? res : (res.data?.log || JSON.stringify(res));
    return {
      log:         text,
      isCompleted: true,
      isCut:       false,
      nextStart:   null,
      lastStatus:  lastStatus,
      taskName:    '',
    };
  }

  const res = await request(`tasks/${taskId}/logs`, 'GET', null, {
    start,
    last_status: lastStatus,
    script,
  }, referer);
  const d = res.data || {};
  return {
    log:         d.log || '',
    isCompleted: d.is_completed || false,
    isCut:       d.is_cuted || false,
    nextStart:   d.next_start ?? null,
    lastStatus:  d.last_status || '',
    taskName:    d.task_name || '',
  };
}

/**
 * 通过 GitLab 合并请求信息查询关联的流水线列表
 * @param {number} projectId   GitLab 项目 ID
 * @param {number} mergeIid    合并请求 IID（MR 页面 URL 中的编号）
 * @param {string} [gitlabApp='code.sangfor.org']  GitLab 实例域名
 * @returns {Array<{name, pipeline_url}>}  仅返回流水线名称和访问链接
 */
async function getMergeRequestPipelines(projectId, mergeIid, gitlabApp = 'code.sangfor.org') {
  const body = {
    gitlab_app: gitlabApp,
    project_id: projectId,
    merge_iid:  mergeIid,
  };
  const res = await doRequest(`${GITLAB_API_BASE}/merge_rel/pipeline`, 'POST', body);
  const pipelines = res.data || [];
  return pipelines.map(p => ({
    name:         p.name,
    pipeline_url: p.pipeline_url,
    stages: (p.stage || []).map(s => ({
      name:                s.name,
      stage_id:            s.stage_id,
      pipeline_history_id: s.pipeline_history_id,
      status:              s.status,
    })),
  }));
}

/**
 * 获取任务运行时变量（实际执行时注入的环境变量）
 * @param {number} taskId   task.id
 * @returns {Array<{key, value, description}>}
 */
async function getTaskRunVariables(taskId) {
  const res = await request(`task_history_variable/list_history/${taskId}`);
  return (res.data || []).map(v => ({
    key:         v.name,
    value:       v.value || '',
    description: v.describe || '',
  }));
}

module.exports = {
  CI_BASE,
  getPipelines,
  getPipelineById,
  getPipelineHistoryList,
  getLatestHistory,
  getHistoryById,
  getPipelineDetail,
  getRepos,
  getBranches,
  getTags,
  getPipelineVariables,
  startPipeline,
  startTask,
  updateTask,
  getTaskConfig,
  getManualTasks,
  getFailedTasks,
  getFailedTaskLogs,
  startAllManualTasks,
  getMergeRequestPipelines,
  getTaskLogs,
  getTaskRunVariables,
  isTerminalStatus,
  formatPipeline,
  formatDetail,
  formatRepos,
  formatVariables,
  statusIcon,
};
