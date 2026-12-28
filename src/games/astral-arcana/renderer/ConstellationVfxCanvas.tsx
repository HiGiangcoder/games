import { useEffect, useRef } from 'react';
import { ZODIAC_BY_ID } from '../data/zodiacs';
import type { PlacedCard, SpreadDef } from '../engine/types';
import type { CascadeStep } from '../engine/cascade';

interface ConstellationVfxCanvasProps {
  spread: SpreadDef;
  placed: PlacedCard[];
  steps: CascadeStep[];
  currentIndex: number;
  active: boolean;
  nodesPx: Map<number, { x: number; y: number }>;
}

interface BgStar {
  x: number;
  y: number;
  r: number;
  tw: number;
}

const CARD_DRAW_MS = 240;

/**
 * Plays the celestial VFX for whatever cascade step is on screen: each card draws
 * its real constellation, then the aspect that fires gets its own spectacle.
 */
export function ConstellationVfxCanvas({
  spread,
  placed,
  steps,
  currentIndex,
  active,
  nodesPx,
}: ConstellationVfxCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const startRef = useRef(0);
  const starsRef = useRef<BgStar[]>([]);
  const shootingRef = useRef<{ t0: number; x: number; y: number; vx: number; vy: number } | null>(null);

  useEffect(() => {
    startRef.current = performance.now();
    shootingRef.current = null;
  }, [currentIndex]);

  useEffect(() => {
    if (!active || currentIndex < 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const step = steps[currentIndex];
    if (!step) return;

    const cardByNode = new Map<number, PlacedCard>(placed.map((p) => [p.nodeId, p]));
    let W = 0;
    let H = 0;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      W = rect.width;
      H = rect.height;
      canvas.width = Math.max(1, Math.round(W * dpr));
      canvas.height = Math.max(1, Math.round(H * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);

    if (starsRef.current.length === 0) {
      starsRef.current = Array.from({ length: 70 }, (_, i) => ({
        x: ((i * 97) % 1000) / 1000,
        y: ((i * 61) % 1000) / 1000,
        r: 0.5 + ((i * 13) % 9) / 9,
        tw: i * 0.9,
      }));
    }

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    const stepStart = startRef.current;

    const drawConstellation = (
      cx: number,
      cy: number,
      scale: number,
      zodiacId: string,
      progress: number,
      color: string,
    ) => {
      const zodiac = ZODIAC_BY_ID[zodiacId];
      if (!zodiac) return;
      const pts = zodiac.stars.map((s) => ({
        x: cx + (s.x - 0.5) * scale,
        y: cy + (s.y - 0.5) * scale * 0.68,
        r: (s.r ?? 2) * (scale / 90),
      }));
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.shadowColor = color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      const total = zodiac.lines.length;
      const shown = Math.ceil(total * progress);
      for (let i = 0; i < shown; i++) {
        const [a, b] = zodiac.lines[i];
        const pa = pts[a];
        const pb = pts[b];
        if (!pa || !pb) continue;
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
      const starCount = Math.ceil(pts.length * progress);
      for (let i = 0; i < starCount; i++) {
        const pt = pts[i];
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1.6, pt.r), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.35;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(3, pt.r * 2.4), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    };

    const nodeCentre = (id: number) => nodesPx.get(id) ?? { x: W / 2, y: H / 2 };

    const draw = (now: number) => {
      raf = window.requestAnimationFrame(draw);
      const elapsed = Math.max(0, now - stepStart);
      ctx.clearRect(0, 0, W, H);

      // Ambient starfield
      for (const star of starsRef.current) {
        const tw = reduced ? 1 : 0.5 + 0.5 * Math.sin(now / 850 + star.tw);
        ctx.globalAlpha = 0.25 + 0.4 * tw;
        ctx.fillStyle = '#dbeafe';
        ctx.beginPath();
        ctx.arc(star.x * W, star.y * H, star.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Occasional shooting star
      if (!reduced) {
        if (!shootingRef.current && Math.random() < 0.006) {
          shootingRef.current = {
            t0: now,
            x: Math.random() * W * 0.7,
            y: Math.random() * H * 0.4,
            vx: 3.2 + Math.random() * 2,
            vy: 1.5 + Math.random(),
          };
        }
        const shot = shootingRef.current;
        if (shot) {
          const age = now - shot.t0;
          if (age > 1400) shootingRef.current = null;
          else {
            const x = shot.x + shot.vx * age;
            const y = shot.y + shot.vy * age;
            const fade = 1 - age / 1400;
            const grad = ctx.createLinearGradient(x - 70 * fade, y - 34 * fade, x, y);
            grad.addColorStop(0, 'rgba(255,255,255,0)');
            grad.addColorStop(1, `rgba(255,255,255,${0.85 * fade})`);
            ctx.strokeStyle = grad;
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(x - 70 * fade, y - 34 * fade);
            ctx.lineTo(x, y);
            ctx.stroke();
          }
        }
      }

      if (step.kind === 'card') {
        const centre = nodeCentre(step.nodeId);
        const progress = reduced ? 1 : Math.min(1, elapsed / CARD_DRAW_MS);
        const placedCard = cardByNode.get(step.nodeId);
        const zodiacId = placedCard?.card.zodiacId;
        if (zodiacId) {
          const zodiac = ZODIAC_BY_ID[zodiacId];
          drawConstellation(centre.x, centre.y, 96, zodiacId, progress, zodiac?.color ?? '#fcd34d');
        }
        // Landing burst
        const burst = Math.max(0, 1 - elapsed / 420);
        if (burst > 0) {
          ctx.save();
          ctx.globalAlpha = burst * 0.8;
          ctx.strokeStyle = '#fef3c7';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(centre.x, centre.y, Math.max(0, (1 - burst) * 70 + 12), 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        return;
      }

      if (step.kind === 'aspect') {
        const aspect = step.aspect;
        const p = reduced ? 1 : Math.min(1, elapsed / 620);
        ctx.save();

        if (aspect.id === 'conjunction') {
          const nodes = aspect.nodes.slice(0, 6);
          ctx.strokeStyle = '#fcd34d';
          ctx.lineWidth = 3;
          ctx.shadowColor = '#fcd34d';
          ctx.shadowBlur = 18;
          ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(elapsed / 90));
          ctx.beginPath();
          for (let i = 0; i + 1 < nodes.length; i += 2) {
            const a = nodeCentre(nodes[i]);
            const b = nodeCentre(nodes[i + 1]);
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
          }
          ctx.stroke();
        } else if (aspect.id === 'trine') {
          const pts = aspect.nodes.map(nodeCentre);
          if (pts.length >= 3) {
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 4;
            ctx.shadowColor = '#fbbf24';
            ctx.shadowBlur = 22;
            ctx.beginPath();
            const segments = pts.length;
            for (let i = 0; i < segments; i++) {
              const a = pts[i];
              const b = pts[(i + 1) % segments];
              const seg = Math.max(0, Math.min(1, p * segments - i));
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(a.x + (b.x - a.x) * seg, a.y + (b.y - a.y) * seg);
            }
            ctx.stroke();
            // Elemental rain
            ctx.shadowBlur = 0;
            ctx.fillStyle = '#fde68a';
            for (let i = 0; i < 26; i++) {
              const seed = (i * 53) % 100;
              const x = ((seed / 100) * W + elapsed * 0.03 * (i % 3)) % W;
              const y = ((i * 37) % 100) / 100 * H;
              ctx.globalAlpha = 0.5 * (1 - p);
              ctx.fillRect(x, y, 2, 6);
            }
          }
        } else if (aspect.id === 'eclipse-perfect' || aspect.id === 'broken-scale') {
          const cx = W / 2;
          const cy = H / 2;
          ctx.globalAlpha = Math.min(0.72, p * 1.2);
          ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
          ctx.fillRect(0, 0, W, H);
          const r = Math.min(W, H) * (0.1 + p * 0.42);
          ctx.globalAlpha = 1 - p * 0.4;
          ctx.strokeStyle = '#fcd34d';
          ctx.lineWidth = 6;
          ctx.shadowColor = '#a78bfa';
          ctx.shadowBlur = 34;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = '#a78bfa';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, cy, r + 12 + p * 40, 0, Math.PI * 2);
          ctx.stroke();
        } else if (aspect.id === 'triad') {
          const cx = W / 2;
          const cy = H / 2;
          const r = Math.min(W, H) * 0.34;
          ctx.translate(cx, cy);
          ctx.rotate(reduced ? 0 : (elapsed / 900) * Math.PI * 2);
          ctx.strokeStyle = '#7dd3fc';
          ctx.lineWidth = 3;
          ctx.shadowColor = '#7dd3fc';
          ctx.shadowBlur = 18;
          ctx.globalAlpha = p;
          ctx.beginPath();
          ctx.ellipse(0, 0, r, r * 0.42, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = '#fcd34d';
          ctx.beginPath();
          ctx.ellipse(0, 0, r * 0.7, r * 0.7, Math.PI / 4, 0, Math.PI * 2);
          ctx.stroke();
        } else if (aspect.id === 'grand-cross') {
          const colors = ['#fb7185', '#34d399', '#7dd3fc', '#a78bfa'];
          colors.forEach((color, i) => {
            const y = (i + 0.5) * (H / 4);
            const sweep = reduced ? W : (p * 1.6 - i * 0.12) * W;
            const grad = ctx.createLinearGradient(0, 0, Math.max(0, sweep), 0);
            grad.addColorStop(0, `${color}00`);
            grad.addColorStop(0.6, `${color}66`);
            grad.addColorStop(1, `${color}00`);
            ctx.fillStyle = grad;
            ctx.globalAlpha = 0.75;
            ctx.fillRect(0, y - H / 9, Math.max(0, sweep), H / 4.5);
          });
          ctx.globalAlpha = 1;
        }

        ctx.restore();
        return;
      }

      if (step.kind === 'objective') {
        const p = Math.min(1, elapsed / 500);
        ctx.save();
        ctx.strokeStyle = '#86efac';
        ctx.lineWidth = 3;
        ctx.shadowColor = '#86efac';
        ctx.shadowBlur = 22;
        ctx.globalAlpha = 1 - p * 0.5;
        ctx.beginPath();
        ctx.arc(W / 2, H / 2, 30 + p * 140, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    };

    raf = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, [active, currentIndex, steps, nodesPx, placed, spread]);

  if (!active) return null;
  return <canvas ref={canvasRef} className="aa-vfx-canvas" aria-hidden="true" />;
}
