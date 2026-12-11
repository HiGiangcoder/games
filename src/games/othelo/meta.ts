import type { GameMeta } from '../types';

export const othelloMeta: GameMeta = {
  id: 'othelo',
  title: 'Othello',
  tagline: 'Outflank the discs to win.',
  description:
    'Solo mode plays against a built-in AI; 1v1 mode runs two local boards side by side. First to 64 discs wins.',
  category: 'strategy',
  tags: ['othelo', 'strategy', 'classic', 'board'],
  accentColor: '#34d399',
  icon: '⚫',
  status: 'playable',
  supportsTouch: true,
  controls: [
    { keys: 'Mouse click', action: 'Place a disc next to an opponent disc' },
  ],
};
