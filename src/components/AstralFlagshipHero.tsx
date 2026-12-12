import { Link } from 'react-router-dom';
import { readStorage } from '@/lib/storage';
import './AstralFlagshipHero.css';

interface HeroSanctuarySnapshot {
  lit?: number;
  orrery?: number;
  dailyReady?: boolean;
  best?: number;
}

function readSnapshot(): HeroSanctuarySnapshot {
  try {
    const raw = readStorage<{ zodiacTiers?: Record<string, number>; orreryTier?: number; dailyDate?: string; dailyCardId?: string | null; bestRunScore?: number }>(
      'astral-arcana',
      'sanctuary-v1',
      {},
    );
    const tiers = raw.zodiacTiers ?? {};
    const lit = Object.values(tiers).filter((t) => t >= 1).length;
    const today = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`;
    return {
      lit,
      orrery: raw.orreryTier ?? 1,
      dailyReady: raw.dailyDate !== today || !raw.dailyCardId,
      best: raw.bestRunScore ?? 0,
    };
  } catch {
    return { lit: 0, orrery: 1, dailyReady: true, best: 0 };
  }
}

export function AstralFlagshipHero() {
  const snap = readSnapshot();
  return (
    <section className="aa-flagship-hero" aria-label="Astral Arcana flagship">
      <div className="aa-flagship-glow" aria-hidden="true" />
      <div className="aa-flagship-copy">
        <span className="aa-flagship-badge">★ Flagship</span>
        <h2 className="aa-flagship-title">Astral Arcana — The 12-Zodiac Sanctuary</h2>
        <p className="aa-flagship-sub">
          Play gilded Tarot spreads, flip cards Upright or Reversed, chain ×3 Grand Trines and ×4
          Eclipses, and harvest stardust to illuminate your own 12-sign celestial dome.
        </p>
        <p className="aa-flagship-progress">
          ✦ Celestial Dome: {snap.lit ?? 0}/12 signs · Astral Orrery Tier {snap.orrery ?? 1}
          {snap.dailyReady ? ' · 🔮 Daily prophecy ready' : ' · 🔮 Daily prophecy drawn'}
          {(snap.best ?? 0) > 0 ? ` · 🏆 Best ${snap.best?.toLocaleString()}` : ''}
        </p>
      </div>
      <div className="aa-flagship-action">
        <span className="aa-flagship-icon" aria-hidden="true">♈</span>
        <Link to="/play/astral-arcana" className="btn btn-primary aa-flagship-cta">
          Enter Sanctuary →
        </Link>
      </div>
    </section>
  );
}
