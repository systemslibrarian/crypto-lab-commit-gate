/**
 * Python Challenge: every mutation below breaks the CHALLENGER, the CHECKER or
 * the choice of game (never the display), and each must be caught by a named owning
 * assertion in an executed test. Syntax, import and unrelated runtime failures
 * do not count. Adapted from crypto-lab-nonce-collision's runner of the same
 * name; the restored source must pass the same tests it passed before.
 *
 * Writes test-results/student-challenge-mutations.json as evidence.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const temporary = mkdtempSync(join(tmpdir(), 'commit-gate-challenge-mutations-'));
const C = "src/hiding-challenge.ts";
const S = "src/student-challenge.ts";
const TESTS = ["src/hiding-challenge.test.ts", "src/student-challenge.test.ts"];
const digest = (text) => createHash('sha256').update(text).digest('hex');
/** The page's one entry script. A mutation that does not change it never reached the page. */
const productionBundle = () => {
  const entries = readdirSync(join(temporary, 'dist/assets')).filter((name) => /^index-[^.]+\.js$/.test(name));
  if (entries.length !== 1) throw new Error(`Expected one index-<hash>.js production entry, found ${entries.join(', ') || 'none'}.`);
  return { file: entries[0], sha256: digest(readFileSync(join(temporary, 'dist/assets', entries[0]))) };
};
const originals = Object.fromEntries([C, S].map((file) => [file, readFileSync(join(root, file), 'utf8')]));
const lockedRunner = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages['node_modules/crypto-lab-hidden-bit'];

/** Each mutation names the test title that must fail with an assertion. */
const owners = {
  "inverted scorer": "commits to m_b with the exhibit\u2019s own constructions, for the bit drawn from one random byte",
  "reversed worlds": "commits to m_b with the exhibit\u2019s own constructions, for the bit drawn from one random byte",
  "fixed challenge bit": "commits to m_b with the exhibit\u2019s own constructions, for the bit drawn from one random byte",
  "both worlds share one blinder": "commits to m_b with the exhibit\u2019s own constructions, for the bit drawn from one random byte",
  "unsalted exercise is salted": "commits to m_b with the exhibit\u2019s own constructions, for the bit drawn from one random byte",
  "Pedersen encoding drops its prefix": "encodes Pedersen messages injectively, even with a leading NUL",
  "second commitment permitted": "commits once, and the failure is fatal",
  "forgotten sticky failure": "commits once, and the failure is fatal",
  "32-byte message accepted": "refuses malformed message pairs with exact messages",
  "equal messages accepted": "refuses malformed message pairs with exact messages",
  "513th hash permitted": "hashes up to 64 bytes and allows at most 512 hash calls",
  "65-byte hash input accepted": "hashes up to 64 bytes and allows at most 512 hash calls",
  "scored with a query outstanding": "rejects a result while a query is outstanding, closes after finish, and accepts only 0 or 1",
  "game stays open after finish": "rejects a result while a query is outstanding, closes after finish, and accepts only 0 or 1",
  "world-dependent error message": "both worlds give identical representations and identical exact errors",
  "empty message accepted": "refuses malformed message pairs with exact messages",
  "equal messages compared as text": "refuses malformed message pairs with exact messages",
  "answer 2 accepted": "rejects a result while a query is outstanding, closes after finish, and accepts only 0 or 1",
  "hash takes a plain array": "hashes up to 64 bytes and allows at most 512 hash calls",
  "one-byte blinder grows to two bytes": "draws one byte for the bit and a fresh blinder of the stated size for each world",
  "32-byte blinder shrinks to one byte": "draws one byte for the bit and a fresh blinder of the stated size for each world",
  "game randomness is all zeros": "draws every game from crypto randomness when no platform is injected",
  "answer scored after a caught error": "a caught oracle error still ends the game: even the right guess is not scored",
  "32-byte exercise plays the one-byte game": "each exercise plays its own construction",
  "Pedersen exercise plays the 32-byte game": "each exercise plays its own construction",
};

/** [name, [[file, before, after], ...]] — each anchor must occur exactly once. */
const mutations = [
  ["inverted scorer", [[C, "won: guess === bit,", "won: guess !== bit,"]]],
  ["reversed worlds", [[C, "const commitment = bit === 1 ? c1 : c0;", "const commitment = bit === 0 ? c1 : c0;"]]],
  ["fixed challenge bit", [[C, "const bit = (fresh(platform, 1)[0] & 1) as 0 | 1;", "const bit = ((fresh(platform, 1)[0] & 0) + 1) as 0 | 1;"]]],
  ["both worlds share one blinder", [[C, "pair.b1, salts[1], scalars[1]", "pair.b1, salts[0], scalars[1]"]]],
  ["unsalted exercise is salted", [[C, "if (mode === 'unsalted') return", "if (mode === ('none' as HidingMode)) return"]]],
  ["Pedersen encoding drops its prefix", [[C, "return [1, ...bytes].reduce(", "return [...bytes].reduce("]]],
  ["second commitment permitted", [[C, "if (used >= 1) throw", "if (used >= 2) throw"]]],
  ["forgotten sticky failure", [[C, "if (failure) throw failure;", "if (false) throw failure;"]]],
  ["32-byte message accepted", [[C, "b.length > MAX_MESSAGE_BYTES)", "b.length > MAX_MESSAGE_BYTES + 1)"]]],
  ["equal messages accepted", [[C, "if (b0.length === b1.length && b0.every(", "if (b0.length === -1 && b0.every("]]],
  ["513th hash permitted", [[C, "if (hashes >= HASH_LIMIT) throw", "if (hashes > HASH_LIMIT) throw"]]],
  ["65-byte hash input accepted", [[C, "raw.length > MAX_HASH_INPUT)", "raw.length > MAX_HASH_INPUT + 1)"]]],
  ["scored with a query outstanding", [[C, "if (pending !== 0) return fail(", "if (false) return fail("]]],
  ["game stays open after finish", [[C, "if (closed) throw new Error('This game is already closed.');", "if (closed && failure) throw new Error('This game is already closed.');"]]],
  ["empty message accepted", [[C, "if (b.length < 1 || b.length", "if (b.length < 0 || b.length"]]],
  ["equal messages compared as text", [[C, "if (b0.length === b1.length && b0.every((x, i) => x === b1[i])) throw", "if (m0 === m1) throw"]]],
  ["answer 2 accepted", [[C, "if (raw !== 0 && raw !== 1) return fail(new TypeError('Return exactly 0 (m0 was committed) or 1 (m1 was committed).'));\n    return raw;", "if (raw !== 0 && raw !== 1 && raw !== 2) return fail(new TypeError('Return exactly 0 (m0 was committed) or 1 (m1 was committed).'));\n    return raw as 0 | 1;"]]],
  ["hash takes a plain array", [[C, "if (!(raw instanceof Uint8Array)) throw", "if (!(raw instanceof Uint8Array || Array.isArray(raw))) throw"], [C, "input = raw.slice();", "input = Uint8Array.from(raw);"]]],
  ["one-byte blinder grows to two bytes", [[C, "mode === 'short-salt' ? 1 : 32", "mode === 'short-salt' ? 2 : 32"]]],
  ["32-byte blinder shrinks to one byte", [[C, "mode === 'short-salt' ? 1 : 32", "mode === 'pedersen' ? 32 : 1"]]],
  ["game randomness is all zeros", [[C, "randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)) };", "randomBytes: (n) => new Uint8Array(n) };"]]],
  ["answer scored after a caught error", [[C, "const parseResult = (raw: unknown): 0 | 1 => {\n    checkOpen();", "const parseResult = (raw: unknown): 0 | 1 => {\n    if (closed) throw new Error('This game is already closed.');"]]],
  ["32-byte exercise plays the one-byte game", [[S, "mode: 'salted',", "mode: 'short-salt',"]]],
  ["Pedersen exercise plays the 32-byte game", [[S, "mode: 'pedersen',", "mode: 'salted',"]]],
  ["world-dependent error message", [[C, "failure ??= cause instanceof Error ? cause : new Error('The oracle failed.');", "failure ??= cause instanceof Error ? Object.assign(cause, { message: cause.message + (bit === 1 ? ' ' : '') }) : new Error('The oracle failed.');"]]],
];

const evidence = {
  recordedAt: new Date().toISOString(),
  baselinePassed: 0,
  baselineBuildPassed: false,
  baselineBundle: null,
  validationCommand: 'npm run build',
  sources: Object.fromEntries(Object.entries(originals).map(([file, text]) => [file, digest(text)])),
  testsSha256: Object.fromEntries(TESTS.map((file) => [file, digest(readFileSync(join(root, file), 'utf8'))])),
  runnerSha256: digest(readFileSync(fileURLToPath(import.meta.url), 'utf8')),
  sharedRunner: { resolved: lockedRunner.resolved, integrity: lockedRunner.integrity },
  mutations: [],
  restoredPassed: 0,
  restoredBundle: null,
  restored: false,
  allKilled: false,
};

function requireBuild(label) {
  const result = spawnSync('npm', ['run', 'build'], { cwd: temporary, encoding: 'utf8', timeout: 300_000, maxBuffer: 16 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error(`${label} did not typecheck and build: ${result.error ?? result.stdout + result.stderr}`);
}

function runTests() {
  const reportPath = join(temporary, 'mutation-test-report.json');
  rmSync(reportPath, { force: true });
  const result = spawnSync(process.execPath, [join(root, 'node_modules/vitest/vitest.mjs'), 'run', ...TESTS, '--reporter=json', `--outputFile=${reportPath}`, '--maxWorkers=2'], {
    cwd: temporary, encoding: 'utf8', timeout: 600_000, maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  let report;
  try { report = JSON.parse(readFileSync(reportPath, 'utf8')); }
  catch { throw new Error(`Vitest did not return a test report: ${result.stderr}\n${result.stdout.slice(-1500)}`); }
  const failedAssertions = report.testResults.flatMap((file) => file.assertionResults
    .filter((test) => test.status === 'failed')
    .map((test) => ({ name: test.fullName, messages: test.failureMessages })));
  return { code: result.status, report, failedAssertions };
}

const restoreAll = () => { for (const [file, text] of Object.entries(originals)) writeFileSync(join(temporary, file), text); };
const SKIP = new Set(['node_modules', '.git', 'dist', 'test-results', 'playwright-report']);

try {
  cpSync(root, temporary, { recursive: true, filter: (src) => !SKIP.has(src.slice(root.length + 1).split(/[\\/]/)[0]) });
  symlinkSync(join(root, 'node_modules'), join(temporary, 'node_modules'), 'dir');
  requireBuild('Baseline');
  evidence.baselineBuildPassed = true;
  evidence.baselineBundle = productionBundle();
  const baseline = runTests();
  if (baseline.code !== 0 || baseline.report.numPassedTests < 1) throw new Error('Baseline tests must pass before checking mutations.');
  evidence.baselinePassed = baseline.report.numPassedTests;
  console.log(`Baseline: ${baseline.report.numPassedTests} tests passed.`);
  for (const [name, edits] of mutations) {
    restoreAll();
    for (const [file, before, after] of edits) {
      const current = readFileSync(join(temporary, file), 'utf8');
      if (current.split(before).length !== 2) throw new Error(`Mutation anchor must occur exactly once: ${name}`);
      writeFileSync(join(temporary, file), current.replace(before, after));
    }
    requireBuild(`Mutation ${name}`);
    const mutatedBundle = productionBundle();
    if (mutatedBundle.sha256 === evidence.baselineBundle.sha256) throw new Error(`The built page did not change: ${name}`);
    const result = runTests();
    if (result.code === 0) throw new Error(`SURVIVED: ${name}`);
    const owner = result.failedAssertions.find((test) => test.name.endsWith(owners[name]));
    if (!owner || !owner.messages.some((message) => /AssertionError|promise resolved .*instead of rejecting|expected .* to (throw|be|equal)/s.test(message))) {
      throw new Error(`Mutation ${name} did not fail its named owning assertion (${owners[name]}); failures were: ${result.failedAssertions.map((t) => t.name).join(' | ')}`);
    }
    evidence.mutations.push({
      name,
      owner: owner.name,
      failureMessages: owner.messages.map((m) => m.slice(0, 600)),
      otherFailures: result.failedAssertions.filter((t) => t !== owner).map((t) => t.name),
      typecheckPassed: true,
      buildPassed: true,
      productionBundle: mutatedBundle,
      mutatedSha256: Object.fromEntries(edits.map(([file]) => [file, digest(readFileSync(join(temporary, file), 'utf8'))])),
      killed: true,
    });
    console.log(`KILLED: ${name} (${owner.name}).`);
  }
  restoreAll();
  requireBuild('Restoration');
  evidence.restoredBundle = productionBundle();
  const restored = runTests();
  evidence.restoredPassed = restored.report.numPassedTests;
  evidence.restored = restored.code === 0 && evidence.restoredPassed === evidence.baselinePassed
    && evidence.restoredBundle.sha256 === evidence.baselineBundle.sha256
    && Object.entries(originals).every(([file, text]) => digest(readFileSync(join(temporary, file), 'utf8')) === digest(text)
      && digest(readFileSync(join(root, file), 'utf8')) === digest(text));
  if (!evidence.restored) throw new Error('The restored tests or original source integrity check failed.');
  evidence.allKilled = evidence.mutations.length === mutations.length;
  console.log(`All ${mutations.length} challenger and checker mutations were detected by executed tests; restored source passes ${evidence.restoredPassed} tests.`);
} finally {
  mkdirSync(join(root, 'test-results'), { recursive: true });
  writeFileSync(join(root, 'test-results/student-challenge-mutations.json'), JSON.stringify(evidence, null, 2) + '\n');
  rmSync(temporary, { recursive: true, force: true });
}
