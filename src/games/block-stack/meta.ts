import type { GameMeta } from '../types';

export const blockStackMeta: GameMeta = {
  id: 'block-stack',
  title: 'Block Stack',
  tagline: 'A Tetris-style stacking puzzle. Clear lines to score.',
  description:
    'Stack falling blocks, rotate them, and clear full lines to earn points. Play Marathon against rising speed, sprint the 40 Lines mode against the clock, or invite a friend to a 1v1 lobby where both players start together and watch each other play.',
  category: 'puzzle',
  tags: ['tetris', 'puzzle', 'stack', 'sprint', 'multiplayer', 'high-score'],
  accentColor: '#f472b6',
  icon: '🧱',
  status: 'playable',
  supportsTouch: false,
  controls: [
    { keys: '← → / A D', action: 'Move' },
    { keys: '↑ / X', action: 'Rotate CW' },
    { keys: 'Z', action: 'Rotate CCW' },
    { keys: '↓ / S', action: 'Soft drop' },
    { keys: 'Space', action: 'Hard drop' },
  ],
};
