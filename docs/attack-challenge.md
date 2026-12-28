# Challenge: which message was committed?

Worksheet for instructors and students. The **Challenge** is the last exhibit
on the live page. It runs the student's Python in the shared Crypto Lab runner
(`crypto-lab-hidden-bit`, release `2026.12.10.1`, pinned at a reviewed commit)
with self-hosted Pyodide `314.0.8`. The same games are in a Python kit that
students can download from the page.

## The game

This is the hiding game, the commitment version of indistinguishability. The
program is a Python function, `adversary(oracle) -> int`.

1. The program calls `oracle.challenge({"m0": ..., "m1": ...})` once. It names
   two different messages, each 1 to 31 UTF-8 bytes. They must differ as bytes,
   not only as strings.
2. The challenger draws a fair bit b. It commits to both messages, each with its
   own fresh blinder, and returns only the commitment to m_b, as hex text in
   `{"commitment": ...}`.
3. The program may call `oracle.hash(data)` for the SHA-256 of up to 64 bytes,
   at most 512 times. This is the same public function anyone can run.
4. The program returns its guess, 0 or 1. `True` counts as 1 and `False` as 0.
   The game is won when the guess equals b.

The first error stops the batch: a malformed request, a second `challenge` call,
a 513th `hash` call, an answer other than 0 or 1, an exception that the program
does not catch, or a game that takes more than 4 seconds. A refused oracle call
stops it even when the program catches the error. A stopped game is counted as
an error, never as a loss.

| Exercise | Commitment | `--mode` in the kit |
|---|---|---|
| No blinder | SHA-256(m), as in the dictionary attack of Exhibit 3 | `unsalted` |
| One-byte blinder | SHA-256(r ‖ m), r one byte | `short-salt` |
| 32-byte blinder | SHA-256(r ‖ m), r 32 bytes, as in Exhibit 1 | `salted` |
| Pedersen (control) | r·G + m·H on P-256, r a uniform scalar; m encoded as 0x01 ‖ bytes | `pedersen` |

## Predictions, worked out before the code

The rate is the probability of a win in one game. A batch of games lands near
it, not exactly on it.

| Program | Exercise | Predicted success rate |
|---|---|---|
| Recompute (`recompute.py`): is C = SHA-256(m0)? | No blinder | 1 (only a SHA-256 collision could fail it) |
| Recompute | One-byte blinder | 1/2: it never matches, so it always answers 1 |
| Blinder search (`blinder_search.py`): is C = SHA-256(s ‖ m0) for some byte s? | One-byte blinder | 1 |
| Blinder search | 32-byte blinder | 1/2, for the same reason |
| Any program | Pedersen | 1/2: C is a uniform point in both worlds |

"It never matches" means that a match would need a SHA-256 collision. The
starter always answers 0, so it is right in half of the games on average.

The 32-byte blinder and Pedersen rows are both 1/2, but for different reasons.
The 32-byte row is about this one program. Hiding with a 32-byte blinder is
computational: the claim is that no program with a realistic amount of
computation does noticeably better, and this rests on an assumption about
SHA-256. Pedersen hiding is perfect: the two worlds have identical
distributions, so no program does better, however much it computes.

## The Python kit

The page offers `commit-gate-python-kit.zip`. It needs Python 3.9 or newer and
nothing else.

```sh
python3 run_game.py starters/adversary.py --mode unsalted
python3 run_game.py solutions/blinder_search.py --mode short-salt --trials 200
```

The kit has the page's starter and worked programs, the four games
(`oracle.py`), the scorer (`run_game.py`) and its own tests. As on the page, the
student's program runs in its own process and sees only `challenge` and `hash`.

## How the checker is tested

`src/hiding-challenge.test.ts` covers the following:

- **The commitment returned.** It is the lab's own `brokenCommitNoBlinding`,
  `commitHash` or `commitPedersen` of m_b with that world's blinder, for the
  bit drawn from one random byte.
- **The Pedersen encoding.** It is injective, even for a message with a leading
  NUL byte.
- **The rules.** There is one commitment per game. Malformed, empty, oversized
  and equal messages (equal as bytes) are refused with exact messages. Hash
  inputs must be bytes, and their size and the call count are capped. Failures
  are sticky: after a refused call, even the right guess is not scored. No
  answer is scored while a query is outstanding.
- **The randomness.** Each game draws one byte for b and a fresh blinder of the
  stated size for each world, from `crypto.getRandomValues`.
- **Both worlds.** They give identical representations and identical exact
  errors in every exercise.
- **The worked programs.** The same two programs, written in TypeScript, meet
  the predictions on seeded games. The 1/2 rows are checked to 4 standard
  deviations.

`src/student-challenge.test.ts` checks that each exercise plays its own
construction, shows the right Python program, and states its prediction.

`tests/python-kit.test.ts` checks that the kit plays the page's game. It makes
fixtures with the page's own game and compares them with the file in the kit.
It then runs the kit's own 27 tests, which compare the Python game with the same
fixtures: 32 commitments, 12 refused requests with their exact words, hashes and
intervals.

`e2e/student-challenge.spec.ts` runs the Python programs themselves in the
browser.

`npm run test:student-mutations` applies 25 mutations to the challenger and the
exercise list. Each must change the built page and must be caught by its named
owning assertion. The evidence is in
`docs/evidence/student-challenge-mutations.json` and in each CI run's artifact.
