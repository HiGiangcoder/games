export type Locale = 'en' | 'vi';
export type Face = 'upright' | 'reversed';
export type ElementId = 'fire' | 'earth' | 'air' | 'water';
export type Modality = 'cardinal' | 'fixed' | 'mutable';
export type CardKind = 'zodiac' | 'major' | 'omen';
export type SpreadTier = 1 | 2 | 3;

export interface LocalizedText {
  en: string;
  vi: string;
}

export interface StarPoint {
  x: number;
  y: number;
  r?: number;
}

export interface ZodiacDef {
  id: string;
  order: number;
  nameEn: string;
  nameVi: string;
  glyph: string;
  element: ElementId;
  modality: Modality;
  color: string;
  planet: string;
  wonder: LocalizedText;
  baseStarlight: number;
  stars: StarPoint[];
  lines: readonly [number, number][];
  upright: LocalizedText & { nameEn: string; nameVi: string };
  reversed: LocalizedText & { nameEn: string; nameVi: string };
}

export interface MajorArcanaDef {
  id: string;
  kind: 'major';
  numeral: string;
  nameEn: string;
  nameVi: string;
  glyph: string;
  color: string;
  effect: LocalizedText;
  power: number;
}

export interface OmenDef {
  id: string;
  kind: 'omen';
  nameEn: string;
  nameVi: string;
  glyph: string;
  color: string;
  effect: LocalizedText;
}

export interface RelicDef {
  id: string;
  nameEn: string;
  nameVi: string;
  glyph: string;
  description: LocalizedText;
  multiplier: number;
}

export type DraftReward =
  | { kind: 'major'; id: string }
  | { kind: 'omen'; id: string }
  | { kind: 'relic'; id: string };

export interface SpreadNode {
  id: number;
  x: number;
  y: number;
  label: LocalizedText;
  covenant?: ElementId;
  eclipse?: boolean;
  prism?: boolean;
  sealed?: boolean;
}

export interface SpreadDef {
  tier: SpreadTier;
  name: LocalizedText;
  subtitle: LocalizedText;
  goal: number;
  turns: number;
  nodes: SpreadNode[];
  edges: readonly [number, number][];
  oppositePairs: readonly [number, number][];
}

export interface BossDef {
  id: string;
  name: LocalizedText;
  description: LocalizedText;
  glyph: string;
  color: string;
  scoreMultiplier: number;
  lockFactor: 'upright' | 'reversed' | 'none';
}

export interface HandCard {
  uid: string;
  kind: CardKind;
  zodiacId?: string;
  majorId?: string;
  omenId?: string;
  face: Face;
}

export interface PlacedCard {
  nodeId: number;
  card: HandCard;
}

export interface AspectHit {
  kind: 'conjunction' | 'trine' | 'eclipse' | 'triad' | 'grandCross';
  title: LocalizedText;
  detail: LocalizedText;
  multiplier: number;
  nodes: number[];
}

export interface ResolveBreakdown {
  baseSum: number;
  bonusSum: number;
  aspectMultiplier: number;
  relicMultiplier: number;
  bossMultiplier: number;
  total: number;
  aspects: AspectHit[];
  lines: Array<{ label: LocalizedText; value: number }>;
  moonShardsEarned: number;
  essenceEarned: Partial<Record<ElementId, number>>;
  stardustEarned: number;
}

export interface RunState {
  seed: number;
  tier: SpreadTier;
  roundInTier: number;
  totalScore: number;
  tierScore: number;
  deck: HandCard[];
  hand: HandCard[];
  placed: PlacedCard[];
  relics: string[];
  majoraInRun: string[];
  omensInRun: string[];
  blockedReversed: boolean;
  moonPhaseBonus: boolean;
  seasonElement: ElementId | null;
  dailyBlessing: string | null;
  echoTurns: number;
  finished: boolean;
  won: boolean;
}

export interface SanctuaryState {
  version: 1;
  locale: Locale;
  stardust: number;
  moonShards: number;
  essence: Record<ElementId, number>;
  zodiacTiers: Record<string, number>;
  orreryTier: number;
  deckZodiacs: string[];
  deckMajors: string[];
  deckOmens: string[];
  relicsOwned: string[];
  lastDewAt: number;
  dailyDate: string;
  dailyCardId: string | null;
  dailyBlessing: string | null;
  dailyBest: number;
  bestRunScore: number;
  runsPlayed: number;
  wishStarSentDate: string;
  wishStarReceived: number;
}

export interface DuelPlaced {
  owner: 'host' | 'guest';
  card: HandCard;
  nodeId: number;
}

export interface DuelState {
  phase: 'lobby' | 'draft' | 'resolve' | 'done';
  round: number;
  turn: 'host' | 'guest';
  pool: HandCard[];
  hostHand: HandCard[];
  guestHand: HandCard[];
  placed: DuelPlaced[];
  hostScore: number;
  guestScore: number;
  breakdown: ResolveBreakdown | null;
  winner: 'host' | 'guest' | 'draw' | null;
}
