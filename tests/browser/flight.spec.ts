import type { Page } from '@playwright/test';
import { expect, skipTutorial, state, test } from './helpers';

/** Flight Sim itself, in the real build. */
const GAME = 'http://localhost:4174/game/flight-sim';
const play = async (page: Page, level?: string, plane?: string) => {
  if (plane) await page.getByRole('button', { name: plane, exact: true }).click();
  if (level) await page.getByText(new RegExp(level)).first().click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.host')).toHaveAttribute('data-state', /tutorial|playing/, { timeout: 40_000 });
};
const speed = async (page: Page) => parseInt(await page.locator('.dial b, .speed').first().innerText(), 10);
const row = async (page: Page, name: string) => (await page.locator('.score small').filter({ hasText: name }).first().innerText()).replace(name, '').trim();
const only = (name: string) => test.skip(test.info().project.name !== name);
const learned = (page: Page, more = {}) => page.addInitScript((extra) => localStorage.setItem('slipway.save', JSON.stringify({ tutorials: ['flight-sim'], ...extra })), more);
async function apart(page: Page): Promise<void> {
  for (const el of await page.locator('.score, .corner').all()) {
    const a = (await el.boundingBox())!;
    for (const c of await page.locator('.control, .pause').all()) {
      const b = (await c.boundingBox())!;
      expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, 'HUD covered by a control').toBe(false);
    }
  }
}

test('keyboard: tutorial by flying, then lever, views, flaps, pause, quit', async ({ page }) => {
  only('desktop');
  test.setTimeout(100_000);
  await page.goto(GAME);
  await play(page);
  await page.keyboard.down('w');
  await expect(page.locator('.coach p')).toContainText('110 km/h', { timeout: 15_000 });
  await expect.poll(() => speed(page), { timeout: 30_000 }).toBeGreaterThan(115);
  await page.keyboard.down('ArrowDown');
  await expect(page.locator('.coach p')).toContainText('Turn with', { timeout: 15_000 });
  await page.keyboard.up('ArrowDown');
  await page.keyboard.down('a');
  await state(page, 'playing');
  for (const k of ['a', 'w']) await page.keyboard.up(k);

  // The lever stays where it is put. The arrows move the nose, never the lever.
  const power = async () => Number(await page.getByRole('meter', { name: 'Power' }).getAttribute('aria-valuenow'));
  await page.keyboard.press('w', { delay: 700 });
  const set = await power();
  expect(set).toBeGreaterThan(0.2);
  await page.keyboard.press('ArrowUp', { delay: 500 });
  await page.waitForTimeout(200);
  expect(await power()).toBeCloseTo(set, 1);
  await page.keyboard.press('s', { delay: 1500 });
  await expect.poll(power).toBeLessThan(0.05);

  await page.keyboard.press('Space', { delay: 100 });
  await expect.poll(() => row(page, 'Flaps'), { timeout: 5000 }).toBe('half');
  await page.keyboard.press('c', { delay: 100 });
  await expect(page.locator('.dial')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/shots/flight-cockpit.png' });
  for (let i = 0; i < 2; i++) { await page.keyboard.press('c', { delay: 100 }); await page.waitForTimeout(200); }
  await expect(page.locator('.dial')).toBeVisible();

  await page.keyboard.press('Escape');
  await state(page, 'paused');
  await expect(page.getByRole('dialog').getByRole('checkbox')).toHaveCount(4);
  const fuel = await row(page, 'Fuel');
  await page.waitForTimeout(1300);
  expect(await row(page, 'Fuel')).toBe(fuel);
  await page.getByRole('button', { name: 'Quit to portal' }).click();
  await expect(page.locator('.host, .stage canvas')).toHaveCount(0);
});

for (const [name, skip, plane] of [['Island Hop', 60], ['Alpine Pass', 60], ['Storm Approach', 112],
  ['Harbour City', 135, 'Airbus A380'], ['City Lights', 72, 'Boeing 777'], ['Desert Gulf', 75, 'Boeing 747'], ['Mesa Crossing', 86, 'Airbus A380'], ['Northern Fjords', 120, 'Boeing 777'], ['Snowfall Approach', 170, 'Boeing 747']] as const)
  test(`${name}: every effect can be switched off and on without errors`, async ({ page }) => {
    only('desktop');
    test.setTimeout(80_000);
    await learned(page, { settings: { quality: 'medium' } });
    await page.goto(`${GAME}?debug=auto&skip=${skip}`);
    await play(page, name, plane);
    await page.waitForTimeout(1000);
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

test('a landing ends in a scored result, and rematch is instant', async ({ page }) => {
  only('desktop');
  test.setTimeout(100_000);
  await learned(page);
  await page.goto(`${GAME}?debug=auto&skip=195`);
  await play(page);
  await expect(page.locator('.host')).toHaveAttribute('data-state', 'result', { timeout: 60_000 });
  await expect(page.getByRole('heading', { name: /landing/ })).toBeVisible();
  await expect(page.locator('.details')).toContainText('Rings');
  await expect(page.locator('.details')).toContainText('Centre line');
  await page.screenshot({ path: 'test-results/shots/flight-result.png' });
  const began = Date.now();
  await page.getByRole('button', { name: 'Rematch' }).click();
  await state(page, 'playing');
  expect(Date.now() - began).toBeLessThan(2500);
});

test('diving into the sea loses, with no score', async ({ page }) => {
  only('desktop');
  test.setTimeout(90_000);
  await learned(page);
  await page.goto(GAME);
  await play(page, 'Storm Approach');
  await page.keyboard.down('ArrowUp');
  await page.keyboard.down('w');
  await expect(page.locator('.banner')).toHaveText('Pull up', { timeout: 40_000 });
  await expect(page.getByRole('heading', { name: 'You hit the water' })).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('slipway.save')!).scores?.['flight-sim'] ?? [])).toEqual([]);
});

test('phone: take off with two thumbs, controls clear of the HUD both ways round', async ({ page }) => {
  only('phone');
  test.setTimeout(100_000);
  await page.goto(GAME);
  await play(page);
  await skipTutorial(page);
  await expect(page.locator('.control')).toHaveCount(5);
  await apart(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(400);
  await apart(page);
  await page.screenshot({ path: 'test-results/shots/flight-phone-landscape.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const cdp = await page.context().newCDPSession(page);
  const at = async (id: string) => { const b = (await page.locator(`[data-control="${id}"]`).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const go = { id: 1, ...(await at('accel')) };
  const stick = { id: 2, ...(await at('stick')) };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [go] });
  await expect.poll(() => speed(page), { timeout: 40_000 }).toBeGreaterThan(115);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [go, stick] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [go, { ...stick, y: stick.y + 60 }] });
  await expect.poll(async () => parseInt(await row(page, 'Height'), 10), { timeout: 25_000 }).toBeGreaterThan(25);
  await page.screenshot({ path: 'test-results/shots/flight-phone.png' });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
});

test('choosing a plane shows only its places, and is remembered', async ({ page }) => {
  only('desktop');
  await page.goto(GAME);
  const places = page.getByRole('button', { name: /Island Hop|Alpine|Storm|Harbour|City Lights|Gulf|Mesa|Fjords|Snowfall/ });
  await expect(places).toHaveCount(3);
  await page.getByRole('button', { name: 'Airbus A380', exact: true }).click();
  await expect(places).toHaveCount(6);
  await expect(page.locator('.pick')).toContainText('two full decks');
  await page.getByText(/Mesa Crossing/).first().click();
  await play(page);
  await expect(page.locator('.score small').filter({ hasText: 'Wheels' })).toContainText('down');
  await page.goto(GAME);
  await expect(page.getByRole('button', { name: 'Airbus A380', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /Mesa Crossing/ })).toHaveAttribute('aria-pressed', 'true');
});

for (const plane of ['Airbus A380', 'Boeing 777', 'Boeing 747'])
  test(`${plane}: takes off by hand with the wheels folding away`, async ({ page }) => {
    only('desktop');
    test.setTimeout(100_000);
    await page.goto(GAME);
    await play(page, 'Harbour City', plane);
    await page.keyboard.down('w');
    // The tutorial names this plane's own speed.
    await expect(page.locator('.coach p')).toContainText(/At (28|30)[05] km\/h/, { timeout: 15_000 });
    await expect.poll(() => speed(page), { timeout: 60_000 }).toBeGreaterThan(plane.includes('777') ? 302 : 285);
    await page.keyboard.down('ArrowDown');
    await expect.poll(async () => parseInt(await row(page, 'Height'), 10), { timeout: 30_000 }).toBeGreaterThan(60);
    await page.keyboard.up('ArrowDown');
    await expect.poll(() => row(page, 'Wheels'), { timeout: 20_000 }).toBe('up');
  });

test('an airliner lands, stops and gets a score', async ({ page }) => {
  only('desktop');
  test.setTimeout(100_000);
  await learned(page);
  await page.goto(`${GAME}?debug=auto&skip=196`);
  await play(page, 'City Lights', 'Boeing 747');
  await expect(page.locator('.host')).toHaveAttribute('data-state', 'result', { timeout: 60_000 });
  await expect(page.getByRole('heading', { name: /landing/ })).toBeVisible();
});

test('phone: an airliner flies with every control clear of the HUD', async ({ page }) => {
  only('phone');
  test.setTimeout(100_000);
  await learned(page);
  await page.goto(`${GAME}?skip=0`);
  await play(page, 'Desert Gulf', 'Airbus A380');
  await expect(page.locator('.control')).toHaveCount(5);
  await apart(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(400);
  await apart(page);
  await page.screenshot({ path: 'test-results/shots/flight-jet-phone.png' });
});
