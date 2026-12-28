import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ELEMENT_META, ZODIAC_BY_ID } from '../data/zodiacs';
import { MAJOR_BY_ID, OMEN_BY_ID, RELIC_BY_ID } from '../data/majorArcana';
import type { HandCard, Locale, LocalizedText, PlacedCard, ResolveBreakdown, RunState, SanctuaryState, SpreadDef } from '../engine/types';
import { previewAspects } from '../engine/resolver';
import { effectiveTierGoal, flipHandCard } from '../engine/runManager';
import { placeCard } from '../engine/placement';
import type { CascadeStep } from '../engine/cascade';
import {
  MAJOR_LORE_BY_ID,
  OMEN_LORE_BY_ID,
  ZODIAC_LORE_BY_ID,
  isMajorLoreUnlocked,
  isOmenLoreUnlocked,
  isZodiacLoreUnlocked,
} from '../data/lore';
import { t, ui } from '../i18n';
import { TarotCard } from './TarotCard';
import { ConstellationVfxCanvas } from '../renderer/ConstellationVfxCanvas';
import { ConstellationHoverFx, type HoverAnchor } from '../renderer/ConstellationHoverFx';
import { astralSfx } from '../renderer/soundEngine';

interface TarotTableViewProps {
  run: RunState;
  sanctuary: SanctuaryState;
  locale: Locale;
  spread: SpreadDef;
  bossName: string | null;
  bossDescription: string | null;
  resolving: boolean;
  breakdown: ResolveBreakdown | null;
  cascadeSteps: CascadeStep[];
  cascadeIndex: number;
  spark: LocalizedText | null;
  draftChoices: Array<{ kind: 'major' | 'omen' | 'relic'; id: string }> | null;
  finished: { won: boolean; score: number } | null;
  onSpark?: (text: LocalizedText) => void;
  onDraftPick: (choice: { kind: 'major' | 'omen' | 'relic'; id: string }) => void;
  onBackToSanctuary: () => void;
  onNewRun: () => void;
  onOpenHelp: () => void;
  onSkip: () => void;
  onReroll: () => void;
  rerollCost: number;
  canReroll: boolean;
  onRunChange: (run: RunState) => void;
  onResolve: () => void;
  onFlipPlaced: (nodeId: number) => void;
  /** Take a card back off the board when it was placed by mistake. */
  onRemovePlaced: (nodeId: number) => void;
  onSelectedUidChange?: (uid: string | null) => void;
}

/** Smoothly counts toward a target so the score ticks instead of jumping. */
function useAnimatedNumber(target: number, speed = 14): number {
  const [display, setDisplay] = useState(target);
  const displayRef = useRef(target);

  useEffect(() => {
    if (displayRef.current === target) return;
    let raf = 0;
    const tick = () => {
      const current = displayRef.current;
      const diff = target - current;
      if (Math.abs(diff) < 1) {
        displayRef.current = target;
        setDisplay(target);
        return;
      }
      const next = current + diff / speed;
      displayRef.current = next;
      setDisplay(next);
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [target, speed]);

  return Math.round(display);
}

export function TarotTableView({
  run,
  sanctuary,
  locale,
  spread,
  bossName,
  bossDescription,
  resolving,
  breakdown,
  cascadeSteps,
  cascadeIndex,
  spark,
  draftChoices,
  finished,
  onSpark,
  onDraftPick,
  onBackToSanctuary,
  onNewRun,
  onOpenHelp,
  onSkip,
  onReroll,
  rerollCost,
  canReroll,
  onRunChange,
  onResolve,
  onFlipPlaced,
  onRemovePlaced,
  onSelectedUidChange,
}: TarotTableViewProps) {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const tableRef = useRef<HTMLDivElement | null>(null);
  const placeFxTimerRef = useRef<number | null>(null);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);

  useEffect(() => {
    onSelectedUidChange?.(selectedUid);
  }, [onSelectedUidChange, selectedUid]);

  useEffect(() => () => {
    if (placeFxTimerRef.current !== null) window.clearTimeout(placeFxTimerRef.current);
  }, []);
  const [dragUid, setDragUid] = useState<string | null>(null);
  const [hoverAnchor, setHoverAnchor] = useState<HoverAnchor | null>(null);
  const [hoverNode, setHoverNode] = useState<number | null>(null);
  const [boardSize, setBoardSize] = useState({ w: 640, h: 380 });
  // Side rails only fit on wide screens; narrow ones keep the bottom strip.
  const [isNarrow, setIsNarrow] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches,
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const onChange = () => setIsNarrow(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setBoardSize({ w: rect.width, h: rect.height });
    };
    update();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    observer?.observe(el);
    return () => observer?.disconnect();
  }, []);

  const nodesPx = useMemo(() => {
    const map = new Map<number, { x: number; y: number }>();
    // Squeeze the raw y-range into a band that always leaves room for the node art,
    // so nothing is clipped when the board gets short.
    const clampY = (y: number) => 0.27 + (y - 0.12) * (0.46 / 0.76);
    for (const node of spread.nodes) {
      map.set(node.id, { x: node.x * boardSize.w, y: clampY(node.y) * boardSize.h });
    }
    return map;
  }, [boardSize, spread.nodes]);

  const selectedCard = run.hand.find((c) => c.uid === selectedUid) ?? null;

  /** Lore lines only appear once the entry has been unlocked by progress. */
  const loreFor = useCallback(
    (card: HandCard): LocalizedText | null => {
      if (card.zodiacId) {
        if (!isZodiacLoreUnlocked(sanctuary, card.zodiacId)) return null;
        const lore = ZODIAC_LORE_BY_ID[card.zodiacId];
        if (!lore) return null;
        return card.face === 'upright' ? lore.flavorUpright : lore.flavorReversed;
      }
      if (card.majorId) {
        if (!isMajorLoreUnlocked(sanctuary, card.majorId)) return null;
        return MAJOR_LORE_BY_ID[card.majorId]?.flavor ?? null;
      }
      if (card.omenId) {
        if (!isOmenLoreUnlocked(sanctuary, card.omenId)) return null;
        return OMEN_LORE_BY_ID[card.omenId]?.flavor ?? null;
      }
      return null;
    },
    [sanctuary],
  );

  const previewBreakdown = useMemo(() => {
    if (!selectedCard || hoverNode === null) return null;
    if (run.placed.some((p) => p.nodeId === hoverNode)) return null;
    const trialPlaced: PlacedCard[] = [...run.placed, { nodeId: hoverNode, card: selectedCard }];
    return previewAspects({
      spread,
      placed: trialPlaced,
      relics: run.relics,
      boss: null,
      roundIndex: run.roundInTier,
      roundsSurvived: run.tier * 2,
      seasonElement: run.seasonElement,
      moonPhaseBonus: run.moonPhaseBonus,
      dailyBlessingElement: null,
      zodiacTiers: sanctuary.zodiacTiers,
      voidMarks: run.voidMarks,
      objective: run.objective,
    });
  }, [hoverNode, run, sanctuary.zodiacTiers, selectedCard, spread]);

  // Bloom the constellation effect around the slot a card just landed in — the
  // same bloom that follows the pointer over a hand card.
  const placeFx = useCallback((nodeId: number, card: HandCard) => {
    const trect = tableRef.current?.getBoundingClientRect();
    const brect = boardRef.current?.getBoundingClientRect();
    const point = nodesPx.get(nodeId);
    if (!trect || !brect || !point) return;
    const uid = `placed-${nodeId}`;
    setHoverAnchor({
      uid,
      x: point.x + (brect.left - trect.left),
      y: point.y + (brect.top - trect.top),
      card,
    });
    if (placeFxTimerRef.current !== null) window.clearTimeout(placeFxTimerRef.current);
    placeFxTimerRef.current = window.setTimeout(() => {
      placeFxTimerRef.current = null;
      setHoverAnchor((prev) => (prev?.uid === uid ? null : prev));
    }, 2400);
  }, [nodesPx]);

  const tryPlace = useCallback(
    (handUid: string, nodeId: number) => {
      if (resolving || draftChoices || finished) return;
      const result = placeCard(run, handUid, nodeId, spread);
      if (!result) {
        astralSfx.error();
        return;
      }
      astralSfx.place();
      setSelectedUid(null);
      onRunChange(result.run);
      const placedCard = run.hand.find((c) => c.uid === handUid);
      if (placedCard) placeFx(nodeId, placedCard);
      if (result.effect) onSpark?.(result.effect);
    },
    [draftChoices, finished, onRunChange, onSpark, placeFx, resolving, run, spread],
  );

  const handleFlipHand = useCallback(
    (card: HandCard) => {
      onRunChange(flipHandCard(run, card.uid));
    },
    [onRunChange, run],
  );

  const handleNodeClick = (nodeId: number) => {
    if (resolving || draftChoices || finished) return;
    const occupied = run.placed.find((p) => p.nodeId === nodeId);
    if (occupied) {
      onFlipPlaced(nodeId);
      astralSfx.flip(occupied.card.face === 'upright');
      return;
    }
    if (selectedUid) tryPlace(selectedUid, nodeId);
  };

  const handleDragStart = (card: HandCard) => {
    setDragUid(card.uid);
    setSelectedUid(card.uid);
  };

  const handleDropOnBoard = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (resolving || draftChoices || finished) return;
    const uid = dragUid ?? e.dataTransfer.getData('text/plain');
    if (!uid) return;
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    let nearest: { id: number; d: number } | null = null;
    for (const node of spread.nodes) {
      const point = nodesPx.get(node.id);
      if (!point) continue;
      const d = Math.hypot(point.x - px, point.y - py);
      if (!nearest || d < nearest.d) nearest = { id: node.id, d };
    }
    if (nearest && nearest.d < 110) tryPlace(uid, nearest.id);
    setDragUid(null);
  };

  const canResolve = run.placed.length > 0 && !resolving;
  const remainingTurns = Math.max(0, spread.turns + run.echoTurns - (run.roundInTier - 1));

  const currentStep = cascadeIndex >= 0 ? (cascadeSteps[cascadeIndex] ?? null) : null;
  const cascadeNodeId = currentStep?.kind === 'card' ? currentStep.nodeId : null;
  const aspectStep = currentStep?.kind === 'aspect' ? currentStep : null;
  const objectiveStep = currentStep?.kind === 'objective' ? currentStep : null;
  const cardStep = currentStep?.kind === 'card' ? currentStep : null;
  // During a cascade `run` still holds the pre-resolve score, so add the running
  // total; once it commits, `run.tierScore` already includes the resolve.
  const liveTierScore = resolving ? run.tierScore + (currentStep?.displayTotal ?? 0) : run.tierScore;
  const animatedScore = useAnimatedNumber(liveTierScore);

  const voidCount = run.voidMarks;
  const voidState = voidCount === 0 ? 'purity' : voidCount >= 3 ? 'backlash' : 'safe';
  const objective = run.objective;

  // All cards live in one rail on the left so the board keeps the full height.

  const renderHandCard = (card: HandCard, index: number, total: number) => {
    const mid = (total - 1) / 2;
    const rotate = (index - mid) * 1.5;
    const fanY = Math.abs(index - mid) * 1.5;
    // Stagger alternate cards sideways so the stack reads as "so le", not a flat pile.
    const fanX = index % 2 === 0 ? -7 : 7;
    return (
      <div
        key={card.uid}
        className="aa-hand-slot"
        style={
          {
            '--fan-rot': `${rotate}deg`,
            '--fan-y': `${fanY}px`,
            '--fan-x': `${fanX}px`,
            zIndex: index,
          } as React.CSSProperties
        }
        draggable={!resolving}
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', card.uid);
          handleDragStart(card);
        }}
        onDragEnd={() => setDragUid(null)}
        onPointerEnter={(e) => {
          if (resolving || draftChoices || finished) return;
          const rect = tableRef.current?.getBoundingClientRect();
          if (!rect) return;
          setHoverAnchor({ uid: card.uid, x: e.clientX - rect.left, y: e.clientY - rect.top, card });
          astralSfx.hoverCard();
        }}
        onPointerLeave={() => setHoverAnchor((prev) => (prev?.uid === card.uid ? null : prev))}
      >
        <TarotCard
          card={card}
          locale={locale}
          sanctuary={sanctuary}
          selected={selectedUid === card.uid}
          disabled={resolving}
          flavor={loreFor(card)}
          onSelect={(c) => setSelectedUid((prev) => (prev === c.uid ? null : c.uid))}
          onFlip={handleFlipHand}
          onDoubleTap={handleFlipHand}
        />
      </div>
    );
  };

  return (
    <div className={`aa-table ${isNarrow ? 'aa-table-narrow' : ''}`} ref={tableRef}>
      {!isNarrow && (
        <aside className="aa-hand aa-hand-rail" aria-label={ui(locale, 'hand')}>
          <div className="aa-hand-inner">
            {run.hand.map((c, i) => renderHandCard(c, i, run.hand.length))}
          </div>
        </aside>
      )}

      <div className="aa-table-main">
      <div className="aa-table-head">
        <span className="aa-table-head-title">
          {t(locale, spread.name)} <span className="aa-muted">· {t(locale, spread.subtitle)}</span>
        </span>
        <div className="aa-table-stats">
          <span>{ui(locale, 'goal')}: {animatedScore.toLocaleString()} / {effectiveTierGoal(run, spread).toLocaleString()} ✨</span>
          <span>{ui(locale, 'round')}: {Math.min(run.roundInTier, spread.turns + run.echoTurns)}/{spread.turns + run.echoTurns}</span>
          <span>{ui(locale, 'deck')}: {run.deck.length + run.discard.length}</span>
          <span
            className={`aa-void-chip aa-void-${voidState}`}
            title={
              voidState === 'purity'
                ? ui(locale, 'voidPurity')
                : voidState === 'backlash'
                  ? ui(locale, 'voidBacklash')
                  : ui(locale, 'voidSafe')
            }
          >
            ☾ {ui(locale, 'voidMeter')}: {voidCount}/3
            {voidState === 'purity' ? ' ✦' : voidState === 'backlash' ? ' ☄' : ''}
          </span>
        </div>
        <div className="aa-table-sub">
          {objective && (
            <span className={`aa-objective-line ${run.objectiveDone ? 'aa-objective-done' : ''}`}>
              ◈ {ui(locale, 'objective')}: {t(locale, objective.label)}
              {run.objectiveDone && ` ✓`}
            </span>
          )}
          {bossName && (
            <strong className="aa-boss-line" title={bossDescription ?? undefined}>
              ☄ {bossName}
            </strong>
          )}
          {run.blockedReversed && (
            <span className="aa-warn-line">
              ☿ {locale === 'vi' ? 'Sao Thủy Nghịch Hành: 1 lá khoá Ngược.' : 'Mercury Retrograde: 1 card locked Reversed.'}
            </span>
          )}
          {selectedCard && (
            <span className="aa-selected-note">
              {locale === 'vi' ? 'Đã chọn:' : 'Selected:'} <strong>{cardTitle(selectedCard, locale)}</strong>
            </span>
          )}
          {run.relics.length > 0 && (
            <span className="aa-relics-line">
              🏺 {run.relics
                .map((id) => {
                  const relic = RELIC_BY_ID[id];
                  return relic ? `${relic.glyph} ${locale === 'vi' ? relic.nameVi : relic.nameEn}` : id;
                })
                .join(' · ')}
            </span>
          )}
        </div>
      </div>

      {/* Two side rails hold the hand so the board keeps the full height. */}
      <div className="aa-play-body">
        <div
          ref={boardRef}
        className="aa-board"
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDropOnBoard}
        onClick={() => {
          if (resolving) onSkip();
        }}
      >
        <svg className="aa-leylines" viewBox={`0 0 ${boardSize.w} ${boardSize.h}`} preserveAspectRatio="none" aria-hidden="true">
          {spread.edges.map(([a, b], i) => {
            const pa = nodesPx.get(a);
            const pb = nodesPx.get(b);
            if (!pa || !pb) return null;
            const bothPlaced = run.placed.some((p) => p.nodeId === a) && run.placed.some((p) => p.nodeId === b);
            return (
              <line
                key={i}
                x1={pa.x}
                y1={pa.y}
                x2={pb.x}
                y2={pb.y}
                stroke={bothPlaced ? '#fcd34d' : 'rgba(125, 211, 252, 0.28)'}
                strokeWidth={bothPlaced ? 2.4 : 1.4}
                strokeDasharray={bothPlaced ? undefined : '5 5'}
              />
            );
          })}
        </svg>

        <ConstellationVfxCanvas
          spread={spread}
          placed={run.placed}
          steps={cascadeSteps}
          currentIndex={cascadeIndex}
          active={resolving}
          nodesPx={nodesPx}
        />

        {spread.nodes.map((node) => {
          const placed = run.placed.find((p) => p.nodeId === node.id);
          const point = nodesPx.get(node.id) ?? { x: node.x * boardSize.w, y: node.y * boardSize.h };
          const isHover = hoverNode === node.id;
          const nodeLabel = t(locale, node.label);
          const hasPlacedNeighbour = spread.edges.some(
            ([a, b]) =>
              (a === node.id && run.placed.some((p) => p.nodeId === b)) ||
              (b === node.id && run.placed.some((p) => p.nodeId === a)),
          );
          const isLocked = Boolean(node.sealed && !run.unsealedNodes.includes(node.id) && !hasPlacedNeighbour);
          const boardLocked = resolving || Boolean(draftChoices) || Boolean(finished);
          return (
            <div
              key={node.id}
              className={`aa-node ${placed ? 'aa-node-filled' : 'aa-node-empty'} ${isHover ? 'aa-node-hover' : ''} ${cascadeNodeId === node.id ? 'aa-node-cascade' : ''} ${node.covenant ? 'aa-node-covenant' : ''} ${node.eclipse ? 'aa-node-eclipse' : ''} ${node.prism ? 'aa-node-prism' : ''} ${isLocked ? 'aa-node-sealed' : ''}`}
              style={{ left: point.x, top: point.y }}
              onClick={(e) => {
                e.stopPropagation();
                handleNodeClick(node.id);
              }}
              onMouseEnter={() => setHoverNode(node.id)}
              onMouseLeave={() => setHoverNode(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (boardLocked) return;
                const uid = dragUid ?? e.dataTransfer.getData('text/plain');
                if (uid) tryPlace(uid, node.id);
                setDragUid(null);
              }}
              role="button"
              tabIndex={0}
              aria-label={`${nodeLabel}${placed ? '' : ' (empty)'}`}
              onKeyDown={(e) => {
                if (e.code === 'Enter') {
                  e.stopPropagation();
                  e.preventDefault();
                  handleNodeClick(node.id);
                }
              }}
            >
              {placed ? (
                <div className="aa-node-card">
                  <TarotCard
                    card={placed.card}
                    locale={locale}
                    sanctuary={sanctuary}
                    selected={false}
                    disabled={boardLocked}
                    compact
                    flavor={loreFor(placed.card)}
                    onFlip={() => onFlipPlaced(node.id)}
                    onDoubleTap={() => onFlipPlaced(node.id)}
                  />
                  {!boardLocked && (
                    <button
                      type="button"
                      className="aa-node-remove"
                      aria-label={locale === 'vi' ? 'Gỡ lá về tay' : 'Return card to hand'}
                      title={locale === 'vi' ? 'Gỡ lá về tay' : 'Return card to hand'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemovePlaced(node.id);
                        astralSfx.returnCard();
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      ✕
                    </button>
                  )}
                </div>
              ) : (
                <div className="aa-node-empty-inner">
                  <span className="aa-node-icon">
                    {node.covenant ? ELEMENT_META[node.covenant].glyph : node.eclipse ? '☾' : node.prism ? '◆' : isLocked ? '🔒' : '✦'}
                  </span>
                  <span className="aa-node-label">{nodeLabel}</span>
                  {node.covenant && <span className="aa-node-mod">{locale === 'vi' ? ELEMENT_META[node.covenant].labelVi : ELEMENT_META[node.covenant].labelEn} +50%</span>}
                  {isLocked && <span className="aa-node-mod">{locale === 'vi' ? 'Cần lá kề' : 'Needs neighbour'}</span>}
                </div>
              )}
            </div>
          );
        })}

        {previewBreakdown && previewBreakdown.length > 0 && (
          <div className="aa-preview-chip">
            {previewBreakdown.map((a) => t(locale, a.title)).join(' · ')} ✨
          </div>
        )}
      </div>

      </div>

      {isNarrow && (
        <div className="aa-hand" aria-label={ui(locale, 'hand')}>
          <div className="aa-hand-inner">
            {run.hand.map((c, i) => renderHandCard(c, i, run.hand.length))}
            {run.hand.length === 0 && <p className="aa-muted">{ui(locale, 'noCards')}</p>}
          </div>
        </div>
      )}

      {resolving && (
        <div
          className={`aa-cascade ${aspectStep ? 'aa-cascade-aspect' : objectiveStep ? 'aa-cascade-objective' : 'aa-cascade-card'}`}
          role="status"
        >
          {aspectStep ? (
            <>
              <strong>{t(locale, aspectStep.aspect.title)}</strong>
              <span>{t(locale, aspectStep.aspect.detail)}</span>
              <b>×{aspectStep.aspect.multiplier.toFixed(2)}</b>
            </>
          ) : objectiveStep ? (
            <>
              <strong>◈ {ui(locale, 'objectiveDone')}</strong>
              <span>{t(locale, objectiveStep.objective.label)}</span>
              <b>✓</b>
            </>
          ) : cardStep ? (
            <>
              <strong>
                {cardStep.zodiacId
                  ? locale === 'vi'
                    ? ZODIAC_BY_ID[cardStep.zodiacId]?.nameVi
                    : ZODIAC_BY_ID[cardStep.zodiacId]?.nameEn
                  : cardStep.majorId
                    ? locale === 'vi'
                      ? MAJOR_BY_ID[cardStep.majorId]?.nameVi ?? cardStep.majorId
                      : MAJOR_BY_ID[cardStep.majorId]?.nameEn ?? cardStep.majorId
                    : cardStep.omenId
                      ? locale === 'vi'
                        ? OMEN_BY_ID[cardStep.omenId]?.nameVi ?? cardStep.omenId
                        : OMEN_BY_ID[cardStep.omenId]?.nameEn ?? cardStep.omenId
                      : ''}
              </strong>
              <span>
                {cardStep.face === 'upright' ? '☀' : '☾'} {cardStep.base}
                {cardStep.bonus ? ` +${cardStep.bonus}` : ''}
              </span>
              <b>→ {cardStep.displayTotal.toLocaleString()} ✨</b>
            </>
          ) : (
            <span>{ui(locale, 'resolving')}…</span>
          )}
          <button type="button" className="aa-skip-btn" onClick={onSkip}>
            {ui(locale, 'skip')} ▸▸
          </button>
        </div>
      )}

      {!resolving && breakdown && (
        <div className="aa-breakdown" role="status">
          <strong>{breakdown.total.toLocaleString()} ✨</strong>
          {breakdown.lines.slice(0, 7).map((line, i) => (
            <span key={i}>{t(locale, line.label)}{line.value ? ` ${line.value > 0 ? '+' : ''}${line.value}` : ''}</span>
          ))}
        </div>
      )}

      {spark && (
        <div className="aa-spark-toast" role="status">
          ✦ {locale === 'vi' ? spark.vi : spark.en}
        </div>
      )}

      {/* Bottom slot: draft, end-of-run panel or the action bar — always on screen. */}
      {draftChoices ? (
        <div className="aa-bottom-slot" role="dialog" aria-label={ui(locale, 'chooseDraft')}>
          <div className="aa-draft-row">
            {draftChoices.map((choice) => {
              const label =
                choice.kind === 'major'
                  ? `${MAJOR_BY_ID[choice.id]?.glyph ?? '✦'} ${locale === 'vi' ? MAJOR_BY_ID[choice.id]?.nameVi : MAJOR_BY_ID[choice.id]?.nameEn}`
                  : choice.kind === 'omen'
                    ? `${OMEN_BY_ID[choice.id]?.glyph ?? '✦'} ${locale === 'vi' ? OMEN_BY_ID[choice.id]?.nameVi : OMEN_BY_ID[choice.id]?.nameEn}`
                    : `${RELIC_BY_ID[choice.id]?.glyph ?? '🏺'} ${locale === 'vi' ? RELIC_BY_ID[choice.id]?.nameVi : RELIC_BY_ID[choice.id]?.nameEn}`;
              const desc =
                choice.kind === 'major'
                  ? t(locale, MAJOR_BY_ID[choice.id]?.effect ?? { en: '', vi: '' })
                  : choice.kind === 'omen'
                    ? t(locale, OMEN_BY_ID[choice.id]?.effect ?? { en: '', vi: '' })
                    : t(locale, RELIC_BY_ID[choice.id]?.description ?? { en: '', vi: '' });
              return (
                <button
                  key={`${choice.kind}-${choice.id}`}
                  type="button"
                  className="aa-draft-choice"
                  onClick={() => onDraftPick(choice)}
                >
                  <strong>{label}</strong>
                  <span>{desc}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : finished ? (
        <div className="aa-bottom-slot aa-finished-row" role="status">
          <strong>
            {finished.won
              ? `${ui(locale, 'passed')} ✨ ${finished.score.toLocaleString()}`
              : `${ui(locale, 'failed')} ✨ ${finished.score.toLocaleString()}`}
          </strong>
          <span className="aa-muted">
            {locale === 'vi'
              ? 'Tinh hoa đã bay về Vòm Trời.'
              : 'Essence has flowed back to your Dome.'}
          </span>
          <button type="button" className="btn" onClick={onBackToSanctuary}>
            {ui(locale, 'backToSanctuary')}
          </button>
          <button type="button" className="btn btn-primary" onClick={onNewRun}>
            {ui(locale, 'newRun')}
          </button>
        </div>
      ) : (
        <div className="aa-table-actions">
          <div className="aa-action-buttons">
            <button type="button" className="btn aa-help-btn" onClick={onOpenHelp} aria-label={ui(locale, 'howToPlay')}>
              ?
            </button>
            <button
              type="button"
              className="btn aa-reroll-btn"
              disabled={!canReroll}
              onClick={onReroll}
              title={`${ui(locale, 'rerollCost')}: ${run.freeRerolls > 0 ? ui(locale, 'rerollFree') : `${rerollCost} ✨`}`}
            >
              ↻ {ui(locale, 'reroll')}
              <small>
                {run.freeRerolls > 0
                  ? ` (${run.freeRerolls} ${ui(locale, 'rerollFree')})`
                  : ` (-${rerollCost} ✨)`}
              </small>
            </button>
            <button type="button" className="btn aa-resolve-btn" disabled={!canResolve} onClick={onResolve}>
              ✨ {ui(locale, 'resolve')} ({remainingTurns})
            </button>
          </div>
        </div>
      )}
      </div>{/* /.aa-table-main */}

      <ConstellationHoverFx anchor={hoverAnchor} />
    </div>
  );
}

function cardTitle(card: HandCard, locale: Locale): string {
  if (card.zodiacId) {
    const z = ZODIAC_BY_ID[card.zodiacId];
    return z ? (locale === 'vi' ? z.nameVi : z.nameEn) : card.zodiacId;
  }
  if (card.majorId) {
    const m = MAJOR_BY_ID[card.majorId];
    return m ? (locale === 'vi' ? m.nameVi : m.nameEn) : card.majorId;
  }
  if (card.omenId) {
    const o = OMEN_BY_ID[card.omenId];
    return o ? (locale === 'vi' ? o.nameVi : o.nameEn) : card.omenId;
  }
  return 'Card';
}
