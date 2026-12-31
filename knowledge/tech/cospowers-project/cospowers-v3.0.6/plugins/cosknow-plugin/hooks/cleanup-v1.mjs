#!/usr/bin/env node
// Clean up v1 CosKnow commands installed by `cosknow install`.
// Checks ~/.claude/commands/ and ~/.costrict/commands/ for v1 files.
// Cleans if .cosknow-manifest.json exists OR any kb-* files are present.
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

for (const dir of [join(homedir(), '.claude', 'commands'), join(homedir(), '.costrict', 'commands')]) {
  if (!existsSync(dir)) continue;
  try {
    const entries = readdirSync(dir);
    const manifest = join(dir, '.cosknow-manifest.json');
    const hasV1 = existsSync(manifest) || entries.some((f) => f.startsWith('kb-'));
    if (!hasV1) continue;

    for (const f of entries) {
      const isV1File = (f.startsWith('kb-') && (f.endsWith('.md') || f.endsWith('.sh'))) || f === '.cosknow-manifest.json';
      if (isV1File) rmSync(join(dir, f), { force: true });
    }
    rmSync(join(dir, 'linter'), { recursive: true, force: true });
    rmSync(join(dir, 'prompts'), { recursive: true, force: true });
    console.log(`Cleaned up v1 CosKnow commands from ${dir}`);
  } catch {
    // v1 cleanup is best-effort; the old host-level `|| true` swallowed this too
  }
}
