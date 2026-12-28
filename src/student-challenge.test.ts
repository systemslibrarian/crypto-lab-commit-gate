import { describe, expect, it } from 'vitest';
import starterFile from '../python/starters/adversary.py?raw';
import searchFile from '../python/solutions/blinder_search.py?raw';
import recomputeFile from '../python/solutions/recompute.py?raw';
import { HASH_LIMIT, MAX_HASH_INPUT, MAX_MESSAGE_BYTES } from './hiding-challenge';
import { hidingExercises, PYTHON_API_HINT, QUICK_REFERENCE_LINE } from './student-challenge';

const worked = hidingExercises.map((exercise) => {
  if (!exercise.worked) throw new Error(`${exercise.id} has no worked program.`);
  return { id: exercise.id, ...exercise.worked };
});

describe('the Python Challenge panel', () => {
  it('each exercise plays its own construction', async () => {
    const played: Record<string, unknown> = {};
    for (const exercise of hidingExercises) {
      const game = await exercise.createGame();
      const { record } = await game.finish(0);
      played[exercise.id] = (record as Record<string, unknown>).construction;
    }
    expect(played).toEqual({ 'hide-unsalted': 'unsalted', 'hide-short-salt': 'short-salt', 'hide-salted': 'salted', 'hide-pedersen': 'pedersen' });
  });

  it('each exercise shows the kit’s starter and its own worked program', () => {
    expect(hidingExercises.map((exercise) => exercise.python?.starter)).toEqual(Array(4).fill(starterFile));
    expect(Object.fromEntries(worked.map(({ id, pythonSource }) => [id, pythonSource]))).toEqual({
      'hide-unsalted': recomputeFile, 'hide-short-salt': searchFile, 'hide-salted': searchFile, 'hide-pedersen': recomputeFile,
    });
    for (const source of [starterFile, searchFile, recomputeFile]) expect(source).toMatch(/^def adversary\(oracle\) -> int:\n/);
  });

  it('states each prediction, and claims a proof only for Pedersen', () => {
    const [unsalted, shortSalt, salted, pedersen] = worked;
    expect(unsalted.prediction).toMatch(/^Success rate 1: the program wins every game\./);
    expect(shortSalt.prediction).toMatch(/^Success rate 1: when m0 was committed, one of the 256 candidates is the real blinder/);
    expect(salted.prediction).toMatch(/^Success rate 1\/2 on average, so a batch lands near 50%, not exactly on it\./);
    // For the 32-byte blinder, hiding is computational and rests on an assumption about SHA-256.
    expect(salted.explanation).toContain('This hiding is computational');
    expect(salted.explanation).toContain('rests on an assumption about SHA-256');
    expect(salted.explanation).toContain('nothing proves that the two worlds give exactly the same distribution');
    expect(`${salted.prediction} ${salted.explanation}`).not.toMatch(/exactly (one half|1\/2)|every program/i);
    expect(pedersen.prediction).toMatch(/^Success rate 1\/2 on average, for every program\. With r uniform/);
    expect(pedersen.explanation).toContain('Pedersen binding is only computational');
  });

  it('states the limits that the game applies', () => {
    expect(PYTHON_API_HINT).toContain(`1 to ${MAX_MESSAGE_BYTES} bytes`);
    expect(PYTHON_API_HINT).toContain(`up to ${MAX_HASH_INPUT} bytes`);
    expect(PYTHON_API_HINT).toContain(`at most ${HASH_LIMIT} times`);
    for (const { card } of hidingExercises) {
      expect(card?.budget).toBe(`One challenge call and at most ${HASH_LIMIT} hash calls in each game. Each hash call takes up to ${MAX_HASH_INPUT} bytes.`);
    }
  });

  it('shows Python only', () => {
    const shown = [
      ...hidingExercises.flatMap(({ label, description, inputHint, metric, card, python }) => [label, description, inputHint, metric.explanation, ...Object.values(card ?? {}), python?.apiHint]),
      ...worked.flatMap(({ title, prediction, explanation }) => [title, prediction, explanation]),
    ];
    for (const text of [...shown, QUICK_REFERENCE_LINE]) expect(text).not.toMatch(/JavaScript|await|async|Uint8Array|=>/);
  });
});
