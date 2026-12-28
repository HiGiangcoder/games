import type { AspectHit, ElementId, SpreadTier, TierObjective } from './types';
import { mulberry32 } from './random';

interface ObjectiveTemplate {
  id: string;
  label: { en: string; vi: string };
  kind: TierObjective['kind'];
  count: number;
  /** Score objectives scale with the tier goal. */
  scoreScale?: number;
  reward: TierObjective['reward'];
}

const POOL: ObjectiveTemplate[] = [
  {
    id: 'trine',
    label: { en: 'Form a Grand Trine', vi: 'Tạo 1 Tam Hợp' },
    kind: 'trine',
    count: 1,
    reward: { stardust: 45, essence: { fire: 1, earth: 1, air: 1, water: 1 } },
  },
  {
    id: 'eclipse',
    label: { en: 'Trigger a Perfect Eclipse', vi: 'Kích hoạt Nguyệt Thực Đối Xung' },
    kind: 'eclipse',
    count: 1,
    reward: { stardust: 40, moonShards: 1 },
  },
  {
    id: 'cross',
    label: { en: 'Complete a Grand Cross', vi: 'Hoàn thành Đại Thập Tự' },
    kind: 'grandCross',
    count: 1,
    reward: { stardust: 70, moonShards: 1 },
  },
  {
    id: 'aspects-2',
    label: { en: 'Trigger 2 astrological aspects', vi: 'Kích hoạt 2 góc chiếu' },
    kind: 'any',
    count: 2,
    reward: { stardust: 50 },
  },
  {
    id: 'aspects-3',
    label: { en: 'Trigger 3 astrological aspects', vi: 'Kích hoạt 3 góc chiếu' },
    kind: 'any',
    count: 3,
    reward: { stardust: 65, moonShards: 1 },
  },
  {
    id: 'conjunction-2',
    label: { en: 'Forge 2 Conjunctions', vi: 'Tạo 2 Hợp Tinh' },
    kind: 'conjunction',
    count: 2,
    reward: { stardust: 45, essence: { air: 2 } },
  },
  {
    id: 'triad',
    label: { en: 'Activate a Modality Triad', vi: 'Kích hoạt Tam Giác Khởi–Cố–Biến' },
    kind: 'triad',
    count: 1,
    reward: { stardust: 55 },
  },
  {
    id: 'score-1',
    label: { en: 'Score at least 900 this resolve', vi: 'Đạt ít nhất 900 điểm lượt này' },
    kind: 'score',
    count: 1,
    scoreScale: 1,
    reward: { stardust: 55, essence: { fire: 1 } },
  },
  {
    id: 'score-2',
    label: { en: 'Score at least 2,400 this resolve', vi: 'Đạt ít nhất 2.400 điểm lượt này' },
    kind: 'score',
    count: 1,
    scoreScale: 2.66,
    reward: { stardust: 80, moonShards: 1 },
  },
];

const TIER_GOALS: Record<SpreadTier, number> = { 1: 350, 2: 1100, 3: 3200 };

/** Seeded so the same run always shows the same objectives per tier. */
export function objectiveForTier(tier: SpreadTier, seed: number): TierObjective {
  const rand = mulberry32(seed + tier * 104729);
  const templates = POOL.filter((t) => {
    if (t.id === 'score-2') return tier >= 2;
    if (t.id === 'cross' || t.id === 'aspects-3') return tier >= 2;
    if (t.id === 'score-1') return tier === 1;
    return true;
  });
  const picked = templates[Math.floor(rand() * templates.length)] ?? POOL[0];
  const threshold = picked.scoreScale
    ? Math.round(TIER_GOALS[tier] * picked.scoreScale)
    : undefined;
  const label =
    threshold !== undefined
      ? {
          en: `Score at least ${threshold.toLocaleString('en-US')} this resolve`,
          vi: `Đạt ít nhất ${threshold.toLocaleString('vi-VN')} điểm lượt này`,
        }
      : picked.label;
  return {
    id: picked.id,
    label,
    kind: picked.kind,
    count: picked.count,
    threshold,
    reward: picked.reward,
  };
}

/** Objective is met when the resolve produced the required aspect(s) or score. */
export function evaluateObjective(
  objective: TierObjective | null,
  aspects: readonly AspectHit[],
  score: number,
): boolean {
  if (!objective) return false;
  if (objective.kind === 'score') {
    return score >= (objective.threshold ?? Number.MAX_SAFE_INTEGER);
  }
  if (objective.kind === 'any') {
    return aspects.reduce((sum, a) => sum + (a.count ?? 1), 0) >= objective.count;
  }
  const hits = aspects
    .filter((a) => a.kind === objective.kind)
    .reduce((sum, a) => sum + (a.count ?? 1), 0);
  return hits >= objective.count;
}

export function objectiveRewardText(
  objective: TierObjective,
  locale: 'en' | 'vi',
): string {
  const parts: string[] = [];
  if (objective.reward.stardust) parts.push(`✨ ${objective.reward.stardust}`);
  if (objective.reward.moonShards) parts.push(`🌙 ${objective.reward.moonShards}`);
  const essence = objective.reward.essence;
  if (essence) {
    const glyphs: Record<ElementId, string> = { fire: '🔥', earth: '🌿', air: '💨', water: '🌊' };
    for (const [el, amount] of Object.entries(essence) as Array<[ElementId, number]>) {
      if (amount) parts.push(`${glyphs[el]} ${amount}`);
    }
  }
  void locale;
  return parts.join(' · ');
}
