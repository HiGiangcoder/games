import { ZODIACS } from '../data/zodiacs';
import { MAJOR_ARCANA, ASTRAL_OMENS } from '../data/majorArcana';
import { spreadForTier } from '../data/spreads';
import { pickBoss } from '../data/bosses';
import type { ElementId, Face, HandCard, RunState, SanctuaryState, SpreadTier } from './types';
import { resolveSpread, type ResolveContext } from './resolver';
import { seasonElementForDate, isFullMoonPhase } from './astronomy';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

let cardSeq = 0;
function makeCard(partial: Omit<HandCard, 'uid' | 'face'>, face: Face = 'upright'): HandCard {
  cardSeq++;
  return { ...partial, uid: `card-${cardSeq}`, face };
}

export function buildDeck(sanctuary: SanctuaryState, seed: number): HandCard[] {
  const rand = mulberry32(seed);
  const zodiacIds =
    sanctuary.deckZodiacs.length > 0 ? sanctuary.deckZodiacs : ZODIACS.map((z) => z.id);
  const deck: HandCard[] = zodiacIds.map((zodiacId) => makeCard({ kind: 'zodiac', zodiacId }));

  // A run draws 5 cards per tier across 3 tiers, so keep the deck playable.
  let padIndex = 0;
  while (deck.length < 18 && zodiacIds.length > 0) {
    deck.push(makeCard({ kind: 'zodiac', zodiacId: zodiacIds[padIndex % zodiacIds.length] }));
    padIndex++;
  }

  for (const majorId of sanctuary.deckMajors) {
    if (MAJOR_ARCANA.some((m) => m.id === majorId)) {
      deck.push(makeCard({ kind: 'major', majorId }));
    }
  }
  for (const omenId of sanctuary.deckOmens) {
    if (ASTRAL_OMENS.some((o) => o.id === omenId)) {
      deck.push(makeCard({ kind: 'omen', omenId }));
    }
  }
  return shuffle(deck, rand);
}

export function createRun(sanctuary: SanctuaryState, now = new Date()): RunState {
  const seed = Math.floor(Math.random() * 2_000_000_000) + 1;
  const deck = buildDeck(sanctuary, seed);
  const rand = mulberry32(seed ^ 0x9e3779b9);
  const hand = deck.slice(0, 5);
  const rest = deck.slice(5);
  void rand;
  void sanctuary.dailyBlessing;
  return {
    seed,
    tier: 1,
    roundInTier: 1,
    totalScore: 0,
    tierScore: 0,
    deck: rest,
    hand,
    placed: [],
    relics: [],
    majoraInRun: [],
    omensInRun: [],
    blockedReversed: false,
    moonPhaseBonus: isFullMoonPhase(now),
    seasonElement: seasonElementForDate(now),
    dailyBlessing: sanctuary.dailyBlessing,
    echoTurns: 0,
    finished: false,
    won: false,
  };
}

export function dailySeedFor(date: Date): number {
  const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export function dailyBlessingElement(sanctuary: SanctuaryState): ElementId | null {
  if (!sanctuary.dailyBlessing) return null;
  const zodiac = ZODIACS.find((z) => z.id === sanctuary.dailyBlessing);
  return zodiac?.element ?? null;
}

export function drawCards(run: RunState, count: number): RunState {
  if (run.deck.length === 0) return run;
  const drawn = run.deck.slice(0, count);
  return {
    ...run,
    hand: [...run.hand, ...drawn],
    deck: run.deck.slice(count),
  };
}

export interface BossForTier {
  boss: ReturnType<typeof pickBoss> | null;
  hazardLockedUid: string | null;
}

export function bossForTier(run: RunState, tier: SpreadTier): BossForTier {
  if (tier === 3) return { boss: pickBoss(run.seed + tier * 7919), hazardLockedUid: null };
  return { boss: null, hazardLockedUid: null };
}

export function applyTierHazard(run: RunState, tier: SpreadTier): RunState {
  if (tier !== 2 || run.hand.length === 0) return run;
  // Mercury retrograde: lock the first zodiac card in hand to reversed.
  const idx = run.hand.findIndex((c) => c.kind === 'zodiac');
  if (idx < 0) return run;
  const hand = [...run.hand];
  hand[idx] = { ...hand[idx], face: 'reversed' as Face };
  return { ...run, hand, blockedReversed: true };
}

export function placeCard(run: RunState, handUid: string, nodeId: number): RunState | null {
  const card = run.hand.find((c) => c.uid === handUid);
  if (!card) return null;
  if (run.placed.some((p) => p.nodeId === nodeId)) return null;
  const spread = spreadForTier(run.tier);
  const node = spread.nodes.find((n) => n.id === nodeId);
  if (!node) return null;
  if (node.sealed) {
    const neighbourPlaced = spread.edges.some(
      ([a, b]) =>
        (a === nodeId && run.placed.some((p) => p.nodeId === b)) ||
        (b === nodeId && run.placed.some((p) => p.nodeId === a)),
    );
    if (!neighbourPlaced) return null;
  }
  return {
    ...run,
    hand: run.hand.filter((c) => c.uid !== handUid),
    placed: [...run.placed, { nodeId, card }],
  };
}

export function flipHandCard(run: RunState, handUid: string): RunState {
  return {
    ...run,
    hand: run.hand.map((c) => {
      if (c.uid !== handUid) return c;
      if (run.blockedReversed && c.face === 'reversed') return c;
      return { ...c, face: c.face === 'upright' ? 'reversed' as Face : 'upright' as Face };
    }),
  };
}

export function flipPlacedCard(run: RunState, nodeId: number): RunState {
  return {
    ...run,
    placed: run.placed.map((p) =>
      p.nodeId === nodeId ? { ...p, card: { ...p.card, face: p.card.face === 'upright' ? 'reversed' as Face : 'upright' as Face } } : p,
    ),
  };
}

export function resolveCurrentTier(
  run: RunState,
  sanctuary: SanctuaryState,
): { run: RunState; breakdown: ReturnType<typeof resolveSpread>; passed: boolean } {
  const spread = spreadForTier(run.tier);
  const bossNow = bossForTier(run, run.tier).boss;
  const ctx: ResolveContext = {
    spread,
    placed: run.placed,
    relics: run.relics,
    boss: bossNow,
    roundIndex: run.roundInTier,
    roundsSurvived: run.tier * 2 + run.roundInTier - 1,
    seasonElement: run.seasonElement,
    moonPhaseBonus: run.moonPhaseBonus,
    dailyBlessingElement: sanctuary.dailyBlessing ? (ZODIACS.find((z) => z.id === sanctuary.dailyBlessing)?.element ?? null) : null,
    zodiacTiers: sanctuary.zodiacTiers,
  };
  const breakdown = resolveSpread(ctx);
  const hasScorpiusUp = run.placed.some((p) => p.card.zodiacId === 'scorpius' && p.card.face === 'upright');
  const effectiveGoal = hasScorpiusUp ? Math.round(spread.goal * 0.88) : spread.goal;
  const newTierScore = run.tierScore + breakdown.total;
  const passed = newTierScore >= effectiveGoal;
  const hasTriad = breakdown.aspects.some((a) => a.kind === 'triad');

  let next: RunState = {
    ...run,
    tierScore: newTierScore,
    totalScore: run.totalScore + breakdown.total,
  };

  if (passed) {
    if (run.tier >= 3) {
      next = { ...next, finished: true, won: true };
    } else {
      next = {
        ...next,
        tier: (run.tier + 1) as SpreadTier,
        roundInTier: 1,
        tierScore: 0,
        echoTurns: 0,
        placed: [],
      };
      next = drawTierHand(next, sanctuary);
    }
  } else {
    const roundsUsed = run.roundInTier + 1;
    const allowed = spread.turns + run.echoTurns;
    if (roundsUsed > allowed) {
      next = { ...next, finished: true, won: false, roundInTier: roundsUsed };
    } else {
      next = {
        ...next,
        roundInTier: roundsUsed,
        // A Triad grants one extra Echo placement this tier; otherwise echo is untouched
        // because `allowed` already counted it when it was granted.
        echoTurns: hasTriad ? run.echoTurns + 1 : run.echoTurns,
        placed: next.placed.filter((p) => !(p.card.zodiacId === 'taurus' && p.card.face === 'upright')),
      };
      next = drawCards(next, 1);
    }
  }
  return { run: next, breakdown, passed };
}

function drawTierHand(run: RunState, sanctuary: SanctuaryState): RunState {
  void sanctuary;
  const withHand = drawCards(run, 5);
  return applyTierHazard(withHand, withHand.tier);
}

export function draftOptionsFor(seed: number): Array<{ kind: 'major' | 'omen' | 'relic'; id: string }> {
  const rand = mulberry32(seed);
  const majors = shuffle(MAJOR_ARCANA.map((m) => ({ kind: 'major' as const, id: m.id })), rand);
  const omens = shuffle(ASTRAL_OMENS.map((o) => ({ kind: 'omen' as const, id: o.id })), rand);
  const pickedMajor = majors[0];
  const pickedOmen = omens[0];
  const relicIds = ['gilded-compass', 'lunar-lens', 'solar-hourglass', 'comet-core', 'void-cradle', 'starweaver-gloves'];
  const pickedRelic = relicIds[Math.floor(rand() * relicIds.length)];
  const options = [
    ...(pickedMajor ? [pickedMajor] : []),
    ...(pickedOmen ? [pickedOmen] : []),
    { kind: 'relic' as const, id: pickedRelic },
  ];
  return shuffle(options, rand).slice(0, 3);
}

export function applyDraft(run: RunState, choice: { kind: 'major' | 'omen' | 'relic'; id: string }): RunState {
  if (choice.kind === 'major') {
    return {
      ...run,
      hand: [...run.hand, makeCard({ kind: 'major', majorId: choice.id })],
      majoraInRun: [...run.majoraInRun, choice.id],
    };
  }
  if (choice.kind === 'omen') {
    return {
      ...run,
      hand: [...run.hand, makeCard({ kind: 'omen', omenId: choice.id })],
      omensInRun: [...run.omensInRun, choice.id],
    };
  }
  return { ...run, relics: [...run.relics, choice.id] };
}
