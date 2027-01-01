// Draws the PNG icons and the link-preview pictures from the mark in src/brand.ts and the game covers.
// Run after changing either: node scripts/brand.mjs
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const mark = /MARK = '([^']+)'/.exec(readFileSync('src/brand.ts', 'utf8'))[1];
const data = (file, type) => `data:${type};base64,${readFileSync(file).toString('base64')}`;
const font = readdirSync('node_modules/@fontsource-variable/unbounded/files').find((f) => /-latin-wght-normal\.woff2$/.test(f));
const N = (h) => `<svg height="${h}" width="${h * 0.917}" style="flex:none" viewBox="-5 -5 110 120"><linearGradient id="n" x1="25" y1="0" x2="68" y2="112" gradientUnits="userSpaceOnUse"><stop stop-color="#f4eaff"/><stop offset=".42" stop-color="#d7b8fa"/><stop offset="1" stop-color="#9e66ed"/></linearGradient><path d="${mark}" fill="url(#n)"/></svg>`;
const style = `<style>@font-face{font-family:U;src:url(${data(`node_modules/@fontsource-variable/unbounded/files/${font}`, 'font/woff2')});font-weight:200 900}*{margin:0;box-sizing:border-box}body{font-family:U;color:#f4f1ff;overflow:hidden}</style>`;

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage();
async function shot(path, width, height, html, clear = false) {
  await page.setViewportSize({ width, height });
  await page.setContent(style + html);
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
  return page.screenshot(!path ? { omitBackground: true } : path.endsWith('.jpg') ? { path, quality: 84, type: 'jpeg' } : { path, omitBackground: clear });
}
const icon = (size, round, part) => `<div style="width:${size}px;height:${size}px;display:grid;place-items:center;background:#17153a;border-radius:${round ? size * 0.22 : 0}px">${N(size * part)}</div>`;
await shot('public/icon-192.png', 192, 192, icon(192, true, 0.74), true);
await shot('public/icon-512.png', 512, 512, icon(512, true, 0.74), true);
await shot('public/icon-maskable.png', 512, 512, icon(512, false, 0.54));
await shot('public/apple-touch-icon.png', 180, 180, icon(180, false, 0.68));

// favicon.ico: a small header, one 16-byte entry per size, then the PNGs themselves.
const sizes = [16, 32, 48];
const pngs = [];
for (const s of sizes) pngs.push(await shot('', s, s, icon(s, true, 0.8)));
const ico = Buffer.alloc(6 + 16 * sizes.length);
ico.writeUInt16LE(1, 2);
ico.writeUInt16LE(sizes.length, 4);
let at = ico.length;
sizes.forEach((s, i) => {
  const e = 6 + 16 * i;
  ico.writeUInt8(s, e);
  ico.writeUInt8(s, e + 1);
  ico.writeUInt16LE(1, e + 4);
  ico.writeUInt16LE(32, e + 6);
  ico.writeUInt32LE(pngs[i].length, e + 8);
  ico.writeUInt32LE(at, e + 12);
  at += pngs[i].length;
});
writeFileSync('public/favicon.ico', Buffer.concat([ico, ...pngs]));

mkdirSync('public/og', { recursive: true });
const games = readdirSync('games').map((d) => ({ d, ...JSON.parse(readFileSync(`games/${d}/manifest.json`, 'utf8')) })).filter((g) => g.status === 'ready');
const cover = (g) => data(`games/${g.d}/assets/cover.webp`, 'image/webp');
const lockup = (h) => `<div style="display:flex;align-items:center;gap:${h * 0.24}px">${N(h)}<div style="font-weight:700;font-size:${h * 0.44}px;line-height:1.1">northrosc<div style="font-size:${h * 0.27}px;font-weight:500;color:#d7b8fa;margin-top:${h * 0.06}px;white-space:nowrap">by Honeypot Gaming</div></div></div>`;
for (const g of games) {
  await shot(`public/og/${g.slug}.jpg`, 1200, 630, `<img src="${cover(g)}" style="position:absolute;width:1200px;height:630px;object-fit:cover"><div style="position:absolute;inset:0;background:linear-gradient(0deg,#0b0a1f 4%,#0b0a1fb8 34%,transparent 66%)"></div>
    <div style="position:absolute;left:60px;right:60px;bottom:52px;display:flex;justify-content:space-between;align-items:end;gap:40px"><h1 style="font-size:62px;line-height:1.1;font-weight:800;max-width:700px">${g.title}</h1>${lockup(76)}</div>`);
}
await shot('public/og/home.jpg', 1200, 630, `<body style="background:#0b0a1f"><div style="position:absolute;inset:0;display:grid;grid-template-columns:1fr 1fr;gap:10px;left:560px;padding:10px 10px 10px 0">${games.slice(0, 4).map((g) => `<img src="${cover(g)}" style="width:100%;height:300px;object-fit:cover;border-radius:16px">`).join('')}</div>
  <div style="position:absolute;left:60px;top:0;bottom:0;width:470px;display:flex;flex-direction:column;justify-content:center;gap:44px">${lockup(98)}<p style="font-size:29px;line-height:1.4;font-weight:500">Free 3D racing and flying games in your browser</p></div>`);
await browser.close();
