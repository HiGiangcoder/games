import type { GameMeta } from '../types';

export const astralArcanaMeta: GameMeta = {
  id: 'astral-arcana',
  title: 'Astral Arcana',
  tagline: 'Tarot combos under a living zodiac dome.',
  description:
    'Play holographic tarot spreads across three celestial tiers, flip cards upright or reversed, chain conjunctions, trines and eclipses, then spend stardust to light up your own 12-sign sanctuary. Includes a daily prophecy, a grimoire deck builder, and 1v1 Duels of Fate.',
  category: 'strategy',
  tags: ['tarot', 'zodiac', 'roguelite', 'combo', 'flagship'],
  accentColor: '#fcd34d',
  icon: '♈',
  status: 'playable',
  supportsTouch: true,
  controls: [
    { keys: 'Drag / Tap', action: 'Place a card on the spread' },
    { keys: 'R / Right-click / Double-tap', action: 'Flip card upright ↔ reversed' },
    { keys: 'Enter', action: 'Resolve the spread' },
  ],
};
