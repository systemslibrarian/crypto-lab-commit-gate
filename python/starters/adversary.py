def adversary(oracle) -> int:
    # Name two different messages. Then
    # a fair coin b picks one of them:
    # m0 if b is 0, or m1 if b is 1.
    messages = {"m0": "yes", "m1": "no"}
    game = oracle.challenge(messages)

    # You see only its commitment.
    commitment = game["commitment"]

    # oracle.hash(data) is the SHA-256
    # of some bytes, also as hex text.
    # "yes".encode() gives such bytes.

    # TODO: find out which it was.
    return 0  # 0 means m0, 1 means m1
