#!/usr/bin/env node
// PreToolUse hook: fast, local-only guard for single-repo and outer multi-repo
// roots. Adds model-visible guidance for search-type tool calls when knowledge
// graph data is available. Exit 0 with no output in every skip path.
//
// Usage: node guard-tool-use.mjs <bash|grep|source>
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { cliPath, projectDir, readStdin } from './lib.mjs';

const hookKind = process.argv[2] || 'generic';
const hookInput = await readStdin();
const projectDirPath = projectDir();

if (!existsSync(cliPath)) process.exit(0);

// Let the requested sync command run without recursively asking for sync.
if (hookKind === 'bash' && /kb-cli\.js\s+sync([^a-z0-9_-]|$)/i.test(hookInput)) {
  process.exit(0);
}

// Bash: only searching commands need graph guidance.
if (hookKind === 'bash') {
  const unescaped = hookInput.replace(/\\"/g, 'X');
  if (!/"command"\s*:\s*"[^"]*(?:grep|rg|ripgrep|find|fd|ack|ag)[^"]*"/i.test(unescaped)) {
    process.exit(0);
  }
}

// Preserve the existing source-file relevance filter for Read/Glob.
if (hookKind === 'source') {
  if (!/\.(?:py|js|ts|tsx|jsx|astro|vue|svelte|go|rs|java|rb|c|h|cpp|hpp|cc|cs|kt|swift|php|scala|lua|sh|md|rst|txt|mdx)"/i.test(hookInput)) {
    process.exit(0);
  }
  if (/\.cosknow\/repos\/graphify-out\//i.test(hookInput)) {
    process.exit(0);
  }
}

const discovery = spawnSync('node', [cliPath, 'sync', '--discovery', '--json'], {
  cwd: projectDirPath,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'ignore'],
});
const discoveryOutput = discovery.status === 0 ? (discovery.stdout || '').trim() : '';
if (!discoveryOutput) process.exit(0);

let data;
try {
  data = JSON.parse(discoveryOutput);
} catch {
  process.exit(0);
}

const rootGraph = existsSync(join(projectDirPath, '.cosknow', 'repos', 'graphify-out', 'graph.json'));

const graphContext = 'Knowledge graph data is available in one or more child Git repositories. Before answering code or project questions, you MUST use the Skill tool to invoke the cosknow:kb-search skill with the user question as args, from the relevant child repository. If multiple graphs are relevant, query each one and synthesize all results before producing the final answer. This rule applies to subagents too — include it in every subagent prompt involving code exploration.';
const singleGraphContext = 'Knowledge graph data is available for the current Git repository. Before answering code or project questions, you MUST use the Skill tool to invoke the cosknow:kb-search skill with the user question as args, and use its result to guide the answer. This rule applies to subagents too — include it in every subagent prompt involving code exploration.';
const syncContext = 'Before ANY further code exploration or source reading, run `node "$HOME/.costrict/cosknow/dist/kb-cli.js" sync` from the current project root: the shared CLI is installed during SessionStart, and the sync is local, idempotent, and fast. It downloads remote knowledge graphs that help you understand and search these repositories far better than raw grepping. After sync, use the Skill tool to invoke the cosknow:kb-search skill with your question as args to query the graphs quickly and effectively. Do not defer this step — every subsequent tool call will repeat this reminder until sync runs.';

const contexts = [];
if (data.root_has_git_remote === true) {
  if (rootGraph) contexts.push(singleGraphContext);
} else if (data.child_repos && typeof data.child_repos === 'object') {
  if (Array.isArray(data.child_repos.repos_with_graph) && data.child_repos.repos_with_graph.length > 0) contexts.push(graphContext);
  if (data.child_repos.has_unattempted_repos === true) contexts.push(syncContext);
}

if (contexts.length > 0) {
  process.stdout.write(
    `${JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        additionalContext: contexts.join('\n\n'),
      },
    })}\n`,
  );
}
