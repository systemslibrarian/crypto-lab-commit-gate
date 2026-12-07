# Attack Challenge: which message was committed?

Worksheet for instructors and students. The challenge is the **Attack Challenge**
section at the end of the live page. It runs in the shared Crypto Lab student
runner (`crypto-lab-hidden-bit`), pinned at a reviewed commit.

## The game

This is the hiding game, the commitment version of indistinguishability.

1. The program names two different messages, m0 and m1, each 1 to 31 UTF-8
   bytes.
2. The challenger draws a fair bit b. It commits to both messages, each with its
   own fresh blinder, and returns only the commitment to m_b.
3. The program may call `hash(bytes)` for SHA-256 of up to 64 bytes, at most
   512 times. This is the same public function anyone can run.
4. The program guesses b.

| Exercise | Commitment |
|---|---|
| No blinder | SHA-256(m), as in the dictionary-attack exhibit |
| Short blinder | SHA-256(r ‖ m), r one byte |
| Salted | SHA-256(r ‖ m), r 32 bytes, as in the commit/open exhibit |
| Pedersen (control) | r·G + m·H on P-256, r a uniform scalar; m encoded as 0x01 ‖ bytes |

## Predictions, worked out before the code

| Program | Exercise | Predicted success |
|---|---|---|
| Recompute: is C = SHA-256(m0)? | No blinder | 1 (only a SHA-256 collision could fail it) |
| Recompute | Short blinder | exactly 1/2: it never matches, so always answers 1 |
| Salt search: is C = SHA-256(s ‖ m0) for some byte s? | Short blinder | 1 |
| Salt search | Salted | exactly 1/2, for the same reason |
| Any program | Pedersen | exactly 1/2: C is a uniform point in both worlds |

The salted and Pedersen rows are both 1/2, but for different reasons. Salted
hiding is computational: the claim is that no efficient program does better.
Pedersen hiding is perfect: the two worlds have identical distributions, so no
program does better, however much it computes.

## How the checker is tested

`src/hiding-challenge.test.ts` covers the following:

- **The commitment returned.** It is the lab's own `brokenCommitNoBlinding`,
  `commitHash` or `commitPedersen` of m_b with that world's blinder, for the
  bit drawn from one random byte.
- **The Pedersen encoding.** It is injective, even for a message with a leading
  NUL byte.
- **The rules.** There is one commitment per game. Malformed, oversized and
  equal messages are refused with exact messages. Hash inputs and call counts
  are capped. Failures are sticky. No answer is scored while a query is
  outstanding.
- **Both worlds.** They give identical representations and identical exact
  errors in every exercise.
- **The worked programs.** They meet the predictions on seeded games. The 1/2
  rows are checked to 4 standard deviations.

`npm run test:student-mutations` applies 15 mutations to the challenger. Each
must be caught by its named owning assertion. The evidence is in
`docs/evidence/student-challenge-mutations.json` and in each CI run's artifact.
