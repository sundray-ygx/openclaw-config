'use strict';

/**
 * 深信服 TD 缺陷管理系统 API 客户端
 * 支持多平台：td (td.sangfor.com) 和 cstd (cstd.sangfor.com)
 * 统一通过千流网关认证，从 ~/.qianliu/config.json 的 qianliu-gateway.token 读取
 * 格式: {"qianliu-gateway":{"token":"..."}}
 * 写操作前自动调用 sessions/current 接口推导当前用户，无需手动配置
 */

const https = require('https');
const http  = require('http');
const fs    = require('fs');
const path  = require('path');
const os    = require('os');
const { URL } = require('url');

// ── 平台配置 ─────────────────────────────────────────────────
const PLATFORM_CONFIG = {
  td:   { baseUrl: 'https://qianliu-gateway.sangfor.com/td',   configKey: 'td',   displayUrl: 'https://td.atrust.sangfor.com'   },
  cstd: { baseUrl: 'https://qianliu-gateway.sangfor.com/cstd', configKey: 'cstd', insecure: true, displayUrl: 'https://cstd.atrust.sangfor.com' },
};

// ── 读取本地配置文件 ─────────────────────────────────────────
function loadConfigFile() {
  const configPath = path.join(os.homedir(), '.qianliu', 'config.json');
  let raw;
  try {
    raw = fs.readFileSync(configPath, 'utf8');
  } catch (e) {
    throw new Error(`无法读取配置文件 ${configPath}: ${e.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (e) {
    throw new Error(`配置文件 JSON 解析失败: ${e.message}`);
  }
}

// ── 创建平台专属 API 实例 ────────────────────────────────────
function createApi(platform = 'td') {
  const platformCfg = PLATFORM_CONFIG[platform];
  if (!platformCfg) {
    const supported = Object.keys(PLATFORM_CONFIG).join(', ');
    throw new Error(`未知平台: "${platform}"，支持的平台: ${supported}`);
  }

  const cfg = loadConfigFile();
  const token = cfg?.['qianliu-gateway']?.token;
  if (!token) {
    throw new Error(`配置文件中缺少 qianliu-gateway.token 字段，请先在 https://itsm.atrust.sangfor.com/#/ticket/create?service_id=543 申请权限，开通后访问 https://ainative.sangfor.com/admin → 登录 → 右上角系统设置 → 个人设置 → 复制个人千流网关 token`);
  }

  const TD_BASE_URL = platformCfg.baseUrl;
  const API_BASE    = `${TD_BASE_URL}/${platformCfg.apiPrefix || 'api/v1'}`;

  // ── 缓存当前用户信息 ─────────────────────────────────────
  let _cachedUsername = null;
  let _cachedUserId   = null;

  async function _loadCurrentUser() {
    const res = await request('sessions/current');
    const user = res?.data || res;
    if (user?.username) _cachedUsername = user.username;
    if (user?.id)       _cachedUserId   = user.id;
  }

  async function getCurrentUsername() {
    if (_cachedUsername) return _cachedUsername;
    await _loadCurrentUser();
    return _cachedUsername || null;
  }

  async function getCurrentUserId() {
    if (_cachedUserId) return _cachedUserId;
    await _loadCurrentUser();
    return _cachedUserId || null;
  }

  // ── HTTP 请求封装 ─────────────────────────────────────────
  function request(endpoint, method = 'GET', body = null, queryParams = null) {
    return new Promise((resolve, reject) => {
      let fullUrl = endpoint.startsWith('http') ? endpoint : `${API_BASE}/${endpoint}`;
      // 将 token 作为查询参数传递（CSTD 平台要求通过 URL 参数认证）
      fullUrl += (fullUrl.includes('?') ? '&' : '?') + `token=${encodeURIComponent(token)}`;
      if (queryParams) {
        const qs = Object.entries(queryParams)
          .filter(([, v]) => v !== undefined && v !== null)
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
          .join('&');
        if (qs) fullUrl += '&' + qs;
      }

      const parsed  = new URL(fullUrl);
      const isHttps = parsed.protocol === 'https:';
      const lib     = isHttps ? https : http;

      const payload = body ? Buffer.from(JSON.stringify(body), 'utf8') : null;

      const options = {
        hostname: parsed.hostname,
        ...(parsed.port ? { port: Number(parsed.port) } : {}),
        path:     parsed.pathname + parsed.search,
        method,
        ...(isHttps && platformCfg.insecure ? { rejectUnauthorized: false } : {}),
        headers: {
          'token':         token,
          'Content-Type':  'application/json;charset=UTF-8',
          'Accept':        'application/json',
          ...(payload ? { 'Content-Length': payload.length } : {}),
        },
      };

      const req = lib.request(options, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode === 401) {
            return reject(new Error(`TD token 权限不足（401）：请检查个人账户是否有权限访问该资源。`));
          }
          if (res.statusCode === 403) {
            return reject(new Error(`网关鉴权失败（403）：当前账号未获得网关授权，请联系千流技术支持处理。`));
          }
          if (res.statusCode >= 400) {
            return reject(new Error(`API Error (${res.statusCode}): ${text}`));
          }
          try {
            const json = text ? JSON.parse(text) : {};
            if (json.success === false) {
              return reject(new Error(`业务错误: ${json.msg || JSON.stringify(json)}`));
            }
            resolve(json);
          } catch {
            resolve(text);
          }
        });
      });

      req.on('error', (e) => reject(new Error(`Network Error: ${e.message}`)));
      if (payload) req.write(payload);
      req.end();
    });
  }

  // ── API 函数 ──────────────────────────────────────────────

  async function getByKey(key) {
    const res = await request(`defect/by_key/${key}`);
    return res.data || res;
  }

  async function getById(id) {
    const res = await request(`defect/by_id/${id}`);
    return res.data || res;
  }

  async function search(keyword, opts = {}) {
    const { productId, pageNo = 1, pageSize = 25 } = opts;
    if (productId === undefined || productId === null || Number.isNaN(Number(productId))) {
      throw new Error(
        '缺少 productId：不同产品线的缺陷库不同，插件不预设默认值。' +
          '请显式传入产品 ID（如 node search.js "<关键词>" <productId>）。',
      );
    }
    const body = {
      product_id:        productId,
      origin_product_id: null,
      is_cross_product:  null,
      page_no:           pageNo,
      page_size:         pageSize,
      sort_by:           {},
      query_conditions: {
        and:            { fields: {} },
        or:             { fields: { summary: keyword } },
        not:            { fields: {} },
        cycle_analysis: {},
        handle_by_self: false,
      },
    };
    const res  = await request(`defect/es/es_search_by_fields?_t=${Date.now()}`, 'POST', body);
    const data = res.data || res;
    return data.rows !== undefined ? data : { rows: [], total: 0, ...data };
  }

  async function listMyPending(opts = {}) {
    const { pageNo = 1, pageSize = 10 } = opts;
    const assignerId = opts.assignerId ?? await getCurrentUserId();
    if (!assignerId) throw new Error('无法获取当前用户ID，请检查 token 配置');

    const body = {
      page_no:   pageNo,
      page_size: pageSize,
      query_conditions: {
        and: {
          fields: {
            assigner: assignerId,
            is_end:   ['否'],
          },
        },
      },
    };
    const res  = await request(`defect/es/es_search_by_fields?_t=${Date.now()}`, 'POST', body);
    const data = res.data || res;
    return data.rows !== undefined ? data : { rows: [], total: 0, ...data };
  }

  async function addComment(defectId, content) {
    const body = { value: `<p>${content}</p>`, local: null };
    const res  = await request(`defect/${defectId}/comment?_t=${Date.now()}`, 'POST', body);
    return res.data || res;
  }

  async function updateDefect(defectId, fields, productId) {
    const body = { defect_id: String(defectId), fields };
    if (productId) body.product_id = productId;
    const res = await request('defect', 'PUT', body);
    return res.data || res;
  }

  async function changeStatus(defectId, statusId, statusTagId, fields = {}) {
    const body = { status_id: statusId, fields };
    if (statusTagId !== undefined) body.status_tag_id = statusTagId;
    const res = await request(`defect/${defectId}/change_status`, 'POST', body);
    return res.data || res;
  }

  function getDefectUrl(key) {
    return `${platformCfg.displayUrl}/#/defect/details/${key}`;
  }

  function formatDefect(raw) {
    const f   = raw.fields || raw;
    const id  = raw.id;
    const key = f.key || raw.key;
    return {
      id,
      key,
      summary:    f.summary || '[无标题]',
      status:     (f.status   && (f.status.name   || f.status))   || '',
      severity:   (f.severity && (f.severity.name || f.severity)) || '',
      priority:   (f.priority && (f.priority.name || f.priority)) || '',
      assigner:   (f.assigner && (f.assigner.display_name || f.assigner.username || f.assigner)) || '',
      reporter:   (f.reporter && (f.reporter.display_name || f.reporter.username || f.reporter)) || '',
      created_at: f.created_at || '',
      updated_at: f.updated_at || '',
      desc:       f.desc || '',
      attachments: f.attachment || [],
      url:        key ? getDefectUrl(key) : '',
    };
  }

  // ── 下载图片和附件到本地 ──────────────────────────────────────

  /**
   * 从 HTML 内容中提取所有图片 URL
   */
  function extractImageUrls(html) {
    if (!html) return [];
    const pattern = /<img[^>]*?src=["']([^"']+)["'][^>]*?>/gi;
    const results = [];
    let match;
    while ((match = pattern.exec(html)) !== null) {
      results.push({ url: match[1], fullTag: match[0] });
    }
    return results;
  }

  /**
   * 下载单个文件到指定路径
   */
  function downloadFile(url, savePath) {
    return new Promise((resolve) => {
      // 替换域名：td.atrust.sangfor.com -> td.sangfor.com
      // cstd.atrust.sangfor.com -> cs.td.sangfor.com
      let downloadUrl = url
        .replace('td.atrust.sangfor.com', 'td.sangfor.com')
        .replace('cstd.atrust.sangfor.com', 'cs.td.sangfor.com');

      // 如果是千流网关的 URL，需要附带 token
      if (downloadUrl.includes('qianliu-gateway.sangfor.com')) {
        downloadUrl += (downloadUrl.includes('?') ? '&' : '?') + `token=${encodeURIComponent(token)}`;
      }

      const parsed  = new URL(downloadUrl);
      const isHttps = parsed.protocol === 'https:';
      const lib     = isHttps ? https : http;

      const options = {
        hostname: parsed.hostname,
        ...(parsed.port ? { port: Number(parsed.port) } : {}),
        path:     parsed.pathname + parsed.search,
        method:   'GET',
        ...(isHttps && platformCfg.insecure ? { rejectUnauthorized: false } : {}),
        headers: {
          'token':  token,
          'Accept': '*/*',
        },
      };

      const req = lib.request(options, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          // 跟随重定向
          downloadFile(res.headers.location, savePath).then(resolve);
          return;
        }
        if (res.statusCode >= 400) {
          console.error(`警告: 下载失败 ${url} (HTTP ${res.statusCode})`);
          // 消费响应体避免 socket 泄漏
          res.resume();
          resolve(false);
          return;
        }
        // 流式写入磁盘：边下载边写，避免全量缓存到内存导致大文件（如 dump zip）失败
        const writeStream = fs.createWriteStream(savePath);
        let aborted = false;
        writeStream.on('error', (e) => {
          if (aborted) return;
          aborted = true;
          console.error(`警告: 写入文件失败 ${savePath}: ${e.message}`);
          res.destroy();
          try { fs.unlinkSync(savePath); } catch (_) {}
          resolve(false);
        });
        res.on('error', (e) => {
          if (aborted) return;
          aborted = true;
          console.error(`警告: 下载失败 ${url}: ${e.message}`);
          writeStream.destroy();
          try { fs.unlinkSync(savePath); } catch (_) {}
          resolve(false);
        });
        res.pipe(writeStream);
        writeStream.on('finish', () => {
          if (aborted) return;
          resolve(true);
        });
      });

      req.on('error', (e) => {
        console.error(`警告: 下载失败 ${url}: ${e.message}`);
        resolve(false);
      });
      req.end();
    });
  }

  /**
   * 下载 desc 中的所有图片到本地目录，并替换 URL 为本地路径
   * @param {string} html - 描述的 HTML 内容
   * @param {string} outputDir - 输出目录（如 <projectRoot>/.cospowers/docs/fixbug/2025112000393）
   * @returns {{ desc: string, imageCount: number, failedImages: string[] }}
   */
  async function downloadImagesToLocal(html, outputDir) {
    if (!html) return { desc: html, imageCount: 0, failedImages: [] };

    const images = extractImageUrls(html);
    if (images.length === 0) return { desc: html, imageCount: 0, failedImages: [] };

    try {
      fs.mkdirSync(outputDir, { recursive: true });
    } catch (e) {
      console.error(`警告: 创建目录失败 ${outputDir}: ${e.message}`);
      return { desc: html, imageCount: 0, failedImages: images.map(i => i.url) };
    }

    let desc = html;
    let imageCount = 0;
    const failedImages = [];

    for (let i = 0; i < images.length; i++) {
      const { url, fullTag } = images[i];
      let ext = '';
      try {
        const parsed = new URL(url.startsWith('http') ? url : `https://td.sangfor.com${url}`);
        ext = path.extname(parsed.pathname) || '';
      } catch (e) {
        // URL 解析失败，从 URL 字符串中提取扩展名
        const match = url.match(/\.(png|jpg|jpeg|gif|bmp|svg|webp)(\?|$)/i);
        ext = match ? `.${match[1]}` : '';
      }
      if (!ext || !['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.svg', '.webp'].includes(ext.toLowerCase())) {
        ext = '.png';
      }
      const filename = `image_${i + 1}${ext}`;
      const savePath = path.join(outputDir, filename);

      const ok = await downloadFile(url, savePath);
      if (ok) {
        // 替换 src 为本地相对路径
        desc = desc.replace(fullTag, fullTag.replace(`src="${url}"`, `src="./${filename}"`).replace(`src='${url}'`, `src='./${filename}'`));
        imageCount++;
      } else {
        failedImages.push(url);
      }
    }

    return { desc, imageCount, failedImages };
  }

  /**
   * 下载附件到本地目录
   * @param {Array} attachments - 附件列表，每个元素包含 url/file_path 和 name/file_name
   * @param {string} outputDir - 输出目录
   * @returns {{ downloaded: number, failed: string[] }}
   */
  async function downloadAttachmentsToLocal(attachments, outputDir) {
    if (!attachments || !Array.isArray(attachments) || attachments.length === 0) return { downloaded: 0, failed: [] };

    try {
      fs.mkdirSync(outputDir, { recursive: true });
    } catch (e) {
      return { downloaded: 0, failed: attachments.map(a => a.name || a.file_name || 'unknown') };
    }

    let downloaded = 0;
    const failed = [];

    for (let i = 0; i < attachments.length; i++) {
      const att = attachments[i];
      const url = att.url || att.file_path || att.file_url || '';
      const origName = att.name || att.file_name || '';
      if (!url) { failed.push(origName || `attachment_${i + 1}`); continue; }

      // 用序号 + 原始扩展名生成唯一文件名，避免重名覆盖
      const ext = path.extname(origName) || path.extname(new URL(url.startsWith('http') ? url : `https://td.sangfor.com${url}`).pathname) || '';
      const filename = `attachment_${i + 1}${ext}`;
      const savePath = path.join(outputDir, filename);

      const ok = await downloadFile(url, savePath);
      if (ok) {
        downloaded++;
      } else {
        failed.push(origName || filename);
      }
    }

    return { downloaded, failed };
  }

  /**
   * 解析 TD comment 字段为评论块数组
   * comment 字符串格式："用户名1/<p>HTML1</p><br/>用户名2/<p>HTML2</p><br/>..."
   * 注意:HTML 内部也可能有 <br/>,不能简单按 <br/> 切分。
   * 锚点:每段以 "用户名/" 开头,用户名不含 < > / 字符。
   * @param {string} commentStr
   * @returns {Array<{user: string, html: string}>}
   */
  function extractCommentBlocks(commentStr) {
    if (!commentStr || typeof commentStr !== 'string') return [];
    // 匹配用户名锚点:(^|<br/>) 后跟用户名(不含 < > / 字符),再跟 /
    // 用户名:中文/字母/数字,不含 < > / 空白
    // 已知局限:锚点正则对"HTML 正文中 <br/> 后紧跟 用户名/"形态会误判为新块,
    // 即正文里出现 "<br/>张三/" 会被拆成独立评论。当前主流程容忍此误判(少见且无破坏),
    // 有意不改动正则逻辑以免引入新问题;仅保留此处说明供后续维护者知晓。
    const anchorRe = /(?:^|<br\s*\/?>)([^<>\s\/][^<>\/\r\n]*?)\//g;
    const matches = [];
    let m;
    while ((m = anchorRe.exec(commentStr)) !== null) {
      matches.push({ user: m[1].trim(), start: m.index, userLen: m[0].length });
    }
    if (matches.length === 0) {
      // 无锚点,整段作为无主评论
      const trimmed = commentStr.trim();
      return trimmed ? [{ user: '', html: trimmed }] : [];
    }
    const blocks = [];
    for (let i = 0; i < matches.length; i++) {
      const cur = matches[i];
      const contentStart = cur.start + cur.userLen;
      const contentEnd = i + 1 < matches.length ? matches[i + 1].start : commentStr.length;
      let html = commentStr.slice(contentStart, contentEnd).trim();
      // 去掉段尾的 <br/>
      html = html.replace(/<br\s*\/?>\s*$/i, '').trim();
      blocks.push({ user: cur.user, html });
    }
    return blocks;
  }

  /**
   * 下载 comment 字段中所有图片到本地,并替换 URL 为本地相对路径
   * @param {string} commentStr - TD 的 comment 原始字符串
   * @param {string} outputDir - 输出目录
   * @returns {{ comments: Array<{user, html}>, imageCount: number, failedImages: string[] }}
   */
  async function downloadCommentImagesToLocal(commentStr, outputDir) {
    if (!commentStr) return { comments: [], imageCount: 0, failedImages: [] };

    const blocks = extractCommentBlocks(commentStr);
    if (blocks.length === 0) return { comments: [], imageCount: 0, failedImages: [] };

    try {
      fs.mkdirSync(outputDir, { recursive: true });
    } catch (e) {
      console.error(`警告: 创建目录失败 ${outputDir}: ${e.message}`);
      return { comments: blocks, imageCount: 0, failedImages: [] };
    }

    let imageCount = 0;
    const failedImages = [];

    // 用全局序号命名,跨评论段连续编号,便于关联
    for (const block of blocks) {
      const images = extractImageUrls(block.html);
      for (const { url, fullTag } of images) {
        const idx = ++imageCount;
        let ext = '';
        try {
          const parsed = new URL(url.startsWith('http') ? url : `https://td.sangfor.com${url}`);
          ext = path.extname(parsed.pathname) || '';
        } catch (e) {
          const match = url.match(/\.(png|jpg|jpeg|gif|bmp|svg|webp)(\?|$)/i);
          ext = match ? `.${match[1]}` : '';
        }
        if (!ext || !['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.svg', '.webp'].includes(ext.toLowerCase())) {
          ext = '.png';
        }
        const filename = `comment_image_${idx}${ext}`;
        const savePath = path.join(outputDir, filename);

        const ok = await downloadFile(url, savePath);
        if (ok) {
          block.html = block.html
            .replace(fullTag, fullTag.replace(`src="${url}"`, `src="./${filename}"`).replace(`src='${url}'`, `src='./${filename}'`));
        } else {
          failedImages.push(url);
        }
      }
    }

    return { comments: blocks, imageCount, failedImages };
  }

  return {
    TD_BASE_URL,
    API_BASE,
    getByKey,
    getById,
    search,
    listMyPending,
    addComment,
    updateDefect,
    changeStatus,
    getDefectUrl,
    formatDefect,
    downloadImagesToLocal,
    downloadAttachmentsToLocal,
    downloadCommentImagesToLocal,
    extractCommentBlocks,
    getCurrentUsername,
    getCurrentUserId,
  };
}

// ── 默认实例（td 平台，向下兼容，惰性初始化） ────────────────
// 惰性：不在 require 时构造，避免缺少 ~/.qianliu/config.json 时整个模块加载失败
// （否则调用方仅想用 createApi('cstd') 也会被连带阻断）。
let _default = null;
function getDefaultApi() {
  if (!_default) _default = createApi('td');
  return _default;
}

// TD_BASE_URL / API_BASE 是纯字符串常量，无需读配置，保留静态导出
const TD_BASE_URL = PLATFORM_CONFIG.td.baseUrl;
const API_BASE    = `${TD_BASE_URL}/api/v1`;

module.exports = {
  // 向下兼容：全部转发到惰性构造的 td 平台默认实例。
  // 注意 formatDefect/extractCommentBlocks 逻辑上不依赖配置，但仍统一走转发口径，
  // 避免与 createApi 内部实现出现两份副本而漂移 —— 代价是首次调用会触发一次 config 加载，
  // 在无 ~/.qianliu/config.json 的环境下会抛错（正常流程中它们只在 API 响应后调用，不受影响）。
  TD_BASE_URL,
  API_BASE,
  getByKey:           (...a) => getDefaultApi().getByKey(...a),
  getById:            (...a) => getDefaultApi().getById(...a),
  search:             (...a) => getDefaultApi().search(...a),
  listMyPending:      (...a) => getDefaultApi().listMyPending(...a),
  addComment:         (...a) => getDefaultApi().addComment(...a),
  updateDefect:       (...a) => getDefaultApi().updateDefect(...a),
  changeStatus:       (...a) => getDefaultApi().changeStatus(...a),
  getDefectUrl:       (...a) => getDefaultApi().getDefectUrl(...a),
  formatDefect:       (...a) => getDefaultApi().formatDefect(...a),
  downloadImagesToLocal:        (...a) => getDefaultApi().downloadImagesToLocal(...a),
  downloadAttachmentsToLocal:   (...a) => getDefaultApi().downloadAttachmentsToLocal(...a),
  downloadCommentImagesToLocal: (...a) => getDefaultApi().downloadCommentImagesToLocal(...a),
  extractCommentBlocks:         (...a) => getDefaultApi().extractCommentBlocks(...a),
  getCurrentUsername: (...a) => getDefaultApi().getCurrentUsername(...a),
  getCurrentUserId:   (...a) => getDefaultApi().getCurrentUserId(...a),
  // 多平台支持
  createApi,
  PLATFORM_CONFIG,
};
