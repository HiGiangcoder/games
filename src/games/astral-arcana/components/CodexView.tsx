import { ZODIACS, ELEMENT_META } from '../data/zodiacs';
import { MAJOR_ARCANA, ASTRAL_OMENS } from '../data/majorArcana';
import {
  MAJOR_LORE,
  OMEN_LORE,
  ZODIAC_LORE,
  isMajorLoreUnlocked,
  isOmenLoreUnlocked,
  isZodiacLoreUnlocked,
} from '../data/lore';
import type { Locale, SanctuaryState } from '../engine/types';
import { t, ui } from '../i18n';

interface CodexViewProps {
  locale: Locale;
  sanctuary: SanctuaryState;
}

/** Progressively unlocked story codex: signs, Major Arcana and Astral Omens. */
export function CodexView({ locale, sanctuary }: CodexViewProps) {
  const zodiacUnlocked = ZODIAC_LORE.filter((l) => isZodiacLoreUnlocked(sanctuary, l.id)).length;
  const majorUnlocked = MAJOR_LORE.filter((l) => isMajorLoreUnlocked(sanctuary, l.id)).length;
  const omenUnlocked = OMEN_LORE.filter((l) => isOmenLoreUnlocked(sanctuary, l.id)).length;

  return (
    <div className="aa-codex">
      <p className="aa-muted">
        {locale === 'vi'
          ? 'Cổ tích và chiêm tinh hé lộ dần: thắp sáng một cung lên Bậc 1, hoặc gặp một lá Major/Omen trong ván, để mở mục tương ứng.'
          : 'Myths and divination reveal themselves gradually: light a sign to Tier 1, or meet a Major/Omen card in a run, to unlock its entry.'}
      </p>
      <div className="aa-codex-progress">
        <span>♈ {zodiacUnlocked}/12</span>
        <span>♀ {majorUnlocked}/{MAJOR_LORE.length}</span>
        <span>☄ {omenUnlocked}/{OMEN_LORE.length}</span>
      </div>

      <h4>♈ {locale === 'vi' ? '12 Cung Hoàng Đạo' : '12 Zodiac Signs'} · {zodiacUnlocked}/12</h4>
      <div className="aa-codex-grid">
        {ZODIAC_LORE.map((lore) => {
          const def = ZODIACS.find((z) => z.id === lore.id);
          const unlocked = isZodiacLoreUnlocked(sanctuary, lore.id);
          const elementMeta = def ? ELEMENT_META[def.element] : null;
          return (
            <article key={lore.id} className={`aa-codex-entry ${unlocked ? '' : 'aa-codex-locked'}`}>
              <header>
                <span className="aa-codex-glyph" style={{ color: def?.color }}>
                  {unlocked ? def?.glyph : '✦'}
                </span>
                <strong>{unlocked ? (locale === 'vi' ? def?.nameVi : def?.nameEn) : '???'}</strong>
                {elementMeta && unlocked && (
                  <em>{elementMeta.glyph} {locale === 'vi' ? elementMeta.labelVi : elementMeta.labelEn}</em>
                )}
              </header>
              {unlocked ? (
                <>
                  <p><b>{ui(locale, 'myth')}:</b> {t(locale, lore.myth)}</p>
                  <p><b>{ui(locale, 'divination')}:</b> {t(locale, lore.tarotMeaning)}</p>
                  <p className="aa-codex-flavor">“{t(locale, lore.flavorUpright)}”</p>
                </>
              ) : (
                <p className="aa-muted">{ui(locale, 'unlockSign')} — {ui(locale, 'loreLockedHint')}</p>
              )}
            </article>
          );
        })}
      </div>

      <h4>♀ Major Arcana · {majorUnlocked}/{MAJOR_LORE.length}</h4>
      <div className="aa-codex-grid">
        {MAJOR_LORE.map((lore) => {
          const def = MAJOR_ARCANA.find((m) => m.id === lore.id);
          const unlocked = isMajorLoreUnlocked(sanctuary, lore.id);
          return (
            <article key={lore.id} className={`aa-codex-entry ${unlocked ? '' : 'aa-codex-locked'}`}>
              <header>
                <span className="aa-codex-glyph" style={{ color: def?.color }}>
                  {unlocked ? def?.glyph : '✦'}
                </span>
                <strong>{unlocked ? `${def?.numeral} · ${locale === 'vi' ? def?.nameVi : def?.nameEn}` : '???'}</strong>
              </header>
              {unlocked ? (
                <>
                  <p><b>{ui(locale, 'journey')}:</b> {t(locale, lore.journey)}</p>
                  <p><b>{ui(locale, 'divination')}:</b> {t(locale, lore.meaning)}</p>
                  <p className="aa-codex-flavor">“{t(locale, lore.flavor)}”</p>
                </>
              ) : (
                <p className="aa-muted">{ui(locale, 'unlockCard')} — {ui(locale, 'loreLockedHint')}</p>
              )}
            </article>
          );
        })}
      </div>

      <h4>☄ Astral Omens · {omenUnlocked}/{OMEN_LORE.length}</h4>
      <div className="aa-codex-grid">
        {OMEN_LORE.map((lore) => {
          const def = ASTRAL_OMENS.find((o) => o.id === lore.id);
          const unlocked = isOmenLoreUnlocked(sanctuary, lore.id);
          return (
            <article key={lore.id} className={`aa-codex-entry ${unlocked ? '' : 'aa-codex-locked'}`}>
              <header>
                <span className="aa-codex-glyph" style={{ color: def?.color }}>
                  {unlocked ? def?.glyph : '✦'}
                </span>
                <strong>{unlocked ? (locale === 'vi' ? def?.nameVi : def?.nameEn) : '???'}</strong>
              </header>
              {unlocked ? (
                <>
                  <p>{t(locale, lore.meaning)}</p>
                  <p className="aa-codex-flavor">“{t(locale, lore.flavor)}”</p>
                </>
              ) : (
                <p className="aa-muted">{ui(locale, 'unlockCard')} — {ui(locale, 'loreLockedHint')}</p>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
