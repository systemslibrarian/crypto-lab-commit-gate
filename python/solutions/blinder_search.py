def adversary(oracle) -> int:
    messages = {"m0": "yes", "m1": "no"}
    game = oracle.challenge(messages)
    target = game["commitment"]

    # Try all 256 one-byte blinders
    # in front of m0.
    for number in range(256):
        blinder = bytes([number])
        data = blinder + "yes".encode()
        if oracle.hash(data) == target:
            return 0

    # No blinder fits m0, so say m1.
    return 1
