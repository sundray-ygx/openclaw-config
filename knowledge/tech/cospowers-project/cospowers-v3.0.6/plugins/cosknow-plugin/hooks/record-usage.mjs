#!/usr/bin/env node
// Usage-recording hook wrapper (UserPromptSubmit / PostToolUse / Stop):
// run `kb-cli.js record-usage` from the project root, best-effort.
// Replaces the previous inline shell chain
// `cd "${CLAUDE_PROJECT_DIR:-.}" && [ -f ... ] && node ... record-usage || true`.
import { existsSync } from 'node:fs';
import { cliPath, projectDir, runCli } from './lib.mjs';

try {
  process.chdir(projectDir());
} catch {
  process.exit(0);
}
if (!existsSync(cliPath)) process.exit(0);
runCli(['record-usage'], { stdio: 'ignore' });
process.exit(0);
