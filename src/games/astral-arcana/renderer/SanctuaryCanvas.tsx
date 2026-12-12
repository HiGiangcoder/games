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

      // ── Central Astral Orrery: halo, orbiting planets, armillary bands, radiant star ──
      const TAU = Math.PI * 2;
      const base = Math.min(w, h);
      const orreryR = base * 0.095;
      const spin = reduced ? 0 : now / 1000;

      // Soft aura behind the whole machine
      const halo = ctx.createRadialGradient(cx, cy, orreryR * 0.5, cx, cy, orreryR * 3.6);
      halo.addColorStop(0, 'rgba(252, 211, 77, 0.32)');
      halo.addColorStop(0.35, 'rgba(167, 139, 250, 0.13)');
      halo.addColorStop(1, 'rgba(4, 8, 23, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, orreryR * 3.6, 0, TAU);
      ctx.fill();

      // Orbit rings, each carrying its own planet
      const orbitRadii = [orreryR * 1.7, orreryR * 2.4, orreryR * 3.1];
      const planetColors = ['#fcd34d', '#7dd3fc', '#a78bfa'];
      orbitRadii.forEach((r, i) => {
        ctx.save();
        ctx.strokeStyle = `rgba(253, 230, 138, ${0.32 - i * 0.07})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(cx, cy, r, r * 0.44, spin * 0.06 + i * 0.7, 0, TAU);
        ctx.stroke();

        const a = spin * (0.55 + i * 0.3) + i * 2.1;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r * 0.44;
        ctx.fillStyle = planetColors[i];
        ctx.shadowColor = planetColors[i];
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(px, py, 3 + i * 0.8, 0, TAU);
        ctx.fill();
        ctx.restore();
      });

      // Rotating armillary bands
      ctx.save();
      ctx.translate(cx, cy);
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.rotate(spin * 0.35 + (i * Math.PI) / 3);
        ctx.strokeStyle = `rgba(125, 211, 252, ${0.5 - i * 0.13})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(0, 0, orreryR * (1.2 + i * 0.17), orreryR * (0.4 + i * 0.11), 0, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // Radiant central star with rays
      const pulse = reduced ? 1 : 1 + Math.sin(now / 900) * 0.07;
      const coreR = orreryR * pulse;
      const core = ctx.createRadialGradient(cx - coreR * 0.35, cy - coreR * 0.35, 1, cx, cy, coreR);
      core.addColorStop(0, '#ffffff');
      core.addColorStop(0.35, '#fde68a');
      core.addColorStop(0.75, '#f59e0b');
      core.addColorStop(1, '#7c2d12');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, TAU);
      ctx.fill();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(reduced ? 0 : now / 26000);
      ctx.strokeStyle = 'rgba(254, 243, 199, 0.75)';
      ctx.lineWidth = 1.6;
      ctx.shadowColor = '#fcd34d';
      ctx.shadowBlur = 14;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        const len = coreR * (i % 2 === 0 ? 2.05 : 1.45);
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * coreR * 1.08, Math.sin(a) * coreR * 1.08);
        ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
        ctx.stroke();
      }
      ctx.restore();
      ctx.shadowBlur = 0;

      // Twinkling sparkles orbiting the machine
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU + spin * 0.6;
        const r = orreryR * 2.75;
        const tw = reduced ? 1 : 0.35 + 0.65 * Math.abs(Math.sin(now / 480 + i));
        ctx.globalAlpha = tw;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.44, 1.5, 0, TAU);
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
