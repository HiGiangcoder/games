import { useEffect, useRef, type MutableRefObject } from 'react';

interface WaveformCanvasProps {
  levelRef: MutableRefObject<number>;
  active: boolean;
  combo?: number;
  accentColor?: string;
  targetEnvelope?: number[];
  className?: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  hue: string;
}

function buildTargetCurve(length: number, seed: number): number[] {
  return Array.from({ length }, (_, index) => {
    const base = 0.22 + 0.38 * Math.abs(Math.sin(index * 0.34 + seed));
    const fade = Math.sin((index / (length - 1)) * Math.PI);
    return Math.max(0.08, base * fade + 0.08);
  });
}

/**
 * 60fps Canvas 2D voice stage: gold model intonation on top, live cyan voice
 * waveform in the middle, and star particles that react to combo energy.
 */
export function WaveformCanvas({
  levelRef,
  active,
  combo = 0,
  accentColor = '#7dd3fc',
  targetEnvelope,
  className,
}: WaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef(active);
  const comboRef = useRef(combo);
  const curveRef = useRef<number[]>([]);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    comboRef.current = combo;
  }, [combo]);

  useEffect(() => {
    curveRef.current = targetEnvelope && targetEnvelope.length > 6
      ? targetEnvelope.map((value) => Math.min(1, Math.max(0.05, value)))
      : buildTargetCurve(64, 1.7);
  }, [targetEnvelope]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    const samples = new Array<number>(72).fill(0);
    const particles: Particle[] = [];
    let raf = 0;
    let lastFrame = performance.now();
    let spawnAccumulator = 0;

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = wrap.getBoundingClientRect();
      width = Math.max(240, rect.width);
      height = Math.max(110, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);

    const spawn = (cx: number, cy: number, energy: number) => {
      const count = Math.min(3, 1 + Math.floor(energy * 3));
      for (let i = 0; i < count; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 12 + Math.random() * 46 * (0.4 + energy);
        particles.push({
          x: cx + (Math.random() - 0.5) * 28,
          y: cy + (Math.random() - 0.5) * 18,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 12,
          life: 0,
          maxLife: 0.5 + Math.random() * 0.8,
          size: 1 + Math.random() * 2.4,
          hue: Math.random() > 0.5 ? accentColor : '#fcd34d',
        });
      }
      if (particles.length > 170) particles.splice(0, particles.length - 170);
    };

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastFrame) / 1000);
      lastFrame = now;
      const t = now / 1000;
      ctx.clearRect(0, 0, width, height);

      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, 'rgba(9, 18, 44, 0.82)');
      bg.addColorStop(0.55, 'rgba(5, 11, 30, 0.9)');
      bg.addColorStop(1, 'rgba(3, 7, 20, 0.96)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Distant stars
      ctx.save();
      for (let i = 0; i < 34; i += 1) {
        const sx = ((i * 73.7) % width + Math.sin(t * 0.2 + i) * 2) % width;
        const sy = ((i * 41.3) % (height * 0.6) + 4) % (height * 0.6);
        const twinkle = 0.15 + 0.45 * (0.5 + 0.5 * Math.sin(t * 1.4 + i * 2.1));
        ctx.globalAlpha = twinkle;
        ctx.fillStyle = i % 5 === 0 ? '#fcd34d' : '#dbeafe';
        ctx.beginPath();
        ctx.arc(sx, sy, i % 7 === 0 ? 1.4 : 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      const midY = height * 0.58;
      const target = curveRef.current;
      const pad = Math.max(16, width * 0.035);
      const usable = width - pad * 2;

      // Gold model intonation curve
      ctx.save();
      ctx.strokeStyle = 'rgba(252, 211, 77, 0.62)';
      ctx.lineWidth = 2;
      ctx.shadowColor = 'rgba(252, 211, 77, 0.35)';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      for (let i = 0; i < target.length; i += 1) {
        const x = pad + (i / Math.max(1, target.length - 1)) * usable;
        const y = midY - 30 - target[i] * (height * 0.26) + Math.sin(t * 0.9 + i * 0.18) * 1.6;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = 'rgba(252, 211, 77, 0.12)';
      ctx.lineTo(pad + usable, midY - 22);
      ctx.lineTo(pad, midY - 22);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Read the live level and shift the sample history
      const level = activeRef.current ? Math.min(1, levelRef.current * 1.25) : 0.035;
      samples.push(level);
      samples.shift();

      const energy = samples.reduce((sum, value) => sum + value, 0) / samples.length;
      ctx.save();
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.shadowColor = accentColor;
      ctx.shadowBlur = activeRef.current ? 18 : 8;
      ctx.beginPath();
      for (let i = 0; i < samples.length; i += 1) {
        const x = pad + (i / (samples.length - 1)) * usable;
        const wave =
          Math.sin(t * 7.5 + i * 0.62) * 0.55 +
          Math.sin(t * 13.2 + i * 1.13) * 0.3 +
          Math.sin(t * 3.1 + i * 0.24) * 0.4;
        const amplitude = samples[i] * (height * 0.28) * (0.35 + Math.abs(wave));
        const y = midY + wave * amplitude;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      // Centre glow line
      ctx.save();
      ctx.globalAlpha = activeRef.current ? 0.3 + energy * 0.7 : 0.18;
      const glow = ctx.createLinearGradient(0, 0, width, 0);
      glow.addColorStop(0, 'rgba(125, 211, 252, 0)');
      glow.addColorStop(0.5, accentColor);
      glow.addColorStop(1, 'rgba(125, 211, 252, 0)');
      ctx.strokeStyle = glow;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad, midY);
      ctx.lineTo(width - pad, midY);
      ctx.stroke();
      ctx.restore();

      // Combo particles
      spawnAccumulator += dt * (activeRef.current ? 5 + comboRef.current * 0.9 + energy * 24 : 1.2);
      if (spawnAccumulator >= 1) {
        const spawnCount = Math.floor(spawnAccumulator);
        spawnAccumulator -= spawnCount;
        for (let i = 0; i < spawnCount; i += 1) {
          spawn(width / 2 + Math.sin(t * 0.7) * usable * 0.18, midY, energy);
        }
      }

      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const particle = particles[i];
        particle.life += dt;
        if (particle.life >= particle.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;
        particle.vy += 18 * dt;
        const alpha = 1 - particle.life / particle.maxLife;
        ctx.globalAlpha = alpha * 0.9;
        ctx.fillStyle = particle.hue;
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, particle.size * (0.5 + alpha), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [accentColor, levelRef]);

  return (
    <div ref={wrapRef} className={`ev-waveform ${className ?? ''}`.trim()} aria-hidden="true">
      <canvas ref={canvasRef} />
      {combo > 1 && <span className="ev-combo-float">×{combo} combo</span>}
    </div>
  );
}
