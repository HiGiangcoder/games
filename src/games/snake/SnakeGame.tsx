import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameComponentProps } from '@/games/types';
import { createGameStorage } from '@/lib/storage';
import './SnakeGame.css';

interface Point {
  x: number;
  y: number;
}

type Direction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
type Phase = 'ready' | 'playing' | 'paused' | 'gameover';

const GRID_SIZE = 20;
const BASE_TICK_MS = 135;
const MIN_TICK_MS = 65;
const SPEED_STEP_MS = 3;

const DIRECTION_VECTORS: Record<Direction, Point> = {
  UP: { x: 0, y: -1 },
  DOWN: { x: 0, y: 1 },
  LEFT: { x: -1, y: 0 },
  RIGHT: { x: 1, y: 0 },
};

const OPPOSITE_DIRECTION: Record<Direction, Direction> = {
  UP: 'DOWN',
  DOWN: 'UP',
  LEFT: 'RIGHT',
  RIGHT: 'LEFT',
};

const storage = createGameStorage('snake');

function createInitialSnake(): Point[] {
  const mid = Math.floor(GRID_SIZE / 2);
  return [
    { x: mid, y: mid },
    { x: mid - 1, y: mid },
    { x: mid - 2, y: mid },
  ];
}

function spawnFood(occupied: Point[]): Point {
  const taken = new Set(occupied.map((p) => `${p.x},${p.y}`));
  const available: Point[] = [];

  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      if (!taken.has(`${x},${y}`)) {
        available.push({ x, y });
      }
    }
  }

  if (available.length === 0) {
    return { x: 0, y: 0 };
  }

  return available[Math.floor(Math.random() * available.length)];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
}

export default function SnakeGame({ onScoreChange, onHighScoreChange }: GameComponentProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const touchStartRef = useRef<Point | null>(null);

  const snakeRef = useRef<Point[]>(createInitialSnake());
  const directionRef = useRef<Direction>('RIGHT');
  const queueRef = useRef<Direction[]>([]);
  const foodRef = useRef<Point>(spawnFood(snakeRef.current));
  const scoreRef = useRef<number>(0);
  const phaseRef = useRef<Phase>('ready');

  const [phase, setPhase] = useState<Phase>('ready');
  const [score, setScore] = useState<number>(0);
  const [highScore, setHighScore] = useState<number>(() => storage.getHighScore());
  const [isNewRecord, setIsNewRecord] = useState<boolean>(false);

  const syncPhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const drawBoard = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const displaySize = canvas.clientWidth || 440;
    const targetPixels = Math.round(displaySize * dpr);

    if (canvas.width !== targetPixels || canvas.height !== targetPixels) {
      canvas.width = targetPixels;
      canvas.height = targetPixels;
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    const cell = displaySize / GRID_SIZE;

    // Background
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, displaySize, displaySize);

    // Subtle grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
    ctx.lineWidth = 1;
    for (let i = 1; i < GRID_SIZE; i++) {
      const pos = Math.round(i * cell) + 0.5;
      ctx.beginPath();
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, displaySize);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, pos);
      ctx.lineTo(displaySize, pos);
      ctx.stroke();
    }

    // Energy food
    const food = foodRef.current;
    const foodCx = (food.x + 0.5) * cell;
    const foodCy = (food.y + 0.5) * cell;
    const foodRadius = cell * 0.34;

    ctx.save();
    ctx.shadowColor = '#fb7185';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.arc(foodCx, foodCy, foodRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fecdd3';
    ctx.beginPath();
    ctx.arc(foodCx - foodRadius * 0.25, foodCy - foodRadius * 0.25, foodRadius * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Snake segments
    const segments = snakeRef.current;
    const pad = Math.max(1.5, cell * 0.09);

    for (let i = segments.length - 1; i >= 0; i--) {
      const seg = segments[i];
      const isHead = i === 0;
      const ratio = 1 - i / Math.max(segments.length, 1);

      ctx.save();
      if (isHead) {
        ctx.shadowColor = '#34d399';
        ctx.shadowBlur = 12;
        ctx.fillStyle = '#34d399';
      } else {
        const lightness = Math.round(36 + ratio * 18);
        ctx.fillStyle = `hsl(162 72% ${lightness}%)`;
      }

      drawRoundedRect(
        ctx,
        seg.x * cell + pad,
        seg.y * cell + pad,
        cell - pad * 2,
        cell - pad * 2,
        isHead ? cell * 0.28 : cell * 0.22,
      );
      ctx.restore();

      // Eyes on head
      if (isHead) {
        const dir = directionRef.current;
        const eyeSize = Math.max(2, cell * 0.11);
        const cx = (seg.x + 0.5) * cell;
        const cy = (seg.y + 0.5) * cell;
        const forward = cell * 0.16;
        const side = cell * 0.16;

        let e1: Point;
        let e2: Point;
        if (dir === 'RIGHT') {
          e1 = { x: cx + forward, y: cy - side };
          e2 = { x: cx + forward, y: cy + side };
        } else if (dir === 'LEFT') {
          e1 = { x: cx - forward, y: cy - side };
          e2 = { x: cx - forward, y: cy + side };
        } else if (dir === 'UP') {
          e1 = { x: cx - side, y: cy - forward };
          e2 = { x: cx + side, y: cy - forward };
        } else {
          e1 = { x: cx - side, y: cy + forward };
          e2 = { x: cx + side, y: cy + forward };
        }

        ctx.fillStyle = '#04121b';
        ctx.beginPath();
        ctx.arc(e1.x, e1.y, eyeSize, 0, Math.PI * 2);
        ctx.arc(e2.x, e2.y, eyeSize, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }, []);

  const resetGame = useCallback(
    (startImmediately: boolean) => {
      const freshSnake = createInitialSnake();
      snakeRef.current = freshSnake;
      directionRef.current = 'RIGHT';
      queueRef.current = [];
      foodRef.current = spawnFood(freshSnake);
      scoreRef.current = 0;

      setScore(0);
      setIsNewRecord(false);
      onScoreChange?.(0);
      syncPhase(startImmediately ? 'playing' : 'ready');
      drawBoard();
    },
    [drawBoard, onScoreChange, syncPhase],
  );

  const enqueueDirection = useCallback(
    (next: Direction) => {
      if (phaseRef.current === 'ready') {
        if (next !== OPPOSITE_DIRECTION[directionRef.current]) {
          queueRef.current = [next];
        }
        syncPhase('playing');
        return;
      }

      if (phaseRef.current !== 'playing') return;

      const lastPlanned =
        queueRef.current.length > 0
          ? queueRef.current[queueRef.current.length - 1]
          : directionRef.current;

      if (next === lastPlanned || next === OPPOSITE_DIRECTION[lastPlanned]) {
        return;
      }

      if (queueRef.current.length < 2) {
        queueRef.current.push(next);
      }
    },
    [syncPhase],
  );

  const togglePause = useCallback(() => {
    if (phaseRef.current === 'playing') {
      syncPhase('paused');
    } else if (phaseRef.current === 'paused') {
      syncPhase('playing');
    } else if (phaseRef.current === 'ready') {
      syncPhase('playing');
    } else if (phaseRef.current === 'gameover') {
      resetGame(true);
    }
  }, [resetGame, syncPhase]);

  // Report initial score and render initial frame
  useEffect(() => {
    onScoreChange?.(0);
    onHighScoreChange?.(storage.getHighScore());
    drawBoard();

    const onResize = () => drawBoard();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [drawBoard, onHighScoreChange, onScoreChange]);

  // Keyboard controls
  useEffect(() => {
    const keyMap: Record<string, Direction> = {
      ArrowUp: 'UP',
      KeyW: 'UP',
      ArrowDown: 'DOWN',
      KeyS: 'DOWN',
      ArrowLeft: 'LEFT',
      KeyA: 'LEFT',
      ArrowRight: 'RIGHT',
      KeyD: 'RIGHT',
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const dir = keyMap[e.code];
      if (dir) {
        e.preventDefault();
        enqueueDirection(dir);
        return;
      }

      if (e.code === 'Space' || e.code === 'KeyP') {
        e.preventDefault();
        togglePause();
        return;
      }

      if (e.code === 'Enter') {
        if (phaseRef.current === 'ready' || phaseRef.current === 'paused') {
          e.preventDefault();
          syncPhase('playing');
        } else if (phaseRef.current === 'gameover') {
          e.preventDefault();
          resetGame(true);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enqueueDirection, resetGame, syncPhase, togglePause]);

  // Game tick loop
  useEffect(() => {
    if (phase !== 'playing') return;

    const tickMs = Math.max(MIN_TICK_MS, BASE_TICK_MS - Math.floor(score / 2) * SPEED_STEP_MS);

    const timer = window.setInterval(() => {
      const nextQueued = queueRef.current.shift();
      if (nextQueued) {
        directionRef.current = nextQueued;
      }

      const vector = DIRECTION_VECTORS[directionRef.current];
      const currentSnake = snakeRef.current;
      const head = currentSnake[0];
      const nextHead: Point = { x: head.x + vector.x, y: head.y + vector.y };

      // Wall collision
      if (
        nextHead.x < 0 ||
        nextHead.x >= GRID_SIZE ||
        nextHead.y < 0 ||
        nextHead.y >= GRID_SIZE
      ) {
        syncPhase('gameover');
        return;
      }

      const food = foodRef.current;
      const willEat = nextHead.x === food.x && nextHead.y === food.y;
      const bodyToCheck = willEat ? currentSnake : currentSnake.slice(0, -1);

      // Self collision
      if (bodyToCheck.some((seg) => seg.x === nextHead.x && seg.y === nextHead.y)) {
        syncPhase('gameover');
        return;
      }

      const updatedSnake = [nextHead, ...(willEat ? currentSnake : currentSnake.slice(0, -1))];
      snakeRef.current = updatedSnake;

      if (willEat) {
        const nextScore = scoreRef.current + 1;
        scoreRef.current = nextScore;
        setScore(nextScore);
        onScoreChange?.(nextScore);

        if (storage.saveHighScore(nextScore)) {
          setHighScore(nextScore);
          setIsNewRecord(true);
          onHighScoreChange?.(nextScore);
        }

        // Board cleared victory check
        if (updatedSnake.length >= GRID_SIZE * GRID_SIZE) {
          syncPhase('gameover');
        } else {
          foodRef.current = spawnFood(updatedSnake);
        }
      }

      drawBoard();
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [drawBoard, onHighScoreChange, onScoreChange, phase, score, syncPhase]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    const touch = e.changedTouches[0];
    touchStartRef.current = null;
    if (!start || !touch) return;

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const threshold = 24;

    if (Math.abs(dx) < threshold && Math.abs(dy) < threshold) return;

    if (Math.abs(dx) > Math.abs(dy)) {
      enqueueDirection(dx > 0 ? 'RIGHT' : 'LEFT');
    } else {
      enqueueDirection(dy > 0 ? 'DOWN' : 'UP');
    }
  };

  const speedLevel = Math.min(10, 1 + Math.floor(score / 4));

  return (
    <div className="snake-root">
      <div className="snake-meta-row">
        <span>LENGTH: {snakeRef.current.length}</span>
        <span>SPEED: Lv.{speedLevel}</span>
        <span>BEST: {highScore}</span>
      </div>

      <div
        className="snake-board-wrap"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <canvas ref={canvasRef} className="snake-canvas" aria-label="Neon Snake board" />

        {phase === 'ready' && (
          <div className="snake-overlay">
            <h2 className="snake-overlay-title">Ready to Roll</h2>
            <p className="snake-overlay-sub">
              Use Arrow keys, WASD, or swipe on mobile to steer the snake.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => syncPhase('playing')}>
              Start Game
            </button>
          </div>
        )}

        {phase === 'paused' && (
          <div className="snake-overlay">
            <h2 className="snake-overlay-title">Paused</h2>
            <p className="snake-overlay-sub">Take a breather and jump back in anytime.</p>
            <button type="button" className="btn btn-primary" onClick={() => syncPhase('playing')}>
              Resume
            </button>
          </div>
        )}

        {phase === 'gameover' && (
          <div className="snake-overlay">
            {isNewRecord && <span className="snake-record-badge">★ New Personal Best</span>}
            <h2 className="snake-overlay-title">Game Over</h2>
            <p className="snake-overlay-sub">
              Final score: <strong>{score}</strong> · Best: <strong>{highScore}</strong>
            </p>
            <button type="button" className="btn btn-primary" onClick={() => resetGame(true)}>
              Play Again
            </button>
          </div>
        )}
      </div>

      <div className="snake-dpad" aria-label="Touch directional controls">
        <button
          type="button"
          className="snake-dpad-btn snake-dpad-up"
          aria-label="Move up"
          onClick={() => enqueueDirection('UP')}
        >
          ▲
        </button>
        <button
          type="button"
          className="snake-dpad-btn snake-dpad-left"
          aria-label="Move left"
          onClick={() => enqueueDirection('LEFT')}
        >
          ◀
        </button>
        <button
          type="button"
          className="snake-dpad-btn snake-dpad-down"
          aria-label="Move down"
          onClick={() => enqueueDirection('DOWN')}
        >
          ▼
        </button>
        <button
          type="button"
          className="snake-dpad-btn snake-dpad-right"
          aria-label="Move right"
          onClick={() => enqueueDirection('RIGHT')}
        >
          ▶
        </button>
      </div>
    </div>
  );
}
