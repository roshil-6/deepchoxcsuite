import type { GameModule } from '@/sdk/types';

const game: GameModule = { create: async (ctx) => (await import('./scene')).createScene(ctx) };
export default game;
