import type { Page } from '@playwright/test';
import { expect, skipTutorial, state, test } from './helpers';

/** Dirt Bike Motocross itself, in the real build. */
const GAME = 'http://localhost:4174/game/dirt-bike-motocross';
const play = async (page: Page, level?: string) => {
  if (level) await page.getByText(new RegExp(level)).first().click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.host')).toHaveAttribute('data-state', /tutorial|playing/, { timeout: 30_000 });
};
const speed = async (page: Page) => parseInt(await page.locator('.hud').locator('.dial b, .speed').first().innerText(), 10);
const only = (name: string) => test.skip(test.info().project.name !== name);
const learned = (page: Page, more = {}) => page.addInitScript((extra) => localStorage.setItem('slipway.save', JSON.stringify({ tutorials: ['dirt-bike-motocross'], ...extra })), more);
async function apart(page: Page): Promise<void> {
  for (const el of await page.locator('.score, .corner').all()) {
    const a = (await el.boundingBox())!;
    for (const c of await page.locator('.control, .pause').all()) {
      const b = (await c.boundingBox())!;
      expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, 'HUD covered by a control').toBe(false);
    }
  }
}

test('keyboard: tutorial by riding, gate, views, help, pause, quit', async ({ page }) => {
  only('desktop');
  test.setTimeout(100_000);
  await page.goto(GAME);
  await play(page);
  await page.keyboard.down('w');
  await expect(page.locator('.coach p')).toContainText('In the air', { timeout: 10_000 });
  // Taps the lean key until one lands in the air. A quick clean landing can finish the next step too.
  await expect(async () => { await page.keyboard.press('d', { delay: 120 }); await expect(page.locator('.coach p')).toContainText(/Match the slope|boost$/, { timeout: 100 }); }).toPass({ timeout: 25_000 });
  await expect(page.locator('.coach p')).toContainText('Space on the flat', { timeout: 50_000 });
  await page.keyboard.down('Space');
  await state(page, 'playing');
  await page.keyboard.up('Space');
  // The gate holds the bike, however early Go is pressed.
  await page.waitForTimeout(1200);
  expect(await speed(page)).toBe(0);
  await expect(page.locator('.banner')).toHaveText('Go', { timeout: 8000 });
  await expect.poll(() => speed(page)).toBeGreaterThan(30);
  for (let i = 0; i < 3; i++) { await page.keyboard.press('c', { delay: 60 }); await page.waitForTimeout(300); await page.screenshot({ path: `test-results/shots/bike-view-${i}.png` }); }
  await page.keyboard.press('Escape');
  await state(page, 'paused');
  const boxes = page.getByRole('dialog').getByRole('checkbox');
  await expect(boxes).toHaveCount(2);
  await boxes.first().uncheck();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('slipway.save')!).assists['dirt-bike-motocross'])).toMatchObject({ balance: false });
  await page.getByRole('button', { name: 'Quit to portal' }).click();
  await expect(page.locator('.host, .stage canvas')).toHaveCount(0);
});

for (const name of ['Red Mesa', 'Pinewater', 'Floodlight Arena', 'Summit Trail'])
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

test('a whole race by hand is saved as a time, and rematch is instant', async ({ page }) => {
  only('desktop');
  test.setTimeout(140_000);
  await learned(page);
  await page.goto(GAME);
  await page.getByRole('button', { name: 'Easy' }).or(page.getByLabel('Easy')).first().click();
  await play(page, 'Pinewater');
  // Holding Go with the help on is enough to beat Easy bots.
  await page.keyboard.down('w');
  await expect(page.locator('.host')).toHaveAttribute('data-state', 'result', { timeout: 100_000 });
  await page.keyboard.up('w');
  await expect(page.getByRole('heading', { name: 'You won the race' })).toBeVisible();
  await expect(page.locator('.details')).toContainText('Clean landings');
  await page.screenshot({ path: 'test-results/shots/bike-result.png' });
  const saved = await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem('slipway.save')!)));
  expect(saved).toContain('"level":"pinewater"');
  const began = Date.now();
  await page.getByRole('button', { name: 'Rematch' }).click();
  await state(page, 'playing');
  expect(Date.now() - began).toBeLessThan(1500);
});

test('leaning too far without help crashes, then puts the rider back', async ({ page }) => {
  only('desktop');
  await learned(page, { assists: { 'dirt-bike-motocross': { balance: false } } });
  await page.goto(GAME);
  await play(page);
  await page.keyboard.down('w');
  await page.keyboard.down('a');
  await expect(page.locator('.banner')).toHaveText('Crash', { timeout: 15_000 });
  await page.keyboard.up('a');
  await page.screenshot({ path: 'test-results/shots/bike-crash.png' });
  await expect(page.locator('.banner')).toHaveText('Back on', { timeout: 6000 });
  await expect.poll(() => speed(page), { timeout: 8000 }).toBeGreaterThan(25);
});

test('phone: a thumb rides the bike, HUD stays clear both ways round', async ({ page }) => {
  only('phone');
  test.setTimeout(80_000);
  await page.goto(GAME);
  await play(page);
  await skipTutorial(page);
  await expect(page.locator('.control')).toHaveCount(5);
  await apart(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(500);
  await apart(page);
  await page.screenshot({ path: 'test-results/shots/bike-landscape.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const cdp = await page.context().newCDPSession(page);
  const b = (await page.locator('[data-control="accel"]').boundingBox())!;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: b.x + b.width / 2, y: b.y + b.height / 2 }] });
  await expect.poll(() => speed(page), { timeout: 15_000 }).toBeGreaterThan(30);
  await page.waitForTimeout(3500);
  await page.screenshot({ path: 'test-results/shots/bike-phone.png' });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
});

test('Summit Trail: ridden alone, a win opens the next stage, and it stays open', async ({ page }) => {
  only('desktop');
  test.setTimeout(120_000);
  await learned(page);
  await page.goto(GAME);
  await page.getByText(/Summit Trail/).first().click();
  // No rivals, so no bot level. Only the first stage is open.
  await expect(page.getByRole('button', { name: 'Easy' }).or(page.getByLabel('Easy'))).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Stage 1', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Stage 2, locked' })).toBeDisabled();
  await page.screenshot({ path: 'test-results/shots/trail-page.png' });
  await play(page);
  await expect(page.locator('.hud')).toContainText('Stage 1');
  await expect(page.locator('.hud')).toContainText('Fuel');
  await page.keyboard.down('w');
  await expect(page.locator('.host')).toHaveAttribute('data-state', 'result', { timeout: 80_000 });
  await page.keyboard.up('w');
  await expect(page.getByRole('heading', { name: 'Stage 1 cleared' })).toBeVisible();
  await page.screenshot({ path: 'test-results/shots/trail-result.png' });
  await page.getByRole('button', { name: 'Next stage' }).click();
  await state(page, 'playing');
  await expect(page.locator('.hud')).toContainText('Stage 2');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Quit to portal' }).click();
  await expect(page.getByRole('button', { name: 'Stage 2', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Stage 3, locked' })).toBeDisabled();
  const save = await page.evaluate(() => JSON.parse(localStorage.getItem('slipway.save')!));
  expect(save.stages).toEqual({ 'dirt-bike-motocross/trail': 2 });
  expect(save.scores['dirt-bike-motocross'][0]).toMatchObject({ level: 'trail', difficulty: null });
});

test('Summit Trail: an empty tank ends the stage and opens nothing', async ({ page }) => {
  only('desktop');
  test.setTimeout(90_000);
  await learned(page);
  await page.goto(GAME);
  await play(page, 'Summit Trail');
  // Full throttle against the brake drains the tank on the spot.
  await page.keyboard.down('s');
  await page.keyboard.down('w');
  await expect(page.locator('.host')).toHaveAttribute('data-state', 'result', { timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Out of fuel' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next stage' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Rematch' })).toBeVisible();
});
