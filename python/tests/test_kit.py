"""Tests of the kit: the same game, limits, refusals and results as the page.

Run them from the kit's folder:  python3 -m unittest discover -s tests
"""

import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.dont_write_bytecode = True

import run_game  # noqa: E402
from oracle import HASH_LIMIT, MODES, N, HidingGame, H, message_scalar, point_hex, text_bytes  # noqa: E402

FIXTURES = json.loads((ROOT / "fixtures" / "oracle-fixtures.json").read_text(encoding="utf-8"))
PAIR = {"m0": "yes", "m1": "no"}


def load(name):
    """A fresh start of one of the kit's programs, as run_game.py starts it."""
    return run_game.load_program(ROOT / name)()


def program(body, head="def adversary(oracle) -> int:"):
    """A small test program with the page's helpers in scope."""
    return run_game.load_source(f"{head}\n    {body}\n", "program.py")()


def fixed_draws(*chunks):
    """Random bytes that are not random: the given chunks, in the order the game asks for them."""
    waiting = [bytes(chunk) for chunk in chunks]

    def draw(size):
        chunk = waiting.pop(0)
        if len(chunk) != size:
            raise AssertionError(f"the game asked for {size} bytes, the test holds {len(chunk)}")
        return chunk

    draw.waiting = waiting
    return draw


def fixed_game(mode, bit):
    size = 1 if mode == "short-salt" else 32
    scalars = [bytes([3] * 32), bytes([4] * 32)] if mode == "pedersen" else []
    return HidingGame(mode, fixed_draws([bit], [1] * size, [2] * size, *scalars))


class SameGameAsThePage(unittest.TestCase):
    def test_every_commitment_equals_the_one_that_the_page_made(self):
        self.assertEqual(point_hex(H), FIXTURES["pointH"])
        self.assertEqual({case["mode"] for case in FIXTURES["games"]}, set(MODES))
        for case in FIXTURES["games"]:
            with self.subTest(mode=case["mode"], bit=case["bit"], messages=case["messages"]):
                draw = fixed_draws(*(bytes.fromhex(chunk) for chunk in case["draws"]))
                game = HidingGame(case["mode"], draw)
                self.assertEqual(draw.waiting, [])
                self.assertEqual(game.challenge(case["messages"]), {"commitment": case["commitment"]})
                outcome = game.finish(1)
                self.assertEqual((outcome.bit, outcome.won), (case["bit"], case["bit"] == 1))

    def test_every_refusal_has_the_words_of_the_page(self):
        for case in FIXTURES["refusals"]:
            with self.subTest(messages=case["messages"]):
                with self.assertRaises((TypeError, ValueError)) as caught:
                    HidingGame("unsalted").challenge(case["messages"])
                self.assertEqual(str(caught.exception), case["error"])

    def test_hash_is_sha256_with_the_page_limits(self):
        for case in FIXTURES["hashes"]:
            self.assertEqual(HidingGame("salted").hash(bytes.fromhex(case["data"])), case["digest"])
        with self.assertRaisesRegex(ValueError, "^hash accepts at most 64 bytes.$"):
            HidingGame("salted").hash(bytes(65))
        for bad in ("yes", [121, 101, 115], None, 7):
            with self.assertRaisesRegex(TypeError, "^hash expects bytes.$"):
                HidingGame("salted").hash(bad)
        game = HidingGame("salted")
        for _ in range(HASH_LIMIT):
            game.hash(b"yes")
        with self.assertRaisesRegex(ValueError, "^This game allows at most 512 hash calls.$"):
            game.hash(b"yes")

    def test_a_text_becomes_the_bytes_that_a_browser_makes(self):
        self.assertEqual(text_bytes("h\u00e9"), b"h\xc3\xa9")
        self.assertEqual(text_bytes("\ud800"), b"\xef\xbf\xbd")
        self.assertEqual(text_bytes("\ud83d\ude00"), "\U0001f600".encode())

    def test_pedersen_messages_have_different_numbers(self):
        self.assertNotEqual(message_scalar(b"a"), message_scalar(b"\0a"))
        self.assertLess(message_scalar(b"\xff" * 31), N)


class Rules(unittest.TestCase):
    def test_the_game_commits_once_and_the_first_broken_rule_is_final(self):
        game = HidingGame("salted")
        game.challenge(PAIR)
        for call in (lambda: game.challenge(PAIR), lambda: game.hash(b"yes"), lambda: game.finish(0)):
            with self.assertRaisesRegex(ValueError, "^This game commits once.$"):
                call()

    def test_only_0_or_1_is_an_answer_and_a_finished_game_is_closed(self):
        for bad in (2, -1, "0", None, True, 1.0):
            with self.assertRaisesRegex(TypeError, "^Return exactly 0"):
                HidingGame("salted").finish(bad)
        game = HidingGame("salted")
        game.finish(0)
        with self.assertRaisesRegex(RuntimeError, "already closed"):
            game.hash(b"yes")
        with self.assertRaisesRegex(ValueError, "Unknown construction"):
            HidingGame("other")

    def test_both_worlds_look_the_same_except_for_the_value(self):
        for mode in MODES:
            replies = [fixed_game(mode, bit).challenge(PAIR) for bit in (0, 1)]
            self.assertNotEqual(replies[0], replies[1])
            self.assertEqual(*[(list(reply), len(reply["commitment"])) for reply in replies])

    def test_every_game_draws_a_new_coin_and_new_blinders(self):
        coins = {HidingGame("unsalted").finish(0).bit for _ in range(64)}
        self.assertEqual(coins, {0, 1})  # one side in all 64 games: probability 2**-63
        shown = {HidingGame("salted").challenge(PAIR)["commitment"] for _ in range(16)}
        self.assertEqual(len(shown), 16)


class Programs(unittest.TestCase):
    def wins(self, name, mode, trials):
        return sum(run_game.play(load(name), mode).won for _ in range(trials))

    def test_worked_programs_win_every_game_where_the_page_says_so(self):
        for bit in (0, 1):
            self.assertTrue(run_game.play(load("solutions/recompute.py"), "unsalted", fixed_game("unsalted", bit)).won)
            self.assertTrue(run_game.play(load("solutions/blinder_search.py"), "short-salt", fixed_game("short-salt", bit)).won)
        self.assertEqual(self.wins("solutions/recompute.py", "unsalted", 40), 40)
        self.assertEqual(self.wins("solutions/blinder_search.py", "short-salt", 40), 40)

    def test_worked_programs_always_answer_1_where_the_page_predicts_one_half(self):
        # Such a program is right exactly when the coin is 1, so its rate is 1/2 on average.
        for name, mode in (("recompute", "short-salt"), ("blinder_search", "salted"), ("recompute", "pedersen")):
            for bit in (0, 1):
                outcome = run_game.play(load(f"solutions/{name}.py"), mode, fixed_game(mode, bit))
                self.assertEqual((outcome.guess, outcome.won), (1, bit == 1), (name, mode))

    def test_the_starter_runs_in_every_mode_and_always_answers_0(self):
        for mode in MODES:
            for bit in (0, 1):
                outcome = run_game.play(load("starters/adversary.py"), mode, fixed_game(mode, bit))
                self.assertEqual((outcome.guess, outcome.won), (0, bit == 0))

    def test_the_programs_fit_a_phone_and_need_no_import(self):
        for path in sorted([*(ROOT / "starters").glob("*.py"), *(ROOT / "solutions").glob("*.py")]):
            text = path.read_text(encoding="utf-8")
            self.assertLessEqual(max(map(len, text.splitlines())), 40, path.name)
            self.assertNotIn("import", text)


class LikeThePage(unittest.TestCase):
    def test_a_program_sees_only_challenge_and_hash(self):
        oracle, _, _ = run_game.open_oracle(HidingGame("salted"))
        self.assertEqual(dir(oracle), ["challenge", "hash"])
        for name in ("_bit", "_salts", "mode", "finish"):
            with self.assertRaisesRegex(AttributeError, "no method"):
                getattr(oracle, name)
        with self.assertRaisesRegex(AttributeError, "read-only"):
            oracle.mode = "unsalted"

    def test_a_caught_error_still_ends_the_game(self):
        caught = program("oracle.challenge({'m0': 'a', 'm1': 'b'})\n    try:\n        oracle.challenge({'m0': 'a', 'm1': 'b'})\n"
                         "    except Exception:\n        pass\n    return 0")
        with self.assertRaisesRegex(ValueError, "This game commits once."):
            run_game.play(caught, "unsalted")

    def test_answers_are_read_as_on_the_page(self):
        self.assertEqual(run_game.play(program("return True"), "salted", fixed_game("salted", 1)).guess, 1)
        self.assertEqual(run_game.play(program("return False"), "salted", fixed_game("salted", 1)).guess, 0)
        for answer in ("2", "'0'", "1.0", "[0]"):
            with self.assertRaisesRegex(TypeError, "must return the number 0 or 1"):
                run_game.play(program(f"return {answer}"), "salted")
        with self.assertRaisesRegex(TypeError, "without returning anything"):
            run_game.play(program("oracle.hash(b'yes')"), "salted")

    def test_arguments_are_read_as_on_the_page(self):
        with self.assertRaisesRegex(TypeError, "challenge expects one dict"):
            run_game.play(program("oracle.challenge('yes', 'no')\n    return 0"), "salted")
        with self.assertRaisesRegex(TypeError, "challenge expects one dict"):
            run_game.play(program("oracle.challenge()\n    return 0"), "salted")
        with self.assertRaisesRegex(TypeError, "m0 and m1 must be strings."):
            run_game.play(program("oracle.challenge({'m0': b'yes', 'm1': b'no'})\n    return 0"), "salted")
        same = program("return int(oracle.hash(bytearray(b'yes')) == oracle.hash(b'yes'))")
        self.assertEqual(run_game.play(same, "salted").guess, 1)
        with self.assertRaisesRegex(TypeError, "Dictionary keys must be plain strings."):
            run_game.play(program("oracle.challenge({0: 'yes', 1: 'no'})\n    return 0"), "salted")

    def test_an_async_program_must_await_every_call(self):
        head = "async def adversary(oracle) -> int:"
        good = program("game = await oracle.challenge({'m0': 'yes', 'm1': 'no'})\n"
                       "    return 0 if game['commitment'] == await oracle.hash(b'yes') else 1", head)
        self.assertTrue(run_game.play(good, "unsalted", fixed_game("unsalted", 0)).won)
        with self.assertRaisesRegex(RuntimeError, "Await every oracle call before returning your result."):
            run_game.play(program("oracle.hash(b'yes')\n    return 0", head), "unsalted")

    def test_the_command_counts_both_worlds(self):
        def run(*arguments):
            return subprocess.run([sys.executable, "run_game.py", *arguments], cwd=ROOT, capture_output=True, text=True, timeout=120)

        done = run("solutions/blinder_search.py", "--mode", "short-salt", "--trials", "12")
        self.assertEqual((done.returncode, done.stderr), (0, ""))
        self.assertIn("short-salt: 12/12 correct guesses, success rate 100.00%", done.stdout)
        self.assertIn("signed advantage 2 x success - 1 = +1.0000", done.stdout)
        for bit in (0, 1):
            self.assertRegex(done.stdout, rf"bit {bit} \(m{bit} committed\): \d+ games")
        self.assertNotEqual(run("starters/adversary.py", "--trials", "0").returncode, 0)

    def test_the_interval_is_the_page_interval(self):
        for case in FIXTURES["intervals"]:
            low, high = run_game.wilson(case["wins"], case["trials"])
            self.assertAlmostEqual(2 * low - 1, case["low"], places=12)
            self.assertAlmostEqual(2 * high - 1, case["high"], places=12)


if __name__ == "__main__":
    unittest.main()
