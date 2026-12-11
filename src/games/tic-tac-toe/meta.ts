import type { GameMeta } from '../types';

export const ticTacToeMeta: GameMeta = {
  id: 'tic-tac-toe',
  title: 'Tic-Tac-Toe',
  tagline: 'Three in a row wins. Play a friend or the AI.',
  description:
    'Solo mode plays against a built-in AI; 1v1 mode runs two local boards side by side. First to align three marks wins.',
  category: 'casual',
  tags: ['tic-tac-toe', 'xo', 'classic', 'strategy'],
  accentColor: '#a78bfa',
  icon: '❌',
  status: 'playable',
  supportsTouch: true,
  controls: [
    { keys: 'Mouse click', action: 'Place your mark' },
  ],
};
