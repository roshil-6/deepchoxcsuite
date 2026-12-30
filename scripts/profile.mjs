/** Times each effect by switching it off. Vsync is off, so this measures work and not the screen. node scripts/profile.mjs <level> <phone|desktop> <tier> [fast]. QUICK=1 skips the per-effect rows. STAGE starts at that stage on a level that has stages. */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
const [level = '0', device = 'desktop', quality = 'low', gpu = ''] = process.argv.slice(2);
const game = process.env.GAME ?? 'circuit-car-racing';
const names = JSON.parse(readFileSync(`games/${game}/manifest.json`, 'utf8')).levels.map((l) => l.name.split(',')[0]);
const phone = device === 'phone';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio', '--disable-frame-rate-limit', '--disable-gpu-vsync', ...(gpu ? ['--force_high_performance_gpu'] : [])] });
const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 810 }, deviceScaleFactor: phone ? 3 : 1, hasTouch: phone, isMobile: phone });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 500)); });
await page.addInitScript(([q, slug, stages]) => localStorage.setItem('slipway.save', JSON.stringify({ settings: { quality: q }, tutorials: [slug], stages })), [quality, game, process.env.STAGE ? Object.fromEntries(JSON.parse(readFileSync(`games/${game}/manifest.json`, 'utf8')).levels.map((l) => [`${game}/${l.id}`, Number(process.env.STAGE)])) : {}]);
await page.goto(`${process.env.URL ?? 'http://localhost:4174'}/game/${game}?debug=auto${process.env.QUERY ? `&${process.env.QUERY}` : ''}`);
const { vehicles, levels } = JSON.parse(readFileSync(`games/${game}/manifest.json`, 'utf8'));
if (vehicles) await page.getByRole('button', { name: vehicles.list.find((v) => v.id === (process.env.PLANE ?? levels[level].vehicles?.[0] ?? vehicles.list[0].id)).name, exact: true }).click();
await page.getByRole('button', { name: new RegExp(names[level]) }).or(page.getByLabel(new RegExp(names[level]))).first().click({ timeout: 3000 }).catch(() => {});
await page.getByRole('button', { name: 'Play', exact: true }).click();
await page.locator('.host[data-state=tutorial], .host[data-state=playing]').waitFor({ timeout: 40000 });
if (await page.locator('.host[data-state=tutorial]').count()) await page.getByRole('button', { name: 'Skip tutorial' }).click();
await page.waitForTimeout(3000);
const out = await page.evaluate(async (quick) => {
  const sample = (ms) => new Promise((done) => {
    const g = []; let last = 0; const end = performance.now() + ms;
    const f = (t) => { if (last) g.push(t - last); last = t; if (performance.now() < end) requestAnimationFrame(f); else { g.sort((a, b) => a - b); done(+(g.reduce((a, b) => a + b, 0) / g.length).toFixed(1)); } };
    requestAnimationFrame(f);
  });
  const rows = { all: await sample(2500) };
  const boxes = quick ? [] : [...document.querySelectorAll('.debug label')];
  for (const b of boxes) { b.querySelector('input').click(); await sample(350); const off = await sample(1100); b.querySelector('input').click(); await sample(200); rows[`- ${b.innerText.trim()}`] = off; }
  rows.again = await sample(2000);
  const gl = document.querySelector('canvas').getContext('webgl2');
  const i = gl.getExtension('WEBGL_debug_renderer_info');
  return { gpu: gl.getParameter(i.UNMASKED_RENDERER_WEBGL).slice(7, 60), buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight], debug: document.querySelector('.debug').innerText.split('\n').slice(0, 3).join(' | '), rows };
}, Boolean(process.env.QUICK));
console.log(level, device, quality, JSON.stringify(out, null, 0).replaceAll(',"', ', "'), errors.length ? [...new Set(errors)] : 'no warnings');
await browser.close();
