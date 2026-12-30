import { expect, test as base, type Page } from '@playwright/test';

/** Fails any test whose page logs an error, unless the test says it expects one. */
export const test = base.extend<{ allowErrors: { on: boolean }; clean: void }>({
  allowErrors: async ({}, use) => use({ on: false }),
  clean: [async ({ page, allowErrors }, use) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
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
export const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
