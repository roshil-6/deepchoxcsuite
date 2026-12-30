/**
 * Plays a game on the real GPU with the debug autopilot, then reports frame times and saves pictures.
 * GAME picks the game (circuit-car-racing), QUERY adds to the address, e.g. skip=60, VIEW presses C that many times,
 * PLANE picks the vehicle, in a game that has several. STAGE starts at that stage on a level that has stages.
 * node scripts/drive.mjs <level index> <phone|desktop> <shot times in seconds, comma separated> [quality] [name]
 */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
const [level = '0', device = 'desktop', times = '3', quality = 'high', name = ''] = process.argv.slice(2);
const game = process.env.GAME ?? 'circuit-car-racing';
const phone = device === 'phone';
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio', ...(process.env.SLOW ? [] : ['--force_high_performance_gpu'])] });
const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : process.env.COVER ? { width: 1280, height: 960 } : { width: 1440, height: 810 }, deviceScaleFactor: phone ? 3 : 1, hasTouch: phone, isMobile: phone });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text().slice(0, 900)); });
page.on('pageerror', (e) => errors.push(String(e.stack).slice(0, 900)));
await page.addInitScript(([q, slug, stages]) => {
  const key = 'slipway.save';
  const save = JSON.parse(localStorage.getItem(key) ?? 'null');
  if (!save) localStorage.setItem(key, JSON.stringify({ settings: { quality: q }, tutorials: [slug], stages }));
}, [quality, game, process.env.STAGE ? Object.fromEntries(JSON.parse(readFileSync(`games/${game}/manifest.json`, 'utf8')).levels.map((l) => [`${game}/${l.id}`, Number(process.env.STAGE)])) : {}]);
await page.goto(`${process.env.URL ?? 'http://localhost:4174'}/game/${game}?debug=auto${process.env.QUERY ? `&${process.env.QUERY}` : ''}`);
await page.locator('select, [role=radiogroup]').first().waitFor({ timeout: 3000 }).catch(() => {});
const names = JSON.parse(readFileSync(`games/${game}/manifest.json`, 'utf8')).levels.map((l) => l.name.split(',')[0]);
const { vehicles, levels } = JSON.parse(readFileSync(`games/${game}/manifest.json`, 'utf8'));
if (vehicles) await page.getByRole('button', { name: vehicles.list.find((v) => v.id === (process.env.PLANE ?? levels[level].vehicles?.[0] ?? vehicles.list[0].id)).name, exact: true }).click();
await page.getByRole('button', { name: new RegExp(names[level]) }).or(page.getByLabel(new RegExp(names[level]))).first().click({ timeout: 3000 }).catch((e) => errors.push(`level: ${e.message.slice(0, 200)}`));
const began = Date.now();
await page.getByRole('button', { name: 'Play', exact: true }).click();
await page.waitForFunction(() => ['playing', 'tutorial', 'error'].includes(document.querySelector('.host')?.dataset.state), null, { timeout: 40000 }).catch(() => errors.push('never started'));
const loaded = Date.now() - began;
if (await page.locator('.host[data-state=tutorial]').count()) await page.getByRole('button', { name: 'Skip tutorial' }).click();
await page.evaluate(() => { window.gaps = []; let last = performance.now(); const f = (t) => { gaps.push(t - last); last = t; requestAnimationFrame(f); }; requestAnimationFrame(f); });
if (process.env.COVER) await page.addStyleTag({ content: '.host > :not(.stage) { visibility: hidden !important }' });
for (let i = 0; i < Number(process.env.VIEW ?? 0); i++) { await page.keyboard.press('KeyC', { delay: 350 }); await page.waitForTimeout(120); }
const start = Date.now();
for (const t of times.split(',').map(Number)) {
  await page.waitForTimeout(Math.max(0, t * 1000 - (Date.now() - start)));
  await page.screenshot({ path: `test-results/shots/${name || `${game}-${level}-${device}`}-${t}.png` });
}
const out = await page.evaluate(() => {
  const g = gaps.slice(30).sort((a, b) => a - b);
  const gl = document.querySelector('canvas')?.getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  return { frames: g.length, median: g[g.length >> 1], p95: g[Math.floor(g.length * 0.95)], worst: g.at(-1), debug: document.querySelector('.debug')?.innerText.split('\n').slice(0, 3).join(' | '), gpu: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL) };
});
console.log(JSON.stringify({ level, device, quality, loaded, ...out, errors: [...new Set(errors)].slice(0, 6) }, null, 1));
await browser.close();
