import { mountStudentWorkspace, type StudentExercise } from 'crypto-lab-hidden-bit/experiments';
import 'crypto-lab-hidden-bit/experiments/style.css';
import { createHidingChallenge, type HidingMode } from './hiding-challenge';

/** Recompute SHA-256(m0) and compare: wins whenever there is no blinder. */
export const RECOMPUTE_ATTACK = `async function attack(oracle) {
  const bytes = (s) => Uint8Array.from(s, (ch) => ch.charCodeAt(0));   // ASCII only
  const { commitment } = await oracle.challenge({ m0: 'yes', m1: 'no' });
  const guess0 = await oracle.hash(bytes('yes'));
  return commitment === guess0 ? 0 : 1;
}`;

/** Try every one-byte salt in front of m0. */
export const SALT_SEARCH_ATTACK = `async function attack(oracle) {
  const bytes = (s) => Uint8Array.from(s, (ch) => ch.charCodeAt(0));   // ASCII only
  const { commitment } = await oracle.challenge({ m0: 'yes', m1: 'no' });
  for (let salt = 0; salt < 256; salt++) {
    if (await oracle.hash(Uint8Array.of(salt, ...bytes('yes'))) === commitment) return 0;
  }
  return 1;
}`;

const starter = `async function attack(oracle) {
  // await oracle.challenge({ m0, m1 }) → { commitment } (hex text) for one of
  // the two messages (each 1 to 31 UTF-8 bytes, and different). Once per game.
  // await oracle.hash(bytes) → SHA-256 of a Uint8Array of up to 64 bytes,
  // as hex text; at most 512 calls per game.
  // Text to bytes: new TextEncoder().encode('yes')
  // Return 0 if you think m0 was committed, 1 for m1.
  const { commitment } = await oracle.challenge({ m0: 'yes', m1: 'no' });
  return 0;   // TODO: replace with your own test
}`;

const apiHint = 'async function attack(oracle) → 0 or 1. await oracle.challenge({ m0, m1 }) → { commitment } (hex text), once per game; await oracle.hash(Uint8Array of up to 64 bytes) → SHA-256 as hex text, up to 512 times per game.';

function exercise(id: string, mode: HidingMode, label: string, description: string, worked: StudentExercise<0 | 1>['worked']): StudentExercise<0 | 1> {
  return {
    id, label, description, apiHint, starter, worked,
    inputHint: 'Each game: you name two different messages, m0 and m1. The challenger flips a fair coin b, commits to m0 (b = 0) or m1 (b = 1) with this exercise’s scheme, and shows you only the commitment.',
    metric: { kind: 'distinguishing' },
    createGame: () => createHidingChallenge(mode),
  };
}

export const hidingExercises: readonly StudentExercise<0 | 1>[] = [
  exercise('hide-unsalted', 'unsalted', 'No blinder: C = SHA-256(m)',
    'The commitment is the SHA-256 hash of the UTF-8 bytes of the message alone, with no blinder, as in the dictionary attack of Exhibit 3.',
    {
      source: RECOMPUTE_ATTACK,
      title: 'Recompute the commitment for m0',
      prediction: 'Success rate 1: the program wins every game. The commitment depends only on the message, so SHA-256("yes") either equals it or does not. The program could lose only if "yes" and "no" had the same SHA-256 hash (a collision).',
      explanation: 'Hiding needs a random value that the receiver does not know. Without one, anyone can commit to each possible message and compare. The 32-byte blinder exercise shows the fix.',
    }),
  exercise('hide-short-salt', 'short-salt', 'One-byte blinder: C = SHA-256(r ‖ m)',
    'The hash commitment of Exhibit 1, but the blinder r is one random byte instead of 32. The commitment is SHA-256 of r followed by the UTF-8 bytes of the message.',
    {
      source: SALT_SEARCH_ATTACK,
      title: 'Search all 256 blinders for m0',
      prediction: 'Success rate 1: when m0 was committed, one of the 256 candidates is the real blinder; when m1 was committed, none matches (that would need a SHA-256 collision). The recompute program, which tries no blinder, always answers 1 here, so it is right only when b = 1: 1/2 on average.',
      explanation: 'A blinder hides only if nobody can try all of its values. One byte has 2^8 = 256 values, so 256 hash calls try them all. 32 bytes have 2^256 values, far too many to try.',
    }),
  exercise('hide-salted', 'salted', '32-byte blinder: C = SHA-256(r ‖ m)',
    'The hash commitment exactly as Exhibit 1 builds it: SHA-256 of a fresh random 32-byte blinder r followed by the UTF-8 bytes of the message.',
    {
      source: SALT_SEARCH_ATTACK,
      title: 'The same search against a 32-byte blinder',
      prediction: 'Success rate 1/2 on average, so a batch lands near 50%, not exactly on it. No one-byte candidate can match a 32-byte blinder, so the program always answers 1, and b = 1 in half of the games.',
      explanation: 'This hiding is computational: no program with a realistic amount of computation is expected to do noticeably better than 1/2, and this rests on an assumption about SHA-256. Unlike Pedersen, nothing proves that the two worlds give exactly the same distribution. This is why the attacker toggle in Exhibit 3 treats the two differently.',
    }),
  exercise('hide-pedersen', 'pedersen', 'Control: Pedersen, C = r·G + m·H',
    'The Pedersen commitment of Exhibit 4 on the curve P-256, with a uniform random blinding scalar r. The message m is the number whose bytes are 0x01 followed by the UTF-8 bytes of the message. The commitment is the point C in hex: 04, then x, then y.',
    {
      source: RECOMPUTE_ATTACK,
      title: 'Any program against a perfectly hiding commitment',
      prediction: 'Success rate 1/2 on average, for every program. With r uniform, r·G is a uniform random point, so C is a uniform random point whichever message was committed: both worlds give exactly the same distribution.',
      explanation: 'This is the control. It holds even against unlimited computation, which is what the attacker toggle in Exhibit 3 shows. The price is that Pedersen binding is only computational.',
    }),
];

/** The shared table names its rows for a real-or-random game; here the two worlds are m0 and m1. */
export const WORLD_NAMES = { 0: 'Bit 0 · m0 committed', 1: 'Bit 1 · m1 committed' } as const;
function nameTheWorlds(panel: HTMLElement): void {
  for (const bit of [0, 1] as const) {
    const row = panel.querySelector(`#student-bit${bit}-total`)?.closest('tr')?.querySelector('th');
    if (row) row.textContent = WORLD_NAMES[bit];
  }
}

export function mountHidingChallenge(after: HTMLElement): void {
  const panel = document.createElement('section');
  panel.id = 'attack-challenge';
  panel.setAttribute('aria-label', 'Student Attack Challenge');
  after.after(panel);
  mountStudentWorkspace(panel, {
    exercises: hidingExercises,
    heading: 'Attack Challenge: tell which message was committed',
    kicker: 'WRITE, PREDICT, TEST',
    intro: 'Hiding means that a commitment does not show which message is inside it. You choose two messages, the challenger commits to one of them, and your JavaScript program says which one it was. The blinder is the random value r that the exhibits call the blinding factor. Predict how often your program is right, then see what each blinder changes.',
    rules: 'In each game the challenger flips a fair coin b and commits once: to m0 if b = 0, to m1 if b = 1. Your program returns 0 or 1. The success rate is the share of games in which your answer equals b; a program that only guesses gets 1/2 on average. The first error stops the batch: a malformed request, a second challenge call, a 513th hash call, an exception, or a game that takes more than 2 seconds.',
    classroom: {
      title: 'A classroom experiment',
      steps: [
        'Run the dictionary attack in Exhibit 3, then write the recompute program for the no-blinder exercise.',
        'Predict its success rate on each exercise before you run a batch.',
        'Run the blinder search on the one-byte blinder, then on the 32-byte blinder. Explain the difference: which blinder can you try in full?',
        'Run any program on Pedersen and explain why no program, however clever, can do better than 1/2 on average.',
      ],
      handIn: 'Hand in your programs, your predictions, the exported JSON of each batch (it holds the batch history and the Wilson interval), and a paragraph on computational versus perfect hiding.',
      link: { href: 'https://github.com/systemslibrarian/crypto-lab-commit-gate/blob/main/docs/attack-challenge.md', label: 'Instructor and student worksheet' },
    },
    defaultTrials: 50,
    maxTrials: 500,
    // No exportFilename: each exercise exports under its own name (hide-salted-experiment.json, ...).
    onMount: nameTheWorlds,
  });
}
