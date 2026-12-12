import { useEffect } from 'react';
import type { Locale } from '../engine/types';
import type { StoryBeat } from '../data/lore';
import { astralSfx } from '../renderer/soundEngine';

interface StoryBannerProps {
  beat: StoryBeat | null;
  locale: Locale;
  onDismiss: () => void;
}

const AUTO_DISMISS_MS = 6500;

/**
 * Slides a line of narrative under the table head — no modal, so play is never
 * interrupted. Queued beats play one after another.
 */
export function StoryBanner({ beat, locale, onDismiss }: StoryBannerProps) {
  useEffect(() => {
    if (!beat) return;
    astralSfx.draw();
    const id = window.setTimeout(onDismiss, AUTO_DISMISS_MS);
    return () => window.clearTimeout(id);
  }, [beat, onDismiss]);

  if (!beat) return null;

  return (
    <div className="aa-story" role="status" aria-live="polite">
      <span className="aa-story-mark" aria-hidden="true">✦</span>
      <p className="aa-story-text">{locale === 'vi' ? beat.text.vi : beat.text.en}</p>
      <button type="button" className="aa-story-next" onClick={onDismiss} aria-label="Continue">
        ▸
      </button>
    </div>
  );
}
