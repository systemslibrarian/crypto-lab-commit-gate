import { describe, expect, it } from 'vitest';
import { brokenCommitNoBlinding, bytesToHex, commitHash } from './hashcommit';
import { commitPedersen } from './pedersen';
import { createHidingChallenge, HASH_LIMIT, MODES, messageScalar, pointEncoding, type HidingMode, type HidingPlatform } from './hiding-challenge';

/**
 * The two worked Python programs, line by line in TypeScript, so that this file can measure them
 * against the page's own game. python/solutions/ holds the Python; the kit's tests and the browser
 * tests run that Python itself.
 */
type Oracles = Awaited<ReturnType<typeof createHidingChallenge>>['oracles'];
type Program = (oracle: Oracles) => Promise<0 | 1>;
const recompute: Program = async (oracle) => {
  const { commitment } = await oracle.challenge({ m0: 'yes', m1: 'no' }) as { commitment: string };
  return commitment === await oracle.hash(enc('yes')) ? 0 : 1;
};
const blinderSearch: Program = async (oracle) => {
  const { commitment } = await oracle.challenge({ m0: 'yes', m1: 'no' }) as { commitment: string };
  for (let number = 0; number < 256; number++) {
    if (await oracle.hash(Uint8Array.of(number, ...enc('yes'))) === commitment) return 0;
  }
  return 1;
};

function seeded(seed: number): HidingPlatform {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) & 0xff;
  };
  return { randomBytes: (n) => Uint8Array.from({ length: n }, next) };
}

/** Replays fixed bytes: first the bit byte, then each world's blinder. */
function scripted(...chunks: number[][]): HidingPlatform {
  return { randomBytes: (n) => { const c = chunks.shift(); if (!c || c.length !== n) throw new Error(`script wanted ${n}`); return Uint8Array.from(c); } };
}

const enc = (s: string) => new TextEncoder().encode(s);

async function play(mode: HidingMode, program: Program, seed: number): Promise<boolean> {
  const game = await createHidingChallenge(mode, seeded(seed));
  return (await game.finish(game.parseResult(await program(game.oracles)))).won;
}
async function wins(mode: HidingMode, program: Program, games: number, seed0: number): Promise<number> {
  let w = 0;
  for (let i = 0; i < games; i++) if (await play(mode, program, seed0 + i)) w++;
  return w;
}
const S32 = (v: number) => new Array(32).fill(v);

describe('hiding challenger', () => {
  it('commits to m_b with the exhibit’s own constructions, for the bit drawn from one random byte', async () => {
    for (const bitByte of [0x02, 0x03]) {
      const bit = bitByte & 1;
      const unsalted = await createHidingChallenge('unsalted', scripted([bitByte], S32(1), S32(2)));
      const u = await unsalted.oracles.challenge({ m0: 'yes', m1: 'no' }) as { commitment: string };
      expect(u.commitment).toBe(bytesToHex(await brokenCommitNoBlinding(bit ? 'no' : 'yes')));
      const salted = await createHidingChallenge('salted', scripted([bitByte], S32(1), S32(2)));
      const s = await salted.oracles.challenge({ m0: 'yes', m1: 'no' }) as { commitment: string };
      expect(s.commitment).toBe(bytesToHex(await commitHash(bit ? 'no' : 'yes', Uint8Array.from(S32(bit ? 2 : 1)))));
      const short = await createHidingChallenge('short-salt', scripted([bitByte], [7], [9]));
      const t = await short.oracles.challenge({ m0: 'yes', m1: 'no' }) as { commitment: string };
      expect(t.commitment).toBe(bytesToHex(await commitHash(bit ? 'no' : 'yes', Uint8Array.of(bit ? 9 : 7))));
      const ped = await createHidingChallenge('pedersen', scripted([bitByte], S32(1), S32(2), S32(3), S32(4)));
      const p = await ped.oracles.challenge({ m0: 'yes', m1: 'no' }) as { commitment: string };
      const r = BigInt('0x' + (bit ? '04' : '03').repeat(32));
      expect(p.commitment).toBe(pointEncoding((await commitPedersen(messageScalar(enc(bit ? 'no' : 'yes')), r)).commitment));
      expect((await unsalted.finish(bit as 0 | 1)).won).toBe(true);
    }
  });

  it('encodes Pedersen messages injectively, even with a leading NUL', () => {
    expect(messageScalar(enc('a'))).not.toBe(messageScalar(enc('\0a')));
    expect(messageScalar(new Uint8Array(31).fill(0xff)) < 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n).toBe(true);
  });

  it('commits once, and the failure is fatal', async () => {
    const game = await createHidingChallenge('salted', seeded(1));
    await game.oracles.challenge({ m0: 'a', m1: 'b' });
    await expect(game.oracles.challenge({ m0: 'a', m1: 'b' })).rejects.toThrow('This game commits once.');
    await expect(game.oracles.hash(new Uint8Array([1]))).rejects.toThrow('This game commits once.');
  });

  it('a caught oracle error still ends the game: even the right guess is not scored', async () => {
    for (const bit of [0, 1] as const) {
      const game = await createHidingChallenge('unsalted', scripted([bit], S32(1), S32(2)));
      await game.oracles.challenge({ m0: 'a', m1: 'b' });
      await game.oracles.hash(new Uint8Array(65)).catch(() => undefined);
      expect(() => game.parseResult(bit)).toThrow('hash accepts at most 64 bytes.');
      expect(() => game.finish(bit)).toThrow('hash accepts at most 64 bytes.');
    }
  });

  it('refuses malformed message pairs with exact messages', async () => {
    const cases: [unknown, string][] = [
      [null, 'challenge expects one dict: {"m0": ..., "m1": ...}.'],
      [['a', 'b'], 'challenge expects one dict: {"m0": ..., "m1": ...}.'],
      [{ m0: 'a', m1: 2 }, 'm0 and m1 must be strings.'],
      [{ m0: '', m1: 'b' }, 'Each message must be 1 to 31 UTF-8 bytes.'],
      [{ m0: 'a', m1: 'b'.repeat(32) }, 'Each message must be 1 to 31 UTF-8 bytes.'],
      [{ m0: 'é'.repeat(16), m1: 'b' }, 'Each message must be 1 to 31 UTF-8 bytes.'],
      [{ m0: 'same', m1: 'same' }, 'm0 and m1 must differ.'],
      // Two different strings, the same committed bytes: both lone surrogates encode to EF BF BD.
      [{ m0: '\uD800', m1: '\uDC00' }, 'm0 and m1 must differ.'],
    ];
    for (const [raw, message] of cases) {
      const game = await createHidingChallenge('unsalted', seeded(2));
      await expect(game.oracles.challenge(raw)).rejects.toThrow(message);
    }
  });

  it('hashes up to 64 bytes and allows at most 512 hash calls', async () => {
    const game = await createHidingChallenge('short-salt', seeded(3));
    expect(await game.oracles.hash(enc('yes'))).toBe(bytesToHex(await brokenCommitNoBlinding('yes')));
    await expect(game.oracles.hash(new Uint8Array(65))).rejects.toThrow('hash accepts at most 64 bytes.');
    const g2 = await createHidingChallenge('short-salt', seeded(4));
    for (let i = 0; i < HASH_LIMIT; i++) await g2.oracles.hash(Uint8Array.of(i & 0xff));
    await expect(g2.oracles.hash(new Uint8Array(1))).rejects.toThrow(`This game allows at most ${HASH_LIMIT} hash calls.`);
    const g3 = await createHidingChallenge('short-salt', seeded(8));
    await expect(g3.oracles.hash([121, 101, 115])).rejects.toThrow('hash expects bytes.');
  });

  it('draws one byte for the bit and a fresh blinder of the stated size for each world', async () => {
    // unsalted draws two blinders that it never uses, so every exercise consumes randomness the same way.
    const sizes: Record<HidingMode, number[]> = { unsalted: [1, 32, 32], 'short-salt': [1, 1, 1], salted: [1, 32, 32], pedersen: [1, 32, 32, 32, 32] };
    for (const mode of MODES) {
      const asked: number[] = [];
      await createHidingChallenge(mode, { randomBytes: (n) => { asked.push(n); return Uint8Array.from({ length: n }, (_, i) => i + 1); } });
      expect(asked, mode).toEqual(sizes[mode]);
    }
  });

  it('draws every game from crypto randomness when no platform is injected', async () => {
    const challenge = async (mode: HidingMode) => {
      const game = await createHidingChallenge(mode);
      return ((await game.oracles.challenge({ m0: 'yes', m1: 'no' })) as { commitment: string }).commitment;
    };
    const unsalted = new Set<string>();
    for (let i = 0; i < 64; i++) unsalted.add(await challenge('unsalted'));
    // Both worlds occur: one world in all 64 games has probability 2^-63.
    expect(unsalted.size).toBe(2);
    const salted = new Set<string>();
    for (let i = 0; i < 16; i++) salted.add(await challenge('salted'));
    // A fresh 32-byte blinder in every game: no two commitments repeat.
    expect(salted.size).toBe(16);
  });

  it('rejects a result while a query is outstanding, closes after finish, and accepts only 0 or 1', async () => {
    const game = await createHidingChallenge('pedersen', seeded(5));
    const inflight = game.oracles.challenge({ m0: 'a', m1: 'b' });
    expect(() => game.finish(0)).toThrow('Await every oracle query before returning an answer.');
    await expect(inflight).rejects.toThrow('Await every oracle query before returning an answer.');
    const g2 = await createHidingChallenge('salted', seeded(6));
    g2.finish(1);
    await expect(g2.oracles.hash(new Uint8Array(1))).rejects.toThrow('This game is already closed.');
    for (const bad of [2, '0', true, null]) {
      const g = await createHidingChallenge('salted', seeded(7));
      expect(() => g.parseResult(bad)).toThrow('Return exactly 0 (m0 was committed) or 1 (m1 was committed).');
    }
  });

  it('both worlds give identical representations and identical exact errors', async () => {
    for (const mode of ['unsalted', 'short-salt', 'salted', 'pedersen'] as const) {
      const shapes = new Set<string>();
      const errors = new Set<string>();
      for (const bitByte of [0x00, 0x01]) {
        const blinders = mode === 'short-salt' ? [[5], [6]] : mode === 'pedersen' ? [S32(1), S32(2), S32(3), S32(4)] : [S32(1), S32(2)];
        const game = await createHidingChallenge(mode, scripted([bitByte], ...blinders));
        const out = await game.oracles.challenge({ m0: 'yes', m1: 'no' }) as Record<string, string>;
        shapes.add(JSON.stringify([Object.keys(out), out.commitment.length, /^[0-9a-f]+$/.test(out.commitment)]));
        const bad = await createHidingChallenge(mode, scripted([bitByte], ...blinders.map((b) => [...b])));
        errors.add(await bad.oracles.challenge({ m0: 'x', m1: 'x' }).catch((e: Error) => `${e.name}: ${e.message}`) as string);
      }
      expect(shapes.size, mode).toBe(1);
      expect(errors.size, mode).toBe(1);
    }
  });
});

describe('worked programs', () => {
  it('recompute wins every game against an unsalted commitment', async () => {
    expect(await wins('unsalted', recompute, 20, 100)).toBe(20);
  });
  it('salt search wins every game against a one-byte blinder', async () => {
    expect(await wins('short-salt', blinderSearch, 20, 200)).toBe(20);
  });
  // 1/2 over 200 games: sd ≈ 7.1, so a 4-sd band is 72..128.
  it('recompute falls to 1/2 against a one-byte blinder', async () => {
    const w = await wins('short-salt', recompute, 200, 300);
    expect(w).toBeGreaterThanOrEqual(72); expect(w).toBeLessThanOrEqual(128);
  });
  it('salt search falls to 1/2 against a 32-byte blinder', async () => {
    const w = await wins('salted', blinderSearch, 200, 400);
    expect(w).toBeGreaterThanOrEqual(72); expect(w).toBeLessThanOrEqual(128);
  });
  it('recompute falls to 1/2 against Pedersen', async () => {
    const w = await wins('pedersen', recompute, 100, 500);
    // 100 games: sd = 5, 4-sd band 30..70.
    expect(w).toBeGreaterThanOrEqual(30); expect(w).toBeLessThanOrEqual(70);
  });
});
