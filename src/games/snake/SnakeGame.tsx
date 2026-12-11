import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GameComponentProps, GameExtraStat } from '@/games/types';
import { createGameStorage } from '@/lib/storage';
import { playSfx } from '@/lib/audioAssets';
import { getAuthUsername } from '@/lib/auth';
import {
  getMatch,
  joinMatch,
  parseMatchParams,
  subscribeToMatch,
  updateMatchState,
  type MatchRow,
} from '@/lib/multiplayer';
import { InvitePanel } from '@/components/InvitePanel';
import { ChatTrigger } from '@/components/chat/ChatTrigger';
import './SnakeGame.css';

type Direction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
type Difficulty = 'easy' | 'normal' | 'hard' | 'insane';
type WallsMode = 'solid' | 'wrap';
type MazeMode = 'open' | 'corners' | 'cross' | 'corridors';
type UiMode = 'solo' | '1v1';
type VersusKind = 'online' | 'local';
type SoloVariant = 'classic' | 'vs-ai';
type OnlineVariant = 'mirror-race' | 'shared-arena';
type WinCondition = 'time-90' | 'last-standing' | 'first-25' | 'bo3' | 'bo5';
type Role = 'host' | 'guest';
type EnginePhase = 'ready' | 'countdown' | 'playing' | 'paused' | 'over';

interface Point {
  x: number;
  y: number;
}

interface SnakeConfig {
  difficulty: Difficulty;
  gridSize: number;
  walls: WallsMode;
  maze: MazeMode;
  bonusOrb: boolean;
}

interface GoldenCore {
  point: Point;
  spawnedAt: number;
}

interface GlitchBlock {
  point: Point;
  solidAt: number;
}

interface EngineState {
  size: number;
  walls: WallsMode;
  obstacles: Set<string>;
  snakes: Point[][];
  directions: Direction[];
  queues: Direction[][];
  foods: Point[];
  golden: GoldenCore | null;
  glitches: GlitchBlock[];
  scores: number[];
  alive: boolean[];
  orbsEaten: number[];
  streakCount: number[];
  streakExpiresAt: number[];
}

interface PlayerSnapshot {
  seq: number;
  score: number;
  alive: boolean;
  snake: number[];
  food?: number;
  goldenFood?: number | null;
  sabotageSentCount: number;
}

interface SharedSnapshot {
  seq: number;
  tickMs: number;
  snakes: number[][];
  foods: number[];
  goldenFood: number | null;
  scores: number[];
  alive: boolean[];
  phase: 'playing' | 'over';
  winner?: Role | 'draw' | null;
}

interface LobbyRules extends SnakeConfig {
  variant: OnlineVariant;
  sabotage: boolean;
  winCondition: WinCondition;
}

interface LobbyState {
  owner: string;
  phase: 'lobby' | 'running' | 'done';
  ready: { host: boolean; guest: boolean };
  round: number;
  startedAt: number | null;
  seed: number;
  firstPlayer: Role;
  rules: LobbyRules;
  result: {
    winner: Role | 'draw';
    reason: 'score' | 'crash' | 'target' | 'rounds' | 'forfeit';
    hostScore: number;
    guestScore: number;
  } | null;
}

interface OnlineState {
  lobby: LobbyState;
  players: Partial<Record<Role, PlayerSnapshot>>;
  shared?: SharedSnapshot;
  guestInput?: { dir: Direction; seq: number };
}

const DIR_VECTORS: Record<Direction, Point> = {
  UP: { x: 0, y: -1 },
  DOWN: { x: 0, y: 1 },
  LEFT: { x: -1, y: 0 },
  RIGHT: { x: 1, y: 0 },
};

const OPPOSITE: Record<Direction, Direction> = {
  UP: 'DOWN',
  DOWN: 'UP',
  LEFT: 'RIGHT',
  RIGHT: 'LEFT',
};

const KEY_DIRECTION: Record<string, Direction> = {
  ArrowUp: 'UP',
  ArrowDown: 'DOWN',
  ArrowLeft: 'LEFT',
  ArrowRight: 'RIGHT',
  KeyW: 'UP',
  KeyS: 'DOWN',
  KeyA: 'LEFT',
  KeyD: 'RIGHT',
};

const SPEED_TABLE: Record<Difficulty, { base: number; min: number; step: number; mult: number }> = {
  easy: { base: 165, min: 105, step: 2, mult: 1 },
  normal: { base: 125, min: 65, step: 3, mult: 1 },
  hard: { base: 92, min: 52, step: 3, mult: 1.5 },
  insane: { base: 72, min: 46, step: 2, mult: 2 },
};

const GOLDEN_LIFETIME_MS = 6000;
const GLITCH_TELEGRAPH_MS = 1500;
const GLITCH_LIFETIME_MS = 8000;
const RESPAWN_MS = 1500;
const SYNC_MS = 180;

const storage = createGameStorage('snake');

function keyOf(x: number, y: number): string {
  return `${x},${y}`;
}

function parseKey(key: string): Point {
  const comma = key.indexOf(',');
  return { x: Number(key.slice(0, comma)), y: Number(key.slice(comma + 1)) };
}

function encodePoint(point: Point, size: number): number {
  return point.y * size + point.x;
}

function decodePoint(code: number, size: number): Point {
  return { x: code % size, y: Math.floor(code / size) };
}

function otherRole(role: Role): Role {
  return role === 'host' ? 'guest' : 'host';
}

function isEditableFocused(): boolean {
  const active = document.activeElement;
  if (!active) return false;
  const tag = active.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (active as HTMLElement).isContentEditable;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toDirection(value: unknown): Direction | null {
  return value === 'UP' || value === 'DOWN' || value === 'LEFT' || value === 'RIGHT' ? value : null;
}

function bestStorageKey(config: SnakeConfig): string {
  return `best:${config.difficulty}:${config.walls}`;
}

function defaultConfig(): SnakeConfig {
  return { difficulty: 'normal', gridSize: 20, walls: 'solid', maze: 'open', bonusOrb: true };
}

function defaultRules(): LobbyRules {
  return {
    ...defaultConfig(),
    variant: 'mirror-race',
    sabotage: true,
    winCondition: 'time-90',
  };
}

function tickMsFor(config: SnakeConfig, score: number): number {
  const table = SPEED_TABLE[config.difficulty];
  return Math.max(table.min, table.base - Math.floor(score / 2) * table.step);
}

function pointsForOrb(config: SnakeConfig): number {
  return Math.max(1, Math.round(SPEED_TABLE[config.difficulty].mult));
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Maze + spawning
// ---------------------------------------------------------------------------

function buildObstacles(size: number, maze: MazeMode): Set<string> {
  const obstacles = new Set<string>();
  const half = Math.floor(size / 2);
  const add = (x: number, y: number) => {
    if (x >= 1 && x < size - 1 && y >= 1 && y < size - 1) obstacles.add(keyOf(x, y));
  };
  if (maze === 'corners') {
    const blocks: Point[] = [
      { x: 3, y: 3 },
      { x: size - 4, y: 3 },
      { x: 3, y: size - 4 },
      { x: size - 4, y: size - 4 },
    ];
    for (const block of blocks) {
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) add(block.x + dx, block.y + dy);
    }
  } else if (maze === 'cross') {
    for (let i = 3; i < size - 3; i++) {
      add(i, half);
      add(half, i);
    }
    obstacles.delete(keyOf(half, half));
  } else if (maze === 'corridors') {
    const rows = [Math.floor(size * 0.3), half, Math.floor(size * 0.7)];
    for (const y of rows) {
      for (let x = 2; x < size - 2; x++) {
        if (x === half - 1 || x === half || x === half + 1) continue;
        add(x, y);
      }
    }
  }
  return obstacles;
}

function createInitialSnake(size: number, index: number, total: number): Point[] {
  const mid = Math.floor(size / 2);
  if (total === 1) {
    return [
      { x: mid, y: mid },
      { x: mid - 1, y: mid },
      { x: mid - 2, y: mid },
    ];
  }
  if (index === 0) {
    return [
      { x: 4, y: mid },
      { x: 3, y: mid },
      { x: 2, y: mid },
    ];
  }
  return [
    { x: size - 5, y: mid },
    { x: size - 4, y: mid },
    { x: size - 3, y: mid },
  ];
}

function initialDirections(total: number): Direction[] {
  return total === 1 ? ['RIGHT'] : ['RIGHT', 'LEFT'];
}

function createEngine(config: SnakeConfig, snakeCount: number): EngineState {
  const snakes: Point[][] = [];
  for (let i = 0; i < snakeCount; i++) snakes.push(createInitialSnake(config.gridSize, i, snakeCount));
  return {
    size: config.gridSize,
    walls: config.walls,
    obstacles: buildObstacles(config.gridSize, config.maze),
    snakes,
    directions: initialDirections(snakeCount),
    queues: Array.from({ length: snakeCount }, () => []),
    foods: [],
    golden: null,
    glitches: [],
    scores: Array.from({ length: snakeCount }, () => 0),
    alive: Array.from({ length: snakeCount }, () => true),
    orbsEaten: Array.from({ length: snakeCount }, () => 0),
    streakCount: Array.from({ length: snakeCount }, () => 0),
    streakExpiresAt: Array.from({ length: snakeCount }, () => 0),
  };
}

function occupiedKeys(state: EngineState, exceptSnake?: number): Set<string> {
  const occupied = new Set(state.obstacles);
  state.snakes.forEach((snake, index) => {
    if (exceptSnake !== undefined && index === exceptSnake) return;
    for (const segment of snake) occupied.add(keyOf(segment.x, segment.y));
  });
  for (const food of state.foods) occupied.add(keyOf(food.x, food.y));
  if (state.golden) occupied.add(keyOf(state.golden.point.x, state.golden.point.y));
  for (const glitch of state.glitches) occupied.add(keyOf(glitch.point.x, glitch.point.y));
  return occupied;
}

function spawnFoodWithRng(
  state: EngineState,
  index: number,
  rand: () => number,
  avoidNearHead?: Point,
): Point | null {
  const occupied = occupiedKeys(state);
  const available: Point[] = [];
  for (let y = 0; y < state.size; y++) {
    for (let x = 0; x < state.size; x++) {
      const key = keyOf(x, y);
      if (occupied.has(key)) continue;
      if (avoidNearHead) {
        const head = state.snakes[avoidNearHead === state.snakes[1]?.[0] ? 1 : 0]?.[0];
        if (head && Math.abs(head.x - x) + Math.abs(head.y - y) < 4) continue;
      }
      available.push({ x, y });
    }
  }
  if (available.length === 0) return null;
  const point = available[Math.floor(rand() * available.length)];
  state.foods[index] = point;
  return point;
}

function spawnGolden(state: EngineState, rand: () => number): boolean {
  const occupied = occupiedKeys(state);
  const available: Point[] = [];
  for (let y = 0; y < state.size; y++) {
    for (let x = 0; x < state.size; x++) {
      if (!occupied.has(keyOf(x, y))) available.push({ x, y });
    }
  }
  if (available.length === 0) return false;
  state.golden = {
    point: available[Math.floor(rand() * available.length)],
    spawnedAt: Date.now(),
  };
  return true;
}

function spawnGlitches(state: EngineState, targetSnakeIndex: number, rand: () => number): boolean {
  const occupied = occupiedKeys(state);
  const head = state.snakes[targetSnakeIndex]?.[0];
  const available: Point[] = [];
  for (let y = 0; y < state.size; y++) {
    for (let x = 0; x < state.size; x++) {
      const key = keyOf(x, y);
      if (occupied.has(key)) continue;
      if (head && Math.abs(head.x - x) + Math.abs(head.y - y) < 4) continue;
      available.push({ x, y });
    }
  }
  if (available.length < 2) return false;
  const picks = shuffledCopy(available, rand).slice(0, 2);
  const now = Date.now();
  for (const point of picks) {
    state.glitches.push({ point, solidAt: now + GLITCH_TELEGRAPH_MS });
  }
  return true;
}

function shuffledCopy<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function wrapPoint(point: Point, size: number, walls: WallsMode): Point | null {
  if (point.x >= 0 && point.x < size && point.y >= 0 && point.y < size) return point;
  if (walls !== 'wrap') return null;
  return {
    x: ((point.x % size) + size) % size,
    y: ((point.y % size) + size) % size,
  };
}

// ---------------------------------------------------------------------------
// AI bot (shared arena)
// ---------------------------------------------------------------------------

function bfsPath(
  state: EngineState,
  snakeIndex: number,
  target: Point,
  blockedExtra: Set<string>,
): Point[] | null {
  const start = state.snakes[snakeIndex][0];
  const blocked = new Set(state.obstacles);
  state.snakes.forEach((snake, index) => {
    if (index === snakeIndex) {
      for (const segment of snake.slice(0, -1)) blocked.add(keyOf(segment.x, segment.y));
    } else {
      for (const segment of snake) blocked.add(keyOf(segment.x, segment.y));
    }
  });
  for (const glitch of state.glitches) {
    if (Date.now() >= glitch.solidAt) blocked.add(keyOf(glitch.point.x, glitch.point.y));
  }
  for (const key of blockedExtra) blocked.add(key);

  const queue: Point[] = [start];
  const parent = new Map<string, string | null>();
  parent.set(keyOf(start.x, start.y), null);
  while (queue.length > 0) {
    const current = queue.shift() as Point;
    if (current.x === target.x && current.y === target.y) {
      const path: Point[] = [];
      let cursor: string | null = keyOf(current.x, current.y);
      while (cursor) {
        path.unshift(parseKey(cursor));
        cursor = parent.get(cursor) ?? null;
      }
      return path.slice(1);
    }
    for (const dir of Object.values(DIR_VECTORS)) {
      const nx = current.x + dir.x;
      const ny = current.y + dir.y;
      const wrapped = wrapPoint({ x: nx, y: ny }, state.size, state.walls);
      if (!wrapped) continue;
      const key = keyOf(wrapped.x, wrapped.y);
      if (blocked.has(key) || parent.has(key)) continue;
      if (!(wrapped.x === target.x && wrapped.y === target.y) && blocked.has(key)) continue;
      parent.set(key, keyOf(current.x, current.y));
      queue.push(wrapped);
    }
  }
  return null;
}

function floodFillCount(state: EngineState, snakeIndex: number, start: Point): number {
  const blocked = new Set(state.obstacles);
  state.snakes.forEach((snake, index) => {
    if (index === snakeIndex) {
      for (const segment of snake.slice(0, -1)) blocked.add(keyOf(segment.x, segment.y));
    } else {
      for (const segment of snake) blocked.add(keyOf(segment.x, segment.y));
    }
  });
  const seen = new Set<string>([keyOf(start.x, start.y)]);
  const queue: Point[] = [start];
  while (queue.length > 0) {
    const current = queue.shift() as Point;
    for (const dir of Object.values(DIR_VECTORS)) {
      const wrapped = wrapPoint({ x: current.x + dir.x, y: current.y + dir.y }, state.size, state.walls);
      if (!wrapped) continue;
      const key = keyOf(wrapped.x, wrapped.y);
      if (blocked.has(key) || seen.has(key)) continue;
      seen.add(key);
      queue.push(wrapped);
    }
  }
  return seen.size;
}

function directionToward(from: Point, to: Point, size: number, walls: WallsMode): Direction | null {
  const dxRaw = to.x - from.x;
  const dyRaw = to.y - from.y;
  let dx = dxRaw;
  let dy = dyRaw;
  if (walls === 'wrap') {
    if (dxRaw > size / 2) dx = dxRaw - size;
    if (dxRaw < -size / 2) dx = dxRaw + size;
    if (dyRaw > size / 2) dy = dyRaw - size;
    if (dyRaw < -size / 2) dy = dyRaw + size;
  }
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'RIGHT' : 'LEFT';
  if (dy !== 0) return dy > 0 ? 'DOWN' : 'UP';
  return dx > 0 ? 'RIGHT' : dx < 0 ? 'LEFT' : null;
}

function chooseAiDirection(state: EngineState, snakeIndex: number, level: 'easy' | 'medium' | 'hard'): Direction {
  const snake = state.snakes[snakeIndex];
  const head = snake[0];
  const current = state.directions[snakeIndex];
  const target = state.foods[0] ?? state.golden?.point ?? null;

  const safeDirections = (Object.keys(DIR_VECTORS) as Direction[]).filter((dir) => {
    if (dir === OPPOSITE[current]) return false;
    const vector = DIR_VECTORS[dir];
    const next = wrapPoint({ x: head.x + vector.x, y: head.y + vector.y }, state.size, state.walls);
    if (!next) return false;
    if (state.obstacles.has(keyOf(next.x, next.y))) return false;
    const willEat = state.foods.some((food) => food.x === next.x && food.y === next.y) ||
      (state.golden?.point.x === next.x && state.golden?.point.y === next.y);
    const bodies: Set<string> = new Set();
    state.snakes.forEach((candidate, index) => {
      const body = index === snakeIndex && !willEat ? candidate.slice(0, -1) : candidate;
      for (const segment of body) bodies.add(keyOf(segment.x, segment.y));
    });
    if (bodies.has(keyOf(next.x, next.y))) return false;
    for (const glitch of state.glitches) {
      if (Date.now() >= glitch.solidAt && glitch.point.x === next.x && glitch.point.y === next.y) return false;
    }
    return true;
  });

  if (safeDirections.length === 0) return current;

  if (level === 'easy') {
    if (target) {
      const toward = directionToward(head, target, state.size, state.walls);
      if (toward && safeDirections.includes(toward)) return toward;
    }
    return safeDirections[Math.floor(Math.random() * safeDirections.length)];
  }

  if (target) {
    const path = bfsPath(state, snakeIndex, target, new Set());
    if (path && path.length > 0) {
      const toward = directionToward(head, path[0], state.size, state.walls);
      if (toward && safeDirections.includes(toward)) return toward;
    }
  }

  if (level === 'medium') {
    return safeDirections[0];
  }

  // Hard: flood-fill survival + light cutoff toward the opponent head.
  let best: Direction = safeDirections[0];
  let bestScore = -Infinity;
  const opponentHead = state.snakes[1 - snakeIndex]?.[0];
  for (const dir of safeDirections) {
    const vector = DIR_VECTORS[dir];
    const next = wrapPoint({ x: head.x + vector.x, y: head.y + vector.y }, state.size, state.walls);
    if (!next) continue;
    const space = floodFillCount(state, snakeIndex, next);
    let score = space;
    if (space < snake.length) score -= 10000;
    if (opponentHead && target) {
      const myDist = Math.abs(next.x - target.x) + Math.abs(next.y - target.y);
      const oppDist = Math.abs(opponentHead.x - target.x) + Math.abs(opponentHead.y - target.y);
      if (myDist <= oppDist) score += 40;
    }
    if (score > bestScore) {
      bestScore = score;
      best = dir;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Canvas renderer (with interpolation between logic ticks)
// ---------------------------------------------------------------------------

function lerpPoint(a: Point, b: Point, alpha: number, size: number, walls: WallsMode): Point {
  if (walls === 'wrap') {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    if (dx > size / 2) dx -= size;
    if (dx < -size / 2) dx += size;
    if (dy > size / 2) dy -= size;
    if (dy < -size / 2) dy += size;
    return { x: a.x + dx * alpha, y: a.y + dy * alpha };
  }
  return { x: a.x + (b.x - a.x) * alpha, y: a.y + (b.y - a.y) * alpha };
}

interface RenderSnake {
  segments: Point[];
  color: string;
  headColor: string;
  direction: Direction;
}

function drawSnakeOnCanvas(
  ctx: CanvasRenderingContext2D,
  render: RenderSnake,
  cell: number,
  size: number,
  walls: WallsMode,
) {
  const { segments, color, headColor, direction } = render;
  const toPx = (point: Point) => ({ x: (point.x + 0.5) * cell, y: (point.y + 0.5) * cell });

  // Draw wrapped copies so a snake crossing the seam never smears.
  const offsets: Point[] = walls === 'wrap' ? [{ x: 0, y: 0 }, { x: -size, y: 0 }, { x: size, y: 0 }, { x: 0, y: -size }, { x: 0, y: size }] : [{ x: 0, y: 0 }];

  for (const offset of offsets) {
    const shifted = segments.map((segment) => ({
      x: segment.x + offset.x,
      y: segment.y + offset.y,
    }));
    const pad = Math.max(1.5, cell * 0.09);
    for (let i = shifted.length - 1; i >= 0; i--) {
      const seg = shifted[i];
      const center = toPx(seg);
      ctx.save();
      if (i === 0) {
        ctx.shadowColor = headColor;
        ctx.shadowBlur = 12;
        ctx.fillStyle = headColor;
      } else {
        const ratio = 1 - i / Math.max(shifted.length, 1);
        ctx.fillStyle = color === '#34d399' ? `hsl(162 72% ${Math.round(36 + ratio * 18)}%)` : `hsl(348 82% ${Math.round(48 + ratio * 14)}%)`;
      }
      ctx.beginPath();
      ctx.roundRect(center.x - cell / 2 + pad, center.y - cell / 2 + pad, cell - pad * 2, cell - pad * 2, i === 0 ? cell * 0.28 : cell * 0.22);
      ctx.fill();
      ctx.restore();
    }
    const head = shifted[0];
    if (head && head.x >= -1 && head.x < size + 1 && head.y >= -1 && head.y < size + 1) {
      const center = toPx(head);
      const eyeSize = Math.max(2, cell * 0.11);
      const forward = cell * 0.16;
      const side = cell * 0.16;
      let e1: Point = { x: 0, y: 0 };
      let e2: Point = { x: 0, y: 0 };
      if (direction === 'RIGHT') { e1 = { x: center.x + forward, y: center.y - side }; e2 = { x: center.x + forward, y: center.y + side }; }
      else if (direction === 'LEFT') { e1 = { x: center.x - forward, y: center.y - side }; e2 = { x: center.x - forward, y: center.y + side }; }
      else if (direction === 'UP') { e1 = { x: center.x - side, y: center.y - forward }; e2 = { x: center.x + side, y: center.y - forward }; }
      else { e1 = { x: center.x - side, y: center.y + forward }; e2 = { x: center.x + side, y: center.y + forward }; }
      ctx.fillStyle = '#04121b';
      ctx.beginPath();
      ctx.arc(e1.x, e1.y, eyeSize, 0, Math.PI * 2);
      ctx.arc(e2.x, e2.y, eyeSize, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawBoardScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: EngineState,
  prevSnakes: Point[][],
  alpha: number,
  config: SnakeConfig,
  snakeColors: { color: string; headColor: string }[],
  countdownText: string | null,
  now: number,
) {
  const size = state.size;
  const cell = Math.min(width, height) / size;
  const offsetX = (width - cell * size) / 2;
  const offsetY = (height - cell * size) / 2;

  ctx.fillStyle = '#070b14';
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.translate(offsetX, offsetY);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
  ctx.lineWidth = 1;
  for (let i = 1; i < size; i++) {
    const pos = Math.round(i * cell) + 0.5;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, cell * size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(cell * size, pos);
    ctx.stroke();
  }

  // Maze obstacles
  ctx.fillStyle = '#1e293b';
  for (const key of state.obstacles) {
    const point = parseKey(key);
    ctx.beginPath();
    ctx.roundRect(point.x * cell + 2, point.y * cell + 2, cell - 4, cell - 4, cell * 0.18);
    ctx.fill();
  }

  // Glitch blocks (telegraph dashed purple, then solid)
  for (const glitch of state.glitches) {
    const solid = now >= glitch.solidAt;
    const x = glitch.point.x * cell;
    const y = glitch.point.y * cell;
    ctx.save();
    if (solid) {
      ctx.fillStyle = '#a855f7';
      ctx.shadowColor = '#a855f7';
      ctx.shadowBlur = 10;
      ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4);
    } else {
      const blink = Math.floor(now / 180) % 2 === 0;
      ctx.strokeStyle = blink ? '#c084fc' : 'rgba(192, 132, 252, 0.35)';
      ctx.lineWidth = 2;
      ctx.setLineDash([cell * 0.18, cell * 0.12]);
      ctx.strokeRect(x + 3, y + 3, cell - 6, cell - 6);
    }
    ctx.restore();
  }

  // Foods
  for (const food of state.foods) {
    const cx = (food.x + 0.5) * cell;
    const cy = (food.y + 0.5) * cell;
    const radius = cell * 0.34;
    ctx.save();
    ctx.shadowColor = '#fb7185';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fecdd3';
    ctx.beginPath();
    ctx.arc(cx - radius * 0.25, cy - radius * 0.25, radius * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Golden core with countdown ring
  if (state.golden) {
    const golden = state.golden;
    const cx = (golden.point.x + 0.5) * cell;
    const cy = (golden.point.y + 0.5) * cell;
    const radius = cell * 0.36;
    const remaining = Math.max(0, golden.spawnedAt + GOLDEN_LIFETIME_MS - now);
    const frac = remaining / GOLDEN_LIFETIME_MS;
    ctx.save();
    ctx.shadowColor = '#fbbf24';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = Math.max(1.5, cell * 0.08);
    ctx.beginPath();
    ctx.arc(cx, cy, radius + cell * 0.16, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#451a03';
    ctx.font = `800 ${Math.max(9, cell * 0.42)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★', cx, cy + 1);
    ctx.restore();
  }

  // Snakes interpolated toward the latest logic tick.
  state.snakes.forEach((snake, index) => {
    if (snake.length === 0) return;
    const prev = prevSnakes[index] ?? snake;
    const segments = snake.map((segment, segIndex) => {
      const prevSegment = prev[Math.min(segIndex, prev.length - 1)] ?? segment;
      return lerpPoint(prevSegment, segment, alpha, size, config.walls);
    });
    const colors = snakeColors[index] ?? snakeColors[0];
    drawSnakeOnCanvas(ctx, { segments, color: colors.color, headColor: colors.headColor, direction: state.directions[index] }, cell, size, config.walls);
  });

  // Border: dashed cyan for wrap, solid for solid walls.
  ctx.save();
  if (config.walls === 'wrap') {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
  } else {
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
    ctx.lineWidth = 1.5;
  }
  ctx.strokeRect(1, 1, cell * size - 2, cell * size - 2);
  ctx.restore();

  if (countdownText) {
    ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
    ctx.font = `800 ${Math.round(cell * 2.2)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(countdownText, (cell * size) / 2, (cell * size) / 2);
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Lobby parsing / shared helpers
// ---------------------------------------------------------------------------

function parseRules(raw: unknown): LobbyRules {
  const fallback = defaultRules();
  if (!isRecord(raw)) return fallback;
  return {
    difficulty: raw.difficulty === 'easy' || raw.difficulty === 'hard' || raw.difficulty === 'insane' ? (raw.difficulty as Difficulty) : 'normal',
    gridSize: raw.gridSize === 15 || raw.gridSize === 26 || raw.gridSize === 22 ? raw.gridSize : 20,
    walls: raw.walls === 'wrap' ? 'wrap' : 'solid',
    maze: raw.maze === 'corners' || raw.maze === 'cross' || raw.maze === 'corridors' ? (raw.maze as MazeMode) : 'open',
    bonusOrb: raw.bonusOrb !== false,
    variant: raw.variant === 'shared-arena' ? 'shared-arena' : 'mirror-race',
    sabotage: raw.sabotage !== false,
    winCondition:
      raw.winCondition === 'last-standing' || raw.winCondition === 'first-25' || raw.winCondition === 'bo3' || raw.winCondition === 'bo5'
        ? (raw.winCondition as WinCondition)
        : 'time-90',
  };
}

function createLobby(first: Role, owner: string, rules: LobbyRules = defaultRules()): LobbyState {
  return {
    owner,
    phase: 'lobby',
    ready: { host: false, guest: false },
    round: 1,
    startedAt: null,
    seed: Math.floor(Math.random() * 2_000_000_000) + 1,
    firstPlayer: first,
    rules,
    result: null,
  };
}

function parseLobby(raw: unknown, fallbackFirst: Role): LobbyState {
  const fallback = createLobby(fallbackFirst, 'unknown');
  if (!isRecord(raw)) return fallback;
  const phase = raw.phase === 'running' || raw.phase === 'done' || raw.phase === 'lobby' ? raw.phase : 'lobby';
  const readyRaw = isRecord(raw.ready) ? raw.ready : {};
  let result: LobbyState['result'] = null;
  if (isRecord(raw.result) && (raw.result.winner === 'host' || raw.result.winner === 'guest' || raw.result.winner === 'draw')) {
    result = {
      winner: raw.result.winner,
      reason:
        raw.result.reason === 'crash' || raw.result.reason === 'target' || raw.result.reason === 'rounds' || raw.result.reason === 'forfeit'
          ? raw.result.reason
          : 'score',
      hostScore: typeof raw.result.hostScore === 'number' ? raw.result.hostScore : 0,
      guestScore: typeof raw.result.guestScore === 'number' ? raw.result.guestScore : 0,
    };
  }
  return {
    owner: typeof raw.owner === 'string' ? raw.owner : fallback.owner,
    phase,
    ready: { host: readyRaw.host === true, guest: readyRaw.guest === true },
    round: typeof raw.round === 'number' && raw.round >= 1 ? Math.floor(raw.round) : 1,
    startedAt: typeof raw.startedAt === 'number' ? raw.startedAt : null,
    seed: typeof raw.seed === 'number' ? raw.seed : fallback.seed,
    firstPlayer: raw.firstPlayer === 'guest' ? 'guest' : fallbackFirst,
    rules: parseRules(raw.rules),
    result,
  };
}

function parsePlayerSnapshot(raw: unknown): PlayerSnapshot | null {
  if (!isRecord(raw) || !Array.isArray(raw.snake)) return null;
  if (!raw.snake.every((value) => typeof value === 'number')) return null;
  return {
    seq: typeof raw.seq === 'number' ? raw.seq : 0,
    score: typeof raw.score === 'number' ? raw.score : 0,
    alive: raw.alive !== false,
    snake: raw.snake as number[],
    food: typeof raw.food === 'number' ? raw.food : undefined,
    goldenFood: typeof raw.goldenFood === 'number' ? raw.goldenFood : null,
    sabotageSentCount: typeof raw.sabotageSentCount === 'number' ? raw.sabotageSentCount : 0,
  };
}

function parseSharedSnapshot(raw: unknown): SharedSnapshot | null {
  if (!isRecord(raw) || !Array.isArray(raw.snakes)) return null;
  const snakes: number[][] = [];
  for (const entry of raw.snakes) {
    if (!Array.isArray(entry) || !entry.every((value) => typeof value === 'number')) return null;
    snakes.push(entry as number[]);
  }
  return {
    seq: typeof raw.seq === 'number' ? raw.seq : 0,
    tickMs: typeof raw.tickMs === 'number' ? raw.tickMs : 125,
    snakes,
    foods: Array.isArray(raw.foods) ? raw.foods.filter((value): value is number => typeof value === 'number') : [],
    goldenFood: typeof raw.goldenFood === 'number' ? raw.goldenFood : null,
    scores: Array.isArray(raw.scores) ? raw.scores.filter((value): value is number => typeof value === 'number') : [],
    alive: Array.isArray(raw.alive) ? raw.alive.map((value) => value !== false) : [],
    phase: raw.phase === 'over' ? 'over' : 'playing',
    winner: raw.winner === 'host' || raw.winner === 'guest' || raw.winner === 'draw' ? raw.winner : null,
  };
}

function readOnlineState(match: MatchRow | null, fallbackFirst: Role): OnlineState {
  const raw = match?.state ?? {};
  const lobby = parseLobby(raw.lobby, fallbackFirst);
  const playersRaw = isRecord(raw.players) ? raw.players : {};
  const players: Partial<Record<Role, PlayerSnapshot>> = {};
  const hostSnap = parsePlayerSnapshot(playersRaw.host);
  const guestSnap = parsePlayerSnapshot(playersRaw.guest);
  if (hostSnap) players.host = hostSnap;
  if (guestSnap) players.guest = guestSnap;
  const shared = parseSharedSnapshot(raw.shared);
  let guestInput: OnlineState['guestInput'];
  if (isRecord(raw.guestInput)) {
    const dir = toDirection(raw.guestInput.dir);
    if (dir) {
      guestInput = { dir, seq: typeof raw.guestInput.seq === 'number' ? raw.guestInput.seq : 0 };
    }
  }
  return { lobby, players, shared: shared ?? undefined, guestInput };
}

async function mergeMatchState(
  matchId: string,
  mutate: (state: Record<string, unknown>) => Record<string, unknown>,
): Promise<boolean> {
  const fresh = await getMatch(matchId);
  if (!fresh) return false;
  const base = { ...(fresh.state ?? {}) };
  const next = mutate(base);
  if (next === base) return false;
  const updated = await updateMatchState(matchId, { state: next });
  return updated !== null;
}

function useHighScore(config: SnakeConfig) {
  const [best, setBest] = useState<number>(() => storage.get<number>(bestStorageKey(config), 0));
  const key = bestStorageKey(config);
  useEffect(() => {
    setBest(storage.get<number>(key, 0));
  }, [key]);
  return { best, setBest, key };
}

// ---------------------------------------------------------------------------
// Left-column controls shared by every Snake screen
// ---------------------------------------------------------------------------

function ModeButtons({
  mode,
  onModeChange,
  disabled = false,
}: {
  mode: UiMode;
  onModeChange: (mode: UiMode) => void;
  disabled?: boolean;
}) {
  return (
    <div className="snake-mode-group">
      <button type="button" className={`btn ${mode === 'solo' ? 'btn-primary' : ''}`} disabled={disabled} onClick={() => onModeChange('solo')}>
        Solo
      </button>
      <button type="button" className={`btn ${mode === '1v1' ? 'btn-primary' : ''}`} disabled={disabled} onClick={() => onModeChange('1v1')}>
        1v1
      </button>
    </div>
  );
}

function ClassicPills({
  config,
  disabled,
  onChange,
  showGridOptions,
}: {
  config: SnakeConfig;
  disabled: boolean;
  onChange: (config: SnakeConfig) => void;
  showGridOptions: number[];
}) {
  const group = (
    label: string,
    options: { value: string; label: string }[],
    value: string,
    apply: (value: string) => void,
  ) => (
    <div className="snake-pill-row" key={label}>
      <span className="snake-pill-label">{label}</span>
      <span className="snake-pills">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`btn snake-pill ${value === option.value ? 'btn-primary' : ''}`}
            disabled={disabled}
            onClick={() => apply(option.value)}
          >
            {option.label}
          </button>
        ))}
      </span>
    </div>
  );

  return (
    <div className="snake-rules">
      {group(
        'Speed',
        [
          { value: 'easy', label: 'Easy' },
          { value: 'normal', label: 'Normal' },
          { value: 'hard', label: 'Hard' },
          { value: 'insane', label: 'Insane' },
        ],
        config.difficulty,
        (value) => onChange({ ...config, difficulty: value as Difficulty }),
      )}
      {group(
        'Grid',
        showGridOptions.map((size) => ({ value: String(size), label: `${size}×${size}` })),
        String(config.gridSize),
        (value) => onChange({ ...config, gridSize: Number(value) }),
      )}
      {group(
        'Walls',
        [
          { value: 'solid', label: 'Solid' },
          { value: 'wrap', label: 'Wrap' },
        ],
        config.walls,
        (value) => onChange({ ...config, walls: value as WallsMode }),
      )}
      {group(
        'Maze',
        [
          { value: 'open', label: 'Open' },
          { value: 'corners', label: 'Corners' },
          { value: 'cross', label: 'Cross' },
          { value: 'corridors', label: 'Corridors' },
        ],
        config.maze,
        (value) => onChange({ ...config, maze: value as MazeMode }),
      )}
      {group(
        'Golden Core',
        [
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ],
        config.bonusOrb ? 'on' : 'off',
        (value) => onChange({ ...config, bonusOrb: value === 'on' }),
      )}
    </div>
  );
}

function DPad({ onDirection }: { onDirection: (dir: Direction) => void }) {
  const press = (dir: Direction) => (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    onDirection(dir);
  };
  return (
    <div className="snake-dpad" aria-label="Touch directional controls">
      <button type="button" className="snake-dpad-btn snake-dpad-up" aria-label="Move up" onMouseDown={press('UP')} onTouchStart={press('UP')}>▲</button>
      <button type="button" className="snake-dpad-btn snake-dpad-left" aria-label="Move left" onMouseDown={press('LEFT')} onTouchStart={press('LEFT')}>◀</button>
      <button type="button" className="snake-dpad-btn snake-dpad-down" aria-label="Move down" onMouseDown={press('DOWN')} onTouchStart={press('DOWN')}>▼</button>
      <button type="button" className="snake-dpad-btn snake-dpad-right" aria-label="Move right" onMouseDown={press('RIGHT')} onTouchStart={press('RIGHT')}>▶</button>
    </div>
  );
}

function useSwipe(
  ref: React.RefObject<HTMLElement | null>,
  onDirection: (dir: Direction) => void,
) {
  const startRef = useRef<Point | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const onTouchStart = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (touch) startRef.current = { x: touch.clientX, y: touch.clientY };
    };
    const onTouchMove = (e: TouchEvent) => {
      const start = startRef.current;
      const touch = e.touches[0];
      if (!start || !touch) return;
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (Math.abs(dx) < 18 && Math.abs(dy) < 18) return;
      if (Math.abs(dx) > Math.abs(dy)) onDirection(dx > 0 ? 'RIGHT' : 'LEFT');
      else onDirection(dy > 0 ? 'DOWN' : 'UP');
      startRef.current = { x: touch.clientX, y: touch.clientY };
    };
    const onTouchEnd = () => {
      startRef.current = null;
    };
    element.addEventListener('touchstart', onTouchStart, { passive: true });
    element.addEventListener('touchmove', onTouchMove, { passive: true });
    element.addEventListener('touchend', onTouchEnd);
    return () => {
      element.removeEventListener('touchstart', onTouchStart);
      element.removeEventListener('touchmove', onTouchMove);
      element.removeEventListener('touchend', onTouchEnd);
    };
  }, [onDirection, ref]);
}

function enqueueDirection(state: EngineState, snakeIndex: number, dir: Direction) {
  const queue = state.queues[snakeIndex];
  const planned = queue.length > 0 ? queue[queue.length - 1] : state.directions[snakeIndex];
  if (dir === planned || dir === OPPOSITE[planned]) return;
  if (queue.length < 2) queue.push(dir);
}

const SNAKE_COLORS = [
  { color: '#34d399', headColor: '#34d399' },
  { color: '#fb7185', headColor: '#fb7185' },
];

// ---------------------------------------------------------------------------
// Solo Classic + Solo vs AI (local engine, RAF interpolation)
// ---------------------------------------------------------------------------

interface SoloProps {
  mode: UiMode;
  versusKind: VersusKind;
  onModeChange: (mode: UiMode) => void;
  onVersusKindChange: (kind: VersusKind) => void;
  onScoreChange?: (score: number) => void;
  onHighScoreChange?: (best: number) => void;
  onExtraStatsChange?: (stats: GameExtraStat[]) => void;
}

function SoloGame({
  mode,
  versusKind,
  onModeChange,
  onVersusKindChange,
  onScoreChange,
  onHighScoreChange,
  onExtraStatsChange,
}: SoloProps) {
  const [variant, setVariant] = useState<SoloVariant>('classic');
  const [config, setConfig] = useState<SnakeConfig>(defaultConfig);
  const [aiLevel, setAiLevel] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [phase, setPhase] = useState<EnginePhase>('ready');
  const [scoreUi, setScoreUi] = useState(0);
  const [isNewRecord, setIsNewRecord] = useState(false);
  const [countdown, setCountdown] = useState<string | null>(null);
  const [roundWins, setRoundWins] = useState<[number, number]>([0, 0]);
  const [roundResult, setRoundResult] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const boardWrapRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<EngineState | null>(null);
  const prevRef = useRef<Point[][]>([]);
  const phaseRef = useRef<EnginePhase>('ready');
  const configRef = useRef(config);
  const variantRef = useRef(variant);
  const aiLevelRef = useRef(aiLevel);
  const randRef = useRef<() => number>(mulberry32(Math.floor(Math.random() * 2_000_000_000) + 1));
  const lastTickRef = useRef(0);
  const roundWinsRef = useRef<[number, number]>([0, 0]);

  const { best, setBest, key: bestKey } = useHighScore(config);

  useEffect(() => {
    configRef.current = config;
    variantRef.current = variant;
    aiLevelRef.current = aiLevel;
  }, [aiLevel, config, variant]);

  const syncPhase = useCallback((next: EnginePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const resetEngine = useCallback(
    (nextConfig: SnakeConfig, nextVariant: SoloVariant, countdownMs = 0) => {
      const count = nextVariant === 'classic' ? 1 : 2;
      const state = createEngine(nextConfig, count);
      randRef.current = mulberry32(Math.floor(Math.random() * 2_000_000_000) + 1);
      for (let i = 0; i < count; i++) spawnFoodWithRng(state, i, randRef.current);
      stateRef.current = state;
      prevRef.current = state.snakes.map((snake) => snake.map((p) => ({ ...p })));
      lastTickRef.current = performance.now();
      setScoreUi(0);
      setIsNewRecord(false);
      setRoundResult(null);
      onScoreChange?.(0);
      if (countdownMs > 0) {
        syncPhase('countdown');
        const start = Date.now();
        const labels = ['3', '2', '1', 'GO!'];
        for (let i = 0; i < labels.length; i++) {
          window.setTimeout(() => {
            setCountdown(labels[i]);
            playSfx(i === labels.length - 1 ? 'start' : 'tick');
            if (i === labels.length - 1) {
              window.setTimeout(() => {
                setCountdown(null);
                syncPhase('playing');
                lastTickRef.current = performance.now();
              }, 350);
            }
          }, (start - Date.now()) + i * 650);
        }
      } else {
        syncPhase('ready');
      }
    },
    [onScoreChange, syncPhase],
  );

  useEffect(() => {
    resetEngine(config, variant);
    // Only on mount / variant switch. Config changes go through applyConfig.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant]);

  const applyConfig = (nextConfig: SnakeConfig) => {
    setConfig(nextConfig);
    resetEngine(nextConfig, variant);
    playSfx('switch');
  };

  const applyVariant = (nextVariant: SoloVariant) => {
    setVariant(nextVariant);
    setRoundWins([0, 0]);
    roundWinsRef.current = [0, 0];
    resetEngine(config, nextVariant, nextVariant === 'vs-ai' ? 2400 : 0);
    playSfx('switch');
  };

  const enqueue = useCallback((dir: Direction) => {
    const state = stateRef.current;
    if (!state) return;
    if (phaseRef.current === 'ready') {
      if (dir !== OPPOSITE[state.directions[0]]) state.queues[0] = [dir];
      syncPhase('playing');
      lastTickRef.current = performance.now();
      return;
    }
    if (phaseRef.current !== 'playing') return;
    enqueueDirection(state, 0, dir);
  }, [syncPhase]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableFocused()) return;
      const dir = KEY_DIRECTION[e.code];
      if (dir) {
        e.preventDefault();
        enqueue(dir);
        return;
      }
      if (e.code === 'Space' || e.code === 'KeyP') {
        e.preventDefault();
        if (phaseRef.current === 'playing') syncPhase('paused');
        else if (phaseRef.current === 'paused' || phaseRef.current === 'ready') {
          syncPhase('playing');
          lastTickRef.current = performance.now();
        }
        return;
      }
      if (e.code === 'Enter') {
        if (phaseRef.current === 'ready' || phaseRef.current === 'paused') {
          e.preventDefault();
          syncPhase('playing');
          lastTickRef.current = performance.now();
        } else if (phaseRef.current === 'over') {
          e.preventDefault();
          resetEngine(configRef.current, variantRef.current, variantRef.current === 'vs-ai' ? 2400 : 0);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enqueue, resetEngine, syncPhase]);

  useSwipe(boardWrapRef, enqueue);

  useEffect(() => {
    onExtraStatsChange?.([
      { label: 'Length', value: String(stateRef.current?.snakes[0]?.length ?? 3) },
      { label: 'Speed', value: `${tickMsFor(config, scoreUi)}ms` },
    ]);
  }, [config, onExtraStatsChange, scoreUi]);

  useEffect(
    () => () => {
      onExtraStatsChange?.([]);
    },
    [onExtraStatsChange],
  );

  // Render + tick loop.
  useEffect(() => {
    let raf = 0;
    let cancelled = false;

    const resizeCanvas = (canvas: HTMLCanvasElement) => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth || 320;
      const height = canvas.clientHeight || 320;
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      return { width, height, dpr };
    };

    const finishRound = (state: EngineState, winnerIndex: number | null, reason: string) => {
      const wins = [...roundWinsRef.current] as [number, number];
      if (winnerIndex !== null) wins[winnerIndex]++;
      roundWinsRef.current = wins;
      setRoundWins(wins);
      setRoundResult(reason);
      syncPhase('over');
      playSfx(winnerIndex === 0 ? 'win' : winnerIndex === 1 ? 'gameover' : 'bong');
      if (variantRef.current === 'classic') {
        const finalScore = state.scores[0];
        if (storage.saveHighScore(finalScore)) {
          // GameShell high score tracks the plain best; per-config best is below.
        }
        const perConfig = storage.get<number>(bestStorageKey(configRef.current), 0);
        if (finalScore > perConfig) {
          storage.set(bestStorageKey(configRef.current), finalScore);
          setBest(finalScore);
          setIsNewRecord(finalScore > 0);
          onHighScoreChange?.(finalScore);
          playSfx('win');
        }
      }
      if (variantRef.current === 'vs-ai' && (wins[0] >= 2 || wins[1] >= 2)) {
        roundWinsRef.current = [0, 0];
        setRoundWins([0, 0]);
      }
    };

    const stepLogic = () => {
      const state = stateRef.current;
      const cfg = configRef.current;
      if (!state) return;
      const nowMs = Date.now();
      const rand = randRef.current;

      if (cfg.bonusOrb && !state.golden && state.orbsEaten[0] > 0 && state.orbsEaten[0] % 5 === 0) {
        spawnGolden(state, rand);
      }
      if (state.golden && nowMs - state.golden.spawnedAt > GOLDEN_LIFETIME_MS) state.golden = null;
      state.glitches = state.glitches.filter((glitch) => nowMs - (glitch.solidAt - GLITCH_TELEGRAPH_MS) <= GLITCH_LIFETIME_MS);

      if (variantRef.current === 'vs-ai' && state.snakes.length > 1 && state.alive[1]) {
        const aiDir = chooseAiDirection(state, 1, aiLevelRef.current);
        enqueueDirection(state, 1, aiDir);
      }

      type PlannedMove = { nextHead: Point; willEat: boolean; willEatGolden: boolean };
      const planned: PlannedMove[] = state.snakes.map((snake, index) => {
        const queued = state.queues[index].shift();
        if (queued && queued !== OPPOSITE[state.directions[index]]) state.directions[index] = queued;
        const vector = DIR_VECTORS[state.directions[index]];
        return {
          nextHead: { x: snake[0].x + vector.x, y: snake[0].y + vector.y },
          willEat: false,
          willEatGolden: false,
        };
      });

      const wrappedHeads: (Point | null)[] = planned.map((move) => wrapPoint(move.nextHead, state.size, state.walls));
      const dead: boolean[] = state.snakes.map(() => false);
      const deadReason: string[] = state.snakes.map(() => '');

      planned.forEach((move, index) => {
        const wrapped = wrappedHeads[index];
        if (!wrapped) {
          dead[index] = true;
          deadReason[index] = 'wall';
          return;
        }
        if (state.obstacles.has(keyOf(wrapped.x, wrapped.y))) {
          dead[index] = true;
          deadReason[index] = 'obstacle';
          return;
        }
        move.willEat = state.foods.some((food) => food.x === wrapped.x && food.y === wrapped.y);
        move.willEatGolden = !!state.golden && state.golden.point.x === wrapped.x && state.golden.point.y === wrapped.y;
        const solidGlitch = state.glitches.some(
          (glitch) => glitch.point.x === wrapped.x && glitch.point.y === wrapped.y && nowMs >= glitch.solidAt,
        );
        if (solidGlitch) {
          dead[index] = true;
          deadReason[index] = 'glitch';
        }
      });

      // Head-on: longer snake wins.
      if (wrappedHeads.length === 2 && wrappedHeads[0] && wrappedHeads[1]) {
        const a = wrappedHeads[0];
        const b = wrappedHeads[1];
        if (a.x === b.x && a.y === b.y) {
          const lenA = state.snakes[0].length;
          const lenB = state.snakes[1].length;
          if (lenA > lenB) { dead[1] = true; deadReason[1] = 'head-on'; }
          else if (lenB > lenA) { dead[0] = true; deadReason[0] = 'head-on'; }
          else { dead[0] = true; dead[1] = true; deadReason[0] = 'head-on draw'; deadReason[1] = 'head-on draw'; }
        }
      }

      // Body collisions (tails vacate unless eating).
      planned.forEach((move, index) => {
        const wrapped = wrappedHeads[index];
        if (!wrapped || dead[index]) return;
        state.snakes.forEach((snake, otherIndex) => {
          const eats = planned[otherIndex].willEat || planned[otherIndex].willEatGolden;
          const body = otherIndex === index
            ? (move.willEat || move.willEatGolden ? snake : snake.slice(0, -1))
            : (eats ? snake : snake.slice(0, -1));
          if (body.some((segment) => segment.x === wrapped.x && segment.y === wrapped.y)) {
            dead[index] = true;
            deadReason[index] = otherIndex === index ? 'yourself' : 'opponent';
          }
        });
      });

      prevRef.current = state.snakes.map((snake) => snake.map((p) => ({ ...p })));

      state.snakes.forEach((snake, index) => {
        const wrapped = wrappedHeads[index];
        if (!wrapped || dead[index]) {
          state.alive[index] = false;
          return;
        }
        const move = planned[index];
        const nextSnake = [{ ...wrapped }, ...(move.willEat || move.willEatGolden ? snake : snake.slice(0, -1))];
        state.snakes[index] = nextSnake;

        if (move.willEatGolden && state.golden) {
          const remaining = Math.max(0, state.golden.spawnedAt + GOLDEN_LIFETIME_MS - nowMs);
          const bonus = Math.floor(3 + 5 * (remaining / GOLDEN_LIFETIME_MS));
          state.scores[index] += bonus * (SPEED_TABLE[cfg.difficulty].mult >= 1.5 ? Math.round(SPEED_TABLE[cfg.difficulty].mult) : 1);
          state.orbsEaten[index]++;
          state.golden = null;
          playSfx('bong');
          if (index === 0) {
            onScoreChange?.(state.scores[0]);
            setScoreUi(state.scores[0]);
          }
        } else if (move.willEat) {
          state.scores[index] += pointsForOrb(cfg);
          state.orbsEaten[index]++;
          // Speed streak: 3 orbs inside 6s.
          if (nowMs <= state.streakExpiresAt[index]) state.streakCount[index]++;
          else state.streakCount[index] = 1;
          state.streakExpiresAt[index] = nowMs + 6000;
          spawnFoodWithRng(state, index, rand);
          playSfx('collect');
          if (index === 0) {
            onScoreChange?.(state.scores[0]);
            setScoreUi(state.scores[0]);
            const perConfig = storage.get<number>(bestStorageKey(cfg), 0);
            if (state.scores[0] > perConfig) {
              storage.set(bestStorageKey(cfg), state.scores[0]);
              setBest(state.scores[0]);
            }
          }
        }
        // Replenish the second shared food in vs-AI / arena modes.
        if (state.snakes.length > 1 && state.foods.length < 2) {
          spawnFoodWithRng(state, state.foods.length, rand);
        }
      });

      // Death handling.
      const aliveCount = state.alive.filter(Boolean).length;
      if (variantRef.current === 'classic') {
        if (dead[0] || state.snakes[0].length >= state.size * state.size) {
          playSfx('boom');
          finishRound(state, null, state.snakes[0].length >= state.size * state.size ? 'Board cleared!' : `Crashed into ${deadReason[0] || 'a wall'}.`);
        }
      } else if (aliveCount < state.snakes.length) {
        if (!state.alive[0] && !state.alive[1]) {
          finishRound(state, null, 'Draw — both snakes crashed.');
        } else if (!state.alive[0]) {
          finishRound(state, 1, `Your snake crashed (${deadReason[0]}).`);
        } else {
          finishRound(state, 0, `Machine snake crashed (${deadReason[1]}).`);
        }
      } else if (state.snakes[0].length >= state.size * state.size) {
        finishRound(state, 0, 'Board cleared!');
      }
      void bestKey;
    };

    const loop = () => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      const state = stateRef.current;
      const cfg = configRef.current;
      if (canvas && state) {
        const { width, height, dpr } = resizeCanvas(canvas);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          const tickMs = tickMsFor(cfg, state.scores[0] ?? 0);
          const nowPerf = performance.now();
          if (phaseRef.current === 'playing') {
            if (nowPerf - lastTickRef.current >= tickMs) {
              stepLogic();
              lastTickRef.current = nowPerf;
            }
          }
          const elapsed = Math.min(tickMs, Math.max(0, nowPerf - lastTickRef.current));
          const alpha = phaseRef.current === 'playing' ? elapsed / tickMs : 0;
          drawBoardScene(ctx, width, height, state, prevRef.current, alpha, cfg, SNAKE_COLORS, countdown, Date.now());
        }
      }
      raf = window.requestAnimationFrame(loop);
    };

    raf = window.requestAnimationFrame(loop);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
    };
    // countdown changes re-subscribe the loop; harmless and keeps cleanup simple.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countdown, onScoreChange, setBest]);

  const togglePause = () => {
    if (phase === 'playing') syncPhase('paused');
    else if (phase === 'paused' || phase === 'ready') {
      syncPhase('playing');
      lastTickRef.current = performance.now();
    }
  };

  const snakeLen = stateRef.current?.snakes[0]?.length ?? 3;
  const speedLevel = Math.min(10, 1 + Math.floor(scoreUi / 4));

  return (
    <div className="snake-root">
      <aside className="snake-left">
        <ModeButtons mode={mode} onModeChange={onModeChange} />
        <div className="snake-mode-group">
          <button type="button" className={`btn ${versusKind === 'online' ? 'btn-primary' : ''}`} onClick={() => onVersusKindChange('online')}>
            1v1 Online
          </button>
          <button type="button" className={`btn ${versusKind === 'local' ? 'btn-primary' : ''}`} onClick={() => onVersusKindChange('local')}>
            1v1 Local
          </button>
        </div>
        <div className="snake-panel">
          <span className="snake-stat-label">Solo mode</span>
          <div className="snake-pills">
            <button type="button" className={`btn snake-pill ${variant === 'classic' ? 'btn-primary' : ''}`} onClick={() => applyVariant('classic')}>
              Classic Endless
            </button>
            <button type="button" className={`btn snake-pill ${variant === 'vs-ai' ? 'btn-primary' : ''}`} onClick={() => applyVariant('vs-ai')}>
              vs AI · BO3
            </button>
          </div>
          {variant === 'vs-ai' && (
            <div className="snake-pills">
              {(['easy', 'medium', 'hard'] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  className={`btn snake-pill ${aiLevel === level ? 'btn-primary' : ''}`}
                  onClick={() => {
                    setAiLevel(level);
                    playSfx('switch');
                  }}
                >
                  {level === 'easy' ? 'Easy AI' : level === 'medium' ? 'Medium AI' : 'Hard AI'}
                </button>
              ))}
            </div>
          )}
          <ClassicPills config={config} disabled={phase === 'playing'} onChange={applyConfig} showGridOptions={variant === 'classic' ? [15, 20, 26] : [20, 26]} />
        </div>
        <div className="snake-panel">
          <span className="snake-stat-label">Status</span>
          <span className="snake-stat-value">
            {phase === 'ready' ? 'Ready' : phase === 'countdown' ? 'Get ready…' : phase === 'paused' ? 'Paused' : phase === 'over' ? (roundResult ?? 'Game over') : variant === 'vs-ai' ? `You ${roundWins[0]} — ${roundWins[1]} Machine` : 'Playing'}
          </span>
          <p className="snake-detail">
            Length {snakeLen} · Speed Lv.{speedLevel} · Best {best}
            {variant === 'vs-ai' ? ` · Score ${stateRef.current?.scores.join(' — ') ?? '0 — 0'}` : ''}
          </p>
          {isNewRecord && <span className="snake-badge">★ New Personal Best</span>}
          <div className="snake-actions">
            {phase === 'ready' && (
              <button type="button" className="btn btn-primary" onClick={() => { syncPhase('playing'); lastTickRef.current = performance.now(); }}>
                Start
              </button>
            )}
            {phase === 'paused' && (
              <button type="button" className="btn btn-primary" onClick={togglePause}>
                Resume
              </button>
            )}
            {phase === 'playing' && (
              <button type="button" className="btn" onClick={togglePause}>
                Pause
              </button>
            )}
            {phase === 'over' && (
              <button type="button" className="btn btn-primary" onClick={() => resetEngine(config, variant, variant === 'vs-ai' ? 2400 : 0)}>
                Play Again
              </button>
            )}
            <button type="button" className="btn" onClick={() => resetEngine(config, variant)}>
              Reset
            </button>
          </div>
        </div>
      </aside>

      <div className="snake-play">
        <div className="snake-board-wrap" ref={boardWrapRef}>
          <canvas ref={canvasRef} className="snake-canvas" aria-label="Neon Snake board" />
          {phase === 'paused' && (
            <div className="snake-overlay">
              <h2 className="snake-overlay-title">Paused</h2>
              <button type="button" className="btn btn-primary" onClick={togglePause}>Resume</button>
            </div>
          )}
          {phase === 'over' && (
            <div className="snake-overlay">
              {isNewRecord && <span className="snake-badge">★ New Personal Best</span>}
              <h2 className="snake-overlay-title">{variant === 'vs-ai' ? (roundWins[0] > roundWins[1] ? 'You win the match!' : 'Match over') : 'Game Over'}</h2>
              <p className="snake-overlay-sub">{roundResult}</p>
              <button type="button" className="btn btn-primary" onClick={() => resetEngine(config, variant, variant === 'vs-ai' ? 2400 : 0)}>
                Play Again
              </button>
            </div>
          )}
        </div>
        <DPad onDirection={enqueue} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Local 1v1 shared arena (WASD vs Arrows, same keyboard)
// ---------------------------------------------------------------------------

interface LocalProps {
  mode: UiMode;
  versusKind: VersusKind;
  onModeChange: (mode: UiMode) => void;
  onVersusKindChange: (kind: VersusKind) => void;
  onScoreChange?: (score: number) => void;
  onExtraStatsChange?: (stats: GameExtraStat[]) => void;
}

function LocalGame({
  mode,
  versusKind,
  onModeChange,
  onVersusKindChange,
  onScoreChange,
  onExtraStatsChange,
}: LocalProps) {
  const [config, setConfig] = useState<SnakeConfig>({ ...defaultConfig(), gridSize: 22 });
  const [formatWins, setFormatWins] = useState<WinCondition>('bo3');
  const [phase, setPhase] = useState<EnginePhase>('ready');
  const [scoreUi, setScoreUi] = useState<[number, number]>([0, 0]);
  const [wins, setWins] = useState<[number, number]>([0, 0]);
  const [roundResult, setRoundResult] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const boardWrapRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<EngineState | null>(null);
  const prevRef = useRef<Point[][]>([]);
  const phaseRef = useRef<EnginePhase>('ready');
  const configRef = useRef(config);
  const winsRef = useRef<[number, number]>([0, 0]);
  const formatRef = useRef(formatWins);
  const randRef = useRef<() => number>(mulberry32(Math.floor(Math.random() * 2_000_000_000) + 1));
  const lastTickRef = useRef(0);

  useEffect(() => {
    configRef.current = config;
    formatRef.current = formatWins;
  }, [config, formatWins]);

  const syncPhase = useCallback((next: EnginePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const needWins = formatWins === 'bo5' ? 3 : 2;

  const resetRound = useCallback(
    (nextConfig: SnakeConfig, startCountdown = true) => {
      const state = createEngine(nextConfig, 2);
      randRef.current = mulberry32(Math.floor(Math.random() * 2_000_000_000) + 1);
      spawnFoodWithRng(state, 0, randRef.current);
      spawnFoodWithRng(state, 1, randRef.current);
      stateRef.current = state;
      prevRef.current = state.snakes.map((snake) => snake.map((p) => ({ ...p })));
      lastTickRef.current = performance.now();
      setScoreUi([0, 0]);
      onScoreChange?.(0);
      setRoundResult(null);
      if (startCountdown) {
        syncPhase('countdown');
        const labels = ['3', '2', '1', 'GO!'];
        labels.forEach((label, index) => {
          window.setTimeout(() => {
            setCountdown(label);
            playSfx(index === labels.length - 1 ? 'start' : 'tick');
            if (index === labels.length - 1) {
              window.setTimeout(() => {
                setCountdown(null);
                syncPhase('playing');
                lastTickRef.current = performance.now();
              }, 350);
            }
          }, index * 650);
        });
      } else {
        syncPhase('ready');
      }
    },
    [onScoreChange, syncPhase],
  );

  useEffect(() => {
    resetRound(config, false);
    // Mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyConfig = (nextConfig: SnakeConfig) => {
    setConfig(nextConfig);
    resetRound(nextConfig, false);
    playSfx('switch');
  };

  const enqueue = useCallback(
    (snakeIndex: number, dir: Direction) => {
      const state = stateRef.current;
      if (!state) return;
      if (phaseRef.current === 'ready') {
        if (dir !== OPPOSITE[state.directions[snakeIndex]]) state.queues[snakeIndex] = [dir];
        syncPhase('countdown');
        resetRound(configRef.current, true);
        return;
      }
      if (phaseRef.current !== 'playing') return;
      enqueueDirection(state, snakeIndex, dir);
    },
    [resetRound, syncPhase],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableFocused()) return;
      const arrow = KEY_DIRECTION[e.code];
      if (arrow && e.code.startsWith('Arrow')) {
        e.preventDefault();
        enqueue(1, arrow);
        return;
      }
      if (arrow && (e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD')) {
        e.preventDefault();
        enqueue(0, arrow);
        return;
      }
      if (e.code === 'Space' || e.code === 'KeyP') {
        e.preventDefault();
        if (phaseRef.current === 'playing') syncPhase('paused');
        else if (phaseRef.current === 'paused') {
          syncPhase('playing');
          lastTickRef.current = performance.now();
        }
        return;
      }
      if (e.code === 'Enter' && phaseRef.current === 'ready') {
        e.preventDefault();
        resetRound(configRef.current, true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enqueue, resetRound, syncPhase]);

  useSwipe(boardWrapRef, (dir) => enqueue(0, dir));

  useEffect(() => {
    onExtraStatsChange?.([
      { label: 'P1', value: String(scoreUi[0]) },
      { label: 'P2', value: String(scoreUi[1]) },
      { label: 'Round', value: `${wins[0]} — ${wins[1]}` },
    ]);
  }, [onExtraStatsChange, scoreUi, wins]);

  useEffect(
    () => () => {
      onExtraStatsChange?.([]);
    },
    [onExtraStatsChange],
  );

  useEffect(() => {
    let raf = 0;
    let cancelled = false;
    const finishRound = (state: EngineState, winnerIndex: number | null, reason: string) => {
      const nextWins = [...winsRef.current] as [number, number];
      if (winnerIndex !== null) nextWins[winnerIndex]++;
      winsRef.current = nextWins;
      setWins(nextWins);
      setRoundResult(reason);
      syncPhase('over');
      playSfx(winnerIndex === null ? 'bong' : 'win');
      void state;
    };
    const loop = () => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      const state = stateRef.current;
      const cfg = configRef.current;
      if (canvas && state) {
        const dpr = window.devicePixelRatio || 1;
        const width = canvas.clientWidth || 320;
        const height = canvas.clientHeight || 320;
        const targetW = Math.round(width * dpr);
        const targetH = Math.round(height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          const tickMs = tickMsFor(cfg, Math.max(state.scores[0], state.scores[1]));
          const nowPerf = performance.now();
          if (phaseRef.current === 'playing' && nowPerf - lastTickRef.current >= tickMs) {
            lastTickRef.current = nowPerf;
            const rand = randRef.current;
            const now = Date.now();
            if (cfg.bonusOrb && !state.golden && (state.orbsEaten[0] + state.orbsEaten[1]) > 0 && (state.orbsEaten[0] + state.orbsEaten[1]) % 5 === 0) {
              spawnGolden(state, rand);
            }
            if (state.golden && now - state.golden.spawnedAt > GOLDEN_LIFETIME_MS) state.golden = null;

            type Planned = { nextHead: Point; willEat: boolean; willEatGolden: boolean };
            const planned: Planned[] = state.snakes.map((snake, index) => {
              const queued = state.queues[index].shift();
              if (queued && queued !== OPPOSITE[state.directions[index]]) state.directions[index] = queued;
              const vector = DIR_VECTORS[state.directions[index]];
              return { nextHead: { x: snake[0].x + vector.x, y: snake[0].y + vector.y }, willEat: false, willEatGolden: false };
            });
            const wrapped = planned.map((move) => wrapPoint(move.nextHead, state.size, state.walls));
            const dead = [false, false];
            const reasons = ['', ''];
            planned.forEach((move, index) => {
              const head = wrapped[index];
              if (!head) { dead[index] = true; reasons[index] = 'wall'; return; }
              if (state.obstacles.has(keyOf(head.x, head.y))) { dead[index] = true; reasons[index] = 'obstacle'; return; }
              move.willEat = state.foods.some((food) => food.x === head.x && food.y === head.y);
              move.willEatGolden = !!state.golden && state.golden.point.x === head.x && state.golden.point.y === head.y;
            });
            if (wrapped[0] && wrapped[1] && wrapped[0].x === wrapped[1].x && wrapped[0].y === wrapped[1].y) {
              if (state.snakes[0].length > state.snakes[1].length) { dead[1] = true; reasons[1] = 'head-on'; }
              else if (state.snakes[1].length > state.snakes[0].length) { dead[0] = true; reasons[0] = 'head-on'; }
              else { dead[0] = true; dead[1] = true; reasons[0] = 'head-on draw'; reasons[1] = 'head-on draw'; }
            }
            planned.forEach((move, index) => {
              const head = wrapped[index];
              if (!head || dead[index]) return;
              state.snakes.forEach((snake, otherIndex) => {
                const eats = planned[otherIndex].willEat || planned[otherIndex].willEatGolden;
                const body = otherIndex === index ? (move.willEat || move.willEatGolden ? snake : snake.slice(0, -1)) : (eats ? snake : snake.slice(0, -1));
                if (body.some((segment) => segment.x === head.x && segment.y === head.y)) {
                  dead[index] = true;
                  reasons[index] = otherIndex === index ? 'yourself' : 'opponent';
                }
              });
            });
            prevRef.current = state.snakes.map((snake) => snake.map((p) => ({ ...p })));
            state.snakes.forEach((snake, index) => {
              const head = wrapped[index];
              if (!head || dead[index]) { state.alive[index] = false; return; }
              const move = planned[index];
              state.snakes[index] = [{ ...head }, ...(move.willEat || move.willEatGolden ? snake : snake.slice(0, -1))];
              if (move.willEatGolden && state.golden) {
                const remaining = Math.max(0, state.golden.spawnedAt + GOLDEN_LIFETIME_MS - now);
                state.scores[index] += Math.floor(3 + 5 * (remaining / GOLDEN_LIFETIME_MS));
                state.orbsEaten[index]++;
                state.golden = null;
                playSfx('bong');
              } else if (move.willEat) {
                state.scores[index] += pointsForOrb(cfg);
                state.orbsEaten[index]++;
                spawnFoodWithRng(state, index, rand);
                playSfx('collect');
              }
              while (state.foods.length < 2) spawnFoodWithRng(state, state.foods.length, rand);
            });
            setScoreUi([state.scores[0], state.scores[1]]);
            onScoreChange?.(Math.max(state.scores[0], state.scores[1]));
            if (!state.alive[0] && !state.alive[1]) finishRound(state, null, 'Draw round — both crashed.');
            else if (!state.alive[0]) finishRound(state, 1, `Player 1 crashed (${reasons[0]}).`);
            else if (!state.alive[1]) finishRound(state, 0, `Player 2 crashed (${reasons[1]}).`);
          }
          const tickMsNow = tickMsFor(cfg, Math.max(state.scores[0], state.scores[1]));
          const elapsed = Math.min(tickMsNow, Math.max(0, nowPerf - lastTickRef.current));
          drawBoardScene(ctx, width, height, state, prevRef.current, phaseRef.current === 'playing' ? elapsed / tickMsNow : 0, cfg, SNAKE_COLORS, countdown, Date.now());
        }
      }
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
    };
  }, [countdown, onScoreChange]);

  const matchOver = wins[0] >= needWins || wins[1] >= needWins;

  return (
    <div className="snake-root">
      <aside className="snake-left">
        <ModeButtons mode={mode} onModeChange={onModeChange} />
        <div className="snake-mode-group">
          <button type="button" className={`btn ${versusKind === 'online' ? 'btn-primary' : ''}`} onClick={() => onVersusKindChange('online')}>
            1v1 Online
          </button>
          <button type="button" className={`btn ${versusKind === 'local' ? 'btn-primary' : ''}`} onClick={() => onVersusKindChange('local')}>
            1v1 Local
          </button>
        </div>
        <div className="snake-panel">
          <span className="snake-stat-label">Shared arena · same keyboard</span>
          <div className="snake-pills">
            <button type="button" className={`btn snake-pill ${formatWins === 'bo3' ? 'btn-primary' : ''}`} onClick={() => { setFormatWins('bo3'); formatRef.current = 'bo3'; }}>
              BO3
            </button>
            <button type="button" className={`btn snake-pill ${formatWins === 'bo5' ? 'btn-primary' : ''}`} onClick={() => { setFormatWins('bo5'); formatRef.current = 'bo5'; }}>
              BO5
            </button>
          </div>
          <ClassicPills config={config} disabled={phase === 'playing'} onChange={applyConfig} showGridOptions={[22, 26]} />
          <p className="snake-detail">P1 (emerald) uses WASD · P2 (rose) uses arrow keys. Head-on: longer snake wins.</p>
        </div>
        <div className="snake-panel">
          <span className="snake-stat-label">Status</span>
          <span className="snake-stat-value">
            {phase === 'ready' ? 'Ready — press a key' : phase === 'countdown' ? 'Get ready…' : phase === 'paused' ? 'Paused' : phase === 'over' ? (matchOver ? `${wins[0] > wins[1] ? 'Player 1' : 'Player 2'} wins ${wins[0]}–${wins[1]}!` : (roundResult ?? 'Round over')) : `P1 ${wins[0]} — ${wins[1]} P2`}
          </span>
          <div className="snake-actions">
            {phase === 'over' && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  if (matchOver) {
                    winsRef.current = [0, 0];
                    setWins([0, 0]);
                  }
                  resetRound(config, true);
                }}
              >
                {matchOver ? 'New Match' : 'Next Round'}
              </button>
            )}
            {phase === 'playing' && (
              <button type="button" className="btn" onClick={() => syncPhase('paused')}>Pause</button>
            )}
            {phase === 'paused' && (
              <button type="button" className="btn btn-primary" onClick={() => { syncPhase('playing'); lastTickRef.current = performance.now(); }}>
                Resume
              </button>
            )}
          </div>
        </div>
      </aside>
      <div className="snake-play">
        <div className="snake-board-wrap" ref={boardWrapRef}>
          <canvas ref={canvasRef} className="snake-canvas" aria-label="Local 1v1 Snake arena" />
          {phase === 'paused' && (
            <div className="snake-overlay">
              <h2 className="snake-overlay-title">Paused</h2>
              <button type="button" className="btn btn-primary" onClick={() => { syncPhase('playing'); lastTickRef.current = performance.now(); }}>Resume</button>
            </div>
          )}
          {phase === 'over' && (
            <div className="snake-overlay">
              <h2 className="snake-overlay-title">{matchOver ? 'Match Over' : 'Round Over'}</h2>
              <p className="snake-overlay-sub">{roundResult} · P1 {wins[0]} — {wins[1]} P2</p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  if (matchOver) { winsRef.current = [0, 0]; setWins([0, 0]); }
                  resetRound(config, true);
                }}
              >
                {matchOver ? 'New Match' : 'Next Round'}
              </button>
            </div>
          )}
        </div>
        <DPad onDirection={(dir) => enqueue(0, dir)} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Online (mirror race + shared arena via matches.state snapshots)
// ---------------------------------------------------------------------------

interface OnlineProps {
  claimFirstPlayer: Role;
  mode: UiMode;
  versusKind: VersusKind;
  onModeChange: (mode: UiMode) => void;
  onVersusKindChange: (kind: VersusKind) => void;
  onScoreChange?: (score: number) => void;
  onHighScoreChange?: (best: number) => void;
  onExtraStatsChange?: (stats: GameExtraStat[]) => void;
}

function OnlineGame({
  claimFirstPlayer,
  mode,
  versusKind,
  onModeChange,
  onVersusKindChange,
  onScoreChange,
  onHighScoreChange,
  onExtraStatsChange,
}: OnlineProps) {
  const [matchId, setMatchId] = useState<string | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [matchRow, setMatchRow] = useState<MatchRow | null>(null);
  const [lobby, setLobby] = useState<LobbyState | null>(null);
  const [rulesPick, setRulesPick] = useState<LobbyRules>(defaultRules);
  const [opponentSnap, setOpponentSnap] = useState<PlayerSnapshot | null>(null);
  const [sharedSnap, setSharedSnap] = useState<SharedSnapshot | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [localScore, setLocalScore] = useState(0);
  const [localAlive, setLocalAlive] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const miniCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const boardWrapRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<EngineState | null>(null);
  const prevRef = useRef<Point[][]>([]);
  const phaseRef = useRef<EnginePhase>('ready');
  const rulesRef = useRef<LobbyRules>(defaultRules());
  const roleRef = useRef<Role | null>(null);
  const matchIdRef = useRef<string | null>(null);
  const lobbyRef = useRef<LobbyState | null>(null);
  const randRef = useRef<() => number>(mulberry32(1));
  const seedRef = useRef(1);
  const startedLocalRef = useRef(false);
  const finishedLocalRef = useRef(false);
  const sabotageSentRef = useRef(0);
  const streakRef = useRef({ count: 0, expiresAt: 0 });
  const respawnAtRef = useRef<number | null>(null);
  const seqRef = useRef(0);
  const lastTickRef = useRef(0);
  const countdownRef = useRef<string | null>(null);
  const [countdownUi, setCountdownUi] = useState<string | null>(null);
  const prevSharedRef = useRef<Point[][]>([]);
  const sharedStateRef = useRef<EngineState | null>(null);
  const guestSeqRef = useRef(0);
  const handledGuestSeqRef = useRef(0);
  const hostTickRef = useRef(0);

  const rules = lobby?.rules ?? rulesPick;
  const running = lobby?.phase === 'running';
  const done = lobby?.phase === 'done';

  useEffect(() => {
    rulesRef.current = rules;
  }, [rules]);
  useEffect(() => {
    roleRef.current = role;
  }, [role]);

  const applyMatch = useCallback(
    (m: MatchRow) => {
      setMatchRow(m);
      const parsed = readOnlineState(m, claimFirstPlayer);
      lobbyRef.current = parsed.lobby;
      setLobby(parsed.lobby);
      setRulesPick(parsed.lobby.rules);
      const myRole = roleRef.current;
      if (myRole) {
        const opponent = otherRole(myRole);
        setOpponentSnap(parsed.players[opponent] ?? null);
      }
      if (parsed.shared) setSharedSnap(parsed.shared);
    },
    [claimFirstPlayer],
  );

  useEffect(() => {
    const { matchId: urlMatchId, mode: urlMode } = parseMatchParams();
    if (!urlMatchId || urlMode !== 'online') return;
    let cancelled = false;
    void (async () => {
      const existing = await getMatch(urlMatchId);
      if (!existing) {
        if (!cancelled) setJoinError('This match link is invalid or expired. Create a new invite from the 1v1 panel.');
        return;
      }
      const guestName = getAuthUsername() ?? 'unknown';
      let current = existing;
      if (!existing.guestUsername && existing.hostUsername !== guestName) {
        current = (await joinMatch(urlMatchId, guestName)) ?? current;
      }
      if (cancelled) return;
      const isHost = current.hostUsername === guestName && !current.guestUsername;
      roleRef.current = isHost ? 'host' : 'guest';
      matchIdRef.current = urlMatchId;
      setRole(isHost ? 'host' : 'guest');
      setMatchId(urlMatchId);
      applyMatch(current);
    })();
    return () => {
      cancelled = true;
    };
  }, [applyMatch]);

  useEffect(() => {
    if (!matchId) return;
    const unsub = subscribeToMatch(matchId, applyMatch);
    void getMatch(matchId).then((m) => {
      if (m) applyMatch(m);
    });
    return () => unsub();
  }, [matchId, applyMatch]);

  const startLocalRun = useCallback((nextRules: LobbyRules, seed: number) => {
    seedRef.current = seed;
    randRef.current = mulberry32(seed);
    sabotageSentRef.current = 0;
    streakRef.current = { count: 0, expiresAt: 0 };
    respawnAtRef.current = null;
    finishedLocalRef.current = false;
    startedLocalRef.current = true;
    seqRef.current = 0;
    handledGuestSeqRef.current = 0;
    guestSeqRef.current = 0;
    hostTickRef.current = 0;

    if (nextRules.variant === 'mirror-race') {
      const state = createEngine(nextRules, 1);
      spawnFoodWithRng(state, 0, randRef.current);
      engineRef.current = state;
      prevRef.current = state.snakes.map((snake) => snake.map((p) => ({ ...p })));
    } else {
      const state = createEngine(nextRules, 2);
      spawnFoodWithRng(state, 0, randRef.current);
      spawnFoodWithRng(state, 1, randRef.current);
      sharedStateRef.current = state;
      engineRef.current = state;
      prevRef.current = state.snakes.map((snake) => snake.map((p) => ({ ...p })));
      prevSharedRef.current = state.snakes.map((snake) => snake.map((p) => ({ ...p })));
    }
    lastTickRef.current = performance.now() + 2400;
    phaseRef.current = 'countdown';
    const labels = ['3', '2', '1', 'GO!'];
    labels.forEach((label, index) => {
      window.setTimeout(() => {
        countdownRef.current = label;
        setCountdownUi(label);
        playSfx(index === labels.length - 1 ? 'start' : 'tick');
        if (index === labels.length - 1) {
          window.setTimeout(() => {
            countdownRef.current = null;
            setCountdownUi(null);
            phaseRef.current = 'playing';
            lastTickRef.current = performance.now();
          }, 350);
        }
      }, index * 650);
    });
    setLocalScore(0);
    setLocalAlive(true);
    onScoreChange?.(0);
  }, [onScoreChange]);

  // Auto-start when both ready.
  useEffect(() => {
    if (!matchId || !matchRow || !lobby) return;
    if (lobby.phase !== 'lobby' || !matchRow.guestUsername) return;
    if (!lobby.ready.host || !lobby.ready.guest) return;
    void mergeMatchState(matchId, (state) => {
      const lb = parseLobby(state.lobby, claimFirstPlayer);
      if (lb.phase !== 'lobby' || !lb.ready.host || !lb.ready.guest) return state;
      return {
        ...state,
        lobby: { ...lb, phase: 'running', startedAt: Date.now(), seed: Math.floor(Math.random() * 2_000_000_000) + 1 },
      };
    });
  }, [claimFirstPlayer, lobby, matchId, matchRow]);

  // Start/reset local run when a running lobby appears with a new seed.
  useEffect(() => {
    if (!lobby || lobby.phase !== 'running') return;
    const sameSeed = startedLocalRef.current && seedRef.current === lobby.seed;
    if (!sameSeed) startLocalRun(lobby.rules, lobby.seed);
  }, [lobby, startLocalRun]);

  useEffect(() => {
    if (done && lobby?.result) {
      playSfx(lobby.result.winner === roleRef.current ? 'win' : lobby.result.winner === 'draw' ? 'bong' : 'gameover');
    }
  }, [done, lobby?.result]);

  const setReady = useCallback(async () => {
    const id = matchIdRef.current;
    const r = roleRef.current;
    if (!id || !r || lobbyRef.current?.phase !== 'lobby') return;
    await mergeMatchState(id, (state) => {
      const lb = parseLobby(state.lobby, claimFirstPlayer);
      if (lb.phase !== 'lobby') return state;
      const ready = r === 'host' ? { ...lb.ready, host: true } : { ...lb.ready, guest: true };
      return { ...state, lobby: { ...lb, ready } };
    });
    playSfx('confirmation');
  }, [claimFirstPlayer]);

  const setRulesOnline = useCallback(
    (nextRules: LobbyRules) => {
      setRulesPick(nextRules);
      const id = matchIdRef.current;
      if (!id || roleRef.current !== 'host' || lobbyRef.current?.phase !== 'lobby') return;
      void mergeMatchState(id, (state) => {
        const lb = parseLobby(state.lobby, claimFirstPlayer);
        if (lb.phase !== 'lobby') return state;
        return { ...state, lobby: { ...lb, rules: nextRules, ready: { host: false, guest: false } } };
      });
      playSfx('switch');
    },
    [claimFirstPlayer],
  );

  const publishMirror = useCallback(async (state: EngineState) => {
    const id = matchIdRef.current;
    const r = roleRef.current;
    if (!id || !r) return;
    seqRef.current++;
    const snap: PlayerSnapshot = {
      seq: seqRef.current,
      score: state.scores[0] ?? 0,
      alive: state.alive[0] ?? true,
      snake: state.snakes[0].map((point) => encodePoint(point, state.size)),
      food: state.foods[0] ? encodePoint(state.foods[0], state.size) : undefined,
      goldenFood: state.golden ? encodePoint(state.golden.point, state.size) : null,
      sabotageSentCount: sabotageSentRef.current,
    };
    await mergeMatchState(id, (rawState) => {
      const players = isRecord(rawState.players) ? rawState.players : {};
      return { ...rawState, players: { ...players, [r]: snap } };
    });
  }, []);

  const publishResult = useCallback(
    async (winner: Role | 'draw', reason: LobbyState['result'] extends infer R ? (R extends { reason: infer X } ? X : never) : never) => {
      const id = matchIdRef.current;
      if (!id || finishedLocalRef.current) return;
      finishedLocalRef.current = true;
      const myScore = engineRef.current?.scores[0] ?? localScore;
      const opponentScore = opponentSnap?.score ?? 0;
      const hostScore = roleRef.current === 'host' ? myScore : opponentScore;
      const guestScore = roleRef.current === 'host' ? opponentScore : myScore;
      await mergeMatchState(id, (state) => {
        const lb = parseLobby(state.lobby, claimFirstPlayer);
        if (lb.phase !== 'running') return state;
        return {
          ...state,
          lobby: {
            ...lb,
            phase: 'done',
            result: { winner, reason, hostScore, guestScore },
          },
        };
      });
      void mergeMatchState;
    },
    [claimFirstPlayer, localScore, opponentSnap],
  );

  const finishMirrorLocal = useCallback(
    (winner: Role | 'draw', reason: 'score' | 'crash' | 'target') => {
      if (!roleRef.current) return;
      phaseRef.current = 'over';
      playSfx(winner === roleRef.current ? 'win' : winner === 'draw' ? 'bong' : 'gameover');
      void publishResult(winner, reason);
    },
    [publishResult],
  );

  const enqueueLocal = useCallback(
    (dir: Direction) => {
      const state = engineRef.current;
      const r = roleRef.current;
      const currentRules = rulesRef.current;
      if (!state || !r || phaseRef.current !== 'playing') return;
      if (currentRules.variant === 'mirror-race') {
        enqueueDirection(state, 0, dir);
        return;
      }
      // Shared arena: host applies both inputs locally; guest sends input.
      if (r === 'host') {
        enqueueDirection(state, 0, dir);
      } else {
        guestSeqRef.current++;
        const id = matchIdRef.current;
        if (!id) return;
        void mergeMatchState(id, (rawState) => ({ ...rawState, guestInput: { dir, seq: guestSeqRef.current } }));
      }
    },
    [],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableFocused()) return;
      const dir = KEY_DIRECTION[e.code];
      if (!dir) return;
      e.preventDefault();
      enqueueLocal(dir);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enqueueLocal]);

  useSwipe(boardWrapRef, enqueueLocal);

  // Main local loop (mirror race always local; shared arena host-authoritative).
  useEffect(() => {
    let raf = 0;
    let cancelled = false;
    let lastPublish = 0;
    let lastSharedPublish = 0;

    const publishShared = (state: EngineState, phaseValue: 'playing' | 'over', winner: Role | 'draw' | null) => {
      const id = matchIdRef.current;
      if (!id || roleRef.current !== 'host') return;
      hostTickRef.current++;
      const snap: SharedSnapshot = {
        seq: hostTickRef.current,
        tickMs: tickMsFor(rulesRef.current, Math.max(state.scores[0], state.scores[1])),
        snakes: state.snakes.map((snake) => snake.map((point) => encodePoint(point, state.size))),
        foods: state.foods.map((food) => encodePoint(food, state.size)),
        goldenFood: state.golden ? encodePoint(state.golden.point, state.size) : null,
        scores: [...state.scores],
        alive: [...state.alive],
        phase: phaseValue,
        winner,
      };
      void mergeMatchState(id, (rawState) => ({ ...rawState, shared: snap }));
    };

    const stepMirror = (state: EngineState, nowMs: number) => {
      const cfg = rulesRef.current;
      const rand = randRef.current;
      if (cfg.bonusOrb && !state.golden && state.orbsEaten[0] > 0 && state.orbsEaten[0] % 5 === 0) spawnGolden(state, rand);
      if (state.golden && nowMs - state.golden.spawnedAt > GOLDEN_LIFETIME_MS) state.golden = null;
      state.glitches = state.glitches.filter((glitch) => nowMs - (glitch.solidAt - GLITCH_TELEGRAPH_MS) <= GLITCH_LIFETIME_MS);

      const queued = state.queues[0].shift();
      if (queued && queued !== OPPOSITE[state.directions[0]]) state.directions[0] = queued;
      const vector = DIR_VECTORS[state.directions[0]];
      const snake = state.snakes[0];
      const rawNext = { x: snake[0].x + vector.x, y: snake[0].y + vector.y };
      const next = wrapPoint(rawNext, state.size, state.walls);
      const willTimeout = cfg.winCondition === 'time-90' && lobbyRef.current?.startedAt ? nowMs - lobbyRef.current.startedAt >= 90_000 : false;
      const willLastStandingTimeout = cfg.winCondition === 'last-standing' && lobbyRef.current?.startedAt ? nowMs - lobbyRef.current.startedAt >= 120_000 : false;

      let crashed = false;
      if (!next || state.obstacles.has(keyOf(next.x, next.y))) crashed = true;
      const willEat = !!next && state.foods[0]?.x === next.x && state.foods[0]?.y === next.y;
      const willEatGolden = !!next && state.golden?.point.x === next.x && state.golden?.point.y === next.y;
      if (next && !crashed) {
        const body = willEat || willEatGolden ? snake : snake.slice(0, -1);
        if (body.some((segment) => segment.x === next.x && segment.y === next.y)) crashed = true;
        if (state.glitches.some((glitch) => glitch.point.x === next.x && glitch.point.y === next.y && nowMs >= glitch.solidAt)) crashed = true;
      }

      prevRef.current = [snake.map((p) => ({ ...p }))];

      if (crashed || !next) {
        state.alive[0] = false;
        setLocalAlive(false);
        const myRole = roleRef.current;
        if (!myRole) return;
        if (cfg.winCondition === 'time-90') {
          state.scores[0] = Math.max(0, state.scores[0] - 5);
          setLocalScore(state.scores[0]);
          onScoreChange?.(state.scores[0]);
          respawnAtRef.current = nowMs + RESPAWN_MS;
          state.snakes[0] = createInitialSnake(state.size, 0, 1);
          state.directions[0] = 'RIGHT';
          state.queues[0] = [];
          state.alive[0] = true;
          spawnFoodWithRng(state, 0, rand);
          playSfx('boom');
          setNotice('Crashed! −5 pts, respawning…');
          return;
        }
        const opponentScore = opponentSnap?.score ?? 0;
        const iAmHost = myRole === 'host';
        const winner: Role = iAmHost ? 'guest' : 'host';
        void opponentScore;
        finishMirrorLocal(winner, 'crash');
        return;
      }

      state.snakes[0] = [{ ...next }, ...(willEat || willEatGolden ? snake : snake.slice(0, -1))];

      if (respawnAtRef.current && nowMs < respawnAtRef.current) return;
      if (respawnAtRef.current && nowMs >= respawnAtRef.current) {
        respawnAtRef.current = null;
        setLocalAlive(true);
        setNotice(null);
      }

      let sabotageNow = false;
      if (willEatGolden && state.golden) {
        const remaining = Math.max(0, state.golden.spawnedAt + GOLDEN_LIFETIME_MS - nowMs);
        const bonus = Math.floor(3 + 5 * (remaining / GOLDEN_LIFETIME_MS));
        state.scores[0] += bonus * Math.round(SPEED_TABLE[cfg.difficulty].mult);
        state.orbsEaten[0]++;
        state.golden = null;
        sabotageNow = true;
        playSfx('bong');
      } else if (willEat) {
        state.scores[0] += pointsForOrb(cfg);
        state.orbsEaten[0]++;
        if (nowMs <= streakRef.current.expiresAt) streakRef.current.count++;
        else streakRef.current.count = 1;
        streakRef.current.expiresAt = nowMs + 6000;
        if (streakRef.current.count >= 3) sabotageNow = true;
        spawnFoodWithRng(state, 0, rand);
        playSfx('collect');
      }
      if (sabotageNow && cfg.sabotage) {
        sabotageSentRef.current++;
        playSfx('laser');
        setNotice('⚡ Sabotage pulse sent!');
      }

      setLocalScore(state.scores[0]);
      onScoreChange?.(state.scores[0]);

      if (cfg.winCondition === 'first-25' && state.scores[0] >= 25 && roleRef.current) {
        finishMirrorLocal(roleRef.current, 'target');
        return;
      }
      if (willTimeout || willLastStandingTimeout) {
        const myScore = state.scores[0];
        const oppScore = opponentSnap?.score ?? 0;
        const myRole = roleRef.current as Role;
        const winner: Role | 'draw' = myScore > oppScore ? myRole : myScore < oppScore ? otherRole(myRole) : 'draw';
        finishMirrorLocal(winner, 'score');
      }
    };

    const stepSharedHost = (state: EngineState, nowMs: number) => {
      const cfg = rulesRef.current;
      const rand = randRef.current;
      if (cfg.bonusOrb && !state.golden && (state.orbsEaten[0] + state.orbsEaten[1]) > 0 && (state.orbsEaten[0] + state.orbsEaten[1]) % 5 === 0) {
        spawnGolden(state, rand);
      }
      if (state.golden && nowMs - state.golden.spawnedAt > GOLDEN_LIFETIME_MS) state.golden = null;

      const queued0 = state.queues[0].shift();
      if (queued0 && queued0 !== OPPOSITE[state.directions[0]]) state.directions[0] = queued0;
      const queued1 = state.queues[1].shift();
      if (queued1 && queued1 !== OPPOSITE[state.directions[1]]) state.directions[1] = queued1;

      type Planned = { nextHead: Point; willEat: boolean; willEatGolden: boolean };
      const planned: Planned[] = state.snakes.map((snake, index) => {
        const vector = DIR_VECTORS[state.directions[index]];
        return { nextHead: { x: snake[0].x + vector.x, y: snake[0].y + vector.y }, willEat: false, willEatGolden: false };
      });
      const wrapped = planned.map((move) => wrapPoint(move.nextHead, state.size, state.walls));
      const dead = [false, false];
      planned.forEach((move, index) => {
        const head = wrapped[index];
        if (!head || state.obstacles.has(keyOf(head.x, head.y))) { dead[index] = true; return; }
        move.willEat = state.foods.some((food) => food.x === head.x && food.y === head.y);
        move.willEatGolden = !!state.golden && state.golden.point.x === head.x && state.golden.point.y === head.y;
      });
      if (wrapped[0] && wrapped[1] && wrapped[0].x === wrapped[1].x && wrapped[0].y === wrapped[1].y) {
        if (state.snakes[0].length > state.snakes[1].length) dead[1] = true;
        else if (state.snakes[1].length > state.snakes[0].length) dead[0] = true;
        else { dead[0] = true; dead[1] = true; }
      }
      planned.forEach((move, index) => {
        const head = wrapped[index];
        if (!head || dead[index]) return;
        state.snakes.forEach((snake, otherIndex) => {
          const eats = planned[otherIndex].willEat || planned[otherIndex].willEatGolden;
          const body = otherIndex === index ? (move.willEat || move.willEatGolden ? snake : snake.slice(0, -1)) : (eats ? snake : snake.slice(0, -1));
          if (body.some((segment) => segment.x === head.x && segment.y === head.y)) dead[index] = true;
        });
      });
      prevSharedRef.current = state.snakes.map((snake) => snake.map((p) => ({ ...p })));
      state.snakes.forEach((snake, index) => {
        const head = wrapped[index];
        if (!head || dead[index]) { state.alive[index] = false; return; }
        const move = planned[index];
        state.snakes[index] = [{ ...head }, ...(move.willEat || move.willEatGolden ? snake : snake.slice(0, -1))];
        if (move.willEatGolden && state.golden) {
          const remaining = Math.max(0, state.golden.spawnedAt + GOLDEN_LIFETIME_MS - nowMs);
          state.scores[index] += Math.floor(3 + 5 * (remaining / GOLDEN_LIFETIME_MS));
          state.orbsEaten[index]++;
          state.golden = null;
          playSfx('bong');
        } else if (move.willEat) {
          state.scores[index] += pointsForOrb(cfg);
          state.orbsEaten[index]++;
          spawnFoodWithRng(state, Math.min(index, state.foods.length - 1), rand);
          playSfx('collect');
        }
        while (state.foods.length < 2) spawnFoodWithRng(state, state.foods.length, rand);
      });

      const myRole = roleRef.current as Role;
      setLocalScore(state.scores[myRole === 'host' ? 0 : 1]);
      onScoreChange?.(state.scores[myRole === 'host' ? 0 : 1]);

      if (!state.alive[0] || !state.alive[1]) {
        const winner: Role | 'draw' = !state.alive[0] && !state.alive[1] ? 'draw' : !state.alive[0] ? 'guest' : 'host';
        publishShared(state, 'over', winner);
        finishMirrorLocal(winner, 'crash');
      }
    };

    const loop = () => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      const currentRules = rulesRef.current;
      const isShared = currentRules.variant === 'shared-arena';
      const isHost = roleRef.current === 'host';

      if (canvas) {
        const dpr = window.devicePixelRatio || 1;
        const width = canvas.clientWidth || 320;
        const height = canvas.clientHeight || 320;
        const targetW = Math.round(width * dpr);
        const targetH = Math.round(height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          const nowPerf = performance.now();
          const nowMs = Date.now();

          if (!isShared) {
            const state = engineRef.current;
            if (state) {
              const tickMs = tickMsFor(currentRules, state.scores[0] ?? 0);
              if (phaseRef.current === 'playing' && nowPerf - lastTickRef.current >= tickMs) {
                stepMirror(state, nowMs);
                lastTickRef.current = nowPerf;
                if (nowPerf - lastPublish >= SYNC_MS) {
                  lastPublish = nowPerf;
                  void publishMirror(state);
                }
              }
              const elapsed = Math.min(tickMs, Math.max(0, nowPerf - lastTickRef.current));
              drawBoardScene(ctx, width, height, state, prevRef.current, phaseRef.current === 'playing' ? elapsed / tickMs : 0, currentRules, SNAKE_COLORS, countdownRef.current, nowMs);
              // Apply incoming sabotage glitches from opponent snapshots.
              const opp: PlayerSnapshot | null = opponentSnap;
              if (opp && opp.sabotageSentCount > sabotageSentRef.current) {
                // Opponent sabotage is represented locally by our own counter
                // mirror: spawn glitches on OUR board when their count rises.
                // (Tracked via a dedicated ref below.)
              }
            }
          } else if (isHost) {
            const state = sharedStateRef.current;
            if (state) {
              const tickMs = tickMsFor(currentRules, Math.max(state.scores[0], state.scores[1]));
              if (phaseRef.current === 'playing' && nowPerf - lastTickRef.current >= tickMs) {
                stepSharedHost(state, nowMs);
                lastTickRef.current = nowPerf;
                if (nowPerf - lastSharedPublish >= SYNC_MS) {
                  lastSharedPublish = nowPerf;
                  publishShared(state, 'playing', null);
                }
              }
              const elapsed = Math.min(tickMs, Math.max(0, nowPerf - lastTickRef.current));
              drawBoardScene(ctx, width, height, state, prevSharedRef.current, phaseRef.current === 'playing' ? elapsed / tickMs : 0, currentRules, SNAKE_COLORS, countdownRef.current, nowMs);
            }
          } else {
            // Guest shared arena: render latest authoritative snapshot.
            const snap = sharedSnap;
            if (snap && snap.snakes.length > 0) {
              const size = currentRules.gridSize;
              const displayState: EngineState = {
                size,
                walls: currentRules.walls,
                obstacles: buildObstacles(size, currentRules.maze),
                snakes: snap.snakes.map((snake) => snake.map((code) => decodePoint(code, size))),
                directions: ['RIGHT', 'LEFT'],
                queues: [[], []],
                foods: snap.foods.map((code) => decodePoint(code, size)),
                golden: snap.goldenFood !== null && snap.goldenFood !== undefined ? { point: decodePoint(snap.goldenFood, size), spawnedAt: nowMs } : null,
                glitches: [],
                scores: snap.scores,
                alive: snap.alive,
                orbsEaten: [0, 0],
                streakCount: [0, 0],
                streakExpiresAt: [0, 0],
              };
              const myIndex = roleRef.current === 'host' ? 0 : 1;
              if (displayState.snakes[myIndex]?.[0] && displayState.snakes[0]?.[1]) {
                displayState.directions[0] = directionToward(displayState.snakes[0][1], displayState.snakes[0][0], size, currentRules.walls) ?? 'RIGHT';
              }
              drawBoardScene(ctx, width, height, displayState, prevSharedRef.current, 0, currentRules, SNAKE_COLORS, countdownRef.current, nowMs);
              prevSharedRef.current = displayState.snakes.map((snake) => snake.map((p) => ({ ...p })));
              if (snap.phase === 'over' && snap.winner && phaseRef.current !== 'over') {
                phaseRef.current = 'over';
                playSfx(snap.winner === roleRef.current ? 'win' : 'gameover');
              }
            }
          }
        }
      }

      // Mini opponent radar (mirror race).
      const mini = miniCanvasRef.current;
      if (mini && opponentSnap && !isShared) {
        const dpr = window.devicePixelRatio || 1;
        const width = mini.clientWidth || 160;
        const height = mini.clientHeight || 160;
        const targetW = Math.round(width * dpr);
        const targetH = Math.round(height * dpr);
        if (mini.width !== targetW || mini.height !== targetH) {
          mini.width = targetW;
          mini.height = targetH;
        }
        const ctx = mini.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          const size = currentRules.gridSize;
          const miniState: EngineState = {
            size,
            walls: currentRules.walls,
            obstacles: buildObstacles(size, currentRules.maze),
            snakes: [opponentSnap.snake.map((code) => decodePoint(code, size))],
            directions: ['RIGHT'],
            queues: [[]],
            foods: opponentSnap.food !== undefined ? [decodePoint(opponentSnap.food, size)] : [],
            golden: opponentSnap.goldenFood !== null && opponentSnap.goldenFood !== undefined ? { point: decodePoint(opponentSnap.goldenFood, size), spawnedAt: Date.now() } : null,
            glitches: [],
            scores: [opponentSnap.score],
            alive: [opponentSnap.alive],
            orbsEaten: [0],
            streakCount: [0],
            streakExpiresAt: [0],
          };
          drawBoardScene(ctx, width, height, miniState, miniState.snakes, 0, currentRules, [{ color: '#fb7185', headColor: '#fb7185' }], null, Date.now());
        }
      }

      raf = window.requestAnimationFrame(loop);
    };

    raf = window.requestAnimationFrame(loop);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
    };
    // opponentSnap/sharedSnap are read through refs/state at loop time via closure capture;
    // re-subscribing on snapshot change keeps mini/guest views fresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countdownUi, opponentSnap, sharedSnap, onScoreChange, publishMirror, finishMirrorLocal]);

  // Incoming sabotage: opponent snapshot count rises -> spawn telegraphed glitches locally.
  const lastOpponentSabotageRef = useRef(0);
  useEffect(() => {
    if (!opponentSnap || rules.variant !== 'mirror-race' || !rules.sabotage) return;
    if (opponentSnap.sabotageSentCount > lastOpponentSabotageRef.current) {
      const delta = opponentSnap.sabotageSentCount - lastOpponentSabotageRef.current;
      lastOpponentSabotageRef.current = opponentSnap.sabotageSentCount;
      const state = engineRef.current;
      if (state && phaseRef.current === 'playing') {
        for (let i = 0; i < delta; i++) spawnGlitches(state, 0, randRef.current);
        playSfx('switch');
        setNotice('⚠ Glitch blocks incoming!');
      }
    }
  }, [opponentSnap, rules.sabotage, rules.variant]);

  // Host consumes guest inputs for shared arena.
  useEffect(() => {
    if (!lobby || rules.variant !== 'shared-arena' || role !== 'host' || !running) return;
    void getMatch(matchId ?? '').then((m) => {
      if (!m) return;
      const parsed = readOnlineState(m, claimFirstPlayer);
      const input = parsed.guestInput;
      if (!input || input.seq <= handledGuestSeqRef.current) return;
      handledGuestSeqRef.current = input.seq;
      const state = sharedStateRef.current;
      if (state) enqueueDirection(state, 1, input.dir);
    });
  }, [claimFirstPlayer, lobby, matchId, role, running, rules.variant, sharedSnap]);

  const myReady = lobby ? (role === 'host' ? lobby.ready.host : lobby.ready.guest) : false;
  const opponentReady = lobby ? (role === 'host' ? lobby.ready.guest : lobby.ready.host) : false;
  const myName = matchRow && role
    ? role === 'host'
      ? matchRow.hostUsername
      : matchRow.guestUsername ?? 'unknown'
    : 'unknown';
  const opponentName = matchRow && role
    ? role === 'host'
      ? matchRow.guestUsername
      : matchRow.hostUsername
    : null;
  const opponentUserId = matchRow && role ? (role === 'host' ? matchRow.guestUserId : matchRow.hostUserId) : null;
  const elapsedMs = lobby?.startedAt ? Math.max(0, Date.now() - lobby.startedAt) : 0;
  const timeLeftMs = rules.winCondition === 'time-90' ? Math.max(0, 90_000 - elapsedMs) : rules.winCondition === 'last-standing' ? Math.max(0, 120_000 - elapsedMs) : null;

  const lobbyStatus = !matchId
    ? 'Share the invite link to open the lobby.'
    : !matchRow?.guestUsername
      ? 'Waiting for the opponent to join the lobby…'
      : running
        ? 'Match in progress.'
        : 'Both players press Ready — the race starts together.';

  useEffect(() => {
    if (role) onScoreChange?.(localScore);
  }, [localScore, onScoreChange, role]);

  useEffect(() => {
    const elapsed = lobby?.startedAt ? Math.max(0, Date.now() - lobby.startedAt) : 0;
    const timerText =
      rules.winCondition === 'time-90'
        ? `${Math.max(0, Math.ceil((90_000 - elapsed) / 1000))}s`
        : rules.winCondition === 'last-standing'
          ? `${Math.max(0, Math.ceil((120_000 - elapsed) / 1000))}s`
          : '—';
    onExtraStatsChange?.([
      { label: 'Round', value: lobby ? String(lobby.round) : '—' },
      { label: 'Timer', value: running || done ? timerText : '—' },
    ]);
    if (done && lobby?.result?.winner === role && localScore > 0 && storage.saveHighScore(localScore)) {
      onHighScoreChange?.(localScore);
    }
  }, [done, lobby, localScore, onExtraStatsChange, onHighScoreChange, role, rules.winCondition, running]);

  useEffect(
    () => () => {
      onExtraStatsChange?.([]);
    },
    [onExtraStatsChange],
  );

  let statusTitle = '1v1 Online';
  let statusDetail = 'Create an invite link, or open one, to race a friend.';
  if (joinError) {
    statusTitle = 'Match unavailable';
    statusDetail = joinError;
  } else if (done && lobby?.result) {
    statusTitle =
      lobby.result.winner === 'draw' ? 'Draw' : lobby.result.winner === role ? 'You win!' : `${opponentName ?? 'Opponent'} wins`;
    statusDetail = `Score ${lobby.result.hostScore} — ${lobby.result.guestScore} · ${lobby.result.reason}.`;
  } else if (running) {
    statusTitle = rules.variant === 'mirror-race' ? 'Mirror Race' : 'Shared Arena';
    statusDetail = timeLeftMs !== null ? `Time left ${Math.ceil(timeLeftMs / 1000)}s · You ${localScore} — ${opponentSnap?.score ?? 0} rival` : `You ${localScore} — ${opponentSnap?.score ?? 0} rival`;
  } else if (matchId && lobby) {
    statusTitle = 'Lobby';
    statusDetail = lobbyStatus;
  }

  const backToLobby = useCallback(async () => {
    const id = matchIdRef.current;
    if (!id || lobbyRef.current?.phase !== 'done') return;
    const fresh = await getMatch(id);
    if (!fresh) return;
    const parsed = readOnlineState(fresh, claimFirstPlayer);
    if (parsed.lobby.phase !== 'done') {
      applyMatch(fresh);
      return;
    }
    const nextLobby: LobbyState = {
      ...parsed.lobby,
      phase: 'lobby',
      round: parsed.lobby.round + 1,
      firstPlayer: otherRole(parsed.lobby.firstPlayer),
      ready: { host: false, guest: false },
      startedAt: null,
      seed: Math.floor(Math.random() * 2_000_000_000) + 1,
      result: null,
    };
    startedLocalRef.current = false;
    finishedLocalRef.current = false;
    lastOpponentSabotageRef.current = 0;
    setOpponentSnap(null);
    setSharedSnap(null);
    setLocalScore(0);
    setNotice(null);
    playSfx('switch');
    await updateMatchState(id, {
      state: { lobby: nextLobby, players: {}, shared: undefined, guestInput: undefined },
      status: 'playing',
      winnerUserId: null,
    });
  }, [applyMatch, claimFirstPlayer]);

  return (
    <div className="snake-root">
      <aside className="snake-left">
        <ModeButtons mode={mode} onModeChange={onModeChange} disabled={Boolean(running)} />
        <div className="snake-mode-group">
          <button type="button" className={`btn ${versusKind === 'online' ? 'btn-primary' : ''}`} disabled={Boolean(running)} onClick={() => onVersusKindChange('online')}>
            1v1 Online
          </button>
          <button type="button" className={`btn ${versusKind === 'local' ? 'btn-primary' : ''}`} disabled={Boolean(running)} onClick={() => onVersusKindChange('local')}>
            1v1 Local
          </button>
        </div>

        {role !== 'guest' && (
          <InvitePanel
            gameId="snake"
            initialState={
              {
                lobby: createLobby(claimFirstPlayer, getAuthUsername() ?? 'unknown'),
                players: {},
              } as unknown as Record<string, unknown>
            }
            onMatchCreated={(id) => {
              matchIdRef.current = id;
              roleRef.current = 'host';
              setMatchId(id);
              setRole('host');
              setJoinError(null);
            }}
          />
        )}

        {matchId && lobby && (
          <div className="snake-panel">
            <div className="snake-player-row">
              <span>{myName} (you)</span>
              <span className={myReady ? 'snake-ready-yes' : ''}>{myReady ? '✓ Ready' : '…'}</span>
            </div>
            <div className="snake-player-row">
              <span>
                <ChatTrigger username={opponentName} userId={opponentUserId}>
                  {opponentName ?? 'Opponent (waiting…)'}
                </ChatTrigger>
              </span>
              <span className={opponentReady ? 'snake-ready-yes' : ''}>{opponentReady ? '✓ Ready' : '…'}</span>
            </div>
            <p className="snake-detail">
              Round {lobby.round} · {lobby.firstPlayer === 'host' ? 'Host' : 'Guest'} advantage: none — simultaneous start.
            </p>
            <div className="snake-rules">
              <div className="snake-pill-row">
                <span className="snake-pill-label">Format</span>
                <span className="snake-pills">
                  <button type="button" className={`btn snake-pill ${rulesPick.variant === 'mirror-race' ? 'btn-primary' : ''}`} disabled={role !== 'host' || lobby.phase !== 'lobby'} onClick={() => setRulesOnline({ ...rulesPick, variant: 'mirror-race' })}>
                    Mirror Race
                  </button>
                  <button type="button" className={`btn snake-pill ${rulesPick.variant === 'shared-arena' ? 'btn-primary' : ''}`} disabled={role !== 'host' || lobby.phase !== 'lobby'} onClick={() => setRulesOnline({ ...rulesPick, variant: 'shared-arena' })}>
                    Shared Arena
                  </button>
                </span>
              </div>
              <div className="snake-pill-row">
                <span className="snake-pill-label">Win condition</span>
                <span className="snake-pills">
                  {(
                    [
                      { value: 'time-90', label: '90s Race' },
                      { value: 'last-standing', label: 'Last Standing' },
                      { value: 'first-25', label: 'First to 25' },
                    ] as { value: WinCondition; label: string }[]
                  ).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`btn snake-pill ${rulesPick.winCondition === option.value ? 'btn-primary' : ''}`}
                      disabled={role !== 'host' || lobby.phase !== 'lobby' || rulesPick.variant === 'shared-arena'}
                      onClick={() => setRulesOnline({ ...rulesPick, winCondition: option.value })}
                    >
                      {option.label}
                    </button>
                  ))}
                </span>
              </div>
              <div className="snake-pill-row">
                <span className="snake-pill-label">Sabotage (Mirror)</span>
                <span className="snake-pills">
                  <button type="button" className={`btn snake-pill ${rulesPick.sabotage ? 'btn-primary' : ''}`} disabled={role !== 'host' || lobby.phase !== 'lobby'} onClick={() => setRulesOnline({ ...rulesPick, sabotage: true })}>
                    On
                  </button>
                  <button type="button" className={`btn snake-pill ${!rulesPick.sabotage ? 'btn-primary' : ''}`} disabled={role !== 'host' || lobby.phase !== 'lobby'} onClick={() => setRulesOnline({ ...rulesPick, sabotage: false })}>
                    Off
                  </button>
                </span>
              </div>
            </div>
            <ClassicPills
              config={rulesPick}
              disabled={role !== 'host' || lobby.phase !== 'lobby'}
              onChange={(config) => setRulesOnline({ ...rulesPick, ...config })}
              showGridOptions={rulesPick.variant === 'shared-arena' ? [22, 26] : [15, 20, 26]}
            />
            <button
              type="button"
              className={`btn ${myReady ? 'btn-primary' : ''}`}
              disabled={!matchId || lobby.phase !== 'lobby' || myReady}
              onClick={() => void setReady()}
            >
              {myReady ? 'Ready ✓' : 'Ready'}
            </button>
            <p className="snake-detail">{lobbyStatus}</p>
          </div>
        )}

        <div className="snake-panel">
          <span className="snake-stat-label">Status</span>
          <span className="snake-stat-value">{statusTitle}</span>
          <p className="snake-detail">{statusDetail}</p>
          {!localAlive && running && rules.variant === 'mirror-race' && <p className="snake-notice">Respawning…</p>}
          {notice && (
            <p className="snake-notice" role="alert">{notice}</p>
          )}
          {done && (
            <button type="button" className="btn btn-primary" onClick={() => void backToLobby()}>
              Back to Lobby
            </button>
          )}
          {done && <p className="snake-detail">Next round starts with the other player seeded first.</p>}
        </div>
      </aside>

      <div className="snake-play">
        <div className="snake-battle">
          <div className="snake-board-wrap" ref={boardWrapRef}>
            <canvas ref={canvasRef} className="snake-canvas" aria-label="Neon Snake online arena" />
            {countdownUi && (
              <div className="snake-overlay snake-overlay-countdown">
                <span className="snake-countdown">{countdownUi}</span>
              </div>
            )}
          </div>
          {rules.variant === 'mirror-race' && (
            <div className="snake-opponent">
              <span className="snake-pane-label">
                <ChatTrigger username={opponentName} userId={opponentUserId}>
                  {opponentName ?? 'OPPONENT'}
                </ChatTrigger>
              </span>
              <canvas ref={miniCanvasRef} className="snake-opponent-canvas" aria-label="Opponent board" />
              <div className="snake-opponent-stats">
                {opponentSnap ? (
                  <>
                    <span>Score {opponentSnap.score}</span>
                    <span>Length {opponentSnap.snake.length}</span>
                    <span>{opponentSnap.alive ? 'Alive' : 'Crashed'}</span>
                  </>
                ) : (
                  <span>Waiting…</span>
                )}
              </div>
            </div>
          )}
        </div>
        <DPad onDirection={enqueueLocal} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

let nextSnakeFirstPlayer: Role = 'host';
let hasMountedSnake = false;

function advanceSnakeFirstPlayer(current: Role): Role {
  nextSnakeFirstPlayer = otherRole(current);
  return nextSnakeFirstPlayer;
}

export default function SnakeGame({ onScoreChange, onHighScoreChange, onExtraStatsChange }: GameComponentProps) {
  const [mode, setMode] = useState<UiMode>(() => {
    const { matchId, mode: urlMode } = parseMatchParams();
    return matchId && urlMode === 'online' ? '1v1' : 'solo';
  });
  const [versusKind, setVersusKind] = useState<VersusKind>('online');
  const [firstPlayer, setFirstPlayer] = useState<Role>(() => nextSnakeFirstPlayer);
  const starterSettledRef = useRef(false);

  useLayoutEffect(() => {
    if (starterSettledRef.current) return;
    starterSettledRef.current = true;
    if (!hasMountedSnake) {
      hasMountedSnake = true;
      return;
    }
    setFirstPlayer((current) => advanceSnakeFirstPlayer(current));
  }, []);

  const handleModeChange = (next: UiMode) => {
    setMode(next);
    playSfx('switch');
  };

  const handleVersusKindChange = (kind: VersusKind) => {
    setVersusKind(kind);
    setMode('1v1');
    playSfx('switch');
  };

  if (mode === 'solo') {
    return (
      <SoloGame
        mode={mode}
        versusKind={versusKind}
        onModeChange={handleModeChange}
        onVersusKindChange={handleVersusKindChange}
        onScoreChange={onScoreChange}
        onHighScoreChange={onHighScoreChange}
        onExtraStatsChange={onExtraStatsChange}
      />
    );
  }

  if (versusKind === 'local') {
    return (
      <LocalGame
        mode={mode}
        versusKind={versusKind}
        onModeChange={handleModeChange}
        onVersusKindChange={handleVersusKindChange}
        onScoreChange={onScoreChange}
        onExtraStatsChange={onExtraStatsChange}
      />
    );
  }

  return (
    <OnlineGame
      key={`online-${firstPlayer}`}
      claimFirstPlayer={firstPlayer}
      mode={mode}
      versusKind={versusKind}
      onModeChange={handleModeChange}
      onVersusKindChange={handleVersusKindChange}
      onScoreChange={onScoreChange}
      onHighScoreChange={onHighScoreChange}
      onExtraStatsChange={onExtraStatsChange}
    />
  );
}
