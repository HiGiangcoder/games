import { ZODIAC_BY_ID, ELEMENT_META, MODALITY_META } from '../data/zodiacs';
import type { Locale, SanctuaryState } from '../engine/types';
import { canAfford, zodiacUpgradeCost, orreryUpgradeCost } from '../engine/sanctuary';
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
    const canBuyOrrery = orreryCost ? canAfford(sanctuary, orreryCost) : false;
    return (
      <aside className="aa-drawer">
        <div className="aa-drawer-head">
          <h4>✦ {locale === 'vi' ? 'Thiên Cầu Nghi' : 'Astral Orrery'}</h4>
        </div>
        <div className="aa-orrery-badge" aria-hidden="true">
          <svg viewBox="0 0 160 120" className="aa-orrery-svg">
            <defs>
              <radialGradient id="aa-or-halo" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#a78bfa" stopOpacity="0.42" />
                <stop offset="55%" stopColor="#38bdf8" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#040817" stopOpacity="0" />
              </radialGradient>
              {/* The light the event horizon bends around its edge. */}
              <radialGradient id="aa-or-rim" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
                <stop offset="45%" stopColor="#ffffff" stopOpacity="0" />
                <stop offset="53%" stopColor="#ffffff" stopOpacity="0.95" />
                <stop offset="62%" stopColor="#fde68a" stopOpacity="0.8" />
                <stop offset="78%" stopColor="#a78bfa" stopOpacity="0.26" />
                <stop offset="100%" stopColor="#040817" stopOpacity="0" />
              </radialGradient>
            </defs>
            <ellipse cx="80" cy="60" rx="74" ry="52" fill="url(#aa-or-halo)" />
            <circle cx="80" cy="60" r="34" fill="url(#aa-or-rim)" />
            {/* pure void — nothing inside */}
            <circle cx="80" cy="60" r="16" fill="#000000" stroke="rgba(255,255,255,0.98)" strokeWidth="1.6" />
            {/* loose satellites: dust motes and rocks */}
            <g className="aa-or-rings">
              <circle cx="18" cy="70" r="1.4" fill="#94a3b8" />
              <circle cx="146" cy="52" r="2.6" fill="#a8a29e" />
              <circle cx="46" cy="24" r="1.6" fill="#cbd5e1" />
              <circle cx="118" cy="96" r="1.3" fill="#64748b" />
              <circle cx="70" cy="104" r="2.2" fill="#7dd3fc" />
              <circle cx="132" cy="26" r="1.5" fill="#fcd34d" />
            </g>
            {/* planets and stars */}
            <g className="aa-or-planets">
              <circle cx="30" cy="40" r="4.2" fill="#c084fc" />
              <circle cx="150" cy="78" r="3.6" fill="#34d399" />
              <circle cx="96" cy="18" r="3.2" fill="#f472b6" />
              <circle cx="16" cy="96" r="2.8" fill="#fcd34d" />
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
          <button type="button" className="btn btn-primary" disabled={!canBuyOrrery} onClick={onUpgradeOrrery}>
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
        <button
          type="button"
          className="btn btn-primary"
          disabled={!canAfford(sanctuary, cost)}
          onClick={() => onUpgradeZodiac(zodiac.id)}
        >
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

      {cost && !canAfford(sanctuary, cost) && (
        <p className="aa-muted">
          {ui(locale, 'locked')}
        </p>
      )}
    </aside>
  );
}
