import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { auditContrast, formatContrastFailures } from './contrast';
import { auditControlNames, formatControlNameFailures } from './control-names';

const NARROW = { width: 380, height: 844 };
async function boot(page: Page, _theme: 'dark'): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('.');
  await expect(page.locator('#attack-challenge')).toBeVisible();
}
async function scan(page: Page, state: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 5) })), state).toEqual([]);
  expect(formatContrastFailures(await auditContrast(page)), `${state}: measured contrast`).toEqual([]);
  expect(formatControlNameFailures(await auditControlNames(page)), `${state}: controls named only by placeholder/title`).toEqual([]);
}

/** The student Attack Challenge, driven the way a student drives it. */
async function select(page: Page, id: string): Promise<void> {
  await page.locator('#student-exercise').selectOption(id);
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
  return Number(await page.locator('#student-wins').textContent());
}

test.describe('student attack challenge', () => {
  test.setTimeout(300_000);

  test('worked programs reach their predictions; the control holds', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page, 'dark');
    await select(page, 'hide-unsalted');
    await loadWorked(page);
    await expect(page.locator('#student-reference-values')).toContainText('Success rate 1: the program wins every game.');
    expect(await runBatch(page, 10)).toBe(10);
    const download = page.waitForEvent('download');
    await page.locator('#student-export').click();
    const path = await (await download).path();
    if (!path) throw new Error('Export did not create a local download.');
    const report = JSON.parse(await readFile(path, 'utf8'));
    expect(report.counts).toMatchObject({ completed: 10, errors: 0 });
    await select(page, 'hide-short-salt');
    await loadWorked(page);
    expect(await runBatch(page, 10)).toBe(10);
    await select(page, 'hide-salted');
    await loadWorked(page);
    await expect(page.locator('#student-reference-values')).toContainText('Success rate 1/2 on average');
    // The rate itself is checked statistically in the unit tests; here the batch must run clean.
    await runBatch(page, 10);
    await expect(page.locator('#student-errors')).toHaveText('0');
    expect(errors).toEqual([]);
  });

  test('invalid calls and answers abort the batch', async ({ page }) => {
    await boot(page, 'dark');
    await select(page, 'hide-unsalted');
    for (const [code, words] of [
      ["async function attack(oracle) { await oracle.challenge({ m0: 'a', m1: 'b' }); return 2; }", 'Return exactly 0 (m0 was committed) or 1 (m1 was committed).'],
      ["async function attack(oracle) { await oracle.challenge({ m0: 'a', m1: 'a' }); return 0; }", 'm0 and m1 must differ.'],
      // Two different strings with the same committed bytes (both lone surrogates encode to EF BF BD).
      ["async function attack(oracle) { await oracle.challenge({ m0: '\\ud800', m1: '\\udc00' }); return 0; }", 'm0 and m1 must differ.'],
      ["async function attack(oracle) { await oracle.challenge({ m0: 'a', m1: 'b' }); try { await oracle.challenge({ m0: 'a', m1: 'b' }); } catch {} return 0; }", 'This game commits once.'],
      ["async function attack(oracle) { try { await oracle.hash(new Uint8Array(65)); } catch {} return 0; }", 'hash accepts at most 64 bytes.'],
      ["async function attack(oracle) { await oracle.hash([1, 2, 3]); return 0; }", 'hash expects a Uint8Array.'],
      ["async function attack(oracle) { for (let i = 0; i < 513; i++) await oracle.hash(Uint8Array.of(i & 255)); return 0; }", 'This game allows at most 512 hash calls.'],
    ]) {
      await page.locator('#student-code').fill(code);
      await page.locator('#student-run').click();
      await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 30_000 });
      await expect(page.locator('#student-state')).toContainText(words);
      await expect(page.locator('#student-completed')).toHaveText('0');
      await expect(page.locator('#student-errors')).toHaveText('1');
      await expect(page.locator('#student-export')).toBeDisabled();
    }
  });

  test('the panel names this game’s two worlds and shows code without the page’s chip style', async ({ page }) => {
    await boot(page, 'dark');
    // The shared table is written for a real-or-random game; here bit b says which message was committed.
    await expect(page.locator('#student-world-counts tbody th')).toHaveText(['Bit 1 · m1 committed', 'Bit 0 · m0 committed']);
    await expect(page.locator('#attack-challenge')).not.toContainText('Random strings');
    await select(page, 'hide-short-salt');
    await loadWorked(page);
    const worked = await page.locator('#student-worked-code').evaluate((e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.paddingLeft]; });
    expect(worked, 'worked attack drawn as one block, not a chip per line').toEqual(['rgba(0, 0, 0, 0)', '0px']);
    await page.locator('#student-step').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 60_000 });
    const record = page.locator('#student-trace .student-query code');
    await expect(record.first()).toBeVisible();
    expect(await record.evaluateAll((codes) => codes.map((e) => getComputedStyle(e).backgroundColor)), 'game record values without chips')
      .toEqual(Array(await record.count()).fill('rgba(0, 0, 0, 0)'));
  });

  for (const viewport of [{ width: 1280, height: 900 }, NARROW]) {
    test(`challenge states pass the lab's accessibility gate at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await boot(page, 'dark');
      await page.locator('#attack-challenge').scrollIntoViewIfNeeded();
      // The page's own control styles must not break the runner's layout.
      const label = await page.locator('#student-code-label').boundingBox();
      const reset = await page.locator('#student-reset').boundingBox();
      if (!label || !reset) throw new Error('code label or reset button not rendered');
      expect(label.width).toBeGreaterThan(150);
      const overlap = label.x < reset.x + reset.width && reset.x < label.x + label.width && label.y < reset.y + reset.height && reset.y < label.y + label.height;
      expect(overlap, 'Restore starter overlaps the code label').toBe(false);
      await scan(page, 'challenge ready');
      await select(page, 'hide-unsalted');
      await loadWorked(page);
      await page.locator('#student-step').click();
      await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 60_000 });
      await scan(page, 'worked attack, one committed game');
      await page.locator('#student-code').fill("async function attack(oracle) { await oracle.challenge({ m0: 'same', m1: 'same' }); return 0; }");
      await page.locator('#student-run').click();
      await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error');
      await scan(page, 'oracle error');
    });
  }
});
