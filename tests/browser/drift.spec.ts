import type { Page } from '@playwright/test';
import { expect, skipTutorial, state, test } from './helpers';

/** Street Drift itself, in the real build. */
const GAME = 'http://localhost:4174/game/street-drift';
const play = async (page: Page, level?: string) => {
  if (level) await page.getByText(new RegExp(level)).first().click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.host')).toHaveAttribute('data-state', /tutorial|playing/, { timeout: 30_000 });
};
const speed = async (page: Page) => parseInt(await page.locator('.hud').locator('.dial b, .speed').first().innerText(), 10);
const only = (name: string) => test.skip(test.info().project.name !== name);
const learned = (page: Page, more = {}) => page.addInitScript((extra) => localStorage.setItem('slipway.save', JSON.stringify({ tutorials: ['street-drift'], ...extra })), more);
async function apart(page: Page): Promise<void> {
  for (const el of await page.locator('.score, .corner').all()) {
    const a = (await el.boundingBox())!;
    for (const c of await page.locator('.control, .pause').all()) {
      const b = (await c.boundingBox())!;
      expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, 'HUD covered by a control').toBe(false);
    }
  }
}

test('keyboard: tutorial by drifting, lights, views, help, pause, quit', async ({ page }) => {
  only('desktop');
  test.setTimeout(100_000);
  await page.goto(GAME);
  await play(page);
  await expect(page.locator('.coach p')).toContainText('Hold W');
  await page.keyboard.down('w');
  await expect(page.locator('.coach p')).toContainText('steer into the next corner', { timeout: 10_000 });
  // Pushes the stick each way in turn until a slide lands.
  let key = 'a';
  await expect(async () => {
    key = key === 'a' ? 'd' : 'a';
    await page.keyboard.press(key, { delay: 1400 });
    await expect(page.locator('.host[data-state=tutorial] .coach p')).toContainText('bank your points', { timeout: 100 });
  }).toPass({ timeout: 45_000 });
  await state(page, 'playing');
  // The lights hold the car, however early Go is pressed.
  await page.waitForTimeout(1200);
  expect(await speed(page)).toBe(0);
  await expect(page.locator('.banner')).toHaveText('Go', { timeout: 8000 });
  await expect.poll(() => speed(page)).toBeGreaterThan(30);
  for (let i = 0; i < 3; i++) { await page.keyboard.press('c', { delay: 60 }); await page.waitForTimeout(300); await page.screenshot({ path: `test-results/shots/drift-view-${i}.png` }); }
  await page.keyboard.press('Escape');
  await state(page, 'paused');
  const boxes = page.getByRole('dialog').getByRole('checkbox');
  await expect(boxes).toHaveCount(3);
  await boxes.first().uncheck();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('slipway.save')!).assists['street-drift'])).toMatchObject({ drift: false });
  await page.getByRole('button', { name: 'Quit to portal' }).click();
  await expect(page.locator('.host, .stage canvas')).toHaveCount(0);
});

for (const name of ['Neon District', 'Maple Pass', 'Lagoon Quarter'])
  test(`${name}: every effect can be switched off and on without errors`, async ({ page }) => {
    only('desktop');
    test.setTimeout(70_000);
    await learned(page, { settings: { quality: 'medium' } });
    await page.goto(`${GAME}?debug=auto&skip=9`);
    await play(page, name);
    await page.waitForTimeout(800);
    const boxes = page.locator('.debug input');
    await expect(boxes).toHaveCount(12);
    for (let k = 0; k < 12; k++) {
      const before = await page.locator('.stage canvas').screenshot();
      await boxes.nth(k).uncheck();
      await page.waitForTimeout(150);
      expect(before.equals(await page.locator('.stage canvas').screenshot())).toBe(false);
      await boxes.nth(k).check();
    }
  });

test('a whole round by hand is saved as points, and rematch is instant', async ({ page }) => {
  only('desktop');
  test.setTimeout(140_000);
  await learned(page);
  await page.goto(GAME);
  await play(page, 'Maple Pass');
  await page.keyboard.down('w');
  for (let i = 0; i < 40 && await page.locator('.host[data-state=playing]').count(); i++) await page.keyboard.press(i % 2 ? 'a' : 'd', { delay: 1700 });
  await expect(page.locator('.host')).toHaveAttribute('data-state', 'result', { timeout: 40_000 });
  await page.keyboard.up('w');
  await expect(page.getByRole('heading', { name: /You won the round|You finished|Matching scores/ })).toBeVisible();
  await expect(page.locator('.details')).toContainText('Longest slide');
  await page.screenshot({ path: 'test-results/shots/drift-result.png' });
  expect(await page.evaluate(() => localStorage.getItem('slipway.save'))).toContain('"level":"maple"');
  const began = Date.now();
  await page.getByRole('button', { name: 'Rematch' }).click();
  await state(page, 'playing');
  expect(Date.now() - began).toBeLessThan(1500);
});

test('phone: a thumb drives the car, HUD stays clear both ways round', async ({ page }) => {
  only('phone');
  test.setTimeout(80_000);
  await page.goto(GAME);
  await play(page);
  await skipTutorial(page);
  await expect(page.locator('.control')).toHaveCount(6);
  await apart(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(500);
  await apart(page);
  await page.screenshot({ path: 'test-results/shots/drift-landscape.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const cdp = await page.context().newCDPSession(page);
  const b = (await page.locator('[data-control="accel"]').boundingBox())!;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: b.x + b.width / 2, y: b.y + b.height / 2 }] });
  await expect.poll(() => speed(page), { timeout: 15_000 }).toBeGreaterThan(30);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: 'test-results/shots/drift-phone.png' });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
});
