import type { GameMeta } from '../types';

export const snakeMeta: GameMeta = {
  id: 'snake',
  title: 'Neon Snake',
  tagline: 'Classic speed, golden cores, and head-to-head arenas.',
  description:
    'Neon Snake rebuilt around the classic arcade loop: pick Easy to Insane speed, grid size, solid or wrap walls, symmetric mazes and a timed Golden Core bonus. Play endless solo, duel an AI bot in a shared BO3 arena, share one keyboard locally, or race a friend online in Mirror Race (with sabotage glitch blocks) and Shared Arena.',
  category: 'arcade',
  tags: ['classic', 'canvas', 'high-score', 'multiplayer'],
  accentColor: '#34d399',
  icon: '🐍',
  supportsTouch: true,
  status: 'playable',
  controls: [
    { keys: '← ↑ ↓ → / WASD', action: 'Steer (P2 uses arrows in Local 1v1)' },
    { keys: 'Space / P', action: 'Pause / Resume' },
    { keys: 'Swipe / D-Pad', action: 'Steer on touch screens' },
  ],
};
