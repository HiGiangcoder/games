import { createGameStorage } from '@/lib/storage';
import type { Locale, SanctuaryState } from './engine/types';
import { defaultSanctuary } from './engine/sanctuary';

const storage = createGameStorage('astral-arcana');
const SANCTUARY_KEY = 'sanctuary-v1';

export function loadSanctuary(): SanctuaryState {
  const raw = storage.get<unknown>(SANCTUARY_KEY, {});
  const stored = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Partial<SanctuaryState>) : {};
  const base = defaultSanctuary();
  return {
    ...base,
    ...stored,
    essence: { ...base.essence, ...(stored.essence ?? {}) },
    zodiacTiers: { ...base.zodiacTiers, ...(stored.zodiacTiers ?? {}) },
    deckZodiacs: Array.isArray(stored.deckZodiacs) ? stored.deckZodiacs : base.deckZodiacs,
    deckMajors: Array.isArray(stored.deckMajors) ? stored.deckMajors : base.deckMajors,
    deckOmens: Array.isArray(stored.deckOmens) ? stored.deckOmens : base.deckOmens,
    relicsOwned: Array.isArray(stored.relicsOwned) ? stored.relicsOwned : base.relicsOwned,
    seenZodiacs: Array.isArray(stored.seenZodiacs) ? stored.seenZodiacs : base.seenZodiacs,
    seenMajors: Array.isArray(stored.seenMajors) ? stored.seenMajors : base.seenMajors,
    seenOmens: Array.isArray(stored.seenOmens) ? stored.seenOmens : base.seenOmens,
    locale: stored.locale === 'vi' ? 'vi' : 'en',
  };
}

export function saveSanctuary(state: SanctuaryState): void {
  storage.set(SANCTUARY_KEY, state);
}

export function saveLocale(locale: Locale): void {
  const current = loadSanctuary();
  saveSanctuary({ ...current, locale });
}

export function recordRunScore(score: number): boolean {
  return storage.saveHighScore(score);
}

export { storage as astralStorage };
