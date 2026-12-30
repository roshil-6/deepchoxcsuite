import { describe, expect, it } from 'vitest';
import { filterGames, NO_FILTERS, trending } from '@/portal/catalogue';
import { columnsFor, packBento } from '@/ui/bento';
import { fixtureGames as games } from '../fixtures/catalogue';

describe('bento grid', () => {
  it('fills a full rectangle for every count and column number', () => {
    for (let cols = 1; cols <= 14; cols++) for (let n = 0; n <= 70; n++) {
      const cells = packBento(n, cols);
      expect(cells).toHaveLength(n);
      const used = new Set<string>();
      let rows = 0;
      for (const c of cells) {
        rows = Math.max(rows, c.y + c.h);
        for (let x = c.x; x < c.x + c.w; x++) for (let y = c.y; y < c.y + c.h; y++) {
          expect(x < cols && !used.has(`${x},${y}`), `${n} in ${cols}`).toBe(true);
          used.add(`${x},${y}`);
        }
      }
      expect(used.size, `${n} in ${cols}`).toBe(rows * cols);
    }
  });
  it('uses two columns on a phone and many at 4K', () => {
    expect(columnsFor(332)).toBe(2);
    expect(columnsFor(3700)).toBeGreaterThanOrEqual(12);
  });
});

describe('catalogue', () => {
  const slugs = (f: Partial<typeof NO_FILTERS>) => filterGames(games, { ...NO_FILTERS, ...f }).map((g) => g.manifest.slug);
  it('has the ten games of the brief', () => expect(new Set(games.map((g) => g.manifest.slug)).size).toBe(10));
  it('combines text, bot, category and tag filters', () => {
    expect(slugs({})).toHaveLength(10);
    expect(slugs({ bots: true })).not.toContain('metro-sim');
    expect(slugs({ category: 'simulation' })).toEqual(['flight-sim', 'metro-sim']);
    expect(slugs({ tag: 'air' })).toEqual(['flight-sim', 'fpv-drone-race']);
    expect(slugs({ q: 'BIKE  gp' })).toEqual(['superbike-gp']);
    expect(slugs({ q: 'zzz' })).toEqual([]);
  });
  it('moves games that get played up the trending row', () => {
    expect(trending(games, {})[0]!.manifest.slug).toBe('circuit-car-racing');
    expect(trending(games, { 'flight-sim': 40 })[0]!.manifest.slug).toBe('flight-sim');
  });
});
