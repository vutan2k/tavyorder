import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const RUNNER_URL = pathToFileURL(path.resolve(__dirname, 'runner.js')).href;

function createFixtureProject(t, nativeTests, customTests = '') {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tavy-runner-regression-'));
  t.after(() => fs.rmSync(projectDir, { recursive: true, force: true }));

  const testsDir = path.join(projectDir, 'tests');
  const tierDir = path.join(testsDir, 'tier1');
  fs.mkdirSync(tierDir, { recursive: true });
  fs.writeFileSync(path.join(projectDir, 'package.json'), '{"type":"module"}\n');

  for (const [fileName, source] of Object.entries(nativeTests)) {
    fs.writeFileSync(path.join(tierDir, fileName), source);
  }

  if (customTests) {
    fs.writeFileSync(
      path.join(tierDir, 'custom.test.js'),
      `import { test } from ${JSON.stringify(RUNNER_URL)};\n${customTests}\n`,
    );
  }

  fs.writeFileSync(
    path.join(projectDir, 'run-fixture.mjs'),
    [
      "const { runAllTests } = await import(process.env.TAVY_RUNNER_URL);",
      'const stats = await runAllTests({',
      '  testsDir: process.env.TAVY_FIXTURE_TESTS_DIR,',
      '  exit: true,',
      '});',
      "console.log('REGRESSION_STATS=' + JSON.stringify(stats));",
      '',
    ].join('\n'),
  );

  return { projectDir, testsDir };
}

function runFixture(projectDir, testsDir) {
  return spawnSync(process.execPath, ['run-fixture.mjs'], {
    cwd: projectDir,
    encoding: 'utf8',
    env: {
      ...process.env,
      FORCE_COLOR: '0',
      NO_COLOR: '1',
      TAVY_RUNNER_URL: RUNNER_URL,
      TAVY_FIXTURE_TESTS_DIR: testsDir,
    },
  });
}

function parseStats(stdout) {
  const match = stdout.match(/^REGRESSION_STATS=(\{.*\})$/m);
  assert.ok(match, `Expected regression stats in output:\n${stdout}`);
  return JSON.parse(match[1]);
}

describe('custom runner native node:test integration', () => {
  it('counts a passing native suite and custom registry test once each', (t) => {
    const { projectDir, testsDir } = createFixtureProject(t, {
      'native-pass.test.js': [
        "import { describe, it } from 'node:test';",
        "describe('native pass suite', () => {",
        "  it('native pass fixture', () => {});",
        '});',
        '',
      ].join('\n'),
    }, "test('custom registry fixture pass', () => {});");

    const result = runFixture(projectDir, testsDir);
    assert.equal(result.signal, null, result.stderr);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

    const stats = parseStats(result.stdout);
    assert.deepEqual(
      { total: stats.total, passed: stats.passed, failed: stats.failed },
      { total: 2, passed: 2, failed: 0 },
    );
    assert.deepEqual(stats.native, { total: 1, passed: 1, failed: 0, skipped: 0, todo: 0 });
    assert.equal(
      result.stdout.split('custom registry fixture pass').length - 1,
      1,
      'the custom registry test should execute exactly once',
    );
  });

  it('reports a nested native failure once and exits nonzero', (t) => {
    const { projectDir, testsDir } = createFixtureProject(t, {
      'native-pass.test.js': [
        "import { it } from 'node:test';",
        "it('native pass fixture', () => {});",
        '',
      ].join('\n'),
      'native-fail.test.js': [
        "import { describe, it } from 'node:test';",
        "import assert from 'node:assert/strict';",
        "describe('outer fixture suite', () => {",
        "  describe('inner fixture suite', () => {",
        "    it('intentional native failure', () => assert.fail('intentional sentinel'));",
        '  });',
        '});',
        '',
      ].join('\n'),
    }, "test('custom registry fixture pass', () => {});");

    const result = runFixture(projectDir, testsDir);
    assert.equal(result.signal, null, result.stderr);
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);

    const stats = parseStats(result.stdout);
    assert.deepEqual(
      { total: stats.total, passed: stats.passed, failed: stats.failed },
      { total: 3, passed: 2, failed: 1 },
    );
    assert.deepEqual(stats.native, { total: 2, passed: 1, failed: 1, skipped: 0, todo: 0 });
    assert.match(result.stdout, /intentional native failure/);
    assert.match(result.stdout, /intentional sentinel/);
    assert.match(result.stdout, /FAILED \(1 failure\(s\) - Exit Code 1\)/);
    assert.equal(
      result.stdout.split('custom registry fixture pass').length - 1,
      1,
      'the custom registry test should execute exactly once',
    );
  });

  it('counts skipped and todo native tests without counting them as passed', (t) => {
    const { projectDir, testsDir } = createFixtureProject(t, {
      'native-statuses.test.js': [
        "import { it } from 'node:test';",
        "it('native pass fixture', () => {});",
        "it.skip('native skip fixture', () => {});",
        "it.todo('native todo fixture');",
        '',
      ].join('\n'),
    });

    const result = runFixture(projectDir, testsDir);
    assert.equal(result.signal, null, result.stderr);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);

    const stats = parseStats(result.stdout);
    assert.deepEqual(
      { total: stats.total, passed: stats.passed, failed: stats.failed, skipped: stats.skipped, todo: stats.todo },
      { total: 3, passed: 1, failed: 0, skipped: 1, todo: 1 },
    );
    assert.deepEqual(stats.native, { total: 3, passed: 1, failed: 0, skipped: 1, todo: 1 });
    const tier = stats.tierSummary.find((summary) => summary.tier === 'Tier 1: Feature Coverage');
    assert.deepEqual(
      { total: tier.total, passed: tier.passed, failed: tier.failed, skipped: tier.skipped, todo: tier.todo },
      { total: 3, passed: 1, failed: 0, skipped: 1, todo: 1 },
    );
    assert.equal(stats.total, stats.passed + stats.failed + stats.skipped + stats.todo);
  });

  it('counts an after-hook failure once and reports its cause', (t) => {
    const { projectDir, testsDir } = createFixtureProject(t, {
      'native-hook.test.js': [
        "import { after, describe, it } from 'node:test';",
        "describe('hook failure suite', () => {",
        "  after(() => { throw new Error('hook sentinel'); });",
        "  it('passing leaf fixture', () => {});",
        '});',
        '',
      ].join('\n'),
    });

    const result = runFixture(projectDir, testsDir);
    assert.equal(result.signal, null, result.stderr);
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);

    const stats = parseStats(result.stdout);
    assert.deepEqual(
      { total: stats.total, passed: stats.passed, failed: stats.failed },
      { total: 2, passed: 1, failed: 1 },
    );
    assert.deepEqual(stats.native, { total: 2, passed: 1, failed: 1, skipped: 0, todo: 0 });
    assert.match(result.stdout, /\[HOOK FAILURE\] hook failure suite/);
    assert.match(result.stdout, /Error: failed running after hook/);
    assert.match(result.stdout, /Cause: hook sentinel/);
  });
});
