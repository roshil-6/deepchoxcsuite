import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Game } from '@/portal/catalogue';
import { isReduced } from '@/portal/state';
import { columnsFor, packBento, rowLimit } from './bento';

/** Silent gameplay film that fades in over the cover once it is really playing. */
export function Film({ src }: { src: string }) {
  const [on, setOn] = useState(false);
  if (isReduced()) return null;
  return <video class={`film${on ? ' on' : ''}`} src={src} muted loop autoplay playsInline disablePictureInPicture tabIndex={-1} aria-hidden="true" onPlaying={() => setOn(true)} />;
}

export function Tile({ game, wide }: { game: Game; wide: boolean }) {
  const { manifest: m, cover, video } = game;
  const timer = useRef(0);
  const [live, setLive] = useState(false);
  const end = () => { clearTimeout(timer.current); setLive(false); };
  const begin = () => {
    if (!video || isReduced()) return;
    clearTimeout(timer.current);
    // Skipping across the grid should not download every film it passes.
    timer.current = window.setTimeout(() => setLive(true), 220);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <a class="tile" href={`/game/${m.slug}`} style={{ '--accent': m.accent }}
      onPointerEnter={begin} onPointerLeave={end} onFocus={begin} onBlur={end}>
      <span class="tile-art" data-cover>
        <img src={cover} alt="" loading="lazy" decoding="async" draggable={false} />
        {live && <Film src={video!} />}
      </span>
      <span class="tile-text">
        <strong>{m.title}</strong>
        {wide && <span class="tile-line">{m.tagline}</span>}
      </span>
    </a>
  );
}

export function Bento({ games, rows }: { games: Game[]; rows?: 'short' }) {
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setCols(columnsFor(el.clientWidth));
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const shown = rows === 'short' && cols ? games.slice(0, rowLimit(cols)) : games;
  const cells = cols ? packBento(shown.length, cols) : [];
  return (
    <div class="bento" ref={ref} style={{ '--cols': cols || 2 }}>
      {cells.map((c, i) => (
        <div key={shown[i]!.manifest.slug} class={`cell${c.h > 1 ? ' big' : ''}`}
          style={{ gridColumn: `${c.x + 1} / span ${c.w}`, gridRow: `${c.y + 1} / span ${c.h}` }}>
          <Tile game={shown[i]!} wide={c.w > 1} />
        </div>
      ))}
    </div>
  );
}

export function Section({ title, accent, href, children }: { title: string; accent: string; href?: string; children: ComponentChildren }) {
  return (
    <section class="section" style={{ '--accent': accent }}>
      <header>
        <h2>{title}</h2>
        {href && <a href={href}>See all<span class="sr"> {title}</span></a>}
      </header>
      {children}
    </section>
  );
}

/** Used wherever a list can be empty: the road artwork keeps the region designed. */
export function Empty({ title, text, children }: { title: string; text: string; children?: ComponentChildren }) {
  return (
    <div class="empty">
      <svg viewBox="0 0 1200 400" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs>
          <linearGradient id="e" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7C3AED" stop-opacity="0" /><stop offset="1" stop-color="#7C3AED" stop-opacity=".55" /></linearGradient>
        </defs>
        <path d="M0 260 180 170 330 235 520 130 690 225 860 150 1010 220 1200 140V400H0Z" fill="url(#e)" />
        <path d="M560 236 90 400h1020L640 236Z" fill="#0B0A1F" />
        <path d="M560 236 90 400" stroke="#22D3EE" stroke-width="4" /><path d="M640 236l470 164" stroke="#F43F8E" stroke-width="4" />
        <path d="M600 246v14M600 276v24M600 324v46" stroke="#FBBF24" stroke-width="5" />
      </svg>
      <div><h2>{title}</h2><p>{text}</p>{children}</div>
    </div>
  );
}
