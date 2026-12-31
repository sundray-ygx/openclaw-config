'use strict';
// Synthetic task evidence for manager contract tests. No claim of real tests.
const fs = require('fs');
const path = require('path');
const { fileDigest } = require('../../scripts/level_manager');
const { sourceIdentity } = require('../../skills/cos-code-review/scripts/source_identity');
const { bind, evaluate, taskIdentity } = require('../../scripts/l1_task_gate');
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
// The caller owns the temporary project root. Guard fixture mistakes, not
// concurrent hostile filesystem changes; fixture write paths must not use links.
function fixturePath(root, file) {
  if (typeof root !== 'string' || !path.isAbsolute(root)
    || typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('fixture path must be absolute');
  const resolved = path.resolve(file);
  const relative = path.relative(path.resolve(root), resolved);
  if (!relative || path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`)) {
    throw new Error('fixture path must stay inside its root');
  }
  let current = path.resolve(root);
  for (const segment of relative.split(path.sep)) {
    current = path.join(current, segment);
    let stat;
    try { stat = fs.lstatSync(current); }
    catch (error) { if (error.code === 'ENOENT') break; throw error; }
    if (stat.isSymbolicLink()) throw new Error('fixture path must not contain symbolic links');
  }
  return resolved;
}
function writeFile(root, file, contents) {
  const safe = fixturePath(root, file);
  fs.mkdirSync(path.dirname(safe), { recursive: true });
  fs.writeFileSync(safe, contents);
}
function attachTaskEvidence(action, source) {
  const artifactRoot = fixturePath(action.inputs.source, action.artifactRoot);
  const resultPathSafe = fixturePath(artifactRoot, action.resultPath);
  fixturePath(artifactRoot, action.fragmentsPath);
  const document = read(action.inputs.tasks);
  const task = document.tasks.find(t => t.id === action.taskId);
  const checkers = read(action.gatePath).required;
  if (checkers.some(name => typeof name !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(name))) {
    throw new Error('unsafe fixture checker name');
  }
  const outputs = document.tasks.flatMap(t => t.outputs).map(output => {
    if (typeof output !== 'string' || !output || path.isAbsolute(output) || path.win32.isAbsolute(output)) {
      throw new Error('fixture output must be a project-relative path');
    }
    return fixturePath(action.inputs.source, path.resolve(action.inputs.source, output));
  });
  const write = (file, value) => writeFile(artifactRoot, file, JSON.stringify(value) + '\n');
  for (const output of outputs) {
    if (!fs.existsSync(output)) writeFile(action.inputs.source, output, 'fixture');
  }
  // 结果里报整棵树的身份（manager 用），证据绑定用 task 级身份（gate 用）
  if (fs.existsSync(resultPathSafe)) { const r = read(resultPathSafe); r.sourceIdentity = sourceIdentity(action.inputs.source).sourceIdentity; write(resultPathSafe, r); }
  source = taskIdentity(action, task);
  for (const phase of ['baseline', 'green', 'verify']) {
    const entries = [];
    for (const checker of checkers) {
      const rawPath = path.join(action.artifactRoot, 'evidence', phase, `${checker}.stdout.json`);
      const fragmentPath = path.join(action.fragmentsPath, `round-${action.round}`, `${checker}.json`);
      const raw = { checker, pass: phase !== 'baseline' || Boolean(action.noRun), findings: [] };
      write(rawPath, raw);
      if (phase === 'verify') write(fragmentPath, { ...raw, runId: action.runId, round: action.round });
      const stderr = path.join(action.artifactRoot, 'evidence', phase, `${checker}.stderr.log`); writeFile(artifactRoot, stderr, '');
      entries.push({ checker, rawPath, rawDigest: fileDigest(rawPath), artifacts: [{ path: stderr, digest: fileDigest(stderr) }] });
    }
    write(path.join(action.artifactRoot, 'evidence', phase, 'receipt.json'), { phase, predecessor: phase === 'baseline' ? null : { path: path.join(action.artifactRoot, 'evidence', phase === 'green' ? 'baseline' : 'green', 'receipt.json'), digest: fileDigest(path.join(action.artifactRoot, 'evidence', phase === 'green' ? 'baseline' : 'green', 'receipt.json'), true) }, binding: bind(action, source),
      mode: action.verificationMode || task.verificationMode || 'development', noRun: Boolean(action.noRun), executed: !action.noRun, entries });
  }
  write(path.join(action.artifactRoot, 'semantic-review.json'), { ...bind(action, source), verificationMode: action.verificationMode || task.verificationMode || 'development',
    checks: { outputsPresent: true, writeScopeRespected: true, l1RequirementsCovered: true, taskIntentPreserved: true },
    findings: [], deferredL2: [], redFailureAttributedToTask: true,
    redEvidence: [path.join(action.artifactRoot, 'evidence/baseline', read(action.gatePath).required[0] + '.stdout.json')] });
  write(path.join(action.artifactRoot, 'semantic-result.json'), evaluate(action.envelopePath, source));
}
module.exports = { attachTaskEvidence };
