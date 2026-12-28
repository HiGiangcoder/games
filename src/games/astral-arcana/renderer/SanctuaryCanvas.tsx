import { useEffect, useRef } from 'react';
import { ZODIACS } from '../data/zodiacs';
import type { SanctuaryState } from '../engine/types';
import { seasonZodiacIdForDate } from '../engine/astronomy';

interface SanctuaryCanvasProps {
  sanctuary: SanctuaryState;
  selectedZodiacId: string | null;
  onSelectZodiac: (id: string) => void;
  onHarvestReady?: () => void;
}

interface BgStar {
  x: number;
  y: number;
  r: number;
  tw: number;
}

export function SanctuaryCanvas({ sanctuary, selectedZodiacId, onSelectZodiac, onHarvestReady }: SanctuaryCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({ sanctuary, selectedZodiacId });
  stateRef.current = { sanctuary, selectedZodiacId };
  /** Current ring rotation (radians) so hit-testing matches the drawn positions. */
  const spinRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let stars: BgStar[] = [];
    let w = 0;
    let h = 0;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      w = Math.max(1, rect.width);
      h = Math.max(1, rect.height);
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      stars = Array.from({ length: 140 }, (_, i) => ({
        x: ((i * 73) % 1000) / 1000,
        y: ((i * 137) % 1000) / 1000,
        r: 0.6 + ((i * 7) % 10) / 8,
        tw: i * 0.7,
      }));
    };
    resize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(wrap);

    const drawConstellation = (
      cx: number,
      cy: number,
      scale: number,
      zodiacId: string,
      alpha: number,
      highlighted: boolean,
    ) => {
      const zodiac = ZODIACS.find((z) => z.id === zodiacId);
      if (!zodiac) return;
      const pts = zodiac.stars.map((s) => ({
        x: cx + (s.x - 0.5) * scale,
        y: cy + (s.y - 0.5) * scale * 0.68,
        r: (s.r ?? 2) * (scale / 110),
      }));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = highlighted ? '#fcd34d' : zodiac.color;
      ctx.lineWidth = highlighted ? 1.8 : 1.1;
      ctx.beginPath();
      for (const [a, b] of zodiac.lines) {
        const pa = pts[a];
        const pb = pts[b];
        if (!pa || !pb) continue;
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
      }
      ctx.stroke();
      for (const pt of pts) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1.4, pt.r), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = zodiac.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(2.4, pt.r * 2.2), 0, Math.PI * 2);
        ctx.globalAlpha = alpha * 0.25;
        ctx.fill();
        ctx.globalAlpha = alpha;
      }
      ctx.restore();
    };

    const frame = (now: number) => {
      raf = window.requestAnimationFrame(frame);
      const { sanctuary: s, selectedZodiacId: selected } = stateRef.current;
      ctx.fillStyle = '#040817';
      ctx.fillRect(0, 0, w, h);

      // Background stars
      for (const star of stars) {
        const tw = reduced ? 1 : 0.55 + 0.45 * Math.sin(now / 900 + star.tw);
        ctx.globalAlpha = 0.35 + 0.5 * tw;
        ctx.fillStyle = '#dbeafe';
        ctx.beginPath();
        ctx.arc(star.x * w, star.y * h, star.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      const cx = w / 2;
      const cy = h / 2;
      const ringR = Math.min(w, h) * 0.36;

      // Outer orbit ring
      ctx.strokeStyle = 'rgba(252, 211, 77, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.14)';
      ctx.beginPath();
      ctx.arc(cx, cy, ringR * 0.72, 0, Math.PI * 2);
      ctx.stroke();

      // The whole zodiac ring drifts very slowly (one turn every ~2 minutes).
      const ringSpin = reduced ? 0 : (now / 120000) * Math.PI * 2;
      spinRef.current = ringSpin;

      // Orbiting planets for tiers >=3 on that zodiac
      const seasonIdNow = seasonZodiacIdForDate(new Date());
      ZODIACS.forEach((zodiac, index) => {
        const angle = (index / 12) * Math.PI * 2 - Math.PI / 2 + ringSpin;
        const x = cx + Math.cos(angle) * ringR;
        const y = cy + Math.sin(angle) * ringR;
        const tier = s.zodiacTiers[zodiac.id] ?? 0;
        const isSeason = zodiac.id === seasonIdNow;
        const isSelected = selected === zodiac.id;

        ctx.save();
        ctx.globalAlpha = 0.35 + tier * 0.13;
        const scale = 86 + tier * 5;
        drawConstellation(x, y, scale, zodiac.id, 0.35 + tier * 0.13, isSelected || isSeason);

        // Planet orbiting a Tier>=3 zodiac
        if (tier >= 3 && !reduced) {
          const orbitA = now / 2400 + index;
          const px = x + Math.cos(orbitA) * 26;
          const py = y + Math.sin(orbitA) * 15;
          ctx.fillStyle = zodiac.color;
          ctx.beginPath();
          ctx.arc(px, py, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
        if (isSeason) {
          ctx.fillStyle = '#fcd34d';
          ctx.font = 'bold 13px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('♛', x, y - scale * 0.36);
        }
        ctx.font = `${isSelected ? '700' : '600'} ${Math.max(9, Math.min(13, w / 42))}px sans-serif`;
        ctx.fillStyle = isSelected ? '#fcd34d' : '#e2e8f0';
        ctx.textAlign = 'center';
        ctx.fillText(`${zodiac.glyph} ${s.locale === 'vi' ? zodiac.nameVi : zodiac.nameEn}`, x, y + scale * 0.42);
        if (tier > 0) {
          ctx.fillStyle = '#fcd34d';
          ctx.font = '11px sans-serif';
          ctx.fillText('★'.repeat(Math.min(5, tier)), x, y + scale * 0.42 + 14);
        }
        ctx.restore();
      });

      // ── Central Astral Orrery: a black hole. Pure void inside — made visible
      //    only by the light its event horizon bends around the edge — with loose
      //    satellites (dust, rocks, planets, stars, a neutron star) in orbit. ──
      const TAU = Math.PI * 2;
      const base = Math.min(w, h);
      const orreryR = base * 0.095;
      const spin = reduced ? 0 : now / 1000;
      const holeR = orreryR * 0.72;

      // 1) Nebula clouds
      const nebula = ctx.createRadialGradient(cx, cy, holeR * 1.1, cx, cy, orreryR * 4.6);
      nebula.addColorStop(0, 'rgba(167, 139, 250, 0.30)');
      nebula.addColorStop(0.3, 'rgba(56, 189, 248, 0.15)');
      nebula.addColorStop(0.62, 'rgba(125, 211, 252, 0.07)');
      nebula.addColorStop(1, 'rgba(4, 8, 23, 0)');
      ctx.fillStyle = nebula;
      ctx.beginPath();
      ctx.arc(cx, cy, orreryR * 4.6, 0, TAU);
      ctx.fill();

      // 2) The cloud of light the horizon bends around its edge
      const rim = ctx.createRadialGradient(cx, cy, holeR * 0.9, cx, cy, holeR * 2.5);
      rim.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
      rim.addColorStop(0.17, 'rgba(253, 230, 138, 0.7)');
      rim.addColorStop(0.42, 'rgba(167, 139, 250, 0.24)');
      rim.addColorStop(1, 'rgba(4, 8, 23, 0)');
      ctx.fillStyle = rim;
      ctx.beginPath();
      ctx.arc(cx, cy, holeR * 2.5, 0, TAU);
      ctx.fill();

      // 3) The void itself — absolutely nothing inside
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.arc(cx, cy, holeR, 0, TAU);
      ctx.fill();

      // 4) Photon ring — the last sliver of light scraping the horizon
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.98)';
      ctx.lineWidth = 1.7;
      ctx.shadowColor = '#fef3c7';
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(cx, cy, holeR + 1.1, 0, TAU);
      ctx.stroke();
      ctx.restore();
      ctx.shadowBlur = 0;

      // 5) Loose satellites: dust motes, rocks, planets, stars, one neutron star.
      const orbiters = [
        { r: 1.45, speed: 0.82, size: 1.5, color: '#64748b', kind: 'dust' },
        { r: 1.75, speed: -0.54, size: 2.6, color: '#a8a29e', kind: 'rock' },
        { r: 2.05, speed: 0.44, size: 4.4, color: '#7dd3fc', kind: 'planet' },
        { r: 2.32, speed: -0.35, size: 1.4, color: '#cbd5e1', kind: 'dust' },
        { r: 2.6, speed: 0.3, size: 5.2, color: '#c084fc', kind: 'planet' },
        { r: 2.88, speed: -0.25, size: 2.1, color: '#e2e8f0', kind: 'star' },
        { r: 3.15, speed: 0.2, size: 1.5, color: '#94a3b8', kind: 'dust' },
        { r: 3.42, speed: -0.17, size: 4.8, color: '#34d399', kind: 'planet' },
        { r: 2.5, speed: 0.38, size: 3.2, color: '#fcd34d', kind: 'star' },
        { r: 3.05, speed: -0.22, size: 3.4, color: '#f472b6', kind: 'neutron' },
        { r: 3.7, speed: 0.14, size: 2.4, color: '#bae6fd', kind: 'star' },
        { r: 1.95, speed: -0.47, size: 1.3, color: '#94a3b8', kind: 'dust' },
      ];

      orbiters.forEach((o, i) => {
        const a = spin * o.speed + i * 1.73;
        const x = cx + Math.cos(a) * orreryR * o.r;
        const y = cy + Math.sin(a) * orreryR * o.r * 0.44;

        if (o.kind === 'star') {
          const tw = reduced ? 1 : 0.45 + 0.55 * Math.abs(Math.sin(now / 380 + i));
          ctx.globalAlpha = tw;
          ctx.shadowColor = o.color;
          ctx.shadowBlur = 8;
          ctx.fillStyle = o.color;
          ctx.beginPath();
          ctx.arc(x, y, o.size, 0, TAU);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.globalAlpha = 1;
          return;
        }

        if (o.kind === 'neutron') {
          // Tiny blazing core with two opposed beams sweeping around.
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(reduced ? 0 : spin * 1.8 + i);
          ctx.globalAlpha = 0.7;
          ctx.strokeStyle = o.color;
          ctx.lineWidth = 1.4;
          ctx.shadowColor = o.color;
          ctx.shadowBlur = 8;
          ctx.beginPath();
          ctx.moveTo(-o.size * 6, 0);
          ctx.lineTo(o.size * 6, 0);
          ctx.stroke();
          ctx.restore();
          ctx.shadowBlur = 0;
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(x, y, o.size * 0.9, 0, TAU);
          ctx.fill();
          return;
        }

        if (o.kind === 'planet') {
          const pg = ctx.createRadialGradient(x - o.size * 0.35, y - o.size * 0.35, 1, x, y, o.size);
          pg.addColorStop(0, '#ffffff');
          pg.addColorStop(0.4, o.color);
          pg.addColorStop(1, '#0b1226');
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.arc(x, y, o.size, 0, TAU);
          ctx.fill();
          return;
        }

        if (o.kind === 'rock') {
          ctx.fillStyle = o.color;
          ctx.beginPath();
          ctx.arc(x, y, o.size, 0, TAU);
          ctx.fill();
          ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
          ctx.beginPath();
          ctx.arc(x - o.size * 0.3, y - o.size * 0.3, o.size * 0.4, 0, TAU);
          ctx.fill();
          return;
        }

        ctx.globalAlpha = 0.7;
        ctx.fillStyle = o.color;
        ctx.beginPath();
        ctx.arc(x, y, o.size, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      });

      // Tier badge in the corner so it never collides with the zodiac ring
      const badge = s.locale === 'vi' ? `✦ Thiên Cầu ${s.orreryTier}` : `✦ Orrery ${s.orreryTier}`;
      ctx.font = '700 12px sans-serif';
      const badgeW = ctx.measureText(badge).width + 18;
      ctx.fillStyle = 'rgba(4, 8, 23, 0.78)';
      if (typeof ctx.roundRect === 'function') {
        ctx.beginPath();
        ctx.roundRect(10, 10, badgeW, 24, 12);
        ctx.fill();
      } else {
        ctx.fillRect(10, 10, badgeW, 24);
      }
      ctx.strokeStyle = 'rgba(252, 211, 77, 0.55)';
      ctx.lineWidth = 1;
      if (typeof ctx.roundRect === 'function') {
        ctx.beginPath();
        ctx.roundRect(10, 10, badgeW, 24, 12);
        ctx.stroke();
      }
      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'left';
      ctx.fillText(badge, 19, 26);
      ctx.textAlign = 'center';
    };
    raf = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, []);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const ringR = Math.min(rect.width, rect.height) * 0.36;
    let nearest: { id: string; d: number } | null = null;
    ZODIACS.forEach((zodiac, index) => {
      const angle = (index / 12) * Math.PI * 2 - Math.PI / 2 + spinRef.current;
      const zx = cx + Math.cos(angle) * ringR;
      const zy = cy + Math.sin(angle) * ringR;
      const d = Math.hypot(zx - x, zy - y);
      if (!nearest || d < nearest.d) nearest = { id: zodiac.id, d };
    });
    if (nearest && (nearest as { d: number }).d < 92) {
      onSelectZodiac((nearest as { id: string }).id);
    }
  };

  return (
    <div ref={wrapRef} className="aa-sanctuary-wrap" onDoubleClick={() => onHarvestReady?.()}>
      <canvas ref={canvasRef} className="aa-sanctuary-canvas" onClick={handleClick} aria-label="Celestial Dome" />
    </div>
  );
}
