import { ZODIAC_BY_ID } from '../data/zodiacs';
import type { LocalizedText, PlacedCard, RunState, SpreadDef } from './types';
import { drawCards } from './runManager';

export interface PlacementResult {
  run: RunState;
  /** Short toast describing the Placement Spark, if any. */
  effect: LocalizedText | null;
}

function localized(en: string, vi: string): LocalizedText {
  return { en, vi };
}

/** Sealed nodes that are still locked (not unsealed and not occupied). */
function lockedSealedNodes(run: RunState, spread: SpreadDef): number[] {
  const placedNodes = new Set(run.placed.map((p) => p.nodeId));
  return spread.nodes
    .filter((n) => n.sealed && !run.unsealedNodes.includes(n.id) && !placedNodes.has(n.id))
    .map((n) => n.id);
}

function unsealOne(run: RunState, spread: SpreadDef, preferAdjacent: boolean, anchorNodeId?: number): number | null {
  const locked = lockedSealedNodes(run, spread);
  if (locked.length === 0) return null;
  const placedNodes = new Set(run.placed.map((p) => p.nodeId));
  const adjacent = locked.filter((id) =>
    spread.edges.some(([a, b]) =>
      anchorNodeId !== undefined
        ? (a === id && b === anchorNodeId) || (b === id && a === anchorNodeId)
        : (a === id && placedNodes.has(b)) || (b === id && placedNodes.has(a)),
    ),
  );
  return (preferAdjacent ? adjacent[0] : undefined) ?? locked[0] ?? null;
}

/**
 * Placement Spark: every card does something the moment it lands, so placement is a
 * decision with immediate feedback instead of waiting for Resolve.
 */
export function placeCard(run: RunState, handUid: string, nodeId: number, spread: SpreadDef): PlacementResult | null {
  const card = run.hand.find((c) => c.uid === handUid);
  if (!card) return null;
  if (run.placed.some((p) => p.nodeId === nodeId)) return null;
  const node = spread.nodes.find((n) => n.id === nodeId);
  if (!node) return null;

  const placedNodes = new Set(run.placed.map((p) => p.nodeId));
  const reachable = spread.edges.some(([a, b]) =>
    (a === nodeId && placedNodes.has(b)) || (b === nodeId && placedNodes.has(a)),
  );
  if (node.sealed && !run.unsealedNodes.includes(nodeId) && !reachable) return null;

  const alreadySparked = run.sparkedUids.includes(card.uid);
  let next: RunState = {
    ...run,
    hand: run.hand.filter((c) => c.uid !== handUid),
    placed: [...run.placed, { nodeId, card } satisfies PlacedCard],
    // A Reversed card on the table is a Void Mark.
    voidMarks: run.voidMarks + (card.face === 'reversed' ? 1 : 0),
    sparkedUids: alreadySparked ? run.sparkedUids : [...run.sparkedUids, card.uid],
  };

  if (alreadySparked) {
    return { run: next, effect: null };
  }

  const draw = (n: number) => {
    next = drawCards(next, n);
  };

  let effect: LocalizedText | null = null;

  if (card.kind === 'zodiac' && card.zodiacId) {
    const zodiac = ZODIAC_BY_ID[card.zodiacId];
    switch (card.zodiacId) {
      case 'aries':
        next = { ...next, tierScore: next.tierScore + 30, totalScore: next.totalScore + 30, placementScore: next.placementScore + 30 };
        effect = localized('Aries spark: +30 Starlight', 'Bạch Dương: +30 Ánh Sao');
        break;
      case 'taurus':
        next = { ...next, freeRerolls: next.freeRerolls + 1 };
        effect = localized('Taurus spark: +1 free Reroll', 'Kim Ngưu: +1 Reroll miễn phí');
        break;
      case 'gemini':
        draw(1);
        effect = localized('Gemini spark: draw 1', 'Song Tử: rút 1 lá');
        break;
      case 'cancer':
        draw(1);
        next = { ...next, voidMarks: Math.max(0, next.voidMarks - 1) };
        effect = localized('Cancer spark: draw 1, cleanse 1 Void Mark', 'Cự Giải: rút 1 lá, hoá 1 dấu Void');
        break;
      case 'leo':
        next = { ...next, tierScore: next.tierScore + 40, totalScore: next.totalScore + 40, placementScore: next.placementScore + 40 };
        effect = localized('Leo spark: +40 Starlight', 'Sư Tử: +40 Ánh Sao');
        break;
      case 'virgo': {
        const opened = unsealOne(next, spread, true, nodeId);
        if (opened !== null) {
          next = { ...next, unsealedNodes: [...next.unsealedNodes, opened] };
          effect = localized('Virgo spark: unseals a neighbouring node', 'Xử Nữ: mở ô Phong Ấn kề bên');
        } else {
          draw(1);
          effect = localized('Virgo spark: draw 1', 'Xử Nữ: rút 1 lá');
        }
        break;
      }
      case 'libra': {
        const flipped = next.placed.find((p) => p.card.face === 'reversed' && p.card.uid !== next.hazardLockedUid);
        if (flipped) {
          next = {
            ...next,
            placed: next.placed.map((p) =>
              p.nodeId === flipped.nodeId ? { ...p, card: { ...p.card, face: 'upright' as const } } : p,
            ),
            voidMarks: Math.max(0, next.voidMarks - 1),
          };
          effect = localized('Libra spark: balances a Reversed card upright', 'Thiên Bình: cân 1 lá Ngược về Xuôi');
        } else {
          draw(1);
          effect = localized('Libra spark: draw 1', 'Thiên Bình: rút 1 lá');
        }
        break;
      }
      case 'scorpius':
        next = { ...next, goalDebuff: next.goalDebuff + 1 };
        effect = localized('Scorpius spark: tier goal -10%', 'Bọ Cạp: đích tầng -10%');
        break;
      case 'sagittarius': {
        const opened = unsealOne(next, spread, false);
        if (opened !== null) {
          next = { ...next, unsealedNodes: [...next.unsealedNodes, opened] };
          effect = localized('Sagittarius spark: unseals a node', 'Nhân Mã: mở 1 ô Phong Ấn');
        } else {
          draw(1);
          effect = localized('Sagittarius spark: draw 1', 'Nhân Mã: rút 1 lá');
        }
        break;
      }
      case 'capricorn':
        next = { ...next, echoTurns: next.echoTurns + 1 };
        effect = localized('Capricorn spark: +1 Echo placement', 'Ma Kết: +1 lượt đặt Echo');
        break;
      case 'aquarius':
        draw(2);
        effect = localized('Aquarius spark: draw 2', 'Bảo Bình: rút 2 lá');
        break;
      case 'pisces': {
        const flippable = next.hand.filter((c) => c.uid !== next.hazardLockedUid);
        if (flippable.length > 0) {
          const target = flippable[Math.floor(Math.random() * flippable.length)];
          next = {
            ...next,
            hand: next.hand.map((c) =>
              c.uid === target.uid
                ? { ...c, face: c.face === 'upright' ? ('reversed' as const) : ('upright' as const) }
                : c,
            ),
          };
          effect = localized('Pisces spark: flips a card in hand', 'Song Ngư: đảo 1 lá trên tay');
        } else {
          draw(1);
          effect = localized('Pisces spark: draw 1', 'Song Ngư: rút 1 lá');
        }
        break;
      }
      default:
        effect = localized(`${zodiac?.nameEn ?? 'Sign'} awakens`, `${zodiac?.nameVi ?? 'Cung'} thức tỉnh`);
        break;
    }
  } else if (card.kind === 'major') {
    draw(2);
    next = { ...next, tierScore: next.tierScore + 40, totalScore: next.totalScore + 40, placementScore: next.placementScore + 40 };
    effect = localized('Major Arcana: draw 2, +40 Starlight', 'Major Arcana: rút 2 lá, +40 Ánh Sao');
  } else {
    const opened = unsealOne(next, spread, true, nodeId);
    if (opened !== null) {
      next = { ...next, unsealedNodes: [...next.unsealedNodes, opened] };
      effect = localized('Astral Omen: unseals a node', 'Thiên Tượng: mở 1 ô Phong Ấn');
    } else {
      draw(1);
      effect = localized('Astral Omen: draw 1', 'Thiên Tượng: rút 1 lá');
    }
  }

  return { run: next, effect };
}

/** Take a placed card back off the board (undo a mis-click) and return it to hand. */
export function removePlaced(run: RunState, nodeId: number): RunState | null {
  const target = run.placed.find((p) => p.nodeId === nodeId);
  if (!target) return null;
  return {
    ...run,
    placed: run.placed.filter((p) => p.nodeId !== nodeId),
    hand: [...run.hand, target.card],
    voidMarks: Math.max(0, run.voidMarks - (target.card.face === 'reversed' ? 1 : 0)),
  };
}

/** Flip a card already on the table, keeping the Void Meter in sync. */
export function flipPlaced(run: RunState, nodeId: number): RunState {
  const current = run.placed.find((p) => p.nodeId === nodeId);
  if (!current) return run;
  if (run.hazardLockedUid && current.card.uid === run.hazardLockedUid && current.card.face === 'reversed') {
    return run;
  }
  const nextFace = current.card.face === 'upright' ? ('reversed' as const) : ('upright' as const);
  return {
    ...run,
    placed: run.placed.map((p) =>
      p.nodeId === nodeId ? { ...p, card: { ...p.card, face: nextFace } } : p,
    ),
    voidMarks: Math.max(0, run.voidMarks + (current.card.face === 'upright' ? 1 : -1)),
  };
}
