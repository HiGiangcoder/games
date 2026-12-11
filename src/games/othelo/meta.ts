import type { GameMeta } from '../types';

export const othelloMeta: GameMeta = {
  id: 'othelo',
  title: 'Othello',
  tagline: 'Outflank, flip, and pass correctly.',
  description:
    'WOF-standard Othello on one shared 8x8 board: Black moves first, discs outflank in all eight directions, and a side with no legal move passes instead of ending the game. Solo plays a 4-level AI with openings, handicap and clocks; 1v1 runs a Ready lobby online or pass-and-play locally, and colors swap on rematch.',
  category: 'strategy',
  tags: ['othelo', 'reversi', 'strategy', 'classic', 'multiplayer'],
  accentColor: '#34d399',
  icon: '●○',
  status: 'playable',
  supportsTouch: true,
  controls: [
    { keys: 'Mouse click / tap', action: 'Place a disc on a legal move' },
  ],
};
