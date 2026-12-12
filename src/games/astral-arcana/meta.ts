import type { GameMeta } from '../types';

export const astralArcanaMeta: GameMeta = {
  id: 'astral-arcana',
  title: 'Astral Arcana',
  tagline: 'Tarot combos under a living zodiac dome.',
  description:
    'Flip tarot upright or reversed, chain trines and eclipses across three tiers, then light your own 12-sign sanctuary. Daily prophecy, grimoire and 1v1 Duels.',
  category: 'strategy',
  tags: ['tarot', 'zodiac', 'roguelite', 'combo', 'flagship'],
  accentColor: '#fcd34d',
  icon: '♈',
  status: 'playable',
  supportsTouch: true,
  controls: [
    { keys: 'Drag / Tap', action: 'Place a card' },
    { keys: 'R / Right-click', action: 'Flip upright ↔ reversed' },
  ],
};
