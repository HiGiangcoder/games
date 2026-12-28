/**
 * Rod / line / hook / bait definitions and the transparent rarity table.
 * Everything displayed to the player is computed from these numbers — there
 * is no hidden roll anywhere else.
 */

export type EquipmentKind = 'rod' | 'line' | 'hook';
export type Tier = 0 | 1 | 2 | 3 | 4;

export interface EquipmentDef {
  kind: EquipmentKind;
  tier: Tier;
  name: { en: string; vi: string };
  /** Coins to upgrade INTO this tier (tier 0 is owned by default). */
  price: number;
}

export const EQUIPMENT: Record<EquipmentKind, EquipmentDef[]> = {
  rod: [
    { kind: 'rod', tier: 0, name: { en: 'Bamboo Rod', vi: 'Cần tre' }, price: 0 },
    { kind: 'rod', tier: 1, name: { en: 'Oak Rod', vi: 'Cần gỗ sồi' }, price: 150 },
    { kind: 'rod', tier: 2, name: { en: 'Carbon Rod', vi: 'Cần carbon' }, price: 600 },
    { kind: 'rod', tier: 3, name: { en: 'Titan Rod', vi: 'Cần titan' }, price: 2000 },
    { kind: 'rod', tier: 4, name: { en: 'Starforge Rod', vi: 'Cần rèn sao' }, price: 6000 },
  ],
  line: [
    { kind: 'line', tier: 0, name: { en: 'Plain Nylon', vi: 'Dây nylon thường' }, price: 0 },
    { kind: 'line', tier: 1, name: { en: 'Braided Line', vi: 'Dây bện' }, price: 150 },
    { kind: 'line', tier: 2, name: { en: 'Fluoro Line', vi: 'Dây fluoro' }, price: 600 },
    { kind: 'line', tier: 3, name: { en: 'Titanium Line', vi: 'Dây titan' }, price: 2000 },
    { kind: 'line', tier: 4, name: { en: 'Moonfiber Line', vi: 'Dây tơ trăng' }, price: 6000 },
  ],
  hook: [
    { kind: 'hook', tier: 0, name: { en: 'Basic Hook', vi: 'Móc thường' }, price: 0 },
    { kind: 'hook', tier: 1, name: { en: 'Sharp Hook', vi: 'Móc bén' }, price: 150 },
    { kind: 'hook', tier: 2, name: { en: 'Barbed Hook', vi: 'Móc gai' }, price: 600 },
    { kind: 'hook', tier: 3, name: { en: 'Twin Hook', vi: 'Móc đôi' }, price: 2000 },
    { kind: 'hook', tier: 4, name: { en: 'Meteor Hook', vi: 'Móc thiên thạch' }, price: 6000 },
  ],
};

export type BaitId = 'lure' | 'worm' | 'shrimp' | 'minnow';

export interface BaitDef {
  id: BaitId;
  name: { en: string; vi: string };
  /** Coins per pack; 0 = the permanent default lure. */
  price: number;
  castsPerPack: number;
  /** Wait-time multiplier (lower = bites sooner). Lure is deliberately slow. */
  waitMult: number;
  /** When true, rolls are clamped to the common beach table (small fish only). */
  lureOnly: boolean;
  blurb: { en: string; vi: string };
}

export const BAITS: BaitDef[] = [
  {
    id: 'lure', name: { en: 'Lure (default)', vi: 'Mồi giả (mặc định)' }, price: 0, castsPerPack: 0,
    waitMult: 3, lureOnly: true,
    blurb: {
      en: 'Free forever. Slow bites, small fish only.',
      vi: 'Miễn phí vĩnh viễn. Cắn chậm, chỉ cá nhỏ.',
    },
  },
  {
    id: 'worm', name: { en: 'Worms ×10', vi: 'Giun ×10' }, price: 30, castsPerPack: 10,
    waitMult: 1, lureOnly: false,
    blurb: {
      en: 'Versatile lake bait. Steady bites.',
      vi: 'Mồi hồ đa dụng. Cắn đều.',
    },
  },
  {
    id: 'shrimp', name: { en: 'Shrimp ×10', vi: 'Tôm mồi ×10' }, price: 45, castsPerPack: 10,
    waitMult: 0.85, lureOnly: false,
    blurb: {
      en: 'Crabs and lobsters cannot resist.',
      vi: 'Cua và tôm hùm không cưỡng nổi.',
    },
  },
  {
    id: 'minnow', name: { en: 'Minnows ×10', vi: 'Cá mồi ×10' }, price: 60, castsPerPack: 10,
    waitMult: 0.8, lureOnly: false,
    blurb: {
      en: 'Big predators hunt these.',
      vi: 'Loài săn mồi lớn rất thích.',
    },
  },
];

export function baitById(id: string): BaitDef {
  return BAITS.find((b) => b.id === id) ?? BAITS[0];
}

export interface Inventory {
  rodTier: Tier;
  lineTier: Tier;
  hookTier: Tier;
  baitId: BaitId;
  baitStock: number;
}

export const DEFAULT_INVENTORY: Inventory = {
  rodTier: 0,
  lineTier: 0,
  hookTier: 0,
  baitId: 'lure',
  baitStock: 0,
};

/** Base rarity weights (%) per zone — before equipment bonuses. */
export const RARITY_BASE: Record<string, { common: number; rare: number; epic: number; legendary: number }> = {
  beach: { common: 78, rare: 18, epic: 3.5, legendary: 0.5 },
  lake: { common: 45, rare: 40, epic: 12, legendary: 3 },
  deep: { common: 30, rare: 42, epic: 20, legendary: 8 },
};

/** Per-tier bonus added to each rarity bucket (percentage points, not %). */
export const RARITY_BONUS_PER_TIER = {
  rare: { rod: 4, line: 2, hook: 3 },
  epic: { rod: 6, line: 3, hook: 5 },
  legendary: { rod: 10, line: 4, hook: 8 },
} as const;

/**
 * Effective rarity weights (percent) for a zone + loadout. The common bucket
 * absorbs whatever the bonuses take so the total stays 100 — shown verbatim
 * in the shop UI.
 */
export function effectiveRarityWeights(
  zone: keyof typeof RARITY_BASE,
  inv: Pick<Inventory, 'rodTier' | 'lineTier' | 'hookTier'>,
  bait: BaitDef,
): { common: number; rare: number; epic: number; legendary: number } {
  // Lure clamps to the common table of *this* zone (still small fish, but the
  // deep/lake commons are the better of the small ones).
  if (bait.lureOnly) {
    return { common: 100, rare: 0, epic: 0, legendary: 0 };
  }
  const base = RARITY_BASE[zone];
  let rare = base.rare + RARITY_BONUS_PER_TIER.rare.rod * inv.rodTier + RARITY_BONUS_PER_TIER.rare.line * inv.lineTier + RARITY_BONUS_PER_TIER.rare.hook * inv.hookTier;
  let epic = base.epic + RARITY_BONUS_PER_TIER.epic.rod * inv.rodTier + RARITY_BONUS_PER_TIER.epic.line * inv.lineTier + RARITY_BONUS_PER_TIER.epic.hook * inv.hookTier;
  let legendary = base.legendary + RARITY_BONUS_PER_TIER.legendary.rod * inv.rodTier + RARITY_BONUS_PER_TIER.legendary.line * inv.lineTier + RARITY_BONUS_PER_TIER.legendary.hook * inv.hookTier;
  const nonCommonSum = rare + epic + legendary;
  if (nonCommonSum > 100) {
    const scale = 100 / nonCommonSum;
    rare *= scale;
    epic *= scale;
    legendary *= scale;
    return { common: 0, rare, epic, legendary };
  }
  const common = Math.max(0, 100 - nonCommonSum);
  return { common, rare, epic, legendary };
}

/** Seconds until a bite (uniform within the zone band, bait-scaled). */
export function biteWaitSeconds(zone: keyof typeof RARITY_BASE, bait: BaitDef, rand: () => number): number {
  const band = zone === 'beach' ? [6, 14] : zone === 'lake' ? [8, 18] : [10, 22];
  return (band[0] + rand() * (band[1] - band[0])) * bait.waitMult;
}

/** Coin value of a catch: base price scaled by weight inside its range. */
export function catchValue(baseValue: number, weightKg: number, minKg: number, maxKg: number): number {
  const span = Math.max(0.0001, maxKg - minKg);
  const t = Math.min(1, Math.max(0, (weightKg - minKg) / span));
  return Math.round(baseValue * (0.8 + t * 0.9));
}
