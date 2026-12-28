import type {
  AspectHit,
  Face,
  PlacedCard,
  ResolveBreakdown,
  SpreadDef,
  TierObjective,
} from './types';

export type CascadeStep =
  | {
      kind: 'card';
      index: number;
      nodeId: number;
      uid: string;
      zodiacId?: string;
      majorId?: string;
      omenId?: string;
      face: Face;
      base: number;
      bonus: number;
      rawRunning: number;
      aspectFactor: number;
      displayTotal: number;
    }
  | {
      kind: 'aspect';
      index: number;
      aspect: AspectHit;
      rawRunning: number;
      aspectFactor: number;
      displayTotal: number;
    }
  | {
      kind: 'objective';
      index: number;
      objective: TierObjective;
      rawRunning: number;
      aspectFactor: number;
      displayTotal: number;
    }
  | { kind: 'final'; index: number; total: number; displayTotal: number };

/** Dwell time per step kind — cards are snappy, combos get room to breathe. */
export function stepDurationMs(step: CascadeStep): number {
  switch (step.kind) {
    case 'card':
      return 240;
    case 'aspect':
      return step.aspect.kind === 'eclipse' || step.aspect.kind === 'grandCross' ? 900 : 650;
    case 'objective':
      return 750;
    case 'final':
      return 700;
  }
}

/**
 * Turns a finished resolve into an ordered, per-card timeline so the UI can play
 * the spread left-to-right with live score ticks and combo bursts.
 *
 * The numbers are read straight from `ResolveBreakdown`, so the cascade is purely
 * presentational: the final step is forced to `breakdown.total`.
 */
export function buildCascade(
  breakdown: ResolveBreakdown,
  spread: SpreadDef,
  placed: readonly PlacedCard[],
): CascadeStep[] {
  const nodeX = (id: number) => spread.nodes.find((n) => n.id === id)?.x ?? 0;
  const cardByNode = new Map<number, PlacedCard>(placed.map((p) => [p.nodeId, p]));
  const valueOrder = [...breakdown.perCard].sort(
    (a, b) => nodeX(a.nodeId) - nodeX(b.nodeId) || a.nodeId - b.nodeId,
  );

  const steps: CascadeStep[] = [];
  let rawRunning = 0;
  let aspectSum = 0;
  let index = 0;

  const renderTotal = (raw: number, factor: number) =>
    Math.max(0, Math.round(raw * factor * breakdown.relicMultiplier * breakdown.bossMultiplier));

  valueOrder.forEach((value, rank) => {
    rawRunning += value.base + value.bonus;
    const card = cardByNode.get(value.nodeId)?.card;
    const factor = 1 + aspectSum;
    steps.push({
      kind: 'card',
      index: index++,
      nodeId: value.nodeId,
      uid: value.uid,
      zodiacId: card?.zodiacId,
      majorId: card?.majorId,
      omenId: card?.omenId,
      face: card?.face ?? 'upright',
      base: value.base,
      bonus: value.bonus,
      rawRunning,
      aspectFactor: factor,
      displayTotal: renderTotal(rawRunning, factor),
    });

    // Combos fire on the card that completes them.
    for (const aspect of breakdown.aspects) {
      if (aspect.firstSatisfiedAt !== rank) continue;
      if (aspect.additiveBonus) rawRunning += aspect.additiveBonus;
      aspectSum += aspect.increment;
      const nextFactor = 1 + aspectSum;
      steps.push({
        kind: 'aspect',
        index: index++,
        aspect,
        rawRunning,
        aspectFactor: nextFactor,
        displayTotal: renderTotal(rawRunning, nextFactor),
      });
    }
  });

  if (breakdown.objectiveDone && breakdown.objective) {
    const factor = 1 + aspectSum;
    steps.push({
      kind: 'objective',
      index: index++,
      objective: breakdown.objective,
      rawRunning,
      aspectFactor: factor,
      displayTotal: renderTotal(rawRunning, factor),
    });
  }

  steps.push({ kind: 'final', index: index++, total: breakdown.total, displayTotal: breakdown.total });
  return steps;
}
