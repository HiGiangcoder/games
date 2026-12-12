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
        <h2 className="aa-flagship-title">Astral Arcana — Vòm Trời 12 Cung</h2>
        <p className="aa-flagship-sub">
          Trải bài Tarot ánh kim, lật Xuôi/Ngược, nổ chuỗi Tam Hợp ×3 và Nguyệt Thực ×4, rồi dùng tinh hoa
          thắp sáng 12 cung hoàng đạo của riêng bạn.
        </p>
        <p className="aa-flagship-progress">
          ✦ Vòm Trời: {snap.lit ?? 0}/12 cung · Thiên Cầu Nghi bậc {snap.orrery ?? 1}
          {snap.dailyReady ? ' · 🔮 Quẻ Ngày hôm nay sẵn sàng' : ' · 🔮 Đã rút quẻ ngày'}
          {(snap.best ?? 0) > 0 ? ` · 🏆 Kỷ lục ${snap.best?.toLocaleString()}` : ''}
        </p>
      </div>
      <div className="aa-flagship-action">
        <span className="aa-flagship-icon" aria-hidden="true">♈</span>
        <Link to="/play/astral-arcana" className="btn btn-primary aa-flagship-cta">
          Tiếp Tục Vòm Trời →
        </Link>
      </div>
    </section>
  );
}
