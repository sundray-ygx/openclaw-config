// Shared helpers for CosKnow lifecycle hooks.
//
// Host-agnostic by design (mirrors cospowers-master's sync-template.mjs):
// the plugin root is derived from this file's own location, never from an
// injected env var; the project root falls back to the process cwd, which
// every hook host sets to the session working directory.

import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const pluginRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const cliPath = join(pluginRoot, 'dist', 'kb-cli.js');

export function projectDir() {
  return process.env.CLAUDE_PROJECT_DIR || process.cwd();
}

/** Read the hook payload from stdin; empty string when stdin is absent,
 *  closed, or silent past the timeout (headless hosts may never close the
 *  pipe — a synchronous read would block forever and orphan this hook). */
export function readStdin(timeoutMs = 3000) {
  return new Promise((resolve) => {
    let data = '';
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(data);
    };
    const timer = setTimeout(finish, timeoutMs);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => { data += chunk; });
    process.stdin.on('end', finish);
    process.stdin.on('close', finish);
    process.stdin.on('error', finish);
    process.stdin.resume();
  });
}

/**
 * Run a kb-cli.js subcommand. Returns the exit status (null on spawn error).
 * Pipe explicit input; otherwise inherit stdin. Keep CLI diagnostics visible.
 */
export function runCli(args, { cwd, input, stdio = input === undefined ? 'inherit' : ['pipe', 'inherit', 'inherit'] } = {}) {
  const r = spawnSync('node', [cliPath, ...args], { cwd, input, stdio });
  return r.error ? null : r.status;
}
