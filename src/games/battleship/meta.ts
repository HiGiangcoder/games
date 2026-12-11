import type { GameMeta } from '../types';

export const battleshipMeta: GameMeta = {
  id: 'battleship',
  title: 'Battleship',
  tagline: 'Guess where the ships are. Sink them all.',
  description:
    'A classic battleship duel. Solo mode plays against a built-in AI; 1v1 mode runs two local boards side by side.',
  category: 'strategy',
  tags: ['battleship', 'strategy', 'shooter', 'high-score'],
  accentColor: '#38bdf8',
  icon: '🚢',
  status: 'playable',
  supportsTouch: true,
  controls: [
    { keys: 'Mouse click', action: 'Place ship / Fire shot' },
    { keys: 'Right click', action: 'Remove selection (placement)' },
  ],
};
