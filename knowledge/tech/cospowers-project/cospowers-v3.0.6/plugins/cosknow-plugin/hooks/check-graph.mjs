#!/usr/bin/env node
// UserPromptSubmit hook: nudge the model to query the existing knowledge
// graph via kb-search. No graph → stay silent; building is a user decision
// surfaced by the statusline hint and the usage guide, not a per-prompt nudge.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { projectDir } from './lib.mjs';

const graphFile = join(projectDir(), '.cosknow', 'repos', 'graphify-out', 'graph.json');

if (!existsSync(graphFile)) process.exit(0);

const context = 'Knowledge graph is ready. Use the Skill tool to invoke cosknow:kb-search with the user question as args before answering.';

process.stdout.write(
  `${JSON.stringify({
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: context },
  })}\n`,
);
