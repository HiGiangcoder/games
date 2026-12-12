import type { CityFrequency, LoungeUpgrade } from '../engine/types';

export const CITY_FREQUENCIES: CityFrequency[] = [
  {
    id: 'london',
    name: 'London',
    freq: '88.5 FM',
    accent: 'UK',
    scenarioId: 'cafe',
    costResonance: 0,
    costSignal: 0,
    icon: '🎙️',
    tagline: 'Warm British voices, cosy cafe mornings.',
    tint: '#7dd3fc',
  },
  {
    id: 'new-york',
    name: 'New York',
    freq: '92.3 FM',
    accent: 'US',
    scenarioId: 'small-talk',
    costResonance: 120,
    costSignal: 0,
    icon: '🗽',
    tagline: 'Fast, friendly small talk with strangers.',
    tint: '#a78bfa',
  },
  {
    id: 'sydney',
    name: 'Sydney',
    freq: '95.1 FM',
    accent: 'AU',
    scenarioId: 'travel',
    costResonance: 180,
    costSignal: 1,
    icon: '🌊',
    tagline: 'Sunny airport chats and travel rescue.',
    tint: '#34d399',
  },
  {
    id: 'san-francisco',
    name: 'San Francisco',
    freq: '98.7 FM',
    accent: 'US',
    scenarioId: 'work',
    costResonance: 260,
    costSignal: 2,
    icon: '💻',
    tagline: 'Interviews, demos and deadline diplomacy.',
    tint: '#fcd34d',
  },
  {
    id: 'tokyo',
    name: 'Tokyo-Expat',
    freq: '101.4 FM',
    accent: 'US',
    scenarioId: 'debate',
    costResonance: 340,
    costSignal: 2,
    icon: '🗼',
    tagline: 'Movie takes, game reviews and respectful debate.',
    tint: '#fb7185',
  },
  {
    id: 'toronto',
    name: 'Toronto',
    freq: '103.9 FM',
    accent: 'US',
    scenarioId: 'small-talk',
    costResonance: 420,
    costSignal: 3,
    icon: '🍁',
    tagline: 'Polite North American storytelling.',
    tint: '#c4b5fd',
  },
  {
    id: 'singapore',
    name: 'Singapore',
    freq: '106.2 FM',
    accent: 'UK',
    scenarioId: 'crisis',
    costResonance: 520,
    costSignal: 4,
    icon: '🏙️',
    tagline: 'Practical, quick decisions under pressure.',
    tint: '#fbbf24',
  },
  {
    id: 'dublin',
    name: 'Dublin',
    freq: '108.0 FM',
    accent: 'UK',
    scenarioId: 'crisis',
    costResonance: 640,
    costSignal: 5,
    icon: '🍀',
    tagline: 'Idioms, humour and mastery-level improv.',
    tint: '#34d399',
  },
];

export const LOUNGE_UPGRADES: LoungeUpgrade[] = [
  {
    id: 'lamp',
    name: 'Classic Desk Lamp',
    description: 'A warm pool of light over your microphone.',
    costResonance: 80,
    costSignal: 0,
    icon: '🪔',
  },
  {
    id: 'espresso',
    name: 'Steaming Espresso Machine',
    description: 'Fresh crema and a gentle hiss between takes.',
    costResonance: 140,
    costSignal: 1,
    icon: '☕',
  },
  {
    id: 'vinyl',
    name: 'Lo-fi Vinyl Player',
    description: 'A slow spinning record for relaxed shadowing.',
    costResonance: 200,
    costSignal: 1,
    icon: '🎵',
  },
  {
    id: 'telescope',
    name: 'Stargazing Telescope',
    description: 'Watch meteor showers between dialogue lines.',
    costResonance: 280,
    costSignal: 2,
    icon: '🔭',
  },
  {
    id: 'rain',
    name: 'Rainy Night Window',
    description: 'Soft rain streaks across the midnight glass.',
    costResonance: 360,
    costSignal: 2,
    icon: '🌧️',
  },
  {
    id: 'antenna',
    name: 'Meteor Antenna',
    description: 'Broadcast further: +15% Resonance from every session.',
    costResonance: 480,
    costSignal: 3,
    icon: '📡',
  },
];

export function getCity(id: string): CityFrequency {
  return CITY_FREQUENCIES.find((city) => city.id === id) ?? CITY_FREQUENCIES[0];
}

export function getUpgrade(id: string): LoungeUpgrade | undefined {
  return LOUNGE_UPGRADES.find((item) => item.id === id);
}

/** A city can be tuned when the previous frequency is already unlocked. */
export function canUnlockCity(state: { citiesUnlocked: string[]; resonance: number; signal: number }, cityId: string): boolean {
  const index = CITY_FREQUENCIES.findIndex((city) => city.id === cityId);
  if (index <= 0) return false;
  const city = CITY_FREQUENCIES[index];
  const previous = CITY_FREQUENCIES[index - 1];
  if (!state.citiesUnlocked.includes(previous.id)) return false;
  if (state.citiesUnlocked.includes(city.id)) return false;
  return state.resonance >= city.costResonance && state.signal >= city.costSignal;
}
