import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameComponentProps } from '@/games/types';
import { createGameStorage } from '@/lib/storage';
import { playSfx } from '@/lib/audioAssets';
import { getAuthUsername } from '@/lib/auth';
import { getMatch, joinMatch, parseMatchParams } from '@/lib/multiplayer';
import { InvitePanel } from '@/components/InvitePanel';
import './Minesweeper.css';

const SIZE = 8;
const MINES = 12;

type CellValue = number | 'mine' | null;

interface MsGame {
  grid: CellValue[][];
  revealed: Set<string>;
  flags: Set<string>;
  status: 'ready' | 'playing' | 'won' | 'lost';
}

interface SoloProps {
  onScoreChange?: (score: number) => void;
  onHighScoreChange?: (best: number) => void;
}

interface Point {
  x: number;
  y: number;
}

function keyOf(x: number, y: number): string {
  return `${x},${y}`;
}

function emptyGrid(): CellValue[][] {
  return Array.from({ length: SIZE }, () => Array<CellValue>(SIZE).fill(null));
}

function neighbors(x: number, y: number): Point[] {
  const out: Point[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && nx < SIZE && ny >= 0 && ny < SIZE) out.push({ x: nx, y: ny });
    }
  }
  return out;
}

function buildGrid(safeX: number, safeY: number): CellValue[][] {
  const grid = emptyGrid();
  const mines = new Set<string>();
  let guard = 0;
  while (mines.size < MINES && guard < 500) {
    guard++;
    const x = Math.floor(Math.random() * SIZE);
    const y = Math.floor(Math.random() * SIZE);
    if (x === safeX && y === safeY) continue;
    mines.add(keyOf(x, y));
  }
  for (const k of mines) {
    const [xs, ys] = k.split(',');
    grid[Number(ys)][Number(xs)] = 'mine';
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (grid[y][x] === 'mine') continue;
      let count = 0;
      for (const p of neighbors(x, y)) {
        if (grid[p.y][p.x] === 'mine') count++;
      }
      grid[y][x] = count;
    }
  }
  return grid;
}

function revealFrom(grid: CellValue[][], startX: number, startY: number): Set<string> {
  const revealed = new Set<string>();
  const queue: Point[] = [{ x: startX, y: startY }];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur) break;
    const k = keyOf(cur.x, cur.y);
    if (revealed.has(k)) continue;
    if (grid[cur.y][cur.x] === 'mine') continue;
    revealed.add(k);
    if (grid[cur.y][cur.x] === 0) {
      for (const p of neighbors(cur.x, cur.y)) {
        if (!revealed.has(keyOf(p.x, p.y)) && grid[p.y][p.x] !== 'mine') {
          queue.push(p);
        }
      }
    }
  }
  return revealed;
}

function MinesweeperSolo({ onScoreChange, onHighScoreChange }: SoloProps) {
  const storage = createGameStorage('minesweeper');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [game, setGame] = useState<MsGame>(() => ({
    grid: emptyGrid(),
    revealed: new Set<string>(),
    flags: new Set<string>(),
    status: 'ready',
  }));
  const [flagMode, setFlagMode] = useState(false);

  useEffect(() => {
    let safe = 0;
    for (const k of game.revealed) {
      const [xs, ys] = k.split(',');
      if (game.grid[Number(ys)][Number(xs)] !== 'mine') safe++;
    }
    const score = safe * 10 + game.flags.size * 5 + (game.status === 'won' ? 500 : 0);
    onScoreChange?.(score);
    if (storage.saveHighScore(score) && score > 0) {
      onHighScoreChange?.(score);
    }
  }, [game, onScoreChange, onHighScoreChange, storage]);

  const finish = (next: MsGame, won: boolean) => {
    setGame({ ...next, status: won ? 'won' : 'lost' });
    playSfx(won ? 'win' : 'explosion');
  };

  const handleReveal = (x: number, y: number) => {
    if (game.status === 'won' || game.status === 'lost') return;
    const k = keyOf(x, y);
    if (game.revealed.has(k) || game.flags.has(k)) return;
    if (game.status === 'ready') {
      const grid = buildGrid(x, y);
      const revealed = revealFrom(grid, x, y);
      const safeTotal = SIZE * SIZE - MINES;
      const next: MsGame = { grid, revealed, flags: game.flags, status: 'playing' };
      if (revealed.size >= safeTotal) {
        finish(next, true);
      } else {
        setGame(next);
        playSfx('click');
      }
      return;
    }
    if (game.grid[y][x] === 'mine') {
      finish({ ...game, revealed: new Set([...game.revealed, k]) }, false);
      return;
    }
    const newly = revealFrom(game.grid, x, y);
    const revealed = new Set([...game.revealed, ...newly]);
    const next: MsGame = { ...game, revealed };
    const safeTotal = SIZE * SIZE - MINES;
    if (revealed.size >= safeTotal) {
      finish(next, true);
    } else {
      setGame(next);
      playSfx('click');
    }
  };

  const handleFlag = (x: number, y: number) => {
    if (game.status !== 'playing') return;
    const k = keyOf(x, y);
    if (game.revealed.has(k)) return;
    const flags = new Set(game.flags);
    if (flags.has(k)) flags.delete(k);
    else flags.add(k);
    setGame({ ...game, flags });
    playSfx('select');
  };

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const displaySize = canvas.clientWidth || 240;
    const target = Math.round(displaySize * dpr);
    if (canvas.width !== target || canvas.height !== target) {
      canvas.width = target;
      canvas.height = target;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, displaySize, displaySize);
    const cell = displaySize / SIZE;
    ctx.font = `${Math.round(cell * 0.55)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const k = keyOf(x, y);
        const v = game.grid[y][x];
        const isRevealed = game.revealed.has(k);
        const flagged = game.flags.has(k);
        let bg = '#0f172a';
        if (isRevealed) bg = '#1e3a5f';
        else if (flagged) bg = '#3b2f0b';
        ctx.fillStyle = bg;
        ctx.fillRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1);
        if (isRevealed && v === 'mine') {
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1);
        } else if (isRevealed && typeof v === 'number' && v > 0) {
          ctx.fillStyle = v === 1 ? '#38bdf8' : v === 2 ? '#4ade80' : v === 3 ? '#fbbf24' : '#f87171';
          ctx.fillText(String(v), x * cell + cell / 2, y * cell + cell / 2 + 1);
        } else if (!isRevealed && flagged) {
          ctx.fillStyle = '#fbbf24';
          ctx.fillText('⚑', x * cell + cell / 2, y * cell + cell / 2 + 1);
        } else if (!isRevealed) {
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(x * cell + cell * 0.3, y * cell + cell * 0.3, cell * 0.4, cell * 0.4);
        }
      }
    }
  }, [game]);

  useEffect(() => {
    draw();
  }, [draw, game]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * SIZE);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * SIZE);
    if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
    if (e.button === 2 || flagMode) handleFlag(x, y);
    else handleReveal(x, y);
  };

  return (
    <div className="minesweeper-solo">
      <button
        type="button"
        className={`btn ${flagMode ? 'btn-primary' : ''}`}
        onClick={() => setFlagMode((v) => !v)}
        aria-pressed={flagMode}
      >
        🚩 Flag mode{flagMode ? ' on' : ''}
      </button>
      <canvas
        ref={canvasRef}
        className="minesweeper-canvas"
        onClick={handleClick}
        onContextMenu={(e) => e.preventDefault()}
        aria-label="Minesweeper board"
      />
      <p className="minesweeper-hint">
        {game.status === 'won'
          ? 'Mines cleared! You win.'
          : game.status === 'lost'
            ? 'Boom! Mine hit.'
            : 'Left-click to reveal, right-click to flag. First click is safe.'}
      </p>
    </div>
  );
}

export default function Minesweeper({ onScoreChange, onHighScoreChange }: GameComponentProps) {
  const [mode, setMode] = useState<'solo' | '1v1'>('solo');
  const [joinedName, setJoinedName] = useState<string | null>(null);

  useEffect(() => {
    const { matchId, mode: urlMode } = parseMatchParams();
    if (matchId && urlMode === 'online') {
      setMode('1v1');
      void (async () => {
        const existing = await getMatch(matchId);
        if (!existing) return;
        const guestName = getAuthUsername() ?? 'unknown';
        if (!existing.guestUsername) {
          await joinMatch(matchId, guestName);
        }
        setJoinedName(existing.guestUsername ?? guestName);
      })();
    }
  }, []);

  return (
    <div className="minesweeper-root">
      <div className="minesweeper-mode-bar">
        <button type="button" className={`btn ${mode === 'solo' ? 'btn-primary' : ''}`} onClick={() => setMode('solo')}>Solo</button>
        <button type="button" className={`btn ${mode === '1v1' ? 'btn-primary' : ''}`} onClick={() => setMode('1v1')}>1v1</button>
      </div>
      {mode === 'solo' ? (
        <MinesweeperSolo onScoreChange={onScoreChange} onHighScoreChange={onHighScoreChange} />
      ) : (
        <>
          <InvitePanel gameId="minesweeper" />
          {joinedName && (
            <p className="minesweeper-hint">Joined match as guest: {joinedName}. Online Minesweeper races (shared seed + timer) are coming in the next multiplayer pass — use the boards below for local practice meanwhile.</p>
          )}
          <div className="minesweeper-dual">
            <MinesweeperSolo onScoreChange={onScoreChange} onHighScoreChange={onHighScoreChange} />
            <MinesweeperSolo onScoreChange={onScoreChange} onHighScoreChange={onHighScoreChange} />
          </div>
        </>
      )}
    </div>
  );
}
