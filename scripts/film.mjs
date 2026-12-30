/**
 * Records real gameplay from the debug autopilot: node scripts/film.mjs <out.mp4> <level> <seconds> <width> <height>
 * GAME and QUERY work as in drive.mjs, WAIT skips game seconds, FFMPEG names the encoder.
 * The page's frame clock is stepped by hand, so every film is a true 60 fps however long a frame takes.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
const [out, level = '0', seconds = '10', width = '1280', height = '720'] = process.argv.slice(2);
const game = process.env.GAME ?? 'circuit-car-racing';
const names = JSON.parse(readFileSync(`games/${game}/manifest.json`, 'utf8')).levels.map((l) => l.name.split(',')[0]);
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio', '--force_high_performance_gpu'] });
const page = await browser.newPage({ viewport: { width: +width, height: +height }, deviceScaleFactor: 1 });
await page.addInitScript((slug) => localStorage.setItem('slipway.save', JSON.stringify({ settings: { quality: 'high' }, tutorials: [slug] })), game);
await page.addInitScript(() => {
  const real = window.requestAnimationFrame.bind(window);
  let held = false, now = 0, queue = [];
  window.requestAnimationFrame = (f) => (held ? queue.push(f) : real((t) => { now = t; f(t); }));
  window.film = {
    hold: () => { held = true; },
    step(n, shoot) {
      for (let i = 0; i < n; i++) { now += 1000 / 60; const q = queue; queue = []; q.forEach((f) => f(now)); }
      return shoot ? document.querySelector('.stage canvas').toDataURL('image/jpeg', 0.95).slice(23) : '';
    },
  };
});
await page.goto(`${process.env.URL ?? 'http://localhost:4174'}/game/${game}?debug=auto&film&${process.env.QUERY ?? ''}`);
const { vehicles, levels } = JSON.parse(readFileSync(`games/${game}/manifest.json`, 'utf8'));
if (vehicles) await page.getByRole('button', { name: vehicles.list.find((v) => v.id === (process.env.PLANE ?? levels[level].vehicles?.[0] ?? vehicles.list[0].id)).name, exact: true }).click();
await page.getByRole('button', { name: new RegExp(names[level]) }).or(page.getByLabel(new RegExp(names[level]))).first().click();
await page.getByRole('button', { name: 'Play', exact: true }).click();
await page.locator('.host[data-state=playing]').waitFor({ timeout: 40000 });
await page.evaluate(() => new Promise((r) => { film.hold(); setTimeout(r, 200); }));
for (let i = 0; i < +(process.env.WAIT ?? 0) * 2; i++) await page.evaluate(() => film.step(30, false));
const ff = spawn(process.env.FFMPEG ?? 'ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', '60', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', out], { stdio: ['pipe', 'inherit', 'inherit'] });
for (let i = 0; i < +seconds * 60; i++)
  if (!ff.stdin.write(Buffer.from(await page.evaluate(() => film.step(1, true)), 'base64'))) await once(ff.stdin, 'drain');
ff.stdin.end();
await once(ff, 'close');
console.log(out, 'done');
await browser.close();
