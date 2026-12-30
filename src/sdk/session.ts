export type SessionState = 'loading' | 'tutorial' | 'playing' | 'paused' | 'result' | 'error';
export type SessionEvent =
  | 'loadedWithTutorial' | 'loaded' | 'tutorialDone' | 'pause' | 'resume' | 'finish' | 'rematch' | 'fail';

const TABLE: Record<SessionState, Partial<Record<SessionEvent, SessionState>>> = {
  loading: { loadedWithTutorial: 'tutorial', loaded: 'playing', fail: 'error' },
  tutorial: { tutorialDone: 'playing', pause: 'paused', fail: 'error' },
  playing: { pause: 'paused', finish: 'result', fail: 'error' },
  paused: { rematch: 'playing', fail: 'error' },
  result: { rematch: 'playing', fail: 'error' },
  error: {},
};

/** The one place that decides which screen a match is on. Invalid events are ignored. */
export class Session {
  state: SessionState = 'loading';
  private pausedFrom: 'tutorial' | 'playing' = 'playing';

  send(event: SessionEvent): boolean {
    if (this.state === 'paused' && event === 'resume') {
      this.state = this.pausedFrom;
      return true;
    }
    const next = TABLE[this.state][event];
    if (!next) return false;
    if (next === 'paused') this.pausedFrom = this.state as 'tutorial' | 'playing';
    this.state = next;
    return true;
  }

  get running(): boolean {
    return this.state === 'playing' || this.state === 'tutorial';
  }
}
