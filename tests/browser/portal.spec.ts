import { expect, noOverflow, test } from './helpers';

test('home fills its grids and never scrolls sideways', async ({ page }, info) => {
  await page.goto('/');
  await expect(page.locator('.hero-film video.on')).toBeVisible();
  const widths = info.project.name === 'phone' ? [360, 390, 740] : [768, 1024, 1440, 1920, 3840];
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 700 ? 800 : Math.round(width * 0.5625) });
    await page.waitForTimeout(250);
    await noOverflow(page);
    // Tiles plus the gaps they span must add up to the whole grid.
    const holes = await page.locator('.bento').evaluateAll((grids) => grids.map((g) => {
      const box = g.getBoundingClientRect();
      const gap = parseFloat(getComputedStyle(g).columnGap);
      const covered = [...g.children].reduce((a, c) => { const r = c.getBoundingClientRect(); return a + (r.width + gap) * (r.height + gap); }, 0);
      return Math.abs(covered / ((box.width + gap) * (box.height + gap)) - 1);
    }));
    expect(holes.length).toBeGreaterThanOrEqual(3);
    for (const h of holes) expect(h, `gap at ${width}px`).toBeLessThan(0.01);
    const clipped = await page.locator('.tile-text strong').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
    expect(clipped, `title cut off at ${width}px`).toEqual([]);
    if ([390, 1440, 3840].includes(width)) {
      await page.screenshot({ path: `test-results/shots/home-${width}.png` });
      if (width !== 3840) await page.screenshot({ path: `test-results/shots/home-${width}-full.png`, fullPage: true });
    }
  }
});

test('search filters live in the URL', async ({ page }) => {
  await page.goto('/search');
  await expect(page.locator('.tile')).toHaveCount(10);
  await page.getByRole('button', { name: 'Against bots' }).click();
  await expect(page.locator('.tile')).toHaveCount(9);
  await page.getByRole('searchbox').fill('bike');
  await expect(page.locator('.tile')).toHaveCount(2);
  await page.screenshot({ path: `test-results/shots/search-${test.info().project.name}.png` });
  await page.reload();
  await expect(page.getByRole('searchbox')).toHaveValue('bike');
  await expect(page.locator('.tile')).toHaveCount(2);
  // Typed text must start to the right of the icon.
  const [icon, pad, left] = await page.locator('.field').evaluate((f) => [f.querySelector('svg')!.getBoundingClientRect().right, parseFloat(getComputedStyle(f.querySelector('input')!).paddingLeft), f.getBoundingClientRect().left]);
  expect(left! + pad!).toBeGreaterThan(icon!);
  await page.getByRole('searchbox').fill('submarine');
  await expect(page.getByRole('heading', { name: 'No match' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.locator('.tile')).toHaveCount(10);
});

test('opens a game, saves it, and Back returns', async ({ page }) => {
  await page.goto('/category/simulation');
  await page.getByRole('main').getByRole('link', { name: /Flight Sim/ }).click();
  await expect(page).toHaveURL('/game/flight-sim');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await page.waitForTimeout(500);
  await noOverflow(page);
  await page.screenshot({ path: `test-results/shots/game-${test.info().project.name}.png` });
  await page.getByRole('button', { name: 'Add to favourites' }).click();
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Simulation');
  await page.goto('/favourites');
  await expect(page.locator('.tile')).toHaveCount(1);
});

test('profile changes persist', async ({ page }) => {
  await page.goto('/profile');
  await page.getByLabel('Name').fill('Asha');
  await page.getByRole('radio', { name: 'Helmet 4' }).click();
  await page.getByLabel('Animation').selectOption('reduced');
  await page.reload();
  await expect(page.getByLabel('Name')).toHaveValue('Asha');
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
  await expect(page.getByRole('radiogroup')).toHaveCount(1);
  await noOverflow(page);
  await page.screenshot({ path: `test-results/shots/profile-${test.info().project.name}.png`, fullPage: true });
});

test('empty and unknown pages stay useful', async ({ page }) => {
  for (const [url, title] of [['/favourites', 'Nothing saved yet'], ['/nope', 'This page does not exist'], ['/game/nope', 'This page does not exist']] as const) {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await noOverflow(page);
  }
});

test('there is no leaderboard, and old links to it open the home page', async ({ page }) => {
  await page.goto('/leaderboard');
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Race it, fly it, drift it' })).toBeVisible();
  await expect(page.locator('a[href="/leaderboard"]')).toHaveCount(0);
  await noOverflow(page);
});

test('touch targets are large enough and controls are named', async ({ page }) => {
  for (const url of ['/', '/search', '/game/street-drift', '/profile', '/about', '/help', '/privacy']) {
    await page.goto(url);
    await expect(page.locator('h1')).toBeVisible();
    const bad = await page.locator('a, button, input, select').evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent).flatMap((e) => {
      const r = (e.closest('label') ?? e).getBoundingClientRect();
      const name = e.getAttribute('aria-label') || e.textContent?.trim() || (e as HTMLInputElement).labels?.length;
      return r.height < 43 || r.width < 40 || !name ? [`${e.tagName} ${e.textContent} ${Math.round(r.width)}x${Math.round(r.height)}`] : [];
    }));
    expect(bad, url).toEqual([]);
  }
});

test('reduced motion shows a still hero', async ({ browser }, info) => {
  const context = await browser.newContext({ ...info.project.use, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto('http://localhost:4173/');
  await expect(page.locator('.hero-film img')).toBeVisible();
  await page.waitForTimeout(600);
  await expect(page.locator('video')).toHaveCount(0);
  await context.close();
});

test('the real build lists only finished games, never samples', async ({ page }) => {
  await page.goto('http://localhost:4175/');
  await expect(page.locator('.hero-film video.on')).toBeVisible();
  await expect(page.locator('a[href="/game/circuit-car-racing"]').first()).toBeAttached();
  expect(new Set(await page.locator('a[href^="/game/"]').evaluateAll((all) => all.map((a) => a.getAttribute('href'))))).toEqual(new Set(['/game/circuit-car-racing', '/game/flight-sim', '/game/dirt-bike-motocross', '/game/street-drift']));
  await page.waitForTimeout(800);
  await page.screenshot({ path: `test-results/shots/real-home-${test.info().project.name}.png` });
  await page.goto('http://localhost:4175/category/racing');
  await expect(page.locator('.tile')).toHaveCount(3);
  await page.goto('http://localhost:4175/category/simulation');
  await expect(page.locator('.tile')).toHaveCount(1);
  await page.goto('http://localhost:4175/game/moon-golf');
  await expect(page.getByRole('heading', { name: 'This page does not exist' })).toBeVisible();
});

test('tiles and game pages play real footage, and stop when left', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop');
  await page.goto('http://localhost:4175/search');
  await expect(page.locator('.tile')).toHaveCount(4);
  for (const slug of ['circuit-car-racing', 'flight-sim', 'dirt-bike-motocross', 'street-drift']) {
    const tile = page.locator(`.tile[href="/game/${slug}"]`);
    await tile.hover();
    await expect(tile.locator('video.on')).toBeVisible();
    await expect.poll(() => tile.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.2);
    await page.screenshot({ path: `test-results/shots/hover-${slug}.png` });
    await page.mouse.move(2, 2);
    await expect(tile.locator('video')).toHaveCount(0);
  }
  await page.goto('http://localhost:4175/game/flight-sim');
  await expect(page.locator('video.on')).toBeVisible();
  await page.screenshot({ path: 'test-results/shots/page-flight.png', fullPage: true });
});

test('nothing in the portal offers two players, and old links still open', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('slipway.save', JSON.stringify({ version: 1, names: ['Asha', 'Ravi'], avatars: [3, 5], tutorials: ['circuit-car-racing'], setups: { 'circuit-car-racing': { players: 2, difficulty: 'hard', level: 'harbour' } } })));
  const pages = ['', 'search', 'search?split=1', 'search?solo=1', 'category/racing', 'profile', 'game/circuit-car-racing', 'game/flight-sim', 'game/dirt-bike-motocross', 'game/street-drift'];
  for (const path of pages) {
    await page.goto(`http://localhost:4175/${path}`);
    await expect(page.locator('h1')).toBeVisible();
    expect(await page.locator('body').innerText(), path).not.toMatch(/two.?player|2.?players?\b|2P\b|split|player 2/i);
    if (path.startsWith('search')) await expect(page.locator('.tile')).toHaveCount(4);
  }
  // A save from the two-player days keeps the first player and the last setup, and plays alone.
  await page.goto('http://localhost:4175/game/circuit-car-racing');
  await expect(page.locator('.who')).toContainText('Asha');
  await expect(page.getByRole('button', { name: 'Hard' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.host')).toHaveAttribute('data-state', 'playing', { timeout: 30_000 });
  await expect(page.locator('.hud')).toHaveCount(1);
  await expect(page.locator('.score')).toContainText('of 6');
});

test('information pages open from the footer, fit the screen and carry the name', async ({ page }) => {
  await page.goto('http://localhost:4175/');
  await expect(page.locator('header .brand')).toHaveAccessibleName(/Northrosc/);
  await expect(page.locator('footer .legal')).toContainText(/© \d{4} Honeypot Gaming\. All rights reserved/);
  for (const [link, heading] of [['About', 'Made by Honeypot Gaming'], ['Help', 'Help'], ['Privacy', 'Privacy']] as const) {
    await page.locator('footer').getByRole('link', { name: link, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await expect(page).toHaveTitle(`${link} | Northrosc`);
    await noOverflow(page);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
  }
  await page.goto('http://localhost:4175/nope');
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex');
});

test('old addresses answer "not found", and every real page has its own file', async ({ page, request }) => {
  test.skip(test.info().project.name !== 'desktop');
  const at = 'http://localhost:4175';
  for (const path of ['/crm', '/sign-in', '/guide', '/api/upload', '/game/nope', '/assets/nope.js']) {
    const res = await request.get(at + path);
    expect(res.status(), path).toBe(404);
    const html = await res.text();
    expect(html, path).toContain('content="noindex"');
    expect(html, path).not.toContain('rel="canonical"');
  }
  await page.goto(`${at}/crm/projects`);
  await expect(page.getByRole('heading', { name: 'This page does not exist' })).toBeVisible();
  await page.getByRole('link', { name: 'Go home' }).click();
  await expect(page.locator('meta[name=robots]')).toHaveCount(0);

  const links = new Set<string>(['/search?q=drift', '/favourites', '/profile']);
  for (const from of ['/', '/search', '/category/racing', '/category/simulation', '/about', '/help', '/privacy']) {
    await page.goto(at + from);
    await expect(page.locator('.foot')).toBeVisible();
    for (const href of await page.locator('a[href^="/"]').evaluateAll((all) => all.map((a) => a.getAttribute('href')!))) links.add(href);
  }
  expect(links.size).toBeGreaterThan(12);
  for (const href of links) expect((await request.get(at + href)).status(), href).toBe(200);
});

test('no page promises offline play, installing or popularity', async ({ page }) => {
  for (const path of ['/', '/search', '/category/racing', '/category/simulation', '/about', '/help', '/privacy', '/profile', '/game/flight-sim']) {
    await page.goto(`http://localhost:4175${path}`);
    await expect(page.locator('.foot')).toBeVisible();
    const text = await page.locator('body').innerText();
    expect(text, path).not.toMatch(/offline|install|download|trending|popular|in seconds/i);
  }
});

test('every page address answers with its own title and share picture', async ({ request }) => {
  test.skip(test.info().project.name !== 'desktop');
  for (const [path, title] of [['', 'Northrosc: '], ['game/flight-sim', 'Flight Sim | '], ['about', 'About | '], ['category/racing', 'Racing | ']]) {
    const html = await (await request.get(`http://localhost:4175/${path}`)).text();
    expect(html, path).toContain(`<title>${title}`);
    const image = /og:image" content="([^"]+)"/.exec(html)![1]!;
    const res = await request.get(`http://localhost:4175${image}`);
    expect(res.headers()['content-type']).toBe('image/jpeg');
  }
});

test('the public build has no test tools, carries the rights notice and sends the security headers', async ({ page, request }) => {
  test.skip(test.info().project.name !== 'desktop');
  test.setTimeout(100_000);
  for (const slug of ['circuit-car-racing', 'flight-sim', 'dirt-bike-motocross', 'street-drift']) {
    await page.goto(`http://localhost:4175/game/${slug}?debug=auto&film&skip=5`);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.host')).toHaveAttribute('data-state', /tutorial|playing/, { timeout: 40_000 });
    await expect(page.locator('.debug')).toHaveCount(0);
  }
  const res = await request.get('http://localhost:4175/');
  expect(res.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  const script = /src="(\/assets\/index-[^"]+\.js)"/.exec(await res.text())![1]!;
  const code = await (await request.get(`http://localhost:4175${script}`)).text();
  expect(code).toContain('Honeypot Gaming. All rights reserved');
  expect(code).not.toContain('sourceMappingURL');
  expect(await (await request.get('http://localhost:4175/licenses.txt')).text()).toContain('MIT');
});
