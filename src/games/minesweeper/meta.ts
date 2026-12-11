import type { GameMeta } from '../types';

export const minesweeperMeta: GameMeta = {
  id: 'minesweeper',
  title: 'Minesweeper',
  tagline: 'Clear the board without hitting a mine.',
  description:
    'Three classic board sizes (9×9 with 10 mines, 16×16 with 40, 16×30 with 99), a running timer, and chord gestures. Race a friend in an online 1v1 lobby where both players start together and watch each other clear.',
  category: 'puzzle',
  tags: ['minesweeper', 'puzzle', 'classic', 'multiplayer', 'high-score'],
  accentColor: '#fbbf24',
  icon: '💣',
  status: 'playable',
  supportsTouch: true,
  controls: [
    { keys: 'Left click', action: 'Reveal cell' },
    { keys: 'Right click', action: 'Toggle flag' },
    { keys: 'Double right click', action: 'Chord on a revealed number' },
    { keys: 'Tap / Long press', action: 'Reveal / flag on touch screens' },
  ],
};
