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

      <ConstellationMini zodiacId={zodiac.id} color={zodiac.color} />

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
