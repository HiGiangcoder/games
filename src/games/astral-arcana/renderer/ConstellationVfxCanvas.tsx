import { useEffect, useRef } from 'react';
import { ZODIAC_BY_ID } from '../data/zodiacs';
import type { AspectHit, PlacedCard, SpreadDef } from '../engine/types';

interface ConstellationVfxCanvasProps {
  spread: SpreadDef;
  placed: PlacedCard[];
  aspects: AspectHit[];
  active: boolean;
  nodesPx: Map<number, { x: number; y: number }>;
}

export function ConstellationVfxCanvas({ spread, placed, aspects, active, nodesPx }: ConstellationVfxCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const started = performance.now();
    let raf = 0;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const draw = (now: number) => {
      const t = (now - started) / 1600;
      ctx.clearRect(0, 0, rect.width, rect.height);
      if (t >= 1) return;
      const alpha = Math.sin(Math.min(1, t) * Math.PI);

      const hasEclipse = aspects.some((a) => a.kind === 'eclipse');
      const hasTrine = aspects.some((a) => a.kind === 'trine');
      const hasCross = aspects.some((a) => a.kind === 'grandCross');

      if (hasEclipse) {
        ctx.save();
        ctx.globalAlpha = alpha * 0.55;
        ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
        ctx.fillRect(0, 0, rect.width, rect.height);
        const cx = rect.width / 2;
        const cy = rect.height / 2;
        const r = Math.min(rect.width, rect.height) * (0.12 + t * 0.3);
        ctx.fillStyle = '#020617';
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fcd34d';
        ctx.lineWidth = 5;
        ctx.shadowColor = '#a78bfa';
        ctx.shadowBlur = 28;
        ctx.beginPath();
        ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Leyline beams
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = hasCross ? '#67e8f9' : '#fcd34d';
      ctx.lineWidth = 2.2;
      ctx.shadowColor = '#fcd34d';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      for (const [a, b] of spread.edges) {
        const pa = nodesPx.get(a);
        const pb = nodesPx.get(b);
        if (!pa || !pb) continue;
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
      }
      ctx.stroke();
      ctx.restore();

      if (hasTrine) {
        const trine = aspects.find((a) => a.kind === 'trine');
        if (trine) {
          const pts = trine.nodes.map((n) => nodesPx.get(n)).filter(Boolean) as Array<{ x: number; y: number }>;
          if (pts.length >= 3) {
            ctx.save();
            ctx.globalAlpha = alpha * 0.8;
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 3;
            ctx.shadowColor = '#fbbf24';
            ctx.shadowBlur = 16;
            ctx.beginPath();
            pts.forEach((pt, i) => {
              if (i === 0) ctx.moveTo(pt.x, pt.y);
              else ctx.lineTo(pt.x, pt.y);
            });
            ctx.closePath();
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // Constellation bursts at placed nodes
      for (const placedCard of placed) {
        const zodiac = placedCard.card.zodiacId ? ZODIAC_BY_ID[placedCard.card.zodiacId] : undefined;
        if (!zodiac) continue;
        const centre = nodesPx.get(placedCard.nodeId);
        if (!centre) continue;
        const scale = 74;
        const pts = zodiac.stars.map((s) => ({
          x: centre.x + (s.x - 0.5) * scale,
          y: centre.y + (s.y - 0.5) * scale * 0.68,
          r: (s.r ?? 2) * 1.1,
        }));
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = zodiac.color;
        ctx.lineWidth = 1.4;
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
          ctx.arc(pt.x, pt.y, Math.max(1.6, pt.r), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      if (!reduced) raf = window.requestAnimationFrame(draw);
    };

    raf = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(raf);
  }, [active, aspects, nodesPx, placed, spread]);

  if (!active) return null;
  return <canvas ref={(el) => { wrapRef.current = el; canvasRef.current = el; }} className="aa-vfx-canvas" aria-hidden="true" />;
}
