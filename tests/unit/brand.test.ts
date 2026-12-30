import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ABOUT, BRAND, MARK, TAGLINE } from '@/brand';

const read = (f: string) => readFileSync(f, 'utf8');

test('the page, the installed app and the icon use the same name and mark', () => {
  const html = read('index.html');
  expect(html).toContain(`<title>${BRAND}: ${TAGLINE}</title>`);
  expect(html).toContain(ABOUT);
  const app = JSON.parse(read('public/manifest.webmanifest')) as { name: string; description: string; icons: { src: string }[]; shortcuts: { url: string }[] };
  expect(app.name).toBe(BRAND);
  expect(app.description).toBe(ABOUT);
  for (const i of app.icons) expect(existsSync(`public${i.src}`), i.src).toBe(true);
  for (const s of app.shortcuts) expect(existsSync(`games${s.url.replace('/game', '')}/manifest.json`), s.url).toBe(true);
  expect(read('public/icon.svg')).toContain(MARK);
});

test('every finished game has a share picture', () => {
  for (const d of readdirSync('games')) {
    const m = JSON.parse(read(`games/${d}/manifest.json`)) as { slug: string; status: string };
    if (m.status === 'ready') expect(existsSync(`public/og/${m.slug}.jpg`), m.slug).toBe(true);
  }
});

test('the old working name is gone from everything players read', () => {
  const files = readdirSync('.', { recursive: true, encoding: 'utf8' }).filter((f) => /^(src|games|public|index)/.test(f) && /\.(tsx?|json|html|css|webmanifest|svg)$/.test(f));
  expect(files.length).toBeGreaterThan(50);
  // The save key keeps the old name so nobody loses their scores.
  for (const f of files) expect(read(f).replaceAll('slipway.save', ''), f).not.toMatch(/slipway/i);
});
