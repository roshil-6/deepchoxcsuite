import type { AudioEngine } from './audio';
import type { Haptics } from './haptics';
import type { InputHub } from './input';
import type { Layout } from './layout';
import type { QualityTier } from './quality';
import type { Rng } from './rng';

export type CategoryId = 'racing' | 'simulation';
export type Difficulty = 'easy' | 'medium' | 'hard';

export interface TouchButton {
  id: string;
  label: string;
}

/** What the player steers with. The host draws matching touch controls. */
export interface ControlScheme {
  stick: 'x' | 'xy' | 'dual';
  buttons: TouchButton[];
}

export interface GameLevel {
  id: string;
  name: string;
  /** Ridden alone, in this many stages. Winning one unlocks the next. */
  stages?: number;
  /** Overrides the game's scoring here. */
  scoring?: 'points' | 'time';
  /** Which vehicles may be used here. Left out means all of them. */
  vehicles?: string[];
}

/** Something the player can choose to drive or fly. */
export interface Vehicle {
  id: string;
  name: string;
  line: string;
  /** Fills `{name}` marks in the tutorial, for numbers that differ per vehicle. */
  words?: Record<string, string>;
}

export interface TutorialStep {
  id: string;
  touch: string;
  keys: string;
  /** Wording while the named help option is on. */
  alt?: { assist: string; touch: string; keys: string };
}

/** Optional help the player can switch on or off, before or during a match. */
export interface Assist { id: string; name: string; line: string; on: boolean }

export interface GameManifest {
  slug: string;
  title: string;
  tagline: string;
  category: CategoryId;
  tags: string[];
  /** Only `ready` games appear in the portal. */
  status: 'dev' | 'ready';
  /** Whether the player races computer rivals. Every game is for one player. */
  bots: boolean;
  /** Decides leaderboard order: more points win, or the lowest time wins. */
  scoring: 'points' | 'time';
  accent: string;
  addedAt: string;
  /** Editorial order for the Trending row; lower comes first. */
  rank: number;
  rules: string[];
  levels: GameLevel[];
  /** Choices shown above the places. Picking one lists only the places it can use. */
  vehicles?: { legend: string; list: Vehicle[] };
  controls: ControlScheme;
  tutorial: TutorialStep[];
  assists?: Assist[];
  /** What Easy, Medium and Hard are called in a game without bots. */
  difficulty?: { legend: string; names: [string, string, string] };
}

export interface MatchSetup {
  difficulty: Difficulty;
  level: string;
  /** From 1. Always 1 on a level without stages. */
  stage: number;
  /** Id from the manifest's `vehicles`, or empty in a game without them. */
  vehicle: string;
  seed: number;
  tutorial: boolean;
}

export interface MatchResult {
  outcome: 'win' | 'lose' | 'draw';
  headline: string;
  /** In the unit of `manifest.scoring` (points or milliseconds). Null means did not finish. */
  score: number | null;
  /** How the score was made up. */
  details?: { label: string; value: string }[];
}

export interface HudState {
  primary: string;
  label: string;
  rows?: { label: string; value: string }[];
  /** 0..1 gauge, for example damage or battery. */
  gauge?: { label: string; value: number };
  /** Round instrument: 0..1 needle, big number, unit, and a small note such as the gear. */
  dial?: { value: number; text: string; unit: string; note?: string };
  /** Overview in a 100 x 100 box. */
  map?: { path: string; dots: { x: number; y: number; colour: string; me: boolean }[] };
  /** Marks a place in the world, in percent of the stage. `edge` points off screen. */
  pointer?: { x: number; y: number; angle: number; edge: boolean; text: string };
  /** Large message across the middle of the view. */
  banner?: string;
}

export interface GameContext {
  container: HTMLElement;
  input: InputHub;
  audio: AudioEngine;
  haptics: Haptics;
  reducedMotion: boolean;
  /** The player's motion blur setting. */
  motionBlur(): boolean;
  /** Whether a help option is on right now. */
  assist(id: string): boolean;
  quality(): QualityTier;
  layout(): Layout;
  random(seed: number): Rng;
  setHud(hud: HudState): void;
  completeTutorialStep(id: string): void;
  finish(result: MatchResult): void;
  save: { get<T>(fallback: T): T; set(value: unknown): void };
}

export interface RenderStats {
  drawCalls: number;
  triangles: number;
}

/** One loaded game. Assets survive rematches: `start` only resets the match. */
export interface GameInstance {
  start(setup: MatchSetup): void;
  update(dt: number): void;
  render(alpha: number, frameDt: number): void;
  resize(layout: Layout): void;
  setQuality?(tier: QualityTier): void;
  pause?(): void;
  resume?(): void;
  destroy(): void;
  stats?(): RenderStats;
  effects?(): Record<string, boolean>;
  setEffect?(name: string, on: boolean): void;
}

export interface GameModule {
  create(ctx: GameContext): Promise<GameInstance>;
}
