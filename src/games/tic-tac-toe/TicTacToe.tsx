import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameComponentProps } from '@/games/types';
import { createGameStorage } from '@/lib/storage';
import { playSfx } from '@/lib/audioAssets';
import './TicTacToe.css';

type Cell = null | 'X' | 'O';

interface TtGame {
  board: Cell[][];
  xIsNext: boolean;
  status: 'playing' | 'won' | 'lost';
  winner: 'X' | 'O' | null;
}

interface SoloProps {
  onScoreChange?: (score: number) => void;
  onHighScoreChange?: (best: number) => void;
}

const SIZE = 3;

function emptyBoard(): Cell[][] {
  return Array.from({ length: SIZE }, () => Array<Cell>(SIZE).fill(null));
}

function getWinner(board: Cell[][]): 'X' | 'O' | null {
  const lines: number[][] = [];
  for (let r = 0; r < SIZE; r++) lines.push([r * SIZE, r * SIZE + 1, r * SIZE + 2]);
  for (let c = 0; c < SIZE; c++) lines.push([c, c + SIZE, c + SIZE * 2]);
  lines.push([0, SIZE + 1, SIZE * 2]);
  lines.push([2, SIZE, SIZE * 2 - 1]);
  for (const idxs of lines) {
    const vals = idxs.map((i) => board[Math.floor(i / SIZE)][i % SIZE]);
    if (vals[0] && vals[0] === vals[1] && vals[0] === vals[2]) return vals[0];
  }
  return null;
}

function findWinningMove(board: Cell[][], mark: 'X' | 'O'): { x: number; y: number } | null {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (board[y][x]) continue;
      const next = emptyBoard();
      for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) next[r][c] = board[r][c];
      next[y][x] = mark;
      if (getWinner(next) === mark) return { x, y };
    }
  }
  return null;
}

function findBlockingMove(board: Cell[][], opponent: 'X' | 'O'): { x: number; y: number } | null {
  return findWinningMove(board, opponent);
}

function TicTacToeSolo({ onScoreChange, onHighScoreChange }: SoloProps) {
  const storage = createGameStorage('tic-tac-toe');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [game, setGame] = useState<TtGame>(() => ({ board: emptyBoard(), xIsNext: true, status: 'playing', winner: null }));

  const derivedScore = useCallback((): number => {
    let marks = 0;
    for (const row of game.board) for (const c of row) if (c) marks++;
    return marks + (game.status === 'won' ? 100 : 0);
  }, [game]);

  useEffect(() => {
    const s = derivedScore();
    onScoreChange?.(s);
    if (storage.saveHighScore(s) && s > 0) {
      onHighScoreChange?.(s);
    }
  }, [derivedScore, onScoreChange, onHighScoreChange, storage]);

  const cellClick = (x: number, y: number) => {
    if (game.status !== 'playing') return;
    if (game.board[y][x]) return;
    const next: Cell[][] = game.board.map((row) => [...row]);
    next[y][x] = game.xIsNext ? 'X' : 'O';
    const nextGame: TtGame = { board: next, xIsNext: !game.xIsNext, status: 'playing', winner: null };
    const winner = getWinner(next);
    if (winner) {
      nextGame.status = 'won';
      nextGame.winner = winner;
      playSfx('win');
    } else if (!nextGame.xIsNext) {
      // AI's turn (O)
      const ai = findWinningMove(next, 'O') ?? findBlockingMove(next, 'X');
      if (!ai) {
        nextGame.status = 'lost';
        nextGame.winner = 'X';
        playSfx('gameover');
      } else {
        next[ai.y][ai.x] = 'O';
        const w = getWinner(next);
        if (w) {
          nextGame.status = 'won';
          nextGame.winner = w;
          playSfx('win');
        }
      }
    }
    setGame(nextGame);
  };

  // draw
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const displaySize = canvas.clientWidth || 160;
    const target = Math.round(displaySize * dpr);
    if (canvas.width !== target || canvas.height !== target) {
      canvas.width = target;
      canvas.height = target;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, displaySize, displaySize);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const v = game.board[y][x];
        if (v) {
          ctx.fillStyle = v === 'X' ? '#38bdf8' : '#f87171';
          ctx.fillRect(x * 48 + 4, y * 48 + 4, 44, 44);
          ctx.strokeStyle = '#0b1220';
          ctx.strokeRect(x * 48 + 4, y * 48 + 4, 44, 44);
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
    cellClick(x, y);
  };

  return (
    <div className="tic-tac-toe-solo">
      <canvas ref={canvasRef} className="tic-tac-toe-canvas" onClick={handleClick} aria-label="Tic-Tac-Toe board" />
    </div>
  );
}

export default function TicTacToe({ onScoreChange, onHighScoreChange }: GameComponentProps) {
  const [mode, setMode] = useState<'solo' | '1v1'>('solo');
  return (
    <div className="tic-tac-toe-root">
      <div className="tic-tac-toe-mode-bar">
        <button type="button" className={`btn ${mode === 'solo' ? 'btn-primary' : ''}`} onClick={() => setMode('solo')}>Solo</button>
        <button type="button" className={`btn ${mode === '1v1' ? 'btn-primary' : ''}`} onClick={() => setMode('1v1')}>1v1</button>
      </div>
      {mode === 'solo' ? (
        <TicTacToeSolo onScoreChange={onScoreChange} onHighScoreChange={onHighScoreChange} />
      ) : (
        <div className="tic-tac-toe-dual">
          <TicTacToeSolo onScoreChange={onScoreChange} onHighScoreChange={onHighScoreChange} />
          <TicTacToeSolo onScoreChange={onScoreChange} onHighScoreChange={onHighScoreChange} />
        </div>
      )}
    </div>
  );
}
