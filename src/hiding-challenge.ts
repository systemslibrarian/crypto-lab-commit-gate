/**
 * Hiding game for the Python Challenge (IND game). python/oracle.py plays the same game.
 *
 * The program names two messages m0 and m1. The challenger draws a fair bit b,
 * commits to m_b and returns only the commitment. The program guesses b.
 *
 *   unsalted    C = SHA-256(m)              no blinder: recomputing it wins
 *   short-salt  C = SHA-256(r || m), |r| = 1 byte    a blinder small enough to search
 *   salted      C = SHA-256(r || m), |r| = 32 bytes  computationally hiding
 *   pedersen    C = r·G + m·H on P-256      perfectly hiding
 *
 * Both commitments are computed in both worlds; only which one is returned
 * depends on b.
 */
import type { StudentGame, StudentQuery, WireValue } from 'crypto-lab-hidden-bit/experiments';
import { brokenCommitNoBlinding, bytesToHex, commitHash, sha256 } from './hashcommit';
import { commitPedersen, randomScalar, type EcPoint } from './pedersen';

export type HidingMode = 'unsalted' | 'short-salt' | 'salted' | 'pedersen';
export const MODES: readonly HidingMode[] = ['unsalted', 'short-salt', 'salted', 'pedersen'];
export const MAX_MESSAGE_BYTES = 31;
export const MAX_HASH_INPUT = 64;
export const HASH_LIMIT = 512;

export interface HidingPlatform {
  randomBytes(length: number): Uint8Array;
}
const webPlatform: HidingPlatform = { randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)) };
const encoder = new TextEncoder();

function fresh(platform: HidingPlatform, length: number): Uint8Array {
  const out = platform.randomBytes(length);
  if (!(out instanceof Uint8Array) || out.length !== length) throw new Error('Random source returned an invalid byte string.');
  return out;
}

/** Injective map from 1..31 message bytes to a P-256 scalar: 0x01 || bytes, big-endian. */
export function messageScalar(bytes: Uint8Array): bigint {
  return [1, ...bytes].reduce((acc, x) => (acc << 8n) | BigInt(x), 0n);
}

export function pointEncoding(p: EcPoint): string {
  if (!('x' in p)) return '00';
  return '04' + p.x.toString(16).padStart(64, '0') + p.y.toString(16).padStart(64, '0');
}

function parsePair(raw: unknown): { m0: string; m1: string; b0: Uint8Array; b1: Uint8Array } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new TypeError('challenge expects one dict: {"m0": ..., "m1": ...}.');
  const { m0, m1 } = raw as Record<string, unknown>;
  if (typeof m0 !== 'string' || typeof m1 !== 'string') throw new TypeError('m0 and m1 must be strings.');
  const b0 = encoder.encode(m0);
  const b1 = encoder.encode(m1);
  for (const b of [b0, b1]) if (b.length < 1 || b.length > MAX_MESSAGE_BYTES) throw new RangeError(`Each message must be 1 to ${MAX_MESSAGE_BYTES} UTF-8 bytes.`);
  // Compare the bytes that are committed, not the strings: two different strings with
  // lone surrogates (for example '\uD800' and '\uDC00') both encode to EF BF BD.
  if (b0.length === b1.length && b0.every((x, i) => x === b1[i])) throw new RangeError('m0 and m1 must differ.');
  return { m0, m1, b0, b1 };
}

async function commit(mode: HidingMode, message: string, bytes: Uint8Array, salt: Uint8Array, scalar: bigint): Promise<string> {
  if (mode === 'unsalted') return bytesToHex(await brokenCommitNoBlinding(message));
  if (mode === 'pedersen') return pointEncoding((await commitPedersen(messageScalar(bytes), scalar)).commitment);
  return bytesToHex(await commitHash(message, salt));
}

export async function createHidingChallenge(mode: HidingMode, platform: HidingPlatform = webPlatform): Promise<StudentGame<0 | 1>> {
  if (!MODES.includes(mode)) throw new TypeError('Unknown construction.');
  const bit = (fresh(platform, 1)[0] & 1) as 0 | 1;
  // One blinder per world, drawn up front so both worlds consume the same randomness.
  const salts = [0, 1].map(() => fresh(platform, mode === 'short-salt' ? 1 : 32));
  const scalars = mode === 'pedersen' ? [0, 1].map(() => randomScalar((buf) => fresh(platform, buf.length))) : [0n, 0n];
  const transcript: StudentQuery[] = [];
  let used = 0;
  let hashes = 0;
  let pending = 0;
  let closed = false;
  let failure: Error | undefined;
  const fail = (cause: unknown): never => {
    failure ??= cause instanceof Error ? cause : new Error('The oracle failed.');
    throw failure;
  };
  const checkOpen = (): void => {
    if (failure) throw failure;
    if (closed) throw new Error('This game is already closed.');
  };
  const parseResult = (raw: unknown): 0 | 1 => {
    checkOpen();
    if (raw !== 0 && raw !== 1) return fail(new TypeError('Return exactly 0 (m0 was committed) or 1 (m1 was committed).'));
    return raw;
  };
  return {
    oracles: Object.freeze({
      challenge: async (raw: unknown) => {
        checkOpen();
        let pair: ReturnType<typeof parsePair>;
        try {
          pair = parsePair(raw);
          if (used >= 1) throw new RangeError('This game commits once.');
          used += 1;
        } catch (error) {
          return fail(error);
        }
        pending += 1;
        try {
          await Promise.resolve();
          const c0 = await commit(mode, pair.m0, pair.b0, salts[0], scalars[0]);
          const c1 = await commit(mode, pair.m1, pair.b1, salts[1], scalars[1]);
          checkOpen();
          const commitment = bit === 1 ? c1 : c0;
          transcript.push({ method: 'challenge', input: `m0=${JSON.stringify(pair.m0)} m1=${JSON.stringify(pair.m1)}`, output: `${commitment.slice(0, 24)}…` });
          const response: WireValue = { commitment };
          return response;
        } catch (error) {
          return fail(error);
        } finally {
          pending -= 1;
        }
      },
      hash: async (raw: unknown) => {
        checkOpen();
        let input: Uint8Array;
        try {
          if (!(raw instanceof Uint8Array)) throw new TypeError('hash expects bytes.');
          if (raw.length > MAX_HASH_INPUT) throw new RangeError(`hash accepts at most ${MAX_HASH_INPUT} bytes.`);
          if (hashes >= HASH_LIMIT) throw new RangeError(`This game allows at most ${HASH_LIMIT} hash calls.`);
          hashes += 1;
          input = raw.slice();
        } catch (error) {
          return fail(error);
        }
        pending += 1;
        try {
          const digest = bytesToHex(await sha256(input));
          checkOpen();
          return digest;
        } catch (error) {
          return fail(error);
        } finally {
          pending -= 1;
        }
      },
    }),
    parseResult,
    finish: (answer: 0 | 1) => {
      const guess = parseResult(answer);
      if (pending !== 0) return fail(new Error('Await every oracle query before returning an answer.'));
      closed = true;
      if (hashes > 0) transcript.push({ method: 'hash', input: `${hashes} call${hashes === 1 ? '' : 's'}`, output: 'SHA-256 digests' });
      return {
        won: guess === bit,
        title: guess === bit ? 'Correct guess' : 'Incorrect guess',
        detail: `Your guess was ${guess}; the challenger committed to m${bit}.`,
        queries: transcript.map((q) => ({ ...q })),
        distinguishing: { bit, guess },
        record: { construction: mode, hashCalls: hashes },
      };
    },
    dispose: () => { closed = true; },
  };
}
