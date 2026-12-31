'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { QIANLIU_CI_SERVER, claudeJsonPath, ensureQianliuCiMcp } = require('../scripts/claude_mcp');

function tempDir() { return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cospowers-claude-mcp-'))); }
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }

test('ensureQianliuCiMcp appends qianliu-ci to a missing claude.json and creates it', () => {
  const dir = tempDir();
  const configPath = path.join(dir, '.claude', '.claude.json');
  const result = ensureQianliuCiMcp({ configPath });
  assert.deepEqual(result, { configPath, present: true, changed: true });
  const json = readJson(configPath);
  assert.ok(json.mcpServers[QIANLIU_CI_SERVER]);
  assert.equal(json.mcpServers[QIANLIU_CI_SERVER].type, 'streamableHttp');
  assert.equal(json.mcpServers[QIANLIU_CI_SERVER].url, 'http://10.74.167.79:9000/mcp');
});

test('ensureQianliuCiMcp preserves existing top-level and other mcpServers entries', () => {
  const dir = tempDir();
  const configPath = path.join(dir, 'claude.json');
  fs.writeFileSync(configPath, JSON.stringify({
    theme: 'dark',
    mcpServers: { 'some-other': { type: 'stdio', command: 'echo' } },
  }), 'utf8');
  const result = ensureQianliuCiMcp({ configPath });
  assert.equal(result.present, true);
  assert.equal(result.changed, true);
  const json = readJson(configPath);
  assert.equal(json.theme, 'dark');
  assert.deepEqual(json.mcpServers['some-other'], { type: 'stdio', command: 'echo' });
  assert.ok(json.mcpServers[QIANLIU_CI_SERVER]);
});

test('ensureQianliuCiMcp is a no-op when qianliu-ci already present', () => {
  const dir = tempDir();
  const configPath = path.join(dir, 'claude.json');
  const original = JSON.stringify({ mcpServers: { [QIANLIU_CI_SERVER]: { type: 'streamableHttp', url: 'http://custom' } } });
  fs.writeFileSync(configPath, original, 'utf8');
  const result = ensureQianliuCiMcp({ configPath });
  assert.deepEqual(result, { configPath, present: true, changed: false });
  assert.equal(fs.readFileSync(configPath, 'utf8'), original);
});

test('ensureQianliuCiMcp reports non-fatal error on invalid JSON without throwing', () => {
  const dir = tempDir();
  const configPath = path.join(dir, 'claude.json');
  fs.writeFileSync(configPath, 'deliberately not json: [', 'utf8');
  const result = ensureQianliuCiMcp({ configPath });
  assert.equal(result.present, false);
  assert.equal(result.changed, false);
  assert.match(result.error, /not valid JSON/);
});

test('claudeJsonPath resolves through COSPOWERS_CLAUDE_HOME when set', () => {
  const dir = tempDir();
  const previous = process.env.COSPOWERS_CLAUDE_HOME;
  try {
    process.env.COSPOWERS_CLAUDE_HOME = dir;
    assert.equal(claudeJsonPath(), path.join(dir, '.claude', '.claude.json'));
  } finally {
    if (previous === undefined) delete process.env.COSPOWERS_CLAUDE_HOME;
    else process.env.COSPOWERS_CLAUDE_HOME = previous;
  }
});
