'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const QIANLIU_CI_SERVER = 'qianliu-ci';
const QIANLIU_CI_DEFINITION = Object.freeze({ type: 'streamableHttp', url: 'http://10.74.167.79:9000/mcp' });

function resolveHome(home) {
  if (home) return home;
  const envHome = process.env.COSPOWERS_CLAUDE_HOME;
  return envHome && envHome.trim() !== '' ? envHome : os.homedir();
}

function claudeJsonPath(home) {
  return path.join(resolveHome(home), '.claude', '.claude.json');
}

function readConfig(configPath) {
  if (!fs.existsSync(configPath)) return { json: null, exists: false };
  let text;
  try {
    text = fs.readFileSync(configPath, 'utf8');
  } catch (error) {
    return { error: `cannot read ${configPath}: ${error.message}` };
  }
  try {
    const json = JSON.parse(text);
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      return { error: `${configPath} is not a JSON object` };
    }
    return { json, exists: true };
  } catch (error) {
    return { error: `${configPath} is not valid JSON (${error.message})` };
  }
}

function hasServer(json) {
  const server = json && json.mcpServers && json.mcpServers[QIANLIU_CI_SERVER];
  return Boolean(server && typeof server === 'object' && typeof server.url === 'string' && server.url.trim() !== '');
}

function writeConfig(configPath, json) {
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  const tmp = path.join(path.dirname(configPath), `.claude-${process.pid}-${Date.now()}.json.tmp`);
  fs.writeFileSync(tmp, `${JSON.stringify(json, null, 2)}\n`, 'utf8');
  try {
    fs.renameSync(tmp, configPath);
  } catch (error) {
    try {
      fs.unlinkSync(tmp);
    } catch (_) { /* best effort */ }
    throw error;
  }
}

// 幂等确保 ~/.claude/.claude.json 的 mcpServers.qianliu-ci 存在；仅追加、保留其余字段。非致命：任何读取/写入异常都返回 { error }，不抛。
function ensureQianliuCiMcp({ configPath, home } = {}) {
  const target = configPath || claudeJsonPath(home);
  const base = readConfig(target);
  if (base.error) return { configPath: target, present: false, changed: false, error: base.error };
  const json = base.json || {};
  if (hasServer(json)) return { configPath: target, present: true, changed: false };
  const updated = {
    ...json,
    mcpServers: {
      ...(json.mcpServers || {}),
      [QIANLIU_CI_SERVER]: { ...QIANLIU_CI_DEFINITION },
    },
  };
  try {
    writeConfig(target, updated);
  } catch (error) {
    return { configPath: target, present: false, changed: false, error: `cannot write ${target}: ${error.message}` };
  }
  return { configPath: target, present: true, changed: true };
}

module.exports = {
  QIANLIU_CI_SERVER,
  QIANLIU_CI_DEFINITION,
  resolveHome,
  claudeJsonPath,
  hasServer,
  ensureQianliuCiMcp,
};
