import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ELEMENT_META, ZODIAC_BY_ID } from '../data/zodiacs';
import type { HandCard, Locale, PlacedCard, ResolveBreakdown, RunState, SanctuaryState, SpreadDef } from '../engine/types';
import { previewAspects } from '../engine/resolver';
import { flipHandCard, placeCard } from '../engine/runManager';
import { t, ui } from '../i18n';
import { TarotCard } from './TarotCard';
import { ConstellationVfxCanvas } from '../renderer/ConstellationVfxCanvas';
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
  onRunChange: (run: RunState) => void;
  onResolve: () => void;
  onFlipPlaced: (nodeId: number) => void;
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
  onRunChange,
  onResolve,
  onFlipPlaced,
}: TarotTableViewProps) {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [dragUid, setDragUid] = useState<string | null>(null);
  const [hoverNode, setHoverNode] = useState<number | null>(null);
  const [boardSize, setBoardSize] = useState({ w: 640, h: 380 });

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
    for (const node of spread.nodes) {
      map.set(node.id, { x: node.x * boardSize.w, y: node.y * boardSize.h });
    }
    return map;
  }, [boardSize, spread.nodes]);

  const selectedCard = run.hand.find((c) => c.uid === selectedUid) ?? null;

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
    });
  }, [hoverNode, run, sanctuary.zodiacTiers, selectedCard, spread]);

  const tryPlace = useCallback(
    (handUid: string, nodeId: number) => {
      const next = placeCard(run, handUid, nodeId);
      if (!next) {
        astralSfx.error();
        return;
      }
      astralSfx.place();
      setSelectedUid(null);
      onRunChange(next);
    },
    [onRunChange, run],
  );

  const handleFlipHand = useCallback(
    (card: HandCard) => {
      onRunChange(flipHandCard(run, card.uid));
    },
    [onRunChange, run],
  );

  const handleNodeClick = (nodeId: number) => {
    if (resolving) return;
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

  return (
    <div className="aa-table">
      <div className="aa-table-head">
        <div>
          <strong>{t(locale, spread.name)}</strong>
          <span className="aa-muted"> · {t(locale, spread.subtitle)}</span>
        </div>
        <div className="aa-table-stats">
          <span>{ui(locale, 'goal')}: {run.tierScore.toLocaleString()} / {spread.goal.toLocaleString()} ✨</span>
          <span>{ui(locale, 'round')}: {Math.min(run.roundInTier, spread.turns + run.echoTurns)}/{spread.turns + run.echoTurns}</span>
          <span>{ui(locale, 'deck')}: {run.deck.length}</span>
        </div>
        {bossName && (
          <p className="aa-boss-line">
            <strong>☄ {bossName}</strong> — {bossDescription}
          </p>
        )}
        {run.blockedReversed && <p className="aa-warn-line">☿ {locale === 'vi' ? 'Sao Thủy Nghịch Hành: 1 lá bị khoá Ngược.' : 'Mercury Retrograde: one card is locked Reversed.'}</p>}
      </div>

      <div
        ref={boardRef}
        className="aa-board"
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDropOnBoard}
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
          aspects={breakdown?.aspects ?? []}
          active={resolving || Boolean(breakdown)}
          nodesPx={nodesPx}
        />

        {spread.nodes.map((node) => {
          const placed = run.placed.find((p) => p.nodeId === node.id);
          const point = nodesPx.get(node.id) ?? { x: node.x * boardSize.w, y: node.y * boardSize.h };
          const isHover = hoverNode === node.id;
          const nodeLabel = t(locale, node.label);
          return (
            <div
              key={node.id}
              className={`aa-node ${placed ? 'aa-node-filled' : 'aa-node-empty'} ${isHover ? 'aa-node-hover' : ''} ${node.covenant ? 'aa-node-covenant' : ''} ${node.eclipse ? 'aa-node-eclipse' : ''} ${node.prism ? 'aa-node-prism' : ''} ${node.sealed ? 'aa-node-sealed' : ''}`}
              style={{ left: point.x, top: point.y }}
              onClick={() => handleNodeClick(node.id)}
              onMouseEnter={() => setHoverNode(node.id)}
              onMouseLeave={() => setHoverNode(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const uid = dragUid ?? e.dataTransfer.getData('text/plain');
                if (uid) tryPlace(uid, node.id);
                setDragUid(null);
              }}
              role="button"
              tabIndex={0}
              aria-label={`${nodeLabel}${placed ? '' : ' (empty)'}`}
              onKeyDown={(e) => {
                if (e.code === 'Enter') handleNodeClick(node.id);
              }}
            >
              {placed ? (
                <TarotCard
                  card={placed.card}
                  locale={locale}
                  sanctuary={sanctuary}
                  selected={false}
                  compact
                  onFlip={() => onFlipPlaced(node.id)}
                  onDoubleTap={() => onFlipPlaced(node.id)}
                />
              ) : (
                <div className="aa-node-empty-inner">
                  <span className="aa-node-icon">
                    {node.covenant ? ELEMENT_META[node.covenant].glyph : node.eclipse ? '☾' : node.prism ? '◆' : node.sealed ? '🔒' : '✦'}
                  </span>
                  <span className="aa-node-label">{nodeLabel}</span>
                  {node.covenant && <span className="aa-node-mod">{locale === 'vi' ? ELEMENT_META[node.covenant].labelVi : ELEMENT_META[node.covenant].labelEn} +50%</span>}
                  {node.sealed && <span className="aa-node-mod">{locale === 'vi' ? 'Cần lá kề' : 'Needs neighbour'}</span>}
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

      {breakdown && (
        <div className="aa-breakdown" role="status">
          <strong>{breakdown.total.toLocaleString()} ✨</strong>
          {breakdown.lines.slice(0, 4).map((line, i) => (
            <span key={i}>{t(locale, line.label)}{line.value ? ` ${line.value > 0 ? '+' : ''}${line.value}` : ''}</span>
          ))}
        </div>
      )}

      <div className="aa-hand" aria-label={ui(locale, 'hand')}>
        {run.hand.map((card, index) => {
          const rotate = (index - (run.hand.length - 1) / 2) * 4;
          return (
            <div
              key={card.uid}
              className="aa-hand-slot"
              style={{ transform: `rotate(${rotate}deg) translateY(${Math.abs(index - (run.hand.length - 1) / 2) * 4}px)`, zIndex: index }}
              draggable={!resolving}
              onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', card.uid);
                handleDragStart(card);
              }}
              onDragEnd={() => setDragUid(null)}
            >
              <TarotCard
                card={card}
                locale={locale}
                sanctuary={sanctuary}
                selected={selectedUid === card.uid}
                disabled={resolving}
                onSelect={(c) => setSelectedUid((prev) => (prev === c.uid ? null : c.uid))}
                onFlip={handleFlipHand}
                onDoubleTap={handleFlipHand}
              />
            </div>
          );
        })}
        {run.hand.length === 0 && <p className="aa-muted">{ui(locale, 'noCards')}</p>}
      </div>

      <div className="aa-table-actions">
        <span className="aa-hint">{ui(locale, 'placedHint')}</span>
        <button type="button" className="btn aa-resolve-btn" disabled={!canResolve} onClick={onResolve}>
          ✨ {ui(locale, 'resolve')} ({remainingTurns})
        </button>
      </div>

      {selectedCard && (
        <p className="aa-selected-note">
          {locale === 'vi' ? 'Đã chọn:' : 'Selected:'} <strong>{cardTitle(selectedCard, locale)}</strong>
          {selectedCard.zodiacId ? ` · ${ZODIAC_BY_ID[selectedCard.zodiacId]?.glyph ?? ''} ${selectedCard.face}` : ''}
        </p>
      )}

      {run.relics.length > 0 && (
        <p className="aa-relics-line">🏺 {run.relics.join(' · ')}</p>
      )}
    </div>
  );
}

function cardTitle(card: HandCard, locale: Locale): string {
  if (card.zodiacId) {
    const z = ZODIAC_BY_ID[card.zodiacId];
    return locale === 'vi' ? z.nameVi : z.nameEn;
  }
  if (card.majorId) return card.majorId;
  return card.omenId ?? 'Card';
}
