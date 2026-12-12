import { ZODIACS } from '../data/zodiacs';
import { MAJOR_ARCANA, ASTRAL_OMENS } from '../data/majorArcana';
import { spreadForTier } from '../data/spreads';
import { pickBoss } from '../data/bosses';
import type { ElementId, Face, HandCard, RunState, SanctuaryState, SpreadTier, TierObjective } from './types';
import { resolveSpread, type ResolveContext } from './resolver';
import { objectiveForTier } from './objectives';
import { seasonElementForDate, isFullMoonPhase } from './astronomy';
import { mulberry32, shuffle } from './random';

// Re-exported so existing consumers (duelEngine, DailyProphecyModal) keep one import site.
export { mulberry32, shuffle };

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

  // A run draws 7 cards per tier across 3 tiers (plus placement sparks), and the
  // discard reshuffles back in, so keep a healthy minimum deck size.
  let padIndex = 0;
  while (deck.length < 24 && zodiacIds.length > 0) {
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
  const hand = deck.slice(0, 7);
  const rest = deck.slice(7);
  void rand;
  void sanctuary.dailyBlessing;
  return {
    seed,
    tier: 1,
    roundInTier: 1,
    totalScore: 0,
    tierScore: 0,
    deck: rest,
    discard: [],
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
    voidMarks: 0,
    rerollsUsed: 0,
    freeRerolls: 0,
    goalDebuff: 0,
    unsealedNodes: [],
    objective: objectiveForTier(1, seed),
    objectiveDone: false,
    placementScore: 0,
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
  let deck = run.deck;
  let discard = run.discard;
  // Deckbuilder rule: when the draw pile is empty, reshuffle the discard back in.
  if (deck.length === 0 && discard.length > 0) {
    deck = shuffle(discard, mulberry32(run.seed + run.roundInTier * 7919 + deck.length));
    discard = [];
  }
  if (deck.length === 0) return { ...run, discard };
  const drawn = deck.slice(0, count);
  return {
    ...run,
    hand: [...run.hand, ...drawn],
    deck: deck.slice(count),
    discard,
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

/** Discard the whole hand and draw a fresh one. Costs a free charge or Stardust. */
export function rerollHand(run: RunState, useFree: boolean): RunState | null {
  if (run.hand.length === 0) return null;
  let next: RunState = {
    ...run,
    discard: [...run.discard, ...run.hand],
    hand: [],
    rerollsUsed: run.rerollsUsed + 1,
    freeRerolls: useFree ? Math.max(0, run.freeRerolls - 1) : run.freeRerolls,
  };
  next = drawCards(next, 7);
  return next.hand.length > 0 ? next : null;
}

export function resolveCurrentTier(
  run: RunState,
  sanctuary: SanctuaryState,
): {
  run: RunState;
  breakdown: ReturnType<typeof resolveSpread>;
  passed: boolean;
  objectiveReward: TierObjective['reward'] | null;
} {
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
    voidMarks: run.voidMarks,
    objective: run.objective,
  };
  const breakdown = resolveSpread(ctx);
  const hasScorpiusUp = run.placed.some((p) => p.card.zodiacId === 'scorpius' && p.card.face === 'upright');
  // Scorpius placement sparks shave 10% per stack; its upright face shaves a further 12%.
  const effectiveGoal = Math.max(
    1,
    Math.round(spread.goal * (1 - 0.1 * run.goalDebuff) * (hasScorpiusUp ? 0.88 : 1)),
  );
  const newTierScore = run.tierScore + breakdown.total;
  const passed = newTierScore >= effectiveGoal;
  const hasTriad = breakdown.aspects.some((a) => a.kind === 'triad');
  const spentCards = run.placed.map((p) => p.card);

  let next: RunState = {
    ...run,
    tierScore: newTierScore,
    totalScore: run.totalScore + breakdown.total,
    objectiveDone: breakdown.objectiveDone,
  };

  if (passed) {
    if (run.tier >= 3) {
      next = { ...next, finished: true, won: true, placed: [], discard: [...next.discard, ...spentCards] };
    } else {
      const nextTier = (run.tier + 1) as SpreadTier;
      next = {
        ...next,
        tier: nextTier,
        roundInTier: 1,
        tierScore: 0,
        echoTurns: 0,
        placed: [],
        discard: [...next.discard, ...spentCards],
        // Fresh objective for the new tier, seeded so a run stays deterministic.
        objective: objectiveForTier(nextTier, run.seed),
        objectiveDone: false,
        goalDebuff: 0,
        unsealedNodes: [],
      };
      next = drawTierHand(next, sanctuary);
    }
  } else {
    const roundsUsed = run.roundInTier + 1;
    const allowed = spread.turns + run.echoTurns;
    if (roundsUsed > allowed) {
      next = { ...next, finished: true, won: false, roundInTier: roundsUsed, discard: [...next.discard, ...spentCards] };
    } else {
      const kept = next.placed.filter((p) => p.card.zodiacId === 'taurus' && p.card.face === 'upright');
      const spent = next.placed.filter((p) => !(p.card.zodiacId === 'taurus' && p.card.face === 'upright'));
      next = {
        ...next,
        roundInTier: roundsUsed,
        // A Triad grants one extra Echo placement this tier; otherwise echo is untouched
        // because `allowed` already counted it when it was granted.
        echoTurns: hasTriad ? run.echoTurns + 1 : run.echoTurns,
        placed: kept,
        discard: [...next.discard, ...spent.map((p) => p.card)],
        voidMarks: kept.reduce((n, p) => n + (p.card.face === 'reversed' ? 1 : 0), 0),
      };
      next = drawCards(next, 1);
    }
  }

  const objectiveReward = breakdown.objectiveDone ? (breakdown.objective?.reward ?? null) : null;
  return { run: next, breakdown, passed, objectiveReward };
}

function drawTierHand(run: RunState, sanctuary: SanctuaryState): RunState {
  void sanctuary;
  const withHand = drawCards(run, 7);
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
