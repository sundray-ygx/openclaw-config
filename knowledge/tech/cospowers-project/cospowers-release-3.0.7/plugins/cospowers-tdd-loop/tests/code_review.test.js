'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { checkPluginInstall, runDoctor } = require('../scripts/doctor');
const { reviewScope } = require('../skills/cos-code-review/scripts/review_scope');

const ROOT = path.resolve(__dirname, '..');
const SKILL_ROOT = path.join(ROOT, 'skills');

function read(relative) { return fs.readFileSync(path.join(ROOT, relative), 'utf8'); }

test('only the code review orchestrator is public while its four worker skills stay internal', () => {
  for (const name of ['cos-code-review']) {
    const skill = fs.readFileSync(path.join(SKILL_ROOT, name, 'SKILL.md'), 'utf8');
    const metadata = fs.readFileSync(path.join(SKILL_ROOT, name, 'agents', 'openai.yaml'), 'utf8');
    assert.match(skill, new RegExp(`^name:\\s*${name}$`, 'm'));
    assert.doesNotMatch(skill, /^user-invocable:\s*false$/m);
    assert.doesNotMatch(metadata, /allow_implicit_invocation:\s*false/);
    assert.match(metadata, new RegExp(`\\$${name.replaceAll('-', '\\-')}`));
  }
  for (const name of ['code-lint-check', 'code-sdl-check', 'code-lint-fix', 'code-sdl-fix']) {
    const skill = fs.readFileSync(path.join(SKILL_ROOT, name, 'SKILL.md'), 'utf8');
    const metadata = fs.readFileSync(path.join(SKILL_ROOT, name, 'agents', 'openai.yaml'), 'utf8');
    assert.match(skill, /^user-invocable:\s*false$/m);
    assert.match(metadata, /allow_implicit_invocation:\s*false/);
  }
});

test('cos-code-review uses incremental scope by default and fixed user reports', () => {
  const skill = read('skills/cos-code-review/SKILL.md');
  for (const name of ['cos-code-review', 'code-lint-fix', 'code-sdl-fix']) {
    const dispatch = read(`skills/${name}/SKILL.md`);
    assert.match(dispatch, /Agent\(subagent_type="general-purpose", run_in_background=false\)/, `${name} must explicitly dispatch foreground agents`);
    assert.match(dispatch, /`run_in_background=false` 为必填参数，不得省略/);
    assert.match(dispatch, /阻塞等待/);
  }
  assert.match(skill, /同批只读检查可并行发出，必须收齐全部结果后再校验和推进/);
  for (const dependency of ['code-lint-check', 'code-sdl-check', 'code-lint-fix', 'code-sdl-fix']) {
    assert.ok(skill.includes(`skill:\`${dependency}\``), `${dependency} must be loaded as a Skill`);
  }
  assert.match(skill, /并行 spawn 两个全新只读 agent/);
  assert.match(skill, /分别加载 skill:`code-lint-check` 和 skill:`code-sdl-check`/);
  assert.match(skill, /并加载 prompt 文件 `agents\/coverage-runner\.md`/);
  assert.ok(fs.existsSync(path.join(SKILL_ROOT, 'cos-code-review', 'agents', 'coverage-runner.md')));
  assert.match(skill, /所有会修改源码的 agent 必须串行/);
  assert.match(skill, /默认模式。只审查 Git 工作区/);
  assert.match(skill, /`full`：仅当用户明确要求全量扫描时使用/);
  assert.match(skill, /review_scope\.js --project <sourceRoot> --mode <incremental\|full>/);
  assert.match(skill, /`review_scope\.js` 退出码非零时返回 `technical_failed`/);
  assert.match(skill, /按原 scope/);
  assert.match(skill, /最多三个修复轮次/);
  assert.match(skill, /修复引发的新问题也由本 Skill 在同一次 Finally 内继续修复/);
  assert.match(skill, /不得把残留问题带到下一 Level/);
  assert.match(skill, /coverage\.json/);
  assert.match(skill, /覆盖率低[^\n]+不触发补测试或代码修复/);
});

test('Finally review honors the action-owned artifact handoff and identity transition', () => {
  const skill = read('skills/cos-code-review/SKILL.md');

  assert.match(skill, /`action=invoke_extension`/);
  assert.match(skill, /`skill=cospowers-tdd-loop:cos-code-review`/);
  assert.match(skill, /`hook=finally-L1\|finally-L2`/);
  assert.match(skill, /action envelope、`inputs\.tasks`、`inputs\.passFragments`、`inputs\.verdictProof`/);
  assert.match(skill, /`artifactRoot` 与 `resultPath` 都必须位于 `<stageRoot>\/output\/`/);
  assert.match(skill, /<stageRoot>\/output\/code-review\/report\.md/);
  assert.match(skill, /<stageRoot>\/output\/code-review\/coverage\.md/);
  assert.match(skill, /<artifactRoot>\/code-review-work/);
  assert.match(skill, /不生成 Level 或 round 专属报告/);
  assert.match(skill, /不得修改 action envelope、冻结 tasks、PASS fragments、verdict proof 或其他上游证据/);
  assert.match(skill, /不得撤销已完成的 Level promotion/);
  assert.match(skill, /原子写 action 指定的 `resultPath`/);
  assert.match(skill, /Manager 记录 identity transition/);
  assert.match(skill, /Manager 才允许进入下一 Level/);
});

test('review scope defaults to modified reviewable Git files and supports full scans', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'cos-code-review-scope-'));
  spawnSync('git', ['-C', project, 'init'], { encoding: 'utf8' });
  fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  fs.mkdirSync(path.join(project, '.cospowers'), { recursive: true });
  fs.writeFileSync(path.join(project, 'src', 'changed.ts'), 'export const changed = true;\n');
  fs.writeFileSync(path.join(project, 'README.md'), '# ignored by incremental code scope\n');
  fs.writeFileSync(path.join(project, '.cospowers', 'report.md'), 'internal artifact\n');
  const incremental = reviewScope(project);
  assert.deepEqual(incremental, {
    mode: 'incremental', source: 'git-worktree', included: ['src/changed.ts'], deleted: [],
    excludedRoots: [path.join(project, '.cospowers', 'docs')],
  });
  assert.deepEqual(reviewScope(project, 'full'), { mode: 'full', source: 'repository', included: [], deleted: [],
    excludedRoots: [path.join(project, '.cospowers', 'docs')] });
});

test('coverage reference maps installed tools by language and remains report-only', () => {
  const reference = read('skills/cos-code-review/references/coverage-tools.md');
  for (const marker of ['Jest', 'pytest-cov', 'go test', 'cargo-llvm-cov', 'JaCoCo', 'coverlet', 'gcov', 'SwiftPM']) {
    assert.match(reference, new RegExp(marker));
  }
  assert.match(reference, /不得静默安装/);
  assert.match(reference, /不要自动补测试/);
});

test('source identity tracks source changes but excludes review artifacts', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'cos-code-review-identity-'));
  const script = path.join(SKILL_ROOT, 'cos-code-review', 'scripts', 'source_identity.js');
  fs.writeFileSync(path.join(project, 'main.js'), 'module.exports = 1;\n');
  const run = () => {
    const result = spawnSync(process.execPath, [script, project], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const first = run();
  fs.mkdirSync(path.join(project, '.cospowers'), { recursive: true });
  fs.writeFileSync(path.join(project, '.cospowers', 'coverage.json'), '{"percent":0}\n');
  const withArtifact = run();
  assert.equal(withArtifact.sourceIdentity, first.sourceIdentity);
  fs.writeFileSync(path.join(project, 'main.js'), 'module.exports = 2;\n');
  const changed = run();
  assert.notEqual(changed.sourceIdentity, first.sourceIdentity);
  assert.match(changed.sourceIdentity, /^sha256:[a-f0-9]{64}$/);
});

test('git listings larger than the default 1 MiB spawnSync buffer still work on large repositories', () => {
  // AD、SangforOS 这类老仓库 `git ls-files` 输出 1.6~2.6 MB，超过 Node spawnSync 默认 maxBuffer（1 MiB）会被 ENOBUFS 杀掉。
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'cos-large-listing-'));
  spawnSync('git', ['-C', project, 'init'], { encoding: 'utf8' });
  fs.mkdirSync(path.join(project, 'src'));
  const stem = 'f'.repeat(150);
  const count = 7500;
  for (let i = 0; i < count; i += 1) fs.writeFileSync(path.join(project, 'src', `${stem}-${i}.c`), '');
  // 暂存后 `git status` 才会逐个列出文件（未跟踪目录只折叠成一行），doctor 那次调用也才会超限。
  spawnSync('git', ['-C', project, 'add', 'src'], { encoding: 'utf8' });
  for (const args of [['ls-files', '-z', '--cached', '--others', '--exclude-standard'], ['status', '--porcelain']]) {
    const listed = spawnSync('git', ['-C', project, ...args], { maxBuffer: 64 * 1024 * 1024 });
    assert.ok(listed.stdout.length > 1024 * 1024, `fixture git ${args[0]} must exceed 1 MiB, got ${listed.stdout.length}`);
  }

  const script = path.join(SKILL_ROOT, 'cos-code-review', 'scripts', 'source_identity.js');
  const identity = spawnSync(process.execPath, [script, project], { encoding: 'utf8' });
  assert.equal(identity.status, 0, identity.stderr);
  const parsed = JSON.parse(identity.stdout);
  assert.equal(parsed.mode, 'git');
  assert.equal(parsed.fileCount, count);

  assert.equal(reviewScope(project).included.length, count);

  const doctor = runDoctor({ project });
  const sourceCheck = doctor.checks.find((item) => item.id === 'source-identity');
  assert.match(sourceCheck.message, /Git workspace is dirty/);
});

test('plugin doctor validates public and internal Skill metadata plus code-review support assets', () => {
  const checks = checkPluginInstall(ROOT);
  assert.ok(checks.length > 0);
  assert.deepEqual(checks.filter((item) => item.status !== 'pass'), []);
  assert.ok(checks.some((item) => item.id === 'install-coverage-reference'));
  assert.ok(checks.some((item) => item.id === 'install-source-identity'));
  assert.ok(checks.some((item) => item.id === 'install-review-scope'));
  for (const name of ['cos-code-review', 'cos-merge-branch']) {
    assert.ok(checks.some((item) => item.id === `install-skill-${name}` && /public Skill valid/.test(item.message)));
    assert.ok(checks.some((item) => item.id === `install-agent-${name}` && /public Skill metadata valid/.test(item.message)));
  }
  for (const name of ['auto-test', 'code-lint-check', 'code-sdl-check', 'code-lint-fix', 'code-sdl-fix']) {
    assert.ok(checks.some((item) => item.id === `install-skill-${name}` && /internal Skill valid/.test(item.message)));
    assert.ok(checks.some((item) => item.id === `install-agent-${name}` && /internal Skill metadata valid/.test(item.message)));
  }
});
