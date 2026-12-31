#!/usr/bin/env node
// SessionStart hook: preserve stdin, install the shared Skill CLI, register
// the HUD, then run sync from the current plugin bundle.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { cliPath, pluginRoot, projectDir, readStdin, runCli } from './lib.mjs';

const hookInput = await readStdin();

spawnSync('node', [join(pluginRoot, 'hooks', 'install-shared-cli.mjs')], { stdio: 'ignore' });

if (existsSync(cliPath)) {
  runCli(['ensure-hud'], { stdio: 'ignore' });
}

try {
  process.chdir(projectDir());
} catch {
  process.exit(0);
}

// Independent SessionStart hooks may run concurrently. The CLI serializes the
// move and emits a visible hook diagnostic on failure; do not sync partial data.
if (runCli(['migrate-storage', '--hook']) !== 0) {
  process.exit(1);
}

// Register project query skills even when the knowledge base is not initialized.
// Keep diagnostics on stderr; stdout is dropped for this call only.
runCli(['query-sources', 'discover'], { stdio: ['inherit', 'ignore', 'inherit'] });

// Preserve the original SessionStart JSON for sync; best-effort.
runCli(['sync', '--session-start-hook'], { input: hookInput });
process.exit(0);
