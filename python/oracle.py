"""The Commit Gate Challenge: the same hiding game as on the page.

Your program names two messages, m0 and m1. The game flips a fair coin b, commits to
one of them (m0 if b = 0, m1 if b = 1) and shows only the commitment. Your program
returns its guess for b. It wins when the guess is right.

The four modes are the four exercises on the page:

    unsalted    C = SHA-256(m)            no blinder
    short-salt  C = SHA-256(r + m)        the blinder r is 1 random byte
    salted      C = SHA-256(r + m)        the blinder r is 32 random bytes
    pedersen    C = r*G + m*H on P-256    the blinder r is a uniform scalar

run_game.py keeps the game in its own process. Your program sees only the two
methods challenge and hash.
"""

from __future__ import annotations

import hashlib
import secrets
from typing import NamedTuple

MODES = ("unsalted", "short-salt", "salted", "pedersen")
MAX_MESSAGE_BYTES = 31
MAX_HASH_INPUT = 64
HASH_LIMIT = 512

# --- The curve P-256: y^2 = x^3 + A*x + B modulo P, with N points and generator G. ---

P = 0xFFFFFFFF00000001000000000000000000000000FFFFFFFFFFFFFFFFFFFFFFFF
A = P - 3
B = 0x5AC635D8AA3A93E7B3EBBD55769886BC651D06B0CC53B0F63BCE3C3E27D2604B
N = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
G = (
    0x6B17D1F2E12C4247F8BCE6E563A440F277037D812DEB33A0F4A13945D898C296,
    0x4FE342E2FE1A7F9B8EE7EB4A7C0F9E162BCE33576B315ECECBB6406837BF51F5,
)


def add_points(p, q):
    """Add two curve points. None is the point at infinity."""
    if p is None:
        return q
    if q is None:
        return p
    if p[0] == q[0] and (p[1] + q[1]) % P == 0:
        return None
    if p == q:
        slope = (3 * p[0] * p[0] + A) * pow(2 * p[1], -1, P) % P
    else:
        slope = (q[1] - p[1]) * pow(q[0] - p[0], -1, P) % P
    x = (slope * slope - p[0] - q[0]) % P
    return x, (slope * (p[0] - x) - p[1]) % P


def multiply_point(k, p):
    """k times the point p, by doubling and adding."""
    result, k = None, k % N
    while k:
        if k & 1:
            result = add_points(result, p)
        p = add_points(p, p)
        k >>= 1
    return result


def derive_h():
    """The second generator H, found by hashing a public label until it gives a curve point."""
    for counter in range(1024):
        label = f"crypto-lab-commit-gate/pedersen/H/hash-to-curve/{counter}"
        x = int.from_bytes(hashlib.sha256(label.encode()).digest(), "big") % P
        right = (x * x * x + A * x + B) % P
        y = pow(right, (P + 1) // 4, P)
        if y * y % P == right:
            return x, (y if y % 2 == 0 else P - y)
    raise RuntimeError("No curve point found for H.")


H = derive_h()


def point_hex(point):
    """A point as the page shows it: 04, then x, then y, in hex."""
    return "00" if point is None else f"04{point[0]:064x}{point[1]:064x}"


# --- The four commitments. ---


def text_bytes(text):
    """The UTF-8 bytes of a message, exactly as the page makes them.

    A Python text can hold half of a surrogate pair, such as "\\ud800". UTF-8 has no
    bytes for it, so the browser puts the replacement character U+FFFD in its place.
    """
    return text.encode("utf-16-le", "surrogatepass").decode("utf-16-le", "replace").encode("utf-8")


def message_scalar(message):
    """The number that Pedersen commits to: its bytes are 01 followed by the message."""
    return int.from_bytes(b"\x01" + message, "big")


def commit(mode, message, salt, scalar):
    """The commitment to these message bytes, as hex text."""
    if mode == "unsalted":
        return hashlib.sha256(message).hexdigest()
    if mode == "pedersen":
        return point_hex(add_points(multiply_point(scalar, G), multiply_point(message_scalar(message), H)))
    return hashlib.sha256(salt + message).hexdigest()


# --- One game. ---


class Outcome(NamedTuple):
    """The result of one finished game."""

    won: bool
    bit: int
    guess: int


class HidingGame:
    """One fresh game. `draw(n)` must return n random bytes; the kit's tests pass fixed ones."""

    def __init__(self, mode, draw=secrets.token_bytes):
        if mode not in MODES:
            raise ValueError("Unknown construction.")
        self.mode = mode
        self._bit = draw(1)[0] & 1
        # One blinder for each message, so both worlds use the same randomness.
        self._salts = [draw(1 if mode == "short-salt" else 32) for _ in range(2)]
        self._scalars = [self._scalar(draw) for _ in range(2)] if mode == "pedersen" else [0, 0]
        self._commitments = 0
        self._hashes = 0
        self._failure = None
        self._closed = False

    @staticmethod
    def _scalar(draw):
        """A uniform number from 0 to N - 1: draw again when 32 bytes give N or more."""
        while True:
            number = int.from_bytes(draw(32), "big")
            if number < N:
                return number

    def _check_open(self):
        if self._failure is not None:
            raise self._failure
        if self._closed:
            raise RuntimeError("This game is already closed.")

    def _fail(self, error):
        """The first broken rule ends the game: every later call gives the same error."""
        self._failure = error
        raise error

    def challenge(self, messages):
        """challenge({"m0": ..., "m1": ...}) returns {"commitment": hex text}. Call it once."""
        self._check_open()
        if not isinstance(messages, dict):
            self._fail(TypeError('challenge expects one dict: {"m0": ..., "m1": ...}.'))
        pair = [messages.get("m0"), messages.get("m1")]
        if not all(isinstance(message, str) for message in pair):
            self._fail(TypeError("m0 and m1 must be strings."))
        pair = [text_bytes(message) for message in pair]
        if not all(1 <= len(message) <= MAX_MESSAGE_BYTES for message in pair):
            self._fail(ValueError(f"Each message must be 1 to {MAX_MESSAGE_BYTES} UTF-8 bytes."))
        if pair[0] == pair[1]:
            self._fail(ValueError("m0 and m1 must differ."))
        if self._commitments >= 1:
            self._fail(ValueError("This game commits once."))
        self._commitments += 1
        # Commit to both messages, then show the one that the coin picked.
        both = [commit(self.mode, pair[b], self._salts[b], self._scalars[b]) for b in (0, 1)]
        return {"commitment": both[self._bit]}

    def hash(self, data):
        """hash(data) returns the SHA-256 of up to 64 bytes, as hex text. At most 512 calls."""
        self._check_open()
        if not isinstance(data, bytes):
            self._fail(TypeError("hash expects bytes."))
        if len(data) > MAX_HASH_INPUT:
            self._fail(ValueError(f"hash accepts at most {MAX_HASH_INPUT} bytes."))
        if self._hashes >= HASH_LIMIT:
            self._fail(ValueError(f"This game allows at most {HASH_LIMIT} hash calls."))
        self._hashes += 1
        return hashlib.sha256(data).hexdigest()

    def finish(self, guess):
        """Score the answer 0 or 1 and close the game."""
        self._check_open()
        if type(guess) is not int or guess not in (0, 1):
            self._fail(TypeError("Return exactly 0 (m0 was committed) or 1 (m1 was committed)."))
        self._closed = True
        return Outcome(won=guess == self._bit, bit=self._bit, guess=guess)
