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
      w = Math.max(280, rect.width);
      h = Math.max(280, rect.height);
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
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
        ctx.fillText(`${zodiac.glyph} ${zodiac.nameEn}`, x, y + scale * 0.42);
        if (tier > 0) {
          ctx.fillStyle = '#fcd34d';
          ctx.font = '11px sans-serif';
          ctx.fillText('★'.repeat(Math.min(5, tier)), x, y + scale * 0.42 + 14);
        }
        ctx.restore();
      });

      // ── Central Astral Orrery: a black hole — nebula, bent spacetime, an
      //    accretion disk with its far side lensed up over the horizon, and
      //    debris/stars falling in orbit around it ──
      const TAU = Math.PI * 2;
      const base = Math.min(w, h);
      const orreryR = base * 0.095;
      const spin = reduced ? 0 : now / 1000;
      const holeR = orreryR * 0.66;
      const diskR = orreryR * 2.1;
      const tilt = -0.4;

      // 1) Nebula clouds
      const nebula = ctx.createRadialGradient(cx, cy, holeR * 0.7, cx, cy, orreryR * 4.4);
      nebula.addColorStop(0, 'rgba(167, 139, 250, 0.34)');
      nebula.addColorStop(0.3, 'rgba(56, 189, 248, 0.16)');
      nebula.addColorStop(0.65, 'rgba(125, 211, 252, 0.07)');
      nebula.addColorStop(1, 'rgba(4, 8, 23, 0)');
      ctx.fillStyle = nebula;
      ctx.beginPath();
      ctx.arc(cx, cy, orreryR * 4.4, 0, TAU);
      ctx.fill();

      // 2) Spacetime warp — rings squeezed toward the horizon
      ctx.save();
      ctx.translate(cx, cy);
      for (let i = 1; i <= 5; i++) {
        const r = holeR * (1.55 + i * 0.5);
        ctx.strokeStyle = `rgba(148, 163, 184, ${0.15 - i * 0.021})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(0, 0, r, r * (0.94 - i * 0.05), 0, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();

      // 3) Accretion disk (its middle is covered by the horizon below)
      const diskGradient = ctx.createLinearGradient(-diskR, 0, diskR, 0);
      diskGradient.addColorStop(0, 'rgba(251, 146, 60, 0.25)');
      diskGradient.addColorStop(0.35, 'rgba(253, 230, 138, 0.95)');
      diskGradient.addColorStop(0.5, 'rgba(255, 255, 255, 1)');
      diskGradient.addColorStop(0.65, 'rgba(253, 230, 138, 0.95)');
      diskGradient.addColorStop(1, 'rgba(167, 139, 250, 0.25)');
      const drawDiskArc = (start: number, end: number) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tilt);
        ctx.strokeStyle = diskGradient;
        ctx.lineWidth = holeR * 0.4;
        ctx.beginPath();
        ctx.ellipse(0, 0, diskR, diskR * 0.3, 0, start, end);
        ctx.stroke();
        ctx.restore();
      };
      ctx.shadowColor = '#fbbf24';
      ctx.shadowBlur = 26;
      drawDiskArc(0, TAU);
      ctx.shadowBlur = 0;

      // 4) Event horizon + photon ring
      ctx.save();
      ctx.fillStyle = '#010208';
      ctx.beginPath();
      ctx.arc(cx, cy, holeR, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 1.8;
      ctx.shadowColor = '#fcd34d';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(cx, cy, holeR + 1.6, 0, TAU);
      ctx.stroke();
      ctx.restore();
      ctx.shadowBlur = 0;

      // 5) Front of the disk passes in front of the horizon
      drawDiskArc(0, Math.PI);

      // 6) Far side of the disk, lensed up over the top of the hole
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(tilt * 0.35);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.lineWidth = holeR * 0.3;
      ctx.shadowColor = '#a78bfa';
      ctx.shadowBlur = 22;
      ctx.beginPath();
      ctx.ellipse(0, -holeR * 0.62, diskR * 0.98, diskR * 0.26, 0, Math.PI * 1.04, Math.PI * 1.96);
      ctx.stroke();
      ctx.restore();
      ctx.shadowBlur = 0;

      // 7) Debris falling around the hole
      const debris = [
        { r: 1.85, speed: 0.55, size: 3.6, color: '#a8a29e' },
        { r: 2.45, speed: -0.36, size: 2.8, color: '#d6d3d1' },
        { r: 3.15, speed: 0.26, size: 2.2, color: '#94a3b8' },
        { r: 2.15, speed: -0.46, size: 1.9, color: '#fcd34d' },
      ];
      debris.forEach((d, i) => {
        const a = spin * d.speed + i * 1.7;
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * orreryR * d.r, cy + Math.sin(a) * orreryR * d.r * 0.44, d.size, 0, TAU);
        ctx.fill();
      });

      // 8) Stars swept into orbit
      for (let i = 0; i < 9; i++) {
        const a = spin * (0.34 + i * 0.04) + i * 0.85;
        const r = orreryR * (1.65 + (i % 4) * 0.55);
        const tw = reduced ? 1 : 0.4 + 0.6 * Math.abs(Math.sin(now / 420 + i));
        ctx.globalAlpha = tw;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.44, 1.6, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Tier badge in the corner so it never collides with the zodiac ring
      const badge = `✦ Orrery ${s.orreryTier}`;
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
