import { useCallback, useEffect, useRef, useState } from 'react';
import { createGameStorage } from '@/lib/storage';
import { GameHud } from '@/components/GameHud';
import { playSfx } from '@/lib/audioAssets';
import './SpaceInvaders.css';

type Phase = 'ready' | 'playing' | 'paused' | 'gameover';
type AlienKind = 'squid' | 'crab' | 'octopus';
type DropKind = 'spread' | 'rapid' | 'shield';

interface Alien {
  id: number;
  row: number;
  col: number;
  kind: AlienKind;
  x: number;
  y: number;
  alive: boolean;
  pts: number;
  color: string;
}

interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  fromPlayer: boolean;
  color: string;
}

interface Drop {
  x: number;
  y: number;
  vy: number;
  kind: DropKind;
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

interface Star {
  x: number;
  y: number;
  r: number;
  speed: number;
  alpha: number;
}

interface BunkerCell {
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
}

interface Ufo {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  pts: number;
}

const LOGICAL_W = 760;
const LOGICAL_H = 540;
const PLAYER_Y = LOGICAL_H - 46;
const PLAYER_W = 42;
const PLAYER_H = 18;
const ALIEN_COLS = 11;
const ALIEN_ROWS = 5;
const ALIEN_SPACING_X = 50;
const ALIEN_SPACING_Y = 38;
const ALIEN_START_Y = 82;
const BEST_WAVE_KEY = 'best-wave';

// 2-frame pixel-art sprites (8x8 or 11x8 grids)
const SPRITES: Record<AlienKind, [string[], string[]]> = {
  squid: [
    [
      '...11...',
      '..1111..',
      '.111111.',
      '11.11.11',
      '11111111',
      '..1..1..',
      '.1.11.1.',
      '1.1..1.1',
    ],
    [
      '...11...',
      '..1111..',
      '.111111.',
      '11.11.11',
      '11111111',
      '.1.11.1.',
      '1......1',
      '.1....1.',
    ],
  ],
  crab: [
    [
      '..1.....1..',
      '...1...1...',
      '..1111111..',
      '.11.111.11.',
      '11111111111',
      '1.1111111.1',
      '1.1.....1.1',
      '...11.11...',
    ],
    [
      '..1.....1..',
      '1..1...1..1',
      '1.1111111.1',
      '111.111.111',
      '11111111111',
      '.111111111.',
      '..1.....1..',
      '.1.......1.',
    ],
  ],
  octopus: [
    [
      '....1111....',
      '.1111111111.',
      '111111111111',
      '111..11..111',
      '111111111111',
      '...11..11...',
      '..11.11.11..',
      '11........11',
    ],
    [
      '....1111....',
      '.1111111111.',
      '111111111111',
      '111..11..111',
      '111111111111',
      '..111..111..',
      '.11..11..11.',
      '..11....11..',
    ],
  ],
};

const BUNKER_TEMPLATE = [
  '.1111111111.',
  '111111111111',
  '111111111111',
  '111111111111',
  '1111....1111',
  '111......111',
];

const DROP_META: Record<DropKind, { label: string; color: string }> = {
  spread: { label: 'S', color: '#38bdf8' },
  rapid: { label: 'R', color: '#facc15' },
  shield: { label: '🛡', color: '#34d399' },
};

const storage = createGameStorage('space-invaders');

function createStars(): Star[] {
  return Array.from({ length: 72 }, () => ({
    x: Math.random() * LOGICAL_W,
    y: Math.random() * LOGICAL_H,
    r: 0.8 + Math.random() * 1.6,
    speed: 14 + Math.random() * 34,
    alpha: 0.25 + Math.random() * 0.65,
  }));
}

function buildAliens(wave: number): Alien[] {
  const aliens: Alien[] = [];
  const startX = (LOGICAL_W - (ALIEN_COLS - 1) * ALIEN_SPACING_X) / 2;
  const yOffset = Math.min(64, (wave - 1) * 10);
  let id = 1;
  for (let r = 0; r < ALIEN_ROWS; r += 1) {
    const kind: AlienKind = r === 0 ? 'squid' : r <= 2 ? 'crab' : 'octopus';
    const pts = kind === 'squid' ? 30 : kind === 'crab' ? 20 : 10;
    const color = kind === 'squid' ? '#f472b6' : kind === 'crab' ? '#c084fc' : '#38bdf8';
    for (let c = 0; c < ALIEN_COLS; c += 1) {
      aliens.push({
        id: id++,
        row: r,
        col: c,
        kind,
        x: startX + c * ALIEN_SPACING_X,
        y: ALIEN_START_Y + yOffset + r * ALIEN_SPACING_Y,
        alive: true,
        pts,
        color,
      });
    }
  }
  return aliens;
}

function buildBunkers(): BunkerCell[] {
  const cells: BunkerCell[] = [];
  const cellW = 6;
  const cellH = 6;
  const bunkerW = BUNKER_TEMPLATE[0].length * cellW;
  const count = 4;
  const gap = (LOGICAL_W - count * bunkerW) / (count + 1);
  const topY = LOGICAL_H - 122;

  for (let b = 0; b < count; b += 1) {
    const bx = gap + b * (bunkerW + gap);
    for (let r = 0; r < BUNKER_TEMPLATE.length; r += 1) {
      for (let c = 0; c < BUNKER_TEMPLATE[r].length; c += 1) {
        if (BUNKER_TEMPLATE[r][c] === '1') {
          cells.push({
            x: bx + c * cellW,
            y: topY + r * cellH,
            w: cellW,
            h: cellH,
            hp: 2,
          });
        }
      }
    }
  }
  return cells;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function drawSprite(
  ctx: CanvasRenderingContext2D,
  grid: string[],
  cx: number,
  cy: number,
  pixelSize: number,
  color: string,
): void {
  const h = grid.length;
  const w = grid[0].length;
  const ox = cx - (w * pixelSize) / 2;
  const oy = cy - (h * pixelSize) / 2;
  ctx.fillStyle = color;
  for (let r = 0; r < h; r += 1) {
    for (let c = 0; c < w; c += 1) {
      if (grid[r][c] === '1') {
        ctx.fillRect(ox + c * pixelSize, oy + r * pixelSize, pixelSize, pixelSize);
      }
    }
  }
}

interface SimState {
  phase: Phase;
  score: number;
  best: number;
  wave: number;
  bestWave: number;
  lives: number;
  playerX: number;
  invulnTimer: number;
  fireCooldown: number;
  marchDir: 1 | -1;
  marchTimer: number;
  animFrame: 0 | 1;
  alienFireTimer: number;
  ufoTimer: number;
  ufo: Ufo;
  spreadTimer: number;
  rapidTimer: number;
  shieldActive: boolean;
  aliens: Alien[];
  bunkers: BunkerCell[];
  bullets: Bullet[];
  drops: Drop[];
  particles: Particle[];
  floats: FloatingText[];
  stars: Star[];
  bannerTimer: number;
  bannerText: string;
}

export default function SpaceInvaders() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const inputRef = useRef({ left: false, right: false, fire: false });

  const [phase, setPhase] = useState<Phase>('ready');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState<number>(() => storage.getHighScore());
  const [wave, setWave] = useState(1);
  const [bestWave, setBestWave] = useState<number>(() => storage.get<number>(BEST_WAVE_KEY, 1));
  const [lives, setLives] = useState(3);
  const [shieldActive, setShieldActive] = useState(false);

  const simRef = useRef<SimState>({
    phase: 'ready',
    score: 0,
    best: storage.getHighScore(),
    wave: 1,
    bestWave: storage.get<number>(BEST_WAVE_KEY, 1),
    lives: 3,
    playerX: LOGICAL_W / 2,
    invulnTimer: 0,
    fireCooldown: 0,
    marchDir: 1,
    marchTimer: 0.6,
    animFrame: 0,
    alienFireTimer: 1.0,
    ufoTimer: 9 + Math.random() * 8,
    ufo: { active: false, x: -40, y: 40, vx: 130, pts: 100 },
    spreadTimer: 0,
    rapidTimer: 0,
    shieldActive: false,
    aliens: buildAliens(1),
    bunkers: buildBunkers(),
    bullets: [],
    drops: [],
    particles: [],
    floats: [],
    stars: createStars(),
    bannerTimer: 0,
    bannerText: '',
  });

  const syncHud = useCallback((s: SimState) => {
    setPhase(s.phase);
    setScore(s.score);
    setBest(s.best);
    setWave(s.wave);
    setBestWave(s.bestWave);
    setLives(s.lives);
    setShieldActive(s.shieldActive);
  }, []);

  const startGame = useCallback(() => {
    const s = simRef.current;
    s.phase = 'playing';
    s.score = 0;
    s.wave = 1;
    s.lives = 3;
    s.playerX = LOGICAL_W / 2;
    s.invulnTimer = 0;
    s.fireCooldown = 0;
    s.marchDir = 1;
    s.marchTimer = 0.55;
    s.animFrame = 0;
    s.alienFireTimer = 0.9;
    s.ufoTimer = 8 + Math.random() * 8;
    s.ufo.active = false;
    s.spreadTimer = 0;
    s.rapidTimer = 0;
    s.shieldActive = false;
    s.aliens = buildAliens(1);
    s.bunkers = buildBunkers();
    s.bullets = [];
    s.drops = [];
    s.particles = [];
    s.floats = [];
    s.bannerTimer = 1.6;
    s.bannerText = 'WAVE 1';
    inputRef.current = { left: false, right: false, fire: false };
    syncHud(s);
    playSfx('start');
  }, [syncHud]);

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

  const spawnBurst = (s: SimState, x: number, y: number, color: string, count: number) => {
    for (let i = 0; i < count; i += 1) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * 170;
      s.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.3 + Math.random() * 0.25,
        maxLife: 0.55,
        color,
        size: 2.5 + Math.random() * 2.5,
      });
    }
  };

  const damagePlayer = useCallback(
    (s: SimState) => {
      if (s.invulnTimer > 0) return;
      if (s.shieldActive) {
        s.shieldActive = false;
        s.invulnTimer = 1.1;
        spawnBurst(s, s.playerX, PLAYER_Y, '#34d399', 16);
        playSfx('impactMetal');
        syncHud(s);
        return;
      }
      s.lives -= 1;
      s.spreadTimer = 0;
      s.rapidTimer = 0;
      s.invulnTimer = 1.8;
      spawnBurst(s, s.playerX, PLAYER_Y, '#f87171', 20);
      if (s.lives <= 0) {
        s.phase = 'gameover';
        playSfx('gameover');
      } else {
        playSfx('explosion');
      }
      syncHud(s);
    },
    [syncHud],
  );

  const stepSim = useCallback(
    (dt: number) => {
      const s = simRef.current;

      // Always drift starfield softly
      for (const star of s.stars) {
        star.y += star.speed * dt * (s.phase === 'playing' ? 1 : 0.35);
        if (star.y > LOGICAL_H) {
          star.y = -2;
          star.x = Math.random() * LOGICAL_W;
        }
      }

      if (s.phase !== 'playing') return;

      let hudDirty = false;
      if (s.invulnTimer > 0) s.invulnTimer = Math.max(0, s.invulnTimer - dt);
      if (s.fireCooldown > 0) s.fireCooldown = Math.max(0, s.fireCooldown - dt);
      if (s.spreadTimer > 0) s.spreadTimer = Math.max(0, s.spreadTimer - dt);
      if (s.rapidTimer > 0) s.rapidTimer = Math.max(0, s.rapidTimer - dt);
      if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt);

      // Player horizontal motion
      const dir = (inputRef.current.right ? 1 : 0) - (inputRef.current.left ? 1 : 0);
      s.playerX = clamp(s.playerX + dir * 320 * dt, PLAYER_W / 2 + 14, LOGICAL_W - PLAYER_W / 2 - 14);

      // Player firing
      if (inputRef.current.fire && s.fireCooldown <= 0) {
        const cooldown = s.rapidTimer > 0 ? 0.14 : 0.32;
        s.fireCooldown = cooldown;
        if (s.spreadTimer > 0) {
          s.bullets.push(
            { x: s.playerX, y: PLAYER_Y - 12, vx: -110, vy: -520, fromPlayer: true, color: '#38bdf8' },
            { x: s.playerX, y: PLAYER_Y - 14, vx: 0, vy: -540, fromPlayer: true, color: '#7dd3fc' },
            { x: s.playerX, y: PLAYER_Y - 12, vx: 110, vy: -520, fromPlayer: true, color: '#38bdf8' },
          );
        } else {
          s.bullets.push({
            x: s.playerX,
            y: PLAYER_Y - 14,
            vx: 0,
            vy: -540,
            fromPlayer: true,
            color: '#7dd3fc',
          });
        }
        playSfx('laser');
      }

      // Alien marching
      const aliveAliens = s.aliens.filter((a) => a.alive);
      if (aliveAliens.length > 0) {
        s.marchTimer -= dt;
        if (s.marchTimer <= 0) {
          const ratio = aliveAliens.length / (ALIEN_ROWS * ALIEN_COLS);
          const waveSpeed = Math.max(0.08, 0.56 - (s.wave - 1) * 0.05);
          s.marchTimer = Math.max(0.06, waveSpeed * (0.18 + 0.82 * ratio));
          s.animFrame = s.animFrame === 0 ? 1 : 0;

          let minX = Infinity;
          let maxX = -Infinity;
          for (const a of aliveAliens) {
            if (a.x < minX) minX = a.x;
            if (a.x > maxX) maxX = a.x;
          }
          const stepX = 14 + Math.min(10, (s.wave - 1) * 1.5);
          const hitEdge =
            (s.marchDir === 1 && maxX + stepX > LOGICAL_W - 28) ||
            (s.marchDir === -1 && minX - stepX < 28);

          if (hitEdge) {
            s.marchDir = s.marchDir === 1 ? -1 : 1;
            for (const a of aliveAliens) {
              a.y += 18;
              if (a.y >= PLAYER_Y - 24) {
                s.phase = 'gameover';
                playSfx('gameover');
                syncHud(s);
                return;
              }
            }
          } else {
            for (const a of aliveAliens) a.x += s.marchDir * stepX;
          }
        }

        // Alien shooting
        s.alienFireTimer -= dt;
        if (s.alienFireTimer <= 0) {
          s.alienFireTimer = Math.max(0.32, 1.25 - (s.wave - 1) * 0.1) + Math.random() * 0.5;
          const byCol = new Map<number, Alien>();
          for (const a of aliveAliens) {
            const prev = byCol.get(a.col);
            if (!prev || a.row > prev.row) byCol.set(a.col, a);
          }
          const shooters = Array.from(byCol.values());
          const chosen = shooters[Math.floor(Math.random() * shooters.length)];
          if (chosen) {
            s.bullets.push({
              x: chosen.x,
              y: chosen.y + 14,
              vx: 0,
              vy: 230 + Math.min(120, (s.wave - 1) * 18),
              fromPlayer: false,
              color: '#fb7185',
            });
          }
        }
      }

      // Mystery UFO
      if (!s.ufo.active) {
        s.ufoTimer -= dt;
        if (s.ufoTimer <= 0) {
          const fromLeft = Math.random() < 0.5;
          s.ufo = {
            active: true,
            x: fromLeft ? -36 : LOGICAL_W + 36,
            y: 42,
            vx: fromLeft ? 135 : -135,
            pts: [50, 100, 150, 200, 300][Math.floor(Math.random() * 5)],
          };
          s.ufoTimer = 14 + Math.random() * 10;
        }
      } else {
        s.ufo.x += s.ufo.vx * dt;
        if (s.ufo.x < -60 || s.ufo.x > LOGICAL_W + 60) {
          s.ufo.active = false;
        }
      }

      // Bullets movement & collisions (sub-stepped to prevent tunneling through bunkers)
      const subSteps = 3;
      const subDt = dt / subSteps;
      for (let i = s.bullets.length - 1; i >= 0; i -= 1) {
        const b = s.bullets[i];
        let bulletRemoved = false;

        for (let step = 0; step < subSteps; step += 1) {
          b.x += b.vx * subDt;
          b.y += b.vy * subDt;

          if (b.y < -12 || b.y > LOGICAL_H + 12 || b.x < -12 || b.x > LOGICAL_W + 12) {
            s.bullets.splice(i, 1);
            bulletRemoved = true;
            break;
          }

          // Bunker erosion
          let consumed = false;
          for (let k = s.bunkers.length - 1; k >= 0; k -= 1) {
            const cell = s.bunkers[k];
            if (
              b.x >= cell.x - 2 &&
              b.x <= cell.x + cell.w + 2 &&
              b.y >= cell.y - 4 &&
              b.y <= cell.y + cell.h + 4
            ) {
              cell.hp -= 1;
              if (cell.hp <= 0) s.bunkers.splice(k, 1);
              spawnBurst(s, b.x, b.y, '#34d399', 2);
              consumed = true;
              break;
            }
          }
          if (consumed) {
            s.bullets.splice(i, 1);
            bulletRemoved = true;
            break;
          }

          if (b.fromPlayer) {
            // Check UFO
            if (s.ufo.active && Math.abs(b.x - s.ufo.x) < 24 && Math.abs(b.y - s.ufo.y) < 14) {
              s.score += s.ufo.pts;
              if (s.score > s.best && storage.saveHighScore(s.score)) {
                s.best = storage.getHighScore();
              }
              s.floats.push({
                x: s.ufo.x,
                y: s.ufo.y,
                vy: -42,
                life: 1.0,
                text: `+${s.ufo.pts}`,
                color: '#fde68a',
              });
              spawnBurst(s, s.ufo.x, s.ufo.y, '#fde68a', 16);
              s.ufo.active = false;
              s.bullets.splice(i, 1);
              hudDirty = true;
              playSfx('bong');
              bulletRemoved = true;
              break;
            }

            // Check aliens
            let hitAlien = false;
            for (const a of s.aliens) {
              if (!a.alive) continue;
              if (Math.abs(b.x - a.x) < 18 && Math.abs(b.y - a.y) < 14) {
                a.alive = false;
                s.score += a.pts;
                if (s.score > s.best && storage.saveHighScore(s.score)) {
                  s.best = storage.getHighScore();
                }
                spawnBurst(s, a.x, a.y, a.color, 9);
                if (Math.random() < 0.09) {
                  const kinds: DropKind[] = ['spread', 'rapid', 'shield'];
                  const picked = kinds[Math.floor(Math.random() * kinds.length)];
                  s.drops.push({ x: a.x, y: a.y, vy: 120, kind: picked });
                }
                s.bullets.splice(i, 1);
                hudDirty = true;
                playSfx('boom');
                hitAlien = true;
                break;
              }
            }
            if (hitAlien) {
              bulletRemoved = true;
              break;
            }
          } else {
            // Enemy bullet hits player
            if (Math.abs(b.x - s.playerX) < PLAYER_W / 2 && Math.abs(b.y - PLAYER_Y) < 12) {
              s.bullets.splice(i, 1);
              damagePlayer(s);
              if (s.phase !== 'playing') return;
              bulletRemoved = true;
              break;
            }
          }
        }
        if (bulletRemoved) continue;
      }

      if (s.phase !== 'playing') return;

      // Power-up drops
      for (let i = s.drops.length - 1; i >= 0; i -= 1) {
        const d = s.drops[i];
        d.y += d.vy * dt;
        if (Math.abs(d.x - s.playerX) < PLAYER_W / 2 + 12 && Math.abs(d.y - PLAYER_Y) < 20) {
          if (d.kind === 'spread') s.spreadTimer = 10;
          else if (d.kind === 'rapid') s.rapidTimer = 10;
          else s.shieldActive = true;
          s.floats.push({
            x: s.playerX,
            y: PLAYER_Y - 22,
            vy: -45,
            life: 0.9,
            text: d.kind.toUpperCase(),
            color: DROP_META[d.kind].color,
          });
          s.drops.splice(i, 1);
          hudDirty = true;
          playSfx('collect');
        } else if (d.y > LOGICAL_H + 24) {
          s.drops.splice(i, 1);
        }
      }

      // Particles & floats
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

      // Wave cleared
      if (s.phase === 'playing' && s.aliens.every((a) => !a.alive)) {
        s.wave += 1;
        s.score += 150 * s.wave;
        if (s.score > s.best && storage.saveHighScore(s.score)) {
          s.best = storage.getHighScore();
        }
        if (s.wave > s.bestWave) {
          s.bestWave = s.wave;
          storage.set(BEST_WAVE_KEY, s.bestWave);
        }
        // Partially repair bunkers between waves
        if (s.bunkers.length < 140) {
          s.bunkers = buildBunkers();
        } else {
          for (const c of s.bunkers) c.hp = Math.min(2, c.hp + 1);
        }
        s.aliens = buildAliens(s.wave);
        s.bullets = [];
        s.drops = [];
        s.marchDir = 1;
        s.bannerTimer = 1.8;
        s.bannerText = `WAVE ${s.wave}`;
        hudDirty = true;
        playSfx('win');
      }

      if (hudDirty) syncHud(s);
    },
    [damagePlayer, syncHud],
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

    // Space backdrop
    ctx.fillStyle = '#030612';
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    const s = simRef.current;

    // Starfield
    for (const star of s.stars) {
      ctx.fillStyle = `rgba(226, 232, 240, ${star.alpha})`;
      ctx.fillRect(star.x, star.y, star.r, star.r);
    }

    // Horizon defense line
    ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.fillRect(16, LOGICAL_H - 22, LOGICAL_W - 32, 2);

    // Mystery UFO
    if (s.ufo.active) {
      ctx.save();
      ctx.fillStyle = '#fde047';
      ctx.shadowColor = '#f59e0b';
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.ellipse(s.ufo.x, s.ufo.y, 22, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.ellipse(s.ufo.x, s.ufo.y - 5, 11, 5, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Aliens
    for (const a of s.aliens) {
      if (!a.alive) continue;
      ctx.save();
      ctx.shadowColor = a.color;
      ctx.shadowBlur = 8;
      drawSprite(ctx, SPRITES[a.kind][s.animFrame], a.x, a.y, 3, a.color);
      ctx.restore();
    }

    // Bunkers
    for (const cell of s.bunkers) {
      ctx.fillStyle = cell.hp >= 2 ? '#34d399' : '#059669';
      ctx.fillRect(cell.x, cell.y, cell.w - 0.5, cell.h - 0.5);
    }

    // Drops
    for (const d of s.drops) {
      const meta = DROP_META[d.kind];
      ctx.save();
      ctx.fillStyle = meta.color;
      ctx.shadowColor = meta.color;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(d.x, d.y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#020617';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(meta.label, d.x, d.y + 0.5);
      ctx.restore();
    }

    // Player ship
    const blink = s.invulnTimer > 0 && Math.floor(s.invulnTimer * 16) % 2 === 0;
    if (!blink && s.phase !== 'gameover') {
      ctx.save();
      ctx.translate(s.playerX, PLAYER_Y);
      if (s.shieldActive) {
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
        ctx.lineWidth = 2;
        ctx.shadowColor = '#34d399';
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(0, 0, 26, Math.PI, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#38bdf8';
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(8, -2);
      ctx.lineTo(PLAYER_W / 2, 6);
      ctx.lineTo(PLAYER_W / 2, PLAYER_H / 2 + 2);
      ctx.lineTo(-PLAYER_W / 2, PLAYER_H / 2 + 2);
      ctx.lineTo(-PLAYER_W / 2, 6);
      ctx.lineTo(-8, -2);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(-3, -10, 6, 12);
      ctx.restore();
    }

    // Bullets
    for (const b of s.bullets) {
      ctx.save();
      ctx.fillStyle = b.color;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 8;
      if (b.fromPlayer) {
        ctx.fillRect(b.x - 2, b.y - 8, 4, 14);
      } else {
        ctx.beginPath();
        ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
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

    // Floating texts
    for (const fl of s.floats) {
      ctx.save();
      ctx.globalAlpha = clamp(fl.life, 0, 1);
      ctx.fillStyle = fl.color;
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(fl.text, fl.x, fl.y);
      ctx.restore();
    }

    // Active buff bars
    const buffs: Array<{ label: string; ratio: number; color: string }> = [];
    if (s.spreadTimer > 0) buffs.push({ label: 'SPREAD', ratio: s.spreadTimer / 10, color: '#38bdf8' });
    if (s.rapidTimer > 0) buffs.push({ label: 'RAPID', ratio: s.rapidTimer / 10, color: '#facc15' });
    buffs.forEach((b, idx) => {
      const bx = 18 + idx * 116;
      const by = 14;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
      ctx.fillRect(bx, by, 102, 12);
      ctx.fillStyle = b.color;
      ctx.fillRect(bx + 1, by + 1, 100 * clamp(b.ratio, 0, 1), 10);
      ctx.fillStyle = '#020617';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, bx + 5, by + 6.5);
    });

    // Wave banner
    if (s.bannerTimer > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, s.bannerTimer * 1.4);
      ctx.fillStyle = '#e9d5ff';
      ctx.font = '800 32px sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(192, 132, 252, 0.5)';
      ctx.shadowBlur = 16;
      ctx.fillText(s.bannerText, LOGICAL_W / 2, LOGICAL_H * 0.56);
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
        inputRef.current.left = true;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        inputRef.current.right = true;
      } else if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        if (simRef.current.phase === 'ready' || simRef.current.phase === 'gameover') {
          if (e.repeat) return;
          startGame();
        } else {
          inputRef.current.fire = true;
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
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') inputRef.current.left = false;
      else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') inputRef.current.right = false;
      else if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        inputRef.current.fire = false;
      }
    };

    const onBlur = () => {
      inputRef.current = { left: false, right: false, fire: false };
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [startGame, togglePause]);

  const bindHold = (key: 'left' | 'right' | 'fire') => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      if (key === 'fire' && (simRef.current.phase === 'ready' || simRef.current.phase === 'gameover')) {
        startGame();
        return;
      }
      inputRef.current[key] = true;
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      inputRef.current[key] = false;
    },
    onPointerCancel: () => {
      inputRef.current[key] = false;
    },
  });

  return (
    <div className="space-invaders-root">
      <GameHud
        score={score}
        best={best}
        stats={[
          { label: 'Wave', value: String(wave) },
          { label: 'Lives', value: '▲'.repeat(Math.max(0, lives)) || '0' },
          ...(shieldActive ? [{ label: 'Shield', value: 'ON' }] : []),
        ]}
      />

      <div className="space-invaders-frame">
        <canvas
          ref={canvasRef}
          className="space-invaders-canvas"
          aria-label="Cosmic Invaders canvas"
        />

        {phase === 'ready' && (
          <div className="space-invaders-overlay">
            <h2>Cosmic Invaders</h2>
            <p>Hold the line behind 4 neon bunkers and repel endless pixel waves.</p>
            <div className="space-invaders-overlay-actions">
              <button type="button" className="btn btn-primary" onClick={startGame}>
                ▶ Play
              </button>
            </div>
          </div>
        )}

        {phase === 'paused' && (
          <div className="space-invaders-overlay">
            <h2>Paused</h2>
            <p>Press P or Resume to keep defending.</p>
            <div className="space-invaders-overlay-actions">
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
          <div className="space-invaders-overlay">
            <h2>Game Over</h2>
            <p>
              Score {score.toLocaleString()} · Wave {wave} (Best Wave {bestWave})
            </p>
            <div className="space-invaders-overlay-actions">
              <button type="button" className="btn btn-primary" onClick={startGame}>
                ↻ Play Again
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="space-invaders-touchpad" aria-label="Touch controls">
        <button type="button" className="space-invaders-pad-btn" {...bindHold('left')}>
          ◀
        </button>
        <button
          type="button"
          className="space-invaders-pad-btn space-invaders-pad-fire"
          {...bindHold('fire')}
        >
          FIRE
        </button>
        <button type="button" className="space-invaders-pad-btn" {...bindHold('right')}>
          ▶
        </button>
        {phase === 'playing' && (
          <button
            type="button"
            className="space-invaders-pad-btn"
            onClick={togglePause}
            aria-label="Pause game"
            style={{ flex: '0 0 auto', padding: '0 14px' }}
          >
            ⏸
          </button>
        )}
      </div>

      <div className="space-invaders-legend">
        <span>Squid: 30pt</span>
        <span>Crab: 20pt</span>
        <span>Octopus: 10pt</span>
        <span>UFO: 50–300pt</span>
        <span>Drops: Spread · Rapid · Shield</span>
      </div>
    </div>
  );
}
