import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { auditContrast, formatContrastFailures } from './contrast';
import { auditControlNames, formatControlNameFailures } from './control-names';

const NARROW = { width: 380, height: 844 };
const PHONE = { width: 390, height: 844 };
const kitFile = (name: string): string => readFileSync(new URL(`../python/${name}`, import.meta.url), 'utf8');
const STARTER = kitFile('starters/adversary.py');
const RECOMPUTE = kitFile('solutions/recompute.py');
const SEARCH = kitFile('solutions/blinder_search.py');
/** A program with this body. Its lines are indented once more than they are written here. */
const program = (body: string): string => `def adversary(oracle) -> int:\n${body.split('\n').map((line) => `    ${line}`).join('\n')}\n`;

async function boot(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('.');
  await expect(page.locator('#challenge')).toBeVisible();
  await expect(page.locator('#student-code')).toBeVisible();
}
async function scan(page: Page, state: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 5) })), state).toEqual([]);
  expect(formatContrastFailures(await auditContrast(page)), `${state}: measured contrast`).toEqual([]);
  expect(formatControlNameFailures(await auditControlNames(page)), `${state}: controls named only by placeholder/title`).toEqual([]);
}

/** The Challenge, driven the way a student drives it. */
async function select(page: Page, id: string): Promise<void> {
  await page.locator('#student-exercise').selectOption(id);
}
async function write(page: Page, code: string): Promise<void> {
  await page.locator('#student-code').fill(code);
}
async function loadWorked(page: Page): Promise<void> {
  const disclosure = page.locator('#student-worked');
  if ((await disclosure.getAttribute('open')) === null) await disclosure.locator('summary').click();
  await page.locator('#student-load-worked').click();
}
async function runBatch(page: Page, trials: number): Promise<number> {
  await page.locator('#student-trials').fill(String(trials));
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 180_000 });
  await expect(page.locator('#student-completed')).toHaveText(String(trials));
  await expect(page.locator('#student-errors')).toHaveText('0');
  return Number(await page.locator('#student-wins').textContent());
}
/** Run a program that must be stopped, and check what the page says about it. */
async function expectStopped(page: Page, code: string, words: string): Promise<void> {
  await write(page, code);
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 180_000 });
  await expect(page.locator('#student-state')).toContainText(words);
  await expect(page.locator('#student-completed')).toHaveText('0');
  await expect(page.locator('#student-wins')).toHaveText('0');
  await expect(page.locator('#student-losses')).toHaveText('0');
  await expect(page.locator('#student-errors')).toHaveText('1');
  await expect(page.locator('#student-export')).toBeDisabled();
}
/** How often the program answered 0 and 1 while m0 (b = 0) or m1 (b = 1) was committed. */
async function guesses(page: Page, bit: 0 | 1): Promise<[number, number]> {
  return [Number(await page.locator(`#student-bit${bit}-guess0`).textContent()), Number(await page.locator(`#student-bit${bit}-guess1`).textContent())];
}
const sidewaysScroll = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** How far the top of the Challenge heading is below the sticky top bar, in pixels. */
const headingBelowTopBar = (page: Page): Promise<number> => page.evaluate(() => {
  const bars = [...document.querySelectorAll('body *')].filter((e) => ['sticky', 'fixed'].includes(getComputedStyle(e).position)).map((e) => e.getBoundingClientRect().bottom);
  return document.querySelector('#challenge h2')!.getBoundingClientRect().top - Math.max(0, ...bars);
});

test.describe('Python Challenge', () => {
  test.setTimeout(300_000);

  test('has the standard name, place and order, and loads no Python before Run', async ({ page }) => {
    const pythonRequests: string[] = [];
    page.on('request', (request) => { if (request.url().includes('/pyodide/')) pythonRequests.push(request.url()); });
    await boot(page);
    const callout = page.locator('.cl-hero + .challenge-callout');
    await expect(callout).toHaveText('🎯 Challenge — write your own attack in Python and measure it →');
    await expect(callout.locator('a')).toHaveAttribute('href', '#challenge');
    await expect(page.locator('.exhibit-strip-item').last()).toHaveAttribute('href', '#challenge');
    await expect(page.locator('.exhibit-strip-item').last()).toContainText('Challenge');
    // The Challenge is the last exhibit: only Further reading and the end of the page come after it.
    expect(await page.evaluate(() => {
      const challenge = document.getElementById('challenge')!;
      const after = (selector: string): boolean => Boolean(challenge.compareDocumentPosition(document.querySelector(selector)!) & Node.DOCUMENT_POSITION_FOLLOWING);
      return [document.querySelectorAll('#challenge').length, after('#exhibit-6'), after('#further-reading'), after('.scripture-footer')];
    })).toEqual([1, false, true, true]);
    await expect(page.locator('#challenge h2')).toHaveText('Challenge');
    await expect(page.locator('.challenge-kind')).toHaveText('Distinguish');
    await expect(page.locator('.challenge-level')).toHaveText('Advanced');
    for (const badge of ['.challenge-kind', '.challenge-level']) {
      expect(await page.locator(badge).evaluate((e) => [getComputedStyle(e).borderTopStyle, parseFloat(getComputedStyle(e).borderTopWidth) > 0]), badge).toEqual(['solid', true]);
    }
    await expect(page.locator('#challenge')).toHaveAttribute('data-language', 'python');
    await expect(page.locator('#challenge')).toHaveAttribute('data-runner-release', '2026.12.10.1');
    await expect(page.locator('#challenge')).toHaveAttribute('data-pyodide-version', '314.0.8');
    expect(await page.locator('[data-challenge-part]').evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.challengePart)))
      .toEqual(['title', 'goal', 'intro', 'reference', 'editor', 'execution', 'results', 'solution', 'share', 'kit']);
    // Python only, from the kit's own starter, in all four exercises.
    await expect(page.locator('input[name="student-language"]')).toHaveCount(0);
    await expect(page.locator('#challenge')).not.toContainText(/JavaScript|Uint8Array|await oracle/, { useInnerText: true });
    const ids = ['hide-unsalted', 'hide-short-salt', 'hide-salted', 'hide-pedersen'];
    expect(await page.locator('#student-exercise option').evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value))).toEqual(ids);
    for (const id of ids) {
      await select(page, id);
      await expect(page.locator('#student-code')).toHaveValue(STARTER);
    }
    await expect(page.locator('#student-python-reference')).toContainText('oracle.challenge({"m0": "yes", "m1": "no"})');
    await expect(page.locator('#student-python-reference')).not.toContainText('oracle.encrypt');
    expect(pythonRequests, 'Pyodide files requested before Run').toEqual([]);
  });

  test('the callout, the strip and the old links all reach the panel below the sticky top bar', async ({ page }) => {
    await boot(page);
    for (const link of ['.challenge-callout a', '.exhibit-strip-item[href="#challenge"]']) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.locator(link).click();
      await expect(page).toHaveURL(/#challenge$/);
      await expect(page.locator('#challenge h2')).toBeInViewport();
      expect(await headingBelowTopBar(page), link).toBeGreaterThan(0);
    }
    await expect(page.locator('.exhibit-strip-item[href="#challenge"]')).toHaveAttribute('aria-current', 'true');
    for (const anchor of ['attack-challenge', 'student-adversary', 'challenge']) {
      // On a page that is already open, and as a link from another site.
      for (const open of ['open page', 'new page']) {
        if (open === 'new page') await page.goto('about:blank');
        else await page.evaluate(() => { history.replaceState(null, '', location.pathname); window.scrollTo(0, 0); });
        if (open === 'new page') await page.goto(`#${anchor}`);
        else await page.evaluate((hash) => { location.hash = hash; }, anchor);
        await expect(page, `#${anchor}, ${open}`).toHaveURL(/\/crypto-lab-commit-gate\/#challenge$/);
        await expect(page.locator('#challenge h2'), `#${anchor}, ${open}`).toBeInViewport();
        expect(await headingBelowTopBar(page), `#${anchor}, ${open}`).toBeGreaterThan(0);
      }
    }
  });

  test('the Python kit downloads and holds the programs that the page shows', async ({ page }) => {
    await boot(page);
    const link = page.locator('#student-python-kit a');
    await expect(link).toHaveAttribute('href', 'commit-gate-python-kit.zip');
    const download = page.waitForEvent('download');
    await link.click();
    const path = await (await download).path();
    const zip = await readFile(path);
    expect(zip.subarray(0, 2).toString()).toBe('PK');
    for (const name of ['README.md', 'run_game.py', 'oracle.py', 'starters/adversary.py', 'solutions/recompute.py', 'solutions/blinder_search.py', 'labkit/separate_process.py', 'fixtures/oracle-fixtures.json', 'tests/test_kit.py']) {
      expect(zip.includes(`commit-gate-python-kit/${name}`), name).toBe(true);
    }
  });

  test('worked programs reach their predictions; the control holds', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page);
    await select(page, 'hide-unsalted');
    await loadWorked(page);
    await expect(page.locator('#student-code')).toHaveValue(RECOMPUTE);
    await expect(page.locator('#student-reference-values')).toContainText('Success rate 1: the program wins every game.');
    expect(await runBatch(page, 20)).toBe(20);
    await expect(page.locator('#student-success')).toHaveAttribute('data-value', '1');
    const download = page.waitForEvent('download');
    await page.locator('#student-export').click();
    const path = await (await download).path();
    if (!path) throw new Error('Export did not create a local download.');
    const report = JSON.parse(await readFile(path, 'utf8'));
    expect(report.counts).toMatchObject({ completed: 20, wins: 20, errors: 0 });

    await select(page, 'hide-short-salt');
    await loadWorked(page);
    await expect(page.locator('#student-code')).toHaveValue(SEARCH);
    expect(await runBatch(page, 20)).toBe(20);

    // In these three batches the program can only answer 1, as the page predicts, so it wins
    // exactly the games in which m1 was committed. Binomial(100, 1/2) leaves 26 to 74 with
    // probability 2e-7, so the coin must also fall on both sides.
    for (const [id, code] of [['hide-short-salt', RECOMPUTE], ['hide-salted', SEARCH], ['hide-pedersen', RECOMPUTE]] as const) {
      await select(page, id);
      if (id === 'hide-short-salt') await write(page, code);
      else await loadWorked(page);
      await expect(page.locator('#student-code')).toHaveValue(code);
      if (id !== 'hide-short-salt') await expect(page.locator('#student-reference-values')).toContainText('Success rate 1/2 on average');
      const wins = await runBatch(page, 100);
      const [m0, m1] = [await guesses(page, 0), await guesses(page, 1)];
      expect([m0[0], m1[0]], `${id}: games answered with 0`).toEqual([0, 0]);
      expect([m1[1], m0[1] + m1[1]], `${id}: wins, games`).toEqual([wins, 100]);
      expect(wins, id).toBeGreaterThanOrEqual(26);
      expect(wins, id).toBeLessThanOrEqual(74);
    }
    expect(errors).toEqual([]);
  });

  test('the starter runs in every exercise and wins only the games with m0', async ({ page }) => {
    await boot(page);
    for (const id of ['hide-unsalted', 'hide-short-salt', 'hide-salted', 'hide-pedersen']) {
      await select(page, id);
      await page.locator('#student-reset').click();
      await expect(page.locator('#student-code')).toHaveValue(STARTER);
      const wins = await runBatch(page, 20);
      expect([await guesses(page, 0), await guesses(page, 1)], id).toEqual([[wins, 0], [20 - wins, 0]]);
    }
  });

  test('invalid calls and answers abort the batch', async ({ page }) => {
    await boot(page);
    await select(page, 'hide-unsalted');
    const pair = "oracle.challenge({'m0': 'a', 'm1': 'b'})";
    for (const [code, words] of [
      [program(`${pair}\nreturn 2`), 'must return the number 0 or 1'],
      [program(`${pair}\nreturn "0"`), 'must return the number 0 or 1'],
      [program(pair), 'finished without returning anything'],
      [program("oracle.challenge({'m0': 'a', 'm1': 'a'})\nreturn 0"), 'm0 and m1 must differ.'],
      // Two different strings with the same committed bytes (both lone surrogates encode to EF BF BD).
      [program("oracle.challenge({'m0': '\\ud800', 'm1': '\\udc00'})\nreturn 0"), 'm0 and m1 must differ.'],
      [program("oracle.challenge({'m0': 'a', 'm1': 'b' * 32})\nreturn 0"), 'Each message must be 1 to 31 UTF-8 bytes.'],
      [program("oracle.challenge({'m0': b'a', 'm1': b'b'})\nreturn 0"), 'm0 and m1 must be strings.'],
      [program("oracle.challenge('a', 'b')\nreturn 0"), 'challenge expects one dict: {"m0": ..., "m1": ...}.'],
      [program(`${pair}\ntry:\n    ${pair}\nexcept Exception:\n    pass\nreturn 0`), 'This game commits once.'],
      [program('try:\n    oracle.hash(bytes(65))\nexcept Exception:\n    pass\nreturn 0'), 'hash accepts at most 64 bytes.'],
      [program('oracle.hash([1, 2, 3])\nreturn 0'), 'hash expects bytes.'],
      [program('oracle.hash("yes")\nreturn 0'), 'hash expects bytes.'],
      [program('for i in range(513):\n    oracle.hash(bytes([i % 256]))\nreturn 0'), 'This game allows at most 512 hash calls.'],
      [program('return oracle.bit'), "The oracle has no method 'bit'"],
      [program("raise ValueError('student boom')"), 'student boom'],
      ['def adversary(oracle) -> int\n    return 0\n', 'SyntaxError'],
    ]) await expectStopped(page, code, words);
    // Exactly 512 calls are allowed, and True counts as the answer 1.
    await write(page, program('for i in range(512):\n    oracle.hash(bytes([i % 256]))\nreturn True'));
    await runBatch(page, 10);
    expect([(await guesses(page, 0))[0], (await guesses(page, 1))[0]]).toEqual([0, 0]);
  });

  test('only a refused oracle call stays final when the program catches the error, and the rules say so', async ({ page }) => {
    await boot(page);
    await select(page, 'hide-unsalted');
    const caught = (line: string): string => `try:\n    ${line}\nexcept Exception:\n    pass\n`;
    const recompute = 'game = oracle.challenge({"m0": "yes", "m1": "no"})\nreturn 0 if game["commitment"] == oracle.hash(b"yes") else 1';
    // The program's own exceptions stop nothing once it catches them: every game is still played and won.
    for (const line of ['int("not a number")', '{}["missing"]', '1 / 0', 'raise ValueError("student boom")']) {
      await write(page, program(caught(line) + recompute));
      expect(await runBatch(page, 10), line).toBe(10);
    }
    // The same program with a refused oracle call in the try block is stopped.
    for (const [line, words] of [
      ['oracle.challenge("yes")', 'challenge expects one dict'],
      ['[oracle.hash(b"yes") for _ in range(513)]', 'This game allows at most 512 hash calls.'],
    ]) await expectStopped(page, program(caught(line) + recompute), words);
    // The page and the worksheet state exactly that.
    const rule = 'The first error stops the batch: a malformed request, a second challenge call, a 513th hash call, an answer other than 0 or 1, an exception that your program does not catch, or a game that takes more than 4 seconds. A refused oracle call stops it even when your program catches the error.';
    await expect(page.locator('.student-game-rule')).toContainText(rule);
    const worksheet = readFileSync(new URL('../docs/attack-challenge.md', import.meta.url), 'utf8');
    expect(worksheet.replace(/`/g, '').replace(/\s+/g, ' ')).toContain(rule.replaceAll('your program', 'the program'));
  });

  test('an endless loop is stopped, and the next run works', async ({ page }) => {
    await boot(page);
    await select(page, 'hide-unsalted');
    await expectStopped(page, program('while True:\n    pass'), 'time limit');
    await write(page, RECOMPUTE);
    expect(await runBatch(page, 10)).toBe(10);
  });

  test('when Python cannot load, the page says why, offers the kit, and recovers', async ({ page }) => {
    await page.route('**/pyodide/**', (route) => route.fulfill({ status: 404, body: 'gone' }));
    await boot(page);
    await select(page, 'hide-unsalted');
    await write(page, RECOMPUTE);
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 60_000 });
    await expect(page.locator('#student-state')).toContainText('Python could not be loaded');
    await expect(page.locator('#student-python-fallback')).toBeVisible();
    await expect(page.locator('#student-python-fallback a')).toHaveAttribute('href', 'commit-gate-python-kit.zip');
    await page.unroute('**/pyodide/**');
    expect(await runBatch(page, 10)).toBe(10);
  });

  test('an edit retires the result, a rerun is fresh, and a second click on Run does nothing', async ({ page }) => {
    await boot(page);
    await select(page, 'hide-unsalted');
    await write(page, RECOMPUTE);
    await page.locator('#student-trials').fill('10');
    await page.locator('#student-run').click();
    await page.locator('#student-run').dispatchEvent('click');
    const state = page.locator('#student-state');
    await expect(state).toHaveAttribute('data-state', 'complete', { timeout: 180_000 });
    await expect(page.locator('#student-batches-attempted')).toHaveText('1');
    const first = await state.getAttribute('data-run-id');
    // Events that change nothing keep the result.
    await page.locator('#student-code').dispatchEvent('input');
    await page.locator('#student-trials').dispatchEvent('input');
    await expect(state).toHaveAttribute('data-state', 'complete');
    await expect(state).toHaveAttribute('data-run-id', first!);
    await page.locator('#student-run').click();
    await expect(page.locator('#student-batches-completed')).toHaveText('2', { timeout: 180_000 });
    await expect(state).toHaveAttribute('data-state', 'complete');
    expect(await state.getAttribute('data-run-id')).not.toBe(first);
    await write(page, program('return 1'));
    await expect(state).toHaveAttribute('data-state', 'retired');
    await expect(state).toContainText('Run again');
    await expect(page.locator('#student-success')).toHaveText('—');
  });

  test('the panel keeps the program and its result when the rest of the page is drawn again', async ({ page }) => {
    await boot(page);
    await select(page, 'hide-unsalted');
    await write(page, RECOMPUTE);
    expect(await runBatch(page, 10)).toBe(10);
    await page.locator('#exhibit-5 button').first().click();
    await page.locator('#exhibit-1 button').first().click();
    await expect(page.locator('#student-code')).toHaveValue(RECOMPUTE);
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete');
    await expect(page.locator('#student-wins')).toHaveText('10');
  });

  test('a share link holds only the program, does not run it, and refuses a long one', async ({ page, context }) => {
    await boot(page);
    await select(page, 'hide-short-salt');
    const code = program('return 1  # shared');
    await write(page, code);
    await page.locator('#student-share').click();
    const link = await page.locator('#student-share-link').inputValue();
    expect(new URL(link).search).toBe('');
    expect(new URL(link).hash.startsWith('#share=')).toBe(true);
    const second = await context.newPage();
    const requests: string[] = [];
    second.on('request', (request) => requests.push(request.url()));
    await second.goto(link);
    await expect(second.locator('#student-code')).toHaveValue(code);
    await expect(second.locator('#student-exercise')).toHaveValue('hide-short-salt');
    await expect(second.locator('#student-share-status')).toContainText('It has not been run');
    await expect(second.locator('#student-attempted')).toHaveText('0');
    expect(requests.filter((url) => url.includes('share=') || url.includes('/pyodide/'))).toEqual([]);

    await write(page, `# ${'x'.repeat(9000)}\n${code}`);
    await page.locator('#student-share').click();
    await expect(page.locator('#student-share-status')).toContainText('too long to share as a link');
  });

  test('the panel names this game’s two worlds and shows code without the page’s chip style', async ({ page }) => {
    await boot(page);
    // The shared table calls its rows "Bit 1" and "Bit 0"; here the bit says which message was committed.
    await expect(page.locator('#student-world-counts tbody th')).toHaveText(['Bit 1 · m1 committed', 'Bit 0 · m0 committed']);
    await expect(page.locator('.student-worlds h3')).toHaveText(['m0 is committed', 'm1 is committed']);
    await expect(page.locator('#challenge')).not.toContainText('Random strings');
    await select(page, 'hide-short-salt');
    await loadWorked(page);
    const worked = await page.locator('#student-worked-code').evaluate((e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.paddingLeft]; });
    expect(worked, 'worked attack drawn as one block, not a chip per line').toEqual(['rgba(0, 0, 0, 0)', '0px']);
    // Typed signs stay as typed: no -> arrow or == bar drawn as one glyph.
    expect(await page.locator('#student-code').evaluate((e) => getComputedStyle(e).fontVariantLigatures)).toBe('none');
    await page.locator('#student-step').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 180_000 });
    const record = page.locator('#student-trace .student-query code');
    await expect(record.first()).toBeVisible();
    expect(await record.evaluateAll((codes) => codes.map((e) => getComputedStyle(e).backgroundColor)), 'game record values without chips')
      .toEqual(Array(await record.count()).fill('rgba(0, 0, 0, 0)'));
  });

  for (const viewport of [{ width: 1280, height: 900 }, PHONE, NARROW]) {
    test(`challenge states pass the lab's accessibility gate at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await boot(page);
      await page.locator('#challenge').scrollIntoViewIfNeeded();
      // The page's own control styles must not break the runner's layout.
      const label = await page.locator('#student-code-label').boundingBox();
      const reset = await page.locator('#student-reset').boundingBox();
      if (!label || !reset) throw new Error('code label or reset button not rendered');
      expect(label.width).toBeGreaterThan(150);
      const overlap = label.x < reset.x + reset.width && reset.x < label.x + label.width && label.y < reset.y + reset.height && reset.y < label.y + label.height;
      expect(overlap, 'Restore starter overlaps the code label').toBe(false);
      expect(await sidewaysScroll(page), 'ready').toBe(0);
      await scan(page, 'challenge ready');
      await select(page, 'hide-unsalted');
      await loadWorked(page);
      await page.locator('#student-python-reference summary').click();
      await page.locator('#student-step').click();
      await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 180_000 });
      expect(await sidewaysScroll(page), 'one game').toBe(0);
      await scan(page, 'worked attack, one committed game');
      await runBatch(page, 10);
      expect(await sidewaysScroll(page), 'complete batch').toBe(0);
      await scan(page, 'complete batch');
      await write(page, program("oracle.challenge({'m0': 'same', 'm1': 'same'})\nreturn 0"));
      await page.locator('#student-run').click();
      await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 180_000 });
      expect(await sidewaysScroll(page), 'oracle error').toBe(0);
      await scan(page, 'oracle error');
    });
  }

  for (const phone of [PHONE, NARROW]) {
    test(`no line of the starter or of a worked program wraps in the editor at ${phone.width}px`, async ({ page }) => {
      await page.setViewportSize(phone);
      await boot(page);
      // The editor wraps long lines. Without wrapping, a line that is too long makes it scroll.
      const tooWide = (): Promise<number> => page.locator('#student-code').evaluate((e) => {
        (e as HTMLElement).style.whiteSpace = 'pre';
        const extra = e.scrollWidth - e.clientWidth;
        (e as HTMLElement).style.whiteSpace = '';
        return extra;
      });
      for (const code of [STARTER, RECOMPUTE, SEARCH]) {
        await write(page, code);
        expect(await tooWide(), code).toBe(0);
      }
      await write(page, `# ${'x'.repeat(60)}`);
      expect(await tooWide(), 'a line of 62 characters').toBeGreaterThan(0);
    });
  }
});
