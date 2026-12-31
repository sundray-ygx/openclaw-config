#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

const [targetRoot, , stageConfigPath] = process.argv.slice(2);

function finish(document, code = 0) {
  process.stdout.write(`${JSON.stringify(document)}\n`);
  process.exit(code);
}

try {
  const config = JSON.parse(fs.readFileSync(stageConfigPath, 'utf8'));
  const findings = [];
  for (const [key, relative] of Object.entries(config.outputs || {})) {
    const target = path.resolve(targetRoot, relative);
    let valid = false;
    try {
      const stat = fs.statSync(target);
      valid = stat.isFile() ? stat.size > 0 : stat.isDirectory() && fs.readdirSync(target).length > 0;
    } catch {
      valid = false;
    }
    if (!valid) {
      findings.push({
        id: `OUTPUT-${key}`,
        severity: 'error',
        route: 'repair',
        message: `声明的交付物缺失或为空：${key}`,
        location: target,
      });
    }
  }
  finish({ id: 'output-readable', passed: findings.length === 0, findings });
} catch (error) {
  process.stderr.write(`output-readable: ${error.message}\n`);
  process.exit(10);
}
