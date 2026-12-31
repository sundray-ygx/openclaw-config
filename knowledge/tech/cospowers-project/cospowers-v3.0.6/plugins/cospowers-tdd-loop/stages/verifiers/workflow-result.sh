#!/bin/sh
set -eu
target="${1:-}"
if [ -z "$target" ] || [ ! -s "$target" ]; then
  printf '%s\n' '{"checker":"workflow-result","pass":false,"findings":["final-result.json missing or empty"]}'
  exit 0
fi
node -e '
const fs=require("fs");
try {
  const value=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
  const pass=value && value.status==="completed" && typeof value.sourceIdentity==="string" && Array.isArray(value.selectedLevels) && value.selectedLevels.length>0 && value.selectedLevels.every((level)=>value.levels && value.levels[level] && value.levels[level].status==="passed" && value.levels[level].promotion && value.levels[level].promotion.sourceIdentity===value.sourceIdentity);
  process.stdout.write(JSON.stringify({checker:"workflow-result",pass,findings:pass?[]:["workflow is not deterministically completed"]})+"\n");
} catch (error) {
  process.stdout.write(JSON.stringify({checker:"workflow-result",pass:false,findings:[`malformed result: ${error.message}`]})+"\n");
}
' "$target"
