import { useRef, useState, type CSSProperties } from 'react';
import { ZODIAC_BY_ID, ELEMENT_META, MODALITY_META } from '../data/zodiacs';
import { MAJOR_BY_ID, OMEN_BY_ID } from '../data/majorArcana';
import type { HandCard, Locale, SanctuaryState } from '../engine/types';
import { t } from '../i18n';
import { astralSfx } from '../renderer/soundEngine';

interface TarotCardProps {
  card: HandCard;
  locale: Locale;
  sanctuary: SanctuaryState;
  selected: boolean;
  disabled?: boolean;
  compact?: boolean;
  onSelect?: (card: HandCard) => void;
  onFlip?: (card: HandCard) => void;
  onDoubleTap?: (card: HandCard) => void;
}

export function ConstellationMini({ zodiacId, color }: { zodiacId: string; color: string }) {
  const zodiac = ZODIAC_BY_ID[zodiacId];
  const width = 120;
  const height = 84;
  const pad = 12;
  if (!zodiac) return null;
  const pts = zodiac.stars.map((s) => ({
    x: pad + s.x * (width - pad * 2),
    y: pad + s.y * (height - pad * 2),
    r: (s.r ?? 2) * 1.15,
  }));
  return (
    <svg className="aa-card-stars" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {zodiac.lines.map(([a, b], i) => {
        const pa = pts[a];
        const pb = pts[b];
        if (!pa || !pb) return null;
        return <line key={i} x1={pa.x} y1={pa.y} x2={pb.x} y2={pb.y} stroke={color} strokeWidth="1.3" opacity="0.75" />;
      })}
      {pts.map((pt, i) => (
        <g key={i}>
          <circle cx={pt.x} cy={pt.y} r={pt.r * 2.6} fill={color} opacity="0.22" />
          <circle cx={pt.x} cy={pt.y} r={pt.r} fill="#ffffff" />
        </g>
      ))}
    </svg>
  );
}

export function TarotCard({
  card,
  locale,
  sanctuary,
  selected,
  disabled = false,
  compact = false,
  onSelect,
  onFlip,
  onDoubleTap,
}: TarotCardProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const lastTapRef = useRef(0);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, fx: 50, fy: 50 });

  const zodiac = card.zodiacId ? ZODIAC_BY_ID[card.zodiacId] : undefined;
  const major = card.majorId ? MAJOR_BY_ID[card.majorId] : undefined;
  const omen = card.omenId ? OMEN_BY_ID[card.omenId] : undefined;
  const tier = zodiac ? (sanctuary.zodiacTiers[zodiac.id] ?? 0) : 0;
  const foilClass = tier >= 5 ? 'aa-foil-gilded' : tier >= 2 ? 'aa-foil-star' : '';
  const roman = zodiac ? ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][zodiac.order - 1] : major?.numeral ?? '✦';
  const title = zodiac
    ? locale === 'vi'
      ? zodiac.nameVi
      : zodiac.nameEn
    : major
      ? locale === 'vi'
        ? major.nameVi
        : major.nameEn
      : omen
        ? locale === 'vi'
          ? omen.nameVi
          : omen.nameEn
        : '—';
  const effectText = zodiac
    ? t(locale, card.face === 'upright' ? zodiac.upright : zodiac.reversed)
    : major
      ? t(locale, major.effect)
      : omen
        ? t(locale, omen.effect)
        : '';
  const effectName = zodiac
    ? locale === 'vi'
      ? (card.face === 'upright' ? zodiac.upright.nameVi : zodiac.reversed.nameVi)
      : (card.face === 'upright' ? zodiac.upright.nameEn : zodiac.reversed.nameEn)
    : null;
  const accent = zodiac?.color ?? major?.color ?? omen?.color ?? '#fcd34d';
  const elementMeta = zodiac ? ELEMENT_META[zodiac.element] : null;
  const modalityMeta = zodiac ? MODALITY_META[zodiac.modality] : null;
  const reversed = card.face === 'reversed';
  const displayTitle = reversed ? title : title;

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || compact) return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    setTilt({ rx: -ny * 10, ry: nx * 12, fx: (nx + 1) * 50, fy: (ny + 1) * 50 });
  };

  const handlePointerLeave = () => setTilt({ rx: 0, ry: 0, fx: 50, fy: 50 });

  const handleTap = () => {
    if (disabled) return;
    const now = Date.now();
    if (now - lastTapRef.current < 350) {
      onDoubleTap?.(card);
      return;
    }
    lastTapRef.current = now;
    onSelect?.(card);
    astralSfx.draw();
  };

  const style = {
    '--aa-accent': accent,
    '--aa-rx': `${tilt.rx}deg`,
    '--aa-ry': `${tilt.ry}deg`,
    '--aa-fx': `${tilt.fx}%`,
    '--aa-fy': `${tilt.fy}%`,
  } as CSSProperties;

  return (
    <div
      ref={ref}
      className={`aa-tarot ${reversed ? 'aa-tarot-reversed' : 'aa-tarot-upright'} ${selected ? 'aa-tarot-selected' : ''} ${compact ? 'aa-tarot-compact' : ''} ${foilClass}`}
      style={style}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={`${displayTitle} ${reversed ? '(reversed)' : ''}`}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={handleTap}
      onDoubleClick={() => onDoubleTap?.(card)}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleTap();
        } else if (e.code === 'KeyR') {
          e.preventDefault();
          astralSfx.flip(!reversed);
          onFlip?.(card);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (!disabled) {
          astralSfx.flip(!reversed);
          onFlip?.(card);
        }
      }}
    >
      <div className="aa-tarot-inner">
        <div className="aa-tarot-frame">
          <div className="aa-tarot-top">
            <span className="aa-tarot-numeral">{roman}</span>
            <span className="aa-tarot-glyph" style={{ color: accent }}>
              {zodiac?.glyph ?? major?.glyph ?? omen?.glyph ?? '✦'}
            </span>
          </div>

          {zodiac ? (
            <ConstellationMini zodiacId={zodiac.id} color={accent} />
          ) : (
            <div className="aa-tarot-emblem" style={{ color: accent }}>
              {major?.glyph ?? omen?.glyph ?? '✦'}
            </div>
          )}

          <div className="aa-tarot-title">{displayTitle}</div>
          {effectName && <div className="aa-tarot-effect-name">{effectName}</div>}
          <p className="aa-tarot-effect">{effectText}</p>

          <div className="aa-tarot-meta">
            {elementMeta && <span>{elementMeta.glyph} {locale === 'vi' ? elementMeta.labelVi : elementMeta.labelEn}</span>}
            {modalityMeta && <span>{modalityMeta.labelEn}</span>}
            {zodiac && <span>✨ {zodiac.baseStarlight}</span>}
            {tier >= 2 && <span className="aa-tarot-foil-tag">{tier >= 5 ? 'Gilded' : 'Starfoil'}</span>}
          </div>

          <div className="aa-tarot-face-label">{reversed ? '☾ Reversed' : '☀ Upright'}</div>
        </div>
        {!compact && (
          <button
            type="button"
            className="aa-tarot-flip"
            disabled={disabled}
            aria-label={locale === 'vi' ? 'Xoay lá bài' : 'Flip card'}
            onClick={(e) => {
              e.stopPropagation();
              astralSfx.flip(!reversed);
              onFlip?.(card);
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            ↻
          </button>
        )}
      </div>
    </div>
  );
}
