import type { QualityTier } from './quality';
import type { Difficulty, GameLevel, GameManifest, MatchSetup } from './types';

export interface ScoreEntry { name: string; value: number; level: string; difficulty: Difficulty | null; at: number }
export interface Settings {
  volume: number;
  haptics: boolean;
  motion: 'system' | 'reduced' | 'full';
  motionBlur: boolean;
  quality: 'auto' | QualityTier;
}
export type LastSetup = Pick<MatchSetup, 'difficulty' | 'level'> & { vehicle?: string };
export interface SaveData {
  version: 1;
  name: string;
  avatar: number;
  favourites: string[];
  recent: { slug: string; at: number }[];
  plays: Record<string, number>;
  scores: Record<string, ScoreEntry[]>;
  tutorials: string[];
  setups: Record<string, LastSetup>;
  /** Highest stage open to the player, under `game/level`. */
  stages: Record<string, number>;
  saves: Record<string, unknown>;
  /** Help options the player has changed, per game. */
  assists: Record<string, Record<string, boolean>>;
  settings: Settings;
}

export const DEFAULT_NAME = 'Player';
export const SAVE_KEY = 'slipway.save';
export const SCORES_PER_LEVEL = 10;

export const emptySave = (): SaveData => ({
  version: 1,
  name: DEFAULT_NAME, avatar: 1,
  favourites: [], recent: [], plays: {}, scores: {}, tutorials: [], setups: {}, stages: {}, saves: {}, assists: {},
  settings: { volume: 0.8, haptics: true, motion: 'system', motionBlur: true, quality: 'auto' },
});

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Fills missing or wrongly shaped fields from defaults and keeps everything else, even fields it no longer uses. */
export function parseSave(raw: string | null): SaveData {
  const base = emptySave();
  if (!raw) return base;
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return base; }
  if (!isObject(data)) return base;
  const out: Record<string, unknown> = { ...data, ...base };
  // Older saves held two players. The first one is the player now.
  if (Array.isArray(data.names) && data.names[0] !== 'Player 1') data.name ??= data.names[0];
  if (Array.isArray(data.avatars)) data.avatar ??= data.avatars[0];
  for (const [key, fallback] of Object.entries(base)) {
    const v = data[key];
    if (key === 'version' || v === undefined) continue;
    if (key === 'settings' && isObject(v)) out[key] = { ...base.settings, ...v };
    else if (typeof fallback !== 'object') { if (typeof v === typeof fallback) out[key] = v; }
    else if (Array.isArray(fallback) ? Array.isArray(v) : isObject(v)) out[key] = v;
  }
  return out as unknown as SaveData;
}

type KV = Pick<Storage, 'getItem' | 'setItem'>;

export class Store {
  private data: SaveData;
  private readonly listeners = new Set<() => void>();
  constructor(private readonly kv: KV | null) {
    let raw: string | null = null;
    try { raw = kv?.getItem(SAVE_KEY) ?? null; } catch { /* storage blocked: play without saving */ }
    this.data = parseSave(raw);
  }
  get = (): SaveData => this.data;
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  update(change: (d: SaveData) => Partial<SaveData>): void {
    this.data = { ...this.data, ...change(this.data) };
    try { this.kv?.setItem(SAVE_KEY, JSON.stringify(this.data)); } catch { /* full or blocked: keep in memory */ }
    this.listeners.forEach((fn) => fn());
  }

  settings(change: Partial<Settings>): void {
    this.update((d) => ({ settings: { ...d.settings, ...change } }));
  }
  setAssist(slug: string, id: string, on: boolean): void {
    this.update((d) => ({ assists: { ...d.assists, [slug]: { ...d.assists[slug], [id]: on } } }));
  }
  toggleFavourite(slug: string): void {
    this.update((d) => ({
      favourites: d.favourites.includes(slug) ? d.favourites.filter((s) => s !== slug) : [slug, ...d.favourites],
    }));
  }
  recordPlay(slug: string, at = Date.now()): void {
    this.update((d) => ({
      recent: [{ slug, at }, ...d.recent.filter((r) => r.slug !== slug)].slice(0, 24),
      plays: { ...d.plays, [slug]: (d.plays[slug] ?? 0) + 1 },
    }));
  }
  unlockStage(slug: string, level: string, stage: number): void {
    const key = `${slug}/${level}`;
    if (stage > (this.data.stages[key] ?? 1)) this.update((d) => ({ stages: { ...d.stages, [key]: stage } }));
  }
  /** Returns true for a new best on that level. */
  addScore(slug: string, entry: ScoreEntry, scoring: 'points' | 'time'): boolean {
    if (!Number.isFinite(entry.value)) return false;
    const all = this.data.scores[slug] ?? [];
    const ranked = rankScores([...all.filter((s) => s.level === entry.level), entry], scoring);
    this.update((d) => ({
      scores: {
        ...d.scores,
        [slug]: [...all.filter((s) => s.level !== entry.level), ...ranked.slice(0, SCORES_PER_LEVEL)],
      },
    }));
    return ranked[0] === entry;
  }
}

/** The highest stage the player may start, within the level's own range. */
export const openStage = (d: SaveData, slug: string, level: GameLevel | undefined): number =>
  Math.max(1, Math.min(level?.stages ?? 1, Math.floor(Number(d.stages[`${slug}/${level?.id}`]) || 1)));
export const scoringOf = (m: GameManifest, level: string) => m.levels.find((l) => l.id === level)?.scoring ?? m.scoring;

/** The places a vehicle can use. */
export const levelsFor = (m: GameManifest, vehicle: string) => m.levels.filter((l) => !l.vehicles || l.vehicles.includes(vehicle));
/** Fills the `{name}` marks of a tutorial line with the chosen vehicle's words. */
export const fillWords = (m: GameManifest, vehicle: string, text: string) =>
  text.replace(/\{(\w+)\}/g, (all, key: string) => m.vehicles?.list.find((v) => v.id === vehicle)?.words?.[key] ?? all);

export const assistOn = (d: SaveData, m: GameManifest, id: string): boolean =>
  d.assists[m.slug]?.[id] ?? m.assists?.find((a) => a.id === id)?.on ?? false;

/** Best first. Equal scores keep the earlier one on top. */
export function rankScores(list: ScoreEntry[], scoring: 'points' | 'time'): ScoreEntry[] {
  return [...list].sort((a, b) => (scoring === 'time' ? a.value - b.value : b.value - a.value) || a.at - b.at);
}

export function formatScore(value: number, scoring: 'points' | 'time'): string {
  if (scoring === 'points') return Math.round(value).toLocaleString('en');
  const ms = Math.round(value);
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}
