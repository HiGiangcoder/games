import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { createGameStorage } from '@/lib/storage';
import { GameHud } from '@/components/GameHud';
import { playSfx } from '@/lib/audioAssets';
import './Game2048.css';

type BoardSize = 4 | 5;
type Direction = 'up' | 'down' | 'left' | 'right';

interface Tile {
  id: number;
  value: number;
  row: number;
  col: number;
  isNew?: boolean;
  isMerged?: boolean;
}

interface Snapshot {
  tiles: Tile[];
  score: number;
  moves: number;
  won: boolean;
  keepPlaying: boolean;
  gameOver: boolean;
}

const storage = createGameStorage('game-2048');
const MAX_UNDO = 5;
const BEST_5_KEY = 'best-5x5';

function readBest(size: BoardSize): number {
  return size === 4 ? storage.getHighScore() : storage.get<number>(BEST_5_KEY, 0);
}

function writeBest(size: BoardSize, value: number): number {
  if (size === 4) {
    storage.saveHighScore(value);
    return storage.getHighScore();
  }
  const current = storage.get<number>(BEST_5_KEY, 0);
  if (value > current) {
    storage.set(BEST_5_KEY, value);
    return value;
  }
  return current;
}

function maxTileValue(tiles: readonly Tile[]): number {
  let max = 0;
  for (const t of tiles) {
    if (t.value > max) max = t.value;
  }
  return max;
}

function canMove(tiles: readonly Tile[], size: BoardSize): boolean {
  if (tiles.length < size * size) return true;
  const grid = Array.from({ length: size }, () => Array<number>(size).fill(0));
  for (const t of tiles) {
    grid[t.row][t.col] = t.value;
  }
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const v = grid[r][c];
      if (r + 1 < size && grid[r + 1][c] === v) return true;
      if (c + 1 < size && grid[r][c + 1] === v) return true;
    }
  }
  return false;
}

function spawnTile(tiles: readonly Tile[], size: BoardSize, nextId: () => number): Tile | null {
  const occupied = new Set(tiles.map((t) => `${t.row},${t.col}`));
  const empty: Array<[number, number]> = [];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (!occupied.has(`${r},${c}`)) empty.push([r, c]);
    }
  }
  if (empty.length === 0) return null;
  const [row, col] = empty[Math.floor(Math.random() * empty.length)];
  return {
    id: nextId(),
    value: Math.random() < 0.9 ? 2 : 4,
    row,
    col,
    isNew: true,
  };
}

function slideTiles(
  tiles: readonly Tile[],
  size: BoardSize,
  dir: Direction,
  nextId: () => number,
): { tiles: Tile[]; gained: number; moved: boolean; mergedMax: number } {
  const grid: Array<Array<Tile | null>> = Array.from({ length: size }, () =>
    Array<Tile | null>(size).fill(null),
  );
  for (const t of tiles) {
    grid[t.row][t.col] = { ...t, isNew: false, isMerged: false };
  }

  let moved = false;
  let gained = 0;
  let mergedMax = 0;
  const nextTiles: Tile[] = [];

  const getLine = (idx: number): Array<Tile | null> => {
    const line: Array<Tile | null> = [];
    for (let i = 0; i < size; i += 1) {
      if (dir === 'left') line.push(grid[idx][i]);
      else if (dir === 'right') line.push(grid[idx][size - 1 - i]);
      else if (dir === 'up') line.push(grid[i][idx]);
      else line.push(grid[size - 1 - i][idx]);
    }
    return line;
  };

  const toCoords = (idx: number, pos: number): [number, number] => {
    if (dir === 'left') return [idx, pos];
    if (dir === 'right') return [idx, size - 1 - pos];
    if (dir === 'up') return [pos, idx];
    return [size - 1 - pos, idx];
  };

  for (let idx = 0; idx < size; idx += 1) {
    const compact = getLine(idx).filter((t): t is Tile => t !== null);
    let writePos = 0;
    let i = 0;
    while (i < compact.length) {
      const curr = compact[i];
      const next = compact[i + 1];
      const [tr, tc] = toCoords(idx, writePos);
      if (next && next.value === curr.value) {
        const mergedValue = curr.value * 2;
        gained += mergedValue;
        if (mergedValue > mergedMax) mergedMax = mergedValue;
        nextTiles.push({
          id: nextId(),
          value: mergedValue,
          row: tr,
          col: tc,
          isMerged: true,
        });
        moved = true;
        i += 2;
      } else {
        if (curr.row !== tr || curr.col !== tc) moved = true;
        nextTiles.push({
          ...curr,
          row: tr,
          col: tc,
          isNew: false,
          isMerged: false,
        });
        i += 1;
      }
      writePos += 1;
    }
  }

  return { tiles: nextTiles, gained, moved, mergedMax };
}

function tileFontSize(value: number, size: BoardSize): string {
  const digits = String(value).length;
  if (size === 5) {
    if (digits <= 2) return '1.45rem';
    if (digits === 3) return '1.2rem';
    if (digits === 4) return '1rem';
    return '0.84rem';
  }
  if (digits <= 2) return '1.9rem';
  if (digits === 3) return '1.55rem';
  if (digits === 4) return '1.28rem';
  return '1.05rem';
}

function tileValueClass(value: number): string {
  if (value <= 2048) return `game-2048-v-${value}`;
  return 'game-2048-v-super';
}

export default function Game2048() {
  const nextIdRef = useRef(1);
  const nextId = useCallback(() => {
    const id = nextIdRef.current;
    nextIdRef.current += 1;
    return id;
  }, []);

  const createInitialTiles = useCallback(
    (size: BoardSize): Tile[] => {
      const first = spawnTile([], size, nextId);
      const list = first ? [first] : [];
      const second = spawnTile(list, size, nextId);
      if (second) list.push(second);
      return list;
    },
    [nextId],
  );

  const [size, setSize] = useState<BoardSize>(4);
  const [tiles, setTiles] = useState<Tile[]>(() => createInitialTiles(4));
  const [score, setScore] = useState(0);
  const [best, setBest] = useState<number>(() => readBest(4));
  const [moves, setMoves] = useState(0);
  const [won, setWon] = useState(false);
  const [keepPlaying, setKeepPlaying] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [history, setHistory] = useState<Snapshot[]>([]);

  const pointerStartRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const stateRef = useRef({ size, tiles, score, best, moves, won, keepPlaying, gameOver });
  stateRef.current = { size, tiles, score, best, moves, won, keepPlaying, gameOver };

  const startNewGame = useCallback(
    (nextSize: BoardSize = stateRef.current.size) => {
      const fresh = createInitialTiles(nextSize);
      setSize(nextSize);
      setTiles(fresh);
      setScore(0);
      setBest(readBest(nextSize));
      setMoves(0);
      setWon(false);
      setKeepPlaying(false);
      setGameOver(false);
      setHistory([]);
      playSfx('switch');
    },
    [createInitialTiles],
  );

  const applyMove = useCallback(
    (dir: Direction) => {
      const cur = stateRef.current;
      if (cur.gameOver) return;
      if (cur.won && !cur.keepPlaying) return;

      const res = slideTiles(cur.tiles, cur.size, dir, nextId);
      if (!res.moved) return;

      const snapshot: Snapshot = {
        tiles: cur.tiles.map((t) => ({ ...t, isNew: false, isMerged: false })),
        score: cur.score,
        moves: cur.moves,
        won: cur.won,
        keepPlaying: cur.keepPlaying,
        gameOver: cur.gameOver,
      };

      const spawned = spawnTile(res.tiles, cur.size, nextId);
      const nextTiles = spawned ? [...res.tiles, spawned] : res.tiles;
      const nextScore = cur.score + res.gained;
      const nextMoves = cur.moves + 1;
      const reachedWin = !cur.won && res.mergedMax >= 2048;
      const nextWon = cur.won || reachedWin;
      const nextGameOver = !canMove(nextTiles, cur.size);

      const nextBest = nextScore > stateRef.current.best ? writeBest(cur.size, nextScore) : stateRef.current.best;
      setHistory((prev) => [...prev.slice(-(MAX_UNDO - 1)), snapshot]);
      setTiles(nextTiles);
      setScore(nextScore);
      setMoves(nextMoves);
      setWon(nextWon);
      setGameOver(nextGameOver);
      if (nextBest !== stateRef.current.best) setBest(nextBest);

      if (reachedWin) {
        playSfx('win');
      } else if (nextGameOver) {
        playSfx('gameover');
      } else if (res.mergedMax >= 128) {
        playSfx('bong');
      } else if (res.gained > 0) {
        playSfx('collect');
      } else {
        playSfx('move');
      }
    },
    [nextId],
  );

  const historyRef = useRef<Snapshot[]>(history);
  historyRef.current = history;

  const handleUndo = useCallback(() => {
    const prev = historyRef.current;
    if (prev.length === 0) return;
    const last = prev[prev.length - 1];
    historyRef.current = prev.slice(0, -1);
    setHistory(historyRef.current);
    setTiles(last.tiles);
    setScore(last.score);
    setMoves(last.moves);
    setWon(last.won);
    setKeepPlaying(last.keepPlaying);
    setGameOver(last.gameOver);
    playSfx('back');
  }, []);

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

      let dir: Direction | null = null;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') dir = 'up';
      else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') dir = 'down';
      else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') dir = 'left';
      else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') dir = 'right';

      if (dir) {
        e.preventDefault();
        applyMove(dir);
        return;
      }
      if (e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        handleUndo();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        startNewGame();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [applyMove, handleUndo, startNewGame]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerStartRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = pointerStartRef.current;
    if (!start || e.pointerId !== start.id) return;
    pointerStartRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const minSwipe = 24;
    if (Math.abs(dx) < minSwipe && Math.abs(dy) < minSwipe) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      applyMove(dx > 0 ? 'right' : 'left');
    } else {
      applyMove(dy > 0 ? 'down' : 'up');
    }
  };

  const maxTile = useMemo(() => maxTileValue(tiles), [tiles]);
  const cellCount = size * size;

  const boardStyle = useMemo(
    () =>
      ({
        '--tile-size': `calc((100% - (${size - 1} * var(--game-2048-gap, 10px))) / ${size})`,
      }) as CSSProperties,
    [size],
  );

  const showWinOverlay = won && !keepPlaying;

  return (
    <div className="game-2048-root">
      <GameHud
        score={score}
        best={best}
        stats={[
          { label: 'Max Tile', value: String(maxTile) },
          { label: 'Moves', value: String(moves) },
        ]}
      />

      <div className="game-2048-topbar">
        <div className="game-2048-modes" role="group" aria-label="Board size">
          <button
            type="button"
            className={`game-2048-mode-btn ${size === 4 ? 'is-active' : ''}`}
            onClick={() => {
              if (size !== 4) startNewGame(4);
            }}
          >
            4×4 Classic
          </button>
          <button
            type="button"
            className={`game-2048-mode-btn ${size === 5 ? 'is-active' : ''}`}
            onClick={() => {
              if (size !== 5) startNewGame(5);
            }}
          >
            5×5 Expanded
          </button>
        </div>

        <div className="game-2048-actions">
          <button
            type="button"
            className="btn game-2048-btn"
            disabled={history.length === 0}
            onClick={handleUndo}
            title="Undo last move (Z)"
          >
            ↶ Undo ({history.length})
          </button>
          <button
            type="button"
            className="btn btn-primary game-2048-btn"
            onClick={() => startNewGame()}
            title="New game (R)"
          >
            ↻ New Game
          </button>
        </div>
      </div>

      <div
        className={`game-2048-board-wrap ${size === 5 ? 'is-5' : ''}`}
        style={boardStyle}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          pointerStartRef.current = null;
        }}
        role="application"
        aria-label={`2048 ${size} by ${size} board`}
      >
        <div
          className="game-2048-grid"
          style={{ gridTemplateColumns: `repeat(${size}, 1fr)`, gridTemplateRows: `repeat(${size}, 1fr)` }}
        >
          {Array.from({ length: cellCount }).map((_, idx) => (
            <div key={idx} className="game-2048-cell" />
          ))}
        </div>

        <div className="game-2048-tiles">
          {tiles.map((tile) => (
            <div
              key={tile.id}
              className={`game-2048-tile ${tileValueClass(tile.value)}${tile.isNew ? ' is-new' : ''}${tile.isMerged ? ' is-merged' : ''}`}
              style={
                {
                  '--row': tile.row,
                  '--col': tile.col,
                } as CSSProperties
              }
            >
              <div
                className="game-2048-tile-inner"
                style={{ fontSize: tileFontSize(tile.value, size) }}
              >
                {tile.value}
              </div>
            </div>
          ))}
        </div>

        {showWinOverlay && (
          <div className="game-2048-overlay" role="dialog" aria-label="You reached 2048">
            <h2>You reached 2048!</h2>
            <p>
              Score {score.toLocaleString()} in {moves} moves.
              {gameOver ? ' No moves remaining.' : ''}
            </p>
            <div className="game-2048-overlay-actions">
              {!gameOver && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setKeepPlaying(true);
                    playSfx('confirmation');
                  }}
                >
                  Keep Playing
                </button>
              )}
              {gameOver && history.length > 0 && (
                <button type="button" className="btn" onClick={handleUndo}>
                  ↶ Undo
                </button>
              )}
              <button type="button" className={`btn${gameOver ? ' btn-primary' : ''}`} onClick={() => startNewGame()}>
                New Game
              </button>
            </div>
          </div>
        )}

        {gameOver && !showWinOverlay && (
          <div className="game-2048-overlay" role="dialog" aria-label="Game over">
            <h2>Game Over</h2>
            <p>
              Score {score.toLocaleString()} · Max Tile {maxTile}
            </p>
            <div className="game-2048-overlay-actions">
              {history.length > 0 && (
                <button type="button" className="btn" onClick={handleUndo}>
                  ↶ Undo
                </button>
              )}
              <button type="button" className="btn btn-primary" onClick={() => startNewGame()}>
                Try Again
              </button>
            </div>
          </div>
        )}
      </div>

      <p className="game-2048-hint">
        Arrow keys / WASD or swipe to merge tiles · Z to undo · R to restart
      </p>
    </div>
  );
}
