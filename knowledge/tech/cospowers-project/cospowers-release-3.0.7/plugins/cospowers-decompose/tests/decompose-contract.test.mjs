import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { dagBody, taskFactsBody, validatePlan, validateTasks } from '../skills/cos-task-decompose/scripts/validate-plan.mjs';
import { renderPlan } from '../skills/cos-task-decompose/scripts/render-plan.mjs';
import { publishPlan } from '../skills/cos-task-decompose/scripts/publish-plan.mjs';

const PLUGIN_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PATHS_MODULE = path.join(PLUGIN_ROOT, 'scripts', 'paths.mjs');

function fixture(designSource, options = {}) {
  const inputMode = designSource === 'none' ? 'request-driven' : 'design-backed';
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `decompose-${designSource}-`)));
  const runId = '2026-08-18-sample-01';
  const relativeBase = options.docsRoot ? `${options.docsRoot}/docs` : '.cospowers/docs';
  const base = path.join(root, ...relativeBase.split('/'));
  if (options.docsRoot) {
    fs.mkdirSync(path.join(root, '.cospowers'), { recursive: true });
    fs.writeFileSync(path.join(root, '.cospowers', 'cospowers.config.json'), JSON.stringify({ paths: { docsRoot: options.docsRoot } }));
  }
  const stage = path.join(base, '5-task-decompose');
  const run = path.join(stage, 'internal', runId);
  const draft = path.join(run, 'draft');
  fs.mkdirSync(draft, { recursive: true });

  let designRoot = 'none';
  let designRefs = [];
  if (inputMode === 'design-backed') {
    const designStage = { 'feature-design': '3-feature-design', 'module-design': '4-module-design', 'micro-design': '4-micro-design' }[designSource];
    designRoot = path.join(base, designStage, 'output', '2026-08-18-sample');
    const documentDir = designSource === 'feature-design' ? '' : 'api';
    fs.mkdirSync(path.join(designRoot, documentDir), { recursive: true });
    fs.writeFileSync(path.join(designRoot, documentDir, 'design.md'), '# API Contract\n');
    designRefs = [`${relativeBase}/${designStage}/output/2026-08-18-sample/${documentDir ? `${documentDir}/` : ''}design.md#API Contract`];
  }

  fs.writeFileSync(path.join(run, 'input-context.md'), [
    `Run ID: ${runId}`,
    `Input mode: ${inputMode}`,
    `Design source: ${designSource}`,
    `Design root: ${designRoot}`,
    '',
    '## User request',
    'Implement the selected change.'
  ].join('\n'));
  fs.writeFileSync(path.join(draft, 'tasks.json'), `${JSON.stringify({
    protocolVersion: '3.0',
    immutable: false,
    tasks: [{
      id: 'TASK-001',
      repository: '.',
      objective: 'Implement the selected change',
      outputs: ['src/change.js'],
      dependencies: [],
      acceptance: ['The requested behavior is observable.'],
      testRequirements: ['Record a failing test before implementation.'],
      designRefs,
      writeScope: ['src/change.js']
    }]
  }, null, 2)}\n`);
  fs.writeFileSync(path.join(draft, 'implementation-plan.md'), '# Implementation Plan\n');
  fs.writeFileSync(path.join(draft, 'task-graph.md'), '# Task Graph\n\n## Dependency DAG\n');
  return { root, runId, stage, run, draft };
}

function taskDocument(value) {
  return JSON.parse(fs.readFileSync(path.join(value.draft, 'tasks.json'), 'utf8'));
}

function writeTasks(value, document) {
  fs.writeFileSync(path.join(value.draft, 'tasks.json'), `${JSON.stringify(document, null, 2)}\n`);
}

test('a symlinked Decompose stage may live outside the project and retain previous runs', () => {
  const value = fixture('none');
  const external = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'decompose-stage-')));
  const actualStage = path.join(external, '5-task-decompose');
  try {
    fs.renameSync(value.stage, actualStage);
    fs.symlinkSync(actualStage, value.stage);
    const previous = path.join(actualStage, 'output', '2026-08-17-sample-01');
    fs.mkdirSync(previous, { recursive: true });
    fs.writeFileSync(path.join(previous, 'previous-marker.txt'), 'keep\n');

    assert.equal(renderPlan({ projectRoot: value.root, runId: value.runId }).status, 'rendered');
    assert.equal(validatePlan({ projectRoot: value.root, runId: value.runId }).pass, true);
    assert.equal(publishPlan({ projectRoot: value.root, runId: value.runId }).status, 'published');

    const output = path.join(actualStage, 'output', value.runId);
    assert.deepEqual(fs.readdirSync(output).sort(), ['implementation-plan.md', 'task-graph.md', 'tasks.json']);
    assert.equal(JSON.parse(fs.readFileSync(path.join(output, 'tasks.json'))).immutable, true);
    assert.equal(fs.readFileSync(path.join(previous, 'previous-marker.txt'), 'utf8'), 'keep\n');
    assert.throws(() => publishPlan({ projectRoot: value.root, runId: value.runId }), /output run already exists/u);
  } finally {
    fs.rmSync(value.root, { recursive: true, force: true });
    fs.rmSync(external, { recursive: true, force: true });
  }
});

for (const designSource of ['feature-design', 'module-design', 'micro-design', 'none']) {
  test(`${designSource} renders, validates, and publishes inside one run`, () => {
    const value = fixture(designSource);
    try {
      assert.equal(renderPlan({ projectRoot: value.root, runId: value.runId }).status, 'rendered');
      assert.equal(validatePlan({ projectRoot: value.root, runId: value.runId }).pass, true);
      const result = publishPlan({ projectRoot: value.root, runId: value.runId });
      assert.equal(result.status, 'published');
      assert.equal(result.output, `.cospowers/docs/5-task-decompose/output/${value.runId}`);
      const output = path.join(value.stage, 'output', value.runId);
      assert.deepEqual(fs.readdirSync(output).sort(), ['implementation-plan.md', 'task-graph.md', 'tasks.json']);
      const publishedTasks = JSON.parse(fs.readFileSync(path.join(output, 'tasks.json')));
      assert.equal(publishedTasks.immutable, true);
      assert.equal(publishedTasks.tasks[0].repository, '.');
      assert.equal(fs.existsSync(path.join(value.stage, 'archive')), false);
    } finally {
      fs.rmSync(value.root, { recursive: true, force: true });
    }
  });
}

for (const designSource of ['feature-design', 'module-design']) test(`${designSource}: docsRoot config drives the stage root for mechanical steps`, () => {
  const docsRoot = 'artifacts/cospowers/docs';
  const value = fixture(designSource, { docsRoot: 'artifacts/cospowers' });
  const designStage = designSource === 'feature-design' ? '3-feature-design' : '4-module-design';
  const scripts = path.join(PLUGIN_ROOT, 'skills', 'cos-task-decompose', 'scripts');
  const cli = (name, ...extra) => {
    const completed = spawnSync(process.execPath, [
      path.join(scripts, name),
      '--project-root', value.root,
      '--run-id', value.runId,
      ...extra
    ], { encoding: 'utf8' });
    assert.equal(completed.status, 0, `${name} ${extra.join(' ')}: ${completed.stderr}`);
    return completed.stdout.trim() ? JSON.parse(completed.stdout) : null;
  };

  try {
    cli('validate-plan.mjs', '--check-tasks-only');
    cli('render-plan.mjs');
    cli('validate-plan.mjs', '--check-only');
    const published = cli('publish-plan.mjs');

    assert.equal(published.status, 'published');
    assert.equal(published.output, `${docsRoot}/5-task-decompose/output/${value.runId}`);
    const output = path.join(value.stage, 'output', value.runId);
    assert.deepEqual(fs.readdirSync(output).sort(), ['implementation-plan.md', 'task-graph.md', 'tasks.json']);
    const tasks = JSON.parse(fs.readFileSync(path.join(output, 'tasks.json'), 'utf8'));
    assert.equal(tasks.immutable, true);
    assert.match(tasks.tasks[0].designRefs[0], new RegExp(`^${docsRoot}/${designStage}/output/`, 'u'));
    assert.ok(fs.existsSync(path.join(value.root, 'artifacts', 'cospowers')), '写入必须落在配置根');
  } finally {
    fs.rmSync(value.root, { recursive: true, force: true });
  }
});

test('multi-repository tasks render one repository per task and allow cross-repository dependencies', () => {
  const value = fixture('none');
  try {
    fs.mkdirSync(path.join(value.root, 'repo-a'));
    fs.mkdirSync(path.join(value.root, 'repo-b'));
    const document = taskDocument(value);
    document.tasks = [
      {
        ...document.tasks[0],
        repository: 'repo-a',
        outputs: ['repo-a/src/change.js'],
        writeScope: ['repo-a/src/change.js']
      },
      {
        ...document.tasks[0],
        id: 'TASK-002',
        repository: 'repo-b',
        objective: 'Consume the selected change',
        outputs: ['repo-b/src/consumer.js'],
        dependencies: ['TASK-001'],
        writeScope: ['repo-b/src/consumer.js']
      }
    ];
    writeTasks(value, document);

    renderPlan({ projectRoot: value.root, runId: value.runId });
    assert.equal(validatePlan({ projectRoot: value.root, runId: value.runId }).pass, true);
    const implementation = fs.readFileSync(path.join(value.draft, 'implementation-plan.md'), 'utf8');
    const graph = fs.readFileSync(path.join(value.draft, 'task-graph.md'), 'utf8');
    assert.match(implementation, /\| Task ID \| Repository \| Objective \| Outputs \| Direct Dependencies \|/u);
    assert.match(implementation, /\| TASK-001 \| `repo-a` \|/u);
    assert.match(graph, /TASK-002 @ repo-b: Consume the selected change/u);
    assert.match(graph, /TASK_001 --> TASK_002/u);
  } finally {
    fs.rmSync(value.root, { recursive: true, force: true });
  }
});

test('external absolute repository paths pass tasks-only, render, validate, and publish without filesystem access', () => {
  const value = fixture('none');
  try {
    fs.mkdirSync(path.join(value.root, 'repo-a'));
    const external = path.join(path.dirname(value.root), `${path.basename(value.root)}-external-missing`);
    assert.equal(fs.existsSync(external), false);
    const externalOutput = path.join(external, 'src', 'consumer.js');
    const externalScope = path.join(external, 'src');
    const document = taskDocument(value);
    document.tasks = [
      {
        ...document.tasks[0],
        repository: 'repo-a',
        outputs: ['repo-a/src/change.js'],
        writeScope: ['repo-a/src/change.js']
      },
      {
        ...document.tasks[0],
        id: 'TASK-002',
        repository: external,
        objective: 'Consume the change from an external repository',
        outputs: [externalOutput],
        dependencies: ['TASK-001'],
        writeScope: [externalScope]
      }
    ];
    writeTasks(value, document);

    assert.equal(validateTasks(fs.readFileSync(path.join(value.draft, 'tasks.json'), 'utf8'), {
      projectRoot: value.root,
      runId: value.runId,
      immutable: false
    }).pass, true);
    assert.equal(renderPlan({ projectRoot: value.root, runId: value.runId }).status, 'rendered');
    assert.equal(validatePlan({ projectRoot: value.root, runId: value.runId }).pass, true);
    assert.equal(publishPlan({ projectRoot: value.root, runId: value.runId }).status, 'published');

    const published = JSON.parse(fs.readFileSync(path.join(value.stage, 'output', value.runId, 'tasks.json'), 'utf8'));
    assert.equal(published.immutable, true);
    assert.equal(published.tasks[1].repository, external);
    assert.deepEqual(published.tasks[1].outputs, [externalOutput]);
    assert.deepEqual(published.tasks[1].writeScope, [externalScope]);
  } finally {
    fs.rmSync(value.root, { recursive: true, force: true });
  }
});

test('renderer encodes semicolons in relative and absolute paths so full validation round-trips', () => {
  const relative = fixture('none');
  try {
    fs.mkdirSync(path.join(relative.root, 'repo-a'));
    const document = taskDocument(relative);
    document.tasks[0].repository = 'repo-a';
    document.tasks[0].outputs = ['repo-a/src/foo;bar.js'];
    document.tasks[0].writeScope = ['repo-a/src/foo;bar.js'];
    writeTasks(relative, document);

    assert.equal(renderPlan({ projectRoot: relative.root, runId: relative.runId }).status, 'rendered');
    assert.equal(validatePlan({ projectRoot: relative.root, runId: relative.runId }).pass, true);
    assert.equal(publishPlan({ projectRoot: relative.root, runId: relative.runId }).status, 'published');
    const implementation = fs.readFileSync(path.join(relative.draft, 'implementation-plan.md'), 'utf8');
    assert.match(implementation, /`repo-a\/src\/foo&#59;bar\.js`/u);
    const published = JSON.parse(fs.readFileSync(path.join(relative.stage, 'output', relative.runId, 'tasks.json'), 'utf8'));
    assert.deepEqual(published.tasks[0].outputs, ['repo-a/src/foo;bar.js']);
  } finally {
    fs.rmSync(relative.root, { recursive: true, force: true });
  }

  const absolute = fixture('none');
  try {
    const external = path.join(path.dirname(absolute.root), `${path.basename(absolute.root)}-external-semicolon`);
    const externalOutput = path.join(external, 'src', 'foo;bar.js');
    const document = taskDocument(absolute);
    document.tasks[0].repository = external;
    document.tasks[0].outputs = [externalOutput];
    document.tasks[0].writeScope = [externalOutput];
    writeTasks(absolute, document);

    assert.equal(renderPlan({ projectRoot: absolute.root, runId: absolute.runId }).status, 'rendered');
    assert.equal(validatePlan({ projectRoot: absolute.root, runId: absolute.runId }).pass, true);
    assert.equal(publishPlan({ projectRoot: absolute.root, runId: absolute.runId }).status, 'published');
    const published = JSON.parse(fs.readFileSync(path.join(absolute.stage, 'output', absolute.runId, 'tasks.json'), 'utf8'));
    assert.equal(published.tasks[0].repository, external);
    assert.deepEqual(published.tasks[0].outputs, [externalOutput]);
  } finally {
    fs.rmSync(absolute.root, { recursive: true, force: true });
  }
});

test('absolute repository paths require canonical absolute task paths contained by that repository', () => {
  const value = fixture('none');
  try {
    const external = path.join(path.dirname(value.root), `${path.basename(value.root)}-external`);
    const outside = `${external}-other`;
    const cases = [
      { repository: external, outputs: ['src/change.js'], writeScope: ['src/change.js'], code: 'PATH_ABSOLUTE' },
      { repository: '.', outputs: [path.join(value.root, 'src', 'change.js')], writeScope: [path.join(value.root, 'src', 'change.js')], code: 'PATH_ABSOLUTE' },
      { repository: external, outputs: [path.join(outside, 'change.js')], writeScope: [path.join(outside, 'change.js')], code: 'TASK_REPOSITORY_MISMATCH' },
      { repository: path.join(value.root, 'repo-a'), outputs: [path.join(value.root, 'repo-a', 'change.js')], writeScope: [path.join(value.root, 'repo-a', 'change.js')], code: 'REPOSITORY_INVALID' },
      { repository: path.parse(external).root, outputs: [path.join(external, 'change.js')], writeScope: [path.join(external, 'change.js')], code: 'REPOSITORY_INVALID' },
      { repository: `${external}${path.sep}segment${path.sep}..${path.sep}other`, outputs: [path.join(external, 'change.js')], writeScope: [path.join(external, 'change.js')], code: 'REPOSITORY_INVALID' },
      { repository: `${external}${path.sep}*`, outputs: [path.join(external, 'change.js')], writeScope: [path.join(external, 'change.js')], code: 'REPOSITORY_INVALID' },
      { repository: `${external}${path.sep}TODO`, outputs: [path.join(external, 'change.js')], writeScope: [path.join(external, 'change.js')], code: 'PLACEHOLDER' },
      { repository: external, outputs: [`${external}${path.sep}src${path.sep}..${path.sep}change.js`], writeScope: [`${external}${path.sep}src${path.sep}..${path.sep}change.js`], code: 'PATH_ESCAPE' },
      { repository: external, outputs: [`${external}${path.sep}*.js`], writeScope: [`${external}${path.sep}*.js`], code: 'PATH_GLOB' },
      { repository: external, outputs: [`${external}${path.sep}TODO.js`], writeScope: [`${external}${path.sep}TODO.js`], code: 'PLACEHOLDER' },
      { repository: external, outputs: [`${external}${path.sep}nul\0.js`], writeScope: [`${external}${path.sep}nul\0.js`], code: 'PATH_INVALID' },
      { repository: external, outputs: [path.parse(external).root], writeScope: [path.parse(external).root], code: 'PATH_INVALID' }
    ];

    for (const item of cases) {
      const document = taskDocument(value);
      Object.assign(document.tasks[0], item);
      delete document.tasks[0].code;
      writeTasks(value, document);
      const report = validatePlan({ projectRoot: value.root, runId: value.runId });
      assert.equal(report.pass, false, JSON.stringify(item));
      assert.ok(report.findings.some((finding) => finding.code === item.code),
        `${JSON.stringify(item)} should produce ${item.code}`);
    }
  } finally {
    fs.rmSync(value.root, { recursive: true, force: true });
  }
});

test('designRefs remain project-relative even when the task repository is absolute', () => {
  const value = fixture('module-design');
  try {
    const document = taskDocument(value);
    const external = path.join(path.dirname(value.root), `${path.basename(value.root)}-external`);
    document.tasks[0].repository = external;
    document.tasks[0].outputs = [path.join(external, 'src', 'change.js')];
    document.tasks[0].writeScope = [path.join(external, 'src', 'change.js')];
    document.tasks[0].designRefs = [`${path.join(value.root, '.cospowers', 'docs', '4-module-design', 'output', '2026-08-18-sample', 'api', 'design.md')}#API Contract`];
    writeTasks(value, document);
    const report = validatePlan({ projectRoot: value.root, runId: value.runId });
    assert.equal(report.pass, false);
    assert.ok(report.findings.some((finding) => finding.code === 'PATH_ABSOLUTE'
      && finding.location.includes('.designRefs')));
  } finally {
    fs.rmSync(value.root, { recursive: true, force: true });
  }
});

test('repository and objective may contain other TASK-NNN text without changing Mermaid node identity', () => {
  for (const [repository, objective, output] of [
    ['repos/TASK-999', 'Change one repository', 'repos/TASK-999/src/change.js'],
    ['repo-a', 'Prepare input for TASK-002', 'repo-a/src/change.js']
  ]) {
    const value = fixture('none');
    try {
      fs.mkdirSync(path.join(value.root, repository), { recursive: true });
      const document = taskDocument(value);
      document.tasks[0].repository = repository;
      document.tasks[0].objective = objective;
      document.tasks[0].outputs = [output];
      document.tasks[0].writeScope = [output];
      writeTasks(value, document);

      renderPlan({ projectRoot: value.root, runId: value.runId });
      assert.equal(validatePlan({ projectRoot: value.root, runId: value.runId }).pass, true);
    } finally {
      fs.rmSync(value.root, { recursive: true, force: true });
    }
  }
});

test('task validation accepts missing repositories but rejects invalid and non-directory values', () => {
  for (const [repository, code] of [
    [undefined, 'TASK_FIELD_REQUIRED'],
    ['../outside', 'REPOSITORY_INVALID'],
    ['missing', null]
  ]) {
    const value = fixture('none');
    try {
      const document = taskDocument(value);
      if (repository === undefined) delete document.tasks[0].repository;
      else {
        document.tasks[0].repository = repository;
        if (repository === 'missing') {
          document.tasks[0].outputs = ['missing/src/change.js'];
          document.tasks[0].writeScope = ['missing'];
        }
      }
      writeTasks(value, document);
      const report = validatePlan({ projectRoot: value.root, runId: value.runId });
      if (code) {
        assert.equal(report.pass, false);
        assert.ok(report.findings.some((item) => item.code === code), `${repository} should produce ${code}`);
      } else {
        assert.ok(!report.findings.some((item) => item.code.startsWith('REPOSITORY_')), 'missing repository should not produce a repository finding');
      }
    } finally {
      fs.rmSync(value.root, { recursive: true, force: true });
    }
  }

  const file = fixture('none');
  try {
    fs.writeFileSync(path.join(file.root, 'not-a-directory'), 'x');
    const document = taskDocument(file);
    document.tasks[0].repository = 'not-a-directory';
    writeTasks(file, document);
    const report = validatePlan({ projectRoot: file.root, runId: file.runId });
    assert.ok(report.findings.some((item) => item.code === 'REPOSITORY_NOT_DIRECTORY'));
  } finally {
    fs.rmSync(file.root, { recursive: true, force: true });
  }

  const symlink = fixture('none');
  try {
    const external = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'decompose-external-')));
    fs.mkdirSync(path.join(external, 'real-repository'));
    fs.symlinkSync(path.join(external, 'real-repository'), path.join(symlink.root, 'linked-repository'));
    const document = taskDocument(symlink);
    document.tasks[0].repository = 'linked-repository';
    document.tasks[0].outputs = ['linked-repository/src/change.js'];
    document.tasks[0].writeScope = ['linked-repository'];
    writeTasks(symlink, document);
    renderPlan({ projectRoot: symlink.root, runId: symlink.runId });
    const report = validatePlan({ projectRoot: symlink.root, runId: symlink.runId });
    assert.equal(report.pass, true);
  } finally {
    fs.rmSync(symlink.root, { recursive: true, force: true });
  }
});

test('task validation rejects output and write scope outside the declared repository', () => {
  for (const field of ['outputs', 'writeScope']) {
    const value = fixture('none');
    try {
      fs.mkdirSync(path.join(value.root, 'repo-a'));
      fs.mkdirSync(path.join(value.root, 'repo-ab'));
      const document = taskDocument(value);
      document.tasks[0].repository = 'repo-a';
      document.tasks[0].outputs = ['repo-a/src/change.js'];
      document.tasks[0].writeScope = ['repo-a/src/change.js'];
      document.tasks[0][field] = ['repo-ab/src/change.js'];
      writeTasks(value, document);
      const report = validatePlan({ projectRoot: value.root, runId: value.runId });
      assert.equal(report.pass, false);
      assert.ok(report.findings.some((item) => item.code === 'TASK_REPOSITORY_MISMATCH'
        && item.location.includes(`.${field}`)));
    } finally {
      fs.rmSync(value.root, { recursive: true, force: true });
    }
  }
});

test('task validation accepts a parent write scope for an output', () => {
  const value = fixture('none');
  try {
    const document = taskDocument(value);
    document.tasks[0].writeScope = ['src'];
    writeTasks(value, document);
    renderPlan({ projectRoot: value.root, runId: value.runId });
    assert.equal(validatePlan({ projectRoot: value.root, runId: value.runId }).pass, true);
  } finally {
    fs.rmSync(value.root, { recursive: true, force: true });
  }
});

test('full validation rejects repository drift in a renderer-managed Task Facts view', () => {
  const value = fixture('none');
  try {
    renderPlan({ projectRoot: value.root, runId: value.runId });
    const implementation = path.join(value.draft, 'implementation-plan.md');
    fs.writeFileSync(implementation, fs.readFileSync(implementation, 'utf8')
      .replace('| TASK-001 | `.` |', '| TASK-001 | `another-repository` |'));
    const report = validatePlan({ projectRoot: value.root, runId: value.runId });
    assert.equal(report.pass, false);
    assert.ok(report.findings.some((item) => item.code === 'DERIVED_VIEW_CONFLICT'));
    assert.ok(report.findings.some((item) => item.code === 'REPOSITORY_CONFLICT'));
  } finally {
    fs.rmSync(value.root, { recursive: true, force: true });
  }
});

test('full validation rejects legacy views without managed markers', () => {
  const value = fixture('none');
  try {
    const tasks = JSON.parse(fs.readFileSync(path.join(value.draft, 'tasks.json'), 'utf8')).tasks;
    fs.writeFileSync(path.join(value.draft, 'implementation-plan.md'), `# Implementation Plan\n\n${taskFactsBody(tasks)}\n`);
    fs.writeFileSync(path.join(value.draft, 'task-graph.md'), `# Task Graph\n\n${taskFactsBody(tasks)}\n\n## Dependency DAG\n\n${dagBody(tasks)}\n`);
    const report = validatePlan({ projectRoot: value.root, runId: value.runId });
    assert.equal(report.pass, false);
    assert.equal(report.findings.filter((item) => item.code === 'MANAGED_MARKER_INVALID').length, 3);
  } finally {
    fs.rmSync(value.root, { recursive: true, force: true });
  }
});

test('full validation rejects authored dependency tables outside managed views', () => {
  const value = fixture('none');
  try {
    renderPlan({ projectRoot: value.root, runId: value.runId });
    fs.appendFileSync(path.join(value.draft, 'task-graph.md'), [
      '',
      '## Dependency table',
      '',
      '| Task ID | dependencies | Reason |',
      '|---|---|---|',
      '| TASK-001 | none | root |',
      ''
    ].join('\n'));
    const report = validatePlan({ projectRoot: value.root, runId: value.runId });
    assert.equal(report.pass, false);
    const duplicates = report.findings.filter((item) => item.code === 'DUPLICATE_DEPENDENCY_VIEW');
    assert.equal(duplicates.length, 1);
    assert.match(duplicates[0].location, /^task-graph\.md:\d+$/u);
    assert.throws(() => publishPlan({ projectRoot: value.root, runId: value.runId }), /DUPLICATE_DEPENDENCY_VIEW/u);
  } finally {
    fs.rmSync(value.root, { recursive: true, force: true });
  }
});

test('input context accepts a user-selected Design directory outside standard stage outputs', () => {
  const value = fixture('module-design');
  try {
    const designRoot = path.join(value.root, 'workspace-design');
    fs.mkdirSync(path.join(designRoot, 'api'), { recursive: true });
    fs.writeFileSync(path.join(designRoot, 'api', 'design.md'), '# API Contract\n');
    const document = taskDocument(value);
    document.tasks[0].designRefs = ['workspace-design/api/design.md#API Contract'];
    writeTasks(value, document);
    const input = path.join(value.run, 'input-context.md');
    fs.writeFileSync(input, fs.readFileSync(input, 'utf8')
      .replace(/^Design root: .*$/mu, `Design root: ${designRoot}`));
    renderPlan({ projectRoot: value.root, runId: value.runId });
    assert.equal(validatePlan({ projectRoot: value.root, runId: value.runId }).pass, true);
  } finally {
    fs.rmSync(value.root, { recursive: true, force: true });
  }

  const request = fixture('none');
  try {
    const input = path.join(request.run, 'input-context.md');
    fs.writeFileSync(input, fs.readFileSync(input, 'utf8').replace('Design source: none', 'Design source: micro-design'));
    assert.throws(() => validatePlan({ projectRoot: request.root, runId: request.runId }), /Design source: none/u);
  } finally {
    fs.rmSync(request.root, { recursive: true, force: true });
  }
});

test('input context and designRefs accept a standard Design alias to an external directory', () => {
  const value = fixture('module-design');
  const external = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'decompose-design-')));
  const designRoot = path.join(value.root, '.cospowers', 'docs', '4-module-design', 'output', '2026-08-18-sample');
  const actualDesign = path.join(external, '2026-08-18-sample');
  try {
    fs.renameSync(designRoot, actualDesign);
    fs.symlinkSync(actualDesign, designRoot);

    renderPlan({ projectRoot: value.root, runId: value.runId });
    assert.equal(validatePlan({ projectRoot: value.root, runId: value.runId }).pass, true);
  } finally {
    fs.rmSync(value.root, { recursive: true, force: true });
    fs.rmSync(external, { recursive: true, force: true });
  }
});

test('production contracts use runId and no legacy workspace', () => {
  const plugin = PLUGIN_ROOT;
  const claudeManifest = JSON.parse(fs.readFileSync(path.join(plugin, '.claude-plugin/plugin.json'), 'utf8'));
  const codexManifest = JSON.parse(fs.readFileSync(path.join(plugin, '.codex-plugin/plugin.json'), 'utf8'));
  // 两 manifest 互相一致 + 版本形状合法即可，不钉具体数字（升版由 CI 门禁负责）
  assert.equal(codexManifest.version, claudeManifest.version);
  assert.match(claudeManifest.version, /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/, '版本号要是语义化版本形状');
  const files = [
    'README.md',
    'skills/cos-task-decompose/SKILL.md',
    'skills/cos-task-decompose/references/workflow-contract.md',
    'skills/cos-task-decompose/references/output-contract.md',
    'skills/cos-task-decompose/scripts/validate-plan.mjs',
    'skills/cos-task-decompose/scripts/render-plan.mjs',
    'skills/cos-task-decompose/scripts/publish-plan.mjs',
    'skills/plan-task-decompose/SKILL.md',
    'skills/execute-task-decompose/SKILL.md',
    'skills/task-decompose-evaluator/SKILL.md',
    'skills/repair-task-decompose/SKILL.md'
  ];
  const production = files.map((file) => fs.readFileSync(path.join(plugin, file), 'utf8')).join('\n');
  assert.doesNotMatch(production, /\.cospowers\/<feature>\/decompose|--selection/u);
  assert.doesNotMatch(production, /archive\/vNNN|archiveOutput\(/u);
  assert.match(production, /5-task-decompose/u);
  assert.doesNotMatch(production, /5-module-decompose/u);
  assert.match(production, /4-micro-design/u);
  assert.match(production, /3-feature-design/u);
  assert.match(production, /Feature 定位特性文档集/u);
  assert.match(production, /feature-design > module-design > micro-design > request-driven/u);
  assert.match(claudeManifest.description, /Feature Design/u);
  assert.match(claudeManifest.description, /Micro Design/u);
  assert.match(codexManifest.description, /feature-design/u);
  assert.match(codexManifest.description, /micro-design/u);
  assert.match(codexManifest.interface.longDescription, /feature-design/u);
  assert.match(codexManifest.interface.defaultPrompt[0], /feature-design/u);
  assert.match(codexManifest.interface.defaultPrompt[1], /module-design/u);
  assert.match(codexManifest.interface.defaultPrompt[2], /micro-design/u);
  assert.match(codexManifest.interface.defaultPrompt[3], /no feature-design, module-design, or micro-design output/u);

  for (const contract of [
    fs.readFileSync(path.join(plugin, 'skills/cos-task-decompose/references/workflow-contract.md'), 'utf8'),
    fs.readFileSync(path.join(plugin, 'skills/cos-task-decompose/references/output-contract.md'), 'utf8')
  ]) {
    assert.match(contract, /3-feature-design/u);
    assert.match(contract, /4-module-design\/output/u);
    assert.match(contract, /4-micro-design\/output/u);
    assert.match(contract, /module-design/u);
    assert.match(contract, /micro-design/u);
  }

  for (const name of ['plan', 'execute', 'evaluator', 'repair', 'explore']) {
    const agent = fs.readFileSync(path.join(plugin, 'agents', `${name}.md`), 'utf8');
    assert.match(agent, /^background: false$/mu);
    if (name !== 'explore') {
      assert.match(agent, /`projectRoot`、`stageRoot`、`runId`、`pluginRoot`/u);
      assert.doesNotMatch(agent, /`feature`|`designRoot`/u);
    }
  }
});

test('PEV role Skills use deterministic contract and run bootstrap paths', () => {
  const plugin = PLUGIN_ROOT;
  const read = (file) => fs.readFileSync(path.join(plugin, file), 'utf8');
  const workflow = read('skills/cos-task-decompose/references/workflow-contract.md');
  const roles = {
    plan: read('skills/plan-task-decompose/SKILL.md'),
    execute: read('skills/execute-task-decompose/SKILL.md'),
    evaluator: read('skills/task-decompose-evaluator/SKILL.md'),
    repair: read('skills/repair-task-decompose/SKILL.md')
  };
  for (const [name, body] of Object.entries(roles)) {
    assert.match(body, /^## 确定性启动$/mu, `${name} must declare deterministic bootstrap`);
    assert.ok(body.includes('`<stageRoot>/internal/<runId>`'),
      `${name} missing deterministic run root`);
    assert.match(body, /绝对 `projectRoot`、`stageRoot`、`runId`/u,
      `${name} must receive the resolved stage root`);
    assert.doesNotMatch(body, /cospowers\/docs/u, `${name} must not assemble the artifact root`);
    assert.doesNotMatch(
      body,
      /\.costrict\/runs|\.cospowers-decompose\/runs|\.cospowers\/docs\/agent-rules\/5-task-decompose/u,
      `${name} must not contain a legacy bootstrap root`
    );
  }

  assert.match(roles.plan, /先精确读取 `<pluginRoot>\/skills\/cos-task-decompose\/references\/workflow-contract\.md` 与同目录的 `output-contract\.md`/u);
  assert.match(roles.execute, /`initial` 模式先精确读取 `<pluginRoot>\/skills\/cos-task-decompose\/references\/workflow-contract\.md`/u);
  assert.match(roles.evaluator, /先确认 run 与 `<pluginRoot>\/skills\/cos-task-decompose\/scripts\/validate-plan\.mjs` 可读，再立即运行/u);
  assert.match(roles.evaluator, /`round=2\.\.4`：[\s\S]*不得完整重读共享合同、Plan/u);
  assert.match(roles.repair, /读取当前 `evaluation\.json`[\s\S]*findings 指向的位置/u);
  assert.match(roles.repair, /不得完整读取共享合同、Plan、Design/u);

  assert.match(workflow, /^### 确定性角色启动$/mu);
  assert.match(workflow, /该限制只约束角色启动定位/u);
  assert.match(workflow, /启动校验完成后[\s\S]*执行有界读取、搜索和目录检查/u);
  for (const legacy of ['.costrict/runs', '.cospowers-decompose/runs', '.cospowers/docs/agent-rules/5-task-decompose']) {
    assert.ok(workflow.includes(legacy), `workflow must reject legacy root: ${legacy}`);
  }

  const execute = roles.execute;
  const contractsRead = execute.indexOf('先精确读取 `<pluginRoot>/skills/cos-task-decompose/references/workflow-contract.md`');
  const planRead = execute.indexOf('再从头到尾完整读取 run 中的 `decompose-plan.md`');
  const contextRead = execute.indexOf('最后读取 `input-context.md` 与 `decisions.md`');
  assert.ok(contractsRead >= 0 && contractsRead < planRead && planRead < contextRead,
    'Execute bootstrap order must be contracts -> full Plan -> input/decisions');
});

test('entry Skill grants only the registered Decompose orchestration roles', () => {
  const plugin = PLUGIN_ROOT;
  const main = fs.readFileSync(path.join(plugin, 'skills/cos-task-decompose/SKILL.md'), 'utf8');
  const workflow = fs.readFileSync(
    path.join(plugin, 'skills/cos-task-decompose/references/workflow-contract.md'),
    'utf8'
  );
  const frontmatter = main.split('---', 3)[1];
  const allowedTools = frontmatter.match(/^allowed-tools:\s*(.+)$/mu)?.[1];

  assert.ok(allowedTools, 'cos-task-decompose must declare allowed-tools');
  assert.deepEqual(
    [...allowedTools.matchAll(/Agent\(([^)]+)\)/gu)].map((match) => match[1]),
    [
      'cospowers-decompose:explore',
      'cospowers-decompose:plan',
      'cospowers-decompose:execute',
      'cospowers-decompose:evaluator',
      'cospowers-decompose:repair'
    ]
  );
  for (const tool of ['Read', 'Grep', 'Glob', 'Write', 'Edit', 'Bash(node *)', 'AskUserQuestion']) {
    assert.ok(allowedTools.includes(tool), `missing main Skill capability: ${tool}`);
  }
  assert.match(frontmatter, /^allowedCommands: "node \*\*\/\*\.mjs\*"$/mu);
  assert.equal(fs.existsSync(path.join(plugin, 'skills/cos-task-decompose/scripts/write-completion-receipt.js')), false);
  assert.doesNotMatch(allowedTools, /cospowers-system-requirements:|Agent\(Explore\)|Skill\(cospowers-master:grilling\)/u);

  for (const role of ['explore', 'plan', 'execute', 'evaluator', 'repair']) {
    assert.match(workflow, new RegExp(`cospowers-decompose:${role}`, 'u'));
  }
  assert.match(workflow, /全部主角色显式使用 `run_in_background: false`/u);
  assert.match(workflow, /动态取证只调用 `cospowers-decompose:explore`[\s\S]*显式使用 `run_in_background: false`/u);

  for (const role of ['plan', 'execute', 'evaluator', 'repair']) {
    const agent = fs.readFileSync(path.join(plugin, 'agents', `${role}.md`), 'utf8');
    const agentFrontmatter = agent.split('---', 3)[1];
    assert.doesNotMatch(agentFrontmatter, /^tools:/mu, `${role} must retain the CSC 4.2.28+ default tool pool`);
    assert.match(agentFrontmatter, /^background: false$/mu);
  }

  const production = [
    main,
    workflow,
    ...['explore', 'plan', 'execute', 'evaluator', 'repair'].map((role) =>
      fs.readFileSync(path.join(plugin, 'agents', `${role}.md`), 'utf8')
    )
  ].join('\n');
  assert.doesNotMatch(production, /cospowers-system-requirements:/u);
});

test('renderer renders and publisher owns final validation', () => {
  const plugin = PLUGIN_ROOT;
  const render = fs.readFileSync(path.join(plugin, 'skills/cos-task-decompose/scripts/render-plan.mjs'), 'utf8');
  const publish = fs.readFileSync(path.join(plugin, 'skills/cos-task-decompose/scripts/publish-plan.mjs'), 'utf8');

  assert.doesNotMatch(render, /validatePlan/u);
  assert.match(publish, /const report = validatePlan/u);
  assert.match(publish, /const outputReport = validatePlan/u);
  assert.doesNotMatch(publish, /verifyPublishedPlan/u);
});

test('Plan publishes one compact handoff and Execute reads it before work', () => {
  const plugin = PLUGIN_ROOT;
  const read = (file) => fs.readFileSync(path.join(plugin, file), 'utf8');
  const files = {
    readme: read('README.md'),
    workflow: read('skills/cos-task-decompose/references/workflow-contract.md'),
    plan: read('skills/plan-task-decompose/SKILL.md'),
    execute: read('skills/execute-task-decompose/SKILL.md'),
    evaluator: read('skills/task-decompose-evaluator/SKILL.md'),
    repair: read('skills/repair-task-decompose/SKILL.md')
  };
  const production = Object.values(files).join('\n');

  assert.doesNotMatch(production, /plan-exploration-summary\.md|planSummaryPath/u);
  assert.match(files.plan, /写入 allowlist 只有 `runRoot\/decompose-plan\.md`/u);
  assert.match(files.plan, /Plan route: ready_for_execute/u);
  assert.match(files.plan, /Plan route.*repository_binding_required|route 写为 `repository_binding_required`/u);
  for (const heading of [
    '范围与证据',
    '合同台账',
    '任务边界',
    '执行策略',
    '未解决缺口'
  ]) {
    assert.match(files.plan, new RegExp(`^## ${heading}$`, 'mu'));
  }
  assert.doesNotMatch(files.plan, /^## (?:Scope and evidence|Contract ledger|Task boundaries|Execution strategy|Unresolved gaps|Exploration strategy|Inspected paths|Facts and sources)$/mu);
  assert.doesNotMatch(files.plan, /^## (?:Blocking gap|Resume point)$/mu);
  assert.match(files.plan, /不创建暂停版 Plan/u);
  assert.match(files.plan, /未闭合问题暂存于 `未解决缺口`/u);
  assert.match(files.plan, /草稿不标记成功 route/u);
  assert.match(files.workflow, /探索中的增量内容保存在同一 Plan 内，不作为阶段交接/u);
  assert.match(files.plan, /Git repository、服务目录和语言模块根分别确定/u);
  assert.match(files.plan, /不覆盖既有模块的隔离子目录，记录为显式保守假设/u);

  assert.match(files.execute, /再从头到尾完整读取 run 中的 `decompose-plan\.md`/u);
  assert.match(files.execute, /在完整读取 Plan 之前不得创建 Execute summary、探索 Design\/仓库或生成 draft/u);
  assert.match(files.execute, /Plan 缺失、不可读、缺少任一公共 heading/u);
  assert.match(files.execute, /以操作性失败停止，不写任何 Execute 产物或阶段 route/u);
  assert.match(files.workflow, /Plan 交接门对两种输入模式都适用/u);
  assert.match(files.workflow, /不视为合法启动/u);
  assert.match(files.evaluator, /`round=1`：[\s\S]*唯一 Plan、Execute summary/u);
  assert.match(files.repair, /读取当前 `evaluation\.json`[\s\S]*findings 指向的位置/u);
  assert.match(files.repair, /不得完整读取共享合同、Plan、Design/u);
  assert.doesNotMatch(files.readme, /plan-exploration-summary/u);
});

test('bulk Explore contract is compact and shared across Plan Execute Verify', () => {
  const plugin = PLUGIN_ROOT;
  const read = (file) => fs.readFileSync(path.join(plugin, file), 'utf8');
  const files = {
    workflow: read('skills/cos-task-decompose/references/workflow-contract.md'),
    plan: read('skills/plan-task-decompose/SKILL.md'),
    execute: read('skills/execute-task-decompose/SKILL.md'),
    evaluator: read('skills/task-decompose-evaluator/SKILL.md'),
    explore: read('agents/explore.md')
  };
  const exploreContracts = `${files.workflow}\n${files.explore}\n${files.plan}`;

  assert.match(files.workflow, /prompt 仅含以下四个字段/u);
  assert.match(files.workflow, /sourceRoot:[\s\S]*scope:[\s\S]*questions:[\s\S]*stopCondition:/u);
  assert.match(files.workflow, /## Plan evidence scope/u);
  assert.match(files.workflow, /不得自行扩大范围/u);
  assert.doesNotMatch(exploreContracts, /readPolicy|outputShape|prohibitions/u);
  assert.match(files.explore, /`sourceRoot`、`scope`、`questions`、`stopCondition`/u);
  for (const heading of ['Coverage', 'Evidence', 'Conflicts', 'Unresolved gaps']) {
    assert.match(files.explore, new RegExp(`^${heading}:$`, 'mu'));
  }

  assert.match(files.workflow, /每批调用 1–6 个 Explore/u);
  assert.match(files.workflow, /先按问题 ID 汇总 Coverage、Evidence、Conflicts 与 Unresolved gaps/u);
  assert.match(files.workflow, /父角色重新获得执行权后[\s\S]*现有检查点，再继续取证/u);
  assert.match(files.workflow, /只有新发现的广域缺口才继续委派/u);
  assert.match(files.workflow, /同一问题补证后仍无新增有效证据时[\s\S]*保守规则收敛/u);
  assert.match(files.workflow, /已结束但只返回中间状态或部分证据时[\s\S]*仅对剩余缺口做一轮有界 Read/u);
  assert.match(files.workflow, /不使用 SendMessage 续跑，不切换通用 Explore，不重启已完成分区/u);
  assert.match(files.workflow, /实际调用、读取或写入异常仍作为操作性失败停止/u);
  assert.match(files.workflow, /仍在运行的 Explore 不视为已结束/u);
  assert.match(files.workflow, /上下文恢复时先读已有检查点，从其中的未闭合问题继续/u);
  assert.match(files.workflow, /允许一次明确行范围的正文恢复/u);
  assert.doesNotMatch(files.workflow, /一批 Explore 全部返回后|技术失败时[\s\S]*Reading fallback/u);
  assert.match(files.explore, /^maxTurns: 16$/mu);
  assert.match(files.explore, /结束时即使仍有缺口，也返回已有证据和 Unresolved gaps/u);
  assert.match(files.plan, /Plan 对批量探索优先/u);
  assert.match(files.plan, /Explore 轮数不设全局上限/u);
  assert.match(files.plan, /每次 Explore 的 `sourceRoot`、`scope` 和问题必须落在冻结的 Plan evidence scope 内/u);
  assert.match(files.plan, /不得因为追求完整而扩展到全部模块正文/u);
  assert.match(files.plan, /该 scope 是允许调查的范围，不是必须读完的材料清单/u);
  assert.match(files.plan, /不单独委派全部报告版本、测试编号或文档债务清单调查/u);
  assert.match(files.plan, /不保存子 Agent 原始输出/u);
  assert.match(files.evaluator, /按 workflow 模板委派一次有界 Explore/u);
  assert.match(files.evaluator, /尽量一次收集所有 semantic findings/u);
  assert.match(files.evaluator, /不再维护覆盖面账本或 inspected-path 清单/u);
});

test('authority confirmation and bounded repository binding are the only user interactions around Plan', () => {
  const plugin = PLUGIN_ROOT;
  const read = (file) => fs.readFileSync(path.join(plugin, file), 'utf8');
  const workflow = read('skills/cos-task-decompose/references/workflow-contract.md');
  const plan = read('skills/plan-task-decompose/SKILL.md');
  const execute = read('skills/execute-task-decompose/SKILL.md');

  assert.match(workflow, /`request-driven` 把 `input-context\.md` 中的用户事项直接视为目标权威/u);
  assert.match(workflow, /最小细读已绑定 Design 的入口、概览和质量结论/u);
  assert.match(workflow, /只有入口细读发现[\s\S]*高风险权威冲突信号[\s\S]*时，才按 Explore 固定模板/u);
  assert.match(workflow, /影响权威选择、任务边界或任务关键精确合同的未决方案、质量结论缺口/u);
  assert.match(workflow, /同一次用户交互中合并展示全部冲突 ID/u);
  assert.match(workflow, /权威确认是整个 PEV 唯一允许的语义裁决/u);
  assert.match(workflow, /完整回答追加到 `decisions\.md` 后才能启动 Plan/u);
  assert.match(workflow, /^### Repository binding$/mu);
  assert.match(workflow, /把所有已知缺项与权威冲突合并到同一次用户交互/u);
  assert.match(workflow, /Repository binding feedback round: 1/u);
  assert.match(workflow, /再次返回 `repository_binding_required`.*作为操作性失败直接终止且不发布/u);
  assert.match(plan, /Plan 前用户确认 → Design 已批准或确认的结论 → Design 精确合同 → Design 概览 → 仓库当前实现/u);
  assert.match(plan, /`request-driven` 固定使用用户事项 → 仓库当前实现/u);
  assert.match(execute, /完整消费 Plan 后新发现以下明确 gap/u);
  assert.match(execute, /取证方式与停止条件采用共享 Explore-or-Read 决策/u);
  assert.match(execute, /后置来源与 Plan 冲突时以 Plan 为准/u);
});

test('PEV roles use bounded routes without semantic decision continuations', () => {
  const plugin = PLUGIN_ROOT;
  const read = (file) => fs.readFileSync(path.join(plugin, file), 'utf8');
  const files = [
    'skills/cos-task-decompose/references/workflow-contract.md',
    'skills/plan-task-decompose/SKILL.md',
    'skills/execute-task-decompose/SKILL.md',
    'skills/task-decompose-evaluator/SKILL.md',
    'skills/repair-task-decompose/SKILL.md',
    'agents/plan.md',
    'agents/execute.md',
    'agents/evaluator.md',
    'agents/repair.md'
  ];
  const contracts = files.map(read).join('\n');
  assert.doesNotMatch(contracts, /main_decision_required|user_decision|upstream_design_required|resume_after_|`blocked`/u);
  assert.ok(contracts.split('\n').filter(line => line.includes('SendMessage'))
    .every(line => line.includes('不使用 SendMessage 续跑')));

  const workflow = read(files[0]);
  assert.match(workflow, /Plan 返回 `ready_for_execute`.*`repository_binding_required`/u);
  assert.match(workflow, /Execute 和 Repair 只返回 `ready_for_evaluation`/u);
  assert.match(workflow, /Evaluator 的语义 route 只返回 `passed` 或 `execute_repair`/u);
  assert.match(workflow, /入口机械预检失败时返回操作性结果 `mechanical_gate_failed`/u);
  assert.match(workflow, /没有业务失败 route/u);
  assert.match(workflow, /作为操作性失败直接终止且不发布/u);

  assert.match(read('agents/plan.md'), /只返回 `ready_for_execute` 或 `repository_binding_required`/u);
  assert.match(read('agents/execute.md'), /只返回 `ready_for_evaluation`/u);
  assert.match(read('agents/evaluator.md'), /机械入口失败只返回 `mechanical_gate_failed` 且不写 evaluation/u);
  assert.match(read('agents/evaluator.md'), /机械通过后只返回语义 route `passed` 或 `execute_repair`/u);
  assert.match(read('agents/repair.md'), /只返回 `ready_for_evaluation`/u);
});

test('third Repair can conservatively publish only after mechanical pass', () => {
  const plugin = PLUGIN_ROOT;
  const read = (file) => fs.readFileSync(path.join(plugin, file), 'utf8');
  const workflow = read('skills/cos-task-decompose/references/workflow-contract.md');
  const output = read('skills/cos-task-decompose/references/output-contract.md');
  const main = read('skills/cos-task-decompose/SKILL.md');
  const evaluator = read('skills/task-decompose-evaluator/SKILL.md');
  const repair = read('skills/repair-task-decompose/SKILL.md');

  assert.match(evaluator, /存在任一 semantic finding/u);
  assert.match(evaluator, /每个 finding 都是 `semantic`/u);
  assert.doesNotMatch(evaluator, /"type": "mechanical"/u);
  assert.match(evaluator, /同级或更高权威证据支持 draft[\s\S]*`accepted-gap:/u);
  assert.match(repair, /`accepted-gap:` 与 `documentation-note:` 不是 findings/u);
  assert.match(workflow, /第三次 Repair 后的最终评审固定为 Evaluator round 4/u);
  assert.match(workflow, /round 4 仍返回 `execute_repair` 时直接调用 publisher 保守发布/u);
  assert.match(workflow, /publisher 还会执行最终机械校验/u);
  assert.match(workflow, /保守发布不改变标准三件套/u);
  assert.match(workflow, /逐项精简列出每个未解决 finding 的 ID、位置、影响和建议修复/u);
  assert.doesNotMatch(output, /任一关键事实冲突都会阻止发布/u);
  assert.match(output, /正常发布前消除/u);
  assert.match(output, /第三次 Repair 后仍有 semantic findings/u);
  assert.match(output, /`immutable:true` 只表示三件套已由 publisher 机械冻结/u);
  assert.match(output, /正常与保守发布的 `accepted-gap:`[\s\S]*由主 Agent[\s\S]*最终回复中报告/u);
  assert.match(main, /workflow 判定为保守发布时[\s\S]*逐项报告未解决 findings/u);
});

test('Evaluator owns flexible Markdown semantics while JS keeps the mechanical boundary', () => {
  const plugin = PLUGIN_ROOT;
  const read = (file) => fs.readFileSync(path.join(plugin, file), 'utf8');
  const output = read('skills/cos-task-decompose/references/output-contract.md');
  const evaluator = read('skills/task-decompose-evaluator/SKILL.md');
  const validator = read('skills/cos-task-decompose/scripts/validate-plan.mjs');

  assert.match(output, /不冻结普通正文的 heading 名称或数量/u);
  assert.match(output, /一份 Execute exploration summary 与 Plan/u);
  assert.doesNotMatch(output, /两份 exploration summary/u);
  assert.match(evaluator, /`round=1`：读取 workflow\/output contract/u);
  assert.match(evaluator, /两个 Markdown 的非派生正文是否覆盖 output contract 要求/u);
  assert.match(evaluator, /Task Facts、Mermaid DAG 和重复 dependency 表完全采用机械校验结果/u);
  assert.match(evaluator, /不得重新清点未修改 task 或重读未修改 Markdown、完整 Plan、共享合同或 Design/u);
  assert.match(output, /不得再包含手写 ASCII DAG、逐任务 dependency 值表/u);
  assert.match(validator, /DUPLICATE_DEPENDENCY_VIEW/u);
  assert.doesNotMatch(validator, /Repository Baseline and Scope|Delegation and Milestones|Milestone Mapping/u);
});

test('Execute closes mechanical defects before semantic evaluation with one bounded correction', () => {
  const plugin = PLUGIN_ROOT;
  const read = (file) => fs.readFileSync(path.join(plugin, file), 'utf8');
  const workflow = read('skills/cos-task-decompose/references/workflow-contract.md');
  const execute = read('skills/execute-task-decompose/SKILL.md');
  const executeAgent = read('agents/execute.md');

  assert.match(execute, /`mode` 只能为 `initial` 或 `mechanical_correction`/u);
  assert.match(executeAgent, /`mode` 只能是 `initial` 或 `mechanical_correction`/u);
  assert.match(execute, /当前 Execute 必须消费全部 validator findings/u);
  assert.match(execute, /^## 单次机械纠错$/mu);
  assert.match(execute, /一次纠错上限由主 Agent workflow 保证/u);
  assert.doesNotMatch(execute, /Mechanical correction attempts/u);
  assert.match(workflow, /round 1 首次返回 `mechanical_gate_failed` 时，调用唯一一次 Execute mechanical correction/u);
  assert.match(workflow, /纠错不占用三次 semantic Repair/u);
  assert.doesNotMatch(workflow, /Mechanical correction attempts|summary marker/u);
  assert.doesNotMatch(workflow, /主 Agent (?:先)?独立重跑 full validator/u);
});

test('Evaluator short-circuits mechanical failures and reviews semantic repairs incrementally', () => {
  const plugin = PLUGIN_ROOT;
  const read = (file) => fs.readFileSync(path.join(plugin, file), 'utf8');
  const workflow = read('skills/cos-task-decompose/references/workflow-contract.md');
  const plan = read('skills/plan-task-decompose/SKILL.md');
  const execute = read('skills/execute-task-decompose/SKILL.md');
  const evaluator = read('skills/task-decompose-evaluator/SKILL.md');
  const repair = read('skills/repair-task-decompose/SKILL.md');
  const main = read('skills/cos-task-decompose/SKILL.md');
  const output = read('skills/cos-task-decompose/references/output-contract.md');

  assert.match(plan, /返回前只对当前 Plan 做一次定向收口，不启动全量探索/u);
  assert.match(plan, /公式、数值边界与同一来源中的示例结果相互一致/u);
  assert.match(plan, /来源文件与 heading\/line 确实承载所述事实/u);
  assert.match(plan, /直接生产者—消费者的签名、字段、参数顺序、边界语义和依赖方向一致/u);

  assert.match(execute, /Evaluator 验证 Execute 是否完整、准确地落实 Plan/u);
  const gateIndex = evaluator.indexOf('再立即运行');
  const roundOneIndex = evaluator.indexOf('`round=1`：读取');
  assert.ok(gateIndex >= 0 && gateIndex < roundOneIndex,
    'Evaluator must run the mechanical gate before loading semantic inputs');
  assert.match(evaluator, /机械失败时不得读取 Plan、draft 正文或 Design/u);
  assert.match(evaluator, /不得写入或覆盖 `evaluation\.json`/u);
  assert.match(evaluator, /不得展开或映射 validator findings/u);
  assert.match(evaluator, /不得返回 `execute_repair`；只返回 `mechanical_gate_failed`/u);
  assert.match(evaluator, /每个 finding 都是 `semantic`/u);
  assert.match(evaluator, /不得写 mechanical finding 或 validator `code`/u);
  assert.match(evaluator, /`round` 必须是 1–4 的整数/u);
  assert.match(repair, /`round` 必须是 1–3 的整数/u);
  assert.match(evaluator, /不得重新清点未修改 task/u);

  assert.match(evaluator, /只有 Plan、summary 与 draft 对同一精确声明显式冲突/u);
  assert.match(evaluator, /同级或更高权威证据支持 draft[\s\S]*`accepted-gap:/u);
  assert.match(evaluator, /外部证据支持 Plan，或新增精确声明无依据：形成 semantic finding/u);
  assert.match(evaluator, /精确事实正确、仅内部 heading\/line 不准确[\s\S]*`documentation-note:/u);
  assert.match(evaluator, /正式 designRefs 仍服从机械校验/u);
  assert.match(evaluator, /后续轮只继承仍有效的 notes/u);
  assert.match(evaluator, /不再维护覆盖面账本/u);
  assert.match(evaluator, /顶层字段必须且只能是 `round`、`route`、`summary`、`findings`、`notes`/u);
  assert.doesNotMatch(evaluator, /mechanicalCheck|reviewBasis/u);

  assert.match(repair, /^## 修复增量$/mu);
  for (const field of ['Findings', 'Changed', 'Coupled tasks', 'Evidence added']) {
    assert.match(repair, new RegExp(`- ${field}:`, 'u'));
  }
  assert.match(repair, /`Changed` 使用 `文件:精确位置` 覆盖全部实际变更/u);
  assert.match(evaluator, /缺失、重复或无法定位时作为操作性失败/u);
  assert.match(repair, /遗漏变更、夹带无关修改/u);
  assert.match(workflow, /delta 固定为 `Findings`、`Changed`、`Coupled tasks`、`Evidence added` 四项/u);
  assert.match(workflow, /round 1 在机械通过后全量检查 Plan 到 Execute 的落实关系/u);
  assert.match(workflow, /round 2–4 只读取上一轮 evaluation、四项 Repair delta/u);
  assert.match(workflow, /不完整重读 Plan、未修改 tasks、未修改 Markdown 或 Design/u);
  assert.match(workflow, /初始 Evaluator 固定为 round 1/u);
  assert.match(workflow, /Evaluator round N（N=1\.\.3）[\s\S]*同一 N 调用 Repair[\s\S]*Evaluator round N\+1/u);
  assert.match(workflow, /检查五个顶层字段、semantic findings、`notes` 与 route/u);
  assert.match(workflow, /round 1 首次返回 `mechanical_gate_failed`[\s\S]*唯一一次 Execute mechanical correction/u);
  assert.match(workflow, /round 1 再次机械失败或 round 2–4 机械失败时立即操作性终止/u);
  assert.match(main, /最终 `notes` 中的 `accepted-gap:`/u);
  assert.match(main, /`documentation-note:` 不对外报告/u);

  assert.match(output, /每个 task 字段必须且只能为 `id`、`repository`、`objective`、`outputs`、`dependencies`、`acceptance`、`testRequirements`、`designRefs`、`writeScope`/u);
  assert.match(output, /实际 repository 边界由 Plan 建立并由 Execute 落实/u);
  assert.match(plan, /每个候选边界只有一个 repository/u);
  assert.match(plan, /不得把 `\.` 当作工作区通配符/u);
  assert.match(execute, /每个 task 写入唯一 repository/u);
  assert.match(execute, /任何已映射的 task field 发生变化时/u);
  assert.match(evaluator, /不做专项扫描或逐 task 重验/u);
  assert.match(evaluator, /不为确认 repository 扩大探索或回源/u);
  assert.match(output, /机械校验只检查路径表达与 repository 归属/u);
  assert.match(output, /不以当前文件系统布局作为路径合法性的前提/u);
  assert.match(evaluator, /accepted-gap: external repository <path> is outside projectRoot; repository facts may be evidence-limited and downstream must verify availability before execution\./u);
  assert.match(evaluator, /不得仅因该路径位于 `projectRoot` 外、不存在、不可读、未 materialize/u);
  assert.match(repair, /只有 finding 明确指向 repository、outputs 或 writeScope 时/u);
  assert.match(repair, /包括 repository、task ID、acceptance\/testRequirements 的精确声明或索引/u);
  assert.match(workflow, /source map 固定为 `Task field \| Contract key \| Exact claim \| Source \/ decision`/u);
  assert.match(workflow, /Repair 定向更新 finding 影响的 source-map 行并追加当前修复增量/u);
});

test('human-readable Decompose artifacts use Chinese authoring guidance without a language gate', () => {
  const plugin = PLUGIN_ROOT;
  const read = (file) => fs.readFileSync(path.join(plugin, file), 'utf8');
  const main = read('skills/cos-task-decompose/SKILL.md');
  const workflow = read('skills/cos-task-decompose/references/workflow-contract.md');
  const output = read('skills/cos-task-decompose/references/output-contract.md');
  const plan = read('skills/plan-task-decompose/SKILL.md');
  const execute = read('skills/execute-task-decompose/SKILL.md');
  const evaluator = read('skills/task-decompose-evaluator/SKILL.md');
  const repair = read('skills/repair-task-decompose/SKILL.md');

  assert.match(workflow, /面向人阅读的标题和自然语言正文使用中文/u);
  assert.match(workflow, /不建立 Evaluator 语言门禁，也不要求 Repair 专门识别或修复语言问题/u);
  assert.match(output, /`objective`、`acceptance` 和 `testRequirements`/u);
  assert.match(main, /中文写作约定/u);
  assert.match(plan, /^# 任务拆解计划$/mu);
  assert.match(execute, /^# 执行阶段探索摘要$/mu);
  for (const heading of ['探索策略', '已检查路径', '事实与来源', '验收来源映射', '未解决缺口']) {
    assert.match(execute, new RegExp(`^### ${heading}$`, 'mu'));
  }
  assert.match(execute, /无增量证据。/u);
  assert.match(repair, /^## 第 N 轮修复增量$/mu);
  assert.match(evaluator, /`## 第 <round - 1> 轮修复增量`/u);
  assert.doesNotMatch(`${plan}\n${execute}\n${repair}`, /^#{1,3} (?:Decompose Plan|Scope and evidence|Contract ledger|Task boundaries|Execution strategy|Unresolved gaps|Execute Exploration Summary|Initial execute delta|Exploration strategy|Inspected paths|Facts and sources|Acceptance source map|Repair round N delta)$/mu);
  assert.doesNotMatch(`${evaluator}\n${repair}`, /中文(?:语言)?(?:检查|验证|修复)|英文(?:正文|内容)(?:检查|修复)/u);
});

test('no stage artifact root is assembled outside the paths module', () => {
  // 阶段目录以 `N-` 开头；`.cospowers/docs/agent-rules/...` 这类旧布局禁令不属于产物根拼装。
  const assembled = [
    /\.cospowers[\/\\"',\s]*docs[\/\\"',\s]*\d+-[a-z]/u,
    /["']\.cospowers["'][\s,]*["']docs["'][\s,]*["']\d+-/u
  ];
  const offenders = [];
  for (const entry of fs.readdirSync(PLUGIN_ROOT, { recursive: true })) {
    const file = path.join(PLUGIN_ROOT, entry);
    if (!/\.(?:md|mjs|js)$/u.test(entry) || !fs.statSync(file).isFile()) continue;
    const relative = path.relative(PLUGIN_ROOT, file).split(path.sep).join('/');
    if (relative === 'scripts/paths.mjs' || relative.startsWith('tests/')) continue;
    if (assembled.some((pattern) => pattern.test(fs.readFileSync(file, 'utf8')))) offenders.push(relative);
  }
  assert.deepEqual(offenders, [], 'only scripts/paths.mjs may assemble this stage artifact root');

  const paths = fs.readFileSync(PATHS_MODULE, 'utf8');
  assert.match(paths, /const STAGE_DIR = "5-task-decompose";/u);
  assert.match(paths, /context\.resolveDocsRoot/u);
});

test('paths module uses docsRoot config as base and falls back to default on illegal values', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'decompose-paths-')));
  const config = path.join(root, '.cospowers', 'cospowers.config.json');
  fs.mkdirSync(path.dirname(config), { recursive: true });
  const defaultStageRoot = path.join(root, '.cospowers', 'docs', '5-task-decompose');
  const configStageRoot = path.join(root, 'artifacts', 'cospowers', 'docs', '5-task-decompose');
  const resolvePaths = () => {
    const completed = spawnSync(process.execPath, [PATHS_MODULE, '--project-root', root], { encoding: 'utf8' });
    assert.equal(completed.status, 0, completed.stderr);
    return JSON.parse(completed.stdout);
  };
  const configure = (value) => fs.writeFileSync(config, JSON.stringify({ paths: { docsRoot: value } }));

  try {
    assert.deepEqual(resolvePaths(), {
      projectRoot: root,
      feature: null,
      docsRoot: path.join(root, '.cospowers', 'docs'),
      stageRoot: defaultStageRoot
    });

    configure('artifacts/cospowers');
    assert.deepEqual(resolvePaths(), {
      projectRoot: root,
      feature: null,
      docsRoot: path.join(root, '.cospowers', 'docs'),
      stageRoot: configStageRoot
    });

    for (const illegal of ['', '../outside', '/absolute', 'C:/escape', 'artifacts//cospowers', 'artifacts/cospowers/', '.', ' artifacts/cospowers', '${ROOT}/docs']) {
      configure(illegal);
      assert.equal(resolvePaths().stageRoot, defaultStageRoot, `docsRoot ${JSON.stringify(illegal)} must fall back to the default root`);
    }

    fs.writeFileSync(config, '{');
    assert.equal(resolvePaths().stageRoot, defaultStageRoot, 'unreadable config must fall back to the default root');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('entry skill dispatches the resolved stage root and children consume it verbatim', () => {
  const read = (file) => fs.readFileSync(path.join(PLUGIN_ROOT, file), 'utf8');
  const main = read('skills/cos-task-decompose/SKILL.md');
  const workflow = read('skills/cos-task-decompose/references/workflow-contract.md');
  const output = read('skills/cos-task-decompose/references/output-contract.md');

  assert.match(main, /`node "<pluginRoot>\/scripts\/paths\.mjs"`/u);
  assert.match(main, /取得 `projectRoot`、`docsRoot`、`stageRoot` 三个绝对路径/u);
  assert.match(main, /本次调用全程复用，不重新解析/u);
  assert.match(main, /node "<pluginRoot>\/skills\/cos-task-decompose\/scripts\/publish-plan\.mjs" --project-root "<projectRoot>" --run-id "<runId>"/u);

  for (const role of ['Plan', 'Execute', 'Evaluator', 'Repair']) {
    assert.match(workflow, new RegExp(`^\| ${role} \|[^\n]*\`projectRoot\` → \`stageRoot\` → \`runId\` → \`pluginRoot\``, 'mu'), `${role} must receive the resolved stage root`);
  }
  assert.match(workflow, /^runRoot {14}= <stageRoot>\/internal\/<runId>$/mu);
  assert.match(workflow, /^stageRoot {10}= paths\.mjs 解析出的本阶段产物根$/mu);
  assert.match(workflow, /三个机械脚本各自从收到的 `projectRoot` 调用同一模块取该值/u);
  assert.match(workflow, /产物根由脚本自行调用 `paths\.mjs` 解析，参数里不出现任何路径拼接/u);
  for (const command of [
    /node "<pluginRoot>\/skills\/cos-task-decompose\/scripts\/validate-plan\.mjs" --project-root "<projectRoot>" --run-id "<runId>" --check-tasks-only/u,
    /node "<pluginRoot>\/skills\/cos-task-decompose\/scripts\/render-plan\.mjs" --project-root "<projectRoot>" --run-id "<runId>"/u,
    /node "<pluginRoot>\/skills\/cos-task-decompose\/scripts\/validate-plan\.mjs" --project-root "<projectRoot>" --run-id "<runId>" --check-only/u
  ]) {
    assert.match(workflow, command);
  }
  assert.doesNotMatch(`${main}\n${workflow}\n${output}`, /--stage-root|--docs-root/u);

  for (const name of ['validate-plan.mjs', 'render-plan.mjs', 'publish-plan.mjs']) {
    const script = read(`skills/cos-task-decompose/scripts/${name}`);
    assert.match(script, /import \{ stageRootFor \} from '\.\.\/\.\.\/\.\.\/scripts\/paths\.mjs';/u, `${name} must resolve the stage root itself`);
    assert.match(script, /stageRootFor\(root\)/u, `${name} must derive the stage root from projectRoot`);
    assert.doesNotMatch(script, /\.cospowers/u, `${name} must not assemble the docs root`);
  }

  for (const role of ['plan-task-decompose', 'execute-task-decompose', 'task-decompose-evaluator', 'repair-task-decompose']) {
    const skill = read(`skills/${role}/SKILL.md`);
    assert.match(skill, /绝对 `projectRoot`、`stageRoot`、`runId`、绝对 `pluginRoot`/u, `${role} must receive absolute roots`);
    assert.match(skill, /当前 run 固定为 `<stageRoot>\/internal\/<runId>`/u, `${role} must not assemble the run root`);
  }
});
