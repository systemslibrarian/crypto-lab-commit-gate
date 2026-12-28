def adversary(oracle) -> int:
    messages = {"m0": "yes", "m1": "no"}
    game = oracle.challenge(messages)

    # With no blinder, m0 always gives
    # this one commitment.
    if_m0 = oracle.hash("yes".encode())

    # Is it the commitment we saw?
    if game["commitment"] == if_m0:
        return 0
    return 1
