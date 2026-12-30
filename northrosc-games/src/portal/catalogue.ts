import type { CategoryId, GameManifest, GameModule } from '@/sdk/types';
import type { SaveData } from '@/sdk/store';

export interface Game { manifest: GameManifest; cover: string; icon?: string; video?: string; load: () => Promise<GameModule> }

export interface Category { id: CategoryId; name: string; accent: string; line: string }
export const CATEGORIES: Category[] = [
  { id: 'racing', name: 'Racing', accent: '#F43F8E', line: 'First to the flag, on tarmac, dirt, water or air.' },
  { id: 'simulation', name: 'Simulation', accent: '#22D3EE', line: 'Real handling, real limits, no rush.' },
];
export const categoryOf = (id: string) => CATEGORIES.find((c) => c.id === id);

const manifests = import.meta.glob<GameManifest>('/games/*/manifest.json', { eager: true, import: 'default' });
const covers = import.meta.glob<string>('/games/*/assets/cover.{svg,webp,png}', { eager: true, query: '?url', import: 'default' });
const icons = import.meta.glob<string>('/games/*/assets/icon.svg', { eager: true, query: '?url', import: 'default' });
const videos = import.meta.glob<string>('/games/*/assets/preview.mp4', { eager: true, query: '?url', import: 'default' });
const modules = import.meta.glob<{ default: GameModule }>('/games/*/index.ts');

function installed(): Game[] {
  return Object.entries(manifests).flatMap(([path, manifest]) => {
    const dir = path.slice(0, path.lastIndexOf('/'));
    const cover = Object.entries(covers).find(([p]) => p.startsWith(`${dir}/`))?.[1];
    const load = modules[`${dir}/index.ts`];
    // Unfinished games stay out, and so does anything missing its cover or code.
    if (manifest.status !== 'ready' || !cover || !load) return [];
    return [{ manifest, cover, icon: icons[`${dir}/assets/icon.svg`], video: videos[`${dir}/assets/preview.mp4`], load: async () => (await load()).default }];
  });
}

export let GAMES: Game[] = [];
export async function loadCatalogue(): Promise<void> {
  // Replaced with `false` in a normal build, so sample games are never shipped.
  GAMES = import.meta.env.MODE === 'fixtures' ? (await import('../../tests/fixtures/catalogue')).fixtureGames : installed();
}
export const findGame = (slug: string) => GAMES.find((g) => g.manifest.slug === slug);

export interface Filters { q: string; bots: boolean; category: string; tag: string }
export const NO_FILTERS: Filters = { q: '', bots: false, category: '', tag: '' };

export function filterGames(games: Game[], f: Filters): Game[] {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return games.filter(({ manifest: m }) => {
    const text = [m.title, m.tagline, m.category, ...m.tags].join(' ').toLowerCase();
    return (
      words.every((w) => text.includes(w)) &&
      (!f.bots || m.bots) &&
      (!f.category || m.category === f.category) && (!f.tag || m.tags.includes(f.tag))
    );
  });
}

/** Editorial rank, nudged by what gets played on this device. Nothing is sent anywhere. */
export function trending(games: Game[], plays: SaveData['plays']): Game[] {
  const score = (g: Game) => g.manifest.rank - Math.min(6, Math.log2(1 + (plays[g.manifest.slug] ?? 0)) * 1.5);
  return [...games].sort((a, b) => score(a) - score(b) || a.manifest.title.localeCompare(b.manifest.title));
}
