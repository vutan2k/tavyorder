/**
 * Lightweight Zero-Dependency Test Runner Framework for TAVY KOREA
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { performance } from 'perf_hooks';
import { run as runNodeTests } from 'node:test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Internal State
let currentTier = null;
let currentFile = '';
let activeTestsDir = path.resolve(__dirname, '..');
const testRegistry = [];

const KNOWN_TIERS = [
  { id: 'tier1', name: 'Tier 1: Feature Coverage', dir: 'tier1' },
  { id: 'tier2', name: 'Tier 2: Boundary & Corner Cases', dir: 'tier2' },
  { id: 'tier3', name: 'Tier 3: Pairwise Integration', dir: 'tier3' },
  { id: 'tier4', name: 'Tier 4: Real-World Scenarios', dir: 'tier4' },
];

const SECURITY_TIER = 'Tier 5: Security Defense Suite (R1-R5)';

function normalizeFilePath(filePath) {
  if (!filePath) return '';
  const localPath = filePath.startsWith('file:') ? fileURLToPath(filePath) : filePath;
  try {
    return fs.realpathSync(localPath);
  } catch {
    return path.resolve(localPath);
  }
}

function inferTierFromFile(filePath) {
  const normalizedFile = normalizeFilePath(filePath);
  if (!normalizedFile) return '';

  const relativeFile = path.relative(activeTestsDir, normalizedFile);
  const topLevelDir = relativeFile.split(path.sep)[0];
  const tierConfig = KNOWN_TIERS.find((tier) => tier.dir === topLevelDir);
  if (tierConfig) return tierConfig.name;
  if (path.basename(normalizedFile) === 'security_defense.test.js') return SECURITY_TIER;
  return '';
}

function getCallerFile() {
  const previousPrepareStackTrace = Error.prepareStackTrace;
  try {
    Error.prepareStackTrace = (_error, callSites) => callSites;
    const callSites = new Error().stack;
    if (!Array.isArray(callSites)) return '';

    for (const callSite of callSites) {
      const fileName = callSite.getFileName();
      if (fileName && fileName !== __filename && !fileName.startsWith('node:')) {
        return normalizeFilePath(fileName);
      }
    }
  } catch {
    // Stack inspection is only used to improve reporting metadata.
  } finally {
    Error.prepareStackTrace = previousPrepareStackTrace;
  }
  return '';
}

function formatTestFile(filePath) {
  const normalizedFile = normalizeFilePath(filePath);
  if (!normalizedFile) return '';
  const relativeFile = path.relative(activeTestsDir, normalizedFile);
  return relativeFile && !relativeFile.startsWith('..') ? relativeFile : normalizedFile;
}

/**
 * Set current tier name for registered tests.
 * @param {string} tierName
 */
export function setTier(tierName) {
  currentTier = tierName;
}

/**
 * Register a test case.
 * @param {string} name - Name/description of the test
 * @param {Function} testFn - Sync or async test function
 * @param {Object} [options]
 */
export function test(name, testFn, options = {}) {
  const callerFile = options.file ? normalizeFilePath(options.file) : getCallerFile();
  testRegistry.push({
    name,
    testFn,
    tier: options.tier || currentTier || inferTierFromFile(callerFile) || KNOWN_TIERS[0].name,
    file: currentFile || formatTestFile(callerFile),
  });
}

/**
 * Group tests under a suite or tier scope.
 * @param {string} suiteName
 * @param {Function} fn
 */
export function describe(suiteName, fn) {
  const previousTier = currentTier;
  currentTier = suiteName;
  try {
    fn();
  } finally {
    currentTier = previousTier;
  }
}

/**
 * Clear test registry.
 */
export function clearTests() {
  testRegistry.length = 0;
}

/**
 * Helper to truncate and pad strings for fixed-width ASCII tables.
 */
function pad(str, width, align = 'left') {
  const s = String(str ?? '');
  if (s.length > width) {
    return width > 3 ? s.slice(0, width - 3) + '...' : s.slice(0, width);
  }
  const spaces = ' '.repeat(width - s.length);
  return align === 'right' ? spaces + s : s + spaces;
}

/**
 * Discover test files in a given directory.
 * @param {string} dirPath
 * @returns {string[]} absolute paths to .js test files
 */
function discoverFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  const results = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...discoverFiles(fullPath));
    } else if (entry.isFile() && (entry.name.endsWith('.js') || entry.name.endsWith('.test.js'))) {
      results.push(fullPath);
    }
  }

  return results.sort();
}

function isPlaceholderTest(testData) {
  return testData.nesting === 0 &&
    testData.line === 1 &&
    testData.column === 1 &&
    testData.name === testData.file;
}

function getOrCreateTierCount(byTier, tierName) {
  let counts = byTier.get(tierName);
  if (!counts) {
    counts = { passed: 0, failed: 0, skipped: 0, todo: 0, total: 0 };
    byTier.set(tierName, counts);
  }
  return counts;
}

/**
 * Load and execute native node:test files in one controlled run.
 * Files may also register custom framework tests while loading; those are
 * executed later from testRegistry and are intentionally not counted here.
 */
async function runNodeTestFiles(files, testsDir, tierByFile) {
  const failures = [];
  const byTier = new Map();
  let total = 0;
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let todo = 0;
  let success = true;

  if (files.length === 0) {
    return { total, passed, failed, skipped, todo, failures, byTier, success };
  }

  try {
    for await (const event of runNodeTests({ files, isolation: 'none' })) {
      if (event.type === 'test:summary') {
        if (event.data?.success === false) success = false;
        continue;
      }

      if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
      const testData = event.data;
      const isHookFailure = event.type === 'test:fail' &&
        testData?.details?.type === 'suite' &&
        testData.details.error?.failureType === 'hookFailed';
      if (testData?.details?.type !== 'test' && !isHookFailure) continue;

      // node:test adds one synthetic passing test for every loaded file that
      // does not register any native tests (for example, custom registry files).
      if (event.type === 'test:pass' && isPlaceholderTest(testData)) continue;

      const tierName = tierByFile.get(normalizeFilePath(testData.file)) ||
        inferTierFromFile(testData.file) ||
        'Native node:test';
      const tierCounts = getOrCreateTierCount(byTier, tierName);

      total++;
      tierCounts.total++;
      if (event.type === 'test:pass') {
        if (testData.todo) {
          todo++;
          tierCounts.todo++;
        } else if (testData.skip) {
          skipped++;
          tierCounts.skipped++;
        } else {
          passed++;
          tierCounts.passed++;
        }
      } else {
        failed++;
        tierCounts.failed++;
        const displayFile = formatTestFile(testData.file);
        const isImportFailure = testData.name === testData.file;
        failures.push({
          tier: tierName,
          name: isHookFailure
            ? `[HOOK FAILURE] ${testData.name}`
            : isImportFailure ? `[IMPORT ERROR] ${displayFile}` : testData.name,
          file: displayFile,
          error: testData.details?.error || new Error(`Native node:test failure: ${testData.name}`),
        });
      }
    }
  } catch (error) {
    success = false;
    failed++;
    total++;
    const tierName = 'Native node:test';
    getOrCreateTierCount(byTier, tierName).failed++;
    getOrCreateTierCount(byTier, tierName).total++;
    failures.push({
      tier: tierName,
      name: '[NODE:TEST RUNNER ERROR]',
      file: '',
      error,
    });
  }

  if (!success && failed === 0) {
    success = false;
    failed = 1;
    total++;
    const tierName = 'Native node:test';
    const tierCounts = getOrCreateTierCount(byTier, tierName);
    tierCounts.failed++;
    tierCounts.total++;
    failures.push({
      tier: tierName,
      name: '[NODE:TEST RUNNER] Reported an unsuccessful run',
      file: '',
      error: new Error('Native node:test reported an unsuccessful run without a leaf failure'),
    });
  }

  return { total, passed, failed, skipped, todo, failures, byTier, success };
}

/**
 * Main discovery & execution runner function.
 * @param {Object} [options]
 * @param {boolean} [options.exit=true] - Whether to set the process exit code
 * @param {string} [options.testsDir] - Base tests directory
 */
export async function runAllTests(options = {}) {
  const shouldExit = options.exit !== false;
  const testsDir = options.testsDir || path.resolve(__dirname, '..');

  clearTests();
  activeTestsDir = normalizeFilePath(testsDir);
  currentTier = null;
  currentFile = '';
  const startTime = performance.now();

  console.log('\n' + '='.repeat(80));
  console.log('  TAVY KOREA E2E TEST RUNNER');
  console.log('='.repeat(80));

  // Step 1: Discover test files and load them through the native runner in a
  // single pass so its nested suites are allowed to finish before reporting.
  const allFiles = [];
  const tierByFile = new Map();
  for (const tierConfig of KNOWN_TIERS) {
    const tierDirPath = path.join(testsDir, tierConfig.dir);
    const files = discoverFiles(tierDirPath);
    for (const filePath of files) {
      allFiles.push(filePath);
      tierByFile.set(normalizeFilePath(filePath), tierConfig.name);
    }
  }

  // Include the standalone Security Defense Suite (R1-R5).
  const secTestPath = path.join(testsDir, 'security_defense.test.js');
  if (fs.existsSync(secTestPath)) {
    allFiles.push(secTestPath);
    tierByFile.set(normalizeFilePath(secTestPath), SECURITY_TIER);
  }

  const nativeStats = await runNodeTestFiles(allFiles, testsDir, tierByFile);

  console.log('\n' + '='.repeat(80));
  console.log(`  NATIVE NODE:TEST RESULTS (${nativeStats.total} Test Cases)`);
  console.log('='.repeat(80));
  console.log(`  Passed: ${nativeStats.passed}  Failed: ${nativeStats.failed}  Skipped: ${nativeStats.skipped}  Todo: ${nativeStats.todo}`);

  // Group tests by Tier
  const tierGroups = new Map();
  for (const tierConfig of KNOWN_TIERS) {
    tierGroups.set(tierConfig.name, []);
  }

  for (const testCase of testRegistry) {
    let group = tierGroups.get(testCase.tier);
    if (!group) {
      group = [];
      tierGroups.set(testCase.tier, group);
    }
    group.push(testCase);
  }

  const failures = [...nativeStats.failures];
  const tierSummary = [];
  let totalExecuted = nativeStats.total;
  let totalPassed = nativeStats.passed;
  let totalFailed = nativeStats.failed;
  let totalSkipped = nativeStats.skipped;
  let totalTodo = nativeStats.todo;

  // Step 2: Execute Tests per Tier and print tabular results
  for (const [tierName, testCases] of tierGroups.entries()) {
    console.log('\n' + '='.repeat(80));
    console.log(`  ${tierName.toUpperCase()} (${testCases.length} Test Cases)`);
    console.log('='.repeat(80));

    if (testCases.length === 0) {
      console.log('  (No test cases found for this tier)');
      tierSummary.push({
        tier: tierName,
        passed: 0,
        failed: 0,
        skipped: 0,
        todo: 0,
        total: 0,
        durationMs: 0,
      });
      continue;
    }

    const colStatus = 8;
    const colName = 55;
    const colDuration = 10;

    const topBorder = `┌${'─'.repeat(colStatus)}┬${'─'.repeat(colName)}┬${'─'.repeat(colDuration)}┐`;
    const headerRow = `│${pad(' Status', colStatus)}│${pad(' Test Name', colName)}│${pad(' Duration', colDuration, 'right')} │`;
    const midBorder = `├${'─'.repeat(colStatus)}┼${'─'.repeat(colName)}┼${'─'.repeat(colDuration)}┤`;
    const botBorder = `└${'─'.repeat(colStatus)}┴${'─'.repeat(colName)}┴${'─'.repeat(colDuration)}┘`;

    console.log(topBorder);
    console.log(headerRow);
    console.log(midBorder);

    let tierPassed = 0;
    let tierFailed = 0;
    const tierSkipped = 0;
    const tierTodo = 0;
    const tierStart = performance.now();

    for (const t of testCases) {
      totalExecuted++;
      const tStart = performance.now();
      let status = 'PASS';
      let error = null;

      try {
        await t.testFn();
        tierPassed++;
        totalPassed++;
      } catch (err) {
        status = 'FAIL';
        tierFailed++;
        totalFailed++;
        error = err;
        failures.push({
          tier: t.tier,
          name: t.name,
          file: t.file,
          error,
        });
      }

      const tDuration = performance.now() - tStart;
      const durStr = `${tDuration.toFixed(1)}ms`;
      const statusPadded = status === 'PASS' ? ' PASS ' : ' FAIL ';
      console.log(`│${pad(statusPadded, colStatus)}│${pad(' ' + t.name, colName)}│${pad(durStr, colDuration, 'right')} │`);
    }

    console.log(botBorder);

    const tierDuration = performance.now() - tierStart;
    tierSummary.push({
      tier: tierName,
      passed: tierPassed,
      failed: tierFailed,
      skipped: tierSkipped,
      todo: tierTodo,
      total: testCases.length,
      durationMs: tierDuration,
    });
  }

  const tierSummaryByName = new Map(tierSummary.map((summary) => [summary.tier, summary]));
  for (const [tierName, nativeTierCounts] of nativeStats.byTier.entries()) {
    let summary = tierSummaryByName.get(tierName);
    if (!summary) {
      summary = { tier: tierName, passed: 0, failed: 0, skipped: 0, todo: 0, total: 0, durationMs: 0 };
      tierSummaryByName.set(tierName, summary);
      tierSummary.push(summary);
    }
    summary.passed += nativeTierCounts.passed;
    summary.failed += nativeTierCounts.failed;
    summary.skipped += nativeTierCounts.skipped;
    summary.todo += nativeTierCounts.todo;
    summary.total += nativeTierCounts.total;
  }

  const overallDuration = performance.now() - startTime;

  // Step 3: Print Tier Summary Table
  console.log('\n' + '='.repeat(80));
  console.log('  SUMMARY TABLE PER TIER');
  console.log('='.repeat(80));

  const cTier = 40;
  const cPass = 10;
  const cFail = 10;
  const cSkip = 10;
  const cTodo = 8;
  const cTot = 9;
  const cDur = 10;

  const sTopBorder = `┌${'─'.repeat(cTier)}┬${'─'.repeat(cPass)}┬${'─'.repeat(cFail)}┬${'─'.repeat(cSkip)}┬${'─'.repeat(cTodo)}┬${'─'.repeat(cTot)}┬${'─'.repeat(cDur)}┐`;
  const sHeader    = `│${pad(' Tier Name', cTier)}│${pad(' Passed', cPass, 'right')} │${pad(' Failed', cFail, 'right')} │${pad(' Skipped', cSkip, 'right')} │${pad(' Todo', cTodo, 'right')} │${pad(' Total', cTot, 'right')} │${pad(' Duration', cDur, 'right')} │`;
  const sMidBorder = `├${'─'.repeat(cTier)}┼${'─'.repeat(cPass)}┼${'─'.repeat(cFail)}┼${'─'.repeat(cSkip)}┼${'─'.repeat(cTodo)}┼${'─'.repeat(cTot)}┼${'─'.repeat(cDur)}┤`;
  const sBotBorder = `└${'─'.repeat(cTier)}┴${'─'.repeat(cPass)}┴${'─'.repeat(cFail)}┴${'─'.repeat(cSkip)}┴${'─'.repeat(cTodo)}┴${'─'.repeat(cTot)}┴${'─'.repeat(cDur)}┘`;

  console.log(sTopBorder);
  console.log(sHeader);
  console.log(sMidBorder);

  for (const s of tierSummary) {
    const tierPadded = ' ' + s.tier;
    const durStr = `${s.durationMs.toFixed(1)}ms`;
    console.log(
      `│${pad(tierPadded, cTier)}│${pad(String(s.passed), cPass, 'right')} │${pad(String(s.failed), cFail, 'right')} │${pad(String(s.skipped), cSkip, 'right')} │${pad(String(s.todo), cTodo, 'right')} │${pad(String(s.total), cTot, 'right')} │${pad(durStr, cDur, 'right')} │`
    );
  }

  console.log(sMidBorder);
  const totalDurStr = `${overallDuration.toFixed(1)}ms`;
  console.log(
    `│${pad(' TOTAL ALL TIERS', cTier)}│${pad(String(totalPassed), cPass, 'right')} │${pad(String(totalFailed), cFail, 'right')} │${pad(String(totalSkipped), cSkip, 'right')} │${pad(String(totalTodo), cTodo, 'right')} │${pad(String(totalExecuted), cTot, 'right')} │${pad(totalDurStr, cDur, 'right')} │`
  );
  console.log(sBotBorder);

  // Step 4: Print Failure Details if any
  if (failures.length > 0) {
    console.log('\n' + '='.repeat(80));
    console.log(`  FAILURE DETAILS (${failures.length} FAILED TEST${failures.length > 1 ? 'S' : ''})`);
    console.log('='.repeat(80));

    failures.forEach((f, idx) => {
      console.log(`\n${idx + 1}) [${f.tier}] ${f.name}`);
      if (f.file) console.log(`   File: ${f.file}`);
      const errMessage = f.error && f.error.message ? f.error.message : String(f.error);
      console.log(`   Error: ${errMessage}`);
      if (f.error?.cause) {
        console.log(`   Cause: ${f.error.cause.message || String(f.error.cause)}`);
      }
      if (f.error && f.error.stack) {
        const stackLines = f.error.stack.split('\n').slice(1, 4).map(l => '   ' + l.trim()).join('\n');
        console.log(stackLines);
      }
    });
  }

  // Step 5: Overall Stats Summary
  console.log('\n' + '='.repeat(80));
  console.log('  OVERALL EXECUTION STATISTICS');
  console.log('='.repeat(80));
  console.log(`  Total Test Cases : ${totalExecuted}`);
  console.log(`  Passed           : ${totalPassed}`);
  console.log(`  Failed           : ${totalFailed}`);
  console.log(`  Skipped          : ${totalSkipped}`);
  console.log(`  Todo             : ${totalTodo}`);
  console.log(`  Duration         : ${overallDuration.toFixed(2)} ms`);
  const statusStr = totalFailed === 0 ? 'SUCCESS (Exit Code 0)' : `FAILED (${totalFailed} failure(s) - Exit Code 1)`;
  console.log(`  Result           : ${statusStr}`);
  console.log('='.repeat(80) + '\n');

  const stats = {
    total: totalExecuted,
    passed: totalPassed,
    failed: totalFailed,
    skipped: totalSkipped,
    todo: totalTodo,
    durationMs: overallDuration,
    tierSummary,
    native: {
      total: nativeStats.total,
      passed: nativeStats.passed,
      failed: nativeStats.failed,
      skipped: nativeStats.skipped,
      todo: nativeStats.todo,
    },
  };

  if (shouldExit) {
    process.exitCode = totalFailed === 0 ? (process.exitCode ?? 0) : 1;
  }

  return stats;
}

/**
 * Executes all currently registered tests without re-discovering or clearing registry.
 * Designed for standalone single-file test runs (e.g. node tests/security_defense.test.js).
 * @param {Object} [options]
 * @param {boolean} [options.exit=true] - Whether to set the process exit code
 */
export async function runRegisteredTests(options = {}) {
  const shouldExit = options.exit !== false;
  const startTime = performance.now();

  console.log('\n' + '='.repeat(80));
  console.log('  TAVY KOREA STANDALONE TEST SUITE RUNNER');
  console.log('='.repeat(80));

  const tierGroups = new Map();
  for (const testCase of testRegistry) {
    let group = tierGroups.get(testCase.tier);
    if (!group) {
      group = [];
      tierGroups.set(testCase.tier, group);
    }
    group.push(testCase);
  }

  const failures = [];
  let totalExecuted = 0;
  let totalPassed = 0;
  let totalFailed = 0;

  for (const [tierName, testCases] of tierGroups.entries()) {
    console.log('\n' + '='.repeat(80));
    console.log(`  ${tierName.toUpperCase()} (${testCases.length} Test Cases)`);
    console.log('='.repeat(80));

    const colStatus = 8;
    const colName = 55;
    const colDuration = 10;

    const topBorder = `┌${'─'.repeat(colStatus)}┬${'─'.repeat(colName)}┬${'─'.repeat(colDuration)}┐`;
    const headerRow = `│${pad(' Status', colStatus)}│${pad(' Test Name', colName)}│${pad(' Duration', colDuration, 'right')} │`;
    const midBorder = `├${'─'.repeat(colStatus)}┼${'─'.repeat(colName)}┼${'─'.repeat(colDuration)}┤`;
    const botBorder = `└${'─'.repeat(colStatus)}┴${'─'.repeat(colName)}┴${'─'.repeat(colDuration)}┘`;

    console.log(topBorder);
    console.log(headerRow);
    console.log(midBorder);

    for (const t of testCases) {
      totalExecuted++;
      const tStart = performance.now();
      let status = 'PASS';
      let error = null;

      try {
        await t.testFn();
        totalPassed++;
      } catch (err) {
        status = 'FAIL';
        totalFailed++;
        error = err;
        failures.push({
          tier: t.tier,
          name: t.name,
          file: t.file,
          error,
        });
      }

      const tDuration = performance.now() - tStart;
      const durStr = `${tDuration.toFixed(1)}ms`;
      const statusPadded = status === 'PASS' ? ' PASS ' : ' FAIL ';
      console.log(`│${pad(statusPadded, colStatus)}│${pad(' ' + t.name, colName)}│${pad(durStr, colDuration, 'right')} │`);
    }

    console.log(botBorder);
  }

  const overallDuration = performance.now() - startTime;

  if (failures.length > 0) {
    console.log('\n' + '='.repeat(80));
    console.log(`  FAILURE DETAILS (${failures.length} FAILED TEST${failures.length > 1 ? 'S' : ''})`);
    console.log('='.repeat(80));

    failures.forEach((f, idx) => {
      console.log(`\n${idx + 1}) [${f.tier}] ${f.name}`);
      if (f.file) console.log(`   File: ${f.file}`);
      const errMessage = f.error && f.error.message ? f.error.message : String(f.error);
      console.log(`   Error: ${errMessage}`);
      if (f.error && f.error.stack) {
        const stackLines = f.error.stack.split('\n').slice(1, 4).map(l => '   ' + l.trim()).join('\n');
        console.log(stackLines);
      }
    });
  }

  console.log('\n' + '='.repeat(80));
  console.log('  OVERALL EXECUTION STATISTICS');
  console.log('='.repeat(80));
  console.log(`  Total Test Cases : ${totalExecuted}`);
  console.log(`  Passed           : ${totalPassed}`);
  console.log(`  Failed           : ${totalFailed}`);
  console.log(`  Duration         : ${overallDuration.toFixed(2)} ms`);
  const statusStr = totalFailed === 0 ? 'SUCCESS (Exit Code 0)' : `FAILED (${totalFailed} failure(s) - Exit Code 1)`;
  console.log(`  Result           : ${statusStr}`);
  console.log('='.repeat(80) + '\n');

  if (shouldExit) {
    process.exitCode = totalFailed === 0 ? (process.exitCode ?? 0) : 1;
  }

  return {
    total: totalExecuted,
    passed: totalPassed,
    failed: totalFailed,
    durationMs: overallDuration,
  };
}
