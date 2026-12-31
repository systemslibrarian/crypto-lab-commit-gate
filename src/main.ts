import './style.css';
import {
  brokenCommitNoBlinding,
  bytesToHex,
  commitHash,
  dictionaryAttackBrokenCommit,
  randomBlindingFactor,
  runBindingAttempt,
  runHidingStats,
  verifyHashOpening
} from './hashcommit';
import {
  commitPedersen,
  pointToHex,
  verifyHomomorphicProperty,
  verifyPedersenOpening
} from './pedersen';
import { renderHomomorphismSvg } from './homomorphism-viz';
import { coinOutcome, selectiveAbortCases } from './coinflip';
import { mountHidingChallenge } from './student-challenge';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) {
  throw new Error('Missing #app root');
}

/* A single persistent live region. Because #app's innerHTML is fully
 * replaced on every action, any aria-live node inside it is destroyed and
 * recreated — which screen readers do NOT reliably announce. This element
 * lives outside #app and survives every re-render, so updating its text
 * announces results dependably. */
const announcer = document.createElement('div');
announcer.className = 'sr-only';
announcer.setAttribute('role', 'status');
announcer.setAttribute('aria-live', 'polite');
document.body.appendChild(announcer);

const announce = (message: string): void => {
  // Clearing first guarantees the change is observed even if the text repeats.
  announcer.textContent = '';
  announcer.textContent = message;
};

/* ------------------------------------------------------------------ *
 *  Verdict model — every interactive result is interpreted, not dumped.
 *  A learner should read a plain-English headline and a "why it matters"
 *  detail, with the raw cryptographic values available underneath.
 * ------------------------------------------------------------------ */
type VerdictKind = 'ok' | 'fail' | 'info' | 'pending';

type Verdict = {
  kind: VerdictKind;
  headline: string;
  detail?: string;
  rows?: Array<[label: string, value: string]>;
};

type HashOpenState = {
  message: string;
  blindingHex: string;
  commitmentHex: string;
  opened: boolean;
};

const AUCTION_BIDDERS = ['Alice', 'Bob', 'Carol'] as const;
type Bidder = (typeof AUCTION_BIDDERS)[number];

type AuctionEntry = {
  bidder: Bidder;
  bid: bigint;
  blindingHex: string;
  commitmentHex: string;
};

type CoinCommitment = {
  bob: 0 | 1;
  blindingHex: string;
  commitmentHex: string;
};

type State = {
  hashOpen: HashOpenState | null;
  e1Verdict: Verdict;
  e2Verdict: Verdict;
  e2Tries: number;
  e3Hiding: Verdict;
  hidingViz: { zero: number; one: number } | null;
  e3Broken: Verdict;
  brokenCommitHex: string;
  e4Open: Verdict;
  e4Homomorphic: Verdict;
  e4Viz: { m1: number; m2: number } | null;
  hidingContrast: 'normal' | 'infinite' | null;
  pedersenDrafts: { m1: string; m2: string };
  auctionDrafts: Record<Bidder, string>;
  auctionBusy: boolean;
  auctionCommitted: AuctionEntry[];
  auctionRevealed: boolean;
  auctionVerdict: Verdict;
  coinCommitment: CoinCommitment | null;
  aliceBit: 0 | 1 | null;
  coinResolved: boolean;
  coinVerdict: Verdict;
  coinTally: { zero: number; one: number; abort: number; rejected: number };
};

const pending = (headline: string): Verdict => ({ kind: 'pending', headline });

const state: State = {
  hashOpen: null,
  e1Verdict: pending('Commit a value to begin. A fresh blinding factor r is generated for you.'),
  e2Verdict: pending('Run the search to attempt a binding break.'),
  e2Tries: 0,
  e3Hiding: pending('Run the indistinguishability test.'),
  hidingViz: null,
  e3Broken: pending('Build an unblinded commitment, then run the dictionary attack on it.'),
  brokenCommitHex: '',
  e4Open: pending('Commit a value, then open it to verify.'),
  e4Homomorphic: pending('Commit two values and check the homomorphic sum.'),
  e4Viz: null,
  hidingContrast: null,
  pedersenDrafts: { m1: '12', m2: '31' },
  auctionDrafts: { Alice: '23', Bob: '31', Carol: '28' },
  auctionBusy: false,
  auctionCommitted: [],
  auctionRevealed: false,
  auctionVerdict: pending('All bidders commit first; no one can change a bid after seeing the others.'),
  coinCommitment: null,
  aliceBit: null,
  coinResolved: false,
  coinVerdict: pending('Commit Bob’s bit before Alice chooses hers.'),
  coinTally: { zero: 0, one: 0, abort: 0, rejected: 0 }
};

const escapeHtml = (unsafe: string): string =>
  unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

const hexToBytes = (hex: string): Uint8Array =>
  new Uint8Array(hex.match(/.{1,2}/g)?.map((x) => Number.parseInt(x, 16)) ?? []);

const truncate = (value: string, head = 32): string =>
  value.length > head ? `${value.slice(0, head)}…` : value;

const ICONS: Record<VerdictKind, string> = {
  ok: '✓',
  fail: '✕',
  info: 'ℹ',
  pending: '·'
};

const renderVerdict = (verdict: Verdict): string => {
  const rows = verdict.rows?.length
    ? `<dl class="verdict-rows">${verdict.rows
        .map(
          ([label, value]) =>
            `<div><dt>${escapeHtml(label)}</dt><dd class="mono">${escapeHtml(value)}</dd></div>`
        )
        .join('')}</dl>`
    : '';
  const detail = verdict.detail ? `<p class="verdict-detail">${escapeHtml(verdict.detail)}</p>` : '';
  // No aria-live here: this node is recreated on every render, which screen
  // readers don't reliably announce. The persistent `announcer` does that job.
  return `
    <div class="verdict" data-kind="${verdict.kind}">
      <p class="verdict-head"><span class="verdict-icon" aria-hidden="true">${ICONS[verdict.kind]}</span>${escapeHtml(verdict.headline)}</p>
      ${detail}
      ${rows}
    </div>
  `;
};

const renderBiasViz = (viz: { zero: number; one: number } | null): string => {
  if (!viz) {
    return '';
  }
  const bar = (label: string, fraction: number): string => {
    const pct = (fraction * 100).toFixed(1);
    return `
      <div class="bias-row">
        <span class="bias-label">P(first output byte is odd | m=${escapeHtml(label)})</span>
        <span class="bias-track"><span class="bias-fill" style="width:${pct}%"></span></span>
        <span class="bias-value mono">${pct}%</span>
      </div>`;
  };
  return `
    <figure class="bias-viz" aria-label="Frequency that the first output byte is odd, for commitments to 0 versus 1">
      ${bar('0', viz.zero)}
      ${bar('1', viz.one)}
      <figcaption>This samples one bit (the low bit of C's first byte). Near-equal bars are consistent with hiding, but one statistic in a finite sample cannot prove the full commitment hides the message.</figcaption>
    </figure>`;
};

const renderBindingTally = (tries: number): string => {
  if (tries <= 0) {
    return '';
  }
  return `
    <div class="binding-tally" role="group" aria-label="Fixed-commitment trial tally">
      <p>You have tested <strong class="mono">${tries.toLocaleString()}</strong> candidate openings across all batches.</p>
    </div>`;
};

const renderHidingContrast = (mode: 'normal' | 'infinite' | null): string => {
  if (mode === null) {
    return '';
  }
  const infinite = mode === 'infinite';
  return `
    <!-- role="group" is load-bearing: aria-labelledby is PROHIBITED on a
         role-less div, so without it assistive tech drops this panel's name
         entirely. axe files that under "incomplete", not "violations". -->
    <div class="hiding-contrast" role="group" aria-labelledby="hiding-contrast-heading">
      <h4 id="hiding-contrast-heading">Two kinds of hidden: computational vs information-theoretic</h4>
      <div class="contrast-grid">
        <div class="contrast-card ${infinite ? 'is-broken' : ''}" data-prim="hash">
          <p class="contrast-title">SHA-256 hash commitment</p>
          <p class="contrast-kind">Computational hiding</p>
          <p class="contrast-body">
            With a fresh secret 256-bit salt, testing candidate openings is infeasible
            for a bounded attacker. Hash collisions and alternate openings can exist;
            the digest does not identify a unique original message.
          </p>
          <p class="contrast-status">
            <span class="contrast-badge ${infinite ? 'badge-broken' : 'badge-safe'}" aria-hidden="true">${infinite ? '✕' : '✓'}</span>
            <span>${infinite
              ? 'Against UNLIMITED compute: no unconditional hiding guarantee — candidates can be enumerated, but a matching opening need not be the original.'
              : 'Against a real (bounded) attacker: safe — inverting SHA-256 is infeasible.'}</span>
          </p>
        </div>
        <div class="contrast-card" data-prim="pedersen">
          <p class="contrast-title">Pedersen commitment</p>
          <p class="contrast-kind">Information-theoretic hiding</p>
          <p class="contrast-body">
            <code>r·G</code> is a uniform, one-time pad over the whole group, so
            <code>C = r·G + m·H</code> is equally likely for <em>every</em> message
            <code>m</code> (each with its own <code>r</code>). <code>C</code> literally
            carries zero information about <code>m</code>.
          </p>
          <p class="contrast-status">
            <span class="contrast-badge badge-safe" aria-hidden="true">✓</span>
            <span>${infinite
              ? 'Against UNLIMITED compute: STILL perfectly hidden — no amount of computation helps.'
              : 'Against a real attacker: perfectly hidden, with margin to spare.'}</span>
          </p>
        </div>
      </div>
      <div class="button-row">
        <button id="e3-attacker-toggle" type="button" aria-pressed="${infinite}">
          ${infinite ? 'Restore a real (bounded) attacker' : 'Unleash an infinite-compute attacker'}
        </button>
      </div>
      <p class="hint">${infinite
        ? 'With unbounded compute, the hash construction has no general perfect-hiding guarantee; enumeration of candidate openings does not uniquely reveal the original. Pedersen remains perfectly hiding with a uniform scalar.'
        : 'Toggle to simulate an attacker with unlimited computation and see which primitive still hides.'}</p>
    </div>`;
};

/** One jump link per exhibit, numbered in page order, Challenge last. */
const EXHIBIT_STRIP = `
      <nav class="exhibit-strip" aria-label="Exhibits">
        <ol role="list">
          <li><a class="exhibit-strip-item" href="#exhibit-1"><span class="exhibit-strip-num" aria-hidden="true">01</span> Commit, Open, and Try to Cheat</a></li>
          <li><a class="exhibit-strip-item" href="#exhibit-2"><span class="exhibit-strip-num" aria-hidden="true">02</span> Binding, Quantified</a></li>
          <li><a class="exhibit-strip-item" href="#exhibit-3"><span class="exhibit-strip-num" aria-hidden="true">03</span> Hiding (and How It Breaks)</a></li>
          <li><a class="exhibit-strip-item" href="#exhibit-4"><span class="exhibit-strip-num" aria-hidden="true">04</span> Pedersen &amp; the Homomorphic Superpower</a></li>
          <li><a class="exhibit-strip-item" href="#exhibit-5"><span class="exhibit-strip-num" aria-hidden="true">05</span> Sealed-Bid Auction</a></li>
          <li><a class="exhibit-strip-item" href="#exhibit-6"><span class="exhibit-strip-num" aria-hidden="true">06</span> Where Commitments Appear</a></li>
          <li><a class="exhibit-strip-item" href="#challenge"><span class="exhibit-strip-num" aria-hidden="true">07</span> Challenge</a></li>
        </ol>
      </nav>`;

/** The strip underlines the exhibit being read: the last one whose top has passed
 * just under the sticky top bar (each target's scroll-margin-top is 5rem). The
 * strip is re-rendered with #app, so this runs after every render and on scroll. */
const markCurrentExhibit = (): void => {
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('.exhibit-strip-item'));
  let current = -1;
  links.forEach((link, index) => {
    const target = document.getElementById(link.hash.slice(1));
    if (target && target.getBoundingClientRect().top <= 96) current = index;
  });
  links.forEach((link, index) => {
    if (index === current) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  });
};

const render = (announceText?: string): void => {
  // Preserve keyboard focus across the full innerHTML replacement: capture the
  // focused control's id beforehand and restore it afterward.
  const activeId = document.activeElement instanceof HTMLElement ? document.activeElement.id : '';
  app.innerHTML = `
    <main class="shell" id="main-content">
      <header class="cl-hero">
        <div class="cl-hero-main">
          <h1 class="cl-hero-title">Commitment Schemes</h1>
          <p class="cl-hero-sub">Commit · Open · Verify — hiding + binding</p>
          <p class="cl-hero-desc">Build live SHA-256 hash and Pedersen commitments, publish them, then try to cheat the open to feel where binding and hiding hold or break.</p>
        </div>
        <aside class="cl-hero-why" aria-label="Why it matters">
          <span class="cl-hero-why-label">WHY IT MATTERS</span>
          <p class="cl-hero-why-text">Commitments underpin sealed-bid auctions, coin flips, and zero-knowledge proofs — anywhere you must lock in a value before revealing it. A broken scheme lets a cheater change their answer after seeing yours, or leak the secret early.</p>
        </aside>
      </header>

      <p class="challenge-callout"><a href="#challenge">🎯 Challenge — write your own attack in Python and measure it →</a></p>
${EXHIBIT_STRIP}

      <div class="primer-card">
        <div class="primer">
          <!-- Same reason as .hiding-contrast: aria-label on a role-less div is
               prohibited and silently discarded. role="group" makes the name real. -->
          <div class="primer-flow" role="group" aria-label="Commitment lifecycle">
            <span class="flow-step"><span class="flow-num">1</span> Commit <code>C = f(m, r)</code></span>
            <span class="flow-arrow" aria-hidden="true">→</span>
            <span class="flow-step"><span class="flow-num">2</span> Publish <code>C</code></span>
            <span class="flow-arrow" aria-hidden="true">→</span>
            <span class="flow-step"><span class="flow-num">3</span> Open <code>(m, r)</code></span>
            <span class="flow-arrow" aria-hidden="true">→</span>
            <span class="flow-step"><span class="flow-num">4</span> Verify</span>
          </div>
          <div class="primer-props">
            <p><strong>Binding</strong> — finding a different valid opening is computationally hard in these schemes.</p>
            <p><strong>Hiding</strong> — before you open, the commitment should keep the message secret under its stated assumptions.</p>
          </div>
          <dl class="legend">
            <div><dt class="mono">m</dt><dd>the message you commit to</dd></div>
            <div><dt class="mono">r</dt><dd>random blinding factor (the secret salt)</dd></div>
            <div><dt class="mono">C</dt><dd>the published commitment</dd></div>
            <div><dt class="mono">G, H</dt><dd>curve points with no known discrete-log relation (Pedersen)</dd></div>
          </dl>
        </div>
      </div>

      <section class="exhibit" id="exhibit-1" aria-labelledby="exhibit-1-heading">
        <h2 id="exhibit-1-heading">Exhibit 1 — Commit, Open, and Try to Cheat</h2>
        <p>
          Alice seals a value for Bob with <code>C = SHA-256(r ‖ m)</code>, publishes <code>C</code>, then later
          reveals <code>(m, r)</code>. Bob re-hashes and checks. <strong>Try opening to a different message</strong>
          than you committed — watch Bob reject it. That rejection is consistent with binding: this altered opening fails. Binding itself means that finding <em>any</em> two different valid openings of one commitment is computationally hard.
        </p>
        <p class="equation">C = SHA-256( r ‖ m )</p>
        <div class="controls-grid">
          <label for="e1-message">Message to commit (m)
            <input id="e1-message" type="text" value="42" />
          </label>
        </div>
        <div class="button-row">
          <button id="e1-commit" type="button">1. Commit &amp; publish</button>
        </div>
        <div class="envelope ${state.hashOpen?.opened ? 'opened' : 'sealed'}">
          <div class="envelope-row"><span class="env-label">Committer</span><span>Alice</span></div>
          <div class="envelope-row"><span class="env-label">Published C</span><span class="mono">${state.hashOpen ? escapeHtml(truncate(state.hashOpen.commitmentHex, 40)) : 'nothing sealed yet'}</span></div>
          <div class="envelope-row"><span class="env-label">Verifier</span><span>Bob</span></div>
        </div>
        ${
          state.hashOpen
            ? `
          <div class="controls-grid open-grid">
            <label for="e1-reveal">Message Alice reveals at open time
              <input id="e1-reveal" type="text" value="${escapeHtml(state.hashOpen.message)}" />
            </label>
          </div>
          <p class="hint">The blinding factor <code>r</code> is fixed at commit time and revealed as-is. Change the message above to attempt a cheat.</p>
          <div class="button-row">
            <button id="e1-open" type="button">2. Open &amp; verify</button>
          </div>`
            : ''
        }
        ${renderVerdict(state.e1Verdict)}
      </section>

      <section class="exhibit" id="exhibit-2" aria-labelledby="exhibit-2-heading">
        <h2 id="exhibit-2-heading">Exhibit 2 — Binding, Quantified</h2>
        <p>
          If both openings can be chosen freely, finding any two that share a SHA-256 digest is a
          generic collision search with a birthday benchmark of about <strong>2¹²⁸ hashes</strong>.
          This exercise fixes one commitment and its blinder for each batch, then tests alternative
          messages against that commitment. A new batch starts with a new commitment.
          The tally counts trials across batches. A batch with no matching opening does not prove binding.
        </p>
        <p class="equation">find (m, r) ≠ (m′, r′) such that SHA-256(r ‖ m) = SHA-256(r′ ‖ m′)</p>
        <div class="button-row">
          <button id="e2-binding" type="button">Test alternative openings (batch of 3,000)</button>
        </div>
        ${renderBindingTally(state.e2Tries)}
        ${renderVerdict(state.e2Verdict)}
      </section>

      <section class="exhibit" id="exhibit-3" aria-labelledby="exhibit-3-heading">
        <h2 id="exhibit-3-heading">Exhibit 3 — Hiding (and How It Breaks)</h2>
        <p>
          A commitment should keep its value hidden before opening under its stated assumptions. Below:
          commit to <code>0</code> and <code>1</code> many times and measure
          whether an observer could tell them apart.
        </p>
        <p class="equation">C(0) ≈ᶜ C(1) &nbsp;—&nbsp; computationally indistinguishable to a bounded observer</p>
        <div class="button-row">
          <button id="e3-run" type="button">Run indistinguishability test</button>
        </div>
        ${renderBiasViz(state.hidingViz)}
        ${renderVerdict(state.e3Hiding)}
        ${renderHidingContrast(state.hidingContrast)}

        <hr class="exhibit-divider" />
        <h3>What happens if you drop <code>r</code>?</h3>
        <p>
          Without a blinding factor the commitment is just <code>SHA-256(m)</code> — deterministic. If the set of
          possible messages is small, an attacker simply hashes every candidate and matches. This is why
          <strong>unblinded hash commitments are not hiding</strong>.
        </p>
        <p class="equation equation-danger">C = SHA-256( m ) &nbsp;←&nbsp; no r, no hiding</p>
        <div class="controls-grid">
          <label for="e3-broken-message">Secret value (try a common word)
            <input id="e3-broken-message" type="text" value="yes" />
          </label>
        </div>
        <div class="button-row">
          <button id="e3-broken-commit" type="button">Commit without blinding</button>
          <button id="e3-dictionary" type="button">Run dictionary attack</button>
        </div>
        ${renderVerdict(state.e3Broken)}
      </section>

      <section class="exhibit" id="exhibit-4" aria-labelledby="exhibit-4-heading">
        <h2 id="exhibit-4-heading">Exhibit 4 — Pedersen &amp; the Homomorphic Superpower</h2>
        <p>
          Pedersen commitments live on the P-256 curve: <code>C = r·G + m·H</code> (finite-field point arithmetic, computed
          live). Their magic: you can <strong>add commitments without opening them</strong>, and the sum opens to the
          sum of the values. This underpins private tallies, MPC, and range proofs.
        </p>
        <p class="equation">C(m₁,r₁) + C(m₂,r₂) = C(m₁+m₂, r₁+r₂)</p>
        <div class="callout callout-binding" role="note" aria-label="Why the H generator must have an unknown discrete log">
          <p class="callout-title">Why binding actually holds here</p>
          <p>
            Binding rests on one requirement: <strong>nobody may know the discrete log of <code>H</code> base <code>G</code></strong>.
            If a committer knew a scalar <code>s</code> with <code>H = s·G</code>, then
            <code>C = r·G + m·H = (r + s·m)·G</code>, and they could open the same <code>C</code> to a second
            message <code>m′</code> by picking <code>r′ = r + s·(m − m′)</code> — binding would be broken.
            This demo derives <code>H</code> from a public hash label rather than a known scalar.
            The relation <code>H = s·G</code> exists mathematically on this prime-order curve, but finding
            <code>s</code> is assumed hard. The try-and-increment teaching method is not the RFC 9380
            hash-to-curve suite; do not use this implementation in production.
          </p>
        </div>
        <div class="controls-grid">
          <label for="e4-m1">m₁
            <input id="e4-m1" type="number" value="${escapeHtml(state.pedersenDrafts.m1)}" min="0" />
          </label>
          <label for="e4-m2">m₂
            <input id="e4-m2" type="number" value="${escapeHtml(state.pedersenDrafts.m2)}" min="0" />
          </label>
        </div>
        <div class="button-row">
          <button id="e4-commit-open" type="button">Commit &amp; open m₁</button>
          <button id="e4-homomorphic" type="button">Add commitments &amp; verify</button>
        </div>
        ${renderVerdict(state.e4Open)}
        ${renderVerdict(state.e4Homomorphic)}
        ${state.e4Viz ? renderHomomorphismSvg({ m: state.e4Viz.m1, r: 1 }, { m: state.e4Viz.m2, r: 2 }) : ''}
      </section>

      <section class="exhibit" id="exhibit-5" aria-labelledby="exhibit-5-heading">
        <h2 id="exhibit-5-heading">Exhibit 5 — Sealed-Bid Auction</h2>
        <p>
          Commitments make fair auctions possible. Every bidder publishes a commitment <em>first</em>; only then does
          everyone reveal. Binding stops a bidder changing a committed bid, but a bidder may refuse to open;
          a real auction needs explicit non-reveal rules and deadlines.
        </p>
        <p>Enter each bid in whole units using digits 0–9. These fields are drafts for the next publication.
          Reveal checks the most recently published bids. Equal highest bids share first place.</p>
        <div class="controls-grid">
          ${AUCTION_BIDDERS.map((name) => `
            <label for="e5-bid-${name.toLowerCase()}">${name} bid
              <input id="e5-bid-${name.toLowerCase()}" type="text" inputmode="numeric" pattern="[0-9]+" value="${escapeHtml(state.auctionDrafts[name])}" />
            </label>`).join('')}
        </div>
        <div class="button-row">
          <button id="e5-commit" type="button" ${state.auctionBusy ? 'disabled' : ''}>1. Publish commitments</button>
          <button id="e5-reveal" type="button" ${state.auctionBusy ? 'disabled' : ''}>2. Reveal &amp; verify</button>
        </div>
        <div class="table-wrap" role="region" aria-label="Auction results" tabindex="0">
          <table>
            <caption class="sr-only">Sealed bid auction commitments and results</caption>
            <thead><tr><th scope="col">Bidder</th><th scope="col">Commitment</th><th scope="col">Bid</th></tr></thead>
            <tbody>
              ${
                state.auctionCommitted.length
                  ? state.auctionCommitted
                      .map(
                        (entry) =>
                          `<tr><td>${escapeHtml(entry.bidder)}</td><td class="mono">${escapeHtml(truncate(entry.commitmentHex, 24))}</td><td>${
                            state.auctionRevealed ? entry.bid : '🔒 sealed'
                          }</td></tr>`
                      )
                      .join('')
                  : '<tr><td colspan="3">No commitments published yet.</td></tr>'
              }
            </tbody>
          </table>
        </div>
        ${renderVerdict(state.auctionVerdict)}

        <hr class="exhibit-divider" />
        <h3>Coin flip: a committed bit can still be withheld</h3>
        <p>Bob commits to bit <code>b</code>, Alice chooses <code>a</code> after the commitment, then Bob opens.
          The result is <code>a ⊕ b</code>. If Bob dislikes the result, he can refuse to reveal. Such an abort
          must be recorded; it is not a successful flip. Choose both bits to inspect all four cases.</p>
        <div class="controls-grid">
          <label for="coin-bob">Bob’s bit, chosen before committing
            <select id="coin-bob" ${state.coinCommitment ? 'disabled' : ''}>
              <option value="0">0</option><option value="1">1</option>
            </select>
          </label>
        </div>
        <div class="button-row">${state.coinCommitment
          ? '<button id="coin-reset" type="button">Start another round</button>'
          : '<button id="coin-commit" type="button">1. Bob commits</button>'}</div>
        ${state.coinCommitment ? `<p class="mono">Published SHA-256 commitment: ${escapeHtml(truncate(state.coinCommitment.commitmentHex, 40))}</p>
          <p>Bob’s bit is sealed. Alice can now choose hers.</p>
          ${!state.coinResolved ? `<div class="button-row">
            <button id="coin-alice-0" type="button">2. Alice chooses 0</button>
            <button id="coin-alice-1" type="button">2. Alice chooses 1</button>
          </div>` : ''}` : ''}
        ${state.aliceBit !== null ? `<p>Alice chose ${state.aliceBit}.</p>
          ${!state.coinResolved ? `<p>Bob can open, try changing his bit, or selectively withhold.</p>
          <div class="button-row">
            <button id="coin-honest" type="button">3. Open honestly</button>
            <button id="coin-change" type="button">3. Try a changed bit</button>
            <button id="coin-selective" type="button">3. Open only if result is 0</button>
          </div>` : ''}` : ''}
        ${renderVerdict(state.coinVerdict)}
        <p>Recorded rounds: result 0 = ${state.coinTally.zero}; result 1 = ${state.coinTally.one};
          aborted = ${state.coinTally.abort}; rejected openings = ${state.coinTally.rejected}.</p>
        <div class="table-wrap" role="region" aria-label="All bit pairs under selective abort" tabindex="0">
          <table><caption>All four possible bit pairs if Bob reveals only result 0</caption>
            <thead><tr><th scope="col">Bob</th><th scope="col">Alice</th><th scope="col">Honest result</th><th scope="col">Selective action</th></tr></thead>
            <tbody>${selectiveAbortCases().map((item) => `<tr><td>${item.bob}</td><td>${item.alice}</td><td>${item.honestOutcome}</td><td>${item.selectiveOutcome === null ? 'Abort' : 'Open: 0'}</td></tr>`).join('')}</tbody>
          </table>
        </div>
        <p class="hint">Only completed rounds show 0 under that strategy; half of the four equally likely bit pairs abort when both choices are uniform and independent.
          The commit does not force participation through reveal. For fairness, a protocol must decide what an
          abort means; simply rerunning until Bob likes the result biases accepted outcomes.</p>
      </section>

      <section class="exhibit" id="exhibit-6" aria-labelledby="exhibit-6-heading">
        <h2 id="exhibit-6-heading">Exhibit 6 — Where Commitments Appear</h2>
        <p>The same two primitives you just used show up across the crypto-lab portfolio.</p>
        <nav class="map-grid" aria-label="Related crypto labs">
          <a class="map-card" href="https://systemslibrarian.github.io/crypto-lab-vss-gate/" target="_blank" rel="noreferrer">
            <h3>VSS Gate</h3><p>Feldman/Pedersen commitments for share verification.</p>
          </a>
          <a class="map-card" href="https://systemslibrarian.github.io/crypto-lab-frost-threshold/" target="_blank" rel="noreferrer">
            <h3>FROST Threshold</h3><p>Nonce commitments in threshold signing rounds.</p>
          </a>
          <a class="map-card" href="https://systemslibrarian.github.io/crypto-lab-zk-proof-lab/" target="_blank" rel="noreferrer">
            <h3>ZK Proof Lab</h3><p>Fiat-Shamir uses commitment-style transcript binding.</p>
          </a>
          <a class="map-card" href="https://systemslibrarian.github.io/crypto-lab-garbled-gate/" target="_blank" rel="noreferrer">
            <h3>Garbled Gate</h3><p>Oblivious transfer commitments for input consistency.</p>
          </a>
          <a class="map-card" href="https://systemslibrarian.github.io/crypto-lab-snark-arena/" target="_blank" rel="noreferrer">
            <h3>SNARK Arena</h3><p>Polynomial commitments in succinct proofs.</p>
          </a>
        </nav>
      </section>
      <aside class="exhibit" aria-label="Sources and implementation limits">
        <h2>Sources and limits</h2>
        <p><a href="https://crypto.stanford.edu/~dabo/cryptobook/" target="_blank" rel="noreferrer">Boneh and Shoup, <cite>A Graduate Course in Applied Cryptography</cite>, version 0.6 (2023), §3.12</a> discusses commitment-based coin flipping and aborts. <a href="https://www.rfc-editor.org/rfc/rfc9380.html" target="_blank" rel="noreferrer">RFC 9380 (2023)</a> explains why try-and-increment is not a recommended production hash-to-curve method.</p>
        <p>This is educational P-256 arithmetic. Pedersen’s perfect hiding assumes a uniformly random blinding scalar; binding assumes computing the discrete-log relation is hard. The browser implementation has not been audited.</p>
      </aside>
    </main>
  `;

  bindEvents();
  markCurrentExhibit();

  if (activeId) {
    document.getElementById(activeId)?.focus();
  }
  if (announceText) {
    announce(announceText);
  }
};

const bindEvents = (): void => {
  /* --- Exhibit 1: commit / open / cheat --- */
  document.querySelector<HTMLButtonElement>('#e1-commit')?.addEventListener('click', async () => {
    const message = document.querySelector<HTMLInputElement>('#e1-message')?.value ?? '';
    const r = randomBlindingFactor();
    const commitment = await commitHash(message, r);
    state.hashOpen = {
      message,
      blindingHex: bytesToHex(r),
      commitmentHex: bytesToHex(commitment),
      opened: false
    };
    state.e1Verdict = {
      kind: 'info',
      headline: 'Sealed. Commitment published to Bob.',
      detail: 'Bob now holds C; a fresh secret salt keeps testing candidate messages infeasible for a bounded attacker. Open honestly to verify — or change the revealed message to try to cheat.',
      rows: [
        ['Committed m', message],
        ['Blinding r', truncate(state.hashOpen.blindingHex, 40)],
        ['Published C', truncate(state.hashOpen.commitmentHex, 40)]
      ]
    };
    render(state.e1Verdict.headline);
  });

  document.querySelector<HTMLButtonElement>('#e1-open')?.addEventListener('click', async () => {
    if (!state.hashOpen) {
      return;
    }
    const revealed = document.querySelector<HTMLInputElement>('#e1-reveal')?.value ?? '';
    const r = hexToBytes(state.hashOpen.blindingHex);
    const verified = await verifyHashOpening(revealed, r, hexToBytes(state.hashOpen.commitmentHex));
    const tampered = revealed !== state.hashOpen.message;

    state.hashOpen = { ...state.hashOpen, opened: true };
    state.e1Verdict = verified
      ? {
          kind: 'ok',
          headline: 'Bob accepts the opening.',
          detail: 'SHA-256(r ‖ revealed message) equals the published C, so Bob accepts this opening. Computational binding says a different valid opening should be infeasible to find, not that none can exist.',
          rows: [
            ['Revealed m', revealed],
            ['Recomputed C', truncate(state.hashOpen.commitmentHex, 40)]
          ]
        }
      : {
          kind: 'fail',
          headline: tampered ? 'Bob rejects — cheating detected.' : 'Bob rejects the opening.',
          detail: tampered
            ? `You committed "${state.hashOpen.message}" but tried to open "${revealed}". Here the changed message hashes to a different C, so verification fails. This illustrates computational binding; finding an alternate valid opening is assumed hard.`
            : 'The recomputed commitment does not match C.',
          rows: [
            ['Committed m', state.hashOpen.message],
            ['Tried to reveal', revealed]
          ]
        };
    render(state.e1Verdict.headline);
  });

  /* --- Exhibit 2: binding --- */
  document.querySelector<HTMLButtonElement>('#e2-binding')?.addEventListener('click', async () => {
    state.e2Verdict = { kind: 'pending', headline: 'Testing alternatives against this batch’s commitment…' };
    render(state.e2Verdict.headline);
    const run = await runBindingAttempt('commit-me', 3000);
    state.e2Tries += run.tries;
    state.e2Verdict = {
      kind: run.foundCollision ? 'fail' : 'info',
      headline: run.foundCollision
        ? 'Collision found — binding broken!'
        : `Still no colliding opening (${state.e2Tries.toLocaleString()} tried so far).`,
      detail: run.foundCollision
        ? 'A second opening produced the same commitment.'
        : 'No candidate in this batch matched its fixed commitment. Another batch uses a fresh commitment. This result illustrates verification under the SHA-256 collision-resistance assumption.',
      rows: [
        ['This batch’s commitment', truncate(run.originalCommitmentHex, 40)],
        ['Total messages tried', state.e2Tries.toLocaleString()],
        ['Collisions found', String(run.foundCollision ? 1 : 0)]
      ]
    };
    render(state.e2Verdict.headline);
  });

  /* --- Exhibit 3: hiding + broken construction --- */
  document.querySelector<HTMLButtonElement>('#e3-run')?.addEventListener('click', async () => {
    state.e3Hiding = { kind: 'pending', headline: 'Sampling commitments…' };
    render(state.e3Hiding.headline);
    const c0 = await commitHash('0', randomBlindingFactor());
    const c1 = await commitHash('1', randomBlindingFactor());
    const stats = await runHidingStats(512);
    state.hidingViz = { zero: stats.bit1BiasZero, one: stats.bit1BiasOne };
    if (state.hidingContrast === null) {
      state.hidingContrast = 'normal';
    }
    const indistinguishable = stats.absBiasDelta < 0.1;
    state.e3Hiding = {
      kind: indistinguishable ? 'ok' : 'info',
      headline: indistinguishable
        ? 'These one-bit samples look similar.'
        : 'Sampling noise this run; rerun for a tighter result.',
      detail: `Across ${stats.samples} fresh commitments each, the chance the first output byte's low bit is 1 was ${(stats.bit1BiasZero * 100).toFixed(1)}% for m=0 and ${(stats.bit1BiasOne * 100).toFixed(1)}% for m=1. The observed gap is ${(stats.absBiasDelta * 100).toFixed(1)}%. One bit and a finite sample cannot establish that all commitments hide their messages.`,
      rows: [
        ['A sample C(0)', truncate(bytesToHex(c0), 40)],
        ['A sample C(1)', truncate(bytesToHex(c1), 40)],
        ['Bias gap |Δ|', stats.absBiasDelta.toFixed(4)]
      ]
    };
    render(state.e3Hiding.headline);
  });

  document.querySelector<HTMLButtonElement>('#e3-attacker-toggle')?.addEventListener('click', () => {
    state.hidingContrast = state.hidingContrast === 'infinite' ? 'normal' : 'infinite';
    render(
      state.hidingContrast === 'infinite'
        ? 'Unbounded attacker: hash commitments have no general perfect-hiding guarantee; uniform Pedersen commitments remain perfectly hiding.'
        : 'Bounded attacker restored: both commitments hide.'
    );
  });

  document.querySelector<HTMLButtonElement>('#e3-broken-commit')?.addEventListener('click', async () => {
    const msg = document.querySelector<HTMLInputElement>('#e3-broken-message')?.value ?? 'yes';
    const c = await brokenCommitNoBlinding(msg);
    state.brokenCommitHex = bytesToHex(c);
    state.e3Broken = {
      kind: 'info',
      headline: 'Unblinded commitment built — now attack it.',
      detail: 'This is just SHA-256(message) with no secret salt. Run the dictionary attack to see how fast it falls.',
      rows: [['C = SHA-256(m)', truncate(state.brokenCommitHex, 40)]]
    };
    render(state.e3Broken.headline);
  });

  document.querySelector<HTMLButtonElement>('#e3-dictionary')?.addEventListener('click', async () => {
    if (!state.brokenCommitHex) {
      state.e3Broken = { kind: 'info', headline: 'Build the unblinded commitment first.' };
      render(state.e3Broken.headline);
      return;
    }
    const dict = ['no', 'yes', '0', '1', 'true', 'false', 'alice', 'bob', 'carol', '42'];
    const recovered = await dictionaryAttackBrokenCommit(state.brokenCommitHex, dict);
    state.e3Broken = recovered.recoveredMessage
      ? {
          kind: 'fail',
          headline: `Secret recovered: "${recovered.recoveredMessage}".`,
          detail: `The attacker hashed candidates one by one and matched yours after ${recovered.attempts} guess${recovered.attempts === 1 ? '' : 'es'}. With no blinding factor, a small message space offers no hiding at all. A random r would have made this attack hopeless.`,
          rows: [
            ['Dictionary size', String(dict.length)],
            ['Guesses to break', String(recovered.attempts)]
          ]
        }
      : {
          kind: 'info',
          headline: 'Not in this dictionary — but still not hiding.',
          detail: `Your value was not among the ${dict.length} common candidates, but the commitment is still deterministic: any attacker who guesses the right message space recovers it. Try a value like "yes" or "42".`
        };
    render(state.e3Broken.headline);
  });

  /* --- Exhibit 4: Pedersen --- */
  document.querySelector<HTMLButtonElement>('#e4-commit-open')?.addEventListener('click', async () => {
    const m = BigInt(document.querySelector<HTMLInputElement>('#e4-m1')?.value ?? '0');
    const commit = await commitPedersen(m);
    const ok = await verifyPedersenOpening(commit);
    state.e4Open = {
      kind: ok ? 'ok' : 'fail',
      headline: ok ? `Opened m₁ = ${m} and the point checks out.` : 'Opening failed.',
      detail: ok
        ? 'Bob recomputes r·G + m·H from the revealed scalars and gets the published point. H is mathematically a multiple of G, but finding its scalar relation is assumed hard. Other mathematical openings exist; constructing one for a different message would break computational binding.'
        : 'The recomputed curve point did not match.',
      rows: [
        ['Commitment C', truncate(pointToHex(commit.commitment), 56)],
        ['Message scalar m', commit.messageScalar.toString()]
      ]
    };
    render(state.e4Open.headline);
  });

  document.querySelector<HTMLButtonElement>('#e4-homomorphic')?.addEventListener('click', async () => {
    const m1 = BigInt(document.querySelector<HTMLInputElement>('#e4-m1')?.value ?? '0');
    const m2 = BigInt(document.querySelector<HTMLInputElement>('#e4-m2')?.value ?? '0');
    const c1 = await commitPedersen(m1);
    const c2 = await commitPedersen(m2);
    const homo = await verifyHomomorphicProperty(c1, c2);
    state.e4Viz = homo.ok ? { m1: Number(m1), m2: Number(m2) } : null;
    state.e4Homomorphic = {
      kind: homo.ok ? 'ok' : 'fail',
      headline: homo.ok
        ? `Adding the two commitments opens to ${m1} + ${m2} = ${(m1 + m2).toString()}.`
        : 'Homomorphic check failed.',
      detail: homo.ok
        ? 'The sum of the two commitment points equals a fresh commitment to the summed value and summed blinding — proven on the live curve. No value was ever opened to compute the total.'
        : 'The point sum did not match a commitment to the summed values.',
      rows: [
        ['Sum of messages', homo.sumMessage.toString()],
        ['C₁ + C₂ point', truncate(pointToHex(homo.left), 56)],
        ['C(m₁+m₂) point', truncate(pointToHex(homo.right), 56)]
      ]
    };
    render(state.e4Homomorphic.headline);
  });

  /* Keep the Pedersen messages across re-renders, so open-then-add uses the values the student set. */
  for (const key of ['m1', 'm2'] as const) {
    const input = document.querySelector<HTMLInputElement>(`#e4-${key}`)!;
    input.addEventListener('input', () => { state.pedersenDrafts[key] = input.value; });
  }

  /* --- Exhibit 5: auction --- */
  for (const name of AUCTION_BIDDERS) {
    const input = document.querySelector<HTMLInputElement>(`#e5-bid-${name.toLowerCase()}`)!;
    input.addEventListener('input', () => { state.auctionDrafts[name] = input.value; });
  }

  const withAuctionLock = async (action: () => Promise<void>): Promise<void> => {
    if (state.auctionBusy) return;
    state.auctionBusy = true;
    for (const button of document.querySelectorAll<HTMLButtonElement>('#e5-commit, #e5-reveal')) button.disabled = true;
    try {
      await action();
    } catch {
      state.auctionRevealed = false;
      state.auctionVerdict = { kind: 'fail', headline: 'The auction operation did not complete. Please retry.' };
    } finally {
      state.auctionBusy = false;
      render(state.auctionVerdict.headline);
    }
  };

  document.querySelector<HTMLButtonElement>('#e5-commit')?.addEventListener('click', () => withAuctionLock(async () => {
    const drafts = { ...state.auctionDrafts };
    const invalid = AUCTION_BIDDERS.filter((name) => !/^[0-9]+$/.test(drafts[name]));
    if (invalid.length) {
      state.auctionVerdict = {
        kind: 'fail', headline: 'No new bids were published.',
        detail: `Enter a non-negative whole number using digits 0–9 for ${invalid.join(', ')}.`
      };
      return;
    }
    const committed: AuctionEntry[] = [];
    for (const bidder of AUCTION_BIDDERS) {
      const bid = BigInt(drafts[bidder]);
      const r = randomBlindingFactor();
      const commitment = await commitHash(String(bid), r);
      committed.push({ bidder, bid, blindingHex: bytesToHex(r), commitmentHex: bytesToHex(commitment) });
    }
    state.auctionCommitted = committed;
    state.auctionRevealed = false;
    state.auctionVerdict = {
      kind: 'info',
      headline: 'All three bids are sealed before reveal.',
      detail: 'Each bid is hidden behind its own commitment under the hash and fresh-salt assumptions. The bids cannot be changed after commitment; reveal to verify and find the winner.'
    };
  }));

  document.querySelector<HTMLButtonElement>('#e5-reveal')?.addEventListener('click', () => withAuctionLock(async () => {
    if (!state.auctionCommitted.length) {
      state.auctionVerdict = { kind: 'info', headline: 'Publish commitments first.' };
      return;
    }
    for (const entry of state.auctionCommitted) {
      const ok = await verifyHashOpening(
        String(entry.bid),
        hexToBytes(entry.blindingHex),
        hexToBytes(entry.commitmentHex)
      );
      if (!ok) {
        state.auctionRevealed = false;
        state.auctionVerdict = {
          kind: 'fail',
          headline: 'An opening did not verify.',
          detail: `${entry.bidder}'s revealed bid does not match their commitment.`
        };
        return;
      }
    }
    state.auctionRevealed = true;
    const highest = state.auctionCommitted.reduce((max, entry) => entry.bid > max ? entry.bid : max, 0n);
    const leaders = state.auctionCommitted.filter((entry) => entry.bid === highest).map((entry) => entry.bidder);
    state.auctionVerdict = {
      kind: 'ok',
      headline: leaders.length === 1
        ? `Winner: ${leaders[0]} with a bid of ${highest}.`
        : `Tie for first place: ${leaders.join(', ')} with a bid of ${highest} each.`,
      detail: 'Every opening matched its commitment, so the revealed bids match the sealed ones. The commitments stop bid changes, but this toy assumes everyone reveals; withholding still needs a policy.'
    };
  }));

  /* --- Exhibit 5: commit-based coin flip and selective abort --- */
  document.querySelector<HTMLButtonElement>('#coin-commit')?.addEventListener('click', async () => {
    const bob = Number(document.querySelector<HTMLSelectElement>('#coin-bob')?.value ?? '0') as 0 | 1;
    const r = randomBlindingFactor();
    const commitment = await commitHash(String(bob), r);
    state.coinCommitment = { bob, blindingHex: bytesToHex(r), commitmentHex: bytesToHex(commitment) };
    state.aliceBit = null;
    state.coinResolved = false;
    state.coinVerdict = { kind: 'info', headline: 'Bob published a commitment. Alice chooses next.', detail: 'Bob’s bit is sealed before Alice reveals her choice.' };
    render(state.coinVerdict.headline);
  });

  document.querySelector<HTMLButtonElement>('#coin-reset')?.addEventListener('click', () => {
    state.coinCommitment = null;
    state.aliceBit = null;
    state.coinResolved = false;
    state.coinVerdict = pending('Choose a new bit for Bob, then publish its commitment.');
    render('Ready for another round.');
  });

  for (const bit of [0, 1] as const) {
    document.querySelector<HTMLButtonElement>(`#coin-alice-${bit}`)?.addEventListener('click', () => {
      if (!state.coinCommitment || state.coinResolved) return;
      state.aliceBit = bit;
      state.coinVerdict = { kind: 'info', headline: `Alice chose ${bit}. Bob now decides whether to open.`, detail: 'Any changed opening will be checked against the commitment already published.' };
      render(state.coinVerdict.headline);
    });
  }

  const resolveCoin = async (action: 'honest' | 'change' | 'selective'): Promise<void> => {
    const sealed = state.coinCommitment;
    const alice = state.aliceBit;
    if (!sealed || alice === null || state.coinResolved) return;
    const honestResult = coinOutcome(sealed.bob, alice);
    state.coinResolved = true;
    if (action === 'selective' && honestResult === 1) {
      state.coinTally.abort += 1;
      state.coinVerdict = {
        kind: 'fail',
        headline: 'Bob withheld the opening: aborted round.',
        detail: 'The committed bit would produce result 1, so Bob does not reveal it. Alice cannot verify or accept this as result 0. The abort is recorded separately.'
      };
    } else {
      const revealedBit = action === 'change' ? (1 - sealed.bob) as 0 | 1 : sealed.bob;
      const verified = await verifyHashOpening(String(revealedBit), hexToBytes(sealed.blindingHex), hexToBytes(sealed.commitmentHex));
      if (!verified) {
        state.coinTally.rejected += 1;
        state.coinVerdict = {
          kind: 'fail', headline: 'Changed opening rejected.',
          detail: `Bob sealed ${sealed.bob} but tried to open ${revealedBit}. SHA-256 verification fails; no flipped result is accepted.`
        };
      } else {
        state.coinTally[honestResult === 0 ? 'zero' : 'one'] += 1;
        state.coinVerdict = {
          kind: 'ok', headline: `Verified opening: ${alice} ⊕ ${revealedBit} = ${honestResult}.`,
          detail: action === 'selective'
            ? 'Bob revealed only because the honest result is 0. Repeated selective withholding biases completed rounds toward 0, while aborted rounds remain visible.'
            : 'Bob opened the bit he sealed; Alice verifies the commitment before accepting the result.',
          rows: [['Published C', truncate(sealed.commitmentHex, 40)], ['Revealed blinding r', truncate(sealed.blindingHex, 40)]]
        };
      }
    }
    render(state.coinVerdict.headline);
  };
  document.querySelector<HTMLButtonElement>('#coin-honest')?.addEventListener('click', () => void resolveCoin('honest'));
  document.querySelector<HTMLButtonElement>('#coin-change')?.addEventListener('click', () => void resolveCoin('change'));
  document.querySelector<HTMLButtonElement>('#coin-selective')?.addEventListener('click', () => void resolveCoin('selective'));
};

render();
mountHidingChallenge(app);

/** Links from before the Challenge had its standard name still reach it. */
const redirectLegacyChallengeHash = (): void => {
  if (location.hash !== '#attack-challenge' && location.hash !== '#student-adversary') return;
  history.replaceState(null, '', '#challenge');
  document.getElementById('challenge')?.scrollIntoView({ block: 'start' });
};
redirectLegacyChallengeHash();
window.addEventListener('hashchange', redirectLegacyChallengeHash);

let stripFrame = 0;
window.addEventListener(
  'scroll',
  () => {
    if (stripFrame) return;
    stripFrame = requestAnimationFrame(() => {
      stripFrame = 0;
      markCurrentExhibit();
    });
  },
  { passive: true }
);
markCurrentExhibit();
