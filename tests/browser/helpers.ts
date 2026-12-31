import { expect, test as base, type Page } from '@playwright/test';

/** Fails any test whose page logs an error, unless the test says it expects one. */
export const test = base.extend<{ allowErrors: { on: boolean }; clean: void }>({
  allowErrors: async ({}, use) => use({ on: false }),
  clean: [async ({ page, allowErrors }, use) => {
    const errors: string[] = [];
    // The browser logs a line when the page address itself is "not found". A missing file still fails the test.
    const wrongAddress = new Set<string>();
    page.on('response', (r) => { if (r.status() === 404 && r.request().isNavigationRequest()) wrongAddress.add(r.url()); });
    page.on('console', (m) => { if (m.type() === 'error' && !(m.text().includes('status of 404') && wrongAddress.has(m.location().url))) errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await use();
    if (!allowErrors.on) expect(errors).toEqual([]);
  }, { auto: true }],
});
export { expect };

export const state = (page: Page, s: string) => expect(page.locator('.host')).toHaveAttribute('data-state', s, { timeout: 20_000 });
export async function skipTutorial(page: Page) {
  await state(page, 'tutorial');
  await page.getByRole('button', { name: 'Skip tutorial' }).click();
  await state(page, 'playing');
}
/** Phones only play sideways. */
export const sideways = (page: Page) => page.setViewportSize({ width: 844, height: 390 });
/** On every sideways phone shape, no control may touch another, the HUD or the pause button. */
export async function clearControls(page: Page) {
  for (const [width, height] of [[568, 320], [667, 331], [932, 430], [844, 340], [844, 390]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(350);
    const hit = await page.evaluate(() => {
      const box = (s: string) => [...document.querySelectorAll(s)].map((e) => ({ n: e.className + (e.textContent ?? '').slice(0, 8), r: e.getBoundingClientRect() }));
      const all = box('.control, .pause');
      const over = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      return all.flatMap((a, i) => [...all.slice(i + 1), ...box('.score, .corner')].filter((b) => over(a.r, b.r)).map((b) => `${a.n} / ${b.n}`))
        .concat(all.filter(({ r }) => r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight || Math.min(r.width, r.height) < 48).map((a) => `${a.n} off or small`));
    });
    expect(hit, `${width}x${height}`).toEqual([]);
  }
}
export const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
