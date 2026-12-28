import { mountStudentWorkspace, type StudentExercise } from 'crypto-lab-hidden-bit/experiments';
import 'crypto-lab-hidden-bit/experiments/style.css';
import searchPython from '../python/solutions/blinder_search.py?raw';
import recomputePython from '../python/solutions/recompute.py?raw';
import starterPython from '../python/starters/adversary.py?raw';
import { createHidingChallenge, type HidingMode } from './hiding-challenge';

/** The page shows the very files that the take-home kit holds, so the two cannot differ. */
export const PYTHON_STARTER: string = starterPython;
/** Recompute SHA-256(m0) and compare: wins whenever there is no blinder. */
export const PYTHON_RECOMPUTE: string = recomputePython;
/** Try every one-byte blinder in front of m0. */
export const PYTHON_SEARCH: string = searchPython;

export const PYTHON_API_HINT =
  'def adversary(oracle) -> int must return 0 (m0 was committed) or 1 (m1 was committed). oracle.challenge({"m0": "yes", "m1": "no"}) returns {"commitment": hex text}, once in each game. The two messages must differ, and each must be 1 to 31 bytes long in UTF-8. oracle.hash(data) returns the SHA-256 of up to 64 bytes as hex text, at most 512 times in each game.';

/** This game's line for the shared "Python quick reference" (that one shows an encrypt oracle). */
export const QUICK_REFERENCE_LINE =
  'In this game, <code>game = oracle.challenge({"m0": "yes", "m1": "no"})</code> returns a dict, and <code>game["commitment"]</code> is hex text. <code>oracle.hash(data)</code> takes bytes and returns hex text, so you can compare the two with <code>==</code>. <code>"yes".encode()</code> turns text into bytes, <code>bytes([7])</code> is one byte, and <code>a + b</code> joins bytes.';

/** The shared type asks for JavaScript too. This page offers Python only and never shows this. */
const JAVASCRIPT_PLACEHOLDER = `async function attack(oracle) {
  await oracle.challenge({ m0: 'yes', m1: 'no' });
  return 0;
}`;

interface ExerciseText {
  readonly id: string;
  readonly mode: HidingMode;
  readonly label: string;
  readonly description: string;
  readonly construction: string;
  readonly question: string;
  readonly workedTitle: string;
  readonly python: string;
  readonly prediction: string;
  readonly explanation: string;
}

function exercise(text: ExerciseText): StudentExercise<0 | 1> {
  return {
    id: text.id,
    label: text.label,
    description: text.description,
    apiHint: PYTHON_API_HINT,
    inputHint: 'Each game: you name two different messages, m0 and m1. The challenger flips a fair coin b, commits to m0 (b = 0) or m1 (b = 1) with this exercise’s scheme, and shows you only the commitment.',
    metric: {
      kind: 'distinguishing',
      explanation: 'Success rate is the share of games in which your guess was right. Signed advantage is 2 × success rate − 1: 0 means no better than a coin flip, and 1 means always right. The 95% interval shows how far the result of a batch can move by chance.',
    },
    card: {
      construction: text.construction,
      game: 'You name m0 and m1 and see one commitment. Return 0 if you think it is a commitment to m0, or 1 for m1.',
      budget: 'One challenge call and at most 512 hash calls in each game. Each hash call takes up to 64 bytes.',
      predict: text.question,
    },
    starter: JAVASCRIPT_PLACEHOLDER,
    python: { starter: PYTHON_STARTER, apiHint: PYTHON_API_HINT },
    worked: {
      source: JAVASCRIPT_PLACEHOLDER,
      pythonSource: text.python,
      title: text.workedTitle,
      prediction: text.prediction,
      explanation: text.explanation,
    },
    createGame: () => createHidingChallenge(text.mode),
  };
}

export const hidingExercises: readonly StudentExercise<0 | 1>[] = [
  exercise({
    id: 'hide-unsalted',
    mode: 'unsalted',
    label: 'No blinder: C = SHA-256(m)',
    description: 'The commitment is the SHA-256 hash of the UTF-8 bytes of the message alone, with no blinder, as in the dictionary attack of Exhibit 3.',
    construction: 'C = SHA-256(m). Nothing random goes in.',
    question: 'The commitment depends only on the message. What can you compute yourself, and how often will you be right?',
    workedTitle: 'Recompute the commitment for m0',
    python: PYTHON_RECOMPUTE,
    prediction: 'Success rate 1: the program wins every game. The commitment depends only on the message, so SHA-256("yes") either equals it or does not. The program could lose only if "yes" and "no" had the same SHA-256 hash (a collision).',
    explanation: 'Hiding needs a random value that the receiver does not know. Without one, anyone can commit to each possible message and compare. The 32-byte blinder exercise shows the fix.',
  }),
  exercise({
    id: 'hide-short-salt',
    mode: 'short-salt',
    label: 'One-byte blinder: C = SHA-256(r ‖ m)',
    description: 'The hash commitment of Exhibit 1, but the blinder r is one random byte instead of 32. The commitment is SHA-256 of r followed by the UTF-8 bytes of the message.',
    construction: 'C = SHA-256(r ‖ m). The blinder r is one fresh random byte.',
    question: 'How many different blinders are there? Can you try them all with 512 hash calls?',
    workedTitle: 'Search all 256 blinders for m0',
    python: PYTHON_SEARCH,
    prediction: 'Success rate 1: when m0 was committed, one of the 256 candidates is the real blinder; when m1 was committed, none matches (that would need a SHA-256 collision). The recompute program, which tries no blinder, always answers 1 here, so it is right only when b = 1: 1/2 on average.',
    explanation: 'A blinder hides only if nobody can try all of its values. One byte has 2^8 = 256 values, so 256 hash calls try them all. 32 bytes have 2^256 values, far too many to try.',
  }),
  exercise({
    id: 'hide-salted',
    mode: 'salted',
    label: '32-byte blinder: C = SHA-256(r ‖ m)',
    description: 'The hash commitment exactly as Exhibit 1 builds it: SHA-256 of a fresh random 32-byte blinder r followed by the UTF-8 bytes of the message.',
    construction: 'C = SHA-256(r ‖ m). The blinder r is 32 fresh random bytes.',
    question: 'Run the same search here. What does the program answer in every game, and how often is that right?',
    workedTitle: 'The same search against a 32-byte blinder',
    python: PYTHON_SEARCH,
    prediction: 'Success rate 1/2 on average, so a batch lands near 50%, not exactly on it. No one-byte candidate is expected to match a 32-byte blinder (that would need a SHA-256 collision), so the program always answers 1, and b = 1 in half of the games on average.',
    explanation: 'This hiding is computational: no program with a realistic amount of computation is expected to do noticeably better than 1/2, and this rests on an assumption about SHA-256. Unlike Pedersen, nothing proves that the two worlds give exactly the same distribution. This is why the attacker toggle in Exhibit 3 treats the two differently.',
  }),
  exercise({
    id: 'hide-pedersen',
    mode: 'pedersen',
    label: 'Control: Pedersen, C = r·G + m·H',
    description: 'The Pedersen commitment of Exhibit 4 on the curve P-256, with a uniform random blinding scalar r. The message m is the number whose bytes are 0x01 followed by the UTF-8 bytes of the message. The commitment is the point C in hex: 04, then x, then y.',
    construction: 'C = r·G + m·H on P-256. The blinder r is a fresh uniform random number.',
    question: 'Can any program do better than a coin flip here, even with unlimited computation? Why, or why not?',
    workedTitle: 'Any program against a perfectly hiding commitment',
    python: PYTHON_RECOMPUTE,
    prediction: 'Success rate 1/2 on average, for every program. With r uniform, r·G is a uniform random point, so C is a uniform random point whichever message was committed: both worlds give exactly the same distribution.',
    explanation: 'This is the control. It holds even against unlimited computation, which is what the attacker toggle in Exhibit 3 shows. The price is that Pedersen binding is only computational.',
  }),
];

/** The shared table calls its rows "Bit 0" and "Bit 1"; here the bit says which message was committed. */
export const WORLD_NAMES = { 0: 'Bit 0 · m0 committed', 1: 'Bit 1 · m1 committed' } as const;
function fitThisGame(panel: HTMLElement): void {
  for (const bit of [0, 1] as const) {
    const row = panel.querySelector(`#student-bit${bit}-total`)?.closest('tr')?.querySelector('th');
    if (row) row.textContent = WORLD_NAMES[bit];
  }
  for (const item of panel.querySelectorAll('#student-python-reference li')) {
    if ((item.textContent ?? '').includes('oracle.encrypt(m)')) item.innerHTML = QUICK_REFERENCE_LINE;
  }
}

/** Mounted beside #app, because the page draws #app again after every action. */
export function mountHidingChallenge(after: HTMLElement): void {
  const panel = document.createElement('section');
  panel.id = 'challenge';
  panel.setAttribute('aria-label', 'Challenge');
  after.after(panel);
  mountStudentWorkspace(panel, {
    exercises: hidingExercises,
    kind: 'Distinguish',
    level: 'Advanced',
    heading: 'Challenge',
    kicker: 'STUDENT-WRITTEN PYTHON',
    goal: 'Write a Python program that tells which of two messages was committed, and measure how each blinder changes its success rate.',
    intro: 'Hiding means that a commitment does not show which message is inside it. You choose two messages, the challenger commits to one of them, and your program says which one it was. The blinder is the random value r that the exhibits call the blinding factor. Predict how often your program is right, then see what each blinder changes.',
    rules: 'In each game the challenger flips a fair coin b and commits once: to m0 if b = 0, to m1 if b = 1. Your program returns 0 or 1, and it wins when its answer equals b. A program that only guesses wins 1/2 of the games on average. The first error stops the batch: a malformed request, a second challenge call, a 513th hash call, an answer other than 0 or 1, an exception that your program does not catch, or a game that takes more than 4 seconds. A refused oracle call stops it even when your program catches the error.',
    worlds: [
      { label: 'b = 0', title: 'm0 is committed', description: 'The commitment you see hides your first message, m0. The right answer is 0.' },
      { label: 'b = 1', title: 'm1 is committed', description: 'The commitment you see hides your second message, m1. The right answer is 1.' },
    ],
    worldsLabel: 'The two worlds of this game',
    runtimeHint: 'Python runs inside your browser, in a separate worker that cannot see the coin or the blinder. Every game starts your program again with a fresh coin and a fresh blinder. A game that takes more than 4 seconds stops the run, and the next Run starts Python again.',
    traceHint: 'After your program has answered, you see your two messages, the start of the commitment, how many hashes you asked for, and which message was committed.',
    languages: ['python'],
    classroom: {
      title: 'A classroom experiment',
      steps: [
        'Run the dictionary attack in Exhibit 3, then write the recompute program for the no-blinder exercise.',
        'Predict its success rate on each exercise before you run a batch.',
        'Run the blinder search on the one-byte blinder, then on the 32-byte blinder. Explain the difference: which blinder can you try in full?',
        'Run any program on Pedersen and explain why no program, however clever, can do better than 1/2 on average.',
      ],
      handIn: 'Hand in your Python programs, your predictions, the exported JSON of each batch (it holds the batch history and the Wilson interval), and a paragraph on computational versus perfect hiding.',
      link: { href: 'https://github.com/systemslibrarian/crypto-lab-commit-gate/blob/main/docs/attack-challenge.md', label: 'Instructor and student worksheet' },
    },
    defaultTrials: 50,
    maxTrials: 500,
    pythonKit: { href: 'commit-gate-python-kit.zip', label: 'Download the Python kit' },
    // No exportFilename: each exercise exports under its own name (hide-salted-experiment.json, ...).
    onMount: fitThisGame,
  });
}
