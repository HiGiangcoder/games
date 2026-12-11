import type { GameMeta } from '../types';

export const ticTacToeMeta: GameMeta = {
  id: 'tic-tac-toe',
  title: 'Tic-Tac-Toe',
  tagline: 'Infinite board XO — three in a row wins.',
  description:
    'Play solo against the machine or 1v1 online on one shared infinite board: the view always extends 5 cells beyond the marks and grows as play expands, each move must land within 5 cells of an existing mark, and the starting player swaps after every restart. First to align three X or O marks in a row wins.',
  category: 'casual',
  tags: ['tic-tac-toe', 'xo', 'infinite', 'strategy', 'multiplayer'],
  accentColor: '#a78bfa',
  icon: 'XO',
  status: 'playable',
  supportsTouch: true,
  controls: [
    { keys: 'Mouse click / tap', action: 'Place your mark' },
  ],
};
