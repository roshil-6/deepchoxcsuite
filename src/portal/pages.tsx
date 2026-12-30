import { useState } from 'preact/hooks';
import { GameHost } from '@/host/GameHost';
import { assistOn, DEFAULT_NAME, levelsFor, openStage } from '@/sdk/store';
import type { Difficulty, MatchSetup } from '@/sdk/types';
import { Mark } from '@/ui/Brand';
import { Hero } from '@/ui/Hero';
import { Helmet, HELMET_COUNT, Icon } from '@/ui/icons';
import { Bento, Empty, Film, Section } from '@/ui/tiles';
import { CATEGORIES, categoryOf, filterGames, findGame, GAMES, NO_FILTERS, trending, type Filters, type Game } from './catalogue';
import { navigate } from './router';
import { store, useSave } from './state';

const H1 = ({ children }: { children: preact.ComponentChildren }) => <h1 tabIndex={-1}>{children}</h1>;
const NothingYet = () => <Empty title="No games here yet" text="Games appear here once they are finished and tested." />;

export function Home() {
  const save = useSave();
  const hot = trending(GAMES, save.plays);
  const lead = hot[0];
  const recent = save.recent.flatMap((r) => findGame(r.slug) ?? []);
  const rows: { title: string; accent: string; href?: string; games: Game[] }[] = [
    { title: 'Trending', accent: '#7C3AED', href: '/search', games: hot },
    ...CATEGORIES.map((c) => ({ title: c.name, accent: c.accent, href: `/category/${c.id}`, games: hot.filter((g) => g.manifest.category === c.id) })),
    { title: 'Continue', accent: '#FBBF24', games: recent },
  ];
  return (
    <main>
      <Hero>
        <H1>Race it, fly it, drift it</H1>
        {lead ? (
          <>
            <p class="lead">3D racing and simulation, ready in seconds. Free, with no download and no account.</p>
            <div class="hero-actions">
              <a class="btn go" href={`/game/${lead.manifest.slug}`}><Icon name="play" fill />Play {lead.manifest.title}</a>
              <a class="btn" href="/search"><Icon name="search" />All games</a>
            </div>
          </>
        ) : (
          <p class="lead">3D racing and simulation in your browser. The first game, Circuit Car Racing, is being built now.</p>
        )}
      </Hero>
      {rows.filter((r) => r.games.length).map((r) => (
        <Section key={r.title} title={r.title} accent={r.accent} href={r.href}><Bento games={r.games} rows="short" /></Section>
      ))}
      <section class="promise" aria-label="Why play here">
        <Mark size={104} />
        <div><h2>Starts in seconds</h2><p>Pick a game and go. Nothing to install, nobody asking for an email address.</p></div>
        <div><h2>Works offline</h2><p>Open a game once and it stays ready for the train, the plane or a bad connection.</p></div>
        <div><h2>Plays your way</h2><p>Keyboard, gamepad or two thumbs, with driving and flying aids you can switch off.</p></div>
      </section>
    </main>
  );
}

export function CategoryPage({ id }: { id: string }) {
  const c = categoryOf(id);
  if (!c) return <NotFound />;
  const games = GAMES.filter((g) => g.manifest.category === id);
  return (
    <main class="page">
      <H1>{c.name}</H1><p class="lead">{c.line}</p>
      {games.length ? <Bento games={games} /> : <NothingYet />}
    </main>
  );
}

export function Search({ query }: { query: URLSearchParams }) {
  const f: Filters = {
    ...NO_FILTERS, q: query.get('q') ?? '', category: query.get('category') ?? '', tag: query.get('tag') ?? '',
    bots: query.has('bots'),
  };
  // Filters live in the URL, so Back and shared links restore them.
  const set = (change: Partial<Filters>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, ...change })) if (v) p.set(k, v === true ? '1' : v);
    navigate(`/search${p.size ? `?${p}` : ''}`, { replace: true });
  };
  const found = filterGames(GAMES, f);
  const tags = [...new Set(GAMES.flatMap((g) => g.manifest.tags))].sort();
  const Chip = ({ on, label, change }: { on: boolean; label: string; change: Partial<Filters> }) => (
    <button class="chip" aria-pressed={on} onClick={() => set(change)}>{label}</button>
  );
  return (
    <main class="page">
      <H1>Find a game</H1>
      <div class="filters">
        <label class="field"><span class="sr">Search games</span><Icon name="search" />
          <input type="search" placeholder="Try drift, bike or flight" value={f.q} onInput={(e) => set({ q: e.currentTarget.value })} /></label>
        <Chip on={f.bots} label="Against bots" change={{ bots: !f.bots }} />
      </div>
      <div class="chips" role="group" aria-label="Genre">
        {CATEGORIES.map((c) => <Chip key={c.id} on={f.category === c.id} label={c.name} change={{ category: f.category === c.id ? '' : c.id }} />)}
        {tags.map((t) => <Chip key={t} on={f.tag === t} label={t} change={{ tag: f.tag === t ? '' : t }} />)}
      </div>
      <p class="sr" role="status">{found.length} games found</p>
      {found.length ? <Bento games={found} /> : !GAMES.length ? <NothingYet /> : (
        <Empty title="No match" text="No game fits all of these filters.">
          <button class="btn" onClick={() => set(NO_FILTERS)}>Clear filters</button>
        </Empty>
      )}
    </main>
  );
}

export function Favourites() {
  const games = useSave().favourites.flatMap((s) => findGame(s) ?? []);
  return (
    <main class="page">
      <H1>Favourites</H1>
      {games.length ? <Bento games={games} /> : (
        <Empty title="Nothing saved yet" text="Press the heart on a game page to keep it here."><a class="btn" href="/search">Browse games</a></Empty>
      )}
    </main>
  );
}

const LEVELS: { id: Difficulty; name: string }[] = [{ id: 'easy', name: 'Easy' }, { id: 'medium', name: 'Medium' }, { id: 'hard', name: 'Hard' }];

function Choice<T extends string | number>({ legend, options, value, onPick }: { legend: string; options: { id: T; name: string }[]; value: T; onPick: (v: T) => void }) {
  return (
    <fieldset>
      <legend>{legend}</legend>
      <div class="chips">
        {options.map((o) => <button key={o.id} type="button" class="chip" aria-pressed={o.id === value} onClick={() => onPick(o.id)}>{o.name}</button>)}
      </div>
    </fieldset>
  );
}

const KEY_NAMES: Record<string, [string, string]> = {
  accel: ['W', '↑'], brake: ['S', '↓'], a: ['Space', 'Enter'], b: ['Left Shift', 'Right Shift'], c: ['C', '/'],
};

export function GamePage({ slug }: { slug: string }) {
  const game = findGame(slug);
  const save = useSave();
  const [match, setMatch] = useState<MatchSetup | null>(null);
  const m = game?.manifest;
  const last = save.setups[slug];
  const [difficulty, setDifficulty] = useState<Difficulty>(last?.difficulty ?? 'easy');
  const garage = m?.vehicles?.list ?? [];
  const [vehicle, setVehicle] = useState((garage.find((v) => v.id === last?.vehicle) ?? garage[0])?.id ?? '');
  const places = m ? levelsFor(m, vehicle) : [];
  const [wanted, setLevel] = useState(last?.level ?? '');
  // A place the chosen vehicle cannot use falls back to its first one.
  const level = (places.find((l) => l.id === wanted) ?? places[0])?.id ?? '';
  const place = m?.levels.find((l) => l.id === level);
  const open = openStage(save, slug, place);
  // The newest open stage, until the player picks another.
  const [picked, setPicked] = useState(0);
  const stage = picked && picked <= open ? picked : open;
  if (!game || !m) return <NotFound />;

  const play = () => {
    store.update((d) => ({ setups: { ...d.setups, [slug]: { difficulty, level, ...(vehicle ? { vehicle } : {}) } } }));
    setPicked(0);
    setMatch({ difficulty, level, stage, vehicle, seed: Date.now() >>> 0, tutorial: !save.tutorials.includes(slug) });
  };
  // With a power lever, W and S work the lever and the arrows move the nose.
  const lever = m.controls.stick === 'xy' && m.controls.buttons.some((b) => b.id === 'accel');
  const liked = save.favourites.includes(slug);
  const more = GAMES.filter((g) => g !== game).sort((a, b) => Number(b.manifest.category === m.category) - Number(a.manifest.category === m.category));

  return (
    <main style={{ '--accent': m.accent }}>
      <div class="page">
        <div class="gamepage">
          <div class="poster" data-cover><img src={game.cover} alt="" />{game.video && <Film src={game.video} />}<div><H1>{m.title}</H1><p class="lead">{m.tagline}</p></div></div>
          <div class="setup">
            {m.vehicles && (
              <div><Choice legend={m.vehicles.legend} value={vehicle} onPick={(v) => { setVehicle(v); setPicked(0); }} options={garage} />
                <p class="pick">{garage.find((v) => v.id === vehicle)?.line}</p></div>
            )}
            {m.bots && !place?.stages && <Choice legend="Bot level" value={difficulty} onPick={setDifficulty} options={LEVELS} />}
            {m.difficulty && <Choice legend={m.difficulty.legend} value={difficulty} onPick={setDifficulty} options={LEVELS.map((l, i) => ({ id: l.id, name: m.difficulty!.names[i]! }))} />}
            <Choice legend="Where" value={level} onPick={(l) => { setLevel(l); setPicked(0); }} options={places} />
            {place?.stages && (
              <fieldset>
                <legend>Stage: {open} of {place.stages} open</legend>
                <div class="chips stages">
                  {Array.from({ length: place.stages }, (_, i) => i + 1).map((n) => (
                    <button key={n} type="button" class="chip" aria-pressed={n === stage} disabled={n > open} aria-label={n > open ? `Stage ${n}, locked` : `Stage ${n}`} onClick={() => setPicked(n)}>{n}</button>))}
                </div>
              </fieldset>
            )}
            {m.assists && (
              <fieldset class="helps"><legend>Help</legend>
                {m.assists.map((a) => {
                  const on = assistOn(save, m, a.id);
                  return <button key={a.id} type="button" class="help" role="switch" aria-checked={on} onClick={() => store.setAssist(slug, a.id, !on)}><span><b>{a.name}</b><small>{a.line}</small></span><i aria-hidden="true" /></button>;
                })}
              </fieldset>
            )}
            <div class="play">
              <button class="btn go" onClick={play}><Icon name="play" fill />Play</button>
              <button class={`btn icon-only${liked ? ' on' : ''}`} style={{ minHeight: 56, width: 56 }} aria-pressed={liked}
                aria-label={liked ? 'Remove from favourites' : 'Add to favourites'} onClick={() => store.toggleFavourite(slug)}><Icon name="heart" fill={liked} /></button>
            </div>
          </div>
        </div>
        <div class="facts">
          <section class="panel"><h2>Rules</h2><ul>{m.rules.map((r) => <li key={r}>{r}</li>)}</ul></section>
          <section class="panel"><h2>Keys</h2>
            <dl class="keys">
              {lever ? [
                <dt key="turn">Turn</dt>, <dd key="turnk"><kbd>A D</kbd> <kbd>← →</kbd></dd>,
                <dt key="nose">Nose up and down</dt>, <dd key="nosek"><kbd>↓ ↑</kbd></dd>,
                <dt key="rudder">Rudder</dt>, <dd key="rudderk"><kbd>Q E</kbd></dd>,
              ] : [
                <dt key="stick">{m.controls.stick === 'x' ? 'Steer' : 'Move'}</dt>,
                <dd key="stickk"><kbd>{m.controls.stick === 'x' ? 'A D' : 'W A S D'}</kbd> <kbd>{m.controls.stick === 'x' ? '← →' : '← ↑ ↓ →'}</kbd></dd>,
              ]}
              {m.controls.buttons.map((b) => [<dt key={b.id}>{b.label}</dt>, <dd key={`${b.id}k`}>{KEY_NAMES[b.id]?.slice(0, lever && (b.id === 'accel' || b.id === 'brake') ? 1 : 2).map((k) => <><kbd key={k}>{k}</kbd> </>)}</dd>])}
            </dl>
            <p class="lead" style={{ fontSize: '1rem' }}>Gamepads and touch work too. On a phone, hold it sideways to play.</p>
          </section>
        </div>
      </div>
      {more.length > 0 && <Section title="More to play" accent={m.accent}><Bento games={more} rows="short" /></Section>}
      {match && <GameHost game={game} setup={match} onExit={() => setMatch(null)} />}
    </main>
  );
}

export function Profile() {
  const save = useSave();
  const s = save.settings;
  return (
    <main class="page">
      <H1>Profile</H1><p class="lead">Your name, progress and settings are stored only in this browser.</p>
      <div class="panels">
        <section class="panel">
          <h2>Player</h2>
          <label><span class="label">Name</span>
            <input type="text" maxLength={14} value={save.name} onChange={(e) => {
              const name = e.currentTarget.value.trim() || DEFAULT_NAME;
              store.update(() => ({ name }));
              e.currentTarget.value = name;
            }} /></label>
          <div><span class="label">Helmet</span>
            <div class="helmets" role="radiogroup" aria-label="Helmet">
              {Array.from({ length: HELMET_COUNT }, (_, i) => (
                <button key={i} role="radio" aria-checked={save.avatar === i} aria-label={`Helmet ${i + 1}`} onClick={() => store.update(() => ({ avatar: i }))}><Helmet id={i} size={52} /></button>))}
            </div></div>
        </section>
        <section class="panel">
          <h2>Sound and feel</h2>
          <label class="setting">Volume<input type="range" min="0" max="1" step="0.05" value={s.volume} onInput={(e) => store.settings({ volume: Number(e.currentTarget.value) })} /></label>
          <label class="setting">Vibration<input type="checkbox" checked={s.haptics} onChange={(e) => store.settings({ haptics: e.currentTarget.checked })} /></label>
        </section>
        <section class="panel">
          <h2>Picture</h2>
          <label class="setting">Animation<select value={s.motion} onChange={(e) => store.settings({ motion: e.currentTarget.value as typeof s.motion })}>
            <option value="system">Match device</option><option value="reduced">Reduced</option><option value="full">Full</option></select></label>
          <label class="setting">Graphics quality<select value={s.quality} onChange={(e) => store.settings({ quality: e.currentTarget.value as typeof s.quality })}>
            <option value="auto">Automatic</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
          <label class="setting">Motion blur<input type="checkbox" checked={s.motionBlur} onChange={(e) => store.settings({ motionBlur: e.currentTarget.checked })} /></label>
        </section>
      </div>
    </main>
  );
}

export function NotFound() {
  return <main class="page"><H1>Off the track</H1><Empty title="This page does not exist" text="The link may be old or mistyped."><a class="btn go" href="/">Go home</a></Empty></main>;
}
