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
  // await oracle.challenge({ m0, m1 }) → { commitment } for one of the two
  // messages (each 1 to 31 UTF-8 bytes, and different).
  // await oracle.hash(bytes) → SHA-256 of up to 64 bytes, as hex; at most 512 calls.
  // Return 0 if you think m0 was committed, 1 for m1.
  const { commitment } = await oracle.challenge({ m0: 'yes', m1: 'no' });
  return 0;   // replace with your own test
}`;

const apiHint = 'async function attack(oracle) → 0 or 1. await oracle.challenge({ m0, m1 }) → { commitment } (hex), once; await oracle.hash(Uint8Array) → SHA-256 hex, up to 512 times.';

function exercise(id: string, mode: HidingMode, label: string, description: string, worked: StudentExercise<0 | 1>['worked']): StudentExercise<0 | 1> {
  return {
    id, label, description, apiHint, starter, worked,
    inputHint: 'Each game: you name two different messages; the challenger flips a fair coin, commits to one of them with this exercise’s scheme, and shows you only the commitment.',
    metric: { kind: 'distinguishing' },
    createGame: () => createHidingChallenge(mode),
  };
}

export const hidingExercises: readonly StudentExercise<0 | 1>[] = [
  exercise('hide-unsalted', 'unsalted', 'No blinder: C = SHA-256(m)',
    'The commitment is the hash of the message alone, as in the dictionary-attack exhibit above.',
    {
      source: RECOMPUTE_ATTACK,
      title: 'Recompute the commitment for m0',
      prediction: 'Success 1. The commitment is a deterministic function of the message, so SHA-256("yes") either equals it or does not. It could fail only on a SHA-256 collision between "yes" and "no".',
      explanation: 'Hiding needs randomness the receiver does not know. With none, anyone can commit to each candidate themselves and compare.',
    }),
  exercise('hide-short-salt', 'short-salt', 'A blinder too short: C = SHA-256(r ‖ m), r one byte',
    'The hash commitment from the commit/open exhibit, but with a one-byte blinder instead of 32 bytes.',
    {
      source: SALT_SEARCH_ATTACK,
      title: 'Search all 256 blinders for m0',
      prediction: 'Success 1: one of the 256 candidates is the real blinder when m0 was committed, and none matches when m1 was (that would need a SHA-256 collision). The recompute program, which tries no blinder at all, scores exactly 1/2 here.',
      explanation: 'A blinder only hides if it cannot be enumerated. 2^8 candidates take 256 hash calls; 2^256 cannot be searched at all.',
    }),
  exercise('hide-salted', 'salted', 'Salted hash: C = SHA-256(r ‖ m), r 32 bytes',
    'The hash commitment exactly as the commit/open exhibit builds it, with a fresh 32-byte blinder.',
    {
      source: SALT_SEARCH_ATTACK,
      title: 'The same search against a 32-byte blinder',
      prediction: 'Success exactly 1/2. No one-byte candidate can match a 32-byte blinder, so the program always answers 1, and b = 1 half the time.',
      explanation: 'This hiding is computational: the claim is that no efficient program does better than 1/2, and it rests on SHA-256. Unlike Pedersen, nothing proves the two worlds give identical distributions, which is why the attacker toggle above treats the two differently.',
    }),
  exercise('hide-pedersen', 'pedersen', 'Control: Pedersen, C = r·G + m·H on P-256',
    'The Pedersen commitment from the exhibits above, with a uniform blinding scalar r. The message is encoded as the scalar 0x01 ‖ UTF-8 bytes.',
    {
      source: RECOMPUTE_ATTACK,
      title: 'Any program against a perfectly hiding commitment',
      prediction: 'Success exactly 1/2, for every program. With r uniform, r·G is a uniform point, so C is a uniform point whichever message was committed: the two worlds give identical distributions.',
      explanation: 'This is the control, and it holds even against unlimited computation, which is the attacker toggle’s point above. The price is that Pedersen binding is only computational.',
    }),
];

export function mountHidingChallenge(after: HTMLElement): void {
  const panel = document.createElement('section');
  panel.id = 'attack-challenge';
  panel.setAttribute('aria-label', 'Student Attack Challenge');
  after.after(panel);
  mountStudentWorkspace(panel, {
    exercises: hidingExercises,
    heading: 'Attack Challenge: tell which message was committed',
    kicker: 'WRITE, PREDICT, TEST',
    intro: 'Write your own attack on hiding in JavaScript. You choose two messages; the challenger commits to one of them. Predict how often your program names the right one, then see what each blinder changes.',
    rules: 'Each game flips a fair coin and commits once. Your program returns 0 or 1. The score is the distinguishing success rate; 1/2 is a coin flip. A malformed request, a 513th hash call, an exception or a timeout aborts the batch.',
    classroom: {
      title: 'A classroom experiment',
      steps: [
        'Run the dictionary attack in the exhibit above, then write the recompute program.',
        'Predict its success on each exercise before running a batch.',
        'Run the salt search on the one-byte blinder, then on the 32-byte blinder. Explain the difference in terms of what can be enumerated.',
        'Run any program on Pedersen and explain why no program, however clever, can do better than 1/2.',
      ],
      handIn: 'Submit your programs, predictions, exported JSON, batch history and Wilson intervals, and a paragraph on computational versus perfect hiding.',
      link: { href: 'https://github.com/systemslibrarian/crypto-lab-commit-gate/blob/main/docs/attack-challenge.md', label: 'Instructor and student worksheet' },
    },
    defaultTrials: 50,
    maxTrials: 500,
    exportFilename: 'commit-gate-hiding-experiment.json',
  });
}
