import type { Locale, LocalizedText } from '../engine/types';
import { t } from '../i18n';
import type { ManualPage } from '../data/manual';

interface ManualPageProps {
  page: ManualPage;
  locale: Locale;
}

/** Renders one page of the in-game manual (story, gameplay, goals, features). */
export function ManualPageView({ page, locale }: ManualPageProps) {
  return (
    <div className="aa-manual">
      <h4 className="aa-manual-title">
        <span aria-hidden="true">{page.icon}</span> {t(locale, page.title)}
      </h4>

      {page.blocks.map((block, i) => {
        if (block.kind === 'heading') {
          return (
            <h5 key={i} className="aa-manual-h">
              {t(locale, block.text)}
            </h5>
          );
        }
        if (block.kind === 'list') {
          return (
            <ul key={i} className="aa-manual-list">
              {block.items.map((item: LocalizedText, j) => (
                <li key={j}>
                  <span className="aa-manual-bullet" aria-hidden="true">
                    ✦
                  </span>
                  <span>{t(locale, item)}</span>
                </li>
              ))}
            </ul>
          );
        }
        if (block.kind === 'callout') {
          return (
            <p key={i} className="aa-manual-note">
              ☄ {t(locale, block.text)}
            </p>
          );
        }
        return (
          <p key={i} className="aa-manual-p">
            {t(locale, block.text)}
          </p>
        );
      })}
    </div>
  );
}
