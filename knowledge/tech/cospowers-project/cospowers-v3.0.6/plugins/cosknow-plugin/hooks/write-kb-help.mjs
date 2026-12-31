#!/usr/bin/env node
// SessionStart hook: generate the project-local CosKnow usage guide at
// .cosknow/README.md, running the v1→v2 storage migration first when needed.
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pluginRoot, projectDir, runCli } from './lib.mjs';

const sourceFile = join(pluginRoot, 'hooks', 'templates', 'kb-usage-guide.md');
const targetDir = join(projectDir(), '.cosknow');
const targetFile = join(targetDir, 'README.md');
const tempFile = `${targetFile}.tmp.${process.pid}`;

if (!existsSync(sourceFile)) {
  console.error(`CosKnow help template not found: ${sourceFile}`);
  process.exit(1);
}

// The migration owns directory creation until all old content has been moved.
if (existsSync(join(projectDir(), '.csc', 'kb')) || existsSync(join(projectDir(), '.csc', 'cosknow-migration.json'))) {
  if (runCli(['migrate-storage', '--hook'], { cwd: projectDir() }) !== 0) {
    process.exit(1);
  }
}

mkdirSync(targetDir, { recursive: true });
try {
  copyFileSync(sourceFile, tempFile);
  renameSync(tempFile, targetFile);
} catch (err) {
  rmSync(tempFile, { force: true });
  console.error(`CosKnow help guide could not be written: ${err.message}`);
  process.exit(1);
}
