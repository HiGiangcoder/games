import type { GameMeta } from '../types';

export const battleshipMeta: GameMeta = {
  id: 'battleship',
  title: 'Battleship',
  tagline: 'Place in secret. Bomb in turns. Sink them all.',
  description:
    'A full battleship duel on 10x10 or 8x8 with the classic [5,4,3,3,2] fleet. Place straight ships or sculpt custom 8-way shapes, then battle the AI, a local friend, or an online rival through Ready → simultaneous placement → turn-based bombing → fleet reveal. By default a hit keeps your turn — keep firing again and again until you miss (Hit-Streak); Classic 1-shot and Salvo remain optional, alongside no-touch spacing and setup/turn timers.',
  category: 'strategy',
  tags: ['battleship', 'strategy', 'tactics', 'multiplayer'],
  accentColor: '#38bdf8',
  icon: '⌖',
  status: 'playable',
  supportsTouch: true,
  controls: [
    { keys: 'Mouse click / drag', action: 'Place or sculpt ships, then fire' },
    { keys: 'R / Right-click', action: 'Rotate ship (Classic mode)' },
  ],
};
