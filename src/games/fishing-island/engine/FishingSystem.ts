import type { CreatureDef, Rarity, ZoneId } from '../data/creatures';
import { CREATURES, creaturesForZone } from '../data/creatures';
import {
  baitById,
  biteWaitSeconds,
  effectiveRarityWeights,
  type Inventory,
} from '../data/equipment';

/**
 * Pure fishing logic (no rendering): cast → wait → bite → fight → catch.
 * The React shell owns timers/input; this module owns the rolls so the same
 * table can drive UI previews and (mirrored) server validation.
 */

export type FishingPhase = 'idle' | 'waiting' | 'bite' | 'fight';

export interface CatchResult {
  creature: CreatureDef;
  weightKg: number;
  rarity: Rarity;
}

export interface FightState {
  /** 0..100 — holding raises it; reaching 100 snaps the line. */
  tension: number;
  /** 0..100 — fills while you reel; full = landed. */
  progress: number;
  /** True while the fish surges (reeling now spikes tension). */
  surging: boolean;
  /** Seconds since the hook set. */
  elapsed: number;
  /** Seconds since the player last held the reel. */
  slack: number;
}

export type FightOutcome = 'landed' | 'snapped' | 'escaped' | 'ongoing';

const RARITY_ORDER: Rarity[] = ['common', 'rare', 'epic', 'legendary'];

function pickWeighted<T>(items: readonly T[], weights: readonly number[], rand: () => number): T {
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = rand() * total;
  for (let i = 0; i < items.length; i++) {
    roll -= weights[i] ?? 0;
    if (roll <= 0) return items[i];
  }
  return items[items.length - 1];
}

/** Roll a catch for a zone + loadout + bait. Lure clamps to common fish. */
export function rollCatch(
  zone: ZoneId,
  inv: Inventory,
  rand: () => number = Math.random,
): CatchResult {
  const bait = baitById(inv.baitId);
  const weights = effectiveRarityWeights(zone, inv, bait);
  const rarity = pickWeighted(RARITY_ORDER, RARITY_ORDER.map((r) => weights[r]), rand);

  let pool = CREATURES.filter((c) => c.rarity === rarity && c.zones.includes(zone));
  if (pool.length === 0) {
    // Zone has no creature of this rarity yet — fall back down the ladder.
    for (let i = RARITY_ORDER.indexOf(rarity) - 1; i >= 0; i--) {
      pool = CREATURES.filter((c) => c.rarity === RARITY_ORDER[i] && c.zones.includes(zone));
      if (pool.length > 0) break;
    }
  }
  if (pool.length === 0) pool = creaturesForZone(zone);

  const creature = pickWeighted(
    pool,
    pool.map((c) => (c.baitAffinity && c.baitAffinity === bait.id ? 3 : 1)),
    rand,
  );
  const [minKg, maxKg] = creature.weight;
  const weightKg = Math.round((minKg + rand() * (maxKg - minKg)) * 100) / 100;
  return { creature, weightKg, rarity: creature.rarity };
}

/** Seconds until the bite window opens. */
export function waitSecondsFor(zone: ZoneId, inv: Inventory, rand: () => number = Math.random): number {
  return biteWaitSeconds(zone, baitById(inv.baitId), rand);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Advance a fight by dt seconds.
 *
 * - Holding the reel raises tension and progress.
 * - Letting go lowers both, but tension drops faster than progress.
 * - While the fish surges, holding also spikes tension — release for a beat.
 * - Tension at 100 snaps the line; progress at 100 lands the fish.
 * - Letting go for ~4 s lets the fish escape (only after the opening grace).
 *
 * Better line = slower tension; better hook = slower progress loss.
 */
export function stepFight(
  state: FightState,
  creature: CreatureDef,
  inv: Inventory,
  reeling: boolean,
  dt: number,
): { state: FightState; outcome: FightOutcome } {
  const fight = Math.max(0.5, creature.fight);
  const elapsed = state.elapsed + dt;
  const surgeCycle = 2.2 + fight * 0.7;
  const surging = Math.sin((elapsed / surgeCycle) * Math.PI * 2) > 0.35;

  const lineHelp = 1 + inv.lineTier * 0.14;
  const hookHelp = 1 + inv.hookTier * 0.12;
  const grip = 0.85 + Math.min(fight, 2.2) * 0.25;

  let tension = state.tension;
  let progress = state.progress;
  let slack = state.slack;

  if (reeling) {
    slack = 0;
    tension += ((surging ? 52 : 30) * grip / lineHelp) * dt;
    // Reeling while the line is already very tight stops making progress.
    progress += (tension < 92 ? 26 / Math.sqrt(fight) : -9) * dt;
  } else {
    slack += dt;
    tension -= (surging ? 34 : 42) * dt;
    progress -= (5 / hookHelp) * dt;
  }

  tension = clamp(tension, 0, 100);
  progress = clamp(progress, 0, 100);
  const next: FightState = { tension, progress, surging, elapsed, slack };

  if (tension >= 100) return { state: next, outcome: 'snapped' };
  if (progress >= 100) return { state: next, outcome: 'landed' };
  // Opening grace: never lose the fish before the player has had a moment.
  if (elapsed > 2 && slack > 4) return { state: next, outcome: 'escaped' };
  return { state: next, outcome: 'ongoing' };
}

export function initialFightState(): FightState {
  return { tension: 20, progress: 0, surging: false, elapsed: 0, slack: 0 };
}
