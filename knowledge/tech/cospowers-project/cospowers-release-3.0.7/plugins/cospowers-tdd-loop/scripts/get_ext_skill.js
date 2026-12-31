#!/usr/bin/env node
'use strict';

const fs = require('fs');

const HOOKS = new Set([
  'pre-L1', 'post-L1', 'finally-L1',
  'pre-L2', 'test-L2', 'post-L2', 'finally-L2',
]);

const SKILL_NAME_RE = /^[a-z0-9][a-z0-9:-]*$/;

function validateExtensionsObject(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('config must be an object');
  const extensions = config.extensions === undefined ? {} : config.extensions;
  if (!extensions || typeof extensions !== 'object' || Array.isArray(extensions)) throw new Error('extensions must be an object');
  for (const key of Object.keys(extensions)) if (!HOOKS.has(key)) throw new Error(`unknown extension hook in config: ${key}`);
  return extensions;
}

function getExtension(config, hook) {
  if (!HOOKS.has(hook)) throw new Error(`unknown extension hook: ${hook}`);
  const extensions = validateExtensionsObject(config);
  const value = extensions[hook];
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !SKILL_NAME_RE.test(value)) throw new Error(`${hook} must be a skill name or null`);
  return value;
}

function getExtensions(config, hook) {
  if (!HOOKS.has(hook)) throw new Error(`unknown extension hook: ${hook}`);
  const extensions = validateExtensionsObject(config);
  const value = extensions[hook];
  if (value === undefined || value === null || value === '') return [];
  const skills = Array.isArray(value) ? value : [value];
  if (skills.length === 0) return [];
  if (skills.some((skill) => typeof skill !== 'string' || !SKILL_NAME_RE.test(skill))) {
    throw new Error(`${hook} must be a skill name, an array of skill names, or null`);
  }
  if (new Set(skills).size !== skills.length) throw new Error(`${hook} must not contain duplicate skills`);
  return skills;
}

function main(argv) {
  const hook = argv[0];
  const configPath = argv[1] || process.env.COSPOWERS_TDD_CONFIG;
  if (!hook || !configPath || argv.length > 2) {
    process.stderr.write('usage: get_ext_skill.js <pre-L1|post-L1|finally-L1|pre-L2|test-L2|post-L2|finally-L2> <config.json>\n');
    return 2;
  }
  try {
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const skill = getExtension(config, hook);
    if (skill) process.stdout.write(`${skill}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`extension config error: ${error.message}\n`);
    return 3;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { HOOKS, SKILL_NAME_RE, getExtension, getExtensions };
