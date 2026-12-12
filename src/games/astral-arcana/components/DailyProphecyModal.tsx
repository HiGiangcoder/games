import { useMemo, useState } from 'react';
import { ZODIACS, ELEMENT_META } from '../data/zodiacs';
import { MAJOR_ARCANA } from '../data/majorArcana';
import { dailySeedFor, mulberry32 } from '../engine/runManager';
import type { Locale } from '../engine/types';
import type { SanctuaryState } from '../engine/types';
import { astralSfx } from '../renderer/soundEngine';

interface DailyProphecyModalProps {
  open: boolean;
  locale: Locale;
  sanctuary: SanctuaryState;
  onClose: () => void;
  onDraw: (zodiacId: string) => void;
}

export function DailyProphecyModal({ open, locale, sanctuary, onClose, onDraw }: DailyProphecyModalProps) {
  const [picked, setPicked] = useState<number | null>(null);
  const todayKey = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);
  const alreadyDrawn = sanctuary.dailyDate === todayKey && Boolean(sanctuary.dailyCardId);

  const options = useMemo(() => {
    const rand = mulberry32(dailySeedFor(new Date()));
    const pool = [...ZODIACS.map((z) => z.id), ...MAJOR_ARCANA.slice(0, 4).map((m) => m.id)];
    const shuffled = [...pool].sort(() => rand() - 0.5);
    return shuffled.slice(0, 3);
  }, []);

  if (!open) return null;

  const drawnZodiac = sanctuary.dailyCardId ? ZODIACS.find((z) => z.id === sanctuary.dailyCardId) : undefined;
  const drawnMajor = sanctuary.dailyCardId ? MAJOR_ARCANA.find((m) => m.id === sanctuary.dailyCardId) : undefined;

  const handlePick = (index: number, id: string) => {
    if (alreadyDrawn) return;
    setPicked(index);
    astralSfx.eclipse();
    onDraw(id);
  };

  return (
    <div className="aa-modal-backdrop" role="dialog" aria-modal="true" aria-label={locale === 'vi' ? 'Quẻ Bài Định Mệnh Hằng Ngày' : 'Daily Prophecy'}>
      <div className="aa-modal">
        <button type="button" className="aa-modal-close" onClick={onClose} aria-label="Close">✕</button>
        <h3>🔮 {locale === 'vi' ? 'Quẻ Bài Định Mệnh Hằng Ngày' : 'Daily Prophecy'}</h3>
        <p className="aa-muted">
          {alreadyDrawn
            ? locale === 'vi'
              ? 'Bạn đã rút quẻ hôm nay. Hãy quay lại vào ngày mai.'
              : 'You have already drawn today. Return tomorrow.'
            : locale === 'vi'
              ? 'Chọn một lá úp để nhận phước lành hôm nay.'
              : 'Choose one face-down card to receive today\'s blessing.'}
        </p>

        <div className="aa-daily-row">
          {options.map((id, i) => {
            const zodiac = ZODIACS.find((z) => z.id === id);
            const major = MAJOR_ARCANA.find((m) => m.id === id);
            const revealed = alreadyDrawn || picked === i;
            return (
              <button
                key={`${id}-${i}`}
                type="button"
                className={`aa-daily-card ${revealed ? 'aa-daily-revealed' : ''}`}
                onClick={() => handlePick(i, id)}
                disabled={alreadyDrawn && picked !== i}
              >
                <span className="aa-daily-face">
                  {revealed ? (zodiac?.glyph ?? major?.glyph ?? '✦') : '☾'}
                </span>
                {revealed && (
                  <span className="aa-daily-name">
                    {zodiac ? (locale === 'vi' ? zodiac.nameVi : zodiac.nameEn) : major ? (locale === 'vi' ? major.nameVi : major.nameEn) : id}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {(alreadyDrawn || picked !== null) && (
          <div className="aa-daily-result">
            <strong>
              {drawnZodiac
                ? `${locale === 'vi' ? drawnZodiac.nameVi : drawnZodiac.nameEn}: ${
                    locale === 'vi'
                      ? `các lá ${ELEMENT_META[drawnZodiac.element].labelVi} hôm nay +30% Ánh Sao`
                      : `${ELEMENT_META[drawnZodiac.element].labelEn} cards gain +30% Starlight today`
                  }`
                : drawnMajor
                  ? locale === 'vi'
                    ? `${drawnMajor.nameVi}: ${drawnMajor.effect.vi}`
                    : `${drawnMajor.nameEn}: ${drawnMajor.effect.en}`
                  : ''}
            </strong>
          </div>
        )}

        <button type="button" className="btn" onClick={onClose}>
          {locale === 'vi' ? 'Đóng' : 'Close'}
        </button>
      </div>
    </div>
  );
}
