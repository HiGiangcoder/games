import type { GameMeta } from '../types';

export const snakeMeta: GameMeta = {
  id: 'snake',
  title: 'Neon Snake',
  tagline: 'Collect energy orbs, grow faster, and stay off the walls.',
  description:
    'A crisp arcade take on classic Snake with buffered directional inputs, progressive speed scaling, local high-score tracking, and full touch support.',
  category: 'arcade',
  tags: ['classic', 'canvas', 'high-score'],
  accentColor: '#34d399',
  icon: '🐍',
  supportsTouch: true,
  status: 'playable',
  controls: [
    { keys: '← ↑ ↓ → / WASD', action: 'Steer' },
    { keys: 'Space / P', action: 'Pause / Resume' },
    { keys: 'Enter', action: 'Start / Play Again' },
  ],
};
