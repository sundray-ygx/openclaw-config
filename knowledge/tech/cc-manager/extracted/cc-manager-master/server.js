/**
 * CC Remote Control - 最小化验证 Demo
 *
 * 功能：
 * 1. PTY 管理 CC 会话
 * 2. HTTP API 查看会话和输出
 * 3. WebSocket 实时推送输出
 * 4. 简单网页界面测试
 */

// 跳过自签名证书验证（用于 localhost 开发环境）
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const https = require('https');
const express = require('express');
const { WebSocketServer } = require('ws');
const pty = require('node-pty');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const fs = require('fs');
const initSqlJs = require('sql.js');

const app = express();

// ============================================================
// SSL 证书配置
// ============================================================

const SSL_KEY_PATH = path.resolve(__dirname, 'cert/server.key');
const SSL_CERT_PATH = path.resolve(__dirname, 'cert/server.crt');

// 检查并加载 SSL 证书
let sslOptions = null;

function initSSL() {
    // 检查证书目录
    const certDir = path.resolve(__dirname, 'cert');
    if (!fs.existsSync(certDir)) {
        fs.mkdirSync(certDir, { recursive: true });
    }

    // 检查是否有现有的证书（key 和 cert 必须同时存在）
    if (fs.existsSync(SSL_KEY_PATH) && fs.existsSync(SSL_CERT_PATH)) {
        console.log('[SSL] Using existing certificate');
        return {
            key: fs.readFileSync(SSL_KEY_PATH),
            cert: fs.readFileSync(SSL_CERT_PATH)
        };
    }

    // 生成自签名证书
    console.log('[SSL] Generating self-signed certificate...');
    const { execSync } = require('child_process');

    try {
        // 使用 OpenSSL 生成自签名证书
        const keyFile = SSL_KEY_PATH;
        const certFile = SSL_CERT_PATH;

        execSync(`openssl req -x509 -newkey rsa:2048 -keyout "${keyFile}" -out "${certFile}" -days 365 -nodes -subj "/C=CN/ST=Beijing/L=Beijing/O=CCRemote/CN=localhost"`, {
            stdio: 'pipe'
        });

        console.log('[SSL] Self-signed certificate generated');
        return {
            key: fs.readFileSync(keyFile),
            cert: fs.readFileSync(certFile)
        };
    } catch (err) {
        console.warn('[SSL] Failed to generate certificate with OpenSSL:', err.message);
        console.log('[SSL] Running in HTTP mode (no SSL)');

        // 创建一个简单的自签名证书（使用 Node.js 内置功能）
        return null;
    }
}

sslOptions = initSSL();

// ============================================================
// NMC Shell 路径配置
// ============================================================

/**
 * 查找 nmc-shell.ps1 路径
 * 优先级：
 *   1. 本地 nmc-shell 目录（打包时内嵌）
 *   2. 同级 nmc-shell 目录（D:\cc-remote-ctrl 与 D:\nmc-shell 同级）
 *   3. 开发环境相对路径
 */
function findNmcShellPath() {
    const searchPaths = [
        // 打包时内嵌位置（优先）
        path.resolve(__dirname, 'nmc-shell/code/nmc-shell.ps1'),
        // 同级目录（cc-remote-ctrl 与 nmc-shell 平级放置）
        path.resolve(__dirname, '../nmc-shell/code/nmc-shell.ps1'),
        // 驱动器根目录下的 nmc-shell（D:\nmc-shell）
        path.resolve(__dirname, '../../nmc-shell/nmc-shell.ps1'),
        // 驱动器根目录下的 nmc-shell（D:\nmc-shell\code）
        path.resolve(__dirname, '../../nmc-shell/code/nmc-shell.ps1'),
        // 开发环境相对路径
        path.resolve(__dirname, '../ai_nmc_power_shell/code/nmc-shell.ps1'),
    ];

    console.log(`[NMC-Shell] __dirname: ${__dirname}`);
    for (const searchPath of searchPaths) {
        console.log(`[NMC-Shell] Checking: ${searchPath}`);
        if (fs.existsSync(searchPath)) {
            console.log(`[NMC-Shell] Found at: ${searchPath}`);
            return searchPath;
        }
    }

    return null;
}

// 全局缓存 nmc-shell 路径
let NMC_SHELL_PATH = findNmcShellPath();
if (NMC_SHELL_PATH) {
    console.log(`[NMC-Shell] Script path: ${NMC_SHELL_PATH}`);
} else {
    console.warn('[NMC-Shell] nmc-shell.ps1 not found. Please install nmc-shell to ./nmc-shell/ directory.');
}

const server = sslOptions
    ? https.createServer(sslOptions, app)
    : require('http').createServer(app);

const wss = new WebSocketServer({ server });

// [TD-keyboard_shortcut_plan_mode] 全局广播函数 - 2026-04-14
// 用于向所有连接的 WebSocket 客户端广播消息
function broadcastToAll(message) {
    const messageStr = JSON.stringify(message);
    let clientCount = 0;
    wss.clients.forEach((ws) => {
        if (ws.readyState === 1) { // WebSocket.OPEN
            ws.send(messageStr);
            clientCount++;
        }
    });
    return clientCount;
}

// ============================================================
// 会话管理
// ============================================================

const sessions = new Map(); // session_id -> Session 对象
let sessionCounter = 0;  // 用于生成默认会话名称

// ============================================================
// 配置管理
// ============================================================

// 配置文件固定为 config.json，不再区分环境
const CONFIG_FILE = path.join(__dirname, 'config.json');
let config = { };

function loadConfig() {
    try {
        if (fs.existsSync(CONFIG_FILE)) {
            config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
            console.log(`[Config] Loaded: ${CONFIG_FILE}`);
        } else {
            console.warn(`[Config] File not found: ${CONFIG_FILE}, using defaults`);
        }
    } catch (err) {
        console.error('[Config] Failed to load:', err.message);
    }
}

function saveConfig() {
    try {
        fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
    } catch (err) {
        console.error('[Config] Failed to save:', err.message);
    }
}

loadConfig();

// ============================================================
// [REQ-002/REQ-003] 任务描述文件扫描器 - 2026-04-20
// 用途：扫描会话任务描述文件，自动更新会话备注
// 原理：AI将任务摘要写入文件，服务端每10秒扫描并更新到会话remark属性
// ============================================================

const SESSION_DESC_DIR = path.join(__dirname, 'data', 'session_desc');
const SCAN_INTERVAL = 10000; // 10秒

// 确保描述文件目录存在
function ensureDescDir() {
    if (!fs.existsSync(SESSION_DESC_DIR)) {
        fs.mkdirSync(SESSION_DESC_DIR, { recursive: true });
        console.log('[SessionDesc] Created directory:', SESSION_DESC_DIR);
    }
}

// 扫描并处理描述文件
async function scanSessionDescFiles() {
    try {
        const files = fs.readdirSync(SESSION_DESC_DIR);
        const descFiles = files.filter(f => f.endsWith('_desc.txt'));

        for (const file of descFiles) {
            const filePath = path.join(SESSION_DESC_DIR, file);
            const sessionId = file.replace('_desc.txt', '');

            // 检查会话是否存在
            const session = sessions.get(sessionId);
            if (!session) {
                // 会话不存在，删除文件
                fs.unlinkSync(filePath);
                console.log(`[SessionDesc] Session ${sessionId.slice(0, 8)} not found, deleted file`);
                continue;
            }

            // 读取文件内容
            const content = fs.readFileSync(filePath, 'utf-8').trim();

            // 验证内容：空或超过100字视为无效
            if (!content || content.length > 100) {
                fs.unlinkSync(filePath);
                console.log(`[SessionDesc] Invalid content for ${sessionId.slice(0, 8)} (len=${content.length}), deleted file`);
                continue;
            }

            // 用户备注优先：如果已有用户自定义备注，跳过AI备注
            if (session.remarkSource === 'user') {
                fs.unlinkSync(filePath);
                console.log(`[SessionDesc] Session ${sessionId.slice(0, 8)} has user remark, skipped AI remark`);
                continue;
            }

            // 更新会话备注（截断到30字）
            session.remark = content.slice(0, 30);
            session.remarkSource = 'ai';

            // 持久化到数据库
            if (todoDb) {
                todoDb.updateSessionConfig(sessionId, {
                    remark: session.remark,
                    remarkSource: 'ai'
                });
            }

            // 通知前端更新
            broadcastToAll({
                type: 'session_remark_update',
                sessionId: sessionId,
                remark: session.remark,
                remarkSource: 'ai'
            });

            // 删除文件
            fs.unlinkSync(filePath);
            console.log(`[SessionDesc] Updated remark for ${sessionId.slice(0, 8)}: "${session.remark}"`);
        }
    } catch (err) {
        // 目录不存在等错误
        if (err.code !== 'ENOENT') {
            console.error('[SessionDesc] Scan error:', err.message);
        }
    }
}

// 启动扫描器
function startSessionDescScanner() {
    ensureDescDir();
    setInterval(scanSessionDescFiles, SCAN_INTERVAL);
    console.log('[SessionDesc] Scanner started, interval:', SCAN_INTERVAL, 'ms, dir:', SESSION_DESC_DIR);
}

// ============================================================
// [REQ-notify_refactor] 通知配置迁移 - 2026-04-20
// 用途：将旧的 notifyType 配置自动迁移为新的 notifyChannels 格式
// ============================================================

function buildChannelConfigFromLegacy(cfg) {
    const type = cfg.notifyType;
    if (!type || type === 'none') {
        return null;
    }
    const channel = {
        type,
        enabled: true,
        addressType: 'mapped',
        mergeWindow: cfg.notifyMergeWindow || 0,
        urlTarget: 'session',
        sessionPageType: 'pc'
    };
    // 复制渠道特有字段
    if (type === 'wecom' && cfg.webhookUrl) channel.webhookUrl = cfg.webhookUrl;
    if (type === 'dingtalk') {
        if (cfg.dingtalkWebhookUrl) channel.dingtalkWebhookUrl = cfg.dingtalkWebhookUrl;
        if (cfg.dingtalkSecret) channel.dingtalkSecret = cfg.dingtalkSecret;
    }
    if (type === 'feishu' && cfg.feishuWebhookUrl) channel.feishuWebhookUrl = cfg.feishuWebhookUrl;
    if (type === 'cc-client') {
        if (cfg.ccClientApiUrl) channel.ccClientApiUrl = cfg.ccClientApiUrl;
        if (cfg.ccClientToken) channel.ccClientToken = cfg.ccClientToken;
        if (cfg.ccClientSessionKey) channel.ccClientSessionKey = cfg.ccClientSessionKey;
    }
    if (type === 'windows' && cfg.windowsNotify) {
        channel.windowsNotify = cfg.windowsNotify;
    }
    return channel;
}

function migrateNotifyConfig() {
    // 如果有 notifyType 但没有 notifyChannels，进行迁移
    if (config.notifyType && !config.notifyChannels) {
        console.log('[Config] Migrating notify config to new format...');
        const channelConfig = buildChannelConfigFromLegacy(config);
        config.notifyChannels = channelConfig ? [channelConfig] : [];
        // 保留旧字段用于兼容，不删除
        saveConfig();
        console.log('[Config] Migration complete, notifyChannels:', config.notifyChannels.length);
    }
}

migrateNotifyConfig();

// ============================================================
// 按键映射表 - 用于脚本中的 [KEY:xxx] 语法解析
// [REQ-000] 支持键盘组合键语法 - 2026-04-13
// 用途：将会话初始化命令、前后置脚本中的 [KEY:xxx] 语法转换为终端转义序列
// ============================================================

const KEY_SEQUENCES = {
    // 特殊组合键
    'shift+tab': '\x1b[Z',

    // 方向键
    'arrow_up': '\x1b[A',
    'arrow_down': '\x1b[B',
    'arrow_right': '\x1b[C',
    'arrow_left': '\x1b[D',

    // Shift + 方向键
    'shift+arrow_up': '\x1b[1;2A',
    'shift+arrow_down': '\x1b[1;2B',
    'shift+arrow_right': '\x1b[1;2C',
    'shift+arrow_left': '\x1b[1;2D',

    // Ctrl + 方向键
    'ctrl+arrow_up': '\x1b[1;5A',
    'ctrl+arrow_down': '\x1b[1;5B',
    'ctrl+arrow_right': '\x1b[1;5C',
    'ctrl+arrow_left': '\x1b[1;5D',

    // Alt + 方向键
    'alt+arrow_up': '\x1b[1;3A',
    'alt+arrow_down': '\x1b[1;3B',
    'alt+arrow_right': '\x1b[1;3C',
    'alt+arrow_left': '\x1b[1;3D',

    // 功能键
    'enter': '\r',
    'return': '\r',
    'tab': '\t',
    'escape': '\x1b',
    'esc': '\x1b',
    'backspace': '\x08',
    'delete': '\x1b[3~',
    'insert': '\x1b[2~',
    'home': '\x1b[H',
    'end': '\x1b[F',
    'page_up': '\x1b[5~',
    'page_down': '\x1b[6~',
    'space': ' ',

    // F1-F12
    'f1': '\x1bOP',
    'f2': '\x1bOQ',
    'f3': '\x1bOR',
    'f4': '\x1bOS',
    'f5': '\x1b[15~',
    'f6': '\x1b[17~',
    'f7': '\x1b[18~',
    'f8': '\x1b[19~',
    'f9': '\x1b[20~',
    'f10': '\x1b[21~',
    'f11': '\x1b[23~',
    'f12': '\x1b[24~'
};

/**
 * 获取按键组合对应的终端转义序列
 * [REQ-000] 支持键盘组合键语法 - 2026-04-13
 * @param {string} keyCombo - 按键组合（如 "ctrl+c", "shift+tab"），已转小写
 * @returns {string|null} - 转义序列，无效返回 null
 */
function getKeySequence(keyCombo) {
    // 规范化按键组合：将修饰键排序，使顺序无关
    // 例如: "tab+shift" -> "shift+tab", "alt+ctrl+a" -> "ctrl+alt+a"
    const parts = keyCombo.split('+');

    // 定义修饰键优先级顺序
    const modifierOrder = ['ctrl', 'alt', 'shift'];
    const modifiers = [];
    const mainKeys = [];

    for (const part of parts) {
        if (modifierOrder.includes(part)) {
            modifiers.push(part);
        } else {
            mainKeys.push(part);
        }
    }

    // 按优先级排序修饰键
    modifiers.sort((a, b) => modifierOrder.indexOf(a) - modifierOrder.indexOf(b));

    // 重新组合：修饰键在前，主键在后
    const normalizedKeyCombo = [...modifiers, ...mainKeys].join('+');

    // ====== 三键组合 ======

    // Ctrl + Shift + 字母
    const ctrlShiftMatch = normalizedKeyCombo.match(/^ctrl\+shift\+([a-z])$/);
    if (ctrlShiftMatch) {
        const char = ctrlShiftMatch[1].toUpperCase();
        return '\x1b[' + char;
    }

    // Ctrl + Alt + 字母
    const ctrlAltMatch = normalizedKeyCombo.match(/^ctrl\+alt\+([a-z])$/);
    if (ctrlAltMatch) {
        const char = ctrlAltMatch[1];
        return '\x1b' + String.fromCharCode(char.charCodeAt(0) - 'a'.charCodeAt(0) + 1);
    }

    // Alt + Shift + 字母
    const altShiftMatch = normalizedKeyCombo.match(/^alt\+shift\+([a-z])$/);
    if (altShiftMatch) {
        const char = altShiftMatch[1].toUpperCase();
        return '\x1b' + char;
    }

    // Ctrl + Shift + 方向键
    const ctrlShiftArrowMatch = normalizedKeyCombo.match(/^ctrl\+shift\+(arrow_up|arrow_down|arrow_left|arrow_right)$/);
    if (ctrlShiftArrowMatch) {
        const arrowMap = { 'arrow_up': 'A', 'arrow_down': 'B', 'arrow_right': 'C', 'arrow_left': 'D' };
        return '\x1b[1;6' + arrowMap[ctrlShiftArrowMatch[1]];
    }

    // Alt + Shift + 方向键
    const altShiftArrowMatch = normalizedKeyCombo.match(/^alt\+shift\+(arrow_up|arrow_down|arrow_left|arrow_right)$/);
    if (altShiftArrowMatch) {
        const arrowMap = { 'arrow_up': 'A', 'arrow_down': 'B', 'arrow_right': 'C', 'arrow_left': 'D' };
        return '\x1b[1;4' + arrowMap[altShiftArrowMatch[1]];
    }

    // Ctrl + Alt + 方向键
    const ctrlAltArrowMatch = normalizedKeyCombo.match(/^ctrl\+alt\+(arrow_up|arrow_down|arrow_left|arrow_right)$/);
    if (ctrlAltArrowMatch) {
        const arrowMap = { 'arrow_up': 'A', 'arrow_down': 'B', 'arrow_right': 'C', 'arrow_left': 'D' };
        return '\x1b[1;7' + arrowMap[ctrlAltArrowMatch[1]];
    }

    // ====== 两键组合 ======

    // Ctrl + 字母 (ASCII 0x01 ~ 0x1A)
    const ctrlMatch = normalizedKeyCombo.match(/^ctrl\+([a-z])$/);
    if (ctrlMatch) {
        const char = ctrlMatch[1];
        return String.fromCharCode(char.charCodeAt(0) - 'a'.charCodeAt(0) + 1);
    }

    // Alt + 字母 (ESC + 字母)
    const altMatch = normalizedKeyCombo.match(/^alt\+([a-z])$/);
    if (altMatch) {
        return '\x1b' + altMatch[1];
    }

    // Shift + 字母（直接发送大写字母）
    const shiftMatch = normalizedKeyCombo.match(/^shift\+([a-z])$/);
    if (shiftMatch) {
        return shiftMatch[1].toUpperCase();
    }

    // 查找静态映射表
    if (KEY_SEQUENCES.hasOwnProperty(normalizedKeyCombo)) {
        return KEY_SEQUENCES[normalizedKeyCombo];
    }

    return null;
}

/**
 * 解析 KEY 语法，提取按键组合（统一触发前端按键模拟）
 * [TD-keyboard_shortcut_plan_mode] 所有 KEY 语法统一触发前端按键模拟 - 2026-04-14
 * @param {string} line - 脚本行内容
 * @returns {{isKey: boolean, keyCombo: string|null}} - 是否是 KEY 语法，按键组合
 */
function parseKey(line) {
    // 匹配 [KEY:xxx] 或 [key:xxx]，支持空格
    const keyPattern = /^\[KEY:\s*([a-zA-Z0-9_+]+)\s*\]$/i;
    const match = line.match(keyPattern);
    if (match) {
        return { isKey: true, keyCombo: match[1].toLowerCase() };
    }
    return { isKey: false, keyCombo: null };
}

/**
 * 解析脚本行，将 [KEY:xxx] 语法转换为终端转义序列
 * [REQ-001] 脚本解析器实现 - 2026-04-13
 * @param {string} line - 脚本行内容
 * @returns {{content: string, hasEnter: boolean}} - 要发送的内容和是否需要追加回车
 */
function parseScriptLine(line) {
    // 匹配 [KEY:xxx] 语法，支持大小写不敏感（KEY/key/Key 都可以）
    const keyPattern = /\[KEY:([a-zA-Z0-9_+]+)\]/gi;

    let hasKeySyntax = false;
    let hasExplicitEnter = false;

    // 替换所有 [KEY:xxx] 为对应的转义序列
    const content = line.replace(keyPattern, (match, keyCombo) => {
        hasKeySyntax = true;
        const sequence = getKeySequence(keyCombo.toLowerCase());

        if (sequence === null) {
            console.warn(`[ScriptParser] Unknown key: ${keyCombo}`);
            return ''; // 忽略无效按键
        }

        // 检查是否显式包含 enter
        if (keyCombo.toLowerCase() === 'enter' || keyCombo.toLowerCase() === 'return') {
            hasExplicitEnter = true;
        }

        return sequence;
    });

    // 决定是否追加回车：
    // - 纯文本行（无按键语法）：追加回车
    // - 包含按键语法的行：不追加回车（用户已显式控制）
    const hasEnter = !hasKeySyntax;

    return { content, hasEnter };
}

// ============================================================
// 待办数据库 - SQLite (sql.js)
// ============================================================

let todoDb = null;

async function initTodoDatabase() {
    const SQL = await initSqlJs();

    // 数据库文件保存在项目本地 data 目录
    const dbDir = path.join(__dirname, 'data');
    if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
    }

    // 数据库固定为 todo.db，不区分环境
    const dbPath = path.join(dbDir, 'todo.db');

    // 尝试加载现有数据库
    let dbData = null;
    if (fs.existsSync(dbPath)) {
        dbData = fs.readFileSync(dbPath);
    }

    const db = new SQL.Database(dbData);

    // 创建表结构
    // [REQ-000] 任务列表新增开发环境配置 - 2026-04-14
    // 新增 project_path 和 ai_tool 字段
    db.run(`
        CREATE TABLE IF NOT EXISTS todo_lists (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            'order' INTEGER DEFAULT 0,
            project_path TEXT DEFAULT '',
            ai_tool TEXT DEFAULT 'cc',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);

    // [REQ-000] 添加 bound_session_id 字段存储绑定关系
    // [REQ-001/003] 任务启动和进度追踪 - 2026-04-14
    // 新增 need_start, progress, claude_session_id 字段
    db.run(`
        CREATE TABLE IF NOT EXISTS todo_tasks (
            id TEXT PRIMARY KEY,
            list_id TEXT NOT NULL,
            title TEXT NOT NULL,
            type TEXT DEFAULT 'default',
            type_params TEXT,
            note TEXT,
            is_simple INTEGER DEFAULT 1,
            template_id TEXT,
            current_step INTEGER DEFAULT 0,
            completed INTEGER DEFAULT 0,
            'order' INTEGER DEFAULT 0,
            bound_session_id TEXT DEFAULT NULL,
            need_start INTEGER DEFAULT 0,
            progress TEXT DEFAULT '0',
            claude_session_id TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (list_id) REFERENCES todo_lists(id) ON DELETE CASCADE
        )
    `);

    db.run(`
        CREATE TABLE IF NOT EXISTS todo_steps (
            id TEXT PRIMARY KEY,
            task_id TEXT NOT NULL,
            title TEXT NOT NULL,
            pre_script TEXT,
            prompt TEXT,
            post_script TEXT,
            note TEXT,
            builtin_prompt TEXT,
            prompt_guide TEXT,
            auto_complete INTEGER DEFAULT 0,
            step_order INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (task_id) REFERENCES todo_tasks(id) ON DELETE CASCADE
        )
    `);

    db.run(`
        CREATE TABLE IF NOT EXISTS todo_types (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            prefix_prompt TEXT,
            icon TEXT,
            color TEXT,
            is_system INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);

    // [REQ-003] 任务模板评价表
    // 用于存储用户对任务模板的评分和反馈
    db.run(`
        CREATE TABLE IF NOT EXISTS task_ratings (
            id TEXT PRIMARY KEY,
            task_id TEXT NOT NULL,
            template_id TEXT,
            rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
            feedback TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (task_id) REFERENCES todo_tasks(id) ON DELETE CASCADE
        )
    `);

    // 会话关联列表表
    db.run(`
        CREATE TABLE IF NOT EXISTS session_lists (
            id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL,
            list_id TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (list_id) REFERENCES todo_lists(id) ON DELETE CASCADE
        )
    `);

    // 任务模板表
    db.run(`
        CREATE TABLE IF NOT EXISTS task_templates (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT,
            is_simple INTEGER DEFAULT 1,
            is_system INTEGER DEFAULT 0,
            icon TEXT,
            color TEXT,
            after_guide_action TEXT DEFAULT 'edit',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);

    // 迁移：检查并添加 after_guide_action 字段
    try {
        const columns = db.exec("PRAGMA table_info(task_templates)");
        const hasAfterGuideAction = columns[0]?.values.some(col => col[1] === 'after_guide_action');
        if (!hasAfterGuideAction) {
            db.run("ALTER TABLE task_templates ADD COLUMN after_guide_action TEXT DEFAULT 'edit'");
            console.log('[TodoDB] Added after_guide_action column to task_templates');
        }
    } catch (e) {
        console.log('[TodoDB] Column check skipped:', e.message);
    }

    // [REQ-000/001/003] 数据库迁移 - 2026-04-14
    // 检查并添加 todo_lists 新字段
    try {
        const listColumns = db.exec("PRAGMA table_info(todo_lists)");
        const listColNames = listColumns[0]?.values.map(col => col[1]) || [];

        if (!listColNames.includes('project_path')) {
            db.run("ALTER TABLE todo_lists ADD COLUMN project_path TEXT DEFAULT ''");
            console.log('[TodoDB] Added project_path column to todo_lists');
        }
        if (!listColNames.includes('ai_tool')) {
            db.run("ALTER TABLE todo_lists ADD COLUMN ai_tool TEXT DEFAULT 'cc'");
            console.log('[TodoDB] Added ai_tool column to todo_lists');
        }
    } catch (e) {
        console.log('[TodoDB] todo_lists migration skipped:', e.message);
    }

    // [REQ-001/003] 检查并添加 todo_tasks 新字段
    try {
        const taskColumns = db.exec("PRAGMA table_info(todo_tasks)");
        const taskColNames = taskColumns[0]?.values.map(col => col[1]) || [];

        if (!taskColNames.includes('need_start')) {
            db.run("ALTER TABLE todo_tasks ADD COLUMN need_start INTEGER DEFAULT 0");
            console.log('[TodoDB] Added need_start column to todo_tasks');
        }
        if (!taskColNames.includes('progress')) {
            db.run("ALTER TABLE todo_tasks ADD COLUMN progress TEXT DEFAULT '0'");
            console.log('[TodoDB] Added progress column to todo_tasks');
        }
        if (!taskColNames.includes('claude_session_id')) {
            db.run("ALTER TABLE todo_tasks ADD COLUMN claude_session_id TEXT DEFAULT ''");
            console.log('[TodoDB] Added claude_session_id column to todo_tasks');
        }
    } catch (e) {
        console.log('[TodoDB] todo_tasks migration skipped:', e.message);
    }

    // 模板步骤表
    db.run(`
        CREATE TABLE IF NOT EXISTS task_template_steps (
            id TEXT PRIMARY KEY,
            template_id TEXT NOT NULL,
            title TEXT NOT NULL,
            pre_command TEXT,
            builtin_prompt TEXT,
            prompt_guide TEXT,
            post_command TEXT,
            auto_complete INTEGER DEFAULT 0,
            step_order INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (template_id) REFERENCES task_templates(id) ON DELETE CASCADE
        )
    `);

    // [REQ-001] 模板常用提示词表 - 2026-04-21
    // 用途：存储任务模板的常用提示词，任务执行过程中可随时选用
    db.run(`
        CREATE TABLE IF NOT EXISTS template_common_prompts (
            id TEXT PRIMARY KEY,
            template_id TEXT NOT NULL,
            content TEXT NOT NULL,
            scenario TEXT,
            display_order INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (template_id) REFERENCES task_templates(id) ON DELETE CASCADE
        )
    `);

    // [REQ-003] 会话通用提示词表 - 2026-04-21
    // 用途：存储会话级别的通用提示词，任何地方可见
    db.run(`
        CREATE TABLE IF NOT EXISTS session_common_prompts (
            id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL,
            content TEXT NOT NULL,
            scenario TEXT,
            display_order INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
        )
    `);

    // 会话配置表 - 用于持久化会话配置
    // [REQ-004] 新增 remark 和 remark_source 字段 - 2026-04-20
    db.run(`
        CREATE TABLE IF NOT EXISTS session_configs (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            project_path TEXT NOT NULL,
            init_commands TEXT,
            notify_on_complete INTEGER DEFAULT 0,
            remark TEXT,
            remark_source TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);

    // 插入预设类型
    const typesCount = db.exec("SELECT COUNT(*) FROM todo_types WHERE is_system = 1")[0]?.values[0]?.[0] || 0;
    if (typesCount === 0) {
        const now = new Date().toISOString();
        db.run(`INSERT INTO todo_types (id, name, prefix_prompt, icon, color, is_system, created_at) VALUES
            ('requirement', '需求', '/nmc-spec-developer 新需求，不复用旧spec目录。', 'file-text', '#3b82f6', 1, ?),
            ('bug', 'Bug', '/nmc-td-analysist ', 'bug', '#ef4444', 1, ?),
            ('project', '项目[待拆解]', NULL, 'folder', '#f59e0b', 1, ?)`, [now, now, now]);
    }

    // 插入系统内置模板
    const templatesCount = db.exec("SELECT COUNT(*) FROM task_templates WHERE is_system = 1")[0]?.values[0]?.[0] || 0;
    if (templatesCount === 0) {
        const now = new Date().toISOString();
        // 插入模板
        db.run(`INSERT INTO task_templates (id, name, description, is_simple, is_system, icon, color, created_at) VALUES
            ('quick-task', '快速任务', '快速创建任务追踪会话用途', 1, 1, 'zap', '#22c55e', ?),
            ('bug-fix', 'Bug修复', '采用 nmc-td-analysist 进行 TD 修复', 1, 1, 'bug', '#ef4444', ?),
            ('simple-requirement', '简易需求开发', '采用 nmc-spec-developer skill 进行简易需求开发', 1, 1, 'file-text', '#3b82f6', ?),
            ('ui-optimize', 'UI优化', '采用 frontend-design skill 进行页面美化', 1, 1, 'palette', '#8b5cf6', ?)`, [now, now, now, now]);

        // 插入模板步骤
        db.run(`INSERT INTO task_template_steps (id, template_id, title, pre_command, builtin_prompt, prompt_guide, post_command, auto_complete, step_order, created_at) VALUES
            (?, 'quick-task', '快速任务', NULL, NULL, '请输入你想做的事', NULL, 0, 0, ?),
            (?, 'bug-fix', '修复TD', NULL, '/nmc-td-analysist 修复本TD，问题为:', '请输入具体问题描述...', NULL, 0, 0, ?),
            (?, 'simple-requirement', '开发需求', NULL, '/nmc-spec-developer 用新spec目录实现本需求，需求为:', '请输入需求描述...', NULL, 0, 0, ?),
            (?, 'simple-requirement', '设计测试用例', NULL, '/nmc-lt-testcase 设计测试点与测试用例，覆盖本次spec需求，利用python playwright\\go api这两套框架功能覆盖本次开发需求', '请确认测试用例覆盖范围...', NULL, 0, 1, ?),
            (?, 'ui-optimize', '优化UI', NULL, '/frontend-design 存在页面效果不佳，需优化。优化点如下:', '请输入优化点...', NULL, 0, 0, ?)`,
            [uuidv4(), now, uuidv4(), now, uuidv4(), now, uuidv4(), now, uuidv4(), now]);

        // 系统内置模板默认直接完成任务创建
        db.run("UPDATE task_templates SET after_guide_action = 'complete' WHERE is_system = 1");
    }

    // 迁移：确保已存在的系统模板 after_guide_action 为 'complete'
    try {
        db.run("UPDATE task_templates SET after_guide_action = 'complete' WHERE is_system = 1 AND (after_guide_action IS NULL OR after_guide_action != 'complete')");
        console.log('[TodoDB] Ensured system templates have after_guide_action = complete');
    } catch (e) {
        console.log('[TodoDB] Migration skipped:', e.message);
    }

    // 迁移：修复系统模板步骤的 builtin_prompt 和 prompt_guide
    try {
        const bugFixStep = db.exec("SELECT builtin_prompt, prompt_guide FROM task_template_steps WHERE template_id = 'bug-fix' LIMIT 1");
        if (bugFixStep.length > 0 && bugFixStep[0].values.length > 0) {
            const row = bugFixStep[0].values[0];
            const builtinPrompt = row[0];
            const promptGuide = row[1];

            // 如果 builtin_prompt 为空或格式不对，重新插入正确的数据
            if (!builtinPrompt || !builtinPrompt.startsWith('/nmc') || !promptGuide) {
                const now = new Date().toISOString();
                db.run("DELETE FROM task_template_steps WHERE template_id IN ('quick-task', 'bug-fix', 'simple-requirement', 'ui-optimize')");
                db.run(`INSERT INTO task_template_steps (id, template_id, title, pre_command, builtin_prompt, prompt_guide, post_command, auto_complete, step_order, created_at) VALUES
                    (?, 'quick-task', '快速任务', NULL, NULL, '请输入你想做的事', NULL, 0, 0, ?),
                    (?, 'bug-fix', '修复TD', NULL, '/nmc-td-analysist 修复本TD，问题为:', '请输入具体问题描述...', NULL, 0, 0, ?),
                    (?, 'simple-requirement', '开发需求', NULL, '/nmc-spec-developer 用新spec目录实现本需求，需求为:', '请输入需求描述...', NULL, 0, 0, ?),
                    (?, 'simple-requirement', '设计测试用例', NULL, '/nmc-lt-testcase 设计测试点与测试用例，覆盖本次spec需求，利用python playwright\\go api这两套框架功能覆盖本次开发需求', '请确认测试用例覆盖范围...', NULL, 0, 1, ?),
                    (?, 'ui-optimize', '优化UI', NULL, '/frontend-design 存在页面效果不佳，需优化。优化点如下:', '请输入优化点...', NULL, 0, 0, ?)`,
                    [uuidv4(), now, uuidv4(), now, uuidv4(), now, uuidv4(), now, uuidv4(), now]);
                console.log('[TodoDB] Fixed system template steps');
            }
        }
    } catch (e) {
        console.log('[TodoDB] Template steps migration skipped:', e.message);
    }

    // [REQ-quick-task] 迁移：添加"快速任务"内置模板 - 2026-04-18
    // 用途：快速创建任务追踪会话用途，只有引导提示词，没有内置提示词
    try {
        const quickTaskExists = db.exec("SELECT 1 FROM task_templates WHERE id = 'quick-task'");
        if (quickTaskExists.length === 0 || quickTaskExists[0].values.length === 0) {
            const now = new Date().toISOString();
            // 插入模板
            db.run(`INSERT INTO task_templates (id, name, description, is_simple, is_system, icon, color, after_guide_action, created_at) VALUES
                ('quick-task', '快速任务', '快速创建任务追踪会话用途', 1, 1, 'zap', '#22c55e', 'complete', ?)`, [now]);
            // 插入步骤（只有引导提示词，没有内置提示词）
            db.run(`INSERT INTO task_template_steps (id, template_id, title, pre_command, builtin_prompt, prompt_guide, post_command, auto_complete, step_order, created_at) VALUES
                (?, 'quick-task', '快速任务', NULL, NULL, '请输入你想做的事', NULL, 0, 0, ?)`, [uuidv4(), now]);
            console.log('[TodoDB] Added quick-task template');
        }
    } catch (e) {
        console.log('[TodoDB] Quick-task template migration skipped:', e.message);
    }

    // 迁移：添加 template_name 字段用于存储模板名称快照
    try {
        const taskColumns = db.exec("PRAGMA table_info(todo_tasks)");
        const hasTemplateName = taskColumns[0]?.values.some(col => col[1] === 'template_name');
        if (!hasTemplateName) {
            db.run("ALTER TABLE todo_tasks ADD COLUMN template_name TEXT");
            console.log('[TodoDB] Added template_name column to todo_tasks');
        }
    } catch (e) {
        console.log('[TodoDB] template_name migration skipped:', e.message);
    }

    // [TD-task_list_move_issue] 迁移：添加 bound_session_id 字段用于任务绑定
    try {
        const taskColumns = db.exec("PRAGMA table_info(todo_tasks)");
        const hasBoundSessionId = taskColumns[0]?.values.some(col => col[1] === 'bound_session_id');
        if (!hasBoundSessionId) {
            db.run("ALTER TABLE todo_tasks ADD COLUMN bound_session_id TEXT DEFAULT NULL");
            console.log('[TodoDB] Added bound_session_id column to todo_tasks');
        }
    } catch (e) {
        console.log('[TodoDB] bound_session_id migration skipped:', e.message);
    }

    // [REQ-001] 迁移：为 todo_lists 添加 is_default 和 is_system 字段 - 2026-04-11
    // 用途：支持默认列表机制，确保所有会话都有可引用的列表
    try {
        const listColumns = db.exec("PRAGMA table_info(todo_lists)");
        const hasIsDefault = listColumns[0]?.values.some(col => col[1] === 'is_default');
        const hasIsSystem = listColumns[0]?.values.some(col => col[1] === 'is_system');

        if (!hasIsDefault) {
            db.run("ALTER TABLE todo_lists ADD COLUMN is_default INTEGER DEFAULT 0");
            console.log('[TodoDB] Added is_default column to todo_lists');
        }
        if (!hasIsSystem) {
            db.run("ALTER TABLE todo_lists ADD COLUMN is_system INTEGER DEFAULT 0");
            console.log('[TodoDB] Added is_system column to todo_lists');
        }
    } catch (e) {
        console.log('[TodoDB] is_default/is_system migration skipped:', e.message);
    }

    // [REQ-004] 迁移：为 session_configs 添加 remark 和 remark_source 字段 - 2026-04-20
    // 用途：支持会话备注功能，存储用户自定义或AI生成的任务描述
    try {
        const sessionColumns = db.exec("PRAGMA table_info(session_configs)");
        const hasRemark = sessionColumns[0]?.values.some(col => col[1] === 'remark');
        const hasRemarkSource = sessionColumns[0]?.values.some(col => col[1] === 'remark_source');

        if (!hasRemark) {
            db.run("ALTER TABLE session_configs ADD COLUMN remark TEXT");
            console.log('[TodoDB] Added remark column to session_configs');
        }
        if (!hasRemarkSource) {
            db.run("ALTER TABLE session_configs ADD COLUMN remark_source TEXT");
            console.log('[TodoDB] Added remark_source column to session_configs');
        }

    // [REQ-simple-requirement-testcase] 迁移：为 simple-requirement 模板添加第二步测试用例设计 - 2026-04-20
    // 用途：简易需求开发模板从单步变为两步，第二步调用 /nmc-lt-testcase
    try {
        const simpleReqSteps = db.exec("SELECT COUNT(*) FROM task_template_steps WHERE template_id = 'simple-requirement'");
        const stepCount = simpleReqSteps[0]?.values[0]?.[0] || 0;
        if (stepCount === 1) {
            const now = new Date().toISOString();
            db.run(`INSERT INTO task_template_steps (id, template_id, title, pre_command, builtin_prompt, prompt_guide, post_command, auto_complete, step_order, created_at) VALUES
                (?, 'simple-requirement', '设计测试用例', NULL, '/nmc-lt-testcase 设计测试点与测试用例，覆盖本次spec需求，利用python playwright\\go api这两套框架功能覆盖本次开发需求', '请确认测试用例覆盖范围...', NULL, 0, 1, ?)`,
                [uuidv4(), now]);
            console.log('[TodoDB] Added testcase step for simple-requirement template');
        }
    } catch (e) {
        console.log('[TodoDB] simple-requirement testcase step migration skipped:', e.message);
    }
    } catch (e) {
        console.log('[TodoDB] remark/remark_source migration skipped:', e.message);
    }

    // [REQ-001] 创建默认列表（如不存在）- 2026-04-11
    // 用途：确保系统始终有一个默认列表供新会话绑定
    try {
        const defaultListExists = db.exec("SELECT 1 FROM todo_lists WHERE is_default = 1");
        if (defaultListExists.length === 0 || defaultListExists[0].values.length === 0) {
            const now = new Date().toISOString();
            db.run(`INSERT INTO todo_lists (id, name, is_default, is_system, 'order', created_at)
                    VALUES ('default-list', '默认', 1, 1, 0, ?)`, [now]);
            console.log('[TodoDB] Created default list');
        }
    } catch (e) {
        console.log('[TodoDB] Default list creation skipped:', e.message);
    }

    // [REQ-001] 迁移老会话数据 - 关联到默认列表 - 2026-04-11
    // 用途：确保未绑定列表的老会话自动关联到默认列表
    try {
        const defaultList = db.exec("SELECT id FROM todo_lists WHERE is_default = 1 LIMIT 1");
        if (defaultList.length > 0 && defaultList[0].values.length > 0) {
            const defaultListId = defaultList[0].values[0][0];

            // 查找未绑定列表的会话
            const unboundSessions = db.exec(`
                SELECT sc.id FROM session_configs sc
                WHERE sc.id NOT IN (SELECT session_id FROM session_lists)
            `);

            if (unboundSessions.length > 0 && unboundSessions[0].values.length > 0) {
                const now = new Date().toISOString();
                for (const row of unboundSessions[0].values) {
                    const sessionId = row[0];
                    const id = uuidv4();
                    db.run(`INSERT INTO session_lists (id, session_id, list_id, created_at)
                            VALUES (?, ?, ?, ?)`, [id, sessionId, defaultListId, now]);
                }
                console.log(`[TodoDB] Migrated ${unboundSessions[0].values.length} sessions to default list`);
            }
        }
    } catch (e) {
        console.log('[TodoDB] Session migration skipped:', e.message);
    }

    // 保存数据库
    const data = db.export();
    fs.writeFileSync(dbPath, Buffer.from(data));

    console.log(`[TodoDB] Database initialized: ${dbPath}`);

    return {
        db,
        dbPath,
        // 保存数据库
        save() {
            const data = this.db.export();
            fs.writeFileSync(this.dbPath, Buffer.from(data));
        },
        // 获取所有列表
        getLists() {
            const result = this.db.exec('SELECT * FROM todo_lists ORDER BY "order", created_at');
            if (result.length === 0) return [];
            const columns = result[0].columns;
            return result[0].values.map(row => {
                const obj = {};
                columns.forEach((col, i) => obj[col] = row[i]);
                return obj;
            });
        },
        // [REQ-000] 创建列表，支持项目路径和AI工具 - 2026-04-14
        createList(name, projectPath, aiTool) {
            const id = uuidv4();
            const now = new Date().toISOString();
            const orderResult = this.db.exec("SELECT COALESCE(MAX('order'), -1) + 1 FROM todo_lists");
            const order = orderResult[0]?.values[0]?.[0] || 0;
            const project_path = projectPath || '';
            const ai_tool = aiTool || 'cc';
            this.db.run("INSERT INTO todo_lists (id, name, 'order', project_path, ai_tool, created_at) VALUES (?, ?, ?, ?, ?, ?)", [id, name, order, project_path, ai_tool, now]);
            this.save();
            return { id, name, order, project_path, ai_tool, created_at: now };
        },
        // [REQ-000] 更新列表，支持项目路径和AI工具 - 2026-04-14
        updateList(id, name, projectPath, aiTool) {
            // 获取当前列表信息
            const currentList = this.db.exec("SELECT project_path, ai_tool FROM todo_lists WHERE id = ?", [id]);
            let clearSessionIds = false;

            if (currentList.length > 0 && currentList[0].values.length > 0) {
                const current = currentList[0].values[0];
                const currentProjectPath = current[0] || '';
                const currentAiTool = current[1] || 'cc';

                // 如果项目路径或AI工具变更，清空该列表下所有任务的会话ID
                if ((projectPath !== undefined && projectPath !== currentProjectPath) ||
                    (aiTool !== undefined && aiTool !== currentAiTool)) {
                    clearSessionIds = true;
                }
            }

            // 更新列表
            if (projectPath !== undefined && aiTool !== undefined) {
                this.db.run("UPDATE todo_lists SET name = ?, project_path = ?, ai_tool = ? WHERE id = ?", [name, projectPath, aiTool, id]);
            } else {
                this.db.run("UPDATE todo_lists SET name = ? WHERE id = ?", [name, id]);
            }

            // 清空任务会话ID
            if (clearSessionIds) {
                this.db.run("UPDATE todo_tasks SET claude_session_id = '' WHERE list_id = ?", [id]);
                console.log(`[REQ-000] Cleared claude_session_id for tasks in list ${id}`);
            }

            this.save();
        },
        // [REQ-000] 更新列表配置（仅更新配置字段）- 2026-04-14
        updateListConfig(id, projectPath, aiTool) {
            // 获取当前列表信息
            const currentList = this.db.exec("SELECT project_path, ai_tool FROM todo_lists WHERE id = ?", [id]);

            if (currentList.length > 0 && currentList[0].values.length > 0) {
                const current = currentList[0].values[0];
                const currentProjectPath = current[0] || '';
                const currentAiTool = current[1] || 'cc';

                // 如果项目路径或AI工具变更，清空该列表下所有任务的会话ID
                if ((projectPath !== undefined && projectPath !== currentProjectPath) ||
                    (aiTool !== undefined && aiTool !== currentAiTool)) {
                    this.db.run("UPDATE todo_tasks SET claude_session_id = '' WHERE list_id = ?", [id]);
                    console.log(`[REQ-000] Cleared claude_session_id for tasks in list ${id} (config update)`);
                }
            }

            this.db.run("UPDATE todo_lists SET project_path = ?, ai_tool = ? WHERE id = ?", [projectPath || '', aiTool || 'cc', id]);
            this.save();
        },
        // [REQ-002] 重排序列表顺序 - 2026-04-08
        reorderLists(order) {
            order.forEach((listId, index) => {
                this.db.run('UPDATE todo_lists SET "order" = ? WHERE id = ?', [index, listId]);
            });
            this.save();
        },
        // 删除列表（级联删除关联任务和步骤）
        deleteList(id) {
            // [REQ-001] 检查是否为默认列表 - 2026-04-11
            // 默认列表不可删除，确保所有会话都有可引用的列表
            const list = this.db.exec("SELECT is_default, name FROM todo_lists WHERE id = ?", [id]);
            if (list.length > 0 && list[0].values.length > 0) {
                const isDefault = list[0].values[0][0];
                if (isDefault === 1) {
                    return { success: false, error: "默认列表不可删除" };
                }
            }
            // [TD-2026-04-08] 先获取该列表下所有任务，删除任务的步骤
            const tasks = this.db.exec('SELECT id FROM todo_tasks WHERE list_id = ?', [id]);
            if (tasks.length > 0 && tasks[0].values.length > 0) {
                for (const row of tasks[0].values) {
                    const taskId = row[0];
                    this.db.run("DELETE FROM todo_steps WHERE task_id = ?", [taskId]);
                }
            }
            // 删除列表下的所有任务
            this.db.run("DELETE FROM todo_tasks WHERE list_id = ?", [id]);
            // 删除列表
            this.db.run("DELETE FROM todo_lists WHERE id = ?", [id]);
            this.save();
            return { success: true };
        },
        // [REQ-001] 获取默认列表 - 2026-04-11
        // 用途：新建会话时自动绑定默认列表
        getDefaultList() {
            const result = this.db.exec("SELECT * FROM todo_lists WHERE is_default = 1 LIMIT 1");
            if (result.length === 0 || result[0].values.length === 0) return null;
            const columns = result[0].columns;
            const row = result[0].values[0];
            const obj = {};
            columns.forEach((col, i) => obj[col] = row[i]);
            return obj;
        },
        // 检查列表是否存在
        listExists(id) {
            const result = this.db.exec("SELECT 1 FROM todo_lists WHERE id = ?", [id]);
            return result.length > 0 && result[0].values.length > 0;
        },
        // 获取任务
        getTasks(listId) {
            const sql = listId
                ? 'SELECT * FROM todo_tasks WHERE list_id = ? ORDER BY "order", created_at'
                : 'SELECT * FROM todo_tasks ORDER BY "order", created_at';
            const result = listId
                ? this.db.exec(sql, [listId])
                : this.db.exec(sql);
            if (result.length === 0) return [];
            const columns = result[0].columns;
            return result[0].values.map(row => {
                const obj = {};
                columns.forEach((col, i) => obj[col] = row[i]);
                return obj;
            });
        },
        // [REQ-003] 获取单个任务
        getTask(taskId) {
            const result = this.db.exec('SELECT * FROM todo_tasks WHERE id = ?', [taskId]);
            if (result.length === 0 || result[0].values.length === 0) return null;
            const columns = result[0].columns;
            const row = result[0].values[0];
            const obj = {};
            columns.forEach((col, i) => obj[col] = row[i]);
            return obj;
        },
        // 创建任务
        // [TD-terminal_task_create_logic] 增加 boundSessionId 参数 - 2026-04-11
        createTask(listId, title, type = 'default', isSimple = 1, note = '', typeParams = null, templateId = null, templateName = null, boundSessionId = null) {
            const id = uuidv4();
            const now = new Date().toISOString();
            const orderResult = this.db.exec("SELECT COALESCE(MAX('order'), -1) + 1 FROM todo_tasks WHERE list_id = ?", [listId]);
            const order = orderResult[0]?.values[0]?.[0] || 0;
            this.db.run(`INSERT INTO todo_tasks (id, list_id, title, type, type_params, note, is_simple, template_id, template_name, bound_session_id, 'order', created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [id, listId, title, type, typeParams, note, isSimple, templateId, templateName, boundSessionId, order, now]);
            this.save();
            return { id, list_id: listId, title, type, type_params: typeParams, note, is_simple: isSimple, template_id: templateId, template_name: templateName, bound_session_id: boundSessionId, current_step: 0, completed: 0, order, created_at: now };
        },
        // 更新任务
        updateTask(id, updates) {
            const fields = [];
            const values = [];
            if (updates.title !== undefined) { fields.push('title = ?'); values.push(updates.title); }
            if (updates.type !== undefined) { fields.push('type = ?'); values.push(updates.type); }
            if (updates.note !== undefined) { fields.push('note = ?'); values.push(updates.note); }
            if (updates.current_step !== undefined) { fields.push('current_step = ?'); values.push(updates.current_step); }
            if (updates.completed !== undefined) { fields.push('completed = ?'); values.push(updates.completed); }
            if (updates.template_id !== undefined) { fields.push('template_id = ?'); values.push(updates.template_id); }
            if (fields.length === 0) return;
            values.push(id);
            this.db.run(`UPDATE todo_tasks SET ${fields.join(', ')} WHERE id = ?`, values);
            this.save();
        },
        // 删除任务（级联删除关联步骤）
        deleteTask(id) {
            // [TD-2026-04-08] 先删除任务的步骤
            this.db.run("DELETE FROM todo_steps WHERE task_id = ?", [id]);
            // 删除任务
            this.db.run("DELETE FROM todo_tasks WHERE id = ?", [id]);
            this.save();
        },
        // 检查任务是否存在
        taskExists(id) {
            const result = this.db.exec("SELECT 1 FROM todo_tasks WHERE id = ?", [id]);
            return result.length > 0 && result[0].values.length > 0;
        },
        // 移动任务
        moveTask(id, direction) {
            // 获取当前任务
            const taskResult = this.db.exec('SELECT id, list_id FROM todo_tasks WHERE id = ?', [id]);
            if (taskResult.length === 0 || taskResult[0].values.length === 0) return false;

            const listId = taskResult[0].values[0][1];

            // 获取同列表所有任务 ID（按 order, created_at 排序）
            const allTasksResult = this.db.exec('SELECT id FROM todo_tasks WHERE list_id = ? ORDER BY "order", created_at', [listId]);
            if (allTasksResult.length === 0) return false;

            const taskIds = allTasksResult[0].values.map(row => row[0]);
            const currentIndex = taskIds.indexOf(id);

            if (currentIndex === -1) return false;

            // 计算新的顺序
            let newOrder = [...taskIds];

            if (direction === 'top' && currentIndex > 0) {
                // 置顶：移到最前面
                newOrder.splice(currentIndex, 1);
                newOrder.unshift(id);
            } else if (direction === 'up' && currentIndex > 0) {
                // 上移：与前一个交换
                [newOrder[currentIndex], newOrder[currentIndex - 1]] = [newOrder[currentIndex - 1], newOrder[currentIndex]];
            } else if (direction === 'down' && currentIndex < newOrder.length - 1) {
                // 下移：与后一个交换
                [newOrder[currentIndex], newOrder[currentIndex + 1]] = [newOrder[currentIndex + 1], newOrder[currentIndex]];
            } else {
                // 无需移动
                return true;
            }

            // 批量更新所有任务的 order 值
            newOrder.forEach((taskId, index) => {
                this.db.run('UPDATE todo_tasks SET "order" = ? WHERE id = ?', [index, taskId]);
            });

            this.save();
            return true;
        },
        // 获取步骤
        getSteps(taskId) {
            const result = this.db.exec("SELECT * FROM todo_steps WHERE task_id = ? ORDER BY step_order", [taskId]);
            if (result.length === 0) return [];
            const columns = result[0].columns;
            return result[0].values.map(row => {
                const obj = {};
                columns.forEach((col, i) => obj[col] = row[i]);
                return obj;
            });
        },
        // 创建步骤
        createStep(taskId, title, preScript = null, prompt = null, postScript = null, note = '', builtinPrompt = null, promptGuide = null, autoComplete = 0) {
            const id = uuidv4();
            const now = new Date().toISOString();
            const orderResult = this.db.exec("SELECT COALESCE(MAX(step_order), -1) + 1 FROM todo_steps WHERE task_id = ?", [taskId]);
            const stepOrder = orderResult[0]?.values[0]?.[0] || 0;
            this.db.run(`INSERT INTO todo_steps (id, task_id, title, pre_script, prompt, post_script, note, builtin_prompt, prompt_guide, auto_complete, step_order, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [id, taskId, title, preScript, prompt, postScript, note, builtinPrompt, promptGuide, autoComplete, stepOrder, now]);
            this.save();
            return { id, task_id: taskId, title, pre_script: preScript, prompt, post_script: postScript, note, builtin_prompt: builtinPrompt, prompt_guide: promptGuide, auto_complete: autoComplete, step_order: stepOrder, created_at: now };
        },
        // 更新步骤
        updateStep(id, updates) {
            const fields = [];
            const values = [];
            if (updates.title !== undefined) { fields.push('title = ?'); values.push(updates.title); }
            if (updates.pre_script !== undefined) { fields.push('pre_script = ?'); values.push(updates.pre_script); }
            if (updates.prompt !== undefined) { fields.push('prompt = ?'); values.push(updates.prompt); }
            if (updates.post_script !== undefined) { fields.push('post_script = ?'); values.push(updates.post_script); }
            if (updates.note !== undefined) { fields.push('note = ?'); values.push(updates.note); }
            if (updates.builtin_prompt !== undefined) { fields.push('builtin_prompt = ?'); values.push(updates.builtin_prompt); }
            if (updates.prompt_guide !== undefined) { fields.push('prompt_guide = ?'); values.push(updates.prompt_guide); }
            if (updates.auto_complete !== undefined) { fields.push('auto_complete = ?'); values.push(updates.auto_complete ? 1 : 0); }
            if (fields.length === 0) return;
            values.push(id);
            this.db.run(`UPDATE todo_steps SET ${fields.join(', ')} WHERE id = ?`, values);
            this.save();
        },
        // 删除步骤
        deleteStep(id) {
            this.db.run("DELETE FROM todo_steps WHERE id = ?", [id]);
            this.save();
        },
        // 检查步骤是否存在
        stepExists(id) {
            const result = this.db.exec("SELECT 1 FROM todo_steps WHERE id = ?", [id]);
            return result.length > 0 && result[0].values.length > 0;
        },
        // 获取类型
        getTypes() {
            const result = this.db.exec("SELECT * FROM todo_types ORDER BY is_system DESC, name");
            if (result.length === 0) return [];
            const columns = result[0].columns;
            return result[0].values.map(row => {
                const obj = {};
                columns.forEach((col, i) => obj[col] = row[i]);
                return obj;
            });
        },
        // [TD-2026-04-08] 获取单个类型
        getType(typeId) {
            const result = this.db.exec("SELECT * FROM todo_types WHERE id = ?", [typeId]);
            if (result.length === 0 || result[0].values.length === 0) return null;
            const columns = result[0].columns;
            const row = result[0].values[0];
            const obj = {};
            columns.forEach((col, i) => obj[col] = row[i]);
            return obj;
        },
        // ========== 会话任务绑定方法 ==========
        // [REQ-002] 获取会话绑定的任务
        getBoundTask(sessionId) {
            const result = this.db.exec(`
                SELECT t.*, l.name as list_name
                FROM todo_tasks t
                LEFT JOIN todo_lists l ON t.list_id = l.id
                WHERE t.bound_session_id = ?
                LIMIT 1
            `, [sessionId]);

            if (result.length === 0 || result[0].values.length === 0) return null;

            const columns = result[0].columns;
            const row = result[0].values[0];
            const task = {};
            columns.forEach((col, i) => task[col] = row[i]);

            // 添加步骤信息
            task.steps = this.getSteps(task.id);

            return task;
        },
        // [REQ-003] 绑定任务到会话
        bindTask(sessionId, taskId) {
            // 检查任务是否已被其他会话绑定
            const existing = this.db.exec(
                "SELECT bound_session_id FROM todo_tasks WHERE id = ?",
                [taskId]
            );

            if (existing.length > 0 && existing[0].values.length > 0) {
                const boundSessionId = existing[0].values[0][0];
                if (boundSessionId && boundSessionId !== sessionId) {
                    return { error: 'task_already_bound', boundSessionId };
                }
            }

            // 更新绑定关系
            this.db.run(
                "UPDATE todo_tasks SET bound_session_id = ? WHERE id = ?",
                [sessionId, taskId]
            );
            this.save();

            return { success: true };
        },
        // [REQ-003] 解绑任务
        unbindTask(sessionId, taskId) {
            // 验证任务确实绑定到该会话
            const existing = this.db.exec(
                "SELECT bound_session_id FROM todo_tasks WHERE id = ?",
                [taskId]
            );

            if (existing.length > 0 && existing[0].values.length > 0) {
                const boundSessionId = existing[0].values[0][0];
                if (boundSessionId === sessionId) {
                    this.db.run(
                        "UPDATE todo_tasks SET bound_session_id = NULL WHERE id = ?",
                        [taskId]
                    );
                    this.save();
                }
            }

            return { success: true };
        },
        // [TD-2026-04-08] 根据任务ID解绑（不关心会话ID）
        unbindTaskByTaskId(taskId) {
            this.db.run(
                "UPDATE todo_tasks SET bound_session_id = NULL WHERE id = ?",
                [taskId]
            );
            this.save();
            return { success: true };
        },
        // ========== 会话关联列表方法 ==========
        // [REQ-000] 获取会话绑定的列表（返回单一列表或 null）
        getSessionLists(sessionId) {
            const result = this.db.exec(`
                SELECT sl.*, l.name as list_name
                FROM session_lists sl
                JOIN todo_lists l ON sl.list_id = l.id
                WHERE sl.session_id = ?
                ORDER BY sl.created_at DESC
                LIMIT 1
            `, [sessionId]);
            if (result.length === 0 || result[0].values.length === 0) return null;
            const columns = result[0].columns;
            const row = result[0].values[0];
            const obj = {};
            columns.forEach((col, i) => obj[col] = row[i]);
            return obj;
        },
        // [REQ-000] 关联列表到会话（一对一约束）
        linkListToSession(sessionId, listId) {
            // 先删除该会话的所有旧绑定，确保一对一关系
            this.db.run("DELETE FROM session_lists WHERE session_id = ?", [sessionId]);

            // 再插入新绑定
            const id = uuidv4();
            const now = new Date().toISOString();
            this.db.run("INSERT INTO session_lists (id, session_id, list_id, created_at) VALUES (?, ?, ?, ?)",
                [id, sessionId, listId, now]);
            this.save();
            return { id, session_id: sessionId, list_id: listId, created_at: now };
        },
        // 取消关联列表
        unlinkListFromSession(sessionId, listId) {
            this.db.run("DELETE FROM session_lists WHERE session_id = ? AND list_id = ?", [sessionId, listId]);
            this.save();
        },
        // [REQ-006] 获取会话关联列表下的所有任务（用于任务选择器）
        getSessionListTasks(sessionId) {
            const result = this.db.exec(`
                SELECT t.*, l.name as list_name,
                    CASE WHEN t.bound_session_id = ? THEN 1 ELSE 0 END as is_bound_to_me,
                    CASE WHEN t.bound_session_id IS NOT NULL AND t.bound_session_id != ? THEN 1 ELSE 0 END as bound_to_other_session,
                    t.bound_session_id
                FROM todo_tasks t
                JOIN session_lists sl ON t.list_id = sl.list_id
                JOIN todo_lists l ON t.list_id = l.id
                WHERE sl.session_id = ?
                ORDER BY t.completed, t."order", t.created_at
            `, [sessionId, sessionId, sessionId]);
            if (result.length === 0) return [];
            const columns = result[0].columns;
            return result[0].values.map(row => {
                const obj = {};
                columns.forEach((col, i) => obj[col] = row[i]);
                return obj;
            });
        },
        // ========== 会话配置持久化方法 ==========
        // 保存会话配置
        // [REQ-004] 新增 remark 和 remark_source 字段 - 2026-04-20
        saveSessionConfig(session) {
            const now = new Date().toISOString();
            this.db.run(`
                INSERT OR REPLACE INTO session_configs
                (id, name, project_path, init_commands, notify_on_complete, remark, remark_source, updated_at, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(
                    (SELECT created_at FROM session_configs WHERE id = ?), ?
                ))
            `, [
                session.id,
                session.name,
                session.projectPath,
                JSON.stringify(session.initCommands || []),
                session.notifyOnComplete ? 1 : 0,
                session.remark || null,
                session.remarkSource || null,
                now,
                session.id,
                now
            ]);
            this.save();
        },
        // 获取所有会话配置
        getSessionConfigs() {
            const result = this.db.exec('SELECT * FROM session_configs ORDER BY created_at');
            if (result.length === 0) return [];
            const columns = result[0].columns;
            return result[0].values.map(row => {
                const obj = {};
                columns.forEach((col, i) => obj[col] = row[i]);
                return obj;
            });
        },
        // 获取单个会话配置
        getSessionConfig(id) {
            const result = this.db.exec('SELECT * FROM session_configs WHERE id = ?', [id]);
            if (result.length === 0 || result[0].values.length === 0) return null;
            const columns = result[0].columns;
            const obj = {};
            columns.forEach((col, i) => obj[col] = result[0].values[0][i]);
            return obj;
        },
        // 删除会话配置
        deleteSessionConfig(id) {
            this.db.run('DELETE FROM session_configs WHERE id = ?', [id]);
            this.save();
        },
        // 更新会话配置
        // [REQ-004] 新增 remark 和 remark_source 字段处理 - 2026-04-20
        updateSessionConfig(id, updates) {
            const fields = [];
            const values = [];
            if (updates.name !== undefined) {
                fields.push('name = ?');
                values.push(updates.name);
            }
            if (updates.initCommands !== undefined) {
                fields.push('init_commands = ?');
                values.push(JSON.stringify(updates.initCommands));
            }
            if (updates.notifyOnComplete !== undefined) {
                fields.push('notify_on_complete = ?');
                values.push(updates.notifyOnComplete ? 1 : 0);
            }
            if (updates.remark !== undefined) {
                fields.push('remark = ?');
                values.push(updates.remark);
            }
            if (updates.remarkSource !== undefined) {
                fields.push('remark_source = ?');
                values.push(updates.remarkSource);
            }
            if (fields.length === 0) return;
            fields.push("updated_at = datetime('now')");
            values.push(id);
            this.db.run(`UPDATE session_configs SET ${fields.join(', ')} WHERE id = ?`, values);
            this.save();
        },
        // ========== 任务模板相关方法 ==========
        // 获取所有模板
        getTemplates() {
            const result = this.db.exec("SELECT * FROM task_templates ORDER BY is_system DESC, name");
            if (result.length === 0) return [];
            const columns = result[0].columns;
            const templates = result[0].values.map(row => {
                const obj = {};
                columns.forEach((col, i) => obj[col] = row[i]);
                return obj;
            });
            // 为每个模板加载步骤
            return templates.map(t => ({
                ...t,
                steps: this.getTemplateSteps(t.id)
            }));
        },
        // 获取单个模板
        getTemplate(id) {
            const result = this.db.exec("SELECT * FROM task_templates WHERE id = ?", [id]);
            if (result.length === 0 || result[0].values.length === 0) return null;
            const columns = result[0].columns;
            const template = {};
            columns.forEach((col, i) => template[col] = result[0].values[0][i]);
            template.steps = this.getTemplateSteps(id);
            return template;
        },
        // 获取模板步骤
        getTemplateSteps(templateId) {
            const result = this.db.exec("SELECT * FROM task_template_steps WHERE template_id = ? ORDER BY step_order", [templateId]);
            if (result.length === 0) return [];
            const columns = result[0].columns;
            return result[0].values.map(row => {
                const obj = {};
                columns.forEach((col, i) => obj[col] = row[i]);
                return obj;
            });
        },
        // 创建模板
        createTemplate(name, description = '', isSimple = 1, steps = [], afterGuideAction = 'edit') {
            const id = uuidv4();
            const now = new Date().toISOString();
            this.db.run(`INSERT INTO task_templates (id, name, description, is_simple, is_system, after_guide_action, created_at) VALUES (?, ?, ?, ?, 0, ?, ?)`,
                [id, name, description, isSimple, afterGuideAction, now]);
            // 创建步骤
            const createdSteps = [];
            steps.forEach((step, index) => {
                const stepId = uuidv4();
                this.db.run(`INSERT INTO task_template_steps (id, template_id, title, pre_command, builtin_prompt, prompt_guide, post_command, auto_complete, step_order, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [stepId, id, step.title || `步骤${index + 1}`, step.preCommand || null, step.builtinPrompt || null,
                     step.promptGuide || null, step.postCommand || null, step.autoComplete ? 1 : 0, index, now]);
                createdSteps.push({ id: stepId, template_id: id, title: step.title, step_order: index, ...step });
            });
            this.save();
            return { id, name, description, is_simple: isSimple, is_system: 0, after_guide_action: afterGuideAction, steps: createdSteps, created_at: now };
        },
        // 更新模板
        updateTemplate(id, updates) {
            const fields = [];
            const values = [];
            if (updates.name !== undefined) { fields.push('name = ?'); values.push(updates.name); }
            if (updates.description !== undefined) { fields.push('description = ?'); values.push(updates.description); }
            if (updates.is_simple !== undefined) { fields.push('is_simple = ?'); values.push(updates.is_simple); }
            if (updates.after_guide_action !== undefined) { fields.push('after_guide_action = ?'); values.push(updates.after_guide_action); }
            if (fields.length === 0) return;
            values.push(id);
            this.db.run(`UPDATE task_templates SET ${fields.join(', ')} WHERE id = ?`, values);
            this.save();
        },
        // 删除模板（仅自定义模板）
        deleteTemplate(id) {
            // 检查是否系统模板
            const result = this.db.exec("SELECT is_system FROM task_templates WHERE id = ?", [id]);
            if (result.length === 0 || result[0].values[0][0] === 1) return false; // 系统模板不可删除
            this.db.run("DELETE FROM task_templates WHERE id = ?", [id]);
            this.save();
            return true;
        },
        // 创建模板步骤
        createTemplateStep(templateId, title, preCommand = null, builtinPrompt = null, promptGuide = null, postCommand = null, autoComplete = 0) {
            const id = uuidv4();
            const now = new Date().toISOString();
            const orderResult = this.db.exec("SELECT COALESCE(MAX(step_order), -1) + 1 FROM task_template_steps WHERE template_id = ?", [templateId]);
            const stepOrder = orderResult[0]?.values[0]?.[0] || 0;
            this.db.run(`INSERT INTO task_template_steps (id, template_id, title, pre_command, builtin_prompt, prompt_guide, post_command, auto_complete, step_order, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [id, templateId, title, preCommand, builtinPrompt, promptGuide, postCommand, autoComplete, stepOrder, now]);
            this.save();
            return { id, template_id: templateId, title, pre_command: preCommand, builtin_prompt: builtinPrompt,
                     prompt_guide: promptGuide, post_command: postCommand, auto_complete: autoComplete, step_order: stepOrder, created_at: now };
        },
        // 更新模板步骤
        updateTemplateStep(id, updates) {
            const fields = [];
            const values = [];
            if (updates.title !== undefined) { fields.push('title = ?'); values.push(updates.title); }
            if (updates.pre_command !== undefined) { fields.push('pre_command = ?'); values.push(updates.pre_command); }
            if (updates.builtin_prompt !== undefined) { fields.push('builtin_prompt = ?'); values.push(updates.builtin_prompt); }
            if (updates.prompt_guide !== undefined) { fields.push('prompt_guide = ?'); values.push(updates.prompt_guide); }
            if (updates.post_command !== undefined) { fields.push('post_command = ?'); values.push(updates.post_command); }
            if (updates.auto_complete !== undefined) { fields.push('auto_complete = ?'); values.push(updates.auto_complete ? 1 : 0); }
            if (fields.length === 0) return;
            values.push(id);
            this.db.run(`UPDATE task_template_steps SET ${fields.join(', ')} WHERE id = ?`, values);
            this.save();
        },
        // 删除模板步骤
        deleteTemplateStep(id) {
            this.db.run("DELETE FROM task_template_steps WHERE id = ?", [id]);
            this.save();
        },
        // [REQ-001] 模板常用提示词操作 - 2026-04-21
        getTemplateCommonPrompts(templateId) {
            const result = this.db.exec(
                "SELECT * FROM template_common_prompts WHERE template_id = ? ORDER BY display_order, created_at",
                [templateId]
            );
            if (result.length === 0) return [];
            const columns = result[0].columns;
            return result[0].values.map(row => {
                const obj = {};
                columns.forEach((col, i) => obj[col] = row[i]);
                return obj;
            });
        },
        createTemplateCommonPrompt(templateId, content, scenario) {
            const id = uuidv4();
            const orderResult = this.db.exec(
                "SELECT COALESCE(MAX(display_order), -1) + 1 FROM template_common_prompts WHERE template_id = ?",
                [templateId]
            );
            const displayOrder = orderResult[0]?.values[0]?.[0] || 0;
            const now = new Date().toISOString();
            this.db.run(
                "INSERT INTO template_common_prompts (id, template_id, content, scenario, display_order, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                [id, templateId, content, scenario, displayOrder, now]
            );
            this.save();
            return { id, template_id: templateId, content, scenario, display_order: displayOrder, created_at: now };
        },
        updateTemplateCommonPrompt(id, content, scenario) {
            this.db.run(
                "UPDATE template_common_prompts SET content = ?, scenario = ? WHERE id = ?",
                [content, scenario, id]
            );
            this.save();
        },
        deleteTemplateCommonPrompt(id) {
            this.db.run("DELETE FROM template_common_prompts WHERE id = ?", [id]);
            this.save();
        },
        // [REQ-002, REQ-003] 会话通用提示词操作 - 2026-04-21
        getSessionCommonPrompts(sessionId) {
            // 获取会话绑定任务的模板ID
            const boundTask = this.getBoundTask(sessionId);
            const templateId = boundTask?.template_id;

            // 获取模板常用提示词
            let templatePrompts = [];
            if (templateId) {
                const result = this.db.exec(
                    "SELECT id, content, scenario, display_order, created_at FROM template_common_prompts WHERE template_id = ? ORDER BY display_order, created_at",
                    [templateId]
                );
                if (result.length > 0) {
                    const columns = result[0].columns;
                    templatePrompts = result[0].values.map(row => {
                        const obj = { type: 'template' };
                        columns.forEach((col, i) => obj[col] = row[i]);
                        return obj;
                    });
                }
            }

            // 获取会话通用提示词
            let sessionPrompts = [];
            const sessionResult = this.db.exec(
                "SELECT id, content, scenario, display_order, created_at FROM session_common_prompts WHERE session_id = ? ORDER BY display_order, created_at",
                [sessionId]
            );
            if (sessionResult.length > 0) {
                const columns = sessionResult[0].columns;
                sessionPrompts = sessionResult[0].values.map(row => {
                    const obj = { type: 'session' };
                    columns.forEach((col, i) => obj[col] = row[i]);
                    return obj;
                });
            }

            return { templatePrompts, sessionPrompts };
        },
        createSessionCommonPrompt(sessionId, content, scenario) {
            const id = uuidv4();
            const orderResult = this.db.exec(
                "SELECT COALESCE(MAX(display_order), -1) + 1 FROM session_common_prompts WHERE session_id = ?",
                [sessionId]
            );
            const displayOrder = orderResult[0]?.values[0]?.[0] || 0;
            const now = new Date().toISOString();
            this.db.run(
                "INSERT INTO session_common_prompts (id, session_id, content, scenario, display_order, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                [id, sessionId, content, scenario, displayOrder, now]
            );
            this.save();
            return { id, session_id: sessionId, content, scenario, display_order: displayOrder, created_at: now };
        },
        deleteSessionCommonPrompt(id) {
            this.db.run("DELETE FROM session_common_prompts WHERE id = ?", [id]);
            this.save();
        }
    };
}

// ============================================================
// 静默检测器 - 检测 PTY 输出静默
// ============================================================

class IdleDetector {
    constructor(idleMs = 1000) {
        this.idleMs = idleMs;
        this.lastOutputTime = Date.now();
        this.idleTimer = null;
        this.onIdleCallback = null;
    }

    // PTY 输出时调用
    recordOutput() {
        this.lastOutputTime = Date.now();
        this._resetTimer();
    }

    // 重置定时器
    _resetTimer() {
        if (this.idleTimer) {
            clearTimeout(this.idleTimer);
        }
        this.idleTimer = setTimeout(() => {
            const elapsed = Date.now() - this.lastOutputTime;
            if (elapsed >= this.idleMs && this.onIdleCallback) {
                this.onIdleCallback();
            }
        }, this.idleMs);
    }

    // 设置静默回调
    onIdle(callback) {
        this.onIdleCallback = callback;
        // 启动时也设置定时器
        this._resetTimer();
    }

    // 停止检测
    stop() {
        if (this.idleTimer) {
            clearTimeout(this.idleTimer);
            this.idleTimer = null;
        }
    }
}

// ============================================================
// 活跃检测器 - 检测持续的输入输出（需 10 秒内每秒都有活动才算活跃）
// ============================================================

class ActiveDetector {
    constructor(activeSeconds = 10) {
        this.activeSeconds = activeSeconds;       // 需要持续活跃的秒数
        this.activitySlots = new Array(activeSeconds).fill(false);  // 每秒活动槽位
        this.currentSecond = Math.floor(Date.now() / 1000);  // 当前秒
        this.onActiveCallback = null;              // 活跃回调
        this.checkTimer = null;                    // 检查定时器
        this.hasTriggered = false;                 // 是否已触发过
    }

    // 记录活动（输入或输出）
    recordActivity() {
        const now = Math.floor(Date.now() / 1000);

        // 如果跨秒了，需要处理
        if (now !== this.currentSecond) {
            // 计算跨越了多少秒
            const elapsed = now - this.currentSecond;
            if (elapsed >= this.activeSeconds) {
                // 跨越时间超过窗口，重置所有槽位
                this.activitySlots.fill(false);
            } else {
                // 滑动窗口：将旧槽位移出
                for (let i = 0; i < elapsed; i++) {
                    this.activitySlots.shift();
                    this.activitySlots.push(false);
                }
            }
            this.currentSecond = now;
        }

        // 标记当前秒有活动
        this.activitySlots[this.activitySlots.length - 1] = true;

        // 检查是否满足条件：所有槽位都为 true
        if (!this.hasTriggered && this.activitySlots.every(slot => slot === true)) {
            // 满足条件，触发回调
            if (this.onActiveCallback) {
                this.onActiveCallback();
            }
            this.hasTriggered = true;
        }
    }

    // 重置检测器（静默时间过长，重置活跃计时）
    reset() {
        this.activitySlots.fill(false);
        this.hasTriggered = false;
        this.currentSecond = Math.floor(Date.now() / 1000);
    }

    // 设置活跃回调
    onActive(callback) {
        this.onActiveCallback = callback;
    }

    // 停止检测
    stop() {
        this.reset();
    }
}

// ============================================================
// 日志写入器 - 基于屏幕快照（保留 ANSI 格式）
// ============================================================

function formatTimestamp() {
    const now = new Date();
    return now.toISOString().slice(0, 19).replace(/[-:T]/g, '').replace(' ', '_');
}

function formatTime(date) {
    return date.toTimeString().slice(0, 8);
}

class LogWriter {
    constructor() {
        this.writers = new Map();
        this.snapshotCounts = new Map();    // sessionId -> 快照计数
        this.lastSnapshotHash = new Map();  // sessionId -> 上次快照hash
    }

    createLog(sessionId, projectPath) {
        if (!config.logEnabled) return null;

        const logDir = path.resolve(config.logDir);
        if (!fs.existsSync(logDir)) {
            fs.mkdirSync(logDir, { recursive: true });
        }

        const shortId = sessionId.slice(0, 8);
        const timestamp = formatTimestamp();
        const filename = `session_${shortId}_${timestamp}.ansi`;
        const filepath = path.join(logDir, filename);

        const stream = fs.createWriteStream(filepath, { flags: 'a' });
        stream.write(`# CC Session Log (ANSI format)\n`);
        stream.write(`# Project: ${projectPath}\n`);
        stream.write(`# Started: ${new Date().toISOString()}\n`);
        stream.write(`# View with: cat ${filename} in terminal\n`);
        stream.write(`\n`);

        this.writers.set(sessionId, stream);
        this.snapshotCounts.set(sessionId, 0);
        this.lastSnapshotHash.set(sessionId, '');
        console.log(`[Log] Created: ${filepath}`);
        return filepath;
    }

    // 写入屏幕快照（保留 ANSI 序列）
    writeSnapshot(sessionId, content) {
        const writer = this.writers.get(sessionId);
        if (!writer) return false;

        // 检查是否和上次内容完全相同
        const lastHash = this.lastSnapshotHash.get(sessionId) || '';
        const currentHash = this._hashContent(content);

        if (currentHash === lastHash) {
            // 内容完全相同，跳过
            return false;
        }
        this.lastSnapshotHash.set(sessionId, currentHash);

        const count = this.snapshotCounts.get(sessionId) || 0;
        this.snapshotCounts.set(sessionId, count + 1);

        const timestamp = formatTime(new Date());

        // 写入快照分隔符
        writer.write(`\n`);
        writer.write(`\x1b[90m${'═'.repeat(60)}\x1b[0m\n`);
        writer.write(`\x1b[90m# Snapshot #${count + 1} @ ${timestamp}\x1b[0m\n`);
        writer.write(`\x1b[90m${'═'.repeat(60)}\x1b[0m\n`);
        writer.write(`\n`);

        // 写入屏幕内容（保留 ANSI 序列）
        writer.write(content);
        writer.write(`\n`);

        console.log(`[Log] Snapshot #${count + 1} saved for session ${sessionId.slice(0, 8)}`);
        return true;
    }

    // 计算完整内容的 hash
    _hashContent(content) {
        let hash = 0;
        for (let i = 0; i < content.length; i++) {
            hash = ((hash << 5) - hash) + content.charCodeAt(i);
            hash = hash & hash;
        }
        return hash.toString(16) + '_' + content.length;
    }

    closeLog(sessionId) {
        const writer = this.writers.get(sessionId);
        if (writer) {
            const count = this.snapshotCounts.get(sessionId) || 0;
            writer.write(`\n`);
            writer.write(`\x1b[90m${'═'.repeat(60)}\x1b[0m\n`);
            writer.write(`\x1b[90m# Session ended @ ${new Date().toISOString()}\x1b[0m\n`);
            writer.write(`\x1b[90m# Total snapshots: ${count}\x1b[0m\n`);
            writer.end();
            this.writers.delete(sessionId);
            this.snapshotCounts.delete(sessionId);
            this.lastSnapshotHash.delete(sessionId);
            console.log(`[Log] Closed: ${sessionId}`);
        }
    }

    getSnapshotCount(sessionId) {
        return this.snapshotCounts.get(sessionId) || 0;
    }
}

const logWriter = new LogWriter();

// ============================================================
// 通知发送器 - 会话完成通知（支持合并）
// ============================================================

// [REQ-notify_merge] 通知合并队列 - 2026-04-08
// 用途：收集窗口期内的多个会话完成事件，合并发送通知
// 默认：notifyMergeWindow = 0 表示不合并
// [REQ-notify_refactor] 重构为渠道独立队列 - 2026-04-20
const notifyQueue = {
    sessions: [],       // 待通知的会话列表 { session, task }
    timer: null,        // 合并窗口定时器
    windowMs: 0         // 合并窗口时间（毫秒）
};

// [REQ-notify_refactor] 渠道独立合并队列 - 2026-04-20
// 每个通知渠道拥有独立的队列和定时器
const channelQueues = new Map();

function getOrCreateQueue(channelType, mergeWindow) {
    if (!channelQueues.has(channelType)) {
        channelQueues.set(channelType, {
            sessions: [],
            timer: null,
            windowMs: mergeWindow * 1000
        });
    }
    return channelQueues.get(channelType);
}

async function flushChannelQueue(channel) {
    const queue = channelQueues.get(channel.type);
    if (!queue || queue.sessions.length === 0) return;

    const sessions = [...queue.sessions];
    queue.sessions = [];
    queue.timer = null;

    // 重置所有会话的通知标记
    sessions.forEach(item => {
        item.session.notifyOnComplete = false;
    });

    const notifyData = buildMergedNotifyDataForChannel(channel, sessions);
    await sendToChannel(channel, notifyData);
}

// 获取会话绑定的任务信息
function getSessionTaskInfo(sessionId) {
    if (!todoDb) return null;
    return todoDb.getBoundTask(sessionId);
}

// 格式化任务进度信息
function formatTaskProgress(task) {
    if (!task) return '';
    const steps = task.steps || [];
    const totalSteps = steps.length;
    const completedSteps = steps.filter(s => s.completed).length;
    const taskTitle = task.title || '未命名任务';
    return `${taskTitle}(${completedSteps}/${totalSteps})`;
}

// 构建单会话通知内容
// [REQ-006] 添加备注字段 - 2026-04-20
function buildSingleNotifyContent(session, task, sessionUrl) {
    const sessionName = session.name || `会话 ${session.id.slice(0, 8)}`;
    const taskProgress = task ? formatTaskProgress(task) : '';
    return {
        sessionName,
        sessionUrl,
        taskProgress,
        sessionId: session.id,
        remark: session.remark  // [REQ-006] 会话备注
    };
}

// 构建合并通知内容
function buildMergedNotifyContent(sessions, mappedAddress) {
    const baseUrl = `https://${mappedAddress}`;
    const lines = [];

    // 去重（同一会话可能被多次触发）
    const uniqueSessions = [];
    const seenIds = new Set();
    for (const item of sessions) {
        if (!seenIds.has(item.session.id)) {
            seenIds.add(item.session.id);
            uniqueSessions.push(item);
        }
    }

    if (uniqueSessions.length === 1) {
        // 单会话，使用原格式
        const { session, task } = uniqueSessions[0];
        return buildSingleNotifyContent(session, task, `${baseUrl}/mobile-list.html`);
    }

    // 多会话合并格式
    lines.push(`CC 总计${uniqueSessions.length}个会话完成:`);
    lines.push(`访问url: ${baseUrl}/mobile-list.html`);

    uniqueSessions.forEach((item, index) => {
        const { session, task } = item;
        const sessionName = session.name || `会话 ${session.id.slice(0, 8)}`;
        const taskProgress = task ? formatTaskProgress(task) : '';
        const line = taskProgress
            ? `${index + 1}. ${sessionName} ${taskProgress}`
            : `${index + 1}. ${sessionName}`;
        lines.push(line);
    });

    return { merged: true, content: lines.join('\n'), sessionUrl: `${baseUrl}/mobile-list.html` };
}

// ============================================================
// [REQ-notify_refactor] URL 构建器 - 2026-04-20
// 用途：根据渠道配置构建通知跳转 URL
// ============================================================

function buildSessionUrl(channel, sessionId) {
    const address = channel.addressType === 'local'
        ? `localhost:${PORT}`
        : (config.mappedAddress || `localhost:${PORT}`);
    const baseUrl = `https://${address}`;

    if (channel.urlTarget === 'list') {
        return `${baseUrl}/mobile-list.html`;
    }

    // 单会话页面
    if (channel.sessionPageType === 'mobile') {
        return `${baseUrl}/mobile.html?sessionId=${sessionId}`;
    }
    return `${baseUrl}/session.html?id=${sessionId}`;
}

function buildListUrl(channel) {
    const address = channel.addressType === 'local'
        ? `localhost:${PORT}`
        : (config.mappedAddress || `localhost:${PORT}`);
    return `https://${address}/mobile-list.html`;
}

// [REQ-notify_refactor] 构建渠道单会话通知数据 - 2026-04-20
function buildNotifyDataForChannel(channel, session, task) {
    const sessionUrl = buildSessionUrl(channel, session.id);
    return buildSingleNotifyContent(session, task, sessionUrl);
}

// [REQ-notify_refactor] 构建渠道合并通知数据 - 2026-04-20
function buildMergedNotifyDataForChannel(channel, sessions) {
    const listUrl = buildListUrl(channel);

    // 去重
    const uniqueSessions = [];
    const seenIds = new Set();
    for (const item of sessions) {
        if (!seenIds.has(item.session.id)) {
            seenIds.add(item.session.id);
            uniqueSessions.push(item);
        }
    }

    if (uniqueSessions.length === 1) {
        const { session, task } = uniqueSessions[0];
        const sessionUrl = buildSessionUrl(channel, session.id);
        return buildSingleNotifyContent(session, task, sessionUrl);
    }

    // 多会话合并格式
    const lines = [];
    lines.push(`CC 总计${uniqueSessions.length}个会话完成:`);
    lines.push(`访问url: ${listUrl}`);

    uniqueSessions.forEach((item, index) => {
        const { session, task } = item;
        const sessionName = session.name || `会话 ${session.id.slice(0, 8)}`;
        const taskProgress = task ? formatTaskProgress(task) : '';
        const line = taskProgress
            ? `${index + 1}. ${sessionName} ${taskProgress}`
            : `${index + 1}. ${sessionName}`;
        lines.push(line);
    });

    return { merged: true, content: lines.join('\n'), sessionUrl: listUrl };
}

// ============================================================
// Windows 原生通知支持
// [REQ-windows-notify] - 2026-04-20
// 用途：使用 Windows Toast 通知，支持点击跳转到会话页面
// 前置条件：运行 register-notify.ps1 注册 App ID
// ============================================================

const WINDOWS_NOTIFY_APP_ID = 'CC.RemoteCtrl.Notification';

async function sendWindowsNotify(notifyData) {
    // 检测是否为 Windows
    if (process.platform !== 'win32') {
        console.log('[Notify] Windows notify only works on Windows, current platform:', process.platform);
        return;
    }

    const { exec } = require('child_process');
    const isMerged = notifyData.merged === true;

    // 构建通知标题和内容
    const title = isMerged
        ? '✅ CC 会话任务完成'
        : `✅ ${notifyData.sessionName}`;

    const message = isMerged
        ? notifyData.content
        : `任务已完成${notifyData.taskProgress ? ' ' + notifyData.taskProgress : ''}`;

    // 获取配置
    const appID = config.windowsNotify?.appID || WINDOWS_NOTIFY_APP_ID;
    const openUrl = notifyData.sessionUrl || '';

    console.log(`[Notify] Sending Windows toast notification via PowerShell...`);

    // 使用 PowerShell 发送 Windows Toast 通知
    // 这种方式支持点击打开 URL
    const psScript = path.join(__dirname, 'send-toast.ps1');

    // 构建 PowerShell 命令
    const psCommand = `powershell -ExecutionPolicy Bypass -File "${psScript}" -Title "${title.replace(/"/g, '""')}" -Message "${message.replace(/"/g, '""').replace(/\n/g, ' ')}" -Url "${openUrl}"`;

    exec(psCommand, (error, stdout, stderr) => {
        if (error) {
            console.error('[Notify] PowerShell error:', error.message);
            // Fallback: 使用 node-notifier 发送基本通知
            try {
                const notifier = require('node-notifier');
                notifier.notify({
                    title: title,
                    message: message,
                    sound: true,
                    appID: appID
                });
                console.log('[Notify] ✅ Fallback notification sent via node-notifier');
            } catch (e) {
                console.error('[Notify] Fallback also failed:', e.message);
            }
        } else {
            console.log(`[Notify] ✅ Windows toast notification sent`);
            if (stdout) console.log('[Notify] Output:', stdout.trim());
        }
    });
}

// 实际发送通知
// [REQ-notify_refactor] 重构为支持渠道参数 - 2026-04-20
async function doSendNotify(notifyData, channel = null) {
    // 新模式：使用 notifyChannels
    if (channel) {
        await sendToChannel(channel, notifyData);
        return;
    }

    // 旧模式兼容：使用 notifyType
    const notifyType = config.notifyType || 'none';
    if (notifyType === 'none') {
        console.log(`[Notify] notifyType is 'none', skip sending`);
        return;
    }

    let webhookUrl = '';
    let message = {};
    let requestUrl = '';

    try {
        // 合并通知或单会话通知
        const isMerged = notifyData.merged === true;

        if (notifyType === 'wecom') {
            webhookUrl = config.webhookUrl;
            if (!webhookUrl) {
                console.log(`[Notify] No webhookUrl configured for wecom`);
                return;
            }
            // [REQ-006] 通知内容添加备注 - 2026-04-20
            const remarkLine = notifyData.remark ? `\n\n**备注**: ${notifyData.remark}` : '';
            const content = isMerged
                ? notifyData.content
                : `## ✅ CC 会话任务完成\n\n**会话名称**: ${notifyData.sessionName}\n\n**会话ID**: \`${notifyData.sessionId?.slice(0, 8) || ''}\`${remarkLine}\n\n**访问地址**: [点击查看](${notifyData.sessionUrl})\n\n<${notifyData.sessionUrl}>\n\n> 任务已完成，请查看结果`;
            message = {
                msgtype: 'markdown',
                markdown: { content: isMerged ? `## ✅ ${content}` : content }
            };
            requestUrl = webhookUrl;
        } else if (notifyType === 'dingtalk') {
            webhookUrl = config.dingtalkWebhookUrl;
            if (!webhookUrl) {
                console.log(`[Notify] No dingtalkWebhookUrl configured`);
                return;
            }
            // [REQ-006] 通知内容添加备注 - 2026-04-20
            const remarkLine = notifyData.remark ? `\n\n**备注**: ${notifyData.remark}` : '';
            const text = isMerged
                ? notifyData.content
                : `## ✅ CC 会话任务完成\n\n**会话名称**: ${notifyData.sessionName}\n\n**会话ID**: ${notifyData.sessionId?.slice(0, 8) || ''}${remarkLine}\n\n**访问地址**: [点击查看](${notifyData.sessionUrl})\n\n<${notifyData.sessionUrl}>\n\n> 任务已完成，请查看结果`;
            message = {
                msgtype: 'markdown',
                markdown: { title: 'CC 会话任务完成', text: isMerged ? `## ✅ ${text}` : text }
            };
            requestUrl = webhookUrl;
            if (config.dingtalkSecret) {
                const crypto = require('crypto');
                const timestamp = Date.now();
                const stringToSign = timestamp + '\n' + config.dingtalkSecret;
                const hmac = crypto.createHmac('sha256', config.dingtalkSecret);
                hmac.update(stringToSign);
                const sign = encodeURIComponent(hmac.digest('base64'));
                requestUrl = `${webhookUrl}&timestamp=${timestamp}&sign=${sign}`;
            }
        } else if (notifyType === 'feishu') {
            webhookUrl = config.feishuWebhookUrl;
            if (!webhookUrl) {
                console.log(`[Notify] No feishuWebhookUrl configured`);
                return;
            }
            if (isMerged) {
                message = {
                    msg_type: 'interactive',
                    card: {
                        header: { title: { tag: 'plain_text', content: '✅ CC 会话任务完成' }, template: 'green' },
                        elements: [{ tag: 'div', text: { tag: 'lark_md', content: notifyData.content.replace(/\n/g, '\n') } }]
                    }
                };
            } else {
                message = {
                    msg_type: 'interactive',
                    card: {
                        header: { title: { tag: 'plain_text', content: '✅ CC 会话任务完成' }, template: 'green' },
                        elements: [
                            { tag: 'div', fields: [{ is_short: true, text: { tag: 'lark_md', content: `**会话名称**\n${notifyData.sessionName}` } }, { is_short: true, text: { tag: 'lark_md', content: `**会话ID**\n${notifyData.sessionId?.slice(0, 8) || ''}` } }] },
                            { tag: 'div', text: { tag: 'lark_md', content: `**访问地址**\n${notifyData.sessionUrl}` } }
                        ]
                    }
                };
            }
            requestUrl = webhookUrl;
        } else if (notifyType === 'cc-client') {
            // [REQ-cc_client] cc-client 通知类型支持 - 2026-04-08
            const apiUrl = config.ccClientApiUrl;
            const token = config.ccClientToken;
            const sessionKey = config.ccClientSessionKey;

            if (!apiUrl || !token || !sessionKey) {
                console.log(`[Notify] cc-client 配置不完整`);
                return;
            }

            const notifyContent = isMerged
                ? notifyData.content
                : `会话完成: ${notifyData.sessionName}${notifyData.taskProgress ? ' ' + notifyData.taskProgress : ''}`;

            message = {
                session_key: sessionKey,
                content: notifyContent,
                url: notifyData.sessionUrl
            };
            requestUrl = apiUrl;
        } else if (notifyType === 'windows') {
            // [REQ-windows-notify] Windows 原生通知支持 - 2026-04-20
            // 用途：使用 Windows Toast 通知，支持点击跳转
            await sendWindowsNotify(notifyData);
            return;
        }

        const headers = { 'Content-Type': 'application/json' };
        if (notifyType === 'cc-client' && config.ccClientToken) {
            headers['Authorization'] = `Bearer ${config.ccClientToken}`;
        }

        const response = await fetch(requestUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify(message)
        });

        const result = await response.json();

        const isSuccess = notifyType === 'feishu'
            ? result.StatusCode === 0 || response.ok
            : notifyType === 'cc-client'
                ? response.ok
                : result.errcode === 0 || response.ok;

        if (isSuccess) {
            console.log(`[Notify] ✅ Notification sent via ${notifyType}`);
        } else {
            console.error(`[Notify] ❌ Failed:`, result.errmsg || result.msg || 'Unknown error');
        }
    } catch (error) {
        console.error(`[Notify] ❌ Error:`, error.message);
    }
}

// [REQ-notify_refactor] 渠道发送函数 - 2026-04-20
async function sendToChannel(channel, notifyData) {
    try {
        const isMerged = notifyData.merged === true;
        let webhookUrl = '';
        let message = {};
        let requestUrl = '';

        switch (channel.type) {
            case 'wecom':
                webhookUrl = channel.webhookUrl;
                if (!webhookUrl) {
                    console.log(`[Notify] No webhookUrl configured for wecom`);
                    return;
                }
                // [REQ-006] 通知内容添加备注 - 2026-04-20
                const wecomRemarkLine = notifyData.remark ? `\n\n**备注**: ${notifyData.remark}` : '';
                const wecomContent = isMerged
                    ? notifyData.content
                    : `## ✅ CC 会话任务完成\n\n**会话名称**: ${notifyData.sessionName}\n\n**会话ID**: \`${notifyData.sessionId?.slice(0, 8) || ''}\`${wecomRemarkLine}\n\n**访问地址**: [点击查看](${notifyData.sessionUrl})\n\n<${notifyData.sessionUrl}>\n\n> 任务已完成，请查看结果`;
                message = {
                    msgtype: 'markdown',
                    markdown: { content: isMerged ? `## ✅ ${wecomContent}` : wecomContent }
                };
                requestUrl = webhookUrl;
                break;

            case 'dingtalk':
                webhookUrl = channel.dingtalkWebhookUrl;
                if (!webhookUrl) {
                    console.log(`[Notify] No dingtalkWebhookUrl configured`);
                    return;
                }
                // [REQ-006] 通知内容添加备注 - 2026-04-20
                const dingtalkRemarkLine = notifyData.remark ? `\n\n**备注**: ${notifyData.remark}` : '';
                const dingtalkText = isMerged
                    ? notifyData.content
                    : `## ✅ CC 会话任务完成\n\n**会话名称**: ${notifyData.sessionName}\n\n**会话ID**: ${notifyData.sessionId?.slice(0, 8) || ''}${dingtalkRemarkLine}\n\n**访问地址**: [点击查看](${notifyData.sessionUrl})\n\n<${notifyData.sessionUrl}>\n\n> 任务已完成，请查看结果`;
                message = {
                    msgtype: 'markdown',
                    markdown: { title: 'CC 会话任务完成', text: isMerged ? `## ✅ ${dingtalkText}` : dingtalkText }
                };
                requestUrl = webhookUrl;
                if (channel.dingtalkSecret) {
                    const crypto = require('crypto');
                    const timestamp = Date.now();
                    const stringToSign = timestamp + '\n' + channel.dingtalkSecret;
                    const hmac = crypto.createHmac('sha256', channel.dingtalkSecret);
                    hmac.update(stringToSign);
                    const sign = encodeURIComponent(hmac.digest('base64'));
                    requestUrl = `${webhookUrl}&timestamp=${timestamp}&sign=${sign}`;
                }
                break;

            case 'feishu':
                webhookUrl = channel.feishuWebhookUrl;
                if (!webhookUrl) {
                    console.log(`[Notify] No feishuWebhookUrl configured`);
                    return;
                }
                if (isMerged) {
                    message = {
                        msg_type: 'interactive',
                        card: {
                            header: { title: { tag: 'plain_text', content: '✅ CC 会话任务完成' }, template: 'green' },
                            elements: [{ tag: 'div', text: { tag: 'lark_md', content: notifyData.content.replace(/\n/g, '\n') } }]
                        }
                    };
                } else {
                    message = {
                        msg_type: 'interactive',
                        card: {
                            header: { title: { tag: 'plain_text', content: '✅ CC 会话任务完成' }, template: 'green' },
                            elements: [
                                { tag: 'div', fields: [{ is_short: true, text: { tag: 'lark_md', content: `**会话名称**\n${notifyData.sessionName}` } }, { is_short: true, text: { tag: 'lark_md', content: `**会话ID**\n${notifyData.sessionId?.slice(0, 8) || ''}` } }] },
                                { tag: 'div', text: { tag: 'lark_md', content: `**访问地址**\n${notifyData.sessionUrl}` } }
                            ]
                        }
                    };
                }
                requestUrl = webhookUrl;
                break;

            case 'cc-client':
                if (!channel.ccClientApiUrl || !channel.ccClientToken || !channel.ccClientSessionKey) {
                    console.log(`[Notify] cc-client 配置不完整`);
                    return;
                }
                const ccContent = isMerged
                    ? notifyData.content
                    : `会话完成: ${notifyData.sessionName}${notifyData.taskProgress ? ' ' + notifyData.taskProgress : ''}`;
                message = {
                    session_key: channel.ccClientSessionKey,
                    content: ccContent,
                    url: notifyData.sessionUrl
                };
                requestUrl = channel.ccClientApiUrl;
                break;

            case 'windows':
                await sendWindowsNotify(notifyData);
                console.log(`[Notify] ✅ Sent via windows`);
                return;

            case 'dim':
                // [REQ-dim] Mattermost/Dim webhook 通知支持 - 2026-04-21
                webhookUrl = channel.dimWebhookUrl;
                if (!webhookUrl) {
                    console.log(`[Notify] No dimWebhookUrl configured`);
                    return;
                }
                const dimRemarkLine = notifyData.remark ? `\n\n**备注**: ${notifyData.remark}` : '';
                const dimText = isMerged
                    ? notifyData.content
                    : `### ✅ CC 会话任务完成\n\n**会话名称**: ${notifyData.sessionName}\n\n**会话ID**: \`${notifyData.sessionId?.slice(0, 8) || ''}\`${dimRemarkLine}\n\n**访问地址**: [点击查看](${notifyData.sessionUrl})\n\n> 任务已完成，请查看结果`;
                message = {
                    text: dimText,
                    username: 'CC Manager'
                };
                requestUrl = webhookUrl;
                break;
        }

        const headers = { 'Content-Type': 'application/json' };
        if (channel.type === 'cc-client' && channel.ccClientToken) {
            headers['Authorization'] = `Bearer ${channel.ccClientToken}`;
        }

        const response = await fetch(requestUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify(message)
        });

        const result = await response.json();

        const isSuccess = channel.type === 'feishu'
            ? result.StatusCode === 0 || response.ok
            : channel.type === 'cc-client'
                ? response.ok
                : result.errcode === 0 || response.ok;

        if (isSuccess) {
            console.log(`[Notify] ✅ Sent via ${channel.type}`);
        } else {
            console.error(`[Notify] ❌ Failed (${channel.type}):`, result.errmsg || result.msg || 'Unknown error');
        }
    } catch (error) {
        console.error(`[Notify] ❌ Error (${channel.type}):`, error.message);
        throw error; // 让 Promise.allSettled 捕获
    }
}

// 触发通知（支持合并）
// [REQ-notify_refactor] 重构为多渠道发送 - 2026-04-20
async function triggerCompletionNotify(session) {
    if (!session.notifyOnComplete) return;

    // 获取任务信息
    const task = getSessionTaskInfo(session.id);

    // 新模式：使用 notifyChannels
    const channels = config.notifyChannels?.filter(c => c.enabled) || [];

    if (channels.length > 0) {
        // 并行处理所有渠道
        await Promise.allSettled(
            channels.map(channel => enqueueNotify(channel, session, task))
        );
        return;
    }

    // 旧模式兼容：使用 notifyType
    const mergeWindow = config.notifyMergeWindow || 0;

    // 不合并：立即发送
    if (mergeWindow <= 0) {
        const mappedAddress = config.mappedAddress || `localhost:${PORT}`;
        const sessionUrl = `https://${mappedAddress}/session.html?id=${session.id}`;
        const notifyData = buildSingleNotifyContent(session, task, sessionUrl);
        notifyData.sessionId = session.id;
        await doSendNotify(notifyData);
        session.notifyOnComplete = false;
        return;
    }

    // 合并模式：加入队列
    notifyQueue.sessions.push({ session, task });
    notifyQueue.windowMs = mergeWindow * 1000;

    // 重置定时器
    if (notifyQueue.timer) {
        clearTimeout(notifyQueue.timer);
    }

    notifyQueue.timer = setTimeout(async () => {
        const sessions = [...notifyQueue.sessions];
        notifyQueue.sessions = [];
        notifyQueue.timer = null;

        if (sessions.length === 0) return;

        // 重置所有会话的通知标记
        sessions.forEach(item => {
            item.session.notifyOnComplete = false;
        });

        const mappedAddress = config.mappedAddress || `localhost:${PORT}`;
        const notifyData = buildMergedNotifyContent(sessions, mappedAddress);

        if (!notifyData.merged) {
            notifyData.sessionId = sessions[0].session.id;
        }

        await doSendNotify(notifyData);
    }, notifyQueue.windowMs);
}

// [REQ-notify_refactor] 渠道入队函数 - 2026-04-20
async function enqueueNotify(channel, session, task) {
    const mergeWindow = channel.mergeWindow || 0;

    if (mergeWindow <= 0) {
        // 不合并，立即发送
        const notifyData = buildNotifyDataForChannel(channel, session, task);
        notifyData.sessionId = session.id;
        await sendToChannel(channel, notifyData);
        session.notifyOnComplete = false;
        return;
    }

    // 加入队列
    const queue = getOrCreateQueue(channel.type, mergeWindow);
    queue.sessions.push({ session, task });

    // 重置定时器
    if (queue.timer) clearTimeout(queue.timer);
    queue.timer = setTimeout(() => flushChannelQueue(channel), queue.windowMs);
}

// 保留旧函数名兼容
async function sendCompletionNotify(session) {
    await triggerCompletionNotify(session);
}

class Session {
  constructor(id, projectPath, name = null, notifyOnComplete = false, initCommands = []) {
    this.id = id;
    this.projectPath = projectPath;
    this.name = name || `会话 ${++sessionCounter}`;  // 新增：会话名称
    this.notifyOnComplete = notifyOnComplete;  // 新增：完成通知开关
    this.initCommands = initCommands;  // 新增：初始化命令列表
    this.status = 'idle'; // active | idle | error(告警) | exited
    this.createdAt = new Date();
    this.output = []; // 输出历史（内存缓冲区，保留最近 N 条用于快速访问）
    this.maxOutputLines = 500; // [TD-session_display_limit] 内存缓冲区缩减为 500 条，历史持久化到文件

    // [TD-session_display_limit] 输出持久化相关属性
    this.outputFile = null;       // 输出文件路径
    this.outputSeq = 0;           // 全局序列号
    this.totalOutputLines = 0;    // 历史总行数
    this.outputStream = null;     // 文件写入流
    this.ptyProcess = null;
    this.subscribers = new Set(); // WebSocket 订阅者
    // [REQ-session_reset] 重置标志位，防止 onExit 回调干扰重置流程 - 2026-04-14
    this._isResetting = false;

    // [FIX-idle_detection_too_short] 静默检测器阈值调整为 3 秒 - 2026-04-18
    // 原因：1 秒太短，正常输出间隔可能超过 1 秒，导致 activeDetector 被反复重置
    // 修复：增加到 3 秒，给输出更多容忍时间
    this.idleDetector = new IdleDetector(3000);

    // 活跃检测器（10 秒内每秒都有输出才算活跃）
    // [TD-session_input_active_optimize] 用户输入不计入活跃检测 - 2026-04-15
    this.activeDetector = new ActiveDetector(10);
    this.activeDetector.onActive(() => {
      if (this.status === 'idle') {
        this.status = 'active';
        this.notifySubscribers({
          type: 'status_change',
          sessionId: this.id,
          status: 'active'
        });
      }
    });

    // 429 限流恢复状态
    this.lastRecoveryTime = 0;      // 上次恢复时间
    this.recoveryCooldown = 5000;   // 冷却时间 5 秒
    this.hasPendingInput = false;   // [TD-auto_recovery_pending_input] 前端输入框是否有待发送内容

    // [REQ-004] 会话备注属性 - 2026-04-20
    // 用途：存储用户自定义或AI自动生成的任务描述
    // remarkSource: 'user' 表示用户手动设置，'ai' 表示AI自动生成
    this.remark = null;
    this.remarkSource = null;

    this.idleDetector.onIdle(() => {
      this.requestSnapshot();
      // 无输出时设为 idle 状态
      if (this.status === 'active') {
        this.status = 'idle';
        this.notifySubscribers({
          type: 'status_change',
          sessionId: this.id,
          status: 'idle'
        });
        // 检查是否需要发送完成通知
        if (this.notifyOnComplete) {
          sendCompletionNotify(this);
        }
      }
      // 重置活跃检测器
      this.activeDetector.reset();
    });
  }

  start() {
    // 启动 NMC Power Shell (PowerShell with nmc-shell.ps1)
    const nmcShellScript = NMC_SHELL_PATH;

    // 检查 nmc-shell.ps1 是否存在
    if (!nmcShellScript || !fs.existsSync(nmcShellScript)) {
      throw new Error(`NMC Shell script not found. Please install nmc-shell to ./nmc-shell/ directory or check installation.`);
    }

    const shell = 'powershell.exe';
    const args = [
      '-NoExit',
      '-ExecutionPolicy', 'Bypass',
      '-File', nmcShellScript
    ];

    this.ptyProcess = pty.spawn(shell, args, {
      name: 'xterm-256color',
      cols: 150,
      rows: 40,
      cwd: this.projectPath,
      env: {
        ...process.env,
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor'
      }
    });

    console.log(`[Session ${this.id}] Started NMC Power Shell in ${this.projectPath}`);

    // 创建日志文件
    this.logFile = logWriter.createLog(this.id, this.projectPath);

    // [TD-session_display_limit] 创建输出持久化文件
    this._initOutputFile();

    // 监听输出
    this.ptyProcess.onData((data) => {
      this.handleOutput(data);
    });

    // 监听退出
    this.ptyProcess.onExit(({ exitCode }) => {
      // [REQ-session_reset] 如果正在重置，跳过状态更新 - 2026-04-14
      if (this._isResetting) {
        console.log(`[Session ${this.id}] Exited during reset, skipping status update`);
        return;
      }
      this.status = 'exited';  // 伪终端进程已退出
      // 停止静默检测
      this.idleDetector.stop();
      console.log(`[Session ${this.id}] Exited with code ${exitCode}`);
      this.notifySubscribers({
        type: 'status_change',
        sessionId: this.id,
        status: 'exited',
        exitCode
      });
    });

    // 启动后执行初始化命令
    if (this.initCommands && this.initCommands.length > 0) {
      setTimeout(() => {
        this.executeInitCommands();
      }, 2000);  // 等待 2 秒确保 shell 就绪
    }
  }

  // 等待终端静默
  waitForIdle(timeout = 1500) {
    return new Promise((resolve) => {
      const startTime = Date.now();
      const checkIdle = () => {
        const elapsed = Date.now() - this.idleDetector.lastOutputTime;
        const waited = Date.now() - startTime;
        if (elapsed >= timeout || waited >= 10000) {
          resolve();
        } else {
          setTimeout(checkIdle, 100);
        }
      };
      setTimeout(checkIdle, 100);
    });
  }

  // 执行初始化命令
  // [REQ-002] 支持键盘组合键语法 - 2026-04-13
  // [TD-keyboard_shortcut_plan_mode] KEY 语法统一触发前端按键模拟 - 2026-04-14
  async executeInitCommands() {
    if (!this.initCommands || this.initCommands.length === 0) return;
    if (!this.ptyProcess) return;

    const logMsg = `[Session ${this.id}] Executing ${this.initCommands.length} init commands...`;
    console.log(logMsg);
    terminalDebugLog('INIT_COMMANDS', { sessionId: this.id, initCommands: this.initCommands });

    for (let i = 0; i < this.initCommands.length; i++) {
      const cmd = this.initCommands[i];
      terminalDebugLog('INIT_COMMAND', { sessionId: this.id, index: i + 1, total: this.initCommands.length, cmd: cmd, status: 'waiting_idle' });

      // 等待终端静默
      await this.waitForIdle(1500);
      terminalDebugLog('INIT_COMMAND', { sessionId: this.id, index: i + 1, cmd: cmd, status: 'executing' });

      // [TD-keyboard_shortcut_plan_mode] 检查是否是 KEY 语法（统一触发前端按键模拟）
      const { isKey, keyCombo } = parseKey(cmd);
      terminalDebugLog('INIT_COMMAND', { sessionId: this.id, index: i + 1, cmd: cmd, isKey, keyCombo });

      if (isKey) {
        // [TD-keyboard_shortcut_plan_mode] 通过全局广播通知前端模拟按键
        // 使用 broadcastToAll 确保即使前端未订阅会话也能收到消息
        terminalDebugLog('INIT_COMMAND', { sessionId: this.id, index: i + 1, cmd: cmd, status: 'sending_key', keyCombo });
        const clientCount = broadcastToAll({
          type: 'key',
          sessionId: this.id,
          keyCombo: keyCombo,
          commandIndex: i + 1,
          totalCommands: this.initCommands.length
        });
        terminalDebugLog('INIT_COMMAND', { sessionId: this.id, index: i + 1, cmd: cmd, status: 'key_broadcasted', keyCombo, clientCount });
        // KEY 触发后等待终端静默
        await this.waitForIdle(1500);
        terminalDebugLog('INIT_COMMAND', { sessionId: this.id, index: i + 1, cmd: cmd, status: 'key_completed' });
        continue;
      }

      // 普通命令：发送到终端
      const toSend = cmd + '\r';
      this.ptyProcess.write(toSend);
      terminalDebugLog('INIT_COMMAND', { sessionId: this.id, index: i + 1, cmd: cmd, status: 'sent_to_pty', toSend });

      // 普通命令执行后等待终端静默
      await this.waitForIdle(1500);
      terminalDebugLog('INIT_COMMAND', { sessionId: this.id, index: i + 1, cmd: cmd, status: 'completed' });
    }

    terminalDebugLog('INIT_COMMANDS', { sessionId: this.id, status: 'all_completed' });
  }

  handleOutput(data) {
    // [TD-terminal_display_issue] 记录输出完整内容 - 2026-04-13
    terminalDebugLog('OUTPUT', {
      sessionId: this.id,
      outputLength: data ? data.length : 0,
      output: data
    });

    // [TD-session_display_limit] 递增序列号和总行数
    this.outputSeq++;
    this.totalOutputLines++;

    const outputEntry = {
      seq: this.outputSeq,
      content: data,
      timestamp: new Date().toISOString(),
      type: 'output'
    };

    // [TD-session_display_limit] 写入持久化文件
    this._appendOutput(outputEntry);

    // 存储到内存缓冲区（保留最近 N 条用于快速访问）
    this.output.push(outputEntry);
    if (this.output.length > this.maxOutputLines) {
      this.output.shift();
    }

    // 记录输出时间（用于静默检测）
    this.idleDetector.recordOutput();

    // 记录活动（用于活跃检测，持续 5 秒才算活跃）
    // resize 触发的输出除外
    if (!this._ignoreStatusChange) {
      this.activeDetector.recordActivity();
    }

    // 分析输出，检测完成或错误
    this.analyzeOutput(data);

    // 推送给订阅者
    this.notifySubscribers({
      type: 'output',
      sessionId: this.id,
      data: outputEntry
    });
  }

  // 请求客户端发送屏幕快照
  requestSnapshot() {
    if (this.status !== 'active' && this.status !== 'idle') return;
    this.notifySubscribers({
      type: 'snapshot_request',
      sessionId: this.id,
      timestamp: new Date().toISOString()
    });
  }

  // 处理客户端返回的快照
  handleSnapshot(content) {
    if (!content || !content.trim()) return;
    logWriter.writeSnapshot(this.id, content);
  }

  analyzeOutput(data) {
    // 伪终端是持续运行的交互式会话，不应该有"完成"概念
    // 只检测 API 限流超时，自动恢复
    this._checkApiTimeout(data);
  }

  // 检测 API_TIMEOUT_MS 并自动恢复
  _checkApiTimeout(data) {
    if (typeof data !== 'string') return;

    // 检测 API_TIMEOUT_MS 关键字
    if (data.includes('API_TIMEOUT_MS')) {
      const now = Date.now();
      // 冷却检查，避免频繁触发
      if (now - this.lastRecoveryTime < this.recoveryCooldown) {
        console.log(`[Session ${this.id}] API_TIMEOUT detected but in cooldown`);
        return;
      }

      this.lastRecoveryTime = now;
      console.log(`[Session ${this.id}] API_TIMEOUT_MS detected, sending recovery sequence (ESC + "继续")`);

      // [TD-auto_recovery_pending_input] 如果前端输入框有待发送内容，不自动添加"继续"
      const shouldSendContinue = !this.hasPendingInput;

      // 发送恢复序列：Ctrl+C 打断 + "继续"（可选）
      setTimeout(() => {
        if (this.ptyProcess) {
          console.log(`[Session ${this.id}] Sending Ctrl+C to interrupt...`);
          this.ptyProcess.write('\x03');

          if (shouldSendContinue) {
            setTimeout(() => {
              if (this.ptyProcess) {
                console.log(`[Session ${this.id}] Sending "继续" + Enter...`);
                this.ptyProcess.write('继续\r');
                console.log(`[Session ${this.id}] Recovery sequence completed`);
              }
            }, 500);
          } else {
            console.log(`[Session ${this.id}] Skipped "继续" - pending input detected`);
          }
        }
      }, 100);
    }
  }

  sendInput(input) {
    // [nmc-td-debug] 粘贴内容截断排查 - 增强 sendInput 日志
    const inputLen = input ? input.length : 0;
    const previewStart = input ? input.substring(0, 50) : '';
    const previewEnd = input ? input.substring(Math.max(0, inputLen - 50)) : '';
    console.log('[nmc-td-debug] sendInput called:', {
      sessionId: this.id ? this.id.slice(0, 8) : null,
      inputLength: inputLen,
      inputPreviewStart: previewStart,
      inputPreviewEnd: previewEnd,
      status: this.status,
      hasPtyProcess: !!this.ptyProcess
    });
    // [TD-terminal_display_issue] 记录输入完整内容 - 2026-04-13
    terminalDebugLog('INPUT', {
      sessionId: this.id,
      inputLength: inputLen,
      input: input,
      status: this.status
    });
    // 只有进程在运行时才能发送输入（error 状态是告警，不影响操作）
    if (this.ptyProcess && this.status !== 'exited') {
      this.ptyProcess.write(input);
      console.log('[nmc-td-debug] ptyProcess.write completed, inputLength:', inputLen);
      // [TD-session_input_active_optimize] 用户输入不计入活跃检测 - 2026-04-15
      // 只有终端输出才应该触发 active 状态
      // 移除: this.activeDetector.recordActivity();
      return true;
    }
    console.log('[nmc-td-debug] sendInput skipped: ptyProcess=', !!this.ptyProcess, 'status=', this.status);
    return false;
  }

  resize(cols, rows) {
    if (this.ptyProcess) {
      // resize 可能触发终端输出，标记忽略短暂的状态变化
      this._ignoreStatusChange = true;
      this.ptyProcess.resize(cols, rows);
      // 500ms 后取消忽略标记（增加时间确保覆盖延迟输出）
      setTimeout(() => {
        this._ignoreStatusChange = false;
      }, 500);
    }
  }

  kill() {
    // 停止检测器
    this.idleDetector.stop();
    this.activeDetector.stop();
    // [TD-session_display_limit] 关闭输出文件
    this._closeOutputFile();
    if (this.ptyProcess) {
      this.ptyProcess.kill();
    }
    // 关闭日志
    logWriter.closeLog(this.id);
  }

  // [TD-session_display_limit] 初始化输出文件
  _initOutputFile() {
    const env = process.env.ENV || 'test';
    const logDir = path.resolve(config.logDir || path.join(__dirname, 'logs', `sessions_${env}`));
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
    }

    const shortId = this.id.slice(0, 8);
    const timestamp = formatTimestamp();
    const filename = `output_${shortId}_${timestamp}.jsonl`;
    this.outputFile = path.join(logDir, filename);

    // 创建写入流
    this.outputStream = fs.createWriteStream(this.outputFile, { flags: 'a' });
    console.log(`[Session ${this.id}] Output file created: ${this.outputFile}`);
  }

  // [TD-session_display_limit] 追加写入输出条目
  _appendOutput(entry) {
    if (this.outputStream) {
      try {
        this.outputStream.write(JSON.stringify(entry) + '\n');
      } catch (e) {
        console.error(`[Session ${this.id}] Error writing to output file:`, e.message);
      }
    }
  }

  // [TD-session_display_limit] 关闭输出文件
  _closeOutputFile() {
    if (this.outputStream) {
      this.outputStream.end();
      this.outputStream = null;
      console.log(`[Session ${this.id}] Output file closed: ${this.outputFile}`);
    }
  }

  // [TD-session_display_limit] 分页获取输出历史
  getOutputHistory(options = {}) {
    const { offset = 0, limit = 200, direction = 'desc' } = options;

    // 如果请求的数据完全在内存缓冲区内
    const memoryStart = Math.max(0, this.totalOutputLines - this.output.length);
    if (offset >= memoryStart) {
      const memOffset = offset - memoryStart;
      const entries = direction === 'desc'
        ? this.output.slice(memOffset, memOffset + limit).reverse()
        : this.output.slice(memOffset, memOffset + limit);

      return {
        entries,
        total: this.totalOutputLines,
        hasMore: direction === 'desc' ? memOffset > 0 : memOffset + limit < this.output.length,
        memoryCache: this.output.length
      };
    }

    // 需要从文件读取
    return this._readOutputFromFile(offset, limit, direction);
  }

  // [TD-session_display_limit] 从文件读取输出历史
  _readOutputFromFile(offset, limit, direction = 'desc') {
    if (!this.outputFile || !fs.existsSync(this.outputFile)) {
      return {
        entries: [],
        total: this.totalOutputLines,
        hasMore: false,
        memoryCache: this.output.length
      };
    }

    const entries = [];

    try {
      // 读取文件内容
      const content = fs.readFileSync(this.outputFile, 'utf-8');
      const lines = content.split('\n').filter(line => line.trim());

      // 解析所有条目
      const allEntries = [];
      for (const line of lines) {
        try {
          const entry = JSON.parse(line);
          allEntries.push(entry);
        } catch (e) {
          // 忽略解析失败的行
        }
      }

      // 根据方向和偏移量获取条目
      const startIdx = Math.max(0, offset);
      const endIdx = Math.min(allEntries.length, startIdx + limit);
      const selectedEntries = direction === 'desc'
        ? allEntries.slice(startIdx, endIdx).reverse()
        : allEntries.slice(startIdx, endIdx);

      return {
        entries: selectedEntries,
        total: this.totalOutputLines,
        hasMore: direction === 'desc' ? startIdx > 0 : endIdx < allEntries.length,
        memoryCache: this.output.length
      };
    } catch (e) {
      console.error(`[Session ${this.id}] Error reading output file:`, e.message);
      return {
        entries: [],
        total: this.totalOutputLines,
        hasMore: false,
        memoryCache: this.output.length
      };
    }
  }

  notifySubscribers(message) {
    const messageStr = JSON.stringify(message);
    // [TD-terminal_display_issue] 记录推送给客户端的内容 - 2026-04-13
    if (message.type === 'output') {
      terminalDebugLog('NOTIFY', {
        sessionId: this.id,
        msgType: message.type,
        dataLength: message.data?.content ? message.data.content.length : 0,
        subscriberCount: this.subscribers.size
      });
    }
    this.subscribers.forEach((ws) => {
      if (ws.readyState === 1) { // WebSocket.OPEN
        ws.send(messageStr);
      }
    });
  }

  toJSON() {
    return {
      id: this.id,
      name: this.name,
      projectPath: this.projectPath,
      initCommands: this.initCommands,  // 新增：初始化命令列表
      status: this.status,
      notifyOnComplete: this.notifyOnComplete,
      createdAt: this.createdAt,
      outputLines: this.output.length,
      snapshotCount: logWriter.getSnapshotCount(this.id),
      remark: this.remark,               // [REQ-004] 会话备注
      remarkSource: this.remarkSource    // [REQ-004] 备注来源
    };
  }
}

// ============================================================
// 脚本执行引擎
// ============================================================

const { spawn } = require('child_process');

class ScriptExecutor {
    constructor(timeout = 30000) {
        this.timeout = timeout;
    }

    /**
     * 执行脚本
     * @param {string} script - 脚本内容
     * @param {string} workDir - 工作目录
     * @returns {Promise<{status: 'complete'|'skip'|'fail', message: string}>}
     */
    async execute(script, workDir) {
        if (!script || !script.trim()) {
            return { status: 'complete', message: '' };
        }

        return new Promise((resolve) => {
            const proc = spawn('powershell', ['-NoProfile', '-Command', script], {
                cwd: workDir || process.cwd(),
                timeout: this.timeout,
                windowsHide: true
            });

            let stdout = '';
            let stderr = '';

            proc.stdout.on('data', (data) => {
                stdout += data.toString();
            });

            proc.stderr.on('data', (data) => {
                stderr += data.toString();
            });

            const timer = setTimeout(() => {
                proc.kill();
                resolve({ status: 'fail', message: `执行超时（${this.timeout / 1000}秒）` });
            }, this.timeout);

            proc.on('close', (code) => {
                clearTimeout(timer);
                const output = stdout.trim();

                // 解析返回值
                if (output === 'SKIP') {
                    resolve({ status: 'skip', message: '条件已满足，跳过此步骤' });
                } else if (output.startsWith('FAIL:')) {
                    resolve({ status: 'fail', message: output.substring(5).trim() || '执行失败' });
                } else if (code !== 0 && !output) {
                    resolve({ status: 'fail', message: stderr || `退出码: ${code}` });
                } else {
                    resolve({ status: 'complete', message: output || stderr });
                }
            });

            proc.on('error', (err) => {
                clearTimeout(timer);
                resolve({ status: 'fail', message: err.message });
            });
        });
    }
}

const scriptExecutor = new ScriptExecutor();

// ============================================================
// HTTP API
// ============================================================

app.use(express.json());

// ============================================================
// 待办管理 API
// ============================================================

// 获取所有待办列表
app.get('/api/todo/lists', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const lists = todoDb.getLists();
    res.json({ success: true, lists });
});

// 创建待办列表
// [REQ-000] 支持项目路径和AI工具配置 - 2026-04-14
app.post('/api/todo/lists', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { name, project_path, ai_tool } = req.body;
    if (!name || !name.trim()) {
        return res.status(400).json({ error: '列表名称不能为空' });
    }
    const list = todoDb.createList(name.trim(), project_path, ai_tool);
    res.json({ success: true, list });
});

// [REQ-002] 任务列表重排序 API - 2026-04-08
app.post('/api/todo/lists/reorder', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { order } = req.body;
    if (!order || !Array.isArray(order)) {
        return res.status(400).json({ error: '无效的排序数据' });
    }
    todoDb.reorderLists(order);
    const lists = todoDb.getLists();
    res.json({ success: true, lists });
});

// 更新待办列表
// [REQ-000] 支持项目路径和AI工具配置 - 2026-04-14
app.patch('/api/todo/lists/:id', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    // [TD-2026-04-08] 检查列表是否存在
    if (!todoDb.listExists(req.params.id)) {
        return res.status(404).json({ success: false, error: '列表不存在' });
    }
    const { name, project_path, ai_tool } = req.body;

    // 如果只更新配置字段，使用 updateListConfig
    if (!name && (project_path !== undefined || ai_tool !== undefined)) {
        todoDb.updateListConfig(req.params.id, project_path, ai_tool);
        res.json({ success: true });
        return;
    }

    if (!name || !name.trim()) {
        return res.status(400).json({ error: '列表名称不能为空' });
    }
    todoDb.updateList(req.params.id, name.trim(), project_path, ai_tool);
    res.json({ success: true });
});

// 删除待办列表
app.delete('/api/todo/lists/:id', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    // [TD-2026-04-08] 检查列表是否存在
    if (!todoDb.listExists(req.params.id)) {
        return res.status(404).json({ success: false, error: '列表不存在' });
    }
    // [REQ-001] 处理删除结果，可能返回错误 - 2026-04-11
    const result = todoDb.deleteList(req.params.id);
    if (result && !result.success) {
        return res.status(400).json(result);
    }
    res.json({ success: true });
});

// 获取列表下的任务
app.get('/api/todo/lists/:listId/tasks', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const tasks = todoDb.getTasks(req.params.listId);
    // 为每个任务获取步骤
    const tasksWithSteps = tasks.map(task => ({
        ...task,
        steps: todoDb.getSteps(task.id)
    }));
    res.json({ success: true, tasks: tasksWithSteps });
});

// 创建任务
// [TD-terminal_task_create_logic] 增加 boundSessionId 参数 - 2026-04-11
app.post('/api/todo/lists/:listId/tasks', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    // [TD-2026-04-08] 检查列表是否存在
    if (!todoDb.listExists(req.params.listId)) {
        return res.status(404).json({ success: false, error: '列表不存在' });
    }
    console.log('[API] 创建任务请求体:', JSON.stringify(req.body, null, 2));
    const { title, type, note, isSimple, steps, prompt, templateId, templateName, templateSteps, boundSessionId } = req.body;
    console.log('[API] steps 参数:', steps);
    console.log('[API] templateSteps 参数:', templateSteps);
    console.log('[API] boundSessionId 参数:', boundSessionId);
    if (!title || !title.trim()) {
        return res.status(400).json({ error: '任务标题不能为空' });
    }

    const task = todoDb.createTask(
        req.params.listId,
        title.trim(),
        type || 'default',
        isSimple !== false ? 1 : 0,
        note || '',
        null,
        templateId || null,
        templateName || null,
        boundSessionId || null
    );

    // 如果有模板步骤，从模板创建步骤
    if (templateSteps && templateSteps.length > 0) {
        templateSteps.forEach((step, index) => {
            todoDb.createStep(
                task.id,
                step.title || `步骤${index + 1}`,
                step.preCommand || step.pre_command || null,
                step.prompt || '',
                step.postCommand || step.post_command || null,
                step.note || '',
                step.builtinPrompt || step.builtin_prompt || null,
                step.promptGuide || step.prompt_guide || null,
                (step.autoComplete || step.auto_complete) ? 1 : 0
            );
        });
    } else if (isSimple !== false) {
        // [TD-2026-04-08] 如果是简易任务，自动添加类型提示词
        let finalPrompt = prompt || '';
        if (!finalPrompt && type) {
            const typeInfo = todoDb.getType(type);
            if (typeInfo && typeInfo.prefix_prompt) {
                finalPrompt = typeInfo.prefix_prompt;
            }
        }
        todoDb.createStep(task.id, title.trim(), null, finalPrompt, null, note || '');
    } else if (steps && steps.length > 0) {
        // 复杂任务，创建步骤
        steps.forEach(step => {
            todoDb.createStep(
                task.id,
                step.title,
                step.preScript,
                step.prompt,
                step.postScript,
                step.note,
                step.builtinPrompt || null,
                step.promptGuide || null,
                step.autoComplete ? 1 : 0
            );
        });
    }

    // [TD-2026-04-08] 修复：创建任务后返回包含步骤的任务对象
    const taskWithSteps = {
        ...task,
        steps: todoDb.getSteps(task.id)
    };
    res.json({ success: true, task: taskWithSteps });
});

// 更新任务
app.patch('/api/todo/tasks/:id', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    // [TD-2026-04-08] 检查任务是否存在
    if (!todoDb.taskExists(req.params.id)) {
        return res.status(404).json({ success: false, error: '任务不存在' });
    }
    todoDb.updateTask(req.params.id, req.body);
    res.json({ success: true });
});

// 删除任务
app.delete('/api/todo/tasks/:id', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    // [TD-2026-04-08] 检查任务是否存在（删除时允许幂等，不返回错误）
    todoDb.deleteTask(req.params.id);
    res.json({ success: true });
});

// [REQ-001] 更新任务当前步骤（简化版）
app.put('/api/todo/tasks/:id/step', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    // [TD-2026-04-08] 检查任务是否存在
    if (!todoDb.taskExists(req.params.id)) {
        return res.status(404).json({ success: false, error: '任务不存在' });
    }
    const { currentStep } = req.body;
    if (typeof currentStep !== 'number') {
        return res.status(400).json({ error: 'currentStep must be a number' });
    }

    // 直接更新 todo_tasks.current_step
    todoDb.db.run(
        "UPDATE todo_tasks SET current_step = ? WHERE id = ?",
        [currentStep, req.params.id]
    );
    todoDb.save();

    res.json({ success: true });
});

// 移动任务
app.post('/api/todo/tasks/:id/move', (req, res) => {
    console.log('[DEBUG] moveTask API called:', req.params.id, req.body);
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    // [TD-2026-04-08] 检查任务是否存在
    if (!todoDb.taskExists(req.params.id)) {
        return res.status(404).json({ success: false, error: '任务不存在' });
    }
    const { direction } = req.body;
    if (!['top', 'up', 'down'].includes(direction)) {
        return res.status(400).json({ error: 'Invalid direction. Must be top, up, or down.' });
    }
    const success = todoDb.moveTask(req.params.id, direction);
    console.log('[DEBUG] moveTask result:', success);
    res.json({ success });
});

// 标记任务完成
app.post('/api/todo/tasks/:id/complete', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    // [TD-2026-04-08] 检查任务是否存在
    if (!todoDb.taskExists(req.params.id)) {
        return res.status(404).json({ success: false, error: '任务不存在' });
    }
    todoDb.updateTask(req.params.id, { completed: 1 });
    // [TD-2026-04-08] 完成任务后自动解绑会话
    todoDb.unbindTaskByTaskId(req.params.id);
    res.json({ success: true });
});

// 重置任务进度
app.post('/api/todo/tasks/:id/reset', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    // [TD-2026-04-08] 检查任务是否存在
    if (!todoDb.taskExists(req.params.id)) {
        return res.status(404).json({ success: false, error: '任务不存在' });
    }
    todoDb.updateTask(req.params.id, { current_step: 0, completed: 0 });
    res.json({ success: true });
});

// [REQ-001] 启动任务 - 2026-04-14
app.post('/api/todo/tasks/:id/start', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }

    const taskId = req.params.id;
    const force = (req.body && req.body.force) || false;

    // 获取任务
    const task = todoDb.getTask(taskId);
    if (!task) {
        return res.status(404).json({ success: false, error: '任务不存在' });
    }

    // 如果任务已完成且未强制，返回提示
    if (task.completed && !force) {
        return res.status(400).json({
            success: false,
            error: 'Task already completed. Use force=true to restart.',
            code: 'TASK_COMPLETED'
        });
    }

    // 如果强制重新开始，重置状态
    if (force && task.completed) {
        todoDb.db.run(
            "UPDATE todo_tasks SET completed = 0, progress = '0', need_start = 1, current_step = 0 WHERE id = ?",
            [taskId]
        );
    } else {
        // 设置启动标记
        todoDb.db.run("UPDATE todo_tasks SET need_start = 1 WHERE id = ?", [taskId]);
    }

    todoDb.save();

    res.json({ success: true, data: { task_id: taskId, need_start: true } });
});

// [REQ-003] 更新任务进度 - 2026-04-14
app.put('/api/todo/tasks/:id/progress', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }

    const taskId = req.params.id;
    const { progress, need_start, claude_session_id } = req.body || {};

    // 检查任务是否存在
    if (!todoDb.taskExists(taskId)) {
        return res.status(404).json({ success: false, error: '任务不存在' });
    }

    const updates = [];
    const values = [];

    if (progress !== undefined) {
        updates.push('progress = ?');
        values.push(progress);
    }
    if (need_start !== undefined) {
        updates.push('need_start = ?');
        values.push(need_start);
    }
    if (claude_session_id !== undefined) {
        updates.push('claude_session_id = ?');
        values.push(claude_session_id);
    }

    if (updates.length === 0) {
        return res.json({ success: true });
    }

    values.push(taskId);
    todoDb.db.run(
        `UPDATE todo_tasks SET ${updates.join(', ')} WHERE id = ?`,
        values
    );
    todoDb.save();

    res.json({ success: true });
});

// [REQ-003] 获取任务状态 - 2026-04-14
app.get('/api/todo/tasks/:id/status', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }

    const taskId = req.params.id;

    // 获取任务
    const task = todoDb.getTask(taskId);
    if (!task) {
        return res.status(404).json({ success: false, error: '任务不存在' });
    }

    // 获取步骤信息
    const steps = todoDb.getSteps(taskId);

    // 解析进度
    const progressParts = String(task.progress || '0').split('.');
    const stepIndex = parseInt(progressParts[0]) || 0;
    const subPhase = parseInt(progressParts[1]) || 0;

    res.json({
        success: true,
        data: {
            task_id: taskId,
            status: task.completed ? 'completed' : (task.need_start ? 'in_progress' : 'not_started'),
            progress: task.progress || '0',
            completed: task.completed,
            need_start: task.need_start,
            claude_session_id: task.claude_session_id || '',
            current_step: {
                index: stepIndex,
                sub_phase: subPhase,
                total_steps: steps.length
            }
        }
    });
});

// 获取任务步骤
app.get('/api/todo/tasks/:taskId/steps', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const steps = todoDb.getSteps(req.params.taskId);
    res.json({ success: true, steps });
});

// 创建步骤
app.post('/api/todo/tasks/:taskId/steps', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    // [TD-2026-04-08] 检查任务是否存在
    if (!todoDb.taskExists(req.params.taskId)) {
        return res.status(404).json({ success: false, error: '任务不存在' });
    }
    const { title, preScript, prompt, postScript, note } = req.body;
    if (!title || !title.trim()) {
        return res.status(400).json({ error: '步骤标题不能为空' });
    }
    const step = todoDb.createStep(req.params.taskId, title.trim(), preScript, prompt, postScript, note);
    res.json({ success: true, step });
});

// 更新步骤
app.patch('/api/todo/steps/:id', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    // [TD-2026-04-08] 检查步骤是否存在
    if (!todoDb.stepExists(req.params.id)) {
        return res.status(404).json({ success: false, error: '步骤不存在' });
    }
    todoDb.updateStep(req.params.id, req.body);
    res.json({ success: true });
});

// 删除步骤
app.delete('/api/todo/steps/:id', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    // [TD-2026-04-08] 删除步骤允许幂等操作，不返回错误
    todoDb.deleteStep(req.params.id);
    res.json({ success: true });
});

// 获取所有类型
app.get('/api/todo/types', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const types = todoDb.getTypes();
    res.json({ success: true, types });
});

// ============================================================
// 任务模板 API
// ============================================================

// 获取所有模板
app.get('/api/todo/templates', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const templates = todoDb.getTemplates();
    res.json({ success: true, templates });
});

// 获取单个模板
app.get('/api/todo/templates/:id', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const template = todoDb.getTemplate(req.params.id);
    console.log('[API] 获取模板:', req.params.id);
    console.log('[API] 模板数据:', JSON.stringify(template, null, 2));
    if (!template) {
        return res.status(404).json({ error: 'Template not found' });
    }
    res.json({ success: true, template });
});

// 创建模板
app.post('/api/todo/templates', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { name, description, isSimple, steps, afterGuideAction } = req.body;
    if (!name || !name.trim()) {
        return res.status(400).json({ error: '模板名称不能为空' });
    }
    const template = todoDb.createTemplate(name.trim(), description || '', isSimple !== false ? 1 : 0, steps || [], afterGuideAction || 'edit');
    res.json({ success: true, template });
});

// 更新模板
app.patch('/api/todo/templates/:id', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { name, description, isSimple, afterGuideAction } = req.body;
    todoDb.updateTemplate(req.params.id, { name, description, is_simple: isSimple, after_guide_action: afterGuideAction });
    res.json({ success: true });
});

// 删除模板
app.delete('/api/todo/templates/:id', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const success = todoDb.deleteTemplate(req.params.id);
    if (!success) {
        return res.status(400).json({ error: '系统模板不可删除' });
    }
    res.json({ success: true });
});

// 获取模板步骤
app.get('/api/todo/templates/:id/steps', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const steps = todoDb.getTemplateSteps(req.params.id);
    res.json({ success: true, steps });
});

// 创建模板步骤
app.post('/api/todo/templates/:id/steps', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { title, preCommand, builtinPrompt, promptGuide, postCommand, autoComplete } = req.body;
    if (!title || !title.trim()) {
        return res.status(400).json({ error: '步骤标题不能为空' });
    }
    const step = todoDb.createTemplateStep(req.params.id, title.trim(), preCommand, builtinPrompt, promptGuide, postCommand, autoComplete ? 1 : 0);
    res.json({ success: true, step });
});

// 更新模板步骤
app.patch('/api/todo/template-steps/:id', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { title, preCommand, builtinPrompt, promptGuide, postCommand, autoComplete } = req.body;
    todoDb.updateTemplateStep(req.params.id, { title, pre_command: preCommand, builtin_prompt: builtinPrompt, prompt_guide: promptGuide, post_command: postCommand, auto_complete: autoComplete });
    res.json({ success: true });
});

// 删除模板步骤
app.delete('/api/todo/template-steps/:id', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    todoDb.deleteTemplateStep(req.params.id);
    res.json({ success: true });
});

// ========== 模板常用提示词 API ==========
// [REQ-001] 获取模板常用提示词列表 - 2026-04-21
app.get('/api/todo/templates/:id/common-prompts', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const prompts = todoDb.getTemplateCommonPrompts(req.params.id);
    res.json({ success: true, prompts });
});

// [REQ-001] 添加模板常用提示词 - 2026-04-21
app.post('/api/todo/templates/:id/common-prompts', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { content, scenario } = req.body;
    if (!content || !content.trim()) {
        return res.status(400).json({ error: '提示词内容不能为空' });
    }
    const prompt = todoDb.createTemplateCommonPrompt(req.params.id, content.trim(), scenario || '');
    res.json({ success: true, prompt });
});

// [REQ-001] 更新模板常用提示词 - 2026-04-21
app.put('/api/todo/common-prompts/:promptId', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { content, scenario } = req.body;
    todoDb.updateTemplateCommonPrompt(req.params.promptId, content, scenario);
    res.json({ success: true });
});

// [REQ-001] 删除模板常用提示词 - 2026-04-21
app.delete('/api/todo/common-prompts/:promptId', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    todoDb.deleteTemplateCommonPrompt(req.params.promptId);
    res.json({ success: true });
});

// ========== 会话通用提示词 API ==========
// [REQ-002, REQ-003] 获取会话可用的所有提示词（模板+通用） - 2026-04-21
app.get('/api/sessions/:sessionId/common-prompts', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const sessionId = req.params.sessionId;
    const result = todoDb.getSessionCommonPrompts(sessionId);
    res.json({ success: true, ...result });
});

// [REQ-003] 添加会话通用提示词 - 2026-04-21
app.post('/api/sessions/:sessionId/common-prompts', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { content, scenario } = req.body;
    if (!content || !content.trim()) {
        return res.status(400).json({ error: '提示词内容不能为空' });
    }
    const prompt = todoDb.createSessionCommonPrompt(req.params.sessionId, content.trim(), scenario || '');
    res.json({ success: true, prompt });
});

// [REQ-003] 删除会话通用提示词 - 2026-04-21
app.delete('/api/sessions/:sessionId/common-prompts/:promptId', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    todoDb.deleteSessionCommonPrompt(req.params.promptId);
    res.json({ success: true });
});

// ========== 会话任务绑定 API ==========
// [REQ-002] 获取会话绑定的任务
app.get('/api/sessions/:sessionId/bound-task', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const task = todoDb.getBoundTask(req.params.sessionId);
    res.json({ success: true, task });
});

// [REQ-003] 绑定任务到会话
app.post('/api/sessions/:sessionId/bind-task', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { taskId } = req.body;
    if (!taskId) {
        return res.status(400).json({ error: 'taskId is required' });
    }

    const result = todoDb.bindTask(req.params.sessionId, taskId);
    if (result.error === 'task_already_bound') {
        return res.status(409).json({
            success: false,
            error: 'task_already_bound',
            message: '该任务已被其他会话绑定'
        });
    }
    res.json({ success: true });
});

// [REQ-000] 快速创建任务 - 2026-04-11
// 用途：在会话绑定列表中快速创建任务
app.post('/api/sessions/:sessionId/quick-task', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }

    const { sessionId } = req.params;
    const { title, type, template_id } = req.body;

    if (!title || !title.trim()) {
        return res.status(400).json({ success: false, error: '任务标题不能为空' });
    }

    // 获取会话绑定的列表
    const boundList = todoDb.getSessionLists(sessionId);
    if (!boundList) {
        return res.status(400).json({ success: false, error: '会话未绑定列表' });
    }

    // 创建任务
    const task = todoDb.createTask(
        boundList.list_id,
        title.trim(),
        type || 'default',
        1, // is_simple
        '', // note
        null, // type_params
        template_id || null
    );

    console.log(`[API] Quick created task "${title}" in list ${boundList.list_id}`);
    res.json({ success: true, task });
});

// [REQ-003] 解绑任务
app.delete('/api/sessions/:sessionId/unbind-task', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { taskId } = req.body;
    if (!taskId) {
        return res.status(400).json({ error: 'taskId is required' });
    }
    todoDb.unbindTask(req.params.sessionId, taskId);
    res.json({ success: true });
});

// ========== 任务评价 API ==========
// [REQ-003] 任务模板评分评价功能

// 提交任务评价
app.post('/api/task/rating', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { taskId, rating, feedback } = req.body;

    if (!taskId) {
        return res.status(400).json({ error: 'taskId is required' });
    }
    if (!rating || rating < 1 || rating > 5) {
        return res.status(400).json({ error: 'rating must be between 1 and 5' });
    }

    // 获取任务的 template_id
    const task = todoDb.getTask(taskId);
    const templateId = task ? task.template_id : null;

    // 生成唯一 ID
    const ratingId = require('crypto').randomUUID();

    todoDb.db.run(
        `INSERT INTO task_ratings (id, task_id, template_id, rating, feedback) VALUES (?, ?, ?, ?, ?)`,
        [ratingId, taskId, templateId, rating, feedback || null],
        function(err) {
            if (err) {
                console.error('[API] Error saving rating:', err);
                return res.status(500).json({ error: 'Failed to save rating' });
            }
            res.json({ success: true, ratingId });
        }
    );
});

// 获取任务评价
app.get('/api/task/:taskId/rating', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    todoDb.db.get(
        `SELECT * FROM task_ratings WHERE task_id = ? ORDER BY created_at DESC LIMIT 1`,
        [req.params.taskId],
        (err, row) => {
            if (err) {
                return res.status(500).json({ error: 'Failed to get rating' });
            }
            res.json({ success: true, rating: row || null });
        }
    );
});

// 获取模板评价统计
app.get('/api/template/:templateId/ratings', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    todoDb.db.all(
        `SELECT rating, COUNT(*) as count, AVG(rating) as avg_rating FROM task_ratings WHERE template_id = ? GROUP BY template_id`,
        [req.params.templateId],
        (err, rows) => {
            if (err) {
                return res.status(500).json({ error: 'Failed to get ratings' });
            }
            res.json({ success: true, stats: rows[0] || null });
        }
    );
});

// ========== 会话关联列表 API ==========

// [REQ-000][REQ-004] 获取会话绑定的列表（单一列表）
app.get('/api/sessions/:sessionId/lists', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const list = todoDb.getSessionLists(req.params.sessionId);
    // 返回单一列表对象（可能为 null）
    res.json({ success: true, list });
});

// [REQ-000][REQ-003] 关联列表到会话（一对一，支持切换）
app.post('/api/sessions/:sessionId/lists', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { listId } = req.body;
    if (!listId) {
        return res.status(400).json({ error: 'listId is required' });
    }

    // [REQ-003] 获取旧列表信息（用于判断是否切换）
    const oldList = todoDb.getSessionLists(req.params.sessionId);

    // 执行绑定（会自动删除旧绑定）
    const link = todoDb.linkListToSession(req.params.sessionId, listId);

    res.json({
        success: true,
        link,
        switchedFrom: oldList?.list_id || null
    });
});

// 取消关联列表
app.delete('/api/sessions/:sessionId/lists/:listId', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    todoDb.unlinkListFromSession(req.params.sessionId, req.params.listId);
    res.json({ success: true });
});

// 获取会话关联列表下的所有任务（用于任务选择器）
app.get('/api/sessions/:sessionId/list-tasks', (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const tasks = todoDb.getSessionListTasks(req.params.sessionId);
    // 为每个任务添加步骤信息
    const tasksWithSteps = tasks.map(todo => ({
        ...todo,
        steps: todoDb.getSteps(todo.id)
    }));
    res.json({ success: true, tasks: tasksWithSteps });
});

// 执行步骤前置脚本
// [TD-session_task_pre_script_issue] 修复：将脚本发送到会话终端执行，而不是在服务端后台执行
app.post('/api/todo/steps/:id/execute-pre', async (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { sessionId } = req.body;

    // 获取步骤信息
    const steps = todoDb.db.exec("SELECT * FROM todo_steps WHERE id = ?", [req.params.id]);
    if (steps.length === 0 || steps[0].values.length === 0) {
        return res.status(404).json({ error: 'Step not found' });
    }

    const columns = steps[0].columns;
    const step = {};
    columns.forEach((col, i) => step[col] = steps[0].values[0][i]);

    if (!step.pre_script) {
        return res.json({ success: true, result: { status: 'complete', message: '无前置脚本' } });
    }

    // [TD-session_task_pre_script_issue] 获取会话，将脚本发送到 PTY 终端执行
    if (!sessionId) {
        return res.json({ success: false, error: '缺少 sessionId' });
    }

    const session = sessions.get(sessionId);
    if (!session) {
        return res.json({ success: false, error: '会话不存在' });
    }

    if (!session.ptyProcess || session.status === 'exited') {
        return res.json({ success: false, error: '会话终端未运行' });
    }

    console.log(`[API] Executing pre-script in session ${sessionId.slice(0, 8)} terminal`);

    // [REQ-002] 使用脚本解析器支持键盘组合键
    // 将脚本逐行发送到终端执行，每行命令执行后等待终端静默
    const scriptLines = step.pre_script.split('\n').filter(line => line.trim());
    for (const line of scriptLines) {
        const { content, hasEnter } = parseScriptLine(line);
        const toSend = hasEnter ? content + '\r' : content;
        console.log(`[API] Sending command: ${line} -> ${JSON.stringify(toSend)}`);
        session.ptyProcess.write(toSend);
        // 等待终端静默，确保命令执行完成
        await session.waitForIdle(1500);
    }

    // 通过 WebSocket 推送脚本执行通知
    session.notifySubscribers({
        type: 'script_result',
        sessionId,
        stepId: req.params.id,
        scriptType: 'pre',
        result: { status: 'complete', message: '前置脚本已发送到终端执行' }
    });

    res.json({ success: true, result: { status: 'complete', message: '前置脚本已发送到终端执行' } });
});

// 执行步骤后置脚本
// [TD-session_task_pre_script_issue] 修复：将脚本发送到会话终端执行，而不是在服务端后台执行
app.post('/api/todo/steps/:id/execute-post', async (req, res) => {
    if (!todoDb) {
        return res.status(503).json({ error: 'Database not initialized' });
    }
    const { sessionId, taskId } = req.body;

    // 获取步骤信息
    const steps = todoDb.db.exec("SELECT * FROM todo_steps WHERE id = ?", [req.params.id]);
    if (steps.length === 0 || steps[0].values.length === 0) {
        return res.status(404).json({ error: 'Step not found' });
    }

    const columns = steps[0].columns;
    const step = {};
    columns.forEach((col, i) => step[col] = steps[0].values[0][i]);

    // 更新任务步骤进度的辅助函数
    const updateTaskProgress = () => {
        if (taskId) {
            const allSteps = todoDb.getSteps(taskId);
            const currentIdx = allSteps.findIndex(s => s.id === req.params.id);
            if (currentIdx >= 0 && currentIdx < allSteps.length - 1) {
                // 还有下一步
                todoDb.updateTask(taskId, { current_step: currentIdx + 1 });
            } else {
                // 最后一步，标记完成
                todoDb.updateTask(taskId, { current_step: allSteps.length, completed: 1 });
            }
        }
    };

    if (!step.post_script) {
        updateTaskProgress();
        return res.json({ success: true, result: { status: 'complete', message: '无后置脚本' } });
    }

    // [TD-session_task_pre_script_issue] 获取会话，将脚本发送到 PTY 终端执行
    if (!sessionId) {
        updateTaskProgress();
        return res.json({ success: true, result: { status: 'complete', message: '缺少 sessionId，跳过后置脚本' } });
    }

    const session = sessions.get(sessionId);
    if (!session || !session.ptyProcess || session.status === 'exited') {
        updateTaskProgress();
        return res.json({ success: true, result: { status: 'complete', message: '会话终端未运行，跳过后置脚本' } });
    }

    console.log(`[API] Executing post-script in session ${sessionId.slice(0, 8)} terminal`);

    // [REQ-002] 使用脚本解析器支持键盘组合键
    // 将脚本逐行发送到终端执行，每行命令执行后等待终端静默
    const scriptLines = step.post_script.split('\n').filter(line => line.trim());
    for (const line of scriptLines) {
        const { content, hasEnter } = parseScriptLine(line);
        const toSend = hasEnter ? content + '\r' : content;
        console.log(`[API] Sending command: ${line} -> ${JSON.stringify(toSend)}`);
        session.ptyProcess.write(toSend);
        // 等待终端静默，确保命令执行完成
        await session.waitForIdle(1500);
    }

    // 更新任务步骤进度
    updateTaskProgress();

    // 通过 WebSocket 推送脚本执行通知
    session.notifySubscribers({
        type: 'script_result',
        sessionId,
        stepId: req.params.id,
        scriptType: 'post',
        result: { status: 'complete', message: '后置脚本已发送到终端执行' },
        taskId
    });

    res.json({ success: true, result: { status: 'complete', message: '后置脚本已发送到终端执行' } });
});

// ============================================================
// 测试 API - 用于验证脚本解析
// ============================================================

// 测试脚本解析 API - 返回解析结果，不实际发送到终端
app.post('/api/test/parse-script', (req, res) => {
    const { lines } = req.body;

    if (!lines || !Array.isArray(lines)) {
        return res.status(400).json({ error: 'lines 必须是字符串数组' });
    }

    const results = lines.map(line => {
        const { content, hasEnter } = parseScriptLine(line);
        const toSend = hasEnter ? content + '\r' : content;

        // 将内容转换为可读的十六进制表示
        const hexContent = Buffer.from(toSend).toString('hex');
        const readableContent = toSend
            .replace(/\x1b/g, '<ESC>')
            .replace(/\r/g, '<CR>')
            .replace(/\n/g, '<LF>')
            .replace(/\t/g, '<TAB>')
            .replace(/\x01/g, '<Ctrl+A>')
            .replace(/\x02/g, '<Ctrl+B>')
            .replace(/\x03/g, '<Ctrl+C>')
            .replace(/\x04/g, '<Ctrl+D>')
            .replace(/\x05/g, '<Ctrl+E>')
            .replace(/\x06/g, '<Ctrl+F>')
            .replace(/\x07/g, '<Ctrl+G>')
            .replace(/\x08/g, '<BACKSPACE>')
            .replace(/\x09/g, '<TAB>');

        return {
            original: line,
            parsed: content,
            hasEnter,
            toSend,
            hex: hexContent,
            readable: readableContent
        };
    });

    res.json({ success: true, results });
});

app.use(express.static(path.join(__dirname, 'public')));

// 创建新会话
app.post('/api/sessions', (req, res) => {
  // 获取参数
  const { name, notifyOnComplete, projectPath, initCommands } = req.body;

  // 确定工作目录：优先使用传入的 projectPath，否则使用 nmc-shell.ps1 所在目录
  let workPath;
  if (projectPath && projectPath.trim()) {
    workPath = projectPath.trim();
  } else if (NMC_SHELL_PATH) {
    workPath = path.dirname(NMC_SHELL_PATH);
  } else {
    return res.status(400).json({ error: 'NMC Shell not installed. Please install nmc-shell first.' });
  }

  // 检查路径是否存在
  if (!fs.existsSync(workPath)) {
    return res.status(400).json({ error: `项目路径不存在: ${workPath}` });
  }

  // [REQ-008] 使用默认通知配置 - 2026-04-20
  // 用途：新建会话时，若未指定 notifyOnComplete，则使用全局默认值
  const sessionNotifyOnComplete = req.body.hasOwnProperty('notifyOnComplete')
    ? notifyOnComplete
    : (config.defaultNotifyOnComplete !== false); // 默认 true

  const sessionId = uuidv4();
  const session = new Session(
    sessionId,
    workPath,
    name || null,
    sessionNotifyOnComplete,
    initCommands || []
  );
  sessions.set(sessionId, session);

  try {
    session.start();

    // 保存会话配置到数据库
    if (todoDb) {
      todoDb.saveSessionConfig(session);
      // [REQ-001] 新建会话自动绑定默认列表 - 2026-04-11
      // 用途：确保新会话始终有一个可引用的列表
      const defaultList = todoDb.getDefaultList();
      if (defaultList) {
        todoDb.linkListToSession(sessionId, defaultList.id);
        console.log(`[Session] Auto-linked session ${sessionId.slice(0, 8)} to default list`);
      }
    }

    res.json({
      success: true,
      session: session.toJSON()
    });
  } catch (err) {
    sessions.delete(sessionId);
    res.status(500).json({ error: err.message });
  }
});

// 列出所有会话
app.get('/api/sessions', (req, res) => {
  const sessionList = Array.from(sessions.values()).map(s => s.toJSON());
  console.log(`[API] GET /api/sessions - returning ${sessionList.length} sessions`);
  if (sessionList.length > 0) {
    console.log(`[API] Session IDs: ${sessionList.map(s => s.id.slice(0, 8)).join(', ')}`);
  }
  res.json({ sessions: sessionList });
});

// 获取会话详情
app.get('/api/sessions/:id', (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }
  // [TD-2026-04-08] 修复：添加 success 字段以保持 API 响应一致性
  res.json({ success: true, session: session.toJSON() });
});

// 获取会话输出历史
// [TD-session_display_limit] 支持分页参数和方向
app.get('/api/sessions/:id/output', (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const limit = parseInt(req.query.limit) || 200;
  const offset = parseInt(req.query.offset) || 0;
  const direction = req.query.direction || 'asc'; // 'asc' 从旧到新，'desc' 从新到旧

  // 使用新的分页方法
  const result = session.getOutputHistory({ offset, limit, direction });

  res.json({
    sessionId: session.id,
    output: result.entries,
    total: result.total,
    hasMore: result.hasMore,
    memoryCache: result.memoryCache
  });
});

// 向会话发送输入
app.post('/api/sessions/:id/input', (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const { input } = req.body;
  if (!input) {
    return res.status(400).json({ error: 'input is required' });
  }

  const success = session.sendInput(input);
  res.json({ success });
});

// 更新会话属性
app.patch('/api/sessions/:id', (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const updates = {};

  // 更新 name
  if (req.body.hasOwnProperty('name')) {
    session.name = req.body.name;
    updates.name = req.body.name;
  }

  // 更新 notifyOnComplete 状态
  if (req.body.hasOwnProperty('notifyOnComplete')) {
    session.notifyOnComplete = Boolean(req.body.notifyOnComplete);
    updates.notifyOnComplete = session.notifyOnComplete;
  }

  // 更新 initCommands
  if (req.body.hasOwnProperty('initCommands')) {
    session.initCommands = req.body.initCommands;
    updates.initCommands = req.body.initCommands;
  }

  // [REQ-004] 更新备注 - 2026-04-20
  if (req.body.hasOwnProperty('remark')) {
    session.remark = req.body.remark || null;
    updates.remark = session.remark;
  }

  // [REQ-004] 更新备注来源
  if (req.body.hasOwnProperty('remarkSource')) {
    session.remarkSource = req.body.remarkSource || null;
    updates.remarkSource = session.remarkSource;
  }

  // 同步更新数据库
  if (todoDb && Object.keys(updates).length > 0) {
    todoDb.updateSessionConfig(req.params.id, updates);
  }

  res.json({ success: true, session: session.toJSON() });
});

// [REQ-notify_refactor] 触发测试通知 - 2026-04-21
// 用途：快速模拟任务完成时的通知效果，测试通知配置是否正常工作
app.post('/api/sessions/:id/test-notify', async (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  try {
    // 检查是否有配置的通知渠道
    const channels = config.notifyChannels?.filter(c => c.enabled) || [];

    if (channels.length === 0) {
      return res.status(400).json({ error: '未配置通知渠道，请先在设置中配置并启用通知渠道' });
    }

    // 获取任务信息（如果有绑定任务）
    const task = getSessionTaskInfo(req.params.id);

    // 直接调用多渠道发送，不使用合并队列
    const results = [];
    for (const channel of channels) {
      try {
        const notifyData = buildNotifyDataForChannel(channel, session, task);
        notifyData.sessionId = session.id;
        await sendToChannel(channel, notifyData);
        results.push({ channel: channel.type, status: 'success' });
        console.log(`[TestNotify] ✅ Sent via ${channel.type}`);
      } catch (error) {
        results.push({ channel: channel.type, status: 'failed', error: error.message });
        console.error(`[TestNotify] ❌ Failed via ${channel.type}:`, error.message);
      }
    }

    const successCount = results.filter(r => r.status === 'success').length;

    res.json({
      success: successCount > 0,
      channels: successCount,
      total: channels.length,
      details: results
    });
  } catch (error) {
    console.error('[TestNotify] Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// 终止会话
app.delete('/api/sessions/:id', (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  session.kill();
  sessions.delete(req.params.id);

  // 删除持久化记录
  if (todoDb) {
    todoDb.deleteSessionConfig(req.params.id);
  }

  res.json({ success: true });
});

// [REQ-session_reset] 重置会话 - 关闭终端并重新初始化
// 用途：在会话出现异常时，可以重置会话继续使用，而不需要终止后重新创建
app.post('/api/sessions/:id/reset', (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }

  try {
    // [REQ-session_reset] 设置重置标志，防止 onExit 回调干扰 - 2026-04-14
    session._isResetting = true;

    // 关闭现有终端
    session.kill();

    // 重置会话状态
    session.status = 'idle';
    session.output = [];
    session.outputSeq = 0;
    session.totalOutputLines = 0;
    session.outputFile = null;
    session.outputStream = null;
    session.ptyProcess = null;

    // 重新初始化检测器
    // [FIX-idle_detection_too_short] 静默检测器阈值调整为 3 秒 - 2026-04-18
    session.idleDetector = new IdleDetector(3000);
    session.activeDetector = new ActiveDetector(10);
    session.activeDetector.onActive(() => {
      if (session.status === 'idle') {
        session.status = 'active';
        session.notifySubscribers({
          type: 'status_change',
          sessionId: session.id,
          status: 'active'
        });
      }
    });
    session.idleDetector.onIdle(() => {
      session.requestSnapshot();
      if (session.status === 'active') {
        session.status = 'idle';
        session.notifySubscribers({
          type: 'status_change',
          sessionId: session.id,
          status: 'idle'
        });
        if (session.notifyOnComplete) {
          sendCompletionNotify(session);
        }
      }
      session.activeDetector.reset();
    });

    // 重新启动终端
    session.start();

    // [REQ-session_reset] 延迟清除重置标志，等待旧进程完全退出
    // 原因：kill() 是异步的，旧进程 onExit 回调可能在 start() 之后才触发
    // 延迟 500ms 确保旧进程退出事件已被处理
    setTimeout(() => {
      session._isResetting = false;
    }, 500);

    res.json({ success: true, session: session.toJSON() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// 设置 API
// ============================================================

// [REQ-004] 获取设置 - 包含日志配置字段
app.get('/api/settings', (req, res) => {
  // [DEBUG] 调试 env 字段
  console.log('[Settings API] config.env:', config.env, ', process.env.ENV:', process.env.ENV);
  res.json({
    ...config,
    // [REQ-001] logEnabled 已包含在 config 中
    // [REQ-001] logDir 已包含在 config 中
    port: parseInt(process.env.PORT) || config.port || 3344,
    env: config.env || 'test'
  });
});

// [REQ-004] 更新设置 - 支持日志配置、cc-client配置、通知合并
// [REQ-notify_refactor] 支持多渠道通知配置 - 2026-04-20
app.post('/api/settings', (req, res) => {
  const { mappedAddress, notifyType,
          webhookUrl, dingtalkWebhookUrl, dingtalkSecret, feishuWebhookUrl,
          logEnabled,
          // [REQ-notify_merge] 通知合并配置 - 2026-04-08
          notifyMergeWindow,
          // [REQ-cc_client] cc-client 配置 - 2026-04-08
          ccClientApiUrl, ccClientToken, ccClientSessionKey,
          // [REQ-notify_refactor] 多渠道通知配置 - 2026-04-20
          notifyChannels,
          defaultNotifyOnComplete } = req.body;

  if (mappedAddress !== undefined) config.mappedAddress = mappedAddress;
  if (notifyType) config.notifyType = notifyType;
  if (webhookUrl !== undefined) config.webhookUrl = webhookUrl;
  if (dingtalkWebhookUrl !== undefined) config.dingtalkWebhookUrl = dingtalkWebhookUrl;
  if (dingtalkSecret !== undefined) config.dingtalkSecret = dingtalkSecret;
  if (feishuWebhookUrl !== undefined) config.feishuWebhookUrl = feishuWebhookUrl;
  if (logEnabled !== undefined) config.logEnabled = logEnabled;  // [REQ-004] 保存日志开关

  // [REQ-notify_merge] 保存通知合并窗口配置 - 2026-04-08
  if (notifyMergeWindow !== undefined) config.notifyMergeWindow = parseInt(notifyMergeWindow) || 0;

  // [REQ-cc_client] 保存 cc-client 配置 - 2026-04-08
  if (ccClientApiUrl !== undefined) config.ccClientApiUrl = ccClientApiUrl;
  if (ccClientToken !== undefined) config.ccClientToken = ccClientToken;
  if (ccClientSessionKey !== undefined) config.ccClientSessionKey = ccClientSessionKey;

  // [REQ-notify_refactor] 保存多渠道通知配置 - 2026-04-20
  if (notifyChannels !== undefined) {
    // 验证必填字段
    for (const channel of notifyChannels) {
      if (channel.enabled) {
        const error = validateChannelConfig(channel);
        if (error) {
          return res.status(400).json({ error });
        }
      }
    }
    config.notifyChannels = notifyChannels;
  }

  if (defaultNotifyOnComplete !== undefined) {
    config.defaultNotifyOnComplete = defaultNotifyOnComplete;
  }

  saveConfig();
  res.json({ success: true, config });
});

// [REQ-notify_refactor] 验证渠道配置 - 2026-04-20
function validateChannelConfig(channel) {
  if (channel.type === 'wecom' && !channel.webhookUrl) {
    return '企业微信通知需要配置 Webhook URL';
  }
  if (channel.type === 'dingtalk' && !channel.dingtalkWebhookUrl) {
    return '钉钉通知需要配置 Webhook URL';
  }
  if (channel.type === 'feishu' && !channel.feishuWebhookUrl) {
    return '飞书通知需要配置 Webhook URL';
  }
  // [REQ-dim] Mattermost/Dim webhook 验证 - 2026-04-21
  if (channel.type === 'dim' && !channel.dimWebhookUrl) {
    return 'Dim 通知需要配置 Webhook URL';
  }
  if (channel.type === 'cc-client') {
    if (!channel.ccClientApiUrl || !channel.ccClientToken || !channel.ccClientSessionKey) {
      return 'CC Client 通知需要配置完整 API 信息';
    }
  }
  return null;
}

// [REQ-003] 清理日志文件
app.post('/api/logs/clear', (req, res) => {
  const { confirm } = req.body;

  if (!confirm) {
    return res.status(400).json({ error: '需要确认操作' });
  }

  const env = process.env.ENV || 'test';
  const logDir = path.resolve(config.logDir || `logs/sessions_${env}`);

  if (!fs.existsSync(logDir)) {
    return res.json({
      success: true,
      fileCount: 0,
      message: '日志目录不存在'
    });
  }

  try {
    let fileCount = 0;
    const files = fs.readdirSync(logDir);

    files.forEach(file => {
      const filePath = path.join(logDir, file);
      try {
        if (fs.statSync(filePath).isFile() && file.endsWith('.ansi')) {
          fs.unlinkSync(filePath);
          fileCount++;
        }
      } catch (e) {
        console.error(`[Log] Failed to delete ${filePath}:`, e.message);
      }
    });

    console.log(`[Log] [REQ-003] Cleared ${fileCount} log files from ${logDir}`);

    res.json({
      success: true,
      fileCount,
      message: `已清理 ${fileCount} 个日志文件`
    });
  } catch (err) {
    console.error('[Log] Failed to clear logs:', err.message);
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

// 测试 Webhook 连通性
app.post('/api/test-webhook', async (req, res) => {
  const { webhookUrl, type = 'wecom', secret } = req.body;

  // [TD-2026-04-08] cc-client 类型使用独立参数
  if (type === 'cc-client') {
    const apiUrl = req.body.apiUrl || config.ccClientApiUrl;
    const token = req.body.token || config.ccClientToken;
    const sessionKey = req.body.sessionKey || config.ccClientSessionKey;

    if (!apiUrl || !token || !sessionKey) {
      return res.status(400).json({ success: false, error: 'cc-client 配置不完整，需要 apiUrl、token、sessionKey' });
    }

    // 验证 URL 格式
    try {
      new URL(apiUrl);
    } catch (e) {
      return res.status(400).json({ success: false, error: 'API 地址格式无效' });
    }

    try {
      const testMessage = {
        session_key: sessionKey,
        content: '【CC Remote Manager】Webhook 测试成功！',
        url: `${config.mappedAddress || 'http://localhost:3344'}/index.html`
      };

      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(testMessage)
      });

      const result = await response.json();

      if (response.ok) {
        res.json({ success: true, message: 'cc-client 通知测试成功', response: result });
      } else {
        res.json({ success: false, error: result.error || result.message || 'cc-client 调用失败', response: result });
      }
    } catch (error) {
      res.json({ success: false, error: `请求失败: ${error.message}` });
    }
    return;
  }

  if (!webhookUrl) {
    return res.status(400).json({ success: false, error: 'Webhook 地址不能为空' });
  }

  // 验证 URL 格式
  try {
    new URL(webhookUrl);
  } catch (e) {
    return res.status(400).json({ success: false, error: 'Webhook 地址格式无效' });
  }

  try {
    let testMessage = {};
    let requestUrl = webhookUrl;

    if (type === 'wecom') {
      // 企业微信
      testMessage = {
        msgtype: 'text',
        text: { content: '【CC Remote Manager】Webhook 测试成功！' }
      };
    } else if (type === 'dingtalk') {
      // 钉钉
      testMessage = {
        msgtype: 'text',
        text: { content: '【CC Remote Manager】Webhook 测试成功！' }
      };

      // 如果有签名密钥，计算签名
      if (secret) {
        const crypto = require('crypto');
        const timestamp = Date.now();
        const stringToSign = timestamp + '\n' + secret;
        const hmac = crypto.createHmac('sha256', secret);
        hmac.update(stringToSign);
        const sign = encodeURIComponent(hmac.digest('base64'));
        requestUrl = `${webhookUrl}&timestamp=${timestamp}&sign=${sign}`;
      }
    } else if (type === 'feishu') {
      // 飞书
      testMessage = {
        msg_type: 'text',
        content: { text: '【CC Remote Manager】Webhook 测试成功！' }
      };
    } else if (type === 'dim') {
      // [REQ-dim] Mattermost/Dim webhook 测试 - 2026-04-21
      testMessage = {
        text: '【CC Remote Manager】Webhook 测试成功！',
        username: 'CC Manager'
      };
    }

    const response = await fetch(requestUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(testMessage)
    });

    const result = await response.json();

    // 不同平台成功判断
    const isSuccess = type === 'feishu'
      ? result.StatusCode === 0 || response.ok
      : result.errcode === 0 || response.ok;

    if (isSuccess) {
      res.json({ success: true, message: 'Webhook 测试成功' });
    } else {
      res.json({ success: false, error: result.errmsg || result.msg || 'Webhook 调用失败' });
    }
  } catch (error) {
    res.json({ success: false, error: `请求失败: ${error.message}` });
  }
});

// 目录选择对话框（Windows）
app.get('/api/browse-folder', (req, res) => {
  const { execSync, spawn } = require('child_process');

  // 获取上次使用的路径作为初始目录
  const initialPath = config.recentPaths.length > 0 ? config.recentPaths[0] : '';

  try {
    // 写入临时 PowerShell 脚本文件
    const scriptPath = path.join(__dirname, 'temp_browse.ps1');
    const scriptContent = `Add-Type -AssemblyName System.Windows.Forms
$form = New-Object System.Windows.Forms.Form
$form.TopMost = $true
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = '选择项目目录'
$dialog.ShowNewFolderButton = $false
${initialPath ? `$dialog.SelectedPath = '${initialPath.replace(/'/g, "''")}'` : ''}
$result = $dialog.ShowDialog($form)
if ($result -eq 'OK') {
    Write-Output $dialog.SelectedPath
}
$form.Dispose()`;

    fs.writeFileSync(scriptPath, scriptContent, 'utf-8');

    // 执行脚本
    const result = execSync(`powershell -ExecutionPolicy Bypass -File "${scriptPath}"`, {
      encoding: 'utf-8',
      timeout: 120000
    }).trim();

    // 删除临时脚本
    fs.unlinkSync(scriptPath);

    if (result && result !== '') {
      res.json({ success: true, path: result });
    } else {
      res.json({ success: false, message: '用户取消选择' });
    }
  } catch (error) {
    // 清理临时文件
    const scriptPath = path.join(__dirname, 'temp_browse.ps1');
    if (fs.existsSync(scriptPath)) {
      fs.unlinkSync(scriptPath);
    }
    res.json({ success: false, message: error.message });
  }
});

// 调试：查看会话的 ScreenBuffer 内容
app.get('/api/sessions/:id/buffer', (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const buffer = logWriter.screenBuffers.get(session.id);
  if (!buffer) {
    return res.json({ lines: [], lastLoggedLine: -1 });
  }

  res.json({
    lines: buffer.lines,
    lastLoggedLine: buffer.lastLoggedLine,
    totalLines: buffer.lines.length
  });
});

// 调试：查看会话的原始输出历史
app.get('/api/sessions/:id/raw-output', (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const limit = parseInt(req.query.limit) || 50;
  res.json({
    outputCount: session.output.length,
    output: session.output.slice(-limit)
  });
});

// ============================================================
// [REQ-002] 文件树 API - 2026-04-22
// ============================================================

/**
 * 递归获取目录树结构
 * @param {string} dirPath - 目录绝对路径
 * @param {string} basePath - 项目根路径（用于计算相对路径）
 * @param {number} depth - 递归深度
 * @returns {Object} 目录树节点
 */
function getDirectoryTree(dirPath, basePath, depth = 3) {
  const dirName = path.basename(dirPath) || dirPath;
  const stat = fs.statSync(dirPath);

  const result = {
    name: dirName,
    path: path.relative(basePath, dirPath) || '.',
    type: 'dir',
    mtime: stat.mtimeMs,
    children: []
  };

  if (depth <= 0) return result;

  try {
    const items = fs.readdirSync(dirPath);

    for (const item of items) {
      // 过滤隐藏文件和常见忽略目录
      if (item.startsWith('.') || item === 'node_modules' || item === '__pycache__') continue;

      const itemPath = path.join(dirPath, item);

      try {
        const itemStat = fs.statSync(itemPath);

        if (itemStat.isDirectory()) {
          result.children.push(getDirectoryTree(itemPath, basePath, depth - 1));
        } else {
          result.children.push({
            name: item,
            path: path.relative(basePath, itemPath),
            type: 'file',
            mtime: itemStat.mtimeMs,
            size: itemStat.size
          });
        }
      } catch (e) {
        // 忽略无权限访问的文件
      }
    }

    // 排序：目录在前，文件在后，同类型按名称排序
    result.children.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  } catch (e) {
    // 目录读取失败
  }

  return result;
}

/**
 * 获取会话关联的项目路径
 * @param {string} sessionId - 会话 ID
 * @returns {string|null} 项目路径
 */
function getSessionProjectPath(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  return session.cwd || session.projectPath || process.cwd();
}

// [REQ-006] 获取会话项目目录 - 2026-04-24
app.get('/api/session/project-path', (req, res) => {
  const { sessionId } = req.query;

  if (!sessionId) {
    return res.status(400).json({ success: false, error: 'sessionId required' });
  }

  const session = sessions.get(sessionId);
  if (!session) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }

  const projectPath = session.projectPath || session.cwd || process.cwd();
  const projectName = path.basename(projectPath);

  res.json({
    success: true,
    data: { projectPath, projectName }
  });
});

// [REQ-006] 更新会话项目目录 - 2026-04-24
app.put('/api/session/project-path', express.json(), (req, res) => {
  const { sessionId, projectPath } = req.body;

  if (!sessionId || !projectPath) {
    return res.status(400).json({ success: false, error: 'sessionId and projectPath required' });
  }

  const session = sessions.get(sessionId);
  if (!session) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }

  // 验证目录是否存在
  if (!fs.existsSync(projectPath)) {
    return res.status(400).json({ success: false, error: `目录不存在: ${projectPath}` });
  }

  // 检查是否是目录
  const stat = fs.statSync(projectPath);
  if (!stat.isDirectory()) {
    return res.status(400).json({ success: false, error: `路径不是目录: ${projectPath}` });
  }

  // 更新会话的项目路径
  session.projectPath = projectPath;
  sessions.set(sessionId, session);

  // 持久化保存到数据库
  if (todoDb) {
    todoDb.saveSessionConfig(session);
  }

  const projectName = path.basename(projectPath);
  console.log(`[API] Session ${sessionId} project path updated: ${projectPath}`);

  res.json({
    success: true,
    data: { projectPath, projectName }
  });
});

// [REQ-002] 获取文件树 - 2026-04-22
app.get('/api/files/tree', (req, res) => {
  const { sessionId, path: subPath, depth = 3 } = req.query;

  if (!sessionId) {
    return res.status(400).json({ success: false, error: 'sessionId required' });
  }

  const projectPath = getSessionProjectPath(sessionId);
  if (!projectPath) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }

  // 检查项目路径是否存在
  if (!fs.existsSync(projectPath)) {
    return res.status(404).json({ success: false, error: 'Project path not found' });
  }

  const targetPath = subPath ? path.join(projectPath, subPath) : projectPath;

  // 安全检查：防止路径遍历攻击
  const resolvedPath = path.resolve(targetPath);
  if (!resolvedPath.startsWith(path.resolve(projectPath))) {
    return res.status(403).json({ success: false, error: 'Access denied' });
  }

  try {
    const tree = getDirectoryTree(targetPath, projectPath, parseInt(depth) || 3);
    res.json({ success: true, data: tree });
  } catch (err) {
    console.error('[API] Get file tree error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// [REQ-004] 获取文件内容 - 2026-04-22
app.get('/api/files/content', (req, res) => {
  const { sessionId, path: filePath } = req.query;

  if (!sessionId || !filePath) {
    return res.status(400).json({ success: false, error: 'sessionId and path required' });
  }

  const projectPath = getSessionProjectPath(sessionId);
  if (!projectPath) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }

  const fullPath = path.join(projectPath, filePath);
  const resolvedPath = path.resolve(fullPath);

  // 安全检查
  if (!resolvedPath.startsWith(path.resolve(projectPath))) {
    return res.status(403).json({ success: false, error: 'Access denied' });
  }

  // 检查文件是否存在
  if (!fs.existsSync(resolvedPath)) {
    return res.status(404).json({ success: false, error: 'File not found' });
  }

  // 检查是否为文件
  const stat = fs.statSync(resolvedPath);
  if (stat.isDirectory()) {
    return res.status(400).json({ success: false, error: 'Path is a directory' });
  }

  // 文件大小限制 (2MB)
  if (stat.size > 2 * 1024 * 1024) {
    return res.status(400).json({ success: false, error: 'File too large (max 2MB)' });
  }

  try {
    const content = fs.readFileSync(resolvedPath, 'utf-8');
    res.json({ success: true, data: { content, encoding: 'utf-8', size: stat.size } });
  } catch (err) {
    console.error('[API] Read file error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// [REQ-004] 保存文件 - 2026-04-22
app.post('/api/files/save', (req, res) => {
  const { sessionId, path: filePath, content } = req.body;

  if (!sessionId || !filePath || content === undefined) {
    return res.status(400).json({ success: false, error: 'sessionId, path and content required' });
  }

  const projectPath = getSessionProjectPath(sessionId);
  if (!projectPath) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }

  const fullPath = path.join(projectPath, filePath);
  const resolvedPath = path.resolve(fullPath);

  // 安全检查
  if (!resolvedPath.startsWith(path.resolve(projectPath))) {
    return res.status(403).json({ success: false, error: 'Access denied' });
  }

  // 文件大小限制 (1MB)
  if (content.length > 1024 * 1024) {
    return res.status(400).json({ success: false, error: 'Content too large (max 1MB)' });
  }

  try {
    // 确保目录存在
    const dir = path.dirname(resolvedPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    fs.writeFileSync(resolvedPath, content, 'utf-8');
    console.log(`[API] File saved: ${filePath}`);
    res.json({ success: true, message: 'File saved' });
  } catch (err) {
    console.error('[API] Save file error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================
// [REQ-005] Git API - 2026-04-22
// ============================================================

/**
 * 安全执行 Git 命令
 * @param {string} projectPath - 项目路径
 * @param {string[]} args - Git 命令参数
 * @returns {Object} { success, data, error }
 */
function execGit(projectPath, args) {
  try {
    const result = require('child_process').execSync(
      `git ${args.join(' ')}`,
      {
        cwd: projectPath,
        encoding: 'utf-8',
        maxBuffer: 10 * 1024 * 1024,
        timeout: 10000 // 10 秒超时
      }
    );
    return { success: true, data: result };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

// [REQ-005] 获取提交历史 - 2026-04-22
app.get('/api/git/commits', (req, res) => {
  const { sessionId, path: filePath, limit = 20 } = req.query;

  if (!sessionId) {
    return res.status(400).json({ success: false, error: 'sessionId required' });
  }

  const projectPath = getSessionProjectPath(sessionId);
  if (!projectPath) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }

  // 检查是否是 Git 仓库
  if (!fs.existsSync(path.join(projectPath, '.git'))) {
    return res.json({ success: true, data: [], message: 'Not a git repository' });
  }

  // 构建 git log 命令
  const args = ['log', `-${limit}`, '--pretty=format:%H|%s|%an|%ai'];
  if (filePath) {
    args.push('--', filePath);
  }

  const result = execGit(projectPath, args);

  if (!result.success) {
    return res.status(500).json({ success: false, error: result.error });
  }

  const commits = result.data.trim()
    .split('\n')
    .filter(line => line)
    .map(line => {
      const parts = line.split('|');
      return {
        hash: parts[0]?.substring(0, 7) || '',
        fullHash: parts[0] || '',
        message: parts[1] || '',
        author: parts[2] || '',
        date: parts[3] || ''
      };
    });

  res.json({ success: true, data: commits });
});

// [REQ-005] 获取文件差异 - 2026-04-22
app.get('/api/git/diff', (req, res) => {
  const { sessionId, path: filePath, commitHash } = req.query;

  if (!sessionId || !filePath || !commitHash) {
    return res.status(400).json({ success: false, error: 'sessionId, path and commitHash required' });
  }

  const projectPath = getSessionProjectPath(sessionId);
  if (!projectPath) {
    return res.status(404).json({ success: false, error: 'Session not found' });
  }

  // 获取指定版本的文件内容
  const oldResult = execGit(projectPath, ['show', `${commitHash}:${filePath}`]);
  const newResult = execGit(projectPath, ['show', `HEAD:${filePath}`]);

  // 获取 diff
  const diffResult = execGit(projectPath, ['diff', commitHash, 'HEAD', '--', filePath]);

  res.json({
    success: true,
    data: {
      oldContent: oldResult.success ? oldResult.data : '',
      newContent: newResult.success ? newResult.data : '',
      diff: diffResult.success ? diffResult.data : '',
      commitHash
    }
  });
});

// ============================================================
// WebSocket - 实时输出
// ============================================================

wss.on('connection', (ws, req) => {
  console.log('[WS] Client connected');
  let subscribedSessions = new Set();

  ws.on('message', (message) => {
    try {
      // [nmc-td-debug] 粘贴内容截断排查 - 记录原始消息长度
      const msgLen = message ? message.length : 0;
      const preview = message ? message.toString().substring(0, 200) : '';
      console.log('[nmc-td-debug] ws.on message received:', {
        messageLength: msgLen,
        preview: preview
      });
      const data = JSON.parse(message);

      switch (data.type) {
        case 'subscribe':
          // 订阅会话输出
          const session = sessions.get(data.sessionId);
          if (session) {
            session.subscribers.add(ws);
            subscribedSessions.add(data.sessionId);
            // [TD-terminal_display_issue] 记录订阅事件 - 2026-04-13
            terminalDebugLog('SUBSCRIBE', {
              sessionId: data.sessionId,
              subscriberCount: session.subscribers.size,
              hasSince: !!data.since,
              outputBufferSize: session.output.length
            });
            ws.send(JSON.stringify({
              type: 'subscribed',
              sessionId: data.sessionId
            }));
            // 发送历史输出
            if (!data.noHistory) {
              // 增量同步：如果客户端提供了 since 时间戳，只发送该时间戳之后的输出
              if (data.since) {
                const sinceTime = new Date(data.since).getTime();
                const incrementalOutput = session.output.filter(entry => {
                  return new Date(entry.timestamp).getTime() > sinceTime;
                });
                incrementalOutput.forEach(entry => {
                  ws.send(JSON.stringify({
                    type: 'output',
                    sessionId: session.id,
                    data: entry
                  }));
                });
              } else {
                // 首次订阅：发送最近 50 条历史输出
                const historyOutput = session.output.slice(-50);
                historyOutput.forEach(entry => {
                  ws.send(JSON.stringify({
                    type: 'output',
                    sessionId: session.id,
                    data: entry
                  }));
                });
              }
            }
          } else {
            ws.send(JSON.stringify({
              type: 'error',
              message: 'Session not found'
            }));
          }
          break;

        case 'unsubscribe':
          const s = sessions.get(data.sessionId);
          if (s) {
            s.subscribers.delete(ws);
            subscribedSessions.delete(data.sessionId);
          }
          break;

        case 'input':
          // [nmc-td-debug] 粘贴内容截断排查 - 增强 input 日志
          const inputLen = data.input ? data.input.length : 0;
          const inputPreviewStart = data.input ? data.input.substring(0, 50) : '';
          const inputPreviewEnd = data.input ? data.input.substring(Math.max(0, inputLen - 50)) : '';
          console.log('[nmc-td-debug] WS input case:', {
            sessionId: data.sessionId ? data.sessionId.slice(0, 8) : null,
            inputLength: inputLen,
            inputPreviewStart: inputPreviewStart,
            inputPreviewEnd: inputPreviewEnd
          });
          // [TD-terminal_display_issue] 记录WebSocket收到的输入 - 2026-04-13
          terminalDebugLog('WS_INPUT', {
            sessionId: data.sessionId,
            inputLength: inputLen,
            input: data.input
          });
          const sess = sessions.get(data.sessionId);
          if (sess) {
            sess.sendInput(data.input);
          }
          break;

        // [TD-auto_recovery_pending_input] 前端通知输入框状态
        case 'pending_input':
          const pendingSession = sessions.get(data.sessionId);
          if (pendingSession) {
            pendingSession.hasPendingInput = !!data.hasInput;
          }
          break;

        case 'resize':
          const sessionResize = sessions.get(data.sessionId);
          if (sessionResize && data.cols && data.rows) {
            sessionResize.resize(data.cols, data.rows);
          }
          break;

        case 'snapshot_response':
          // 客户端返回屏幕快照
          const snapshotSession = sessions.get(data.sessionId);
          if (snapshotSession && data.content) {
            snapshotSession.handleSnapshot(data.content);
          }
          break;

        case 'ping':
          // 心跳检测，返回 pong
          ws.send(JSON.stringify({ type: 'pong' }));
          break;
      }
    } catch (err) {
      console.error('[WS] Error processing message:', err);
    }
  });

  ws.on('close', () => {
    console.log('[WS] Client disconnected');
    // 清理订阅
    subscribedSessions.forEach(sessionId => {
      const session = sessions.get(sessionId);
      if (session) {
        session.subscribers.delete(ws);
      }
    });
  });
});

// ============================================================
// 启动服务器
// ============================================================

// 端口优先从配置文件读取，支持环境变量覆盖
const PORT = parseInt(process.env.PORT) || config.port || 3344;

// 恢复持久化的会话
async function restoreSessions() {
    if (!todoDb) {
        console.log('[Restore] Database not initialized, skipping session restore');
        return;
    }

    const configs = todoDb.getSessionConfigs();
    if (configs.length === 0) {
        console.log('[Restore] No persisted sessions found');
        return;
    }

    console.log(`[Restore] Found ${configs.length} persisted sessions, restoring...`);

    for (const config of configs) {
        try {
            const session = new Session(
                config.id,
                config.project_path,
                config.name,
                config.notify_on_complete === 1,
                JSON.parse(config.init_commands || '[]')
            );
            sessions.set(config.id, session);
            session.start();
            console.log(`[Restore] Session ${config.id.slice(0, 8)} ("${config.name}") restored`);

            // [TD-session_task_pre_script_issue] 会话恢复后执行关联任务的前置脚本
            // 延迟执行：需要等待 initCommands 执行完成（2秒启动 + initCommands执行时间）
            setTimeout(() => {
                executeLinkedTasksPreScript(config.id);
            }, 5000);
        } catch (err) {
            console.error(`[Restore] Failed to restore session ${config.id}:`, err.message);
        }
    }

    console.log(`[Restore] Restored ${sessions.size} sessions`);
}

// [TD-session_task_pre_script_issue] 执行会话关联任务的前置脚本
async function executeLinkedTasksPreScript(sessionId) {
    if (!todoDb) {
        console.log('[Restore] Database not initialized, skipping linked tasks pre-script');
        return;
    }

    const session = sessions.get(sessionId);
    if (!session) {
        console.log(`[Restore] Session ${sessionId.slice(0, 8)} not found, skipping linked tasks`);
        return;
    }

    // 获取会话关联的任务
    const linkedTasks = todoDb.getSessionListTasks(sessionId);
    if (linkedTasks.length === 0) {
        console.log(`[Restore] No linked tasks for session ${sessionId.slice(0, 8)}`);
        return;
    }

    console.log(`[Restore] Found ${linkedTasks.length} linked tasks for session ${sessionId.slice(0, 8)}`);

    for (const link of linkedTasks) {
        try {
            // 检查任务是否已完成
            if (link.completed === 1) {
                console.log(`[Restore] Task "${link.title}" already completed, skipping`);
                continue;
            }

            // 获取任务的步骤
            const steps = todoDb.getSteps(link.task_id);
            if (steps.length === 0) {
                console.log(`[Restore] Task "${link.title}" has no steps, skipping`);
                continue;
            }

            // 获取当前步骤
            const currentStepIdx = link.current_step || 0;
            if (currentStepIdx >= steps.length) {
                console.log(`[Restore] Task "${link.title}" current_step ${currentStepIdx} out of range, skipping`);
                continue;
            }

            const currentStep = steps[currentStepIdx];
            if (!currentStep.pre_script) {
                console.log(`[Restore] Step "${currentStep.title}" has no pre_script, skipping`);
                continue;
            }

            // 等待终端静默
            await session.waitForIdle(2000);

            console.log(`[Restore] Executing pre_script for task "${link.title}" step "${currentStep.title}"`);

            // [REQ-002] 使用脚本解析器支持键盘组合键
            // 将脚本逐行发送到终端执行
            const scriptLines = currentStep.pre_script.split('\n').filter(line => line.trim());
            for (const line of scriptLines) {
                const { content, hasEnter } = parseScriptLine(line);
                const toSend = hasEnter ? content + '\r' : content;
                console.log(`[Restore] Sending command: ${line} -> ${JSON.stringify(toSend)}`);
                session.ptyProcess.write(toSend);
                await session.waitForIdle(1500);
            }

            console.log(`[Restore] Pre-script executed for task "${link.title}"`);
        } catch (err) {
            console.error(`[Restore] Failed to execute pre_script for task ${link.task_id}:`, err.message);
        }
    }
}

// 主启动函数
async function startServer() {
    // 初始化待办数据库
    try {
        todoDb = await initTodoDatabase();
        console.log('[TodoDB] Initialized successfully');
    } catch (err) {
        console.error('[TodoDB] Failed to initialize:', err.message);
    }

    // 恢复持久化的会话
    await restoreSessions();

    // [REQ-003] 启动任务描述文件扫描器 - 2026-04-20
    startSessionDescScanner();

    server.listen(PORT, () => {
        const protocol = sslOptions ? 'https' : 'http';
        const wsProtocol = sslOptions ? 'wss' : 'ws';
        const currentEnv = process.env.ENV || config.env || 'dev';

        console.log('');
        console.log('========================================');
        console.log('  CC Remote Control - Demo Server');
        console.log('========================================');
        console.log('');
        console.log(`  Environment:  ${currentEnv}`);
        console.log('');
        console.log(`  ${sslOptions ? 'HTTPS' : 'HTTP'} Server:  ${protocol}://localhost:${PORT}`);
        console.log(`  WebSocket:    ${wsProtocol}://localhost:${PORT}`);
        console.log('');
        console.log('  API Endpoints:');
        console.log('    POST   /api/sessions          - Create session');
        console.log('    GET    /api/sessions          - List sessions');
        console.log('    GET    /api/sessions/:id      - Get session');
        console.log('    GET    /api/sessions/:id/output - Get output history');
        console.log('    POST   /api/sessions/:id/input - Send input');
        console.log('    DELETE /api/sessions/:id      - Kill session');
        console.log('');
        console.log('  Todo API:');
        console.log('    GET    /api/todo/lists        - List todo lists');
        console.log('    POST   /api/todo/lists        - Create todo list');
        console.log('    GET    /api/todo/lists/:id/tasks - List tasks');
        console.log('    POST   /api/todo/lists/:id/tasks - Create task');
        console.log('');
        console.log(`  Web UI: ${protocol}://localhost:${PORT}/index.html`);
        console.log('');
        console.log('========================================');
        console.log('');
    });
}

startServer().catch(err => {
    console.error('Failed to start server:', err);
    process.exit(1);
});

// [TD-ctrl_v_paste_not_working] 调试日志 API - 2026-04-11
const debugLogFile = path.join(__dirname, 'logs', 'debug_ctrlv.log');

// [TD-terminal_display_issue] 终端调试日志文件 - 2026-04-13
const terminalDebugLogFile = path.join(__dirname, 'logs', 'terminal_debug.log');

// 清空终端调试日志
fs.writeFileSync(terminalDebugLogFile, '');

function terminalDebugLog(type, data) {
    const timestamp = new Date().toISOString();
    const logLine = `[${timestamp}] [${type}] ${JSON.stringify(data)}\n`;
    fs.appendFileSync(terminalDebugLogFile, logLine);
}

app.post('/api/debug/log', (req, res) => {
    const { message, data } = req.body;
    const timestamp = new Date().toISOString();
    const logLine = `[${timestamp}] ${message}${data ? ' | ' + JSON.stringify(data) : ''}\n`;

    // 确保日志目录存在
    const logDir = path.dirname(debugLogFile);
    if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
    }

    fs.appendFileSync(debugLogFile, logLine);
    console.log('[DEBUG-CTRLV]', message, data || '');
    res.json({ success: true });
});

// [TD-terminal_display_issue] 接收前端批量日志 - 2026-04-13
app.post('/api/debug/weblog', (req, res) => {
    const { logs } = req.body;
    if (!logs || !Array.isArray(logs)) {
        return res.json({ success: false });
    }

    // 写入到前端日志文件
    const webLogFile = path.join(__dirname, 'logs', 'web_debug.log');
    const logDir = path.dirname(webLogFile);
    if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
    }

    for (const entry of logs) {
        const logLine = `[${entry.time}] [${entry.type}] ${JSON.stringify(entry.data)}\n`;
        fs.appendFileSync(webLogFile, logLine);
    }

    res.json({ success: true, count: logs.length });
});

// 清空调试日志
app.delete('/api/debug/log', (req, res) => {
    if (fs.existsSync(debugLogFile)) {
        fs.writeFileSync(debugLogFile, '');
    }
    res.json({ success: true });
});
