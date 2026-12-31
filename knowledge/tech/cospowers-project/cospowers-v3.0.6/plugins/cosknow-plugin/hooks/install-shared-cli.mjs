#!/usr/bin/env node
// Install/update the per-user CLI used by Skills.
import { existsSync } from 'node:fs';
import { cliPath, runCli } from './lib.mjs';

let installStatus = 0;
if (existsSync(cliPath)) {
  installStatus = runCli(['ensure-shared-cli'], { stdio: 'ignore' }) ?? 1;
} else {
  installStatus = 1;
}

process.exit(installStatus);
