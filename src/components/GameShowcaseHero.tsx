import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type TouchEvent,
} from 'react';
import { Link } from 'react-router-dom';
import { CATEGORY_LABELS, getAllGames } from '@/games/registry';
import { useHiddenGameIds } from '@/lib/gameVisibility';
import type { GameDefinition } from '@/games/types';
import { isAmbientActive, subscribeAmbient } from '@/lib/ambientMotion';
import './GameShowcaseHero.css';

const AUTO_ADVANCE_MS = 4500;
const TRANSITION_MS = 420;
const FRAME_INTERVAL_MS = 48; // ~21fps: enough for slow twinkle/drift, much lighter on CPU/GPU

interface TwinkleStar {
  x: number;
  y: number;
  r: number;
  baseAlpha: number;
  phase: number;
  speed: number;
  color: string;
  sparkle: boolean;
}

interface DustMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  color: string;
}

interface MicroMeteor {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  length: number;
  nextSpawnAt: number;
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Soft filmic exponential tone-mapping so bright galactic clouds stay lush without clipping flat white. */
function tonemap(x: number): number {
  return Math.round(255 * (1 - Math.exp(-Math.max(0, x))));
}

/** Smooth 2D value noise + fBm using a deterministic permutation table (zero grid artifacts). */
function createNoise2D(seed: number) {
  const rand = seededRandom(seed);
  const perm = new Uint8Array(512);
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i += 1) {
    perm[i] = i;
    vals[i] = rand();
  }
  for (let i = 255; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = perm[i];
    perm[i] = perm[j];
    perm[j] = tmp;
  }
  for (let i = 0; i < 256; i += 1) {
    perm[i + 256] = perm[i];
  }

  const noise = (x: number, y: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
    const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const X = xi & 255;
    const Y = yi & 255;

    const aa = vals[perm[perm[X] + Y]];
    const ba = vals[perm[perm[X + 1] + Y]];
    const ab = vals[perm[perm[X] + Y + 1]];
    const bb = vals[perm[perm[X + 1] + Y + 1]];

    const x1 = aa + u * (ba - aa);
    const x2 = ab + u * (bb - ab);
    return x1 + v * (x2 - x1);
  };

  const fbm = (x: number, y: number, octaves: number): number => {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i += 1) {
      sum += amp * noise(x * freq, y * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2.04;
    }
    return sum / norm;
  };

  return { fbm };
}

/** Draw a glowing 4-point diffraction supergiant star. */
function drawSparkleStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  alpha: number,
  wave: number,
) {
  const haloR = r * (3.4 + 1.3 * wave);
  const halo = ctx.createRadialGradient(x, y, 0, x, y, haloR);
  halo.addColorStop(0, color);
  halo.addColorStop(0.28, color);
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = alpha * 0.28;
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, haloR, 0, Math.PI * 2);
  ctx.fill();

  const arm = r * (3.2 + 2.0 * wave);
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.8;
  ctx.globalAlpha = alpha * 0.58;
  ctx.beginPath();
  ctx.moveTo(x - arm, y);
  ctx.lineTo(x + arm, y);
  ctx.moveTo(x, y - arm);
  ctx.lineTo(x, y + arm);
  ctx.stroke();

  const diag = arm * 0.38;
  ctx.lineWidth = 0.5;
  ctx.globalAlpha = alpha * 0.28;
  ctx.beginPath();
  ctx.moveTo(x - diag, y - diag);
  ctx.lineTo(x + diag, y + diag);
  ctx.moveTo(x - diag, y + diag);
  ctx.lineTo(x + diag, y - diag);
  ctx.stroke();
  ctx.restore();
}

/**
 * Bake an organic, painterly Milky Way galaxy using procedural domain-warped fBm clouds
 * (no blobby circles or stiff geometric lines) + 680 density-clustered pinpoint stars
 * onto ONE lightweight offscreen canvas.
 */
function bakeMilkyWayBackdrop(width: number, height: number): {
  backdrop: HTMLCanvasElement;
  twinkleStars: TwinkleStar[];
  dustMotes: DustMote[];
} {
  const offscreen = document.createElement('canvas');
  offscreen.width = width;
  offscreen.height = height;
  const ctx = offscreen.getContext('2d');
  const rand = seededRandom(20261219);
  const { fbm } = createNoise2D(73311);

  const starColors = [
    '#f0f9ff',
    '#e0f2fe',
    '#bae6fd',
    '#93c5fd',
    '#e0f2fe',
    '#ddd6fe',
    '#bae6fd',
    '#fef3c7',
  ];
  const twinkleStars: TwinkleStar[] = [];
  const dustMotes: DustMote[] = [];

  if (!ctx) {
    return { backdrop: offscreen, twinkleStars, dustMotes };
  }

  // 1. Render velvety domain-warped fBm Milky Way onto a compact buffer (~300x112) then upscale smoothly
  const nw = Math.min(300, Math.max(120, Math.round(width * 0.36)));
  const nh = Math.min(112, Math.max(56, Math.round(height * 0.36)));
  const nebCanvas = document.createElement('canvas');
  nebCanvas.width = nw;
  nebCanvas.height = nh;
  const nebCtx = nebCanvas.getContext('2d');
  const densityGrid = new Float32Array(nw * nh);

  const aspect = width / Math.max(1, height);
  // Sweeps gracefully upward from lower-left through center toward upper-right
  const planeAngle = 0.175;
  const cosP = Math.cos(planeAngle);
  const sinP = Math.sin(planeAngle);

  if (nebCtx) {
    const img = nebCtx.createImageData(nw, nh);
    const data = img.data;

    for (let py = 0; py < nh; py += 1) {
      const v = py / Math.max(1, nh - 1);
      const ny = v - 0.5;
      for (let px = 0; px < nw; px += 1) {
        const u = px / Math.max(1, nw - 1);
        const nx = (u - 0.5) * aspect;

        // Rotate into galactic coordinates (gx along the band, gy perpendicular to the band)
        const gx = nx * cosP - ny * sinP;
        const gy = nx * sinP + ny * cosP;

        // Gentle organic arch + domain-warped cosmic turbulence (zero geometric lines or circles)
        const arch = -0.055 * Math.cos(gx * 0.95) + 0.03 * Math.sin(gx * 1.6);
        const warpX = fbm(gx * 1.3 + 3.7, gy * 2.1 + 1.4, 3) - 0.5;
        const warpY = fbm(gx * 1.5 - 4.2, gy * 2.3 + 8.1, 3) - 0.5;

        const d = gy + arch + warpY * 0.14;
        const cloud = fbm(gx * 1.55 + warpX * 1.15 + 12.4, gy * 3.1 + warpY * 1.05 + 5.2, 4);
        const fine = fbm(gx * 3.4 - warpY * 0.95 + 24.8, gy * 6.2 + warpX * 0.95 + 11.7, 4);
        const veil = fbm(gx * 0.9 + 7.1, gy * 1.7 - 3.3, 3);

        // Crisp dark velvet space corners with a luminous sweeping galactic river across the middle
        const outerHalo = Math.exp(-(d * d) / (2 * 0.29 * 0.29));
        const midBand = Math.exp(-(d * d) / (2 * 0.155 * 0.155));
        const coreBand = Math.exp(-(d * d) / (2 * 0.08 * 0.08));

        // Warm Sagittarius galactic core bulge softly glowing right-of-center
        const bx = (u - 0.64) * 1.65;
        const by = (v - 0.43) * 2.15;
        const bulge = Math.exp(-(bx * bx + by * by) * 1.7);

        const outerGlow =
          outerHalo * (0.26 + 0.74 * smoothstep(0.24, 0.84, cloud * 0.75 + veil * 0.35));
        const cloudGlow =
          midBand * smoothstep(0.28, 0.85, cloud * 0.68 + fine * 0.46) * (0.76 + 0.42 * bulge);
        const brightCore =
          (coreBand * 0.58 + bulge * midBand * 0.65) *
          Math.pow(smoothstep(0.32, 0.87, cloud * 0.54 + fine * 0.56), 1.4);

        // Delicate H-II amethyst nebula hints tucked naturally in sparse knots
        const roseF = fbm(gx * 2.4 + 35.1 + warpX * 0.7, gy * 4.2 + 16.8, 3);
        const roseGlow = midBand * smoothstep(0.58, 0.84, roseF) * smoothstep(0.35, 0.78, cloud);

        // Feathery branching Great Rift dust filaments weaving organically inside the luminous river
        const riftField = fbm(gx * 2.3 + warpX * 1.55 + 48.2, gy * 5.2 + warpY * 1.45 + 19.3, 4);
        const riftVein = 1 - Math.abs(riftField * 2 - 1);
        const riftMask =
          Math.exp(-((d - 0.01) * (d - 0.01)) / (2 * 0.095 * 0.095)) *
          smoothstep(0.5, 0.92, riftVein) *
          smoothstep(0.26, 0.75, fbm(gx * 1.2 + 9.4, gy * 2.4 + 4.1, 3));
        const dustAtten = 1 - riftMask * 0.78;

        // Deep midnight-navy matched to site --bg-base (#040817) & --bg-surface (#0b142d)
        let r = 0.014 + (1 - u) * 0.003;
        let g = 0.028 + (1 - Math.abs(v - 0.5)) * 0.008;
        let b = 0.078 + (1 - Math.abs(v - 0.5)) * 0.024 + u * 0.012;

        // Layer 1: Quiet nocturnal royal-navy & muted cosmic indigo outer arm
        const violetShift = smoothstep(0.34, 0.78, veil);
        r += outerGlow * (0.024 + violetShift * 0.075);
        g += outerGlow * (0.062 + (1 - violetShift) * 0.048);
        b += outerGlow * (0.22 + violetShift * 0.08);

        // Layer 2: Soft starlight sapphire & deep sky-cyan billowing clouds (site blue theme)
        r += cloudGlow * 0.095 * dustAtten;
        g += cloudGlow * 0.24 * dustAtten;
        b += cloudGlow * 0.48 * dustAtten;

        // Layer 3: Subtle muted starlight-ice & faint warm core mist (restrained, never bright white)
        r += brightCore * 0.34 * dustAtten;
        g += brightCore * 0.28 * dustAtten;
        b += brightCore * 0.24 * dustAtten;

        // Layer 4: Whisper of deep cosmic amethyst in sparse pockets
        r += roseGlow * 0.16 * dustAtten;
        g += roseGlow * 0.045 * dustAtten;
        b += roseGlow * 0.18 * dustAtten;

        const idx = (py * nw + px) * 4;
        data[idx] = tonemap(r);
        data[idx + 1] = tonemap(g);
        data[idx + 2] = tonemap(b);
        data[idx + 3] = 255;

        densityGrid[py * nw + px] = clamp01(
          (outerGlow * 0.24 + cloudGlow * 0.85 + brightCore * 0.95) * dustAtten,
        );
      }
    }

    nebCtx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(nebCanvas, 0, 0, width, height);
  }

  const sampleDensity = (x: number, y: number): number => {
    const gx = Math.min(nw - 1, Math.max(0, Math.floor((x / width) * nw)));
    const gy = Math.min(nh - 1, Math.max(0, Math.floor((y / height) * nh)));
    return densityGrid[gy * nw + gx];
  };

  // 2. Dense pinpoint galactic starfield clustered organically inside the bright Milky Way clouds
  let placedCluster = 0;
  let attempts = 0;
  while (placedCluster < 580 && attempts < 4600) {
    attempts += 1;
    const x = rand() * width;
    const y = rand() * height;
    const dens = sampleDensity(x, y);
    if (rand() > dens * 1.25 + 0.03) continue;

    placedCluster += 1;
    const r = 0.22 + Math.pow(rand(), 2.8) * 0.78;
    const alpha = 0.16 + dens * 0.42 + rand() * 0.24;
    ctx.fillStyle = starColors[Math.floor(rand() * starColors.length)];
    ctx.globalAlpha = Math.min(0.84, alpha);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Deep-space outer-field pinpoint stars so dark velvet corners sparkle subtly too
  for (let i = 0; i < 160; i += 1) {
    const x = rand() * width;
    const y = rand() * height;
    const r = 0.24 + Math.pow(rand(), 2.6) * 0.7;
    ctx.fillStyle = starColors[Math.floor(rand() * starColors.length)];
    ctx.globalAlpha = 0.14 + rand() * 0.42;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 3. Live twinkling foreground stars + 9 subtle 4-point diffraction stars
  let placedTwinkle = 0;
  let twAttempts = 0;
  while (placedTwinkle < 60 && twAttempts < 650) {
    twAttempts += 1;
    const x = 6 + rand() * Math.max(1, width - 12);
    const y = 6 + rand() * Math.max(1, height - 12);
    const dens = sampleDensity(x, y);
    if (placedTwinkle < 46 && rand() > dens * 1.22 + 0.12) continue;

    const sparkle = placedTwinkle < 9;
    twinkleStars.push({
      x,
      y,
      r: sparkle ? 1.25 + rand() * 0.6 : 0.6 + rand() * 0.8,
      baseAlpha: sparkle ? 0.72 : 0.36 + rand() * 0.38,
      phase: rand() * Math.PI * 2,
      speed: 0.85 + rand() * 1.9,
      color: starColors[Math.floor(rand() * starColors.length)],
      sparkle,
    });
    placedTwinkle += 1;
  }

  // 4. Gentle drifting cosmic stardust motes gliding parallel to the upward-right galactic river
  const driftAngle = -planeAngle;
  const cosD = Math.cos(driftAngle);
  const sinD = Math.sin(driftAngle);
  for (let i = 0; i < 20; i += 1) {
    const x = rand() * width;
    const y = height * (0.18 + rand() * 0.68);
    const driftSpeed = 3.0 + rand() * 5.6;
    dustMotes.push({
      x,
      y,
      vx: cosD * driftSpeed,
      vy: sinD * driftSpeed,
      r: 0.58 + rand() * 0.95,
      alpha: 0.22 + rand() * 0.38,
      color: i % 3 === 0 ? '#fde68a' : i % 3 === 1 ? '#bae6fd' : '#e9d5ff',
    });
  }

  return { backdrop: offscreen, twinkleStars, dustMotes };
}

function MilkyWayCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = 1;
    let height = 1;
    let baked = bakeMilkyWayBackdrop(1, 1);
    let rafId = 0;
    let lastDrawAt = 0;
    let lastFrameAt = performance.now();
    let disposed = false;
    let inView = typeof IntersectionObserver === 'undefined';
    let ambientActive = isAmbientActive();

    const meteor: MicroMeteor = {
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 0.7,
      length: 48,
      nextSpawnAt: performance.now() + 2800 + Math.random() * 3600,
    };

    const drawStaticOnly = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(baked.backdrop, 0, 0, width, height);
      for (const star of baked.twinkleStars) {
        ctx.fillStyle = star.color;
        ctx.globalAlpha = star.baseAlpha;
        ctx.beginPath();
        ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
        ctx.fill();
        if (star.sparkle) {
          drawSparkleStar(ctx, star.x, star.y, star.r, star.color, star.baseAlpha, 0.65);
        }
      }
      ctx.globalAlpha = 1;
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(1, rect.width);
      const cssH = Math.max(1, rect.height);
      const scale = Math.min(1, 900 / cssW);
      const nextW = Math.max(1, Math.round(cssW * scale));
      const nextH = Math.max(1, Math.round(cssH * scale));
      if (Math.abs(nextW - width) <= 1 && Math.abs(nextH - height) <= 1) return;
      width = nextW;
      height = nextH;
      canvas.width = width;
      canvas.height = height;
      baked = bakeMilkyWayBackdrop(width, height);
      lastDrawAt = 0;
      if (reducedMotion || !ambientActive) drawStaticOnly();
    };

    const drawFrame = (now: number) => {
      rafId = 0;
      if (disposed || document.hidden || reducedMotion || !inView) return;

      if (now - lastDrawAt < FRAME_INTERVAL_MS && lastDrawAt > 0) {
        rafId = window.requestAnimationFrame(drawFrame);
        return;
      }
      const dtSec = Math.min(0.1, Math.max(0.001, (now - lastFrameAt) / 1000));
      lastFrameAt = now;
      lastDrawAt = now;

      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(baked.backdrop, 0, 0, width, height);

      const timeSec = now * 0.001;

      // Drifting luminous cosmic stardust
      for (const mote of baked.dustMotes) {
        mote.x += mote.vx * dtSec;
        mote.y += mote.vy * dtSec;
        if (mote.x > width + 8 || mote.y < -8) {
          mote.x = -6 + Math.random() * width * 0.22;
          mote.y = height * (0.25 + Math.random() * 0.72);
        }
        ctx.fillStyle = mote.color;
        ctx.globalAlpha = mote.alpha;
        ctx.beginPath();
        ctx.arc(mote.x, mote.y, mote.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Live twinkling stars & glowing 4-point diffraction supergiants
      for (const star of baked.twinkleStars) {
        const wave = 0.5 + 0.5 * Math.sin(timeSec * star.speed + star.phase);
        const alpha = star.baseAlpha * (0.34 + 0.66 * wave);
        ctx.fillStyle = star.color;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(star.x, star.y, star.r * (0.85 + 0.25 * wave), 0, Math.PI * 2);
        ctx.fill();

        if (star.sparkle) {
          drawSparkleStar(ctx, star.x, star.y, star.r, star.color, alpha, wave);
        }
      }

      // Occasional subtle micro-meteor gliding across the cosmos
      if (!meteor.active && now >= meteor.nextSpawnAt && width > 120) {
        const angle = 0.28 + Math.random() * 0.22;
        const speed = 250 + Math.random() * 140;
        meteor.active = true;
        meteor.x = width * (0.28 + Math.random() * 0.52);
        meteor.y = height * (0.05 + Math.random() * 0.34);
        meteor.vx = Math.cos(angle) * speed;
        meteor.vy = Math.sin(angle) * speed;
        meteor.life = 0;
        meteor.maxLife = 0.55 + Math.random() * 0.35;
        meteor.length = 42 + Math.random() * 34;
      }

      if (meteor.active) {
        meteor.life += dtSec;
        meteor.x += meteor.vx * dtSec;
        meteor.y += meteor.vy * dtSec;
        const progress = meteor.life / meteor.maxLife;
        if (progress >= 1) {
          meteor.active = false;
          meteor.nextSpawnAt = now + 5600 + Math.random() * 6000;
        } else {
          const fade = Math.sin(progress * Math.PI);
          const speed = Math.hypot(meteor.vx, meteor.vy) || 1;
          const tx = meteor.x - (meteor.vx / speed) * meteor.length;
          const ty = meteor.y - (meteor.vy / speed) * meteor.length;
          const grad = ctx.createLinearGradient(meteor.x, meteor.y, tx, ty);
          grad.addColorStop(0, `rgba(255, 255, 255, ${(0.88 * fade).toFixed(3)})`);
          grad.addColorStop(0.35, `rgba(186, 230, 253, ${(0.48 * fade).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
          ctx.save();
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.3;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(meteor.x, meteor.y);
          ctx.lineTo(tx, ty);
          ctx.stroke();
          ctx.restore();
        }
      }

      ctx.globalAlpha = 1;
      if (ambientActive) rafId = window.requestAnimationFrame(drawFrame);
    };

    const startLoop = () => {
      if (disposed || reducedMotion || document.hidden || !inView || !ambientActive || rafId !== 0)
        return;
      lastFrameAt = performance.now();
      lastDrawAt = 0;
      rafId = window.requestAnimationFrame(drawFrame);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        startLoop();
      }
    };

    resize();
    drawStaticOnly();
    if (!reducedMotion) startLoop();

    // Ambient motion is frozen at rest: draw one static frame and stop the loop.
    const unsubscribeAmbient = subscribeAmbient((next) => {
      ambientActive = next;
      if (next) {
        startLoop();
      } else if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    });

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            resize();
            if (!reducedMotion) startLoop();
          })
        : null;
    resizeObserver?.observe(canvas);

    // Stop rendering entirely while the hero is scrolled out of view.
    const viewObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              inView = Boolean(entries[0]?.isIntersecting);
              if (inView) {
                startLoop();
              } else if (rafId !== 0) {
                window.cancelAnimationFrame(rafId);
                rafId = 0;
              }
            },
            { rootMargin: '160px' },
          )
        : null;
    viewObserver?.observe(canvas);

    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      unsubscribeAmbient();
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      viewObserver?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} className="gsh-milkyway-canvas" aria-hidden="true" />;
}

/**
 * Scores belong to the games, not the hub: the hero shows only discovery copy
 * (title/tagline/tags), never a player's numbers.
 */
function getGameHighlight(_game: GameDefinition): string | null {
  return null;
}

interface SlideContentProps {
  game: GameDefinition;
  phase: 'idle' | 'enter' | 'exit';
  direction: 1 | -1;
}

function SlideContent({ game, phase, direction }: SlideContentProps) {
  const highlight = getGameHighlight(game);
  const supports1v1 =
    game.tags.includes('1v1') ||
    game.tags.includes('multiplayer') ||
    game.description.toLowerCase().includes('1v1');

  const dirClass = direction === 1 ? 'gsh-dir-next' : 'gsh-dir-prev';
  const phaseClass =
    phase === 'enter'
      ? `gsh-slide-enter ${dirClass}`
      : phase === 'exit'
        ? `gsh-slide-exit ${dirClass}`
        : '';

  return (
    <div
      className={`gsh-slide ${phaseClass}`}
      style={{ '--slide-accent': game.accentColor } as CSSProperties}
      aria-hidden={phase === 'exit' || undefined}
    >
      <div className="gsh-copy">
        <h2 className="gsh-title">{game.title}</h2>
        <p className="gsh-tagline">{game.tagline}</p>
        <p className="gsh-desc">{game.description}</p>

        <div className="gsh-meta-row">
          {highlight && <span className="gsh-highlight">{highlight}</span>}
          {supports1v1 && <span className="gsh-meta-chip">⚔️ 1v1 Ready</span>}
          {game.supportsTouch && <span className="gsh-meta-chip">📱 Touch Friendly</span>}
          {game.tags
            .filter((tag) => tag !== 'flagship')
            .slice(0, 3)
            .map((tag) => (
              <span key={tag} className="gsh-tag">
                #{tag}
              </span>
            ))}
        </div>
      </div>

      <div className="gsh-action">
        <div className="gsh-emblem" aria-hidden="true">
          <span className="gsh-emblem-orbit" />
          <span className="gsh-emblem-icon">{game.icon}</span>
        </div>
        <Link
          to={`/play/${game.id}`}
          className="btn btn-primary gsh-cta"
          tabIndex={phase === 'exit' ? -1 : undefined}
        >
          Play {game.title} →
        </Link>
      </div>
    </div>
  );
}

interface SlideTransitionState {
  currentIndex: number;
  prevIndex: number | null;
  direction: 1 | -1;
  transitionKey: number;
}

export function GameShowcaseHero() {
  const { hiddenIds } = useHiddenGameIds();
  const games = useMemo(
    () =>
      getAllGames().filter(
        (g) => (g.status ?? 'playable') !== 'coming-soon' && !hiddenIds.has(g.id),
      ),
    [hiddenIds],
  );
  const [slideState, setSlideState] = useState<SlideTransitionState>({
    currentIndex: 0,
    prevIndex: null,
    direction: 1,
    transitionKey: 0,
  });
  const [hoverPaused, setHoverPaused] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const [tabHidden, setTabHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden,
  );
  const [ambientActive, setAmbientActive] = useState(isAmbientActive);

  // Auto-rotation is part of the ambient show: it stops as soon as the hub
  // goes quiet, so an idle tab performs zero carousel work.
  const paused = hoverPaused || focusPaused || tabHidden || !ambientActive;
  const count = games.length;
  const safeIndex = count > 0 ? slideState.currentIndex % count : 0;
  const activeGame = games[safeIndex];
  const prevGame =
    slideState.prevIndex !== null && slideState.prevIndex !== safeIndex
      ? games[slideState.prevIndex % count]
      : null;

  const remainingRef = useRef(AUTO_ADVANCE_MS);
  const startedAtRef = useRef(0);
  const activeKeyRef = useRef(0);
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    const onVisChange = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  useEffect(() => subscribeAmbient(setAmbientActive), []);

  const transitionTo = useCallback(
    (targetIndex: number, explicitDir?: 1 | -1) => {
      if (count <= 1) return;
      const nextIdx = ((targetIndex % count) + count) % count;
      setSlideState((prev) => {
        if (prev.currentIndex === nextIdx) return prev;
        const inferredDir: 1 | -1 =
          explicitDir ??
          (nextIdx > prev.currentIndex
            ? 1
            : nextIdx < prev.currentIndex
              ? -1
              : 1);
        return {
          currentIndex: nextIdx,
          prevIndex: prev.currentIndex,
          direction: inferredDir,
          transitionKey: prev.transitionKey + 1,
        };
      });
    },
    [count],
  );

  const goNext = useCallback(() => {
    if (count <= 1) return;
    setSlideState((prev) => ({
      currentIndex: (prev.currentIndex + 1) % count,
      prevIndex: prev.currentIndex,
      direction: 1,
      transitionKey: prev.transitionKey + 1,
    }));
  }, [count]);

  const goPrev = useCallback(() => {
    if (count <= 1) return;
    setSlideState((prev) => ({
      currentIndex: (prev.currentIndex - 1 + count) % count,
      prevIndex: prev.currentIndex,
      direction: -1,
      transitionKey: prev.transitionKey + 1,
    }));
  }, [count]);

  // Clear outgoing slide after crossfade completes
  useEffect(() => {
    if (slideState.prevIndex === null) return;
    const clearTimer = window.setTimeout(() => {
      setSlideState((prev) => (prev.prevIndex === null ? prev : { ...prev, prevIndex: null }));
    }, TRANSITION_MS);
    return () => window.clearTimeout(clearTimer);
  }, [slideState.transitionKey, slideState.prevIndex]);

  // Auto-advance timer synchronized with the CSS pill progress bar (never double-skips on fire)
  useEffect(() => {
    if (activeKeyRef.current !== slideState.transitionKey) {
      activeKeyRef.current = slideState.transitionKey;
      remainingRef.current = AUTO_ADVANCE_MS;
    }
    if (paused || count <= 1) return;

    let fired = false;
    startedAtRef.current = performance.now();
    const waitMs = Math.max(120, remainingRef.current);

    const timer = window.setTimeout(() => {
      fired = true;
      setSlideState((prev) => ({
        currentIndex: (prev.currentIndex + 1) % count,
        prevIndex: prev.currentIndex,
        direction: 1,
        transitionKey: prev.transitionKey + 1,
      }));
    }, waitMs);

    return () => {
      window.clearTimeout(timer);
      // Only preserve remaining time when paused mid-slide (never after timer already fired)
      if (!fired) {
        const elapsed = performance.now() - startedAtRef.current;
        remainingRef.current = Math.max(120, remainingRef.current - elapsed);
      }
    };
  }, [paused, count, slideState.transitionKey]);

  const handleFocusCapture = useCallback((e: FocusEvent<HTMLElement>) => {
    if (e.target instanceof HTMLElement && e.target.matches(':focus-visible')) {
      setFocusPaused(true);
    }
  }, []);

  const handleBlurCapture = useCallback((e: FocusEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setFocusPaused(false);
    }
  }, []);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      }
    },
    [goNext, goPrev],
  );

  const handleTouchStart = useCallback((e: TouchEvent<HTMLElement>) => {
    if (e.touches.length === 1) {
      touchStartXRef.current = e.touches[0].clientX;
    }
  }, []);

  const handleTouchEnd = useCallback(
    (e: TouchEvent<HTMLElement>) => {
      if (touchStartXRef.current === null || e.changedTouches.length === 0) return;
      const dx = e.changedTouches[0].clientX - touchStartXRef.current;
      touchStartXRef.current = null;
      if (Math.abs(dx) >= 48) {
        if (dx < 0) goNext();
        else goPrev();
      }
    },
    [goNext, goPrev],
  );

  if (!activeGame) return null;

  return (
    <section
      className="gsh-showcase"
      style={{ '--gsh-accent': activeGame.accentColor } as CSSProperties}
      aria-label="Arcade game catalog showcase"
      aria-roledescription="carousel"
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onFocusCapture={handleFocusCapture}
      onBlurCapture={handleBlurCapture}
      onKeyDown={handleKeyDown}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <MilkyWayCanvas />
      <div className="gsh-accent-veil" aria-hidden="true" />

      <div className="gsh-inner">
        <div className="gsh-top-bar">
          <div className="gsh-badges">
            <span className="gsh-badge-primary">✦ Arcade Showcase</span>
            <span key={activeGame.category} className="gsh-badge-cat">
              {CATEGORY_LABELS[activeGame.category]}
            </span>
            {activeGame.status === 'beta' && <span className="gsh-badge-beta">Beta</span>}
          </div>

          {count > 1 && (
            <div className="gsh-nav">
              <span className="gsh-counter" aria-live="polite">
                {safeIndex + 1} / {count}
              </span>
              <button
                type="button"
                className="gsh-nav-btn"
                onClick={goPrev}
                aria-label="Previous game"
              >
                ‹
              </button>
              <button
                type="button"
                className="gsh-nav-btn"
                onClick={goNext}
                aria-label="Next game"
              >
                ›
              </button>
            </div>
          )}
        </div>

        <div className="gsh-stage">
          {prevGame && (
            <SlideContent
              key={`exit-${slideState.transitionKey}-${prevGame.id}`}
              game={prevGame}
              phase="exit"
              direction={slideState.direction}
            />
          )}
          <SlideContent
            key={`enter-${slideState.transitionKey}-${activeGame.id}`}
            game={activeGame}
            phase={slideState.transitionKey === 0 ? 'idle' : 'enter'}
            direction={slideState.direction}
          />
        </div>

        {count > 1 && (
          <div className="gsh-selector" role="tablist" aria-label="Choose showcased game">
            {games.map((game, idx) => {
              const isActive = idx === safeIndex;
              return (
                <button
                  key={game.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`gsh-pill ${isActive ? 'gsh-pill-active' : ''}`}
                  style={{ '--pill-accent': game.accentColor } as CSSProperties}
                  onClick={() => transitionTo(idx)}
                >
                  <span className="gsh-pill-icon" aria-hidden="true">
                    {game.icon}
                  </span>
                  <span className="gsh-pill-title">{game.title}</span>
                  {isActive && (
                    <span
                      key={`prog-${slideState.transitionKey}`}
                      className={`gsh-pill-progress ${paused ? 'gsh-pill-progress-paused' : ''}`}
                      style={{ animationDuration: `${AUTO_ADVANCE_MS}ms` }}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
