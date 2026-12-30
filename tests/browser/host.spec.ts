import { expect, sideways, skipTutorial, state, test } from './helpers';

test('keyboard: tutorial, win, rematch, pause, score, quit', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'keyboard flow');
  await page.goto('/game/circuit-car-racing');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await state(page, 'tutorial');
  await page.keyboard.down('d');
  await expect(page.locator('.coach p')).toHaveText('Hold W to drive');
  await page.keyboard.up('d');
  await page.keyboard.down('w');
  await state(page, 'playing');
  await page.keyboard.up('w');
  await page.keyboard.down('w');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/shots/lab-solo.png' });
  await state(page, 'result');
  await page.keyboard.up('w');
  await expect(page.getByText('New best on this device')).toBeVisible();
  await page.getByRole('button', { name: 'Rematch' }).click();
  await state(page, 'playing');
  await expect(page.locator('.score b')).toHaveText('0/3');
  await page.keyboard.press('Escape');
  await state(page, 'paused');
  await page.screenshot({ path: 'test-results/shots/lab-paused.png' });
  await page.keyboard.press('Escape');
  await state(page, 'playing');
  await page.keyboard.press('`');
  await expect(page.locator('.debug')).toContainText('draw calls');
  await page.keyboard.press('p');
  await page.getByRole('button', { name: 'Quit to portal' }).click();
  await expect(page.locator('.host, .stage canvas')).toHaveCount(0);
  // The result is kept on the device, for the "new best" note.
  expect(await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('slipway.save')!).scores).flat())).toHaveLength(1);
  // The tutorial does not repeat once it has been done.
  await page.goto('/game/circuit-car-racing');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await state(page, 'playing');
});

test('two thumbs on a phone: steer and drive to the end', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'touch flow');
  await sideways(page);
  await page.goto('/game/street-drift');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await skipTutorial(page);
  await expect(page.locator('.control')).toHaveCount(3);
  await expect(page.locator('.hud')).toHaveCount(1);
  const at = async (id: string, dx = 0) => {
    const b = (await page.locator(`[data-control="${id}"]`).boundingBox())!;
    return { x: b.x + b.width / 2 + dx, y: b.y + b.height / 2 };
  };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, ...(await at('stick', 50)) }, { id: 2, ...(await at('accel')) }] });
  await page.waitForTimeout(600);
  expect(Number((await page.locator('.hud small').last().textContent())!.replace('x ', ''))).toBeGreaterThan(0.3);
  await page.screenshot({ path: 'test-results/shots/lab-phone.png' });
  await state(page, 'result');
  await expect(page.getByRole('heading', { name: 'All three beacons' })).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
});

test('a failed download shows a way back and can be retried', async ({ page, allowErrors }) => {
  allowErrors.on = true;
  await page.addInitScript(() => { Object.defineProperty(navigator, 'serviceWorker', { value: undefined }); });
  let block = true;
  await page.route(/assets\/rapier.*\.js/, (r) => (block ? r.abort() : r.continue()));
  await page.goto('/game/superbike-gp');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await state(page, 'error');
  await expect(page.getByRole('button', { name: 'Back to portal' })).toBeVisible();
  block = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await state(page, 'tutorial');
});

test.describe('without the service worker', () => {
  // It would fetch the file itself and skip the delay below.
  test.use({ serviceWorkers: 'block' });
  test('quitting while loading leaves nothing behind', async ({ page }, info) => {
    await page.route(/assets\/rapier.*\.js/, async (r) => { await new Promise((f) => setTimeout(f, 3000)); await r.continue().catch(() => {}); });
    if (info.project.name === 'phone') await sideways(page);
    await page.goto('/game/superbike-gp');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.waitForTimeout(3500);
    await expect(page.locator('.host')).toHaveCount(0);
    await expect(page.locator('main canvas:not(.tile canvas)')).toHaveCount(0);
  });
});

test('plays offline after the first visit', async ({ page, context, allowErrors }, info) => {
  allowErrors.on = true; // the browser logs its own offline network messages
  if (info.project.name === 'phone') await sideways(page);
  await page.goto('/game/dirt-bike-motocross');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await skipTutorial(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('slipway')).keys()).some((r) => r.url.includes('rapier')))).toBe(true);
  await context.setOffline(true);
  await page.goto('/game/dirt-bike-motocross');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await state(page, 'playing');
  await expect(page.locator('.stage canvas')).toBeVisible();
});

test('a phone held upright waits, and turning it plays, pauses and carries on', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'touch flow');
  const turn = page.getByRole('heading', { name: 'Turn your phone sideways' });
  const upright = () => page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/game/street-drift');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(turn).toBeVisible();
  await state(page, 'tutorial');
  await expect(page.locator('.control, .coach')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/shots/turn-phone.png' });
  await sideways(page);
  await expect(turn).toHaveCount(0);
  const [hint, pause] = await Promise.all(['.coach', '.pause'].map((s) => page.locator(s).boundingBox()));
  expect(hint!.y, 'the hint starts below the pause button').toBeGreaterThanOrEqual(pause!.y + pause!.height);
  await skipTutorial(page);
  // Buttons answer the thumb.
  const go = page.locator('[data-control="accel"]');
  const b = (await go.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: b.x + 20, y: b.y + 20 }] });
  await expect(go).toHaveClass(/held/);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(go).not.toHaveClass(/held/);
  await upright();
  await expect(turn).toBeVisible();
  await state(page, 'paused');
  await expect(page.locator('dialog')).toHaveCount(0);
  await sideways(page);
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await page.screenshot({ path: 'test-results/shots/paused-phone.png' });
  // The whole menu fits without scrolling.
  expect(await page.locator('dialog').evaluate((d) => d.scrollHeight - d.clientHeight)).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Resume' }).click();
  await state(page, 'playing');
  await upright();
  await page.getByRole('button', { name: 'Back to portal' }).click();
  await expect(page.locator('.host')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});
