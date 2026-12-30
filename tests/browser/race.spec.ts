import type { Page } from '@playwright/test';
import { expect, skipTutorial, state, test } from './helpers';

/** Circuit Car Racing itself, in the real build. */
const GAME = 'http://localhost:4174/game/circuit-car-racing';
const LOAD = { timeout: 30_000 };
const play = async (page: Page) => {
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.host')).toHaveAttribute('data-state', /tutorial|playing/, LOAD);
};
const speed = async (page: Page) => parseInt((await page.locator('.hud').locator('.dial b, .speed').first().innerText()), 10);
const only = (name: string) => test.skip(test.info().project.name !== name);

test('keyboard: tutorial by driving, lights, driving, views, reset, pause, quit', async ({ page }) => {
  only('desktop');
  test.setTimeout(70_000);
  await page.goto(GAME);
  await play(page);
  await page.keyboard.down('w');
  await expect(page.locator('.coach p')).toContainText('Steer', { timeout: 10_000 });
  await page.keyboard.down('d');
  await expect(page.locator('.coach p')).toContainText('slow');
  await page.keyboard.up('d');
  await page.keyboard.up('w');
  await page.keyboard.down('s');
  await state(page, 'playing');
  await page.keyboard.up('s');
  await page.keyboard.down('w');
  await page.waitForTimeout(1200);
  expect(await speed(page), 'the car is held until the lights go out').toBe(0);
  await expect(page.locator('.banner')).toHaveText('Go', { timeout: 8000 });
  await expect.poll(() => speed(page)).toBeGreaterThan(40);
  for (let i = 0; i < 3; i++) { await page.keyboard.press('c', { delay: 60 }); await page.waitForTimeout(250); await page.screenshot({ path: `test-results/shots/view-${i}.png` }); }
  await page.keyboard.up('w');
  await page.keyboard.press('Shift', { delay: 60 });
  await expect(page.locator('.banner')).toHaveText('Back on track');
  await page.keyboard.press('Escape');
  await state(page, 'paused');
  const time = await page.locator('.score small').nth(1).innerText();
  await page.waitForTimeout(700);
  expect(await page.locator('.score small').nth(1).innerText()).toBe(time);
  await page.getByRole('button', { name: 'Quit to portal' }).click();
  await expect(page.locator('.host, .stage canvas')).toHaveCount(0);
});

for (const [i, name] of ['Lakeside', 'Harbour', 'Storm Ridge'].entries())
  test(`${name}: every effect can be switched off and on without errors`, async ({ page }) => {
    only('desktop');
    test.setTimeout(80_000);
    await page.addInitScript(() => localStorage.setItem('slipway.save', JSON.stringify({ tutorials: ['circuit-car-racing'], settings: { quality: 'medium' } })));
    await page.goto(`${GAME}?debug=auto`);
    await page.getByText(new RegExp(name)).first().click();
    await play(page);
    if (await page.locator('.host[data-state=tutorial]').count()) await skipTutorial(page);
    await page.waitForTimeout(5000);
    const boxes = page.locator('.debug input');
    await expect(boxes).toHaveCount(12);
    for (let k = 0; k < 12; k++) {
      const before = await page.locator('.stage canvas').screenshot();
      await boxes.nth(k).uncheck();
      await page.waitForTimeout(200);
      expect(before.equals(await page.locator('.stage canvas').screenshot())).toBe(false);
      await boxes.nth(k).check();
    }
    expect(i).toBeLessThan(3);
    await state(page, 'playing');
  });

test('a full lap ends in a result, and rematch is instant', async ({ page }) => {
  only('desktop');
  test.setTimeout(130_000);
  await page.addInitScript(() => localStorage.setItem('slipway.save', JSON.stringify({ tutorials: ['circuit-car-racing'] })));
  await page.goto(`${GAME}?debug=auto&laps=1`);
  await play(page);
  if (await page.locator('.host[data-state=tutorial]').count()) await skipTutorial(page);
  await expect(page.locator('.host')).toHaveAttribute('data-state', 'result', { timeout: 100_000 });
  await expect(page.getByRole('heading', { name: /You won the race|You finished \d/ })).toBeVisible();
  await page.screenshot({ path: 'test-results/shots/race-result.png' });
  const began = Date.now();
  await page.getByRole('button', { name: 'Rematch' }).click();
  await state(page, 'playing');
  expect(Date.now() - began).toBeLessThan(1500);
  await expect(page.locator('.score')).toContainText('0:00.000');
});

test('phone: two thumbs drive the car, controls clear of the HUD both ways round', async ({ page }) => {
  only('phone');
  test.setTimeout(80_000);
  await page.goto(GAME);
  await play(page);
  await skipTutorial(page);
  await expect(page.locator('.control')).toHaveCount(5);
  const apart = async () => {
    for (const el of await page.locator('.score, .corner').all()) {
      const a = (await el.boundingBox())!;
      for (const c of await page.locator('.control, .pause').all()) {
        const b = (await c.boundingBox())!;
        expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, 'HUD covered by a control').toBe(false);
      }
    }
  };
  await apart();
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(500);
  await apart();
  await page.screenshot({ path: 'test-results/shots/race-phone-landscape.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.banner')).toHaveText('Go', { timeout: 9000 });
  const cdp = await page.context().newCDPSession(page);
  const at = async (id: string) => { const b = (await page.locator(`[data-control="${id}"]`).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, ...(await at('accel')) }, { id: 2, ...(await at('stick')) }] });
  await expect.poll(() => speed(page)).toBeGreaterThan(30);
  await page.screenshot({ path: 'test-results/shots/race-phone.png' });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
});

test('driving help: holding only Go stays on the road, and the pause menu switches it off', async ({ page }) => {
  only('desktop');
  test.setTimeout(70_000);
  await page.addInitScript(() => localStorage.setItem('slipway.save', JSON.stringify({ tutorials: ['circuit-car-racing'] })));
  await page.goto(GAME);
  await play(page);
  await expect(page.locator('.banner')).toHaveText('Go', { timeout: 12_000 });
  await page.keyboard.down('w');
  await page.waitForTimeout(9000);
  expect(await speed(page)).toBeGreaterThan(60);
  await page.screenshot({ path: 'test-results/shots/race-help.png' });
  await page.keyboard.up('w');
  await page.keyboard.press('Escape');
  const boxes = page.getByRole('dialog').getByRole('checkbox');
  await expect(boxes).toHaveCount(3);
  await page.screenshot({ path: 'test-results/shots/race-help-menu.png' });
  for (let i = 0; i < 3; i++) { await expect(boxes.nth(i)).toBeChecked(); await boxes.nth(i).uncheck(); }
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('slipway.save')!).assists['circuit-car-racing']);
  expect(Object.values(kept)).toEqual([false, false, false]);
});
