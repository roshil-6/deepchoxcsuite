import { useEffect, useReducer, useRef, useState } from 'preact/hooks';
import type { Game } from '@/portal/catalogue';
import { isReduced, store } from '@/portal/state';
import { Lockup } from '@/ui/Brand';
import { assistOn, fillWords, formatScore } from '@/sdk/store';
import type { HudState, MatchSetup } from '@/sdk/types';
import { Helmet, Icon } from '@/ui/icons';
import { MatchController } from './controller';
import { canTurn, goSideways, isUpright, letGo, useUpright } from './sideways';
import './host.css';

const px = (r: { x: number; y: number; w: number; h: number }) => ({ left: r.x, top: r.y, width: r.w, height: r.h });

function Modal({ children, onCancel }: { children: preact.ComponentChildren; onCancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current!.showModal(); }, []);
  return <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onCancel(); }}><div class="stack">{children}</div></dialog>;
}

function Dial({ value, text, unit, note }: NonNullable<HudState['dial']>) {
  // Three quarters of a circle, open at the bottom.
  const arc = 2 * Math.PI * 42 * 0.75;
  return (
    <div class="dial" role="img" aria-label={`${text} ${unit}`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <g transform="rotate(135 50 50)" fill="none" stroke-width="7">
          <circle cx="50" cy="50" r="42" stroke="#0b0a1fa6" stroke-dasharray={`${arc} 999`} />
          <circle cx="50" cy="50" r="42" stroke={value > 0.9 ? '#FB4B4B' : 'var(--accent)'} stroke-dasharray={`${arc * value} 999`} />
        </g>
      </svg>
      <b>{text}</b><small>{unit}</small>{note && <i>{note}</i>}
    </div>
  );
}
function MiniMap({ path, dots }: NonNullable<HudState['map']>) {
  return (
    <svg class="minimap" viewBox="0 0 100 100" aria-hidden="true">
      <path d={path} fill="none" stroke="#0b0a1f" stroke-width="7" stroke-linejoin="round" />
      <path d={path} fill="none" stroke="#f4f1ff" stroke-width="3" stroke-linejoin="round" />
      {[...dots].sort((a, b) => Number(a.me) - Number(b.me)).map((d) => (
        <circle key={d.colour} cx={d.x} cy={d.y} r={d.me ? 5.5 : 3.6} fill={d.colour} stroke={d.me ? '#fff' : '#0b0a1f'} stroke-width={d.me ? 2 : 1} />
      ))}
    </svg>
  );
}

export function GameHost({ game, setup, onExit }: { game: Game; setup: MatchSetup; onExit: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<MatchController | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [attempt, retry] = useReducer((n: number) => n + 1, 0);
  const [touch, setTouch] = useState(() => matchMedia('(pointer: coarse)').matches);
  const [debug, setDebug] = useState(() => __TOOLS__ && new URLSearchParams(location.search).has('debug'));
  const upright = useUpright();
  const { manifest: m } = game;

  useEffect(() => {
    let live = true;
    const c = new MatchController({
      root: root.current!, stage: stage.current!, surface: surface.current!,
      manifest: m, load: game.load, setup, store, reducedMotion: isReduced(),
      onChange: () => { if (live) redraw(0); },
    });
    setHost(c);
    c.hold(isUpright());
    void goSideways(root.current!);
    void c.init();
    const key = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        // An open dialog handles its own Escape.
        if (c.session.running) { e.preventDefault(); c.pause(); }
        else if (e.code === 'KeyP') c.resume();
      } else if (__TOOLS__ && e.code === 'Backquote') setDebug((d) => !d);
    };
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    addEventListener('keydown', key);
    return () => {
      live = false;
      removeEventListener('keydown', key);
      document.body.style.overflow = overflow;
      c.destroy();
      letGo();
    };
  }, [attempt]);
  useEffect(() => host?.hold(upright), [host, upright]);

  const state = host?.session.state ?? 'loading';
  const layout = host?.layout;
  const save = store.get();
  const step = m.tutorial[host?.tutorialStep ?? 0];
  const hud = host?.hud;
  // Results and errors can be read either way up. Everything else waits for the phone to be turned.
  const turn = upright && state !== 'result' && state !== 'error';

  return (
    <div class="host" ref={root} data-state={state} style={{ '--accent': m.accent }}
      onPointerDown={(e) => { if (e.pointerType === 'touch') setTouch(true); }}>
      <div class="stage" ref={stage} style={layout ? px(layout.stage) : undefined} />
      <div class="surface" ref={surface} />

      {/* The HUD uses the whole bezel when the stage does not reach the edges. */}
      {state !== 'loading' && state !== 'error' && layout && (
        <div class="hud" style={px({ x: 0, y: 0, w: layout.width, h: layout.height })}>
          <div class="corner"><span class="driver"><Helmet id={save.avatar} size={40} />{save.name}</span>
            {hud?.map && <MiniMap {...hud.map} />}</div>
          {hud?.pointer && (
            <div class={`pointer${hud.pointer.edge ? ' edge' : ''}`} style={{ left: `${hud.pointer.x}%`, top: `${hud.pointer.y}%` }}>
              <i style={{ rotate: `${hud.pointer.angle}rad` }} /><span>{hud.pointer.text}</span></div>
          )}
          {hud?.banner && <strong class="banner" role="status" key={hud.banner}>{hud.banner}</strong>}
          {hud?.dial && !touch && <Dial {...hud.dial} />}
          {hud && (
            <div class="score">
              <b>{hud.primary}</b><small>{hud.label}</small>
              {hud.rows?.map((r) => <small key={r.label} style={{ display: 'block' }}>{r.label} {r.value}</small>)}
              {hud.dial && touch && <b class="speed">{hud.dial.text}<small> {hud.dial.unit}</small></b>}
              {hud.gauge && <small style={{ display: 'block' }}>{hud.gauge.label}</small>}
              {hud.gauge && <div class="gauge" role="meter" aria-label={hud.gauge.label} aria-valuemin={0} aria-valuemax={1} aria-valuenow={hud.gauge.value}><i style={{ width: `${hud.gauge.value * 100}%` }} /></div>}
            </div>
          )}
        </div>
      )}

      {touch && !turn && host?.session.running && host.regions.map((r) => (
        <div key={r.id} class={`control${r.small ? ' small' : ''}`} data-control={r.id} style={px(r)}>
          {r.kind === 'stick' ? <i /> : r.label}
        </div>
      ))}

      {host?.session.running && (
        <button class="btn icon-only pause" aria-label="Pause" onClick={() => host.pause()}><Icon name="pause" /></button>
      )}

      {state === 'tutorial' && !turn && step && (
        <div class="coach" role="status">
          <p>{fillWords(m, setup.vehicle, ((w) => (touch ? w.touch : w.keys))(step.alt && assistOn(save, m, step.alt.assist) ? step.alt : step))}</p>
          <div class="dots" aria-hidden="true">{m.tutorial.map((s, i) => <i key={s.id} class={i < host!.tutorialStep ? 'done' : ''} />)}</div>
          <button class="btn" onClick={() => host!.skipTutorial()}>Skip tutorial</button>
        </div>
      )}

      {turn && (
        <div class="turn" role="status">
          <svg viewBox="0 0 120 120" width="132" height="132" aria-hidden="true">
            <path d="M20 44a46 46 0 0 1 80 0M100 44l3-15M100 44l-15-3" /><g><rect x="40" y="46" width="40" height="66" rx="8" /><path d="M56 104h8" /></g>
          </svg>
          <h2>Turn your phone sideways</h2>
          <p>{m.title} plays in landscape. If the screen does not turn, switch off rotation lock.</p>
          {canTurn() && <button class="btn go" onClick={() => goSideways(root.current!)}>Turn it for me</button>}
          <button class="btn" onClick={onExit}>Back to portal</button>
        </div>
      )}

      {state === 'loading' && !turn && (
        <div class="loading" role="status">{game.icon && <img src={game.icon} alt="" width="112" height="112" />}<h2>{m.title}</h2><div class="lights" aria-hidden="true"><i /><i /><i /><i /><i /></div><p>Getting to the grid</p>
          <button class="btn" onClick={onExit}>Cancel</button><div class="by"><Lockup size={30} /></div></div>
      )}

      {state === 'paused' && !turn && (
        <Modal onCancel={() => host!.resume()}>
          <h2>Paused</h2>
          <button class="btn go" onClick={() => host!.resume()}>Resume</button>
          <button class="btn" onClick={() => host!.rematch()}>Restart</button>
          <button class="btn" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : root.current!.requestFullscreen()).catch(() => {})}>
            <Icon name="expand" />{document.fullscreenElement ? 'Leave full screen' : 'Full screen'}</button>
          {m.assists?.map((a) => (
            <label class="setting" key={a.id}>{a.name}
              <input type="checkbox" checked={assistOn(save, m, a.id)} onChange={(e) => { store.setAssist(m.slug, a.id, e.currentTarget.checked); redraw(0); }} />
            </label>
          ))}
          <label class="setting">Volume
            <input type="range" min="0" max="1" step="0.05" value={save.settings.volume}
              onInput={(e) => { store.settings({ volume: Number(e.currentTarget.value) }); host!.audio.refresh(); }} />
          </label>
          <button class="btn" onClick={onExit}>Quit to portal</button>
        </Modal>
      )}

      {state === 'result' && host?.result && (
        <Modal onCancel={onExit}>
          <h2>{host.result.headline}</h2>
          {host.newBest && <p class="best">New best on this device</p>}
          <div class="setting"><span class="driver"><Helmet id={save.avatar} size={36} />{save.name}</span>
            <strong>{host.result.score === null ? 'Did not finish' : formatScore(host.result.score, host.scoring)}</strong></div>
          {host.result.details && <dl class="details">{host.result.details.map((d) => <div key={d.label}><dt>{d.label}</dt><dd>{d.value}</dd></div>)}</dl>}
          {host.next && <button class="btn go" onClick={() => host.nextStage()}>Next stage</button>}
          <button class={host.next ? 'btn' : 'btn go'} onClick={() => host.rematch()}>{host.next ? 'Ride it again' : 'Rematch'}</button>
          <button class="btn" onClick={onExit}>Back to portal</button>
        </Modal>
      )}

      {state === 'error' && (
        <Modal onCancel={onExit}>
          <h2>{m.title} stopped</h2>
          <p>It may not have downloaded fully, or 3D graphics may be turned off in this browser.</p>
          <button class="btn go" onClick={() => retry(0)}>Try again</button>
          <button class="btn" onClick={onExit}>Back to portal</button>
        </Modal>
      )}

      {__TOOLS__ && debug && host && (
        <div class="debug">
          <span>{host.stats.fps} fps · {host.stats.tier}</span>
          <span>{host.stats.drawCalls} draw calls</span>
          <span>{host.stats.triangles.toLocaleString('en')} triangles</span>
          {Object.entries(host.effects()).map(([name, on]) => (
            <label key={name}><input type="checkbox" checked={on} onChange={(e) => host.setEffect(name, e.currentTarget.checked)} />{name}</label>
          ))}
        </div>
      )}
    </div>
  );
}
