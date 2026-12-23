# Attack Challenge: which message was committed?

Worksheet for instructors and students. The challenge is the **Attack Challenge**
section at the end of the live page. It runs in the shared Crypto Lab student
runner (`crypto-lab-hidden-bit`), pinned at a reviewed commit.

## The game

This is the hiding game, the commitment version of indistinguishability.

1. The program names two different messages, m0 and m1, each 1 to 31 UTF-8
   bytes. They must differ as bytes, not only as JavaScript strings.
2. The challenger draws a fair bit b. It commits to both messages, each with its
   own fresh blinder, and returns only the commitment to m_b.
3. The program may call `hash(bytes)` for SHA-256 of up to 64 bytes, at most
   512 times. This is the same public function anyone can run.
4. The program returns its guess, 0 or 1. The game is won when the guess
   equals b.

The first error stops the batch: a malformed request, a second `challenge`
call, a 513th `hash` call, an exception, or a game that takes more than
2 seconds.

| Exercise | Commitment |
|---|---|
| No blinder | SHA-256(m), as in the dictionary attack of Exhibit 3 |
| One-byte blinder | SHA-256(r ‖ m), r one byte |
| 32-byte blinder | SHA-256(r ‖ m), r 32 bytes, as in Exhibit 1 |
| Pedersen (control) | r·G + m·H on P-256, r a uniform scalar; m encoded as 0x01 ‖ bytes |

## Predictions, worked out before the code

The rate is the probability of a win in one game. A batch of games lands near
it, not exactly on it.

| Program | Exercise | Predicted success rate |
|---|---|---|
| Recompute: is C = SHA-256(m0)? | No blinder | 1 (only a SHA-256 collision could fail it) |
| Recompute | One-byte blinder | 1/2: it never matches, so always answers 1 |
| Blinder search: is C = SHA-256(s ‖ m0) for some byte s? | One-byte blinder | 1 |
| Blinder search | 32-byte blinder | 1/2, for the same reason |
| Any program | Pedersen | 1/2: C is a uniform point in both worlds |

The 32-byte blinder and Pedersen rows are both 1/2, but for different reasons.
Hiding with a 32-byte blinder is computational: the claim is that no program
with a realistic amount of computation does noticeably better. Pedersen hiding
is perfect: the two worlds have identical distributions, so no program does
better, however much it computes.

## How the checker is tested

`src/hiding-challenge.test.ts` covers the following:

- **The commitment returned.** It is the lab's own `brokenCommitNoBlinding`,
  `commitHash` or `commitPedersen` of m_b with that world's blinder, for the
  bit drawn from one random byte.
- **The Pedersen encoding.** It is injective, even for a message with a leading
  NUL byte.
- **The rules.** There is one commitment per game. Malformed, empty, oversized
  and equal messages (equal as bytes) are refused with exact messages. Hash
  inputs must be a `Uint8Array`, and their size and the call count are capped.
  Failures are sticky. No answer is scored while a query is outstanding.
- **The randomness.** Each game draws one byte for b and a fresh blinder of the
  stated size for each world, from `crypto.getRandomValues`.
- **Both worlds.** They give identical representations and identical exact
  errors in every exercise.
- **The worked programs.** They meet the predictions on seeded games. The 1/2
  rows are checked to 4 standard deviations.

`npm run test:student-mutations` applies 22 mutations to the challenger. Each
must be caught by its named owning assertion. The evidence is in
`docs/evidence/student-challenge-mutations.json` and in each CI run's artifact.
