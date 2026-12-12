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
              <radialGradient id="aa-or-core" cx="42%" cy="38%" r="65%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="38%" stopColor="#fde68a" />
                <stop offset="78%" stopColor="#f59e0b" />
                <stop offset="100%" stopColor="#7c2d12" />
              </radialGradient>
              <radialGradient id="aa-or-halo" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#fcd34d" stopOpacity="0.5" />
                <stop offset="60%" stopColor="#a78bfa" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#040817" stopOpacity="0" />
              </radialGradient>
            </defs>
            <ellipse cx="80" cy="60" rx="74" ry="52" fill="url(#aa-or-halo)" />
            <g className="aa-or-rings" fill="none">
              <ellipse cx="80" cy="60" rx="64" ry="26" stroke="rgba(253,230,138,0.55)" strokeWidth="1.2" />
              <ellipse cx="80" cy="60" rx="48" ry="19" stroke="rgba(125,211,252,0.5)" strokeWidth="1.2" />
              <ellipse cx="80" cy="60" rx="33" ry="13" stroke="rgba(167,139,250,0.5)" strokeWidth="1.2" />
              <ellipse cx="80" cy="60" rx="64" ry="26" stroke="rgba(253,230,138,0.3)" strokeWidth="1.1" transform="rotate(60 80 60)" />
              <ellipse cx="80" cy="60" rx="64" ry="26" stroke="rgba(125,211,252,0.28)" strokeWidth="1.1" transform="rotate(-60 80 60)" />
            </g>
            <g className="aa-or-planets">
              <circle cx="144" cy="60" r="3.6" fill="#fcd34d" />
              <circle cx="32" cy="60" r="3.2" fill="#7dd3fc" />
              <circle cx="80" cy="41" r="2.8" fill="#a78bfa" />
            </g>
            <circle cx="80" cy="60" r="14" fill="url(#aa-or-core)" />
            <g stroke="#fef3c7" strokeWidth="1.4" opacity="0.85">
              <line x1="80" y1="38" x2="80" y2="46" />
              <line x1="80" y1="74" x2="80" y2="82" />
              <line x1="58" y1="60" x2="66" y2="60" />
              <line x1="94" y1="60" x2="102" y2="60" />
              <line x1="64" y1="44" x2="70" y2="50" />
              <line x1="90" y1="70" x2="96" y2="76" />
              <line x1="96" y1="44" x2="90" y2="50" />
              <line x1="70" y1="70" x2="64" y2="76" />
            </g>
            <circle cx="80" cy="60" r="4" fill="#ffffff" />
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
