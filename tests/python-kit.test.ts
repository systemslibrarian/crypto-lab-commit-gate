/**
 * The take-home Python kit must play the page's game. The fixtures are made here, by the
 * TypeScript game with fixed random bytes, and compared with the file in the kit. The kit's own
 * tests then compare the Python game with the same file.
 *
 * After a deliberate change of the game: WRITE_KIT_FIXTURES=1 npx vitest run tests/python-kit.test.ts
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// The page's own interval calculation, inside the shared runner package.
import { estimateAdvantage } from '../node_modules/crypto-lab-hidden-bit/src/game/advantage';
import { bytesToHex, sha256 } from '../src/hashcommit';
import { createHidingChallenge, HASH_LIMIT, MAX_HASH_INPUT, MAX_MESSAGE_BYTES, MODES, pointEncoding, type HidingMode } from '../src/hiding-challenge';
import { getGenerators } from '../src/pedersen';
import { PYTHON_RECOMPUTE, PYTHON_SEARCH, PYTHON_STARTER } from '../src/student-challenge';

const kit = resolve('python');
const read = (path: string): string => readFileSync(resolve(kit, path), 'utf8');
const FIXTURES = 'fixtures/oracle-fixtures.json';

const python = spawnSync('python3', ['-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)'], { encoding: 'utf8' });
const pythonReady = !python.error && python.status === 0;

const PAIRS = [
  { m0: 'yes', m1: 'no' },
  { m0: 'z', m1: 'a'.repeat(31) },
  { m0: '\0a', m1: 'h\u00e9\u20ac' },
  // Half of a surrogate pair becomes U+FFFD; two halves together are one character.
  { m0: '\ud800', m1: '\ud83d\ude00' },
];
const REFUSED: unknown[] = [
  null, 'yes', 7, ['yes', 'no'], {}, { m0: 'yes' }, { m0: 'yes', m1: 2 },
  { m0: '', m1: 'no' }, { m0: 'yes', m1: 'b'.repeat(32) }, { m0: '\u00e9'.repeat(16), m1: 'no' },
  { m0: 'same', m1: 'same' }, { m0: '\ud800', m1: '\udc00' },
];
/** Every byte is different, so a swapped or shortened blinder cannot go unnoticed. */
const pattern = (first: number, length: number): Uint8Array => Uint8Array.from({ length }, (_, i) => (first + 37 * i) & 0xff);
const TOO_LARGE = new Uint8Array(32).fill(0xff); // more than the P-256 order, so it is drawn again

async function playFixed(mode: HidingMode, bitByte: number, messages: { m0: string; m1: string }) {
  const size = mode === 'short-salt' ? 1 : 32;
  const draws = [Uint8Array.of(bitByte), pattern(11, size), pattern(90, size)];
  if (mode === 'pedersen') draws.push(TOO_LARGE, pattern(5, 32), pattern(170, 32));
  const waiting = [...draws];
  const game = await createHidingChallenge(mode, { randomBytes: () => waiting.shift() ?? new Uint8Array(0) });
  const { commitment } = await game.oracles.challenge(messages) as { commitment: string };
  const bit = (await game.finish(1)).won ? 1 : 0;
  return { mode, draws: draws.map(bytesToHex), messages, bit, commitment };
}

async function buildFixtures(): Promise<string> {
  const games = [];
  for (const mode of MODES) for (const messages of PAIRS) for (const bitByte of [0xfe, 0x03]) games.push(await playFixed(mode, bitByte, messages));
  const refusals = [];
  for (const messages of REFUSED) {
    const game = await createHidingChallenge('unsalted');
    const error = await game.oracles.challenge(messages).then(() => { throw new Error('This request was not refused.'); }, (e: Error) => e.message);
    refusals.push({ messages, error });
  }
  const hashes = [];
  for (const data of [new Uint8Array(0), new TextEncoder().encode('yes'), pattern(1, 64)]) {
    hashes.push({ data: bytesToHex(data), digest: bytesToHex(await sha256(data)) });
  }
  const intervals = [[0, 50], [26, 50], [50, 50], [250, 500]].map(([wins, trials]) => {
    const { estimate, low, high } = estimateAdvantage(wins, trials);
    return { wins, trials, advantage: estimate, low, high };
  });
  return `${JSON.stringify({ pointH: pointEncoding((await getGenerators()).H), games, refusals, hashes, intervals }, null, 2)}\n`;
}

describe('take-home Python kit', () => {
  it('ships the same starter and worked programs as the page, and nothing else', () => {
    expect(read('starters/adversary.py')).toBe(PYTHON_STARTER);
    expect(read('solutions/recompute.py')).toBe(PYTHON_RECOMPUTE);
    expect(read('solutions/blinder_search.py')).toBe(PYTHON_SEARCH);
    expect(readdirSync(resolve(kit, 'starters'))).toEqual(['adversary.py']);
    expect(readdirSync(resolve(kit, 'solutions')).sort()).toEqual(['blinder_search.py', 'recompute.py']);
  });

  it('ships the exact helpers that the page loads', () => {
    expect(read('labkit/helpers.py')).toBe(readFileSync(resolve('node_modules/crypto-lab-hidden-bit/python/labkit/helpers.py'), 'utf8'));
  });

  it('uses the same limits as the page', () => {
    const game = read('oracle.py');
    expect(game).toContain(`MAX_MESSAGE_BYTES = ${MAX_MESSAGE_BYTES}\n`);
    expect(game).toContain(`MAX_HASH_INPUT = ${MAX_HASH_INPUT}\n`);
    expect(game).toContain(`HASH_LIMIT = ${HASH_LIMIT}\n`);
    expect(read('run_game.py')).toContain('TIME_LIMIT = 4.0 ');
  });

  it('holds fixtures that the page’s own game made', async () => {
    const fixtures = await buildFixtures();
    if (process.env.WRITE_KIT_FIXTURES) writeFileSync(resolve(kit, FIXTURES), fixtures);
    expect(read(FIXTURES)).toBe(fixtures);
  });

  it('finds Python 3.9 or newer, which the kit needs', () => {
    expect(pythonReady, python.error?.message ?? 'python3 is older than 3.9').toBe(true);
  });

  it('passes its own tests (python3 -m unittest)', () => {
    const run = spawnSync('python3', ['-m', 'unittest', 'discover', '-s', 'tests'], {
      cwd: kit, encoding: 'utf8', timeout: 150_000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    });
    console.log(`python kit: ${run.stderr.trim().split('\n').slice(-3).join(' | ')}`);
    expect(run.status, run.stderr.slice(-3000)).toBe(0);
    // A run that finds no test also ends with "OK"; the count shows that the tests did run.
    expect(Number(/^Ran (\d+) tests/m.exec(run.stderr)?.[1] ?? 0)).toBeGreaterThanOrEqual(26);
  }, 180_000);
});
