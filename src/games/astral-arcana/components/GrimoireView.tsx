import { useState } from 'react';
import { MAJOR_ARCANA, ASTRAL_OMENS } from '../data/majorArcana';
import { ZODIACS, ELEMENT_META } from '../data/zodiacs';
import type { Locale, SanctuaryState } from '../engine/types';
import { ConstellationMini } from './TarotCard';
import { CodexView } from './CodexView';
import { ManualPageView } from './ManualPage';
import { MANUAL_PAGES } from '../data/manual';
import { availableMajors } from '../engine/sanctuary';
import { ui } from '../i18n';

type GrimoireTab = 'deck' | 'howto' | 'goals' | 'features' | 'story' | 'codex';

interface GrimoireViewProps {
  locale: Locale;
  sanctuary: SanctuaryState;
  /** Lets the "?" button open straight onto the gameplay page. */
  initialTab?: GrimoireTab;
  onToggleZodiac: (id: string) => void;
  onToggleMajor: (id: string) => void;
  onToggleOmen: (id: string) => void;
  onBack: () => void;
}

const TAB_ORDER: GrimoireTab[] = ['deck', 'howto', 'goals', 'features', 'story', 'codex'];

export function GrimoireView({
  locale,
  sanctuary,
  initialTab = 'deck',
  onToggleZodiac,
  onToggleMajor,
  onToggleOmen,
  onBack,
}: GrimoireViewProps) {
  const unlockedMajors = new Set(availableMajors(sanctuary));
  const deckCount = 12 + sanctuary.deckZodiacs.length + sanctuary.deckMajors.length + sanctuary.deckOmens.length;
  const [tab, setTab] = useState<GrimoireTab>(initialTab);

  const labelFor = (id: GrimoireTab): string => {
    switch (id) {
      case 'deck':
        return `${ui(locale, 'deckTab')} · ${deckCount}/28`;
      case 'howto':
        return `❓ ${locale === 'vi' ? 'Hướng dẫn' : 'Guide'}`;
      case 'goals':
        return `🎯 ${locale === 'vi' ? 'Mục tiêu' : 'Goals'}`;
      case 'features':
        return `⚙ ${locale === 'vi' ? 'Chức năng' : 'Features'}`;
      case 'story':
        return `📜 ${locale === 'vi' ? 'Cốt truyện' : 'Story'}`;
      case 'codex':
        return `✦ ${ui(locale, 'codex')}`;
    }
  };

  const manual = MANUAL_PAGES.find((page) => page.id === tab);

  return (
    <div className="aa-grimoire">
      <div className="aa-grimoire-head">
        <h3>📖 {locale === 'vi' ? 'Sổ Tay Grimoire' : 'Grimoire'}</h3>
        <div className="aa-mode-tabs aa-grimoire-tabs" role="tablist" aria-label="Grimoire sections">
          {TAB_ORDER.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`pill-btn ${tab === id ? 'active' : ''}`}
              onClick={() => setTab(id)}
            >
              {labelFor(id)}
            </button>
          ))}
        </div>
        <button type="button" className="btn" onClick={onBack}>← {locale === 'vi' ? 'Vòm Trời' : 'Dome'}</button>
      </div>

      {manual ? (
        <ManualPageView page={manual} locale={locale} />
      ) : tab === 'codex' ? (
        <CodexView locale={locale} sanctuary={sanctuary} />
      ) : (
        <>
      <p className="aa-muted">
        {locale === 'vi'
          ? 'Bộ bài khởi hành luôn gồm 12 lá Hoàng Đạo cốt lõi, cộng thêm Major/Omen bạn bật ở đây (tối đa 28 lá). Thay đổi chỉ áp dụng cho ván mới.'
          : 'Your starting deck always includes the 12 core Zodiac cards plus the Major/Omen cards you enable here (max 28). Changes apply to the next run.'}
      </p>

      <h4>♈ {locale === 'vi' ? '12 Cung Hoàng Đạo' : '12 Zodiac Arcana'}</h4>
      <div className="aa-grimoire-grid">
        {ZODIACS.map((zodiac) => {
          const tier = sanctuary.zodiacTiers[zodiac.id] ?? 0;
          return (
            <div key={zodiac.id} className="aa-grimoire-card">
              <ConstellationMini zodiacId={zodiac.id} color={zodiac.color} />
              <strong>{zodiac.glyph} {locale === 'vi' ? zodiac.nameVi : zodiac.nameEn}</strong>
              <span className="aa-muted">
                {ELEMENT_META[zodiac.element].glyph} {'★'.repeat(tier)}{'☆'.repeat(5 - tier)} · ✨ {zodiac.baseStarlight}
              </span>
              <span className="aa-muted small">{locale === 'vi' ? zodiac.upright.nameVi : zodiac.upright.nameEn} / {locale === 'vi' ? zodiac.reversed.nameVi : zodiac.reversed.nameEn}</span>
              <button
                type="button"
                className={`btn aa-mini-btn ${sanctuary.deckZodiacs.includes(zodiac.id) ? 'btn-primary' : ''}`}
                onClick={() => onToggleZodiac(zodiac.id)}
              >
                {sanctuary.deckZodiacs.includes(zodiac.id) ? (locale === 'vi' ? 'Đang dùng ✦' : 'In deck ✦') : (locale === 'vi' ? 'Thêm vào deck' : 'Add copy')}
              </button>
            </div>
          );
        })}
      </div>

      <h4>♀ Major Arcana</h4>
      <div className="aa-grimoire-grid">
        {MAJOR_ARCANA.map((major) => {
          const unlocked = unlockedMajors.has(major.id);
          const inDeck = sanctuary.deckMajors.includes(major.id);
          return (
            <div key={major.id} className={`aa-grimoire-card ${unlocked ? '' : 'aa-locked'}`}>
              <span className="aa-emblem">{major.glyph}</span>
              <strong>{major.numeral} · {locale === 'vi' ? major.nameVi : major.nameEn}</strong>
              <span className="aa-muted small">{locale === 'vi' ? major.effect.vi : major.effect.en}</span>
              <button
                type="button"
                className={`btn aa-mini-btn ${inDeck ? 'btn-primary' : ''}`}
                disabled={!unlocked}
                onClick={() => onToggleMajor(major.id)}
              >
                {!unlocked ? (locale === 'vi' ? 'Nâng Orrery để mở' : 'Raise Orrery to unlock') : inDeck ? (locale === 'vi' ? 'Đang dùng ✦' : 'In deck ✦') : locale === 'vi' ? 'Thêm vào deck' : 'Add to deck'}
              </button>
            </div>
          );
        })}
      </div>

      <h4>☄ Astral Omens</h4>
      <div className="aa-grimoire-grid">
        {ASTRAL_OMENS.map((omen) => {
          const inDeck = sanctuary.deckOmens.includes(omen.id);
          return (
            <div key={omen.id} className="aa-grimoire-card">
              <span className="aa-emblem">{omen.glyph}</span>
              <strong>{locale === 'vi' ? omen.nameVi : omen.nameEn}</strong>
              <span className="aa-muted small">{locale === 'vi' ? omen.effect.vi : omen.effect.en}</span>
              <button
                type="button"
                className={`btn aa-mini-btn ${inDeck ? 'btn-primary' : ''}`}
                onClick={() => onToggleOmen(omen.id)}
              >
                {inDeck ? (locale === 'vi' ? 'Đang dùng ✦' : 'In deck ✦') : locale === 'vi' ? 'Thêm vào deck' : 'Add to deck'}
              </button>
            </div>
          );
        })}
      </div>
        </>
      )}
    </div>
  );
}
