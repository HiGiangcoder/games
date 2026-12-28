import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { createGameStorage } from '@/lib/storage';
import { GameHud } from '@/components/GameHud';
import { playSfx } from '@/lib/audioAssets';
import './Breakout.css';

type Phase = 'ready' | 'playing' | 'paused' | 'gameover';
type PowerKind = 'wide' | 'multi' | 'fire' | 'slow' | 'life';

interface Brick {
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  color: string;
}

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  attached: boolean;
}

interface PowerUp {
  x: number;
  y: number;
  vy: number;
  kind: PowerKind;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  life: number;
  text: string;
  color: string;
}

const LOGICAL_W = 760;
const LOGICAL_H = 520;
const BRICK_COLS = 11;
const BRICK_ROWS = 7;
const BRICK_GAP = 6;
const BRICK_MARGIN_X = 36;
const BRICK_TOP = 60;
const BRICK_W = (LOGICAL_W - BRICK_MARGIN_X * 2 - BRICK_GAP * (BRICK_COLS - 1)) / BRICK_COLS;
const BRICK_H = 22;
const PADDLE_Y = LOGICAL_H - 36;
const PADDLE_H = 14;
const BASE_PADDLE_W = 116;
const WIDE_PADDLE_W = 166;
const BALL_R = 7;
const BASE_SPEED = 360;
const BEST_STAGE_KEY = 'best-stage';

const ROW_COLORS = [
  '#f472b6',
  '#fb7185',
  '#fb923c',
  '#facc15',
  '#34d399',
  '#38bdf8',
  '#818cf8',
];

const POWER_META: Record<PowerKind, { label: string; color: string }> = {
  wide: { label: 'W', color: '#38bdf8' },
  multi: { label: 'M', color: '#c084fc' },
  fire: { label: 'F', color: '#fb923c' },
  slow: { label: 'S', color: '#34d399' },
  life: { label: '+', color: '#f472b6' },
};

// 0 = empty, 1 = normal, 2 = armored, 3 = gold
const LAYOUTS: number[][][] = [
  // Rainbow Wall
  [
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 2, 2, 2, 2, 2, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  // Twin Towers
  [
    [2, 2, 2, 2, 0, 3, 0, 2, 2, 2, 2],
    [1, 2, 2, 1, 0, 2, 0, 1, 2, 2, 1],
    [1, 1, 1, 1, 0, 2, 0, 1, 1, 1, 1],
    [1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1],
    [2, 1, 1, 2, 0, 1, 0, 2, 1, 1, 2],
    [1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 1],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  // Neon Diamond
  [
    [0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 2, 2, 2, 0, 0, 0, 0],
    [0, 0, 0, 2, 1, 3, 1, 2, 0, 0, 0],
    [0, 0, 2, 1, 1, 2, 1, 1, 2, 0, 0],
    [0, 0, 0, 2, 1, 1, 1, 2, 0, 0, 0],
    [0, 0, 0, 0, 2, 2, 2, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
  ],
  // Invader Crest
  [
    [0, 0, 2, 0, 0, 0, 0, 0, 2, 0, 0],
    [0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0],
    [0, 0, 2, 2, 2, 2, 2, 2, 2, 0, 0],
    [0, 2, 2, 3, 2, 2, 2, 3, 2, 2, 0],
    [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
    [2, 0, 1, 1, 1, 1, 1, 1, 1, 0, 2],
    [2, 0, 1, 0, 0, 0, 0, 0, 1, 0, 2],
  ],
  // Fortress Core
  [
    [3, 3, 2, 2, 2, 3, 2, 2, 2, 3, 3],
    [2, 1, 1, 1, 1, 2, 1, 1, 1, 1, 2],
    [2, 1, 3, 3, 1, 1, 1, 3, 3, 1, 2],
    [2, 1, 3, 2, 2, 2, 2, 2, 3, 1, 2],
    [2, 1, 1, 1, 1, 2, 1, 1, 1, 1, 2],
    [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  // Checkerboard
  [
    [3, 0, 2, 0, 3, 0, 3, 0, 2, 0, 3],
    [0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0],
    [2, 0, 1, 0, 3, 0, 3, 0, 1, 0, 2],
    [0, 1, 0, 2, 0, 3, 0, 2, 0, 1, 0],
    [1, 0, 2, 0, 1, 0, 1, 0, 2, 0, 1],
    [0, 1, 0, 1, 0, 2, 0, 1, 0, 1, 0],
    [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
  ],
];

const storage = createGameStorage('breakout');

function buildBricks(stage: number): Brick[] {
  const layout = LAYOUTS[(stage - 1) % LAYOUTS.length];
  const tier = Math.floor((stage - 1) / LAYOUTS.length);
  const bricks: Brick[] = [];
  for (let r = 0; r < BRICK_ROWS; r += 1) {
    for (let c = 0; c < BRICK_COLS; c += 1) {
      const baseHp = layout[r]?.[c] ?? 0;
      if (baseHp <= 0) continue;
      const maxHp = Math.min(3, baseHp + (tier > 0 && baseHp === 1 && r < 2 ? 1 : 0));
      bricks.push({
        x: BRICK_MARGIN_X + c * (BRICK_W + BRICK_GAP),
        y: BRICK_TOP + r * (BRICK_H + BRICK_GAP),
        w: BRICK_W,
        h: BRICK_H,
        hp: maxHp,
        maxHp,
        color: ROW_COLORS[r % ROW_COLORS.length],
      });
    }
  }
  return bricks;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function normalizeBallSpeed(ball: Ball, targetSpeed: number): void {
  const len = Math.hypot(ball.vx, ball.vy);
  if (len < 1e-4) {
    ball.vx = 0;
    ball.vy = -targetSpeed;
    return;
  }
  ball.vx = (ball.vx / len) * targetSpeed;
  ball.vy = (ball.vy / len) * targetSpeed;
}

interface SimState {
  phase: Phase;
  score: number;
  best: number;
  bestStage: number;
  lives: number;
  stage: number;
  combo: number;
  paddleX: number;
  paddleW: number;
  bricks: Brick[];
  balls: Ball[];
  powerUps: PowerUp[];
  particles: Particle[];
  floats: FloatingText[];
  wideTimer: number;
  fireTimer: number;
  slowTimer: number;
  bannerTimer: number;
  bannerText: string;
}

export default function Breakout() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const keysRef = useRef({ left: false, right: false });
  const pointerXRef = useRef<number | null>(null);

  const [phase, setPhase] = useState<Phase>('ready');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState<number>(() => storage.getHighScore());
  const [bestStage, setBestStage] = useState<number>(() => storage.get<number>(BEST_STAGE_KEY, 1));
  const [lives, setLives] = useState(3);
  const [stage, setStage] = useState(1);
  const [combo, setCombo] = useState(0);

  const simRef = useRef<SimState>({
    phase: 'ready',
    score: 0,
    best: storage.getHighScore(),
    bestStage: storage.get<number>(BEST_STAGE_KEY, 1),
    lives: 3,
    stage: 1,
    combo: 0,
    paddleX: LOGICAL_W / 2,
    paddleW: BASE_PADDLE_W,
    bricks: buildBricks(1),
    balls: [{ x: LOGICAL_W / 2, y: PADDLE_Y - BALL_R - 2, vx: 0, vy: 0, r: BALL_R, attached: true }],
    powerUps: [],
    particles: [],
    floats: [],
    wideTimer: 0,
    fireTimer: 0,
    slowTimer: 0,
    bannerTimer: 0,
    bannerText: '',
  });

  const syncHud = useCallback((s: SimState) => {
    setPhase(s.phase);
    setScore(s.score);
    setBest(s.best);
    setBestStage(s.bestStage);
    setLives(s.lives);
    setStage(s.stage);
    setCombo(s.combo);
  }, []);

  const currentBallSpeed = (s: SimState): number => {
    const base = BASE_SPEED + Math.min(200, (s.stage - 1) * 28);
    return s.slowTimer > 0 ? base * 0.68 : base;
  };

  const resetAttachedBall = useCallback((s: SimState) => {
    s.balls = [
      {
        x: s.paddleX,
        y: PADDLE_Y - BALL_R - 2,
        vx: 0,
        vy: 0,
        r: BALL_R,
        attached: true,
      },
    ];
  }, []);

  const startGame = useCallback(() => {
    const s = simRef.current;
    s.phase = 'playing';
    s.score = 0;
    s.lives = 3;
    s.stage = 1;
    s.combo = 0;
    s.paddleX = LOGICAL_W / 2;
    s.paddleW = BASE_PADDLE_W;
    s.bricks = buildBricks(1);
    s.powerUps = [];
    s.particles = [];
    s.floats = [];
    s.wideTimer = 0;
    s.fireTimer = 0;
    s.slowTimer = 0;
    s.bannerTimer = 1.6;
    s.bannerText = 'STAGE 1';
    pointerXRef.current = null;
    keysRef.current = { left: false, right: false };
    resetAttachedBall(s);
    syncHud(s);
    playSfx('start');
  }, [resetAttachedBall, syncHud]);

  const launchBalls = useCallback(() => {
    const s = simRef.current;
    if (s.phase === 'ready') {
      startGame();
    }
    if (s.phase !== 'playing') return;
    let launched = false;
    const speed = currentBallSpeed(s);
    for (const ball of s.balls) {
      if (ball.attached) {
        ball.attached = false;
        const spread = (Math.random() - 0.5) * 0.45;
        ball.vx = Math.sin(spread) * speed;
        ball.vy = -Math.cos(spread) * speed;
        launched = true;
      }
    }
    if (launched) playSfx('switch');
  }, [startGame]);

  const togglePause = useCallback(() => {
    const s = simRef.current;
    if (s.phase === 'playing') {
      s.phase = 'paused';
      syncHud(s);
      playSfx('click');
    } else if (s.phase === 'paused') {
      s.phase = 'playing';
      lastTimeRef.current = performance.now();
      syncHud(s);
      playSfx('click');
    }
  }, [syncHud]);

  const spawnParticles = (s: SimState, x: number, y: number, color: string, count: number) => {
    for (let i = 0; i < count; i += 1) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 190;
      s.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
        color,
        size: 2.5 + Math.random() * 3,
      });
    }
  };

  const applyPowerUp = useCallback(
    (s: SimState, kind: PowerKind) => {
      if (kind === 'wide') {
        s.wideTimer = 14;
        s.paddleW = WIDE_PADDLE_W;
      } else if (kind === 'fire') {
        s.fireTimer = 9;
      } else if (kind === 'slow') {
        s.slowTimer = 10;
        const target = currentBallSpeed(s);
        for (const b of s.balls) {
          if (!b.attached) normalizeBallSpeed(b, target);
        }
      } else if (kind === 'life') {
        s.lives = Math.min(6, s.lives + 1);
      } else if (kind === 'multi') {
        const speed = currentBallSpeed(s);
        const anchor = s.balls[0] ?? {
          x: s.paddleX,
          y: PADDLE_Y - BALL_R - 4,
          vx: 0,
          vy: -speed,
          r: BALL_R,
          attached: false,
        };
        const extras: Ball[] = [-0.42, 0.42].map((deltaAngle) => {
          const baseAng = Math.atan2(anchor.vx, -Math.abs(anchor.vy) || -1);
          const ang = clamp(baseAng + deltaAngle, -Math.PI * 0.38, Math.PI * 0.38);
          return {
            x: anchor.x,
            y: anchor.y,
            vx: Math.sin(ang) * speed,
            vy: -Math.max(speed * 0.35, Math.abs(Math.cos(ang) * speed)),
            r: BALL_R,
            attached: false,
          };
        });
        for (const extra of extras) normalizeBallSpeed(extra, speed);
        if (s.balls.length < 9) s.balls.push(...extras);
      }
      s.score += 50;
      s.floats.push({
        x: s.paddleX,
        y: PADDLE_Y - 22,
        vy: -55,
        life: 0.9,
        text: `+${kind.toUpperCase()}`,
        color: POWER_META[kind].color,
      });
      if (s.score > s.best && storage.saveHighScore(s.score)) {
        s.best = storage.getHighScore();
      }
      playSfx('collect');
    },
    [],
  );

  const stepSim = useCallback(
    (dt: number) => {
      const s = simRef.current;
      if (s.phase !== 'playing') return;

      let hudDirty = false;
      if (s.wideTimer > 0) {
        s.wideTimer = Math.max(0, s.wideTimer - dt);
        if (s.wideTimer === 0) s.paddleW = BASE_PADDLE_W;
      }
      if (s.fireTimer > 0) s.fireTimer = Math.max(0, s.fireTimer - dt);
      if (s.slowTimer > 0) {
        s.slowTimer = Math.max(0, s.slowTimer - dt);
        if (s.slowTimer === 0) {
          const target = currentBallSpeed(s);
          for (const b of s.balls) {
            if (!b.attached) normalizeBallSpeed(b, target);
          }
        }
      }
      if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt);

      // Paddle movement
      const moveDir = (keysRef.current.right ? 1 : 0) - (keysRef.current.left ? 1 : 0);
      if (moveDir !== 0) {
        pointerXRef.current = null;
        s.paddleX += moveDir * 520 * dt;
      } else if (pointerXRef.current !== null) {
        s.paddleX += (pointerXRef.current - s.paddleX) * Math.min(1, dt * 24);
      }
      s.paddleX = clamp(s.paddleX, s.paddleW / 2 + 8, LOGICAL_W - s.paddleW / 2 - 8);

      // Sub-step balls to avoid tunneling
      const subSteps = 3;
      const subDt = dt / subSteps;
      const targetSpeed = currentBallSpeed(s);

      for (let step = 0; step < subSteps; step += 1) {
        for (const ball of s.balls) {
          if (ball.attached) {
            ball.x = s.paddleX;
            ball.y = PADDLE_Y - ball.r - 2;
            continue;
          }

          ball.x += ball.vx * subDt;
          ball.y += ball.vy * subDt;

          // Wall bounces
          if (ball.x - ball.r < 0) {
            ball.x = ball.r;
            ball.vx = Math.abs(ball.vx);
            playSfx('tick');
          } else if (ball.x + ball.r > LOGICAL_W) {
            ball.x = LOGICAL_W - ball.r;
            ball.vx = -Math.abs(ball.vx);
            playSfx('tick');
          }
          if (ball.y - ball.r < 0) {
            ball.y = ball.r;
            ball.vy = Math.abs(ball.vy);
            playSfx('tick');
          }

          // Paddle bounce
          const padLeft = s.paddleX - s.paddleW / 2;
          const padRight = s.paddleX + s.paddleW / 2;
          if (
            ball.vy > 0 &&
            ball.y + ball.r >= PADDLE_Y &&
            ball.y - ball.r <= PADDLE_Y + PADDLE_H &&
            ball.x + ball.r >= padLeft &&
            ball.x - ball.r <= padRight
          ) {
            ball.y = PADDLE_Y - ball.r;
            const offset = clamp((ball.x - s.paddleX) / (s.paddleW / 2), -0.95, 0.95);
            const bounceAngle = offset * (Math.PI * 0.37);
            ball.vx = Math.sin(bounceAngle) * targetSpeed;
            ball.vy = -Math.cos(bounceAngle) * targetSpeed;
            s.combo = 0;
            hudDirty = true;
            spawnParticles(s, ball.x, PADDLE_Y, '#7dd3fc', 5);
            playSfx('impactSoft');
          }

          // Brick collisions
          for (let i = s.bricks.length - 1; i >= 0; i -= 1) {
            const brick = s.bricks[i];
            const closestX = clamp(ball.x, brick.x, brick.x + brick.w);
            const closestY = clamp(ball.y, brick.y, brick.y + brick.h);
            const dx = ball.x - closestX;
            const dy = ball.y - closestY;
            if (dx * dx + dy * dy > ball.r * ball.r) continue;

            if (s.fireTimer <= 0) {
              const overlapLeft = ball.x + ball.r - brick.x;
              const overlapRight = brick.x + brick.w - (ball.x - ball.r);
              const overlapTop = ball.y + ball.r - brick.y;
              const overlapBottom = brick.y + brick.h - (ball.y - ball.r);
              const overlapX = Math.min(overlapLeft, overlapRight);
              const overlapY = Math.min(overlapTop, overlapBottom);
              if (overlapX < overlapY) {
                if (overlapLeft < overlapRight) {
                  ball.x = brick.x - ball.r;
                  ball.vx = -Math.abs(ball.vx);
                } else {
                  ball.x = brick.x + brick.w + ball.r;
                  ball.vx = Math.abs(ball.vx);
                }
              } else if (overlapTop < overlapBottom) {
                ball.y = brick.y - ball.r;
                ball.vy = -Math.abs(ball.vy);
              } else {
                ball.y = brick.y + brick.h + ball.r;
                ball.vy = Math.abs(ball.vy);
              }
              normalizeBallSpeed(ball, targetSpeed);
            }

            brick.hp -= s.fireTimer > 0 ? brick.hp : 1;
            s.combo += 1;
            const pts = 10 * Math.min(8, s.combo) * (brick.maxHp === 3 ? 2 : 1);
            s.score += pts;
            if (s.score > s.best && storage.saveHighScore(s.score)) {
              s.best = storage.getHighScore();
            }
            hudDirty = true;

            if (brick.hp <= 0) {
              s.bricks.splice(i, 1);
              spawnParticles(s, brick.x + brick.w / 2, brick.y + brick.h / 2, brick.color, 10);
              s.floats.push({
                x: brick.x + brick.w / 2,
                y: brick.y + brick.h / 2,
                vy: -48,
                life: 0.65,
                text: `+${pts}`,
                color: brick.color,
              });
              if (Math.random() < 0.2) {
                const kinds: PowerKind[] = ['wide', 'multi', 'fire', 'slow', 'life'];
                const weights = [0.28, 0.24, 0.2, 0.18, 0.1];
                let r = Math.random();
                let picked: PowerKind = 'wide';
                for (let k = 0; k < kinds.length; k += 1) {
                  r -= weights[k];
                  if (r <= 0) {
                    picked = kinds[k];
                    break;
                  }
                }
                s.powerUps.push({
                  x: brick.x + brick.w / 2,
                  y: brick.y + brick.h / 2,
                  vy: 145,
                  kind: picked,
                });
              }
              playSfx('impactWood');
            } else {
              spawnParticles(s, closestX, closestY, '#fde68a', 4);
              playSfx('metalClick');
            }

            if (s.fireTimer <= 0) break;
          }
        }
      }

      // Remove lost balls
      const aliveBalls = s.balls.filter((b) => b.y - b.r <= LOGICAL_H + 16);
      if (aliveBalls.length !== s.balls.length) {
        s.balls = aliveBalls;
        if (s.balls.length === 0) {
          s.lives -= 1;
          s.combo = 0;
          s.wideTimer = 0;
          s.fireTimer = 0;
          s.slowTimer = 0;
          s.paddleW = BASE_PADDLE_W;
          hudDirty = true;
          if (s.lives <= 0) {
            s.phase = 'gameover';
            playSfx('gameover');
          } else {
            resetAttachedBall(s);
            playSfx('miss');
          }
        }
      }

      // Update power-ups
      for (let i = s.powerUps.length - 1; i >= 0; i -= 1) {
        const p = s.powerUps[i];
        p.y += p.vy * dt;
        const hitPaddle =
          p.y + 10 >= PADDLE_Y &&
          p.y - 10 <= PADDLE_Y + PADDLE_H &&
          Math.abs(p.x - s.paddleX) <= s.paddleW / 2 + 12;
        if (hitPaddle) {
          applyPowerUp(s, p.kind);
          s.powerUps.splice(i, 1);
          hudDirty = true;
        } else if (p.y > LOGICAL_H + 24) {
          s.powerUps.splice(i, 1);
        }
      }

      // Update particles & floating texts
      for (let i = s.particles.length - 1; i >= 0; i -= 1) {
        const pt = s.particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.life -= dt;
        if (pt.life <= 0) s.particles.splice(i, 1);
      }
      for (let i = s.floats.length - 1; i >= 0; i -= 1) {
        const fl = s.floats[i];
        fl.y += fl.vy * dt;
        fl.life -= dt;
        if (fl.life <= 0) s.floats.splice(i, 1);
      }

      // Stage clear
      if (s.phase === 'playing' && s.bricks.length === 0) {
        s.stage += 1;
        s.score += 250 * s.stage;
        if (s.score > s.best && storage.saveHighScore(s.score)) {
          s.best = storage.getHighScore();
        }
        if (s.stage > s.bestStage) {
          s.bestStage = s.stage;
          storage.set(BEST_STAGE_KEY, s.bestStage);
        }
        s.bricks = buildBricks(s.stage);
        s.powerUps = [];
        s.bannerTimer = 1.8;
        s.bannerText = `STAGE ${s.stage}`;
        resetAttachedBall(s);
        hudDirty = true;
        playSfx('win');
      }

      if (hudDirty) syncHud(s);
    },
    [applyPowerUp, resetAttachedBall, syncHud],
  );

  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(LOGICAL_W * dpr);
    const targetH = Math.round(LOGICAL_H * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Subtle grid backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, LOGICAL_H);
    bg.addColorStop(0, '#070f28');
    bg.addColorStop(1, '#040817');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
    ctx.lineWidth = 1;
    for (let x = 38; x < LOGICAL_W; x += 38) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, LOGICAL_H);
      ctx.stroke();
    }
    for (let y = 38; y < LOGICAL_H; y += 38) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(LOGICAL_W, y);
      ctx.stroke();
    }

    const s = simRef.current;

    // Bricks
    for (const brick of s.bricks) {
      ctx.save();
      const fill = brick.maxHp === 3 ? '#fcd34d' : brick.maxHp === 2 ? '#e2e8f0' : brick.color;
      ctx.fillStyle = fill;
      ctx.shadowColor = brick.maxHp === 3 ? 'rgba(252,211,77,0.45)' : brick.color;
      ctx.shadowBlur = brick.hp === brick.maxHp ? 8 : 3;
      ctx.beginPath();
      ctx.roundRect(brick.x, brick.y, brick.w, brick.h, 5);
      ctx.fill();

      // Inner sheen
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(brick.x + 3, brick.y + 2, brick.w - 6, 4);

      // Crack marks for damaged multi-HP bricks
      if (brick.hp < brick.maxHp) {
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(brick.x + brick.w * 0.3, brick.y + 2);
        ctx.lineTo(brick.x + brick.w * 0.48, brick.y + brick.h * 0.55);
        ctx.lineTo(brick.x + brick.w * 0.64, brick.y + brick.h - 2);
        if (brick.maxHp - brick.hp >= 2) {
          ctx.moveTo(brick.x + brick.w * 0.72, brick.y + 3);
          ctx.lineTo(brick.x + brick.w * 0.45, brick.y + brick.h * 0.72);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Power-ups
    for (const p of s.powerUps) {
      const meta = POWER_META[p.kind];
      ctx.save();
      ctx.fillStyle = meta.color;
      ctx.shadowColor = meta.color;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.roundRect(p.x - 14, p.y - 10, 28, 20, 6);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#020617';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(meta.label, p.x, p.y + 0.5);
      ctx.restore();
    }

    // Paddle
    ctx.save();
    const padGrad = ctx.createLinearGradient(
      s.paddleX - s.paddleW / 2,
      PADDLE_Y,
      s.paddleX + s.paddleW / 2,
      PADDLE_Y,
    );
    padGrad.addColorStop(0, '#38bdf8');
    padGrad.addColorStop(0.5, s.wideTimer > 0 ? '#fde68a' : '#e0f2fe');
    padGrad.addColorStop(1, '#38bdf8');
    ctx.fillStyle = padGrad;
    ctx.shadowColor = s.wideTimer > 0 ? '#facc15' : '#38bdf8';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.roundRect(s.paddleX - s.paddleW / 2, PADDLE_Y, s.paddleW, PADDLE_H, 7);
    ctx.fill();
    ctx.restore();

    // Balls
    for (const ball of s.balls) {
      ctx.save();
      const fire = s.fireTimer > 0;
      ctx.fillStyle = fire ? '#fb923c' : '#f8fafc';
      ctx.shadowColor = fire ? '#f97316' : '#38bdf8';
      ctx.shadowBlur = fire ? 18 : 12;
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Particles
    for (const pt of s.particles) {
      ctx.save();
      ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
      ctx.restore();
    }

    // Floating score text
    for (const fl of s.floats) {
      ctx.save();
      ctx.globalAlpha = clamp(fl.life / 0.7, 0, 1);
      ctx.fillStyle = fl.color;
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(fl.text, fl.x, fl.y);
      ctx.restore();
    }

    // Active timer bar indicators at top edge
    const timers: Array<{ label: string; ratio: number; color: string }> = [];
    if (s.wideTimer > 0) timers.push({ label: 'WIDE', ratio: s.wideTimer / 14, color: '#38bdf8' });
    if (s.fireTimer > 0) timers.push({ label: 'FIRE', ratio: s.fireTimer / 9, color: '#fb923c' });
    if (s.slowTimer > 0) timers.push({ label: 'SLOW', ratio: s.slowTimer / 10, color: '#34d399' });
    timers.forEach((t, idx) => {
      const bx = 18 + idx * 116;
      const by = 14;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
      ctx.fillRect(bx, by, 102, 12);
      ctx.fillStyle = t.color;
      ctx.fillRect(bx + 1, by + 1, 100 * clamp(t.ratio, 0, 1), 10);
      ctx.fillStyle = '#020617';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.label, bx + 5, by + 6.5);
    });

    // Stage banner
    if (s.bannerTimer > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, s.bannerTimer * 1.4);
      ctx.fillStyle = '#fde68a';
      ctx.font = '800 32px sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(250, 204, 21, 0.4)';
      ctx.shadowBlur = 16;
      ctx.fillText(s.bannerText, LOGICAL_W / 2, LOGICAL_H * 0.62);
      ctx.restore();
    }

    ctx.restore();
  }, []);

  useEffect(() => {
    lastTimeRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTimeRef.current) / 1000));
      lastTimeRef.current = now;
      stepSim(dt);
      render();
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [render, stepSim]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        keysRef.current.left = true;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        keysRef.current.right = true;
      } else if (e.key === ' ') {
        e.preventDefault();
        if (e.repeat) return;
        const s = simRef.current;
        if (s.phase === 'ready' || s.phase === 'gameover') {
          startGame();
        } else if (s.phase === 'paused') {
          togglePause();
        } else if (s.balls.some((b) => b.attached)) {
          launchBalls();
        } else {
          togglePause();
        }
      } else if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        if (e.repeat) return;
        togglePause();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        if (e.repeat) return;
        startGame();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keysRef.current.left = false;
      else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keysRef.current.right = false;
    };

    const onBlur = () => {
      keysRef.current = { left: false, right: false };
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [launchBalls, startGame, togglePause]);

  const updatePointerX = (clientX: number) => {
    const el = frameRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    pointerXRef.current = ((clientX - rect.left) / rect.width) * LOGICAL_W;
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    updatePointerX(e.clientX);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    updatePointerX(e.clientX);
    if (simRef.current.phase === 'playing' && simRef.current.balls.some((b) => b.attached)) {
      launchBalls();
    }
  };

  return (
    <div className="breakout-root">
      <GameHud
        score={score}
        best={best}
        stats={[
          { label: 'Stage', value: String(stage) },
          { label: 'Lives', value: '❤'.repeat(Math.max(0, lives)) || '0' },
          { label: 'Combo', value: combo > 1 ? `x${Math.min(8, combo)}` : 'x1' },
        ]}
      />

      <div
        ref={frameRef}
        className="breakout-frame"
        onPointerMove={handlePointerMove}
        onPointerDown={handlePointerDown}
      >
        <canvas ref={canvasRef} className="breakout-canvas" aria-label="Neon Breakout canvas" />

        {phase === 'ready' && (
          <div className="breakout-overlay">
            <h2>Neon Breakout</h2>
            <p>Clear 6 glowing layouts, chain combos, and grab falling power-ups.</p>
            <div className="breakout-overlay-actions">
              <button type="button" className="btn btn-primary" onClick={startGame}>
                ▶ Play
              </button>
            </div>
          </div>
        )}

        {phase === 'paused' && (
          <div className="breakout-overlay">
            <h2>Paused</h2>
            <p>Press Space or Resume to continue.</p>
            <div className="breakout-overlay-actions">
              <button type="button" className="btn btn-primary" onClick={togglePause}>
                Resume
              </button>
              <button type="button" className="btn" onClick={startGame}>
                Restart
              </button>
            </div>
          </div>
        )}

        {phase === 'gameover' && (
          <div className="breakout-overlay">
            <h2>Game Over</h2>
            <p>
              Score {score.toLocaleString()} · Stage {stage} (Best Stage {bestStage})
            </p>
            <div className="breakout-overlay-actions">
              <button type="button" className="btn btn-primary" onClick={startGame}>
                ↻ Play Again
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="breakout-controls">
        {phase === 'playing' && (
          <>
            <button type="button" className="btn" onClick={launchBalls}>
              Launch
            </button>
            <button type="button" className="btn" onClick={togglePause}>
              Pause
            </button>
          </>
        )}
        <button type="button" className="btn" onClick={startGame}>
          Restart
        </button>
      </div>

      <div className="breakout-legend" aria-label="Power-up legend">
        {(Object.keys(POWER_META) as PowerKind[]).map((kind) => (
          <span key={kind} className="breakout-pill">
            <span className="breakout-dot" style={{ background: POWER_META[kind].color }}>
              {POWER_META[kind].label}
            </span>
            {kind === 'wide'
              ? 'Wide'
              : kind === 'multi'
                ? 'Multiball'
                : kind === 'fire'
                  ? 'Fireball'
                  : kind === 'slow'
                    ? 'Slow'
                    : '+1 Life'}
          </span>
        ))}
      </div>
    </div>
  );
}
