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

export function localDateKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function activeDailyBlessing(sanctuary: SanctuaryState, now = new Date()): string | null {
  if (!sanctuary.dailyBlessing) return null;
  if (sanctuary.dailyDate !== localDateKey(now)) return null;
  return sanctuary.dailyBlessing;
}

export function effectiveTierGoal(run: RunState, spread: { goal: number }): number {
  const hasScorpiusUp = run.placed.some((p) => p.card.zodiacId === 'scorpius' && p.card.face === 'upright');
  return Math.max(
    1,
    Math.round(spread.goal * (1 - 0.1 * run.goalDebuff) * (hasScorpiusUp ? 0.88 : 1)),
  );
}

export function buildDeck(sanctuary: SanctuaryState, seed: number): HandCard[] {
  const rand = mulberry32(seed);
  const coreIds = ZODIACS.map((z) => z.id);
  const extraIds = sanctuary.deckZodiacs.filter((id) => coreIds.includes(id));
  const zodiacIds = [...coreIds, ...extraIds];
  const deck: HandCard[] = zodiacIds.map((zodiacId) => makeCard({ kind: 'zodiac', zodiacId }));

  // A run draws 7 cards per tier across 3 tiers (plus placement sparks), and the
  // discard reshuffles back in, so keep a healthy minimum deck size.
  let padIndex = 0;
  while (deck.length < 24 && coreIds.length > 0) {
    deck.push(makeCard({ kind: 'zodiac', zodiacId: coreIds[padIndex % coreIds.length] }));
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
  const hand = deck.slice(0, 7);
  const rest = deck.slice(7);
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
    dailyBlessing: activeDailyBlessing(sanctuary, now),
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
    sparkedUids: [],
    hazardLockedUid: null,
  };
}

export function dailySeedFor(date: Date): number {
  const key = localDateKey(date);
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export function dailyBlessingElement(sanctuary: SanctuaryState, now = new Date()): ElementId | null {
  const active = activeDailyBlessing(sanctuary, now);
  if (!active) return null;
  const zodiac = ZODIACS.find((z) => z.id === active);
  return zodiac?.element ?? null;
}

export function drawCards(run: RunState, count: number): RunState {
  let deck = [...run.deck];
  let discard = [...run.discard];
  const drawn: HandCard[] = [];

  while (drawn.length < count) {
    if (deck.length === 0) {
      if (discard.length === 0) break;
      const shuffleSeed =
        run.seed + run.tier * 1009 + run.roundInTier * 7919 + run.rerollsUsed * 37 + discard.length * 13 + drawn.length;
      deck = shuffle(discard, mulberry32(shuffleSeed));
      discard = [];
    }
    const need = count - drawn.length;
    drawn.push(...deck.slice(0, need));
    deck = deck.slice(need);
  }

  return {
    ...run,
    hand: [...run.hand, ...drawn],
    deck,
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
  const lockedCard = { ...hand[idx], face: 'reversed' as Face };
  hand[idx] = lockedCard;
  return { ...run, hand, blockedReversed: true, hazardLockedUid: lockedCard.uid };
}

export function flipHandCard(run: RunState, handUid: string): RunState {
  return {
    ...run,
    hand: run.hand.map((c) => {
      if (c.uid !== handUid) return c;
      if (run.hazardLockedUid && c.uid === run.hazardLockedUid && c.face === 'reversed') return c;
      if (!run.hazardLockedUid && run.blockedReversed && c.face === 'reversed') return c;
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
    dailyBlessingElement: run.dailyBlessing ? (ZODIACS.find((z) => z.id === run.dailyBlessing)?.element ?? null) : null,
    zodiacTiers: sanctuary.zodiacTiers,
    voidMarks: run.voidMarks,
    objective: run.objective,
  };
  const breakdown = resolveSpread(ctx);
  const effectiveGoal = effectiveTierGoal(run, spread);
  const newTierScore = run.tierScore + breakdown.total;
  const passed = newTierScore >= effectiveGoal;
  const hasTriad = breakdown.aspects.some((a) => a.kind === 'triad');
  const spentCards = run.placed.map((p) => p.card);
  const newlyDone = !run.objectiveDone && breakdown.objectiveDone;

  let next: RunState = {
    ...run,
    tierScore: newTierScore,
    totalScore: run.totalScore + breakdown.total,
    objectiveDone: run.objectiveDone || breakdown.objectiveDone,
    placementScore: 0,
    sparkedUids: [],
  };

  if (passed) {
    if (run.tier >= 3) {
      next = {
        ...next,
        finished: true,
        won: true,
        placed: [],
        voidMarks: 0,
        blockedReversed: false,
        hazardLockedUid: null,
        discard: [...next.discard, ...spentCards],
      };
    } else {
      const nextTier = (run.tier + 1) as SpreadTier;
      next = {
        ...next,
        tier: nextTier,
        roundInTier: 1,
        tierScore: 0,
        echoTurns: 0,
        placed: [],
        voidMarks: 0,
        blockedReversed: false,
        hazardLockedUid: null,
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
    const nextEchoTurns = hasTriad ? run.echoTurns + 1 : run.echoTurns;
    const roundsUsed = run.roundInTier + 1;
    const allowed = spread.turns + nextEchoTurns;
    if (roundsUsed > allowed) {
      next = {
        ...next,
        finished: true,
        won: false,
        roundInTier: roundsUsed,
        placed: [],
        voidMarks: 0,
        discard: [...next.discard, ...spentCards],
      };
    } else {
      const kept = next.placed.filter((p) => p.card.zodiacId === 'taurus' && p.card.face === 'upright');
      const spent = next.placed.filter((p) => !(p.card.zodiacId === 'taurus' && p.card.face === 'upright'));
      next = {
        ...next,
        roundInTier: roundsUsed,
        echoTurns: nextEchoTurns,
        placed: kept,
        discard: [...next.discard, ...spent.map((p) => p.card)],
        voidMarks: kept.reduce((n, p) => n + (p.card.face === 'reversed' ? 1 : 0), 0),
        sparkedUids: kept.map((p) => p.card.uid),
      };
      next = drawCards(next, 1);
    }
  }

  const objectiveReward = newlyDone ? (breakdown.objective?.reward ?? null) : null;
  return { run: next, breakdown, passed, objectiveReward };
}

function drawTierHand(run: RunState, sanctuary: SanctuaryState): RunState {
  void sanctuary;
  const withHand = drawCards(run, 7);
  return applyTierHazard(withHand, withHand.tier);
}

export function draftOptionsFor(
  seed: number,
  excludeRelics: readonly string[] = [],
  extraChoice = false,
): Array<{ kind: 'major' | 'omen' | 'relic'; id: string }> {
  const rand = mulberry32(seed);
  const majors = shuffle(MAJOR_ARCANA.map((m) => ({ kind: 'major' as const, id: m.id })), rand);
  const omens = shuffle(ASTRAL_OMENS.map((o) => ({ kind: 'omen' as const, id: o.id })), rand);
  const pickedMajor = majors[0];
  const pickedOmen = omens[0];
  const allRelics = ['gilded-compass', 'lunar-lens', 'solar-hourglass', 'comet-core', 'void-cradle', 'starweaver-gloves'];
  const eligibleRelics = allRelics.filter((id) => !excludeRelics.includes(id));
  const pool = eligibleRelics.length > 0 ? eligibleRelics : [];
  const pickedRelic = pool.length > 0 ? pool[Math.floor(rand() * pool.length)] : null;
  const options: Array<{ kind: 'major' | 'omen' | 'relic'; id: string }> = [
    ...(pickedMajor ? [pickedMajor] : []),
    ...(pickedOmen ? [pickedOmen] : []),
    ...(pickedRelic ? [{ kind: 'relic' as const, id: pickedRelic }] : majors[1] ? [majors[1]] : []),
  ];
  if (extraChoice) {
    const extra = majors[1] ?? omens[1];
    if (extra && !options.some((o) => o.kind === extra.kind && o.id === extra.id)) {
      options.push(extra);
    }
  }
  return shuffle(options, rand).slice(0, extraChoice ? 4 : 3);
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
