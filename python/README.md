# Commit Gate Python kit

This kit plays the same games as the Challenge on the page, on your own computer.
You need Python 3.9 or newer. There is nothing to install.

## Start here

1. Open `starters/adversary.py` and read it. It already asks for one commitment for you.
2. Run it. It always answers 0, so it is right in about half of the games.

   ```sh
   python3 run_game.py starters/adversary.py --mode unsalted
   ```

3. Change the program until it wins every game. Then try it with `--mode short-salt`,
   `--mode salted` and `--mode pedersen`.

On Windows, type `py` instead of `python3`.

## The game

Your file defines `adversary(oracle) -> int`. In every game you name two messages, `m0` and
`m1`. The game flips a fair coin b and commits to one of them: to `m0` if b = 0, to `m1` if
b = 1. You see only the commitment, and you guess b.

- `oracle.challenge({"m0": "yes", "m1": "no"})` returns `{"commitment": ...}`, the commitment as
  hex text. You may call it once. The two messages must differ, and each must be 1 to 31 bytes
  long in UTF-8. `"yes".encode()` gives those bytes.
- `oracle.hash(data)` returns the SHA-256 of `data` as hex text. `data` must be `bytes`, at most
  64 of them. You may call it at most 512 times.
- Return `0` if you think that `m0` was committed, or `1` for `m1`. `True` counts as 1 and
  `False` as 0.

You win a game when your answer equals b. The first broken rule (a second `challenge`, a 513th
`hash`, two equal messages, data that is not bytes, or an answer other than 0 or 1) ends the
run with an error, even when your program catches the error. Your program may use 4 seconds for
each game; more than that ends the run too. A stopped game is not a win and not a loss.

If you write `async def adversary(oracle)`, put `await` in front of every oracle call. A call
without `await` ends the run with an error, as on the page.

## The four modes

| `--mode` | Exercise on the page | The commitment |
| --- | --- | --- |
| `unsalted` | No blinder | SHA-256(m) |
| `short-salt` | One-byte blinder | SHA-256(r ‖ m), with r one random byte |
| `salted` | 32-byte blinder | SHA-256(r ‖ m), with r 32 random bytes |
| `pedersen` | Control: Pedersen | r·G + m·H on the curve P-256, with r a uniform random number |

`r ‖ m` means the bytes of r followed by the bytes of the message.

`run_game.py` prints your number of wins, the success rate, the signed advantage
(2 × success rate − 1) with its 95% interval, and your guesses for each side of the coin.
Add `--trials 200` to play more games (the default is 50, and the most is 10,000).

## What is in the kit

- `starters/adversary.py`: the program for you to finish. It is the starter from the page.
- `solutions/`: `recompute.py` and `blinder_search.py`, the worked programs from the page. Try
  the exercises yourself first.
- `oracle.py`: the game, its four commitments and the check of your answer.
- `run_game.py`: plays the games and counts the wins. As on the page, your program gets only
  `challenge` and `hash`, and the helpers `hex`, `xor`, `blocks`, `concat`, `equal`,
  `complement` and `fill` are in scope (`hex` turns hex text into bytes).
- `labkit/`: the helper functions, and the code that runs your program in its own process. You do
  not need to read them.
- `tests/` and `fixtures/`: checks for the kit itself. Run them with
  `python3 -m unittest discover -s tests`. The file in `fixtures/` was made by the game of the
  page, so the tests show that both games give the same commitments and the same errors.

As on the page, your program runs in its own Python process. The coin and the blinders stay in
the other process.

This kit is small teaching code. Do not use it to protect anything real.
