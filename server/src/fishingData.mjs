/**
 * Server mirror of the fishing economy (ids + prices).
 * MUST stay in sync with src/games/fishing-island/data/creatures.ts and
 * equipment.ts — the client never sets prices; the server re-derives them.
 */

export const CREATURE_PRICES = {
  'tiny-perch': { value: 8, minKg: 0.1, maxKg: 0.5 },
  'mud-carp': { value: 10, minKg: 0.2, maxKg: 0.9 },
  'sand-goby': { value: 7, minKg: 0.05, maxKg: 0.4 },
  'baby-catfish': { value: 12, minKg: 0.3, maxKg: 1.2 },
  'shore-crab': { value: 9, minKg: 0.1, maxKg: 0.6 },
  'river-shrimp': { value: 8, minKg: 0.02, maxKg: 0.2 },
  'king-carp': { value: 65, minKg: 1.2, maxKg: 3.5 },
  snakehead: { value: 55, minKg: 0.8, maxKg: 2.4 },
  'sea-bass': { value: 75, minKg: 0.9, maxKg: 3.0 },
  lobster: { value: 110, minKg: 0.5, maxKg: 1.6 },
  'pearl-oyster': { value: 95, minKg: 0.4, maxKg: 1.1 },
  'moon-koi': { value: 420, minKg: 1.8, maxKg: 5.0 },
  'golden-tuna': { value: 650, minKg: 3.0, maxKg: 9.0 },
  'broken-vase': { value: 520, minKg: 1.0, maxKg: 3.0 },
  'old-coin': { value: 480, minKg: 0.05, maxKg: 0.3 },
  'king-of-the-lake': { value: 3200, minKg: 8.0, maxKg: 22.0 },
  'rusty-key': { value: 2600, minKg: 0.2, maxKg: 0.8 },
  'stone-statue': { value: 4200, minKg: 4.0, maxKg: 12.0 },
};

/** Upgrade price to reach each tier (index = target tier). */
export const UPGRADE_PRICES = [0, 150, 600, 2000, 6000];

export const BAIT_PACKS = {
  worm: { price: 30, casts: 10 },
  shrimp: { price: 45, casts: 10 },
  minnow: { price: 60, casts: 10 },
};

export function catchValue(creatureId, weightKg) {
  const def = CREATURE_PRICES[creatureId];
  if (!def) return 0;
  const w = Number(weightKg);
  if (!Number.isFinite(w) || w < def.minKg * 0.5 || w > def.maxKg * 1.6) return 0;
  const span = Math.max(0.0001, def.maxKg - def.minKg);
  const t = Math.min(1, Math.max(0, (w - def.minKg) / span));
  return Math.round(def.value * (0.8 + t * 0.9));
}
