import { ZODIAC_BY_ID, ELEMENT_META, MODALITY_META } from '../data/zodiacs';
import type { Locale, SanctuaryState } from '../engine/types';
import { zodiacUpgradeCost, orreryUpgradeCost } from '../engine/sanctuary';
import { t, ui } from '../i18n';
import { ConstellationMini } from './TarotCard';

interface ZodiacUpgradeDrawerProps {
  locale: Locale;
  sanctuary: SanctuaryState;
  zodiacId: string | null;
  onClose: () => void;
  onUpgradeZodiac: (id: string) => void;
  onUpgradeOrrery: () => void;
}

const TIER_NAMES: Record<number, { en: string; vi: string }> = {
  0: { en: 'Hibernation', vi: 'Giấc Ngủ Đông' },
  1: { en: 'Ignition', vi: 'Thắp Sao' },
  2: { en: 'Sanctuary', vi: 'Đền Thánh' },
  3: { en: 'Orbit', vi: 'Quỹ Đạo Hành Tinh' },
  4: { en: 'Wonder', vi: 'Kỳ Quan Thiên Văn' },
  5: { en: 'Ascended', vi: 'Chòm Sao Thăng Hoa' },
};

export function ZodiacUpgradeDrawer({
  locale,
  sanctuary,
  zodiacId,
  onClose,
  onUpgradeZodiac,
  onUpgradeOrrery,
}: ZodiacUpgradeDrawerProps) {
  const zodiac = zodiacId ? ZODIAC_BY_ID[zodiacId] : undefined;
  const orreryCost = orreryUpgradeCost(sanctuary);

  if (!zodiac) {
    return (
      <aside className="aa-drawer">
        <div className="aa-drawer-head">
          <h4>✦ {locale === 'vi' ? 'Thiên Cầu Nghi' : 'Astral Orrery'}</h4>
          <button type="button" className="btn aa-mini-btn" onClick={onClose}>✕</button>
        </div>
        <div className="aa-orrery-badge" aria-hidden="true">
          <svg viewBox="0 0 160 120" className="aa-orrery-svg">
            <defs>
              <radialGradient id="aa-or-halo" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#a78bfa" stopOpacity="0.42" />
                <stop offset="55%" stopColor="#38bdf8" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#040817" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="aa-or-disk" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#fb923c" stopOpacity="0.35" />
                <stop offset="40%" stopColor="#fde68a" />
                <stop offset="50%" stopColor="#ffffff" />
                <stop offset="60%" stopColor="#fde68a" />
                <stop offset="100%" stopColor="#a78bfa" stopOpacity="0.35" />
              </linearGradient>
            </defs>
            <ellipse cx="80" cy="60" rx="74" ry="52" fill="url(#aa-or-halo)" />
            {/* bent spacetime */}
            <g className="aa-or-rings" fill="none" stroke="rgba(148,163,184,0.3)">
              <ellipse cx="80" cy="60" rx="58" ry="24" strokeWidth="0.9" />
              <ellipse cx="80" cy="60" rx="44" ry="18" strokeWidth="0.8" />
              <ellipse cx="80" cy="60" rx="32" ry="13" strokeWidth="0.7" />
            </g>
            {/* accretion disk */}
            <ellipse
              cx="80" cy="60" rx="56" ry="17"
              transform="rotate(-20 80 60)"
              fill="none" stroke="url(#aa-or-disk)" strokeWidth="7"
            />
            {/* event horizon */}
            <circle cx="80" cy="60" r="15" fill="#010208" stroke="rgba(255,255,255,0.92)" strokeWidth="1.8" />
            {/* far side of the disk, lensed up over the horizon */}
            <path d="M34 52 Q 80 24 126 44" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="4.5" strokeLinecap="round" />
            {/* debris in orbit */}
            <g className="aa-or-planets">
              <circle cx="144" cy="60" r="3.4" fill="#a8a29e" />
              <circle cx="34" cy="58" r="2.8" fill="#d6d3d1" />
              <circle cx="80" cy="34" r="2.2" fill="#fcd34d" />
              <circle cx="112" cy="86" r="1.8" fill="#ffffff" />
            </g>
          </svg>
        </div>
        <p className="aa-muted">
          {locale === 'vi'
            ? 'Cỗ máy thiên văn trung tâm. Nâng cấp để mở thêm Major Arcana vào bộ bài.'
            : 'The central celestial engine. Upgrade to unlock more Major Arcana in your deck.'}
        </p>
        <p><strong>{ui(locale, 'tier')}: {sanctuary.orreryTier} / 10</strong></p>
        {orreryCost ? (
          <button type="button" className="btn btn-primary" onClick={onUpgradeOrrery}>
            {ui(locale, 'upgrade')} · ✨ {orreryCost.stardust}
            {orreryCost.moonShards ? ` · 🌙 ${orreryCost.moonShards}` : ''}
          </button>
        ) : (
          <p className="aa-muted">{locale === 'vi' ? 'Đã tối đa.' : 'Maxed out.'}</p>
        )}
        <p className="aa-muted">{locale === 'vi' ? 'Nhấp vào bất kỳ chòm sao nào trên Vòm Trời để xem chi tiết cung đó.' : 'Click any constellation in the Dome to inspect that sign.'}</p>
      </aside>
    );
  }

  const tier = sanctuary.zodiacTiers[zodiac.id] ?? 0;
  const cost = zodiacUpgradeCost(sanctuary, zodiac.id);
  const elementMeta = ELEMENT_META[zodiac.element];
  const modalityMeta = MODALITY_META[zodiac.modality];

  return (
    <aside className="aa-drawer">
      <div className="aa-drawer-head">
        <h4>{zodiac.glyph} {locale === 'vi' ? zodiac.nameVi : zodiac.nameEn}</h4>
        <button type="button" className="btn aa-mini-btn" onClick={onClose}>✕</button>
      </div>

      <div className="aa-drawer-spin">
        <ConstellationMini zodiacId={zodiac.id} color={zodiac.color} />
      </div>

      <p className="aa-metas">
        <span>{elementMeta.glyph} {locale === 'vi' ? elementMeta.labelVi : elementMeta.labelEn}</span>
        <span>{modalityMeta.glyph} {locale === 'vi' ? modalityMeta.labelVi : modalityMeta.labelEn}</span>
        <span>🪐 {zodiac.planet}</span>
        <span>✨ {zodiac.baseStarlight}</span>
      </p>

      <div className="aa-tier-box">
        <strong>{ui(locale, 'tier')} {tier} · {t(locale, TIER_NAMES[tier])}</strong>
        <span className="aa-stars">{'★'.repeat(tier)}{'☆'.repeat(5 - tier)}</span>
      </div>

      <div className="aa-effect-block">
        <strong>☀ {locale === 'vi' ? zodiac.upright.nameVi : zodiac.upright.nameEn}</strong>
        <p>{t(locale, zodiac.upright)}</p>
        <strong>☾ {locale === 'vi' ? zodiac.reversed.nameVi : zodiac.reversed.nameEn}</strong>
        <p>{t(locale, zodiac.reversed)}</p>
      </div>

      <p className="aa-muted">
        🏛 {t(locale, zodiac.wonder)}
        {tier >= 4 ? ` · ${locale === 'vi' ? 'Reversed Mastery đã mở' : 'Reversed Mastery unlocked'}` : ''}
      </p>

      {cost ? (
        <button type="button" className="btn btn-primary" onClick={() => onUpgradeZodiac(zodiac.id)}>
          {ui(locale, 'upgrade')} → {t(locale, TIER_NAMES[tier + 1])}
          <br />
          <small>
            ✨ {cost.stardust}
            {cost.essenceElement ? ` · ${ELEMENT_META[cost.essenceElement].glyph} ${cost.essenceAmount}` : ''}
            {cost.moonShards ? ` · 🌙 ${cost.moonShards}` : ''}
          </small>
        </button>
      ) : (
        <p className="aa-muted">{locale === 'vi' ? 'Đã thăng hoa tối đa.' : 'Fully ascended.'}</p>
      )}

      {cost && (
        <p className="aa-muted">
          {sanctuary.stardust < cost.stardust ? ui(locale, 'locked') : ''}
        </p>
      )}
    </aside>
  );
}
