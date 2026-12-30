import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Plugin } from 'vite';
import { ABOUT, BRAND, STUDIO, TAGLINE } from '../../src/brand.ts';

/** Gives every page its own title, description and link preview, because crawlers and chat apps do not run the site's code. */
export function sharing(): Plugin {
  // Vercel names the site's own address, so nothing has to be set there.
  const onVercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const site = (process.env.SITE_URL || (onVercel ? `https://${onVercel}` : '')).replace(/\/+$/, '');
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  let out = 'dist';
  let real = true;
  return {
    name: 'sharing',
    apply: 'build',
    configResolved(c) { out = c.build.outDir; real = c.mode !== 'fixtures'; },
    closeBundle() {
      if (!existsSync(`${out}/index.html`)) return;
      const html = readFileSync(`${out}/index.html`, 'utf8');
      const games = real ? globSync('games/*/manifest.json').sort().map((f) => JSON.parse(readFileSync(f, 'utf8')) as { slug: string; title: string; tagline: string; status: string }).filter((g) => g.status === 'ready') : [];
      const pages = [
        { path: '', title: `${BRAND}: ${TAGLINE}`, line: ABOUT, image: 'og/home.jpg' },
        { path: 'search', title: `Search | ${BRAND}`, line: ABOUT, image: 'og/home.jpg' },
        { path: 'category/racing', title: `Racing | ${BRAND}`, line: 'First to the flag, on tarmac, dirt, water or air.', image: 'og/home.jpg' },
        { path: 'category/simulation', title: `Simulation | ${BRAND}`, line: 'Real handling, real limits, no rush.', image: 'og/home.jpg' },
        { path: 'about', title: `About | ${BRAND}`, line: `${BRAND} is made by ${STUDIO}.`, image: 'og/home.jpg' },
        { path: 'help', title: `Help | ${BRAND}`, line: 'Controls, speed, offline play and saved progress.', image: 'og/home.jpg' },
        { path: 'privacy', title: `Privacy | ${BRAND}`, line: 'Your progress stays on your device.', image: 'og/home.jpg' },
        ...games.map((g) => ({ path: `game/${g.slug}`, title: `${g.title} | ${BRAND}`, line: g.tagline, image: `og/${g.slug}.jpg` })),
      ];
      for (const p of pages) {
        const data = p.path.startsWith('game/')
          ? { '@context': 'https://schema.org', '@type': 'VideoGame', name: p.title.split(' | ')[0], description: p.line, applicationCategory: 'Game', operatingSystem: 'Web browser', playMode: 'SinglePlayer', author: { '@type': 'Organization', name: STUDIO } }
          : !p.path && { '@context': 'https://schema.org', '@type': 'WebSite', name: BRAND, description: ABOUT, publisher: { '@type': 'Organization', name: STUDIO } };
        const head = [
          `<title>${esc(p.title)}</title>`, `<meta name="description" content="${esc(p.line)}" />`,
          `<meta name="author" content="${STUDIO}" />`, `<meta name="copyright" content="${STUDIO}" />`, `<meta property="og:type" content="website" />`, `<meta property="og:site_name" content="${BRAND}" />`,
          `<meta property="og:title" content="${esc(p.title)}" />`, `<meta property="og:description" content="${esc(p.line)}" />`,
          `<meta property="og:image" content="${site}/${p.image}" />`, `<meta property="og:image:width" content="1200" />`, `<meta property="og:image:height" content="630" />`,
          `<meta name="twitter:card" content="summary_large_image" />`,
          ...(site ? [`<meta property="og:url" content="${site}/${p.path}" />`, `<link rel="canonical" href="${site}/${p.path}" />`] : []),
          ...(data ? [`<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`] : []),
        ].join('\n    ');
        const page = html.replace(/<!--head-->[^]*<!--\/head-->/, () => head);
        // about.html answers /about on every common host, with no slash added.
        const file = `${out}/${p.path || 'index'}.html`;
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, page);
      }
      if (!site) return;
      writeFileSync(`${out}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((p) => `  <url><loc>${site}/${p.path}</loc></url>`).join('\n')}\n</urlset>\n`);
      writeFileSync(`${out}/robots.txt`, `User-agent: *\nAllow: /\nSitemap: ${site}/sitemap.xml\n`);
    },
  };
}
