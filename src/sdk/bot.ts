import type { Difficulty } from './types';

export interface BotProfile {
  /** Seconds between something happening and the bot knowing about it. */
  reaction: number;
  /** How far ahead the bot plans, in seconds. */
  lookahead: number;
  /** Fraction of the available grip or skill the bot dares to use. */
  commitment: number;
  /** Size of random steering and timing errors. */
  error: number;
}

/** Bots differ only in judgement. Vehicles, grip and top speed are the same as the player's. */
export const BOT_PROFILES: Record<Difficulty, BotProfile> = {
  easy: { reaction: 0.42, lookahead: 0.7, commitment: 0.72, error: 0.16 },
  medium: { reaction: 0.24, lookahead: 1.2, commitment: 0.86, error: 0.07 },
  hard: { reaction: 0.12, lookahead: 1.8, commitment: 0.96, error: 0.02 },
};

/** Gives a bot only what it would have seen `delay` seconds ago. */
export class DelayedView<T> {
  private readonly log: { at: number; value: T }[] = [];
  constructor(private readonly delay: number) {}
  observe(time: number, value: T): T | undefined {
    this.log.push({ at: time, value });
    const cutoff = time - this.delay + 1e-9;
    while (this.log.length > 1 && this.log[1]!.at <= cutoff) this.log.shift();
    return this.log[0]!.at <= cutoff ? this.log[0]!.value : undefined;
  }
}
