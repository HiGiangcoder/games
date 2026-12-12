import { ZODIACS, ZODIAC_BY_ID } from '../data/zodiacs';
import { RELIC_POOL } from '../data/majorArcana';
import type { ElementId, SanctuaryState } from './types';

export const DEW_CAP_MS = 24 * 60 * 60 * 1000;

export function defaultSanctuary(): SanctuaryState {
  const zodiacTiers: Record<string, number> = {};
  for (const z of ZODIACS) zodiacTiers[z.id] = 0;
  return {
    version: 1,
    locale: 'en',
    stardust: 120,
    moonShards: 0,
    essence: { fire: 0, earth: 0, air: 0, water: 0 },
    zodiacTiers,
    orreryTier: 1,
    deckZodiacs: [],
    deckMajors: [],
    deckOmens: [],
    relicsOwned: [],
    seenZodiacs: [],
    seenMajors: [],
    seenOmens: [],
    lastDewAt: Date.now(),
    dailyDate: '',
    dailyCardId: null,
    dailyBlessing: null,
    dailyBest: 0,
    bestRunScore: 0,
    runsPlayed: 0,
    wishStarSentDate: '',
    wishStarReceived: 0,
  };
}

export function totalDomeLevel(state: SanctuaryState): number {
  return Object.values(state.zodiacTiers).reduce((sum, t) => sum + t, 0) + state.orreryTier;
}

export function litCount(state: SanctuaryState): number {
  return Object.values(state.zodiacTiers).filter((t) => t >= 1).length;
}

export function dewPerHour(state: SanctuaryState): number {
  const lit = Object.values(state.zodiacTiers).reduce((sum, t) => sum + t, 0);
  return 4 + lit * 3 + state.orreryTier * 2;
}

export function pendingDew(state: SanctuaryState, now = Date.now()): number {
  const elapsedMs = Math.max(0, Math.min(DEW_CAP_MS, now - state.lastDewAt));
  return Math.floor((elapsedMs / (60 * 60 * 1000)) * dewPerHour(state));
}

export function harvestDew(state: SanctuaryState, now = Date.now()): { state: SanctuaryState; amount: number } {
  const amount = pendingDew(state, now);
  if (amount <= 0) return { state, amount: 0 };
  return {
    state: { ...state, stardust: state.stardust + amount, lastDewAt: now },
    amount,
  };
}

export interface UpgradeCost {
  stardust: number;
  essenceElement: ElementId | null;
  essenceAmount: number;
  moonShards: number;
}

export function zodiacUpgradeCost(state: SanctuaryState, zodiacId: string): UpgradeCost | null {
  const zodiac = ZODIAC_BY_ID[zodiacId];
  if (!zodiac) return null;
  const tier = state.zodiacTiers[zodiacId] ?? 0;
  if (tier >= 5) return null;
  const next = tier + 1;
  return {
    stardust: 60 * next * next,
    essenceElement: zodiac.element,
    essenceAmount: 4 * next,
    moonShards: next >= 4 ? (next - 3) * 2 : 0,
  };
}

export function orreryUpgradeCost(state: SanctuaryState): UpgradeCost | null {
  if (state.orreryTier >= 10) return null;
  const next = state.orreryTier + 1;
  return {
    stardust: 120 * next,
    essenceElement: null,
    essenceAmount: 0,
    moonShards: next >= 6 ? (next - 5) * 2 : 0,
  };
}

function canAfford(state: SanctuaryState, cost: UpgradeCost): boolean {
  if (state.stardust < cost.stardust) return false;
  if (state.moonShards < cost.moonShards) return false;
  if (cost.essenceElement && state.essence[cost.essenceElement] < cost.essenceAmount) return false;
  return true;
}

function payCost(state: SanctuaryState, cost: UpgradeCost): SanctuaryState {
  const essence = { ...state.essence };
  if (cost.essenceElement) essence[cost.essenceElement] -= cost.essenceAmount;
  return {
    ...state,
    stardust: state.stardust - cost.stardust,
    moonShards: state.moonShards - cost.moonShards,
    essence,
  };
}

export function upgradeZodiac(state: SanctuaryState, zodiacId: string): SanctuaryState | null {
  const cost = zodiacUpgradeCost(state, zodiacId);
  if (!cost || !canAfford(state, cost)) return null;
  const nextTierValue = (state.zodiacTiers[zodiacId] ?? 0) + 1;
  const paid = payCost(state, cost);
  const relicsOwned = [...paid.relicsOwned];
  if (nextTierValue === 3) {
    const ownedForZodiac = RELIC_POOL.filter((r) => r.id.startsWith(zodiacId)).map((r) => r.id);
    for (const id of ownedForZodiac) {
      if (!relicsOwned.includes(id)) relicsOwned.push(id);
    }
    if (relicsOwned.length === paid.relicsOwned.length) {
      const fallback = RELIC_POOL.find((r) => !relicsOwned.includes(r.id))?.id;
      if (fallback) relicsOwned.push(fallback);
    }
  }
  return {
    ...paid,
    zodiacTiers: { ...paid.zodiacTiers, [zodiacId]: nextTierValue },
    relicsOwned,
  };
}

export function upgradeOrrery(state: SanctuaryState): SanctuaryState | null {
  const cost = orreryUpgradeCost(state);
  if (!cost || !canAfford(state, cost)) return null;
  const paid = payCost(state, cost);
  return { ...paid, orreryTier: paid.orreryTier + 1 };
}

export function unlockedMajorCount(state: SanctuaryState): number {
  return Math.min(10, 2 + Math.floor(state.orreryTier / 2));
}

export function availableMajors(state: SanctuaryState): string[] {
  const ids = ['fool', 'magician', 'priestess', 'empress', 'emperor', 'hierophant', 'lovers', 'chariot', 'strength', 'hermit'];
  return ids.slice(0, unlockedMajorCount(state));
}

export function addRunRewards(
  state: SanctuaryState,
  rewards: { stardust: number; moonShards: number; essence: Partial<Record<ElementId, number>> },
): SanctuaryState {
  const essence = { ...state.essence };
  for (const [el, amount] of Object.entries(rewards.essence) as Array<[ElementId, number]>) {
    essence[el] += amount ?? 0;
  }
  return {
    ...state,
    stardust: state.stardust + Math.max(0, Math.floor(rewards.stardust)),
    moonShards: state.moonShards + Math.max(0, Math.floor(rewards.moonShards)),
    essence,
  };
}
