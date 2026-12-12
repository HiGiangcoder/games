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

      // Orbiting planets for tiers >=3 on that zodiac
      const seasonIdNow = seasonZodiacIdForDate(new Date());
      ZODIACS.forEach((zodiac, index) => {
        const angle = (index / 12) * Math.PI * 2 - Math.PI / 2;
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

      // Central Astral Orrery
      const orreryPulse = reduced ? 1 : 1 + Math.sin(now / 1600) * 0.03;
      const orreryR = Math.min(w, h) * 0.115 * orreryPulse;
      const grad = ctx.createRadialGradient(cx - orreryR * 0.3, cy - orreryR * 0.3, 2, cx, cy, orreryR * 1.5);
      grad.addColorStop(0, '#fef3c7');
      grad.addColorStop(0.55, '#b45309');
      grad.addColorStop(1, '#451a03');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, orreryR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fcd34d';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#fff7ed';
      ctx.font = `700 ${Math.max(11, orreryR * 0.42)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('✦', cx, cy + orreryR * 0.16);
      ctx.font = `600 ${Math.max(9, orreryR * 0.34)}px sans-serif`;
      ctx.fillStyle = '#fde68a';
      ctx.fillText(`Orrery ${s.orreryTier}`, cx, cy + orreryR + 16);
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
      const angle = (index / 12) * Math.PI * 2 - Math.PI / 2;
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
