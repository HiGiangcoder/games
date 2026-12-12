import type { GameMeta } from '../types';

export const snakeMeta: GameMeta = {
  id: 'snake',
  title: 'Neon Snake',
  tagline: 'Classic speed, golden cores, and online 1v1 arenas.',
  description:
    'Neon Snake rebuilt around the classic arcade loop: pick Easy to Insane speed, grid size, solid or wrap walls, symmetric mazes and a timed Golden Core bonus. Play endless solo, duel an AI bot, or challenge a friend online in Shared Arena (2 snakes on 1 live arena) and Mirror Race (with sabotage glitch blocks).',
  category: 'arcade',
  tags: ['classic', 'canvas', 'high-score', 'multiplayer'],
  accentColor: '#34d399',
  icon: '🐍',
  supportsTouch: true,
  status: 'playable',
  controls: [
    { keys: '← ↑ ↓ → / WASD', action: 'Steer your snake' },
    { keys: 'Space / P', action: 'Pause / Resume (Solo)' },
    { keys: 'Swipe / D-Pad', action: 'Steer on touch screens' },
  ],
};
