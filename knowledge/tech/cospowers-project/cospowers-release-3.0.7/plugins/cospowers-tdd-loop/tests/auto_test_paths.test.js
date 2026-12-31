'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const plugin = path.resolve(__dirname, '..');
const scripts = [
  ['auto-test/scripts/record-timing.js', ['rf', 'task one'], 'execution_timing.json'],
  ['auto-test/scripts/update_round_stats.js', ['task one', '--round', '1'], 'round_stats.json'],
  ['auto-test/scripts/recalc_passrate.js', ['task one'], 'round_stats.json'],
  ['auto-test/scripts/generate_dashboard.js', ['--task-dir', 'task one'], 'dashboard.html'],
  ['auto-test-rf/scripts/gen_build_config.js', ['task one', '--testbed-path', '/testbed', '--gitrepo', 'example', '--casedir', 'cases'], 'build_config.yaml'],
  ['auto-test-rf/scripts/gen_dashboard_data.js', ['task one'], 'dashboard_data.json'],
];

for (const [label, config, docs] of [
  ['default', null, '.cospowers/docs'],
  ['obsolete custom root', JSON.stringify({ paths: { docsRoot: 'build-artifacts/测试' } }), '.cospowers/docs'],
  ['whitespace', JSON.stringify({ paths: { docsRoot: 'build artifacts/测试' } }), '.cospowers/docs'],
  ['invalid JSON fallback', '{', '.cospowers/docs'],
]) {
  for (const [script, args, output] of scripts) {
    test(`${script}: ${label} reads and writes the resolved task directory`, (t) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-test-paths-'));
      t.after(() => fs.rmSync(root, { recursive: true, force: true }));
      if (config !== null) {
        fs.mkdirSync(path.join(root, '.cospowers'), { recursive: true });
        fs.writeFileSync(path.join(root, '.cospowers/cospowers.config.json'), config);
      }
      const td = path.join(root, docs, '6-tdd-loop/auto-test/tasks/task one');
      fs.mkdirSync(td, { recursive: true });
      const write = (name, data) => fs.writeFileSync(path.join(td, name), JSON.stringify(data));
      write('case_status.json', { total: 2, passed: 1, failed: 1, skipped: 0, passRate: 50, cases: [] });
      write('dashboard_data.json', { rounds: [], summary: {}, cases: [] });
      if (script.includes('recalc')) write('round_stats.json', { rounds: [{ total: 2, passed: 1, passRate: 0 }] });
      fs.writeFileSync(path.join(td, '.autotest_start_time'), '100');
      fs.writeFileSync(path.join(td, '.autotest_round'), '1');
      const run = spawnSync(process.execPath, [path.join(plugin, 'skills', script), ...args], { cwd: root, encoding: 'utf8' });
      assert.equal(run.status, 0, run.stderr + run.stdout);
      assert.ok(fs.existsSync(path.join(td, output)), output);
      const content = fs.readFileSync(path.join(td, output), 'utf8');
      if (script.includes('record-timing')) {
        assert.equal(JSON.parse(content)[0].round, 1);
        assert.equal(fs.existsSync(path.join(td, '.autotest_round')), false);
      } else if (script.includes('round_stats') || script.includes('recalc')) {
        assert.equal(JSON.parse(content).rounds[0].passRate, 50);
      } else if (script.includes('gen_dashboard_data')) {
        assert.equal(JSON.parse(content).summary.totalCases, 2);
      } else if (script.includes('gen_build_config')) {
        assert.match(content, /testbed: \/testbed/);
      } else {
        assert.match(content, /<html/i);
        assert.ok(!content.includes('__DASHBOARD_DATA__'));
      }
      if (label === 'obsolete custom root') assert.equal(fs.existsSync(path.join(root, 'build-artifacts/测试')), false);
    });
  }
}
