import { ZODIACS } from '../data/zodiacs';
import { MAJOR_ARCANA } from '../data/majorArcana';
import type { DuelState, Face, HandCard, PlacedCard } from './types';
import { mulberry32, shuffle } from './runManager';
import { resolveSpread } from './resolver';
import type { SpreadDef } from './types';

let seq = 0;
function duelCard(kind: HandCard['kind'], extra: Partial<HandCard>): HandCard {
  seq++;
  return { uid: `duel-${seq}`, kind, face: 'upright', ...extra } as HandCard;
}

export const DUEL_SPREAD: SpreadDef = {
  tier: 3,
  name: { en: 'Circle of Fate', vi: 'Vòng Tròn Định Mệnh' },
  subtitle: { en: 'Duel · 6 nodes', vi: 'Đấu · 6 ô' },
  goal: 0,
  turns: 5,
  nodes: [
    { id: 0, x: 0.5, y: 0.1, label: { en: 'North', vi: 'Bắc' } },
    { id: 1, x: 0.93, y: 0.35, label: { en: 'North-East', vi: 'Đông Bắc' } },
    { id: 2, x: 0.93, y: 0.72, label: { en: 'South-East', vi: 'Đông Nam' } },
    { id: 3, x: 0.5, y: 0.9, label: { en: 'South', vi: 'Nam' } },
    { id: 4, x: 0.07, y: 0.72, label: { en: 'South-West', vi: 'Tây Nam' } },
    { id: 5, x: 0.07, y: 0.35, label: { en: 'North-West', vi: 'Tây Bắc' } },
  ],
  edges: [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [4, 5],
    [5, 0],
    [0, 3],
    [1, 4],
    [2, 5],
  ],
  oppositePairs: [
    [0, 3],
    [1, 4],
    [2, 5],
  ],
};

export function createDuel(seed = Math.floor(Math.random() * 2_000_000_000) + 1): DuelState {
  const rand = mulberry32(seed);
  const poolCards: HandCard[] = [
    ...ZODIACS.map((z) => duelCard('zodiac', { zodiacId: z.id })),
    ...MAJOR_ARCANA.slice(0, 4).map((m) => duelCard('major', { majorId: m.id })),
  ];
  const shuffled = shuffle(poolCards, rand);
  return {
    phase: 'draft',
    round: 1,
    turn: 'host',
    pool: shuffled.slice(0, 4),
    hostHand: [],
    guestHand: [],
    placed: [],
    hostScore: 0,
    guestScore: 0,
    breakdown: null,
    winner: null,
  };
}

export function pickDuelCard(state: DuelState, player: 'host' | 'guest', poolUid: string): DuelState | null {
  if (state.phase !== 'draft' || state.turn !== player) return null;
  const card = state.pool.find((c) => c.uid === poolUid);
  if (!card) return null;
  const pool = state.pool.filter((c) => c.uid !== poolUid);
  return {
    ...state,
    pool,
    hostHand: player === 'host' ? [...state.hostHand, card] : state.hostHand,
    guestHand: player === 'guest' ? [...state.guestHand, card] : state.guestHand,
    turn: player === 'host' ? 'guest' : 'host',
  };
}

export function placeDuelCard(
  state: DuelState,
  player: 'host' | 'guest',
  handUid: string,
  nodeId: number,
  face: Face,
): DuelState | null {
  // Each sign on the Circle can hold one card per player (both sides resolve their
  // own layout independently), so 5 rounds × 2 players fit the 6-node ring.
  if (state.placed.some((p) => p.nodeId === nodeId && p.owner === player)) return null;
  const hand = player === 'host' ? state.hostHand : state.guestHand;
  const card = hand.find((c) => c.uid === handUid);
  if (!card) return null;
  const placedCard: HandCard = { ...card, face };
  const next: DuelState = {
    ...state,
    hostHand: player === 'host' ? state.hostHand.filter((c) => c.uid !== handUid) : state.hostHand,
    guestHand: player === 'guest' ? state.guestHand.filter((c) => c.uid !== handUid) : state.guestHand,
    placed: [...state.placed, { owner: player, card: placedCard, nodeId }],
  };

  const hostPlacedAll = next.hostHand.length === 0;
  const guestPlacedAll = next.guestHand.length === 0;
  if (hostPlacedAll && guestPlacedAll && next.round >= 5) {
    return resolveDuel(next);
  }
  if (hostPlacedAll && guestPlacedAll) {
    const rand = mulberry32(next.round * 7919 + 13);
    const refillPool = shuffle(
      [
        ...ZODIACS.map((z) => duelCard('zodiac', { zodiacId: z.id })),
        ...MAJOR_ARCANA.map((m) => duelCard('major', { majorId: m.id })),
      ],
      rand,
    ).slice(0, 4);
    return {
      ...next,
      round: next.round + 1,
      pool: refillPool,
      // Alternate who picks first each round so neither side is always favoured.
      turn: (next.round + 1) % 2 === 1 ? 'host' : 'guest',
    };
  }
  // Hand the placement turn to the other player so pass-and-play alternates.
  return { ...next, turn: player === 'host' ? 'guest' : 'host' };
}

export function resolveDuel(state: DuelState): DuelState {
  const toPlaced = (owner: 'host' | 'guest'): PlacedCard[] =>
    state.placed.filter((p) => p.owner === owner).map((p) => ({ nodeId: p.nodeId, card: p.card }));

  const hostPlaced = toPlaced('host');
  const guestPlaced = toPlaced('guest');
  const combined: PlacedCard[] = [
    ...hostPlaced.map((p) => ({ nodeId: p.nodeId, card: p.card })),
    // Guest cards share the same 6-node ring in the duel view; resolve each side
    // on its own sub-spread projection so aspects still compare fairly.
    ...guestPlaced.map((p) => ({ nodeId: p.nodeId, card: p.card })),
  ];
  void combined;

  const baseCtx = {
    spread: DUEL_SPREAD,
    relics: [] as string[],
    boss: null,
    roundIndex: state.round,
    roundsSurvived: state.round,
    seasonElement: null,
    moonPhaseBonus: false,
    dailyBlessingElement: null,
    zodiacTiers: {} as Record<string, number>,
    voidMarks: 0,
    objective: null,
  };

  const hostBreakdown = resolveSpread({ ...baseCtx, placed: hostPlaced });
  const guestBreakdown = resolveSpread({ ...baseCtx, placed: guestPlaced });
  const hostScore = hostBreakdown.total;
  const guestScore = guestBreakdown.total;
  const winner = hostScore > guestScore ? 'host' : guestScore > hostScore ? 'guest' : 'draw';

  return {
    ...state,
    phase: 'done',
    hostScore,
    guestScore,
    breakdown: hostScore >= guestScore ? hostBreakdown : guestBreakdown,
    winner,
  };
}
