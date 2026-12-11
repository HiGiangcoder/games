import type { GameMeta } from '../types';

export const minesweeperMeta: GameMeta = {
  id: 'minesweeper',
  title: 'Minesweeper',
  tagline: 'Clear the board without hitting a mine.',
  description:
    'Solo mode clears a shared minefield safely; 1v1 mode runs two local boards side by side. Flags, numbers, and a timer are included.',
  category: 'puzzle',
  tags: ['minesweeper', 'puzzle', 'classic', 'high-score'],
  accentColor: '#fbbf24',
  icon: '💣',
  status: 'playable',
  supportsTouch: true,
  controls: [
    { keys: 'Click', action: 'Reveal cell / place flag' },
    { keys: 'Right click', action: 'Toggle flag' },
    { keys: 'Tap', action: 'Reveal; use Flag mode on touch screens' },
  ],
};
