import type { Game } from '@/portal/catalogue';
import { createNoise2, fbm } from '@/sdk/noise';
import type { CategoryId, GameManifest } from '@/sdk/types';

/** Sample data for layout and flow tests. A normal build never includes this folder. */
type Row = [slug: string, title: string, category: CategoryId, tags: string[], tagline: string, accent: string, ground: string];
const ROWS: Row[] = [
  ['circuit-car-racing', 'Circuit Car Racing', 'racing', ['cars'], 'Brake late, tuck into the slipstream, hit every checkpoint.', '#F43F8E', '#1b1a2b'],
  ['street-drift', 'Street Drift', 'racing', ['cars', 'drift'], 'Hold the angle and keep the combo off the wall.', '#7C3AED', '#141230'],
  ['superbike-gp', 'Superbike GP', 'racing', ['bikes'], 'Lean until the tyres complain, then a little less.', '#22D3EE', '#1d1c33'],
  ['dirt-bike-motocross', 'Dirt Bike Motocross', 'racing', ['bikes', 'off-road'], 'Pitch it in the air and land it on the slope.', '#FBBF24', '#5a2f22'],
  ['powerboat-race', 'Powerboat Race', 'racing', ['water'], 'Read the swell and thread the buoy gates.', '#22D3EE', '#0f4c75'],
  ['flight-sim', 'Flight Sim', 'simulation', ['air'], 'Lift, drag and one good landing.', '#FBBF24', '#23407a'],
  ['metro-sim', 'Metro Sim', 'simulation', ['rail'], 'Stop on the mark and leave on the minute.', '#A3E635', '#20243d'],
  ['off-road-rally', 'Off-Road Rally', 'racing', ['cars', 'off-road'], 'Trust the pace notes over the crest.', '#A3E635', '#3c3620'],
  ['monster-truck-arena', 'Monster Truck Arena', 'racing', ['cars', 'stunts'], 'Crush it, flip it, land it on the wheels.', '#F43F8E', '#4a2440'],
  ['fpv-drone-race', 'FPV Drone Race', 'racing', ['air'], 'Full thrust through the gates before the battery fades.', '#7C3AED', '#1a1746'],
];

function cover(seed: number, accent: string, ground: string): string {
  const noise = createNoise2(seed * 97 + 5);
  const ridge = (base: number, amp: number, f: number) =>
    `M0 600V${base}` + Array.from({ length: 41 }, (_, i) => `L${i * 20} ${(base - Math.abs(fbm(noise, i * f, base)) * amp).toFixed(0)}`).join('') + 'V600Z';
  const x = 260 + ((seed * 137) % 280);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><defs>
<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0B0A1F"/><stop offset=".45" stop-color="#3b1d86"/><stop offset=".66" stop-color="${accent}"/></linearGradient></defs>
<rect width="800" height="600" fill="url(#s)"/><circle cx="${x}" cy="280" r="${60 + ((seed * 31) % 50)}" fill="#FFE7B0"/>
<path d="${ridge(340, 260, 0.13)}" fill="#4a2690" opacity=".85"/><path d="${ridge(385, 150, 0.2)}" fill="#251a5c"/>
<path d="M0 400h800v200H0Z" fill="${ground}"/><path d="M${x - 14} 398h28L${x + 330} 600H${x - 330}Z" fill="#0d0c1c"/>
<path d="M${x - 14} 398 ${x - 330} 600h26L${x - 8} 398Z" fill="#22D3EE"/><path d="M${x + 14} 398 ${x + 330} 600h-26L${x + 8} 398Z" fill="#F43F8E"/>
<path d="M${x - 2} 420h4l3 30h-10ZM${x - 7} 475h14l5 45h-24ZM${x - 14} 550h28l6 50h-40Z" fill="#F4F1FF"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export const fixtureGames: Game[] = ROWS.map(([slug, title, category, tags, tagline, accent, ground], i) => {
  const manifest: GameManifest = {
    slug, title, tagline, category, tags, accent, status: 'ready', scoring: 'time',
    bots: slug !== 'metro-sim',
    addedAt: '2026-12-29', rank: i,
    rules: ['Drive through three beacons.', 'Reach the third beacon to win.'],
    levels: [{ id: 'dusk', name: 'Dusk flats' }, { id: 'night', name: 'Night flats' }, { id: 'long', name: 'Long run' }],
    controls: { stick: 'x', buttons: [{ id: 'accel', label: 'Go' }, { id: 'brake', label: 'Brake' }] },
    tutorial: [
      { id: 'steer', touch: 'Drag the left circle to steer', keys: 'Press A or D to steer' },
      { id: 'go', touch: 'Hold Go to drive', keys: 'Hold W to drive' },
    ],
  };
  return { manifest, cover: cover(i + 3, accent, ground), load: async () => (await import('./lab')).default };
});
