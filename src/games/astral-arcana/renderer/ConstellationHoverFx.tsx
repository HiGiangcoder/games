import { useEffect, useRef } from 'react';
import { ZODIAC_BY_ID } from '../data/zodiacs';
import type { HandCard } from '../engine/types';

export interface HoverAnchor {
  uid: string;
  x: number;
  y: number;
  card: HandCard;
}

interface ConstellationHoverFxProps {
  anchor: HoverAnchor | null;
}

interface Trail extends HoverAnchor {
  born: number;
}

const FADE_IN_MS = 420;
const HOLD_MS = 520;
const FADE_OUT_MS = 720;
const TOTAL_LIFE_MS = FADE_IN_MS + HOLD_MS + FADE_OUT_MS;

/**
 * A soft, wide constellation bloom that follows the pointer over a card and
 * dissolves when it leaves (or when the pointer moves to another card).
 * Works for every card kind: zodiacs draw their real stars, Majors/Omens burst.
 */
export function ConstellationHoverFx({ anchor }: ConstellationHoverFxProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const anchorRef = useRef<HoverAnchor | null>(null);
  const trailsRef = useRef<Trail[]>([]);
  const lastAnchorRef = useRef<HoverAnchor | null>(null);

  anchorRef.current = anchor;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let width = 0;
    let height = 0;
    let currentStart = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);

    const drawEntry = (entry: HoverAnchor, age: number, alpha: number) => {
      if (alpha <= 0.01) return;
      const { x, y, card } = entry;
      const zodiac = card.zodiacId ? ZODIAC_BY_ID[card.zodiacId] : undefined;
      const accent = zodiac?.color ?? '#fcd34d';
      const grow = reduced ? 0 : Math.min(1, age / 900);
      const span = Math.min(width, height);
      const radius = span * 0.52 + grow * 70;

      // Wide, gentle halo — big enough to reach the edges of the stage, never noisy.
      const halo = ctx.createRadialGradient(x, y, 12, x, y, radius);
      halo.addColorStop(0, hexA(accent, 0.26 * alpha));
      halo.addColorStop(0.4, hexA(accent, 0.11 * alpha));
      halo.addColorStop(0.75, hexA(accent, 0.04 * alpha));
      halo.addColorStop(1, hexA(accent, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();

      // Slow ripple leaving the card.
      const ripple = Math.min(1, age / 1400);
      ctx.strokeStyle = hexA(accent, (1 - ripple) * 0.3 * alpha);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(x, y, 40 + ripple * span * 0.55, 0, Math.PI * 2);
      ctx.stroke();

      // Drawn large so the stars spill out from behind the card instead of hiding under it.
      if (zodiac) {
        drawConstellation(ctx, zodiac.stars, zodiac.lines, x, y, span * 0.62, accent, alpha * 0.72);
      } else {
        drawBurst(ctx, x, y, span * 0.3, accent, alpha * 0.7);
      }
    };

    const frame = (now: number) => {
      raf = window.requestAnimationFrame(frame);
      ctx.clearRect(0, 0, width, height);

      const current = anchorRef.current;
      const uid = current?.uid ?? null;
      const prev = lastAnchorRef.current;

      if (uid !== (prev?.uid ?? null)) {
        if (prev) {
          // Hand the previous card over to the fade-out list so it dissolves in place.
          trailsRef.current.push({ ...prev, born: now });
        }
        lastAnchorRef.current = current;
        currentStart = now;
      }

      trailsRef.current = trailsRef.current.filter((trail) => now - trail.born < TOTAL_LIFE_MS);
      for (const trail of trailsRef.current) {
        const age = now - trail.born;
        const fadeStart = FADE_IN_MS + HOLD_MS;
        const alpha = age < fadeStart ? 1 : Math.max(0, 1 - (age - fadeStart) / FADE_OUT_MS);
        drawEntry(trail, age, alpha * 0.75);
      }

      if (current) {
        drawEntry(current, now - currentStart, Math.min(1, (now - currentStart) / FADE_IN_MS));
      }
    };

    raf = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, []);

  // Always mounted so the last trail can finish fading after the pointer leaves.
  return <canvas ref={canvasRef} className="aa-hover-fx" aria-hidden="true" />;
}

function hexA(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return `rgba(252, 211, 77, ${alpha})`;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function drawConstellation(
  ctx: CanvasRenderingContext2D,
  stars: readonly { x: number; y: number; r?: number }[],
  lines: readonly [number, number][],
  cx: number,
  cy: number,
  scale: number,
  color: string,
  alpha: number,
) {
  const pts = stars.map((s) => ({
    x: cx + (s.x - 0.5) * scale,
    y: cy + (s.y - 0.5) * scale * 0.68,
    r: (s.r ?? 2) * (scale / 85),
  }));
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.8;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  for (const [a, b] of lines) {
    const pa = pts[a];
    const pb = pts[b];
    if (!pa || !pb) continue;
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
  for (const pt of pts) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, Math.max(1.6, pt.r), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha * 0.35;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, Math.max(3.4, pt.r * 2.4), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = alpha;
  }
  ctx.restore();
}

function drawBurst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  alpha: number,
) {
  ctx.save();
  ctx.globalAlpha = alpha * 0.8;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const inner = radius * 0.28;
    const outer = i % 2 === 0 ? radius : radius * 0.62;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
