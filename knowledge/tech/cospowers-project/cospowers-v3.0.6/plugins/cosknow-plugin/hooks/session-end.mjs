#!/usr/bin/env node
// SessionEnd hook: delete only the snapshot owned by the SessionEnd payload.
// If cleanup fails, HUD's 24-hour orphan cleanup remains the fallback.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cliPath, projectDir, readStdin } from './lib.mjs';

const hookInput = await readStdin();

let cli = cliPath;
if (!existsSync(cli)) {
  const sharedCli = join(homedir(), '.costrict', 'cosknow', 'dist', 'kb-cli.js');
  if (!existsSync(sharedCli)) process.exit(0);
  cli = sharedCli;
}

try {
  process.chdir(projectDir());
} catch {
  process.exit(0);
}

// spawnSync (never throws) keeps this advisory hook best-effort.
spawnSync('node', [cli, 'statusline', 'clear-session'], {
  input: hookInput,
  stdio: ['pipe', 'ignore', 'ignore'],
});
