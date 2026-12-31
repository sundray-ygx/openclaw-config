import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const skillDir = join(scriptsDir, '..');

const skill = await readFile(join(skillDir, 'SKILL.md'), 'utf8');
const readme = await readFile(join(skillDir, 'README.zh.md'), 'utf8');
const openai = await readFile(join(skillDir, 'agents/openai.yaml'), 'utf8');

test('frontmatter and explicit activation stay narrow', () => {
  assert.match(skill, /^---\nname: report-cospec-issue\n/);
  assert.match(skill, /description: Use when the user explicitly invokes report-cospec-issue/);
  assert.match(skill, /Do not use for customer-feedback analysis, product planning, code fixes, issue browsing/);
  assert.match(openai, /allow_implicit_invocation: false/);
  assert.ok(!skill.includes('[TODO:'), 'SKILL.md must not retain scaffold TODOs');
});

test('the GitLab destination is fixed to ai-native/cospec', () => {
  assert.match(skill, /Project: `ai-native\/cospec`/);
  assert.match(skill, /Project ID: `1682`/);
  assert.match(
    skill,
    /http:\/\/itgitlab\.sangfor\.com\/ai-native\/cospec\/-\/issues\/new/,
  );
  assert.match(skill, /Never accept a replacement host, project, project ID, or issue URL/);
});

test('runtime uses only the Codex in-app Browser and user SSO', () => {
  assert.match(skill, /Load and follow `browser:control-in-app-browser`/);
  assert.match(skill, /Use the Codex in-app Browser/);
  assert.match(skill, /complete IDTrust SSO in that tab/);
  assert.match(skill, /If the in-app Browser capability is unavailable, stop automatic submission/);
  assert.match(skill, /return the prepared title, description, and attachment list for manual use/);
  assert.match(skill, /do not switch to Chrome, an API Token, a connector, `curl`, Git credentials, or a relay service/);
  assert.match(skill, /Do not inspect cookies, local storage, browser profiles, passwords, or session stores/);
});

test('literal confirmation is required before upload and issue creation', () => {
  assert.match(skill, /Treat the first file upload and the final create click as external writes/);
  assert.match(skill, /Do not upload a file or click the create button before the user replies with the literal text `确认提交 Issue`/);
  assert.match(
    skill,
    /以上内容将提交到 Cospec GitLab 项目。请回复“确认提交 Issue”或“取消”。/,
  );
  assert.match(skill, /`继续`, `确认`, `提交吧`/);
  assert.match(skill, /Wait for the reply\. Do not continue in the same turn\./);
});

test('screenshots are bounded and use the browser file chooser contract', () => {
  assert.match(skill, /at most five PNG, JPEG, or WebP images/);
  assert.match(skill, /at most 5 MiB each and 15 MiB total/);
  assert.match(skill, /read the Browser runtime's `file-uploads` documentation/);
  assert.match(skill, /Upload only the confirmed absolute file paths through the file chooser flow/);
  assert.match(skill, /Do not search Desktop, Downloads, the repository, recent files/);
  assert.match(skill, /Block submission when it exposes a Token, Cookie, password, private key, customer secret/);
  assert.match(skill, /Do not edit or re-encode evidence automatically/);
});

test('submission is single-shot and requires visible result verification', () => {
  assert.match(skill, /click it exactly once while expecting navigation/);
  assert.match(skill, /Never retry an upload or create click automatically/);
  assert.match(skill, /ends in a numeric IID/);
  assert.match(skill, /visible heading matches the confirmed title/);
  assert.match(skill, /report `提交结果未知` and do not click create again/);
});

test('human documentation states zero-token and no-Chrome setup', () => {
  assert.match(readme, /不需要 GitLab Token、Chrome 扩展或额外服务/);
  assert.match(readme, /确认提交 Issue/);
  assert.match(readme, /目标 GitLab 当前使用 HTTP/);
});
