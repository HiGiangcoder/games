import { ZODIAC_BY_ID, ZODIACS, ELEMENT_META } from '../data/zodiacs';
import { RELIC_BY_ID, MAJOR_BY_ID } from '../data/majorArcana';
import { evaluateObjective } from './objectives';
import type {
  AspectHit,
  BossDef,
  CardValue,
  ElementId,
  HandCard,
  PlacedCard,
  ResolveBreakdown,
  SpreadDef,
  TierObjective,
} from './types';

export interface ResolveContext {
  spread: SpreadDef;
  placed: PlacedCard[];
  relics: string[];
  boss: BossDef | null;
  roundIndex: number;
  roundsSurvived: number;
  seasonElement: ElementId | null;
  moonPhaseBonus: boolean;
  dailyBlessingElement: ElementId | null;
  zodiacTiers: Record<string, number>;
  /** Void Marks from Reversed cards — drives Radiant Purity / Void Backlash. */
  voidMarks: number;
  objective: TierObjective | null;
}

function zodiacOf(card: HandCard) {
  return card.zodiacId ? ZODIAC_BY_ID[card.zodiacId] : undefined;
}

function effectiveElement(card: HandCard, placed: PlacedCard[]): ElementId | null {
  const zodiac = zodiacOf(card);
  if (!zodiac) return null;
  if (card.zodiacId === 'pisces' && card.face === 'reversed') return null; // wildcard resolved later
  void placed;
  return zodiac.element;
}

function isAdjacentZodiac(a: string, b: string): boolean {
  const za = ZODIAC_BY_ID[a];
  const zb = ZODIAC_BY_ID[b];
  if (!za || !zb) return false;
  const diff = Math.abs(za.order - zb.order);
  return diff === 1 || diff === 11;
}

function areOpposite(a: string, b: string): boolean {
  const za = ZODIAC_BY_ID[a];
  const zb = ZODIAC_BY_ID[b];
  if (!za || !zb) return false;
  return Math.abs(za.order - zb.order) === 6;
}

function edgeSet(spread: SpreadDef): Set<string> {
  const set = new Set<string>();
  for (const [a, b] of spread.edges) {
    set.add(`${a}-${b}`);
    set.add(`${b}-${a}`);
  }
  return set;
}

export function resolveSpread(ctx: ResolveContext): ResolveBreakdown {
  const { spread, placed, relics, boss } = ctx;
  const edges = edgeSet(spread);
  const byNode = new Map<number, PlacedCard>(placed.map((p) => [p.nodeId, p]));
  const lines: ResolveBreakdown['lines'] = [];
  const aspects: AspectHit[] = [];

  const hasRelic = (id: string) => relics.includes(id);
  const bossNullified = hasRelic('void-cradle') && boss ? (boss.scoreMultiplier - 1) / 2 + 1 : boss?.scoreMultiplier ?? 1;

  // --- Pisces reversed wildcard: choose element that completes a trine/grand cross if possible.
  let wildcardElement: ElementId | null = null;
  const present = new Set<ElementId>();
  const counts = new Map<ElementId, number>();
  for (const p of placed) {
    const el = effectiveElement(p.card, placed);
    if (el) {
      present.add(el);
      counts.set(el, (counts.get(el) ?? 0) + 1);
    }
  }
  const piscesReversed = placed.some((p) => p.card.zodiacId === 'pisces' && p.card.face === 'reversed');
  if (piscesReversed) {
    const elements: ElementId[] = ['fire', 'earth', 'air', 'water'];
    let best: ElementId | null = null;
    let bestScore = -1;
    for (const el of elements) {
      const c = (counts.get(el) ?? 0) + 1;
      let score = c >= 3 ? 10 : 0;
      if (present.size + (counts.has(el) ? 0 : 1) === 4) score += 8;
      score += c;
      if (score > bestScore) {
        bestScore = score;
        best = el;
      }
    }
    wildcardElement = best;
  }

  const elementOf = (card: HandCard): ElementId | null => {
    if (card.zodiacId === 'pisces' && card.face === 'reversed') return wildcardElement;
    return effectiveElement(card, placed);
  };

  // Leo/Aquarius global link helpers
  const leoNode = placed.find((p) => p.card.zodiacId === 'leo')?.nodeId ?? null;
  const aquariusNode = placed.find((p) => p.card.zodiacId === 'aquarius' && p.card.face === 'upright')?.nodeId ?? null;
  const isLinked = (a: number, b: number): boolean => {
    if (edges.has(`${a}-${b}`)) return true;
    if (aquariusNode !== null && a !== b) {
      const ca = byNode.get(a)?.card;
      const cb = byNode.get(b)?.card;
      if (a === aquariusNode && cb && elementOf(cb) === 'air') return true;
      if (b === aquariusNode && ca && elementOf(ca) === 'air') return true;
    }
    return false;
  };

  let baseSum = 0;
  let bonusSum = 0;
  const perCardBonus = new Map<number, number>();
  const perCardValues: CardValue[] = [];

  const addLine = (en: string, vi: string, value: number) => {
    if (value !== 0) lines.push({ label: { en, vi }, value });
  };
  /** Multiplier lines carry no additive value but must still be shown. */
  const addFactorLine = (en: string, vi: string) => {
    lines.push({ label: { en, vi }, value: 0 });
  };

  // Left-to-right order of the spread: used to schedule aspect VFX in the cascade
  // so a combo fires the moment the card that completes it lights up.
  const nodeX = (id: number) => spread.nodes.find((n) => n.id === id)?.x ?? 0;
  const order = [...placed].sort((a, b) => nodeX(a.nodeId) - nodeX(b.nodeId) || a.nodeId - b.nodeId);
  const rank = new Map<number, number>();
  order.forEach((p, i) => rank.set(p.nodeId, i));
  const lastRank = (nodes: readonly number[]) =>
    nodes.reduce((m, n) => Math.max(m, rank.get(n) ?? 0), 0);

  // --- Aries pioneer momentum uses true chronological placement order.
  const firstPlaced = placed[0];
  const placementIndexByNode = new Map<number, number>();
  placed.forEach((p, idx) => placementIndexByNode.set(p.nodeId, idx));

  for (const placedCard of placed) {
    const { card, nodeId } = placedCard;
    const zodiac = zodiacOf(card);
    const node = spread.nodes.find((n) => n.id === nodeId);
    let score = 0;

    if (zodiac) {
      score += zodiac.baseStarlight;
      const tier = ctx.zodiacTiers[zodiac.id] ?? 0;
      if (tier >= 2) score += Math.round(zodiac.baseStarlight * 0.25);
      if (tier >= 5) score += 40;
      if (ctx.seasonElement === zodiac.element) score += Math.round(zodiac.baseStarlight * 0.25);

      // Covenant node +50%
      if (node?.covenant && elementOf(card) === node.covenant) {
        score += Math.round(zodiac.baseStarlight * 0.5);
      }
      // Prism centre doubles leyline-ish bonus approximated as +50% of card
      if (node?.prism) score += Math.round(zodiac.baseStarlight * 0.5);
      // Eclipse node strengthens reversed
      if (node?.eclipse && card.face === 'reversed') score += 90;

      if (ctx.dailyBlessingElement && elementOf(card) === ctx.dailyBlessingElement) {
        score += Math.round(zodiac.baseStarlight * 0.3);
      }

      // Per-zodiac face effects (simplified but faithful to GDD table)
      let bonus = 0;
      const linkedNeighbours = placed.filter((p) => p.nodeId !== nodeId && isLinked(nodeId, p.nodeId));

      switch (zodiac.id) {
        case 'aries': {
          if (firstPlaced && firstPlaced.nodeId === nodeId) {
            bonus += card.face === 'upright' ? 120 : Math.round(zodiac.baseStarlight * 1.2);
          }
          if (card.face === 'upright') {
            const myIdx = placementIndexByNode.get(nodeId) ?? 0;
            const laterFire = placed.filter(
              (p, idx) => idx > myIdx && elementOf(p.card) === 'fire',
            ).length;
            bonus += laterFire * 22;
          }
          break;
        }
        case 'taurus': {
          if (card.face === 'upright') bonus += 80 * Math.max(0, ctx.roundsSurvived);
          else {
            const neighbourBase = linkedNeighbours.reduce((sum, p) => sum + (zodiacOf(p.card)?.baseStarlight ?? 60), 0);
            bonus += Math.round(neighbourBase * 0.25);
          }
          break;
        }
        case 'gemini': {
          if (card.face === 'upright') {
            const myX = nodeX(nodeId);
            const left = [...placed]
              .filter((p) => p.nodeId !== nodeId && nodeX(p.nodeId) < myX)
              .sort((x, y) => nodeX(y.nodeId) - nodeX(x.nodeId))[0];
            if (left) bonus += Math.round((zodiacOf(left.card)?.baseStarlight ?? 0) * 0.4);
          } else {
            bonus += 60;
          }
          break;
        }
        case 'cancer': {
          if (card.face === 'upright') {
            const uprightCount = placed.filter((p) => p.card.face === 'upright').length;
            bonus += uprightCount * 50;
          } else {
            bonus += 50;
          }
          break;
        }
        case 'leo': {
          if (card.face === 'upright') {
            const linkedCount = linkedNeighbours.length;
            const centreBonus = Boolean(node?.prism || node?.label.en === 'Core' || node?.label.en === 'Heart');
            bonus += linkedCount * 45 * (centreBonus ? 2 : 1);
          } else {
            const nonFireBase = placed
              .filter((p) => elementOf(p.card) !== 'fire')
              .reduce((sum, p) => sum + (zodiacOf(p.card)?.baseStarlight ?? 0), 0);
            bonus += Math.round(nonFireBase * 0.4);
          }
          break;
        }
        case 'virgo': {
          if (card.face === 'upright') bonus += linkedNeighbours.length * 60;
          else {
            const hasAdjacentSameElement = placed.some((p) => {
              if (p.nodeId === nodeId) return false;
              return isLinked(nodeId, p.nodeId) && elementOf(p.card) === elementOf(placedCard.card);
            });
            if (!hasAdjacentSameElement) bonus += 110;
          }
          break;
        }
        case 'libra': {
          if (card.face === 'upright') {
            const linkedScores = linkedNeighbours.map((p) => zodiacOf(p.card)?.baseStarlight ?? 0);
            if (linkedScores.length > 0) bonus += Math.max(0, (Math.max(...linkedScores) - zodiac.baseStarlight)) ;
          }
          break;
        }
        case 'scorpius': {
          if (card.face === 'reversed') {
            const curses = (boss ? 1 : 0) + spread.nodes.filter((n) => n.sealed && byNode.get(n.id)?.card.face === 'reversed').length;
            bonus += curses * 80;
          }
          break;
        }
        case 'sagittarius': {
          if (card.face === 'reversed') bonus += 270;
          else bonus += 60;
          break;
        }
        case 'capricorn': {
          if (card.face === 'upright') {
            const mult = hasRelic('solar-hourglass') ? 2 : 1;
            bonus += 45 * Math.max(0, ctx.roundsSurvived) * mult;
          }
          break;
        }
        case 'aquarius': {
          bonus += card.face === 'reversed' ? 90 : 40;
          break;
        }
        case 'pisces': {
          bonus += card.face === 'upright' ? 70 : 85;
          break;
        }
        default:
          break;
      }
      // The face effect is reported as synergy bonus (not folded into base), so the
      // GDD formula `(base + bonus) × aspect × relic × boss` counts it exactly once.
      perCardBonus.set(nodeId, bonus);
      void leoNode;
    } else if (card.kind === 'major' && card.majorId) {
      const major = MAJOR_BY_ID[card.majorId];
      score += major?.power ?? 100;
    } else {
      score += 40;
    }

    // Boss "lock" mechanic: an omen suppresses one face across the whole spread.
    if (boss && boss.lockFactor !== 'none') {
      const locked =
        (boss.lockFactor === 'reversed' && card.face === 'reversed') ||
        (boss.lockFactor === 'upright' && card.face === 'upright');
      if (locked) score = Math.round(score * 0.5);
    }

    perCardValues.push({ nodeId, uid: card.uid, base: score, bonus: perCardBonus.get(nodeId) ?? 0 });
    baseSum += score;
    bonusSum += perCardBonus.get(nodeId) ?? 0;
  }

  // Major arcana board-wide bonuses (record actual bonus > 0 per Major)
  const majorBonusLines: Array<{ en: string; vi: string; value: number }> = [];
  const majorBonusByNode = new Map<number, number>();
  const addMajorBonus = (nodeId: number, amount: number): number => {
    if (amount <= 0) return 0;
    bonusSum += amount;
    majorBonusByNode.set(nodeId, (majorBonusByNode.get(nodeId) ?? 0) + amount);
    return amount;
  };
  for (const p of placed) {
    if (p.card.kind !== 'major' || !p.card.majorId) continue;
    const id = p.card.majorId;
    let granted = 0;
    if (id === 'empress') granted += addMajorBonus(p.nodeId, placed.filter((x) => elementOf(x.card) === 'earth').length * 80);
    if (id === 'strength') granted += addMajorBonus(p.nodeId, placed.filter((x) => elementOf(x.card) === 'fire').length * 100);
    if (id === 'emperor') granted += addMajorBonus(p.nodeId, 120);
    if (id === 'hierophant') granted += addMajorBonus(p.nodeId, placed.filter((x) => x.card.face === 'reversed').length * 60);
    if (id === 'chariot') granted += addMajorBonus(p.nodeId, 140);
    if (id === 'fool') granted += addMajorBonus(p.nodeId, 90);
    if (granted > 0) {
      majorBonusLines.push({ en: MAJOR_BY_ID[id]?.nameEn ?? id, vi: MAJOR_BY_ID[id]?.nameVi ?? id, value: granted });
    }
  }
  for (const line of majorBonusLines) addLine(line.en, line.vi, line.value);
  // Attribute those bonuses to their card so the cascade's running total adds up.
  for (const cardValue of perCardValues) {
    const extra = majorBonusByNode.get(cardValue.nodeId);
    if (extra) cardValue.bonus += extra;
  }

  // --- Aspects ---
  let aspectMultiplierSum = 0;

  // Conjunction: linked pair same element or adjacent zodiac order (respects Aquarius Air links)
  let conjunctionCount = 0;
  let conjunctionRank = Number.MAX_SAFE_INTEGER;
  const conjunctionNodes: number[] = [];
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const pa = placed[i];
      const pb = placed[j];
      if (!pa.card.zodiacId || !pb.card.zodiacId) continue;
      if (!isLinked(pa.nodeId, pb.nodeId)) continue;
      const sameElement = elementOf(pa.card) !== null && elementOf(pa.card) === elementOf(pb.card);
      const adjacent = isAdjacentZodiac(pa.card.zodiacId, pb.card.zodiacId);
      if (sameElement || adjacent) {
        conjunctionCount++;
        conjunctionNodes.push(pa.nodeId, pb.nodeId);
        conjunctionRank = Math.min(
          conjunctionRank,
          Math.max(rank.get(pa.nodeId) ?? 0, rank.get(pb.nodeId) ?? 0),
        );
      }
    }
  }
  if (conjunctionCount > 0) {
    const perRetrigger = (hasRelic('gilded-compass') ? 70 : 45) + (hasRelic('starweaver-gloves') ? 40 : 0);
    const retriggerBonus = conjunctionCount * perRetrigger;
    const conjunctionIncrement = 0.25 * Math.min(2, conjunctionCount);
    bonusSum += retriggerBonus;
    aspectMultiplierSum += conjunctionIncrement;
    aspects.push({
      id: 'conjunction',
      kind: 'conjunction',
      title: { en: 'Conjunction', vi: 'Hợp Tinh' },
      detail: { en: `${conjunctionCount} linked resonance pair(s) retrigger.`, vi: `${conjunctionCount} cặp cộng hưởng nối dây được kích hoạt lại.` },
      multiplier: 1 + conjunctionIncrement,
      increment: conjunctionIncrement,
      firstSatisfiedAt: conjunctionRank,
      nodes: conjunctionNodes,
      count: conjunctionCount,
      additiveBonus: retriggerBonus,
    });
    addLine('Conjunction retrigger', 'Hợp Tinh kích hoạt lại', retriggerBonus);
  }

  // Grand Trine: >=3 of same element
  let trineElement: ElementId | null = null;
  let trineMultiplier = 0;
  for (const el of ['fire', 'earth', 'air', 'water'] as ElementId[]) {
    const count = placed.filter((p) => elementOf(p.card) === el).length;
    if (count >= 3) {
      trineElement = el;
      trineMultiplier = 3.0;
      break;
    }
  }
  if (trineElement) {
    const trineNodes = placed.filter((p) => elementOf(p.card) === trineElement).map((p) => p.nodeId);
    const trineIncrement = trineMultiplier - 1;
    aspectMultiplierSum += trineIncrement;
    aspects.push({
      id: 'trine',
      kind: 'trine',
      title: { en: 'Grand Trine', vi: 'Tam Hợp' },
      detail: {
        en: `Three ${ELEMENT_META[trineElement].labelEn} signs resonate ×3.0.`,
        vi: `Ba cung ${ELEMENT_META[trineElement].labelVi} cộng hưởng ×3.0.`,
      },
      multiplier: trineMultiplier,
      increment: trineIncrement,
      firstSatisfiedAt: lastRank(trineNodes),
      nodes: trineNodes,
    });
    addFactorLine('Grand Trine ×3.0', 'Tam Hợp ×3.0');
  }

  // Perfect Eclipse: opposite pair on opposite nodes, one upright + one reversed
  let eclipseHit = false;
  for (const [a, b] of spread.oppositePairs) {
    const pa = byNode.get(a);
    const pb = byNode.get(b);
    if (!pa || !pb || !pa.card.zodiacId || !pb.card.zodiacId) continue;
    if (!areOpposite(pa.card.zodiacId, pb.card.zodiacId)) continue;
    if (pa.card.face === pb.card.face) continue;
    eclipseHit = true;
    aspects.push({
      id: 'eclipse-perfect',
      kind: 'eclipse',
      title: { en: 'Perfect Eclipse', vi: 'Nguyệt Thực Đối Xung' },
      detail: { en: 'Opposite signs, one upright and one reversed, eclipse ×4.0.', vi: 'Hai cung đối xứng, một Xuôi một Ngược tạo Nguyệt Thực ×4.0.' },
      multiplier: 4.0,
      increment: 3.0,
      firstSatisfiedAt: lastRank([a, b]),
      nodes: [a, b],
    });
    break;
  }
  if (eclipseHit) {
    aspectMultiplierSum += 3.0;
    addFactorLine('Perfect Eclipse ×4.0', 'Nguyệt Thực Đối Xung ×4.0');
  }

  // Libra reversed broken scale
  const libraReversed = placed.some((p) => p.card.zodiacId === 'libra' && p.card.face === 'reversed');
  const uprightCount = placed.filter((p) => p.card.face === 'upright').length;
  const reversedCount = placed.filter((p) => p.card.face === 'reversed').length;
  if (libraReversed && uprightCount === reversedCount && placed.length >= 4) {
    const scaleNodes = placed.filter((p) => p.card.zodiacId === 'libra').map((p) => p.nodeId);
    aspectMultiplierSum += 1.5;
    aspects.push({
      id: 'broken-scale',
      kind: 'eclipse',
      title: { en: 'Broken Scale', vi: 'Phá Vỡ Cán Cân' },
      detail: { en: 'Upright and reversed are perfectly balanced ×2.5.', vi: 'Xuôi và Ngược cân bằng tuyệt đối ×2.5.' },
      multiplier: 2.5,
      increment: 1.5,
      firstSatisfiedAt: Math.max(lastRank(scaleNodes), placed.length - 1),
      nodes: scaleNodes,
    });
  }

  // Modality Triad: linked triple with all 3 modalities (approx: any 3 placed covering all modalities)
  const modalities = new Set(placed.map((p) => (p.card.zodiacId ? ZODIAC_BY_ID[p.card.zodiacId]?.modality : null)).filter(Boolean));
  let triadHit = false;
  if (modalities.size === 3 && placed.length >= 3) {
    // require at least one linked chain of 3: check path existence roughly via edges among placed
    for (const p of placed) {
      const neighbours = placed.filter((other) => other.nodeId !== p.nodeId && isLinked(p.nodeId, other.nodeId));
      if (neighbours.length >= 2) {
        const mods = new Set([p, ...neighbours].map((x) => ZODIAC_BY_ID[x.card.zodiacId ?? '']?.modality).filter(Boolean));
        if (mods.size === 3) {
          triadHit = true;
          const triadNodes = [p.nodeId, ...neighbours.map((n) => n.nodeId)];
          aspects.push({
            id: 'triad',
            kind: 'triad',
            title: { en: 'Modality Triad', vi: 'Tam Giác Khởi–Cố–Biến' },
            detail: { en: 'Cardinal + Fixed + Mutable linked: gain an Echo placement.', vi: 'Khởi + Cố + Biến nối nhau: nhận thêm 1 lượt đặt Echo.' },
            multiplier: 1.35,
            increment: 0.35,
            firstSatisfiedAt: lastRank(triadNodes),
            nodes: triadNodes,
          });
          break;
        }
      }
    }
  }
  if (triadHit) aspectMultiplierSum += 0.35;

  // Grand Cross: all 4 elements present
  const grandCross = present.size === 4 || (present.size === 3 && wildcardElement !== null && !present.has(wildcardElement));
  if (grandCross) {
    aspectMultiplierSum += 1.5;
    // Fire the moment the fourth distinct element lands (left-to-right).
    const seen = new Set<ElementId>();
    let crossRank = -1;
    order.forEach((p, i) => {
      const el = elementOf(p.card);
      if (el) seen.add(el);
      if (crossRank === -1 && seen.size >= 4) crossRank = i;
    });
    if (crossRank === -1) crossRank = Math.max(0, order.length - 1);
    aspects.push({
      id: 'grand-cross',
      kind: 'grandCross',
      title: { en: 'Grand Cross', vi: 'Đại Thập Tự' },
      detail: { en: 'All four elements resonate ×2.5 and curses are cleansed.', vi: 'Đủ 4 nguyên tố cộng hưởng ×2.5 và hoá giải lời nguyền.' },
      multiplier: 2.5,
      increment: 1.5,
      firstSatisfiedAt: crossRank,
      nodes: placed.map((p) => p.nodeId),
    });
  }

  // Scorpius upright reduces the tier goal in effectiveTierGoal (no double-dip bonus here).
  // Relics product
  let relicMultiplier = 1;
  for (const relicId of relics) {
    const relic = RELIC_BY_ID[relicId];
    if (relic) relicMultiplier *= relic.multiplier;
  }

  // Void economy: 0 Reversed cards rewards pure alignment, 3+ punishes the gamble.
  const voidMarks = ctx.voidMarks;
  const voidFactor = voidMarks === 0 ? 1.1 : voidMarks >= 3 ? 0.85 : 1;

  const bossMultiplier = (boss ? bossNullified : 1) * voidFactor;
  const aspectFactor = 1 + aspectMultiplierSum;
  const total = Math.max(0, Math.round((baseSum + bonusSum) * aspectFactor * relicMultiplier * bossMultiplier));

  addLine('Base Starlight', 'Ánh Sao gốc', baseSum);
  if (bonusSum !== 0) addLine('Synergy bonus', 'Bonus cộng hưởng', bonusSum);
  if (aspectFactor !== 1) addFactorLine(`Aspects ×${aspectFactor.toFixed(2)}`, `Góc chiếu ×${aspectFactor.toFixed(2)}`);
  if (relicMultiplier !== 1) addFactorLine(`Relics ×${relicMultiplier.toFixed(2)}`, `Thánh Vật ×${relicMultiplier.toFixed(2)}`);
  if (boss && bossNullified !== 1) addFactorLine(`Boss ×${bossNullified.toFixed(2)}`, `Boss ×${bossNullified.toFixed(2)}`);
  if (voidFactor !== 1) {
    addFactorLine(
      voidFactor > 1 ? 'Radiant Purity ×1.10' : 'Void Backlash ×0.85',
      voidFactor > 1 ? 'Tịnh Quang ×1.10' : 'Thiêu Đốt Hư Không ×0.85',
    );
  }

  const objectiveDone = evaluateObjective(ctx.objective, aspects, total);

  const essenceEarned: Partial<Record<ElementId, number>> = {};
  for (const p of placed) {
    const el = elementOf(p.card);
    if (el) essenceEarned[el] = (essenceEarned[el] ?? 0) + 1;
  }
  if (trineElement) essenceEarned[trineElement] = (essenceEarned[trineElement] ?? 0) + 2;
  if (ctx.seasonElement && essenceEarned[ctx.seasonElement]) {
    essenceEarned[ctx.seasonElement] = Math.ceil((essenceEarned[ctx.seasonElement] ?? 0) * 1.25);
  }

  let moonShardsEarned = 0;
  if (eclipseHit) moonShardsEarned += hasRelic('lunar-lens') ? 3 : 1;
  if (ctx.moonPhaseBonus && (trineElement || eclipseHit)) moonShardsEarned += 1;

  return {
    baseSum,
    bonusSum,
    aspectMultiplier: aspectFactor,
    relicMultiplier,
    bossMultiplier,
    total,
    aspects,
    perCard: perCardValues,
    lines,
    moonShardsEarned,
    essenceEarned,
    stardustEarned: Math.max(1, Math.round(total / 25)),
    objective: ctx.objective,
    objectiveDone,
  };
}

export function previewAspects(ctx: ResolveContext): AspectHit[] {
  return resolveSpread(ctx).aspects;
}

export function zodiacOrderIndex(id: string): number {
  return ZODIACS.findIndex((z) => z.id === id);
}
