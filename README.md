# crypto-lab-commit-gate

## What It Is
crypto-lab-commit-gate is a browser demo of SHA-256 hash commitments and Pedersen commitments over P-256. It teaches commit/open, computational binding, and hiding through live checks. A one-bit sample illustrates a test for leakage, but cannot prove hiding. Its attacker toggle contrasts a salted hash commitment's computational protection with the perfect hiding of Pedersen commitments when the blinding scalar is uniform. The demo derives the second generator H from a public hash label; because P-256 has prime order, H is mathematically a multiple of G, but the discrete-log relation is assumed hard to find. A diagram illustrates addition of commitments. The auction and coin-flip exercises also show a protocol limit: binding prevents a changed opening, but does not force a participant to reveal.

## When to Use It
- Use commitment schemes in commit-then-reveal protocols such as sealed-bid auctions, because each party can lock a value before learning others' inputs; specify deadlines and rules for a party who withholds an opening.
- Use Pedersen commitments in MPC and ZKP constructions when additive homomorphism is needed, because commitments can be combined and opened as sums.
- Use hash commitments when setup simplicity and broad platform support are priorities, because SHA-256 commitments only require hashing and randomness.
- Do not use unblinded commitments like SHA-256(m) for low-entropy messages, because dictionary attacks can recover the committed value.
- Do NOT use this as production code — it is a teaching demo of the commitment mechanics, not a hardened or audited library.

## Live Demo

**[systemslibrarian.github.io/crypto-lab-commit-gate](https://systemslibrarian.github.io/crypto-lab-commit-gate/)**

The demo walks through six exhibits and ends with a Challenge, where you write your own attack in Python. The commit/open exhibit lets you **reveal a different message than you sealed and watch verification reject it**. The binding exhibit counts alternative openings tested against one fixed commitment per batch. The separate ≈ 2¹²⁸ SHA-256 birthday benchmark applies when both inputs can be chosen freely ([NIST hash-function security strengths](https://csrc.nist.gov/projects/hash-functions#security-strengths)). The hiding exhibit compares a salted hash commitment with a broken unblinded construction and states the limits of its one-bit sampling experiment. The Pedersen exhibit adds commitments over live P-256 arithmetic and draws their sum. In Exhibit 5, the auction verifies each bid opening but explicitly acknowledges non-reveal; the coin-flip exercise makes Bob commit a bit before Alice chooses hers, then tests honest opening, a rejected changed opening, and selective withholding. A four-case table shows that opening only on result 0 aborts two of four uniformly chosen bit pairs; the display records aborts separately from completed flips. Unit and browser tests cover these outcomes.

## What Can Go Wrong
- Reusing or exposing the blinding factor r breaks hiding, because anyone with r can recompute and test candidate messages.
- Using SHA-256(m) without blinding for predictable inputs enables offline dictionary recovery, because the commitment is deterministic over m alone.
- Biased or weak randomness for r can leak structure across commitments, because repeated or low-entropy blinders make linkage and guessing easier.
- The Pedersen blinder is sampled by rejection from all scalars modulo the P-256 order, including zero; reducing random bytes modulo the order introduces bias. Explicit zero blinding is valid mathematically but not hiding for a fixed chosen commitment.
- Treating Pedersen binding as unconditional is a usage mistake, because binding depends on the discrete-log hardness assumption in the selected group setup.
- Calling H "not a multiple of G" is incorrect in this prime-order group. The mathematical multiple exists; its scalar relation must be unknown and hard to compute. Alternate openings exist mathematically, but computing a second opening for a different message is the binding challenge.
- A commitment cannot compel an opening. A selective abort after seeing the other party's choice can bias completed coin flips if the parties simply repeat until a favorable result.
- This implementation's try-and-increment generator derivation is for teaching; [RFC 9380](https://www.rfc-editor.org/rfc/rfc9380.html) does not recommend that mapping for production because of side-channel concerns. Use reviewed suites and protocols instead.
- Invalid or inconsistent curve arithmetic in Pedersen implementations can produce incorrect verification outcomes, because commitment equations rely on exact group operations.


## Challenge

Students write their own attack on hiding in Python, on the page itself. The
last exhibit runs `adversary(oracle) -> int` in the shared Crypto Lab runner
(`crypto-lab-hidden-bit`, release `2026.12.10.1`, pinned at a reviewed commit)
with self-hosted Pyodide `314.0.8`. Python loads only when the student presses
Run or Step one. The program names two messages, sees the commitment to one of
them, and guesses which. A game is won when the guess is right; a program that
only guesses wins 1/2 of the games on average.

- **No blinder, SHA-256(m):** recomputing the hash wins every game.
- **One-byte blinder, SHA-256(r ‖ m):** searching all 256 blinders wins every game.
- **32-byte blinder, SHA-256(r ‖ m):** the same search wins 1/2 of the games on average. This hiding is computational and rests on an assumption about SHA-256.
- **Pedersen control, r·G + m·H:** every program wins 1/2 of the games on average (perfect hiding).

Each game allows one `challenge` call, at most 512 `hash` calls and 4 seconds.
The page also offers the games as a Python kit, `commit-gate-python-kit.zip`,
from the folder [python](python/README.md). It needs Python 3.9 or newer and
nothing else.

```bash
cd python
python3 run_game.py starters/adversary.py --mode unsalted
python3 -m unittest discover -s tests
```

`npm test` runs the unit tests and the kit's 27 tests, so it needs `python3`.
`npm run test:student-mutations` checks that 25 deliberate mistakes in the game
are all caught, and `npm run test:a11y` runs the browser tests. The game, the
predictions and the checks are in
[docs/attack-challenge.md](docs/attack-challenge.md).

## Sources

- Dan Boneh and Victor Shoup, [*A Graduate Course in Applied Cryptography*, version 0.6 (2023), §3.12](https://crypto.stanford.edu/~dabo/cryptobook/) — commitment-based coin flipping and aborts.
- [RFC 9380, *Hashing to Elliptic Curves* (August 2023)](https://www.rfc-editor.org/rfc/rfc9380.html) — production mapping and rejection of try-and-increment methods.
- Roberto Metere and Changyu Dong, [*Automated Cryptographic Analysis of the Pedersen Commitment Scheme* (2017)](https://arxiv.org/abs/1705.05897) — perfect hiding and computational binding of Pedersen commitments.

**Sources reviewed 15 November 2026:** the entry above previously read "H. Lochbihler et al., *On the Formalisation of Σ-Protocols and Commitment Schemes* (2019)" over this same arXiv link, which combined three different papers. arXiv:1705.05897, submitted 16 May 2017, is Metere and Dong’s *Automated Cryptographic Analysis of the Pedersen Commitment Scheme*, whose abstract states that it proves correctness, perfect hiding and computational binding for Pedersen — the property cited here; it appeared in Springer LNCS, pp. 275–287 ([DOI 10.1007/978-3-319-65127-9_22](https://doi.org/10.1007/978-3-319-65127-9_22)). The discarded title belongs to Butler, Aspinall and Gascón, POST 2019, pp. 175–196 ([DOI 10.1007/978-3-030-17138-4_8](https://doi.org/10.1007/978-3-030-17138-4_8)), which does not list Lochbihler as an author.

## Real-World Usage
- Zcash Sapling uses Pedersen commitments on Jubjub for its note commitments; Orchard replaced those with Sinsemilla commitments on Pallas, which is friendlier to Halo 2 lookups. Both still use homomorphic Pedersen commitments for the value commitments that let a circuit balance a transaction.
- Monero uses Pedersen commitments in RingCT and Bulletproof-based range proofs to hide transaction amounts with additive consistency checks.
- Ethereum-style commit-reveal workflows (for example ENS reveal phases and many on-chain games) use hash commitments to lock choices before reveal.
- Threshold signature systems and DKG stacks (including FROST-family workflows) use nonce or share commitments to prevent adaptive tampering across rounds.
- Modern SNARK systems use polynomial commitments (for example KZG-style commitments in proving systems) to bind polynomials while enabling succinct verification.

## How to Run Locally

```bash
git clone https://github.com/systemslibrarian/crypto-lab-commit-gate
cd crypto-lab-commit-gate
npm install
npm run dev
```

## Further reading

<!-- BEGIN GENERATED FURTHER READING -->

The research papers and specifications behind this lab: where each construction comes from, the attacks and analyses that test it, and the standards it follows. Each note says what that source adds to this lab.

- **Pedersen construction lineage.** Torben Pryds Pedersen. Non-Interactive and Information-Theoretic Secure Verifiable Secret Sharing. Advances in Cryptology — CRYPTO ’91, 1992, pp. 129-140. [doi:10.1007/3-540-46766-1_9](https://doi.org/10.1007/3-540-46766-1_9). The original verifiable-sharing paper that introduces the commitment construction.
- **SHA-256 commitment component.** National Institute of Standards and Technology (US). Secure Hash Standard (SHS). FIPS 180-4, NIST, 2015. [doi:10.6028/NIST.FIPS.180-4](https://doi.org/10.6028/NIST.FIPS.180-4). The hash-function standard for the hash-commitment comparison.
- **Generic collision and discrete-log search.** Paul C. van Oorschot, Michael J. Wiener. Parallel Collision Search with Application to Hash Functions and Discrete Logarithms. Proceedings of the 2nd ACM Conference on Computer and Communications Security (CCS ’94), 1994, pp. 210-218. [doi:10.1145/191177.191231](https://doi.org/10.1145/191177.191231). Parallel collision search for hash-function collisions and, combining Pollard’s rho and lambda methods, for discrete logarithms in cyclic groups such as elliptic curves: the generic attacks on the binding of the SHA-256 commitment in Exhibit 2 and of the Pedersen commitment in Exhibit 4.
- **Coin flipping by telephone.** Manuel Blum. Coin Flipping by Telephone: A Protocol for Solving Impossible Problems. ACM SIGACT News, vol. 15, no. 1, 1983, pp. 23-27. [doi:10.1145/1008908.1008911](https://doi.org/10.1145/1008908.1008911). Poses the problem of two parties who do not trust each other flipping a fair coin over the telephone, and presents such coin flipping as a basic tool for protocol design; Exhibit 5’s coin flip solves the same problem with a hash commitment.
- **Why an abort can bias a coin flip.** Richard Cleve. Limits on the Security of Coin Flips when Half the Processors Are Faulty. Proceedings of the 18th Annual ACM Symposium on Theory of Computing (STOC ’86), 1986, pp. 364-369. [doi:10.1145/12130.12168](https://doi.org/10.1145/12130.12168). Proves that no coin-flipping protocol keeps its bit unbiased when at least half of the processors may be faulty, a limit that holds for two parties with one of them faulty: the setting of Exhibit 5, where Bob biases the completed flips by refusing to open.
- **P-256 domain parameters.** Lily Chen, Dustin Moody, Andrew Regenscheid, Angela Robinson, Karen Randall. Recommendations for Discrete Logarithm-based Cryptography: Elliptic Curve Domain Parameters. NIST SP 800-186, 2023. [doi:10.6028/NIST.SP.800-186](https://doi.org/10.6028/NIST.SP.800-186). Defines the P-256 curve domain parameters used by the Pedersen commitment implementation. Pedersen’s construction and assumptions remain the separate commitment reference.
- **Hashing identities to curve points.** A. Faz-Hernandez, S. Scott, N. Sullivan, R. S. Wahby, C. A. Wood. Hashing to Elliptic Curves. RFC 9380, IRTF, 2023. [doi:10.17487/RFC9380](https://doi.org/10.17487/RFC9380). Normative hash-to-curve reading for selecting production mappings when deriving independent commitment generators. The lab deliberately uses a teaching try-and-increment mapping and does not implement an RFC 9380 suite.
- **Side channels in hash-to-curve.** Mathy Vanhoef, Eyal Ronen. Dragonblood: Analyzing the Dragonfly Handshake of WPA3 and EAP-pwd. 2020 IEEE Symposium on Security and Privacy (SP), 2020, pp. 517-533. [doi:10.1109/sp40000.2020.00031](https://doi.org/10.1109/sp40000.2020.00031). Side-channel attacks on the hash-to-curve password encoding of the WPA3 Dragonfly handshake, whose leaks let an attacker brute-force the password: the kind of leak behind the lab’s warning that its try-and-increment derivation of H is for teaching only.

<!-- END GENERATED FURTHER READING -->

The page and this list share `src/reading.json`. Run `npm run reading:write` in the application directory after editing it; the build runs `npm run reading:check`. [The verification record](docs/doi-verification.json) records bibliographic metadata and editions. Existing cryptographic code and dated research claims are unchanged.

## Related demos

<!-- BEGIN GENERATED RELATED DEMOS -->

- [Bulletproofs](https://systemslibrarian.github.io/crypto-lab-bulletproofs/)
- [VSS Gate](https://systemslibrarian.github.io/crypto-lab-vss-gate/)
- [ZK Proof Lab](https://systemslibrarian.github.io/crypto-lab-zk-proof-lab/)
- [SNARK Arena](https://systemslibrarian.github.io/crypto-lab-snark-arena/)
- [FROST Threshold](https://systemslibrarian.github.io/crypto-lab-frost-threshold/)

<!-- END GENERATED RELATED DEMOS -->

---

*Part of the [Crypto Lab](https://crypto-lab.systemslibrarian.dev/) suite.*

*"So whether you eat or drink or whatever you do, do it all for the glory of God." — 1 Corinthians 10:31*
